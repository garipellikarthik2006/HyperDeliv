import { Router } from "express";
import { query } from "../db.js";
import { asyncHandler, requireAdminSubRole, requireAuth, requireRole } from "../middleware/auth.js";
import { formatOrderRow, getSettingsMap, sanitizeUser, summarizeOrderItems } from "../utils/helpers.js";
import { createNotification, getEmailConfig, getSmsConfig, sendEmail, sendSms } from "../utils/notifications.js";
import { recordAuditLog } from "../utils/audit.js";

const router = Router();
router.use(requireAuth, requireRole("admin"));

const SETTING_KEYS_MAP = {
  serviceFoodEnabled: "service_food_enabled",
  servicePrintEnabled: "service_print_enabled",
  serviceCourierEnabled: "service_courier_enabled",
  baseDeliveryFee: "base_delivery_fee",
  serviceFee: "service_fee",
  courierSmallFee: "courier_small_fee",
  courierMediumFee: "courier_medium_fee",
  courierLargeFee: "courier_large_fee",
  deliveryRadiusKm: "delivery_radius_km",
  operationalHours: "operational_hours",
  announcementBanner: "announcement_banner",
};

router.get(
  "/overview",
  asyncHandler(async (_req, res) => {
    const [orderStats] = await query(
      `SELECT
         COUNT(*) AS total_orders,
         SUM(CASE WHEN status IN ('pending','accepted','preparing','ready_for_pickup','picked_up','out_for_delivery') THEN 1 ELSE 0 END) AS active_orders,
         SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END) AS delivered_orders,
         COALESCE(SUM(CASE WHEN status != 'cancelled' THEN total_amount ELSE 0 END), 0) AS total_revenue,
         SUM(CASE WHEN service_type = 'food' THEN 1 ELSE 0 END) AS food_orders,
         SUM(CASE WHEN service_type = 'print' THEN 1 ELSE 0 END) AS print_orders,
         SUM(CASE WHEN service_type = 'courier' THEN 1 ELSE 0 END) AS courier_orders
       FROM orders`
    );

    const [userStats] = await query(
      `SELECT
         COUNT(*) AS total_users,
         SUM(CASE WHEN role = 'customer' THEN 1 ELSE 0 END) AS customers,
         SUM(CASE WHEN role IN ('food_vendor','print_vendor') AND is_approved = 1 THEN 1 ELSE 0 END) AS active_vendors,
         SUM(CASE WHEN role = 'agent' AND is_approved = 1 THEN 1 ELSE 0 END) AS active_agents,
         SUM(CASE WHEN role IN ('food_vendor','print_vendor','agent') AND is_approved = 0 THEN 1 ELSE 0 END) AS pending_approvals
       FROM users`
    );

    const [ratingStats] = await query("SELECT AVG(rating) AS avg_rating, COUNT(*) AS total_reviews FROM reviews");

    const recentEvents = await query(
      `SELECT e.id, e.status, e.note, e.created_at, o.order_code, o.service_type, u.full_name AS actor_name
       FROM order_events e
       JOIN orders o ON o.id = e.order_id
       LEFT JOIN users u ON u.id = e.actor_id
       ORDER BY e.created_at DESC
       LIMIT 12`
    );

    return res.json({
      overview: {
        totalOrders: Number(orderStats.total_orders || 0),
        activeOrders: Number(orderStats.active_orders || 0),
        deliveredOrders: Number(orderStats.delivered_orders || 0),
        totalRevenue: Number(orderStats.total_revenue || 0),
        byService: {
          food: Number(orderStats.food_orders || 0),
          print: Number(orderStats.print_orders || 0),
          courier: Number(orderStats.courier_orders || 0),
        },
        totalUsers: Number(userStats.total_users || 0),
        customers: Number(userStats.customers || 0),
        activeVendors: Number(userStats.active_vendors || 0),
        activeAgents: Number(userStats.active_agents || 0),
        pendingApprovals: Number(userStats.pending_approvals || 0),
        avgRating: ratingStats.avg_rating ? Number(Number(ratingStats.avg_rating).toFixed(1)) : 0,
        totalReviews: Number(ratingStats.total_reviews || 0),
        recentEvents: recentEvents.map((e) => ({
          id: e.id,
          orderCode: e.order_code,
          serviceType: e.service_type,
          status: e.status,
          note: e.note,
          actorName: e.actor_name || "System",
          createdAt: e.created_at,
        })),
      },
    });
  })
);

router.get(
  "/users",
  asyncHandler(async (req, res) => {
    const roleFilter = req.query.role ? String(req.query.role).trim() : "";
    const search = req.query.search ? String(req.query.search).trim() : "";

    let sql = `SELECT id, full_name, email, phone, role, vendor_business_name, vendor_photo_url, vehicle_type, vehicle_number,
                      is_approved, is_active, is_online, current_lat, current_lng, bio,
                      email_verified, oauth_provider, two_factor_enabled, failed_login_attempts,
                      locked_until, admin_sub_role, deleted_at, created_at
               FROM users WHERE deleted_at IS NULL`;
    const params = [];

    if (roleFilter && roleFilter !== "all") {
      if (roleFilter === "vendors") {
        sql += " AND role IN ('food_vendor', 'print_vendor')";
      } else {
        sql += " AND role = ?";
        params.push(roleFilter);
      }
    }

    if (search) {
      sql += " AND (full_name LIKE ? OR email LIKE ? OR COALESCE(vendor_business_name, '') LIKE ?)";
      const like = `%${search}%`;
      params.push(like, like, like);
    }

    sql += " ORDER BY is_approved ASC, created_at DESC";
    const rows = await query(sql, params);
    return res.json({ users: rows.map(sanitizeUser) });
  })
);

router.patch(
  "/users/:id",
  asyncHandler(async (req, res) => {
    const userId = Number(req.params.id);
    const effectiveSub = req.user.admin_sub_role || "super_admin";
    const isSuper = effectiveSub === "super_admin";

    // Support admins can ONLY unlock locked accounts
    const onlyUnlock =
      req.body.unlockAccount === true &&
      req.body.isApproved === undefined &&
      req.body.isActive === undefined &&
      req.body.adminSubRole === undefined;
    if (!isSuper && !(effectiveSub === "support" && onlyUnlock)) {
      return res.status(403).json({
        message: "Only Super Admin can approve, suspend, or change admin sub-roles (Support can unlock locked accounts).",
      });
    }

    if (userId === req.user.id && req.body.isActive === false) {
      return res.status(400).json({ message: "You cannot suspend your own admin account" });
    }

    const existing = await query("SELECT * FROM users WHERE id = ? LIMIT 1", [userId]);
    if (existing.length === 0) {
      return res.status(404).json({ message: "User not found" });
    }

    const row = existing[0];
    const isApproved = req.body.isApproved !== undefined ? (req.body.isApproved ? 1 : 0) : row.is_approved;
    const isActive = req.body.isActive !== undefined ? (req.body.isActive ? 1 : 0) : row.is_active;
    const validSubRoles = new Set(["super_admin", "support", "finance"]);
    const adminSubRole =
      row.role === "admin" && req.body.adminSubRole && validSubRoles.has(String(req.body.adminSubRole))
        ? String(req.body.adminSubRole)
        : row.admin_sub_role;
    const unlock = Boolean(req.body.unlockAccount);

    await query(
      `UPDATE users
       SET is_approved = ?, is_active = ?, admin_sub_role = ?,
           failed_login_attempts = ?, locked_until = ?
       WHERE id = ?`,
      [
        isApproved,
        isActive,
        adminSubRole || null,
        unlock ? 0 : row.failed_login_attempts,
        unlock ? null : row.locked_until,
        userId,
      ]
    );

    const updated = await query("SELECT * FROM users WHERE id = ? LIMIT 1", [userId]);
    await recordAuditLog(req, {
      action: unlock ? "user_unlocked" : "user_updated",
      targetType: "user",
      targetId: userId,
      details: { isApproved: Boolean(isApproved), isActive: Boolean(isActive), adminSubRole: adminSubRole || null },
    });
    return res.json({ user: sanitizeUser(updated[0]) });
  })
);

router.get(
  "/orders",
  asyncHandler(async (req, res) => {
    const serviceFilter = req.query.serviceType ? String(req.query.serviceType) : "";
    const statusFilter = req.query.status ? String(req.query.status) : "";

    let sql = `
      SELECT o.*,
             c.full_name AS customer_name, c.email AS customer_email, c.phone AS customer_phone,
             v.full_name AS vendor_name, v.vendor_business_name, v.phone AS vendor_phone,
             a.full_name AS agent_name, a.phone AS agent_phone,
             a.vehicle_type AS agent_vehicle_type, a.vehicle_number AS agent_vehicle_number,
             a.current_lat AS agent_lat, a.current_lng AS agent_lng,
             u.original_name AS upload_original_name, u.mime_type AS upload_mime_type, u.file_size AS upload_file_size,
             r.rating AS review_rating, r.comment AS review_comment, r.created_at AS review_created_at
      FROM orders o
      JOIN users c ON c.id = o.customer_id
      LEFT JOIN users v ON v.id = o.vendor_id
      LEFT JOIN users a ON a.id = o.agent_id
      LEFT JOIN uploads u ON u.id = o.upload_id
      LEFT JOIN reviews r ON r.order_id = o.id
      WHERE 1=1
    `;
    const params = [];

    if (serviceFilter && serviceFilter !== "all") {
      sql += " AND o.service_type = ?";
      params.push(serviceFilter);
    }
    if (statusFilter && statusFilter !== "all") {
      sql += " AND o.status = ?";
      params.push(statusFilter);
    }

    sql += " ORDER BY o.created_at DESC LIMIT 300";
    const rows = await query(sql, params);
    return res.json({ orders: rows.map((row) => formatOrderRow(row, req.user)) });
  })
);

router.patch(
  "/orders/:id/assign",
  requireAdminSubRole("super_admin", "support"),
  asyncHandler(async (req, res) => {
    const orderId = Number(req.params.id);
    const agentId = Number(req.body.agentId);

    const agentRows = await query(
      "SELECT id, full_name, email, phone, vehicle_type, vehicle_number FROM users WHERE id = ? AND role = 'agent' AND is_approved = 1 AND is_active = 1 LIMIT 1",
      [agentId]
    );
    if (agentRows.length === 0) {
      return res.status(400).json({ message: "Selected delivery agent is invalid or unavailable" });
    }

    const orderRows = await query(
      `SELECT o.*,
              c.full_name AS customer_name, c.phone AS customer_phone,
              v.full_name AS vendor_name, v.vendor_business_name, v.phone AS vendor_phone
       FROM orders o
       JOIN users c ON c.id = o.customer_id
       LEFT JOIN users v ON v.id = o.vendor_id
       WHERE o.id = ? LIMIT 1`,
      [orderId]
    );
    if (orderRows.length === 0) {
      return res.status(404).json({ message: "Order not found" });
    }

    const order = orderRows[0];
    if (["delivered", "cancelled"].includes(order.status)) {
      return res.status(400).json({ message: "Cannot assign a delivery agent to a completed or cancelled order" });
    }

    const agent = agentRows[0];
    await query("UPDATE orders SET agent_id = ? WHERE id = ?", [agentId, orderId]);
    await query(
      "INSERT INTO order_events (order_id, status, note, actor_id) VALUES (?, ?, ?, ?)",
      [orderId, order.status, `Admin assigned delivery agent ${agent.full_name} & shared customer delivery details`, req.user.id]
    );

    const vendorLabel = order.vendor_business_name || order.vendor_name || "HyperDeliv";
    const custPhone = order.recipient_phone || order.customer_phone || "Not provided";
    const itemsSummary = summarizeOrderItems(order);
    const agentMsg = `New delivery ${order.order_code} from ${vendorLabel}. Customer: ${order.customer_name} (${custPhone}). Drop-off: ${order.drop_location}.`;

    let agentNotifyStatus = null;
    if (agent.email && getEmailConfig().configured) {
      const emRes = await sendEmail({
        to: agent.email,
        subject: `HyperDeliv New Delivery Assignment: ${order.order_code}`,
        text: `${agentMsg}\nPickup: ${order.pickup_location}\nItems: ${itemsSummary}\nPayment: ${String(order.payment_method).toUpperCase()} (${String(order.payment_status).toUpperCase()}) • ₹${Number(order.total_amount).toFixed(2)}\n${order.special_instructions ? `Instructions: ${order.special_instructions}` : ""}`,
      });
      agentNotifyStatus = emRes.status;
    } else if (agent.phone && getSmsConfig().configured) {
      const smsRes = await sendSms({ to: agent.phone, body: `HyperDeliv: ${agentMsg}` });
      agentNotifyStatus = smsRes.status;
    }

    await createNotification({
      recipientId: agent.id,
      orderId: order.id,
      category: "agent_assignment",
      title: `Delivery Assigned: ${order.order_code}`,
      message: `Admin assigned you ${order.order_code} and shared customer delivery details.`,
      payload: {
        orderCode: order.order_code,
        vendorName: vendorLabel,
        vendorPhone: order.vendor_phone || "",
        customerName: order.customer_name,
        customerPhone: custPhone,
        pickupLocation: order.pickup_location,
        dropLocation: order.drop_location,
        itemsSummary,
        specialInstructions: order.special_instructions || "",
        paymentMethod: order.payment_method,
        paymentStatus: order.payment_status,
        totalAmount: Number(order.total_amount),
      },
      channel: agentNotifyStatus === "sent" ? "email" : "app",
      smsStatus: agentNotifyStatus,
    });

    await createNotification({
      recipientId: order.customer_id,
      orderId: order.id,
      category: "agent_assigned_customer",
      title: `Delivery Partner Assigned: ${order.order_code}`,
      message: `${agent.full_name} (${agent.vehicle_type || "Two-wheeler"}) will pick up your order from ${vendorLabel} and deliver it to you.`,
      payload: {
        orderCode: order.order_code,
        agentName: agent.full_name,
        agentPhone: agent.phone || "",
        vehicleType: agent.vehicle_type || "",
        vehicleNumber: agent.vehicle_number || "",
      },
      channel: "app",
    });

    return res.json({ message: `Assigned to ${agent.full_name} & notified partner and customer` });
  })
);

router.get(
  "/settings",
  asyncHandler(async (_req, res) => {
    const settings = await getSettingsMap();
    return res.json({ settings });
  })
);

router.put(
  "/settings",
  requireAdminSubRole("super_admin"),
  asyncHandler(async (req, res) => {
    for (const [camelKey, dbKey] of Object.entries(SETTING_KEYS_MAP)) {
      if (req.body[camelKey] !== undefined) {
        const val =
          typeof req.body[camelKey] === "boolean"
            ? req.body[camelKey]
              ? "true"
              : "false"
            : String(req.body[camelKey]).trim();
        await query(
          `INSERT INTO platform_settings (setting_key, setting_value)
           VALUES (?, ?)
           ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
          [dbKey, val]
        );
      }
    }
    const settings = await getSettingsMap();
    await recordAuditLog(req, { action: "settings_updated", targetType: "platform_settings", targetId: "global", details: req.body });
    return res.json({ settings });
  })
);

export default router;

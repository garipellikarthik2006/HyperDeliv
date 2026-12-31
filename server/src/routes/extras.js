import { Router } from "express";
import crypto from "crypto";
import { query } from "../db.js";
import { asyncHandler, requireAdminSubRole, requireAuth, requireRole } from "../middleware/auth.js";
import { safeJsonParse } from "../utils/helpers.js";
import { createNotification } from "../utils/notifications.js";
import { processOrderRefund } from "../utils/refunds.js";
import { recordAuditLog } from "../utils/audit.js";

const router = Router();

// --- 1. Product Comparison (Public) ---
router.get(
  "/compare",
  asyncHandler(async (req, res) => {
    const rawIds = String(req.query.ids || "")
      .split(",")
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n > 0)
      .slice(0, 4);

    if (rawIds.length === 0) {
      return res.json({ items: [] });
    }

    const placeholders = rawIds.map(() => "?").join(",");
    const rows = await query(
      `SELECT m.*, u.full_name AS vendor_name, u.vendor_business_name, u.is_online AS vendor_online,
              u.vendor_kyc_status,
              (SELECT AVG(ir.rating) FROM item_reviews ir WHERE ir.menu_item_id = m.id) AS avg_rating,
              (SELECT COUNT(*) FROM item_reviews ir WHERE ir.menu_item_id = m.id) AS review_count,
              (SELECT AVG(sr.rating) FROM seller_reviews sr WHERE sr.vendor_id = m.vendor_id) AS seller_rating
       FROM menu_items m
       JOIN users u ON u.id = m.vendor_id
       WHERE m.id IN (${placeholders})`,
      rawIds
    );

    const items = rows.map((m) => {
      const variants = safeJsonParse(m.variants_json, []) || [];
      const addons = safeJsonParse(m.addons_json, []) || [];
      return {
        id: m.id,
        name: m.name,
        description: m.description || "",
        category: m.category,
        price: Number(m.price),
        isVeg: Boolean(m.is_veg),
        isAvailable: Boolean(m.is_available),
        stockQty: m.stock_qty !== null ? Number(m.stock_qty) : null,
        imageUrl: m.image_url || "",
        variantsCount: variants.length,
        addonsCount: addons.length,
        variants,
        addons,
        avgRating: m.avg_rating ? Number(Number(m.avg_rating).toFixed(1)) : 0,
        reviewCount: Number(m.review_count || 0),
        etaMinutes: m.vendor_online ? 25 : 40,
        kitchen: {
          id: m.vendor_id,
          name: m.vendor_business_name || m.vendor_name,
          isOnline: Boolean(m.vendor_online),
          kycVerified: m.vendor_kyc_status === "verified",
          sellerRating: m.seller_rating ? Number(Number(m.seller_rating).toFixed(1)) : 4.7,
        },
      };
    });

    return res.json({ items });
  })
);

// --- 2. Brand Stores Directory & Seller Storefront Ratings (Public reads) ---
router.get(
  "/stores",
  asyncHandler(async (_req, res) => {
    const rows = await query(
      `SELECT u.id, u.full_name, u.vendor_business_name, u.vendor_photo_url, u.role, u.bio, u.is_online, u.vendor_kyc_status, u.service_zone,
              (SELECT COUNT(*) FROM menu_items m WHERE m.vendor_id = u.id AND m.is_available = 1) AS item_count,
              (SELECT COUNT(*) FROM store_branches b WHERE b.vendor_id = u.id AND b.is_active = 1) AS branch_count,
              (SELECT COUNT(*) FROM orders o WHERE o.vendor_id = u.id AND o.status = 'delivered') AS completed_orders,
              (SELECT AVG(sr.rating) FROM seller_reviews sr WHERE sr.vendor_id = u.id) AS seller_avg,
              (SELECT COUNT(*) FROM seller_reviews sr WHERE sr.vendor_id = u.id) AS seller_rev_count,
              (SELECT AVG(rv.rating) FROM reviews rv JOIN orders o2 ON o2.id = rv.order_id WHERE o2.vendor_id = u.id) AS order_avg,
              (SELECT c.title FROM promo_campaigns c WHERE c.vendor_id = u.id AND c.status = 'active' ORDER BY c.campaign_type='sponsored' DESC, c.id DESC LIMIT 1) AS active_promo
       FROM users u
       WHERE u.role IN ('food_vendor', 'print_vendor') AND u.is_approved = 1 AND u.is_active = 1 AND u.deleted_at IS NULL
       ORDER BY u.is_online DESC, completed_orders DESC`
    );

    return res.json({
      stores: rows.map((u) => {
        const rating = u.seller_avg ? Number(u.seller_avg) : u.order_avg ? Number(u.order_avg) : 4.7;
        return {
          id: u.id,
          name: u.vendor_business_name || u.full_name,
          photoUrl: u.vendor_photo_url || "",
          role: u.role,
          bio: u.bio || "",
          isOnline: Boolean(u.is_online),
          kycVerified: u.vendor_kyc_status === "verified",
          serviceZone: u.service_zone || "Central Hub",
          itemCount: Number(u.item_count || 0),
          branchCount: Number(u.branch_count || 0),
          completedOrders: Number(u.completed_orders || 0),
          rating: Number(rating.toFixed(1)),
          reviewCount: Number(u.seller_rev_count || 0),
          activePromo: u.active_promo || "",
        };
      }),
    });
  })
);

router.get(
  "/stores/:vendorId",
  asyncHandler(async (req, res) => {
    const vendorId = Number(req.params.vendorId);
    const [u] = await query(
      `SELECT id, full_name, vendor_business_name, vendor_photo_url, role, bio, is_online, vendor_kyc_status, service_zone
       FROM users WHERE id = ? AND role IN ('food_vendor', 'print_vendor') AND is_approved = 1 AND is_active = 1 LIMIT 1`,
      [vendorId]
    );
    if (!u) return res.status(404).json({ message: "Brand store not found" });

    const [branches, campaigns, sellerReviews, menu, rates, schedRows] = await Promise.all([
      query("SELECT id, branch_name, address, zone, phone FROM store_branches WHERE vendor_id = ? AND is_active = 1", [vendorId]),
      query("SELECT id, title, campaign_type, discount_pct, banner_text FROM promo_campaigns WHERE vendor_id = ? AND status = 'active'", [vendorId]),
      query(
        `SELECT sr.id, sr.rating, sr.comment, sr.tags_json, sr.created_at, usr.full_name AS user_name
         FROM seller_reviews sr JOIN users usr ON usr.id = sr.user_id
         WHERE sr.vendor_id = ? ORDER BY sr.created_at DESC LIMIT 40`,
        [vendorId]
      ),
      u.role === "food_vendor"
        ? query("SELECT * FROM menu_items WHERE vendor_id = ? AND is_available = 1 ORDER BY category ASC, name ASC", [vendorId])
        : Promise.resolve([]),
      u.role === "print_vendor"
        ? query("SELECT * FROM print_rates WHERE vendor_id = ? LIMIT 1", [vendorId])
        : Promise.resolve([]),
      query("SELECT weekly_hours_json, holidays_json FROM store_schedules WHERE user_id = ? LIMIT 1", [vendorId]),
    ]);

    const dist = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    let sum = 0;
    for (const r of sellerReviews) {
      dist[r.rating] = (dist[r.rating] || 0) + 1;
      sum += Number(r.rating);
    }
    const avg = sellerReviews.length > 0 ? Number((sum / sellerReviews.length).toFixed(1)) : 4.7;

    return res.json({
      store: {
        id: u.id,
        name: u.vendor_business_name || u.full_name,
        photoUrl: u.vendor_photo_url || "",
        role: u.role,
        bio: u.bio || "",
        isOnline: Boolean(u.is_online),
        kycVerified: u.vendor_kyc_status === "verified",
        serviceZone: u.service_zone || "Central Hub",
        avgRating: avg,
        reviewCount: sellerReviews.length,
        distribution: dist,
        weeklyHours: schedRows[0] ? safeJsonParse(schedRows[0].weekly_hours_json, null) : null,
        holidays: schedRows[0] ? safeJsonParse(schedRows[0].holidays_json, []) : [],
        printRates: rates[0] ? { bwPerPage: Number(rates[0].bw_per_page), colorPerPage: Number(rates[0].color_per_page), bindingFee: Number(rates[0].binding_fee) } : null,
      },
      branches: branches.map((b) => ({ id: b.id, branchName: b.branch_name, address: b.address, zone: b.zone, phone: b.phone || "" })),
      campaigns: campaigns.map((c) => ({ id: c.id, title: c.title, campaignType: c.campaign_type, discountPct: Number(c.discount_pct), bannerText: c.banner_text || "" })),
      reviews: sellerReviews.map((r) => ({ id: r.id, userName: r.user_name, rating: Number(r.rating), comment: r.comment || "", tags: safeJsonParse(r.tags_json, []) || [], createdAt: r.created_at })),
      menu: menu.map((m) => ({
        id: m.id,
        name: m.name,
        description: m.description || "",
        category: m.category,
        price: Number(m.price),
        isVeg: Boolean(m.is_veg),
        imageUrl: m.image_url || "",
        variants: safeJsonParse(m.variants_json, []) || [],
        addons: safeJsonParse(m.addons_json, []) || [],
      })),
    });
  })
);

// --- 5. Product Q&A (Public read) ---
router.get(
  "/qa/:itemId",
  asyncHandler(async (req, res) => {
    const itemId = Number(req.params.itemId);
    const rows = await query(
      `SELECT q.*, u.full_name AS asker_name, a.full_name AS answerer_name, a.vendor_business_name AS answerer_shop
       FROM product_questions q
       JOIN users u ON u.id = q.user_id
       LEFT JOIN users a ON a.id = q.answered_by
       WHERE q.menu_item_id = ?
       ORDER BY q.answered_at IS NULL ASC, q.helpful_count DESC, q.created_at DESC
       LIMIT 60`,
      [itemId]
    );
    return res.json({
      questions: rows.map((q) => ({
        id: q.id,
        menuItemId: q.menu_item_id,
        askerName: q.asker_name,
        question: q.question,
        answer: q.answer || "",
        answeredByName: q.answerer_shop || q.answerer_name || "",
        answeredRole: q.answered_role || "",
        answeredAt: q.answered_at,
        helpfulCount: Number(q.helpful_count || 0),
        createdAt: q.created_at,
      })),
    });
  })
);

// --- Authenticated Endpoints ---
router.use(requireAuth);

router.post(
  "/stores/:vendorId/reviews",
  asyncHandler(async (req, res) => {
    const vendorId = Number(req.params.vendorId);
    const rating = Math.max(1, Math.min(5, Math.floor(Number(req.body.rating || 5))));
    const comment = String(req.body.comment || "").trim().slice(0, 500);
    const tags = Array.isArray(req.body.tags) ? req.body.tags.map((t) => String(t).slice(0, 30)).slice(0, 5) : [];

    const ins = await query(
      "INSERT INTO seller_reviews (vendor_id, user_id, rating, comment, tags_json) VALUES (?, ?, ?, ?, ?)",
      [vendorId, req.user.id, rating, comment || null, tags.length ? JSON.stringify(tags) : null]
    );
    return res.status(201).json({ review: { id: ins.insertId, rating, comment, tags } });
  })
);

// --- Q&A Write / Answer / Helpful ---
router.post(
  "/qa/:itemId",
  asyncHandler(async (req, res) => {
    const itemId = Number(req.params.itemId);
    const question = String(req.body.question || "").trim().slice(0, 400);
    if (question.length < 5) return res.status(400).json({ message: "Please write a clear question (5+ chars)" });

    const [item] = await query("SELECT id, name, vendor_id FROM menu_items WHERE id = ? LIMIT 1", [itemId]);
    if (!item) return res.status(404).json({ message: "Dish not found" });

    const ins = await query("INSERT INTO product_questions (menu_item_id, user_id, question) VALUES (?, ?, ?)", [itemId, req.user.id, question]);
    await createNotification({
      recipientId: item.vendor_id,
      category: "product_question",
      title: `New Question on ${item.name}`,
      message: `${req.user.full_name} asked: "${question}"`,
      url: `/food/kitchen/${item.vendor_id}/item/${item.id}`,
    });
    return res.status(201).json({ question: { id: ins.insertId, question, answer: "", helpfulCount: 0 } });
  })
);

router.patch(
  "/qa/:qaId/answer",
  asyncHandler(async (req, res) => {
    const qaId = Number(req.params.qaId);
    const answer = String(req.body.answer || "").trim().slice(0, 600);
    if (answer.length < 2) return res.status(400).json({ message: "Answer cannot be empty" });

    const [q] = await query(
      `SELECT q.*, m.vendor_id, m.name AS item_name FROM product_questions q JOIN menu_items m ON m.id = q.menu_item_id WHERE q.id = ? LIMIT 1`,
      [qaId]
    );
    if (!q) return res.status(404).json({ message: "Question not found" });

    const isOwner = req.user.id === q.vendor_id;
    const answeredRole = isOwner ? "seller" : req.user.role === "admin" ? "admin" : "customer";
    await query(
      "UPDATE product_questions SET answer = ?, answered_by = ?, answered_role = ?, answered_at = NOW() WHERE id = ?",
      [answer, req.user.id, answeredRole, qaId]
    );
    await createNotification({
      recipientId: q.user_id,
      category: "product_answer",
      title: `Your question on ${q.item_name} was answered!`,
      message: answer,
      url: `/food/kitchen/${q.vendor_id}/item/${q.menu_item_id}`,
    });
    return res.json({ ok: true, answer, answeredRole });
  })
);

router.post(
  "/qa/:qaId/helpful",
  asyncHandler(async (req, res) => {
    const qaId = Number(req.params.qaId);
    await query("UPDATE product_questions SET helpful_count = helpful_count + 1 WHERE id = ?", [qaId]);
    const [row] = await query("SELECT helpful_count FROM product_questions WHERE id = ? LIMIT 1", [qaId]);
    return res.json({ helpfulCount: Number(row?.helpful_count || 0) });
  })
);

// --- 3. Package Exchange / Pick-Up Returns ---
router.get(
  "/returns",
  asyncHandler(async (req, res) => {
    const isAdmin = req.user.role === "admin";
    const isAgent = req.user.role === "agent";
    const where = isAdmin ? "1=1" : isAgent ? "r.agent_id = ?" : "r.user_id = ?";
    const params = isAdmin ? [] : [req.user.id];

    const rows = await query(
      `SELECT r.*, o.order_code, o.service_type, o.total_amount, u.full_name AS user_name, a.full_name AS agent_name
       FROM return_requests r
       JOIN orders o ON o.id = r.order_id
       JOIN users u ON u.id = r.user_id
       LEFT JOIN users a ON a.id = r.agent_id
       WHERE ${where}
       ORDER BY r.created_at DESC
       LIMIT 100`,
      params
    );

    return res.json({
      returns: rows.map((r) => ({
        id: r.id,
        returnCode: r.return_code,
        orderId: r.order_id,
        orderCode: r.order_code,
        serviceType: r.service_type,
        orderTotal: Number(r.total_amount),
        userName: r.user_name,
        agentId: r.agent_id,
        agentName: r.agent_name || "",
        requestType: r.request_type,
        reason: r.reason,
        pickupAddress: r.pickup_address,
        scheduledSlot: r.scheduled_slot || "",
        status: r.status,
        refundAmount: Number(r.refund_amount || 0),
        adminNote: r.admin_note || "",
        createdAt: r.created_at,
      })),
    });
  })
);

router.post(
  "/returns",
  asyncHandler(async (req, res) => {
    const orderId = Number(req.body.orderId);
    const requestType = ["return_pickup", "exchange", "refund_only"].includes(req.body.requestType) ? req.body.requestType : "return_pickup";
    const reason = String(req.body.reason || "").trim().slice(0, 240);
    const scheduledSlot = String(req.body.scheduledSlot || "Today • 16:00 - 19:00").trim().slice(0, 80);

    if (!orderId || !reason) return res.status(400).json({ message: "Select an order and enter a reason" });
    const [ord] = await query("SELECT * FROM orders WHERE id = ? LIMIT 1", [orderId]);
    if (!ord) return res.status(404).json({ message: "Order not found" });
    if (ord.customer_id !== req.user.id && req.user.role !== "admin") {
      return res.status(403).json({ message: "Not authorized to request a return for this order" });
    }
    if (ord.status !== "delivered") {
      return res.status(400).json({ message: "Returns or exchanges can only be requested for delivered orders" });
    }

    const pickupAddress = String(req.body.pickupAddress || ord.drop_location || "").trim().slice(0, 255);
    const returnCode = `RET-${crypto.randomInt(10000, 99999)}-${String(Date.now()).slice(-3)}`;

    const ins = await query(
      "INSERT INTO return_requests (return_code, order_id, user_id, request_type, reason, pickup_address, scheduled_slot, status) VALUES (?, ?, ?, ?, ?, ?, ?, 'requested')",
      [returnCode, orderId, req.user.id, requestType, reason, pickupAddress, scheduledSlot]
    );

    await query("INSERT INTO order_events (order_id, status, note, actor_id) VALUES (?, ?, ?, ?)", [
      orderId,
      ord.status,
      `${requestType === "exchange" ? "Exchange" : "Return pickup"} requested (${returnCode}): ${reason}`,
      req.user.id,
    ]);

    return res.status(201).json({
      returnRequest: { id: ins.insertId, returnCode, orderId, requestType, reason, pickupAddress, scheduledSlot, status: "requested" },
    });
  })
);

router.patch(
  "/returns/:id",
  requireRole("admin", "agent"),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const [ret] = await query("SELECT * FROM return_requests WHERE id = ? LIMIT 1", [id]);
    if (!ret) return res.status(404).json({ message: "Return request not found" });

    const isAdmin = req.user.role === "admin";
    const status = String(req.body.status || ret.status);
    const valid = isAdmin
      ? ["requested", "approved", "pickup_scheduled", "picked_up", "completed", "rejected"]
      : ["picked_up", "completed"];
    if (!valid.includes(status)) return res.status(403).json({ message: "Invalid status transition for your role" });
    if (!isAdmin && ret.agent_id !== req.user.id) return res.status(403).json({ message: "Not assigned to this pickup" });

    const agentId = isAdmin && req.body.agentId ? Number(req.body.agentId) : ret.agent_id;
    const adminNote = isAdmin && req.body.adminNote !== undefined ? String(req.body.adminNote).trim().slice(0, 300) : ret.admin_note;
    const refundAmount = isAdmin ? Math.max(0, Number(req.body.refundAmount || 0)) : 0;

    let refundInfo = null;
    if (isAdmin && refundAmount > 0 && status === "completed") {
      const [ord] = await query("SELECT * FROM orders WHERE id = ? LIMIT 1", [ret.order_id]);
      if (ord) refundInfo = await processOrderRefund(ord, refundAmount, `Return ${ret.return_code}`, req.user.id);
    }

    await query(
      "UPDATE return_requests SET status = ?, agent_id = ?, admin_note = ?, refund_amount = refund_amount + ? WHERE id = ?",
      [status, agentId || null, adminNote || null, refundInfo?.amount || 0, id]
    );

    await createNotification({
      recipientId: ret.user_id,
      orderId: ret.order_id,
      category: "return_update",
      title: `Return ${ret.return_code}: ${status.replaceAll("_", " ")}`,
      message: `${ret.request_type === "exchange" ? "Exchange" : "Return"} status updated to ${status.replaceAll("_", " ")}.${refundInfo?.amount ? ` Refunded ₹${refundInfo.amount}.` : ""}`,
      url: "/returns",
    });

    if (isAdmin) {
      await recordAuditLog(req, { action: "return_updated", targetType: "return_request", targetId: id, details: { status, agentId, refundAmount } });
    }
    return res.json({ status, refund: refundInfo });
  })
);

export default router;

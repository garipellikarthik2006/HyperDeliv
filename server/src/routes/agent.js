import { Router } from "express";
import { query } from "../db.js";
import { asyncHandler, requireAuth, requireRole } from "../middleware/auth.js";
import { SERVICE_ZONES, optimizeStopSequence } from "../utils/dispatch.js";

const router = Router();
router.use(requireAuth, requireRole("agent"));

router.patch(
  "/availability",
  asyncHandler(async (req, res) => {
    const isOnline = req.body.isOnline ? 1 : 0;
    const lat = req.body.lat !== undefined && req.body.lat !== null ? Number(req.body.lat) : null;
    const lng = req.body.lng !== undefined && req.body.lng !== null ? Number(req.body.lng) : null;

    if (lat !== null && lng !== null && Number.isFinite(lat) && Number.isFinite(lng)) {
      await query(
        "UPDATE users SET is_online = ?, current_lat = ?, current_lng = ? WHERE id = ?",
        [isOnline, lat, lng, req.user.id]
      );
    } else {
      await query("UPDATE users SET is_online = ? WHERE id = ?", [isOnline, req.user.id]);
    }

    return res.json({ isOnline: Boolean(isOnline), lat, lng });
  })
);

router.get(
  "/earnings",
  asyncHandler(async (req, res) => {
    const summaryRows = await query(
      `SELECT
         COUNT(*) AS assigned_orders,
         SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END) AS completed_deliveries,
         SUM(CASE WHEN status IN ('accepted','preparing','ready_for_pickup','picked_up','out_for_delivery') THEN 1 ELSE 0 END) AS active_deliveries,
         COALESCE(SUM(CASE WHEN status = 'delivered' THEN delivery_fee + COALESCE(tip_amount, 0) + CASE WHEN service_type = 'courier' THEN subtotal * 0.6 ELSE 0 END ELSE 0 END), 0) AS total_earned,
         COALESCE(SUM(CASE WHEN status = 'delivered' THEN COALESCE(tip_amount, 0) ELSE 0 END), 0) AS total_tips
       FROM orders WHERE agent_id = ?`,
      [req.user.id]
    );

    const recent = await query(
      `SELECT order_code, service_type, delivery_fee, COALESCE(tip_amount, 0) AS tip_amount, subtotal, pickup_location, drop_location, delivered_at
       FROM orders
       WHERE agent_id = ? AND status = 'delivered'
       ORDER BY delivered_at DESC
       LIMIT 20`,
      [req.user.id]
    );

    const s = summaryRows[0];
    return res.json({
      earnings: {
        assignedOrders: Number(s.assigned_orders || 0),
        completedDeliveries: Number(s.completed_deliveries || 0),
        activeDeliveries: Number(s.active_deliveries || 0),
        totalEarned: Number(Number(s.total_earned || 0).toFixed(2)),
        totalTips: Number(Number(s.total_tips || 0).toFixed(2)),
        history: recent.map((r) => ({
          orderCode: r.order_code,
          serviceType: r.service_type,
          tipAmount: Number(r.tip_amount || 0),
          amount: Number(
            (
              Number(r.delivery_fee) +
              Number(r.tip_amount || 0) +
              (r.service_type === "courier" ? Number(r.subtotal) * 0.6 : 0)
            ).toFixed(2)
          ),
          pickupLocation: r.pickup_location,
          dropLocation: r.drop_location,
          deliveredAt: r.delivered_at,
        })),
      },
    });
  })
);

router.patch(
  "/shift",
  asyncHandler(async (req, res) => {
    const serviceZone = SERVICE_ZONES.includes(req.body.serviceZone)
      ? req.body.serviceZone
      : req.user.service_zone || "Central Hub";
    const shiftStart = /^\d{2}:\d{2}$/.test(String(req.body.shiftStart || ""))
      ? String(req.body.shiftStart)
      : req.user.shift_start || "09:00";
    const shiftEnd = /^\d{2}:\d{2}$/.test(String(req.body.shiftEnd || ""))
      ? String(req.body.shiftEnd)
      : req.user.shift_end || "21:00";
    const validDays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    const shiftDays = Array.isArray(req.body.shiftDays)
      ? req.body.shiftDays.filter((d) => validDays.includes(d))
      : ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

    await query(
      "UPDATE users SET service_zone = ?, shift_start = ?, shift_end = ?, shift_days_json = ? WHERE id = ?",
      [serviceZone, shiftStart, shiftEnd, JSON.stringify(shiftDays), req.user.id]
    );
    return res.json({ serviceZone, shiftStart, shiftEnd, shiftDays });
  })
);

router.get(
  "/optimized-route",
  asyncHandler(async (req, res) => {
    const orders = await query(
      `SELECT id, order_code, service_type, status, batch_id,
              pickup_location, pickup_lat, pickup_lng, drop_location, drop_lat, drop_lng
       FROM orders
       WHERE agent_id = ? AND status IN ('accepted','preparing','ready_for_pickup','picked_up','out_for_delivery')
       ORDER BY created_at ASC`,
      [req.user.id]
    );
    if (orders.length === 0) {
      return res.json({ orderedStops: [], totalDistanceKm: 0, naiveDistanceKm: 0, savedDistanceKm: 0 });
    }
    const startLat = req.user.current_lat !== null ? Number(req.user.current_lat) : 17.4325;
    const startLng = req.user.current_lng !== null ? Number(req.user.current_lng) : 78.4071;
    return res.json(optimizeStopSequence(orders, startLat, startLng));
  })
);

export default router;

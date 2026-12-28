import { Router } from "express";
import { query } from "../db.js";
import { asyncHandler, requireAuth } from "../middleware/auth.js";
import { safeJsonParse } from "../utils/helpers.js";
import { getEmailConfig, getSmsConfig, getWhatsAppConfig } from "../utils/notifications.js";
import { getPublicVapidKey, sendPushToUser } from "../utils/webPush.js";

const router = Router();
router.use(requireAuth);

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const rows = await query(
      `SELECT n.*, o.order_code, o.service_type, o.status AS order_status
       FROM dispatch_notifications n
       LEFT JOIN orders o ON o.id = n.order_id
       WHERE n.recipient_id = ?
       ORDER BY n.created_at DESC, n.id DESC
       LIMIT 60`,
      [req.user.id]
    );

    const unreadCount = rows.filter((r) => !r.is_read).length;
    const smsCfg = getSmsConfig();
    const waCfg = getWhatsAppConfig();
    const emailConfigured = getEmailConfig().configured;

    return res.json({
      unreadCount,
      smsConfigured: smsCfg.configured,
      smsProvider: smsCfg.provider || "none",
      whatsappConfigured: waCfg.configured,
      whatsappProvider: waCfg.provider || "none",
      emailConfigured,
      notifications: rows.map((r) => ({
        id: r.id,
        orderId: r.order_id,
        orderCode: r.order_code || "",
        serviceType: r.service_type || "",
        orderStatus: r.order_status || "",
        category: r.category,
        title: r.title,
        message: r.message,
        payload: safeJsonParse(r.payload_json, null),
        channel: r.channel,
        smsStatus: r.sms_status || "",
        isRead: Boolean(r.is_read),
        createdAt: r.created_at,
      })),
    });
  })
);

router.post(
  "/read-all",
  asyncHandler(async (req, res) => {
    await query("UPDATE dispatch_notifications SET is_read = 1 WHERE recipient_id = ?", [
      req.user.id,
    ]);
    return res.json({ ok: true });
  })
);

router.patch(
  "/:id/read",
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    await query(
      "UPDATE dispatch_notifications SET is_read = 1 WHERE id = ? AND recipient_id = ?",
      [id, req.user.id]
    );
    return res.json({ ok: true });
  })
);

router.get("/push/public-key", (_req, res) => {
  res.json(getPublicVapidKey());
});

router.post(
  "/push/subscribe",
  asyncHandler(async (req, res) => {
    const endpoint = String(req.body.endpoint || "").trim();
    const p256dh = String(req.body.keys?.p256dh || "").trim();
    const auth = String(req.body.keys?.auth || "").trim();
    if (!endpoint || !p256dh || !auth) {
      return res.status(400).json({ message: "Valid push subscription keys are required" });
    }
    await query(
      `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), p256dh = VALUES(p256dh), auth = VALUES(auth)`,
      [req.user.id, endpoint.slice(0, 500), p256dh.slice(0, 255), auth.slice(0, 255), String(req.headers["user-agent"] || "").slice(0, 300)]
    );
    return res.status(201).json({ subscribed: true });
  })
);

router.delete(
  "/push/unsubscribe",
  asyncHandler(async (req, res) => {
    const endpoint = String(req.body.endpoint || "").trim();
    if (endpoint) {
      await query("DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?", [req.user.id, endpoint]);
    } else {
      await query("DELETE FROM push_subscriptions WHERE user_id = ?", [req.user.id]);
    }
    return res.json({ ok: true });
  })
);

router.post(
  "/push/test",
  asyncHandler(async (req, res) => {
    const result = await sendPushToUser(req.user.id, {
      title: "HyperDeliv Push Working!",
      body: "You'll receive instant order updates, rider arrival alerts, and OTP notifications.",
      url: "/notifications",
    });
    return res.json(result);
  })
);

export default router;

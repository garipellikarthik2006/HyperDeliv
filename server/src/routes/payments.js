import crypto from "crypto";
import Razorpay from "razorpay";
import { Router } from "express";
import { query } from "../db.js";
import { asyncHandler, requireAuth } from "../middleware/auth.js";

const router = Router();

function isPlaceholder(value) {
  return (
    !value ||
    /^rzp_(test|live)_1234567890/i.test(value) ||
    /your_|change_me|replace_with|example/i.test(value)
  );
}

export function getRazorpayConfig() {
  const keyId = String(process.env.RAZORPAY_KEY_ID || "").trim();
  const keySecret = String(process.env.RAZORPAY_KEY_SECRET || "").trim();
  const webhookSecret = String(process.env.RAZORPAY_WEBHOOK_SECRET || "").trim();
  const configured =
    /^rzp_(test|live)_[A-Za-z0-9]+$/.test(keyId) &&
    !isPlaceholder(keyId) &&
    !isPlaceholder(keySecret);

  return {
    configured,
    mode: configured ? (keyId.startsWith("rzp_live_") ? "live" : "test") : null,
    keyId,
    keySecret,
    webhookSecret: !isPlaceholder(webhookSecret) ? webhookSecret : "",
  };
}

function createRazorpayClient(cfg) {
  return new Razorpay({
    key_id: cfg.keyId,
    key_secret: cfg.keySecret,
  });
}

function verifyHmacHex(payload, receivedSignature, secret) {
  if (!payload || !receivedSignature || !secret) return false;
  const expected = crypto.createHmac("sha256", secret).update(payload).digest("hex");
  const expectedBuf = Buffer.from(expected, "utf8");
  const receivedBuf = Buffer.from(String(receivedSignature), "utf8");
  if (expectedBuf.length !== receivedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, receivedBuf);
}

function normalizeOnlineMethod(method, fallback = "upi") {
  if (method === "upi" || method === "card") return method;
  if (fallback === "upi" || fallback === "card") return fallback;
  return "upi";
}

function formatServiceLabel(serviceType) {
  if (serviceType === "food") return "Food Delivery";
  if (serviceType === "print") return "Document Printing";
  if (serviceType === "courier") return "Parcel Courier";
  return "HyperDeliv Order";
}

async function markOrderPaid({ orderId, razorpayOrderId, razorpayPaymentId, signature, method, actorId, sourceLabel }) {
  await query(
    `UPDATE payments
     SET razorpay_payment_id = COALESCE(?, razorpay_payment_id),
         razorpay_signature = COALESCE(?, razorpay_signature),
         method = COALESCE(?, method),
         status = 'paid',
         failure_reason = NULL
     WHERE order_id = ? AND razorpay_order_id = ?`,
    [razorpayPaymentId || null, signature || null, method || null, orderId, razorpayOrderId]
  );

  const [order] = await query("SELECT status, payment_status, payment_ref FROM orders WHERE id = ? LIMIT 1", [
    orderId,
  ]);
  if (!order) return;

  const alreadyPaidWithSameRef =
    order.payment_status === "paid" && order.payment_ref === razorpayPaymentId;

  await query(
    `UPDATE orders
     SET payment_method = ?,
         payment_status = 'paid',
         payment_ref = ?
     WHERE id = ?`,
    [normalizeOnlineMethod(method), razorpayPaymentId, orderId]
  );

  if (!alreadyPaidWithSameRef) {
    await query(
      "INSERT INTO order_events (order_id, status, note, actor_id) VALUES (?, ?, ?, ?)",
      [
        orderId,
        order.status,
        `${sourceLabel} (${razorpayPaymentId})`,
        actorId || null,
      ]
    );
  }
}

// Public Razorpay webhook endpoint (authenticated via x-razorpay-signature)
router.post(
  "/webhook",
  asyncHandler(async (req, res) => {
    const cfg = getRazorpayConfig();
    if (!cfg.webhookSecret) {
      return res.status(503).json({ message: "Razorpay webhook secret is not configured" });
    }

    const signature = req.get("x-razorpay-signature");
    const rawBody = req.rawBody || "";
    if (!verifyHmacHex(rawBody, signature, cfg.webhookSecret)) {
      return res.status(400).json({ message: "Invalid webhook signature" });
    }

    const eventType = String(req.body?.event || "");
    const paymentEntity = req.body?.payload?.payment?.entity || null;
    const orderEntity = req.body?.payload?.order?.entity || null;
    const razorpayOrderId = paymentEntity?.order_id || orderEntity?.id || "";
    const razorpayPaymentId = paymentEntity?.id || "";

    if (!razorpayOrderId) {
      return res.json({ received: true });
    }

    const paymentRows = await query(
      "SELECT * FROM payments WHERE razorpay_order_id = ? LIMIT 1",
      [razorpayOrderId]
    );
    if (paymentRows.length === 0) {
      return res.json({ received: true });
    }
    const paymentRecord = paymentRows[0];

    if ((eventType === "payment.captured" || eventType === "order.paid") && razorpayPaymentId) {
      const rzpMethod = paymentEntity?.method === "card" ? "card" : "upi";
      await markOrderPaid({
        orderId: paymentRecord.order_id,
        razorpayOrderId,
        razorpayPaymentId,
        signature: null,
        method: rzpMethod,
        actorId: null,
        sourceLabel: "Payment confirmed via Razorpay webhook",
      });
    } else if (eventType === "payment.failed") {
      const reason = String(paymentEntity?.error_description || "Payment failed").slice(0, 300);
      await query(
        "UPDATE payments SET status = 'failed', failure_reason = ? WHERE id = ? AND status = 'created'",
        [reason, paymentRecord.id]
      );
    }

    return res.json({ received: true });
  })
);

router.use(requireAuth);

router.get(
  "/config",
  asyncHandler(async (_req, res) => {
    const cfg = getRazorpayConfig();
    return res.json({
      configured: cfg.configured,
      mode: cfg.mode,
      keyId: cfg.configured ? cfg.keyId : null,
    });
  })
);

router.post(
  "/create-order",
  asyncHandler(async (req, res) => {
    const cfg = getRazorpayConfig();
    if (!cfg.configured) {
      return res.status(503).json({
        code: "RAZORPAY_NOT_CONFIGURED",
        message:
          "Razorpay is not configured on the server yet. Add valid RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET to .env and restart the backend, or choose Cash on Delivery.",
      });
    }

    const orderCode = String(req.body.orderCode || "").trim();
    const orderId = Number(req.body.orderId || 0);
    const preferredMethod = normalizeOnlineMethod(req.body.method);

    const rows = await query(
      orderId > 0
        ? `SELECT o.*, c.full_name AS customer_name, c.email AS customer_email, c.phone AS customer_phone
           FROM orders o
           JOIN users c ON c.id = o.customer_id
           WHERE o.id = ? LIMIT 1`
        : `SELECT o.*, c.full_name AS customer_name, c.email AS customer_email, c.phone AS customer_phone
           FROM orders o
           JOIN users c ON c.id = o.customer_id
           WHERE o.order_code = ? LIMIT 1`,
      [orderId > 0 ? orderId : orderCode]
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: "Order not found" });
    }

    const order = rows[0];
    if (order.customer_id !== req.user.id && req.user.role !== "admin") {
      return res.status(403).json({ message: "Not authorized to pay for this order" });
    }
    if (order.status === "cancelled") {
      return res.status(400).json({ message: "Cannot pay for a cancelled order" });
    }
    if (order.payment_status === "paid") {
      return res.status(409).json({
        message: "Order is already paid",
        paymentStatus: "paid",
        paymentRef: order.payment_ref,
      });
    }

    const amountPaise = Math.round(Number(order.total_amount) * 100);
    if (!Number.isFinite(amountPaise) || amountPaise < 100) {
      return res.status(400).json({ message: "Order amount must be at least ₹1.00 for online payment" });
    }

    let rzpOrder;
    try {
      const razorpay = createRazorpayClient(cfg);
      rzpOrder = await razorpay.orders.create({
        amount: amountPaise,
        currency: "INR",
        receipt: String(order.order_code).slice(0, 40),
        notes: {
          orderId: String(order.id),
          orderCode: String(order.order_code),
          serviceType: String(order.service_type),
          preferredMethod,
        },
      });
    } catch (err) {
      const description =
        err?.error?.description ||
        err?.message ||
        "Unable to initialize payment with Razorpay";
      console.error("Razorpay create-order error:", description);
      return res.status(502).json({
        code: "RAZORPAY_ORDER_FAILED",
        message: `Razorpay error: ${description}`,
      });
    }

    await query(
      `INSERT INTO payments
         (order_id, user_id, provider, razorpay_order_id, amount_paise, currency, method, status)
       VALUES (?, ?, 'razorpay', ?, ?, ?, ?, 'created')`,
      [
        order.id,
        req.user.id,
        rzpOrder.id,
        rzpOrder.amount,
        rzpOrder.currency || "INR",
        preferredMethod,
      ]
    );

    return res.status(201).json({
      keyId: cfg.keyId,
      mode: cfg.mode,
      razorpayOrderId: rzpOrder.id,
      amount: rzpOrder.amount,
      currency: rzpOrder.currency || "INR",
      orderCode: order.order_code,
      serviceType: order.service_type,
      description: `${formatServiceLabel(order.service_type)} • ${order.order_code}`,
      prefill: {
        name: order.customer_name || req.user.full_name || "",
        email: order.customer_email || req.user.email || "",
        contact: order.customer_phone || req.user.phone || "",
      },
    });
  })
);

router.post(
  "/verify",
  asyncHandler(async (req, res) => {
    const cfg = getRazorpayConfig();
    if (!cfg.configured) {
      return res.status(503).json({
        code: "RAZORPAY_NOT_CONFIGURED",
        message: "Razorpay gateway is not configured on the server.",
      });
    }

    const orderCode = String(req.body.orderCode || "").trim();
    const razorpayOrderId = String(req.body.razorpay_order_id || "").trim();
    const razorpayPaymentId = String(req.body.razorpay_payment_id || "").trim();
    const razorpaySignature = String(req.body.razorpay_signature || "").trim();
    const method = req.body.method;

    if (!orderCode || !razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
      return res.status(400).json({ message: "Missing required Razorpay verification fields" });
    }

    const orderRows = await query("SELECT * FROM orders WHERE order_code = ? LIMIT 1", [orderCode]);
    if (orderRows.length === 0) {
      return res.status(404).json({ message: "Order not found" });
    }

    const order = orderRows[0];
    if (order.customer_id !== req.user.id && req.user.role !== "admin") {
      return res.status(403).json({ message: "Not authorized to verify this payment" });
    }

    const paymentRows = await query(
      "SELECT * FROM payments WHERE order_id = ? AND razorpay_order_id = ? LIMIT 1",
      [order.id, razorpayOrderId]
    );
    if (paymentRows.length === 0) {
      return res.status(404).json({ message: "Matching payment attempt not found for this order" });
    }

    const paymentRecord = paymentRows[0];
    if (paymentRecord.status === "paid" && paymentRecord.razorpay_payment_id === razorpayPaymentId) {
      return res.json({
        verified: true,
        message: "Payment already verified",
        paymentStatus: "paid",
        paymentRef: razorpayPaymentId,
        amount: Number(order.total_amount),
      });
    }

    const expectedPayload = `${razorpayOrderId}|${razorpayPaymentId}`;
    const isValid = verifyHmacHex(expectedPayload, razorpaySignature, cfg.keySecret);

    if (!isValid) {
      await query(
        "UPDATE payments SET status = 'failed', failure_reason = ? WHERE id = ?",
        ["Invalid HMAC-SHA256 signature", paymentRecord.id]
      );
      await query(
        "INSERT INTO order_events (order_id, status, note, actor_id) VALUES (?, ?, ?, ?)",
        [order.id, order.status, "Razorpay signature verification failed", req.user.id]
      );
      return res.status(400).json({ message: "Payment signature verification failed" });
    }

    const finalMethod = normalizeOnlineMethod(method, paymentRecord.method || order.payment_method);

    await markOrderPaid({
      orderId: order.id,
      razorpayOrderId,
      razorpayPaymentId,
      signature: razorpaySignature,
      method: finalMethod,
      actorId: req.user.id,
      sourceLabel: "Payment verified via Razorpay",
    });

    return res.json({
      verified: true,
      message: "Payment verified and confirmed",
      paymentStatus: "paid",
      paymentRef: razorpayPaymentId,
      amount: Number(order.total_amount),
    });
  })
);

router.post(
  "/failed",
  asyncHandler(async (req, res) => {
    const orderCode = String(req.body.orderCode || "").trim();
    const razorpayOrderId = String(req.body.razorpay_order_id || "").trim();
    const reason = String(req.body.reason || "Payment failed or cancelled").trim().slice(0, 300);

    if (!orderCode || !razorpayOrderId) {
      return res.status(400).json({ message: "orderCode and razorpay_order_id are required" });
    }

    const orderRows = await query("SELECT * FROM orders WHERE order_code = ? LIMIT 1", [orderCode]);
    if (orderRows.length === 0) {
      return res.status(404).json({ message: "Order not found" });
    }
    const order = orderRows[0];
    if (order.customer_id !== req.user.id && req.user.role !== "admin") {
      return res.status(403).json({ message: "Not authorized" });
    }

    const updateRes = await query(
      `UPDATE payments
       SET status = 'failed', failure_reason = ?
       WHERE order_id = ? AND razorpay_order_id = ? AND status = 'created'`,
      [reason, order.id, razorpayOrderId]
    );

    if (updateRes.affectedRows > 0) {
      await query(
        "INSERT INTO order_events (order_id, status, note, actor_id) VALUES (?, ?, ?, ?)",
        [order.id, order.status, `Online payment attempt failed: ${reason}`.slice(0, 250), req.user.id]
      );
    }

    return res.json({ recorded: true });
  })
);

export default router;

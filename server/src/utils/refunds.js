import Razorpay from "razorpay";
import { query } from "../db.js";

function getRazorpayClient() {
  const keyId = String(process.env.RAZORPAY_KEY_ID || "").trim();
  const keySecret = String(process.env.RAZORPAY_KEY_SECRET || "").trim();
  if (!keyId || !keySecret || /your_|change_me|example/i.test(keyId)) return null;
  return new Razorpay({ key_id: keyId, key_secret: keySecret });
}

/**
 * Refunds an order via real Razorpay Refunds API when eligible,
 * or credits the customer's In-App Wallet atomically for wallet/demo payments.
 */
export async function processOrderRefund(order, amount, reason = "Order refund", actorId = null) {
  const safeAmt = Number(Math.max(0, Number(amount || 0)).toFixed(2));
  if (safeAmt <= 0) {
    return { refunded: false, amount: 0, status: "none", ref: "", message: "No refundable paid balance." };
  }

  let refundStatus = "credited_wallet";
  let refundRef = `WLT-REF-${String(Date.now()).slice(-6)}`;
  let methodNote = "credited to HyperDeliv Wallet";

  const isRazorpayPay =
    order.payment_status === "paid" &&
    String(order.payment_ref || "").startsWith("pay_");

  if (isRazorpayPay) {
    const client = getRazorpayClient();
    if (client) {
      try {
        const rpRefund = await client.payments.refund(order.payment_ref, {
          amount: Math.round(safeAmt * 100),
          notes: { orderCode: order.order_code, reason: String(reason).slice(0, 120) },
        });
        refundStatus = "processed";
        refundRef = rpRefund.id;
        methodNote = `refunded via Razorpay (${rpRefund.id})`;
      } catch (err) {
        console.warn("Razorpay refund fallback to wallet:", err.message);
        refundStatus = "credited_wallet";
        methodNote = `Razorpay refund unavailable (${err.message}); credited to HyperDeliv Wallet`;
      }
    }
  }

  if (refundStatus === "credited_wallet") {
    await query(
      "UPDATE users SET wallet_balance = wallet_balance + ? WHERE id = ?",
      [safeAmt, order.customer_id]
    );
    await query(
      `INSERT INTO wallet_transactions (user_id, order_id, tx_type, amount, category, description)
       VALUES (?, ?, 'credit', ?, 'refund', ?)`,
      [order.customer_id, order.id, safeAmt, `Refund for ${order.order_code}: ${String(reason).slice(0, 120)}`]
    );
  }

  const totalRefunded = Number((Number(order.refund_amount || 0) + safeAmt).toFixed(2));
  const fullRefund = totalRefunded >= Number(order.total_amount) - 0.5;

  await query(
    `UPDATE orders
     SET refund_amount = ?,
         refund_ref = ?,
         refund_status = ?,
         payment_status = CASE WHEN ? THEN 'refunded' ELSE payment_status END
     WHERE id = ?`,
    [totalRefunded, refundRef, refundStatus, fullRefund ? 1 : 0, order.id]
  );

  await query(
    "INSERT INTO order_events (order_id, status, note, actor_id) VALUES (?, ?, ?, ?)",
    [order.id, order.status, `Refund ₹${safeAmt.toFixed(2)} ${methodNote}`, actorId]
  );

  return {
    refunded: true,
    amount: safeAmt,
    status: refundStatus,
    ref: refundRef,
    message: `₹${safeAmt.toFixed(2)} ${methodNote}`,
  };
}

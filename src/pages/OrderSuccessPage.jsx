import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowRight, CheckCircle2, ClipboardList, Clock, CreditCard, FileDown, ShieldCheck } from "lucide-react";
import { apiRequest, downloadOrderInvoice } from "../lib/api.js";
import { payOrderWithRazorpay } from "../lib/razorpay.js";
import { useToast } from "../context/ToastContext.jsx";
import { formatCurrency, formatDateTime, formatService } from "../lib/format.js";
import { getOrderEta } from "../lib/eta.js";

export default function OrderSuccessPage() {
  const { orderCode } = useParams();
  const { toast } = useToast();
  const [order, setOrder] = useState(null);
  const [paying, setPaying] = useState(false);

  const loadOrder = useCallback(() => {
    apiRequest(`/orders/${encodeURIComponent(orderCode)}`)
      .then((d) => setOrder(d.order))
      .catch(() => {});
  }, [orderCode]);

  useEffect(() => {
    loadOrder();
  }, [loadOrder]);

  const handleCompletePayment = async () => {
    if (!order) return;
    setPaying(true);
    try {
      const result = await payOrderWithRazorpay({
        orderCode: order.orderCode,
        method: order.paymentMethod === "card" ? "card" : "upi",
        onFailed: (reason) => toast(`Payment failed: ${reason}`, "error"),
      });
      if (result.status === "paid") {
        toast(`Payment verified (${result.paymentRef})`, "success");
        loadOrder();
      } else {
        toast("Payment window closed before completion.", "info");
      }
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setPaying(false);
    }
  };

  const awaitingOnlinePayment =
    order && order.paymentStatus === "pending" && ["upi", "card"].includes(order.paymentMethod) && order.status !== "cancelled";
  const eta = order ? getOrderEta(order) : null;

  return (
    <div className="wrap" style={{ paddingTop: "1rem", paddingBottom: "3rem" }}>
      <div className="card success-card">
        <div className="success-grid">
          <div className="stack-lg" style={{ textAlign: "center" }}>
            <div>
              <div className="success-icon-circle">
                {awaitingOnlinePayment ? <Clock size={38} /> : <CheckCircle2 size={38} />}
              </div>
              <h1 style={{ fontSize: "clamp(1.7rem, 2.6vw, 2.15rem)" }}>
                {awaitingOnlinePayment ? "Order Placed — Payment Pending" : "Order Confirmed!"}
              </h1>
              <p className="text-secondary text-sm" style={{ marginTop: "0.45rem" }}>
                Your {order ? formatService(order.serviceType).toLowerCase() : ""} order{" "}
                <span className="order-code-pill" style={{ marginInline: "0.2rem" }}>{orderCode}</span>{" "}
                {awaitingOnlinePayment
                  ? "is waiting for online payment confirmation."
                  : "has been placed successfully."}
              </p>
            </div>

            {eta && eta.state !== "cancelled" && (
              <div
                style={{
                  padding: "1rem 1.25rem",
                  borderRadius: "var(--radius)",
                  background: "var(--emerald-soft)",
                  border: "1px solid rgba(12, 154, 99, 0.25)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "1rem",
                  flexWrap: "wrap",
                  textAlign: "left",
                }}
              >
                <div className="row" style={{ gap: "0.75rem" }}>
                  <span className="kpi-icon kpi-icon-green" style={{ width: 42, height: 42 }}>
                    <Clock size={20} />
                  </span>
                  <div>
                    <div className="text-xs font-bold text-success" style={{ textTransform: "uppercase", letterSpacing: "0.05em" }}>
                      Estimated Arrival Time
                    </div>
                    <div style={{ fontSize: "1.2rem", fontWeight: 800, color: "var(--ink)" }}>
                      {eta.headline}
                    </div>
                  </div>
                </div>
                <span className="badge badge-success">~{eta.totalMinutes || order?.estimatedMinutes || 30} min total</span>
              </div>
            )}

            {order && !["delivered", "cancelled"].includes(order.status) && (
              <div className="otp-hero">
                <div className="text-sm font-semibold">
                  {order.otpSmsStatus === "awaiting_vendor"
                    ? `Vendor Will Send Handover OTP via ${order.otpChannel === "email" ? "Email" : "SMS"}`
                    : `Handover OTP Sent via ${order.otpChannel === "email" ? "Email" : "SMS"}`}
                </div>
                <div className="text-sm font-bold" style={{ marginTop: "0.45rem", fontSize: "1.15rem" }}>
                  {order.otpChannel === "email"
                    ? order.otpEmailMasked || "Your Registered Email"
                    : order.otpPhoneMasked || "Your Registered Mobile"}
                </div>
                <div className="text-xs" style={{ opacity: 0.92, marginTop: "0.35rem" }}>
                  {order.otpSmsStatus === "sent"
                    ? `Check your ${order.otpChannel === "email" ? "email inbox" : "SMS messages"}. Read the 4-digit OTP aloud to the delivery agent only after receiving your order.`
                    : order.otpSmsStatus === "awaiting_vendor"
                    ? `${order.vendorName || "The vendor"} will trigger your 4-digit handover OTP from HyperDeliv when dispatching your order.`
                    : "For your security, the 4-digit OTP is never shown inside the app. Once Gmail SMTP keys are configured in .env, it will arrive straight in your inbox."}
                </div>
              </div>
            )}

            <div className="row" style={{ justifyContent: "center", flexWrap: "wrap" }}>
              <Link to={`/tracking/${orderCode}`} className="btn btn-primary btn-lg">
                Track Order Live <ArrowRight size={16} />
              </Link>
              <Link to="/orders" className="btn btn-outline btn-lg">
                <ClipboardList size={16} /> My Orders
              </Link>
              {order && (
                <button
                  type="button"
                  className="btn btn-secondary btn-lg"
                  onClick={() => downloadOrderInvoice(order.id, order.orderCode).catch((e) => toast(e.message, "error"))}
                >
                  <FileDown size={16} /> Download GST Invoice
                </button>
              )}
            </div>
          </div>

          <div className="card stack" style={{ background: "var(--surface-alt)", boxShadow: "none" }}>
            <h3 className="card-title">Order Receipt</h3>
            {order ? (
              <div className="stack-sm">
                <div className="summary-row">
                  <span>Service</span>
                  <strong style={{ textAlign: "right" }}>{formatService(order.serviceType)}</strong>
                </div>
                <div className="summary-row">
                  <span>Drop-off</span>
                  <strong style={{ textAlign: "right" }}>{order.dropLocation}</strong>
                </div>
                <div className="summary-row">
                  <span>Scheduled</span>
                  <span>{order.scheduledFor ? formatDateTime(order.scheduledFor) : "ASAP"}</span>
                </div>
                <div className="summary-row">
                  <span>Payment</span>
                  <span className={`badge ${order.paymentStatus === "paid" ? "badge-paid" : "badge-pending"}`}>
                    {order.paymentMethod.toUpperCase()} • {order.paymentStatus}
                  </span>
                </div>
                {order.paymentRef && (
                  <div className="summary-row">
                    <span>Payment Ref</span>
                    <span className="mono text-xs">{order.paymentRef}</span>
                  </div>
                )}
                {order.emiPlan && (
                  <div className="summary-row">
                    <span>EMI Plan</span>
                    <span className="text-xs font-semibold">{order.emiPlan}</span>
                  </div>
                )}
                {order.payLaterDueAt && (
                  <div className="summary-row">
                    <span>Pay-Later Due</span>
                    <span className="text-xs font-semibold">{formatDateTime(order.payLaterDueAt)}</span>
                  </div>
                )}
                <div className="summary-total">
                  <span>Total</span>
                  <span className="text-primary">{formatCurrency(order.totalAmount)}</span>
                </div>
              </div>
            ) : (
              <p className="text-sm text-muted">Loading receipt details...</p>
            )}

            {awaitingOnlinePayment && (
              <button
                type="button"
                className="btn btn-primary btn-lg btn-block"
                disabled={paying}
                onClick={handleCompletePayment}
              >
                <CreditCard size={16} /> {paying ? "Opening Razorpay..." : "Complete Payment via Razorpay"}
              </button>
            )}

            <div className="alert alert-info text-xs">
              <ShieldCheck size={15} style={{ flexShrink: 0 }} />
              <span>Your 4-digit OTP is delivered strictly via Email/SMS — never displayed publicly on screen.</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

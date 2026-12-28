import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Bike,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  FileDown,
  HelpCircle,
  Image as ImageIcon,
  Phone,
  RefreshCw,
  Send,
  Star,
  X,
  XCircle,
} from "lucide-react";
import { apiRequest, downloadAuthorizedFile, downloadOrderInvoice } from "../lib/api.js";
import { onWsEvent, onWsStatus, subscribeOrderWs } from "../lib/ws.js";
import { getPaymentConfig, payOrderWithRazorpay } from "../lib/razorpay.js";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { formatCurrency, formatDateTime, formatStatus } from "../lib/format.js";
import { getOrderEta } from "../lib/eta.js";
import { ServiceBadge, StatusBadge } from "../components/StatusBadge.jsx";
import RouteVisualizer from "../components/RouteVisualizer.jsx";
import OrderChatWidget from "../components/OrderChatWidget.jsx";

const CANCEL_REASONS = [
  "Ordered by mistake",
  "Changed delivery address",
  "Waiting time too long",
  "Found better price / coupon",
  "Want to modify items",
  "Other",
];

export default function TrackingPage() {
  const { orderCode } = useParams();
  const navigate = useNavigate();
  const { user, refreshUser } = useAuth();
  const { toast } = useToast();

  const [order, setOrder] = useState(null);
  const [recentList, setRecentList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [gatewayConfigured, setGatewayConfigured] = useState(true);
  const [nowMs, setNowMs] = useState(Date.now());
  const [liveRiderPos, setLiveRiderPos] = useState(null);
  const [wsLive, setWsLive] = useState(false);
  const [relayCall, setRelayCall] = useState(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [partialOpen, setPartialOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState(CANCEL_REASONS[0]);
  const [cancelNote, setCancelNote] = useState("");
  const [selectedItemIndexes, setSelectedItemIndexes] = useState([]);

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 15000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    getPaymentConfig()
      .then((cfg) => setGatewayConfigured(Boolean(cfg.configured)))
      .catch(() => setGatewayConfigured(false));
  }, []);

  const loadTracking = useCallback(async () => {
    try {
      if (orderCode) {
        const data = await apiRequest(`/orders/${encodeURIComponent(orderCode)}`);
        setOrder(data.order);
      } else {
        const listData = await apiRequest("/orders");
        const list = listData.orders || [];
        setRecentList(list);
        const firstActive = list.find((o) => !["delivered", "cancelled"].includes(o.status)) || list[0];
        if (firstActive) {
          const detail = await apiRequest(`/orders/${encodeURIComponent(firstActive.orderCode)}`);
          setOrder(detail.order);
        } else {
          setOrder(null);
        }
      }
    } catch (err) {
      toast(err.message, "error");
      setOrder(null);
    } finally {
      setLoading(false);
    }
  }, [orderCode, toast]);

  useEffect(() => {
    setLoading(true);
    loadTracking();
    const timer = setInterval(loadTracking, 20000);
    const unsubStatus = onWsStatus(setWsLive);
    const unsubEv = onWsEvent((ev) => {
      if (ev.type === "order_updated" && (!orderCode || ev.orderCode === orderCode)) {
        loadTracking();
      }
      if (ev.type === "rider_location" && ev.lat !== undefined && ev.lng !== undefined) {
        if (!orderCode || ev.orderCode === orderCode) {
          setLiveRiderPos({ lat: Number(ev.lat), lng: Number(ev.lng), heading: Number(ev.heading || 0) });
        }
      }
    });
    return () => {
      clearInterval(timer);
      unsubStatus();
      unsubEv();
    };
  }, [loadTracking, orderCode]);

  useEffect(() => {
    if (!order?.id) return;
    return subscribeOrderWs(order.id);
  }, [order?.id]);

  const handleMaskedCall = async (target) => {
    if (!order) return;
    try {
      const res = await apiRequest(`/orders/${order.id}/masked-call`, {
        method: "POST",
        body: JSON.stringify({ target }),
      });
      setRelayCall(res);
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const handlePayNow = async () => {
    if (!order) return;
    setBusy(true);
    try {
      const result = await payOrderWithRazorpay({
        orderCode: order.orderCode,
        method: order.paymentMethod === "card" ? "card" : "upi",
        onFailed: (reason) => toast(`Payment failed: ${reason}`, "error"),
      });
      if (result.status === "paid") {
        toast(`Payment verified via Razorpay (${result.paymentRef})`, "success");
        loadTracking();
      } else {
        toast("Payment window closed before completion.", "info");
      }
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const handleReview = async (e) => {
    e.preventDefault();
    if (rating < 1) {
      toast("Please choose a star rating first.", "error");
      return;
    }
    setBusy(true);
    try {
      await apiRequest(`/orders/${order.id}/review`, {
        method: "POST",
        body: JSON.stringify({ rating, comment }),
      });
      toast("Thank you for your feedback!", "success");
      setRating(0);
      setComment("");
      loadTracking();
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="wrap spinner-center">
        <div className="spinner" />
        <span>Loading order tracking...</span>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="wrap">
        <div className="card empty-state">
          <h3>No order found to track</h3>
          <p className="text-sm">Place an order to watch live status updates, ETA, and OTP verification.</p>
          <Link to="/dashboard" className="btn btn-primary btn-sm">
            Go to Storefront
          </Link>
        </div>
      </div>
    );
  }

  const handleConfirmCancel = async (e) => {
    e.preventDefault();
    if (!order) return;
    setBusy(true);
    try {
      const reason = cancelReason === "Other" && cancelNote.trim() ? cancelNote.trim() : cancelNote.trim() ? `${cancelReason} — ${cancelNote.trim()}` : cancelReason;
      const res = await apiRequest(`/orders/${order.id}/cancel`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
      await refreshUser();
      toast(res.refund?.message ? `Cancelled. ${res.refund.message}` : "Order cancelled.", "info");
      setCancelOpen(false);
      loadTracking();
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmPartialCancel = async (e) => {
    e.preventDefault();
    if (!order || selectedItemIndexes.length === 0) return;
    setBusy(true);
    try {
      const reason = cancelNote.trim() ? `${cancelReason} — ${cancelNote.trim()}` : cancelReason;
      const res = await apiRequest(`/orders/${order.id}/partial-cancel`, {
        method: "POST",
        body: JSON.stringify({ itemIndexes: selectedItemIndexes, reason }),
      });
      await refreshUser();
      toast(res.refund?.message ? `Item(s) removed. ${res.refund.message}` : "Selected item(s) cancelled.", "success");
      setPartialOpen(false);
      setSelectedItemIndexes([]);
      loadTracking();
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const isCustomer = user?.id === order.customerId;
  const eta = getOrderEta(order, nowMs);
  const canPartialCancel =
    isCustomer &&
    order.serviceType === "food" &&
    Array.isArray(order.items) &&
    order.items.length > 1 &&
    ["pending", "accepted", "delivered"].includes(order.status);

  return (
    <div className="wrap stack-lg">
      <div className="row-between">
        <div className="row">
          <button type="button" className="btn btn-outline btn-sm" onClick={() => navigate(-1)}>
            <ArrowLeft size={15} /> Back
          </button>
          <div className="stack-xs" style={{ gap: "0.35rem" }}>
            <div className="row-wrap" style={{ gap: "0.55rem" }}>
              <h1 className="page-title" style={{ fontSize: "1.55rem" }}>Order</h1>
              <span className="order-code-pill">{order.orderCode}</span>
            </div>
            <div className="row-wrap">
              <ServiceBadge serviceType={order.serviceType} />
              <StatusBadge status={order.status} />
            </div>
          </div>
        </div>
        <div className="row-wrap" style={{ gap: "0.45rem" }}>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => downloadOrderInvoice(order.id, order.orderCode).catch((e) => toast(e.message, "error"))}
          >
            <FileDown size={14} /> Invoice PDF
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={loadTracking}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
      </div>

      {!orderCode && recentList.length > 1 && (
        <div className="pill-group">
          {recentList.slice(0, 6).map((item) => (
            <Link
              key={item.id}
              to={`/tracking/${item.orderCode}`}
              className={`pill-btn ${item.orderCode === order.orderCode ? "active" : ""}`}
            >
              {item.orderCode}
            </Link>
          ))}
        </div>
      )}

      <div className="tracking-grid">
        <div className="stack-lg">
          {eta && eta.state !== "cancelled" && (
            <div
              className="card stack-sm"
              style={{
                background:
                  eta.state === "delivered"
                    ? "linear-gradient(135deg, #065f46 0%, #0c9a63 100%)"
                    : "linear-gradient(135deg, #0f172a 0%, #1e293b 65%, #3b1d12 100%)",
                color: "#fff",
                border: "none",
              }}
            >
              <div className="row-between">
                <div className="stack-xs" style={{ gap: "0.2rem" }}>
                  <span style={{ fontSize: "0.74rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", color: "#86efac" }}>
                    {eta.state === "delivered"
                      ? "Delivery Complete"
                      : eta.source === "live_gps"
                      ? "Live GPS Estimated Arrival"
                      : "Estimated Delivery Time"}
                  </span>
                  <div style={{ fontSize: "clamp(1.35rem, 2.3vw, 1.85rem)", fontWeight: 800, fontFamily: "var(--font-display)", fontVariantNumeric: "tabular-nums" }}>
                    {eta.headline}
                  </div>
                </div>
                {eta.state === "active" && (
                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontSize: "2rem", fontWeight: 800, lineHeight: 1, color: "#ffb08a", fontVariantNumeric: "tabular-nums" }}>
                      {eta.remainingMinutes}m
                    </div>
                    <div style={{ fontSize: "0.72rem", opacity: 0.78 }}>remaining</div>
                  </div>
                )}
              </div>
              {eta.state === "active" && (
                <div style={{ height: 6, borderRadius: 999, background: "rgba(255,255,255,0.16)", overflow: "hidden", marginTop: "0.25rem" }}>
                  <div
                    style={{
                      height: "100%",
                      width: `${eta.progressPct}%`,
                      borderRadius: 999,
                      background: "linear-gradient(90deg, #fc5d1e 0%, #22c55e 100%)",
                      transition: "width 0.4s ease",
                    }}
                  />
                </div>
              )}
            </div>
          )}

          <RouteVisualizer order={order} nowMs={nowMs} liveRiderPos={liveRiderPos} wsLive={wsLive} />

          <div className="card stack">
            <h3 className="card-title">Order Timeline</h3>
            <div className="timeline">
              {(order.events || []).map((ev, idx) => (
                <div key={ev.id} className="timeline-item">
                  <div className="timeline-dot-col">
                    <div className="timeline-dot done">
                      <CheckCircle2 size={14} />
                    </div>
                    {idx < order.events.length - 1 && <div className="timeline-connector done" />}
                  </div>
                  <div className="stack-sm" style={{ gap: "0.15rem", paddingBottom: "0.25rem" }}>
                    <div className="text-sm font-semibold">
                      {formatStatus(ev.status)} — {ev.note}
                    </div>
                    <div className="text-xs text-muted">
                      {ev.actorName} • {formatDateTime(ev.createdAt)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {order.status === "delivered" && isCustomer && !order.review && (
            <form className="card stack" onSubmit={handleReview}>
              <h3 className="card-title">Rate Your Delivery</h3>
              <div className="stars">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    className={`star-btn ${star <= rating ? "active" : ""}`}
                    onClick={() => setRating(star)}
                    aria-label={`Rate ${star} stars`}
                  >
                    <Star size={28} fill={star <= rating ? "currentColor" : "none"} />
                  </button>
                ))}
              </div>
              <textarea
                className="textarea"
                placeholder="Share a quick comment about food quality, printing, or delivery..."
                value={comment}
                onChange={(e) => setComment(e.target.value)}
              />
              <button type="submit" className="btn btn-primary" disabled={busy} style={{ alignSelf: "flex-start" }}>
                <Send size={15} /> Submit Review
              </button>
            </form>
          )}

          {order.review && (
            <div className="card stack-sm">
              <div className="row-between">
                <h3 className="card-title">Customer Review</h3>
                <span className="badge badge-success">{"★".repeat(order.review.rating)} {order.review.rating}/5</span>
              </div>
              {order.review.comment && <p className="text-sm text-secondary">{order.review.comment}</p>}
            </div>
          )}

          {order.deliveryProofUrl && (
            <div className="card stack-sm">
              <div className="row" style={{ gap: "0.45rem" }}>
                <ImageIcon size={16} className="text-success" />
                <h3 className="card-title">Proof of Delivery Photo</h3>
              </div>
              <a href={order.deliveryProofUrl} target="_blank" rel="noreferrer">
                <img
                  src={order.deliveryProofUrl}
                  alt={`Proof of delivery for ${order.orderCode}`}
                  style={{ width: "100%", maxHeight: 300, objectFit: "cover", borderRadius: "var(--radius-sm)", border: "1px solid var(--border)" }}
                />
              </a>
              <span className="text-xs text-muted">Captured by delivery partner at doorstep handover. Tap photo to zoom.</span>
            </div>
          )}

          <OrderChatWidget orderId={order.id} />
        </div>

        <div className="stack sticky-aside">
          {isCustomer && !["delivered", "cancelled"].includes(order.status) && (
            <div className="otp-hero stack-xs" style={{ alignItems: "center" }}>
              <div className="text-sm font-semibold">
                {order.otpSmsStatus === "awaiting_vendor"
                  ? `Vendor Will Send OTP via ${order.otpChannel === "email" ? "Email" : "SMS"}`
                  : `Handover OTP Sent via ${order.otpChannel === "email" ? "Email" : "SMS"}`}
              </div>
              <div className="font-bold" style={{ fontSize: "1.2rem", marginBlock: "0.2rem" }}>
                {order.otpChannel === "email"
                  ? order.otpEmailMasked || "Registered Email"
                  : order.otpPhoneMasked || "Registered Mobile"}
              </div>
              <div className="text-xs" style={{ opacity: 0.92 }}>
                {order.otpSmsStatus === "sent"
                  ? `Check your ${order.otpChannel === "email" ? "email inbox" : "SMS messages"} and share the 4-digit OTP with the delivery agent only on arrival.`
                  : order.otpSmsStatus === "awaiting_vendor"
                  ? `${order.vendorName || "The vendor"} will send your 4-digit handover OTP via HyperDeliv when assigning a delivery agent or dispatching your order.`
                  : "For security, OTP digits are never shown inside the app. Add Gmail SMTP keys (SMTP_USER / SMTP_PASS) in .env to deliver real OTP emails."}
              </div>
            </div>
          )}

          <div className="card stack-sm">
            <h3 className="card-title">Delivery Agent</h3>
            {order.agentName ? (
              <>
                <div className="row">
                  <span className="kpi-icon kpi-icon-teal">
                    <Bike size={20} />
                  </span>
                  <div>
                    <div className="font-bold">{order.agentName}</div>
                    <div className="text-xs text-muted">
                      {order.agentVehicleType} {order.agentVehicleNumber ? `• ${order.agentVehicleNumber}` : ""}
                    </div>
                  </div>
                </div>
                {order.agentPhone && (
                  <button type="button" className="btn btn-success btn-sm btn-block" style={{ marginTop: "0.4rem" }} onClick={() => handleMaskedCall("agent")}>
                    <Phone size={14} /> Secure Masked Call
                  </button>
                )}
                {relayCall && (
                  <div className="alert alert-info text-xs stack-xs" style={{ marginTop: "0.4rem" }}>
                    <strong>Virtual Relay Bridge: <a href={relayCall.telUri} className="mono">{relayCall.relayNumber}</a></strong>
                    <span>Target: {relayCall.targetLabel} ({relayCall.targetPhoneMasked}) • Valid {relayCall.expiresInMinutes} min</span>
                    <span className="text-muted">{relayCall.note}</span>
                  </div>
                )}
              </>
            ) : (
              <p className="text-sm text-muted">Waiting for a nearby delivery agent to accept pickup.</p>
            )}
          </div>

          <div className="card stack-sm">
            <h3 className="card-title">Bill &amp; Details</h3>
            {order.serviceType === "food" && Array.isArray(order.items) && (
              <div className="stack-sm">
                {order.items.map((item, idx) => (
                  <div key={idx} className="summary-row">
                    <span>{item.name} × {item.quantity}</span>
                    <span>{formatCurrency(item.price * item.quantity)}</span>
                  </div>
                ))}
                <div className="divider" />
              </div>
            )}
            {order.serviceType === "print" && order.items && (
              <div className="stack-sm">
                <div className="text-sm font-semibold">{order.items.fileName}</div>
                <div className="text-xs text-muted">
                  {order.items.pages} pages • {order.items.copies} copies • {order.items.printType?.toUpperCase()}
                  {order.items.doubleSided ? " • Double-sided" : ""}
                  {order.items.binding ? " • Spiral bound" : ""}
                </div>
                {order.uploadId && (
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => downloadAuthorizedFile(order.uploadId, order.uploadName || "document")}
                  >
                    <Download size={14} /> Download Document
                  </button>
                )}
                <div className="divider" />
              </div>
            )}
            {order.serviceType === "courier" && order.items && (
              <div className="stack-sm">
                <div className="text-sm font-semibold">{order.items.category} ({order.items.parcelSize})</div>
                <div className="text-xs text-muted">
                  Weight: {order.items.weightKg} kg {order.items.fragile ? "• Fragile handling" : ""}
                </div>
                <div className="divider" />
              </div>
            )}

            <div className="summary-row">
              <span>Subtotal</span>
              <span>{formatCurrency(order.subtotal)}</span>
            </div>
            {order.autoDiscountAmount > 0 && (
              <div className="summary-row text-success">
                <span>Auto Offer Discount</span>
                <span>−{formatCurrency(order.autoDiscountAmount)}</span>
              </div>
            )}
            {order.discountAmount > 0 && (
              <div className="summary-row text-success">
                <span>Coupon ({order.couponCode || "Promo"})</span>
                <span>−{formatCurrency(order.discountAmount)}</span>
              </div>
            )}
            {order.loyaltyDiscountAmount > 0 && (
              <div className="summary-row text-success">
                <span>Loyalty Points ({order.loyaltyPointsUsed} pts)</span>
                <span>−{formatCurrency(order.loyaltyDiscountAmount)}</span>
              </div>
            )}
            <div className="summary-row">
              <span>Delivery Fee</span>
              <span>{order.deliveryFee === 0 ? <strong className="text-success">FREE</strong> : formatCurrency(order.deliveryFee)}</span>
            </div>
            {order.distanceFee > 0 && (
              <div className="summary-row text-xs text-muted">
                <span>↳ Incl. Long-Distance Fee</span>
                <span>{formatCurrency(order.distanceFee)}</span>
              </div>
            )}
            {order.surgeFee > 0 && (
              <div className="summary-row text-xs text-muted">
                <span>↳ Incl. {order.surgeReason || "Peak Surge"}</span>
                <span>{formatCurrency(order.surgeFee)}</span>
              </div>
            )}
            <div className="summary-row">
              <span>Service Fee</span>
              <span>{formatCurrency(order.serviceFee)}</span>
            </div>
            {order.giftWrapFee > 0 && (
              <div className="summary-row">
                <span>Gift Wrap{order.giftMessage ? ` (“${order.giftMessage}”)` : ""}</span>
                <span>{formatCurrency(order.giftWrapFee)}</span>
              </div>
            )}
            {order.tipAmount > 0 && (
              <div className="summary-row">
                <span>Delivery Partner Tip</span>
                <span>{formatCurrency(order.tipAmount)}</span>
              </div>
            )}
            <div className="summary-total">
              <span>Total</span>
              <span className="text-primary">{formatCurrency(order.totalAmount)}</span>
            </div>
            {(order.deliveryPreferences || []).length > 0 && (
              <div className="row-wrap" style={{ gap: "0.35rem", marginTop: "0.25rem" }}>
                {order.deliveryPreferences.map((pref) => (
                  <span key={pref} className="badge badge-info">{pref}</span>
                ))}
              </div>
            )}

            <div className="row-between" style={{ marginTop: "0.4rem" }}>
              <span className="text-xs text-muted">
                <Clock size={12} style={{ display: "inline", marginRight: 4 }} />
                {order.scheduledFor ? `Scheduled: ${formatDateTime(order.scheduledFor)}` : "ASAP delivery"}
              </span>
              <span className={`badge ${order.paymentStatus === "paid" ? "badge-paid" : "badge-pending"}`}>
                {order.paymentMethod.toUpperCase()} • {order.paymentStatus}
              </span>
            </div>

            {order.paymentRef && (
              <div className="text-xs text-muted">
                Payment Ref: <span className="mono">{order.paymentRef}</span>
              </div>
            )}
            {order.emiPlan && (
              <div className="text-xs text-muted">
                <strong>EMI Plan:</strong> {order.emiPlan}
              </div>
            )}
            {order.payLaterDueAt && (
              <div className="text-xs text-muted">
                <strong>Pay-Later Due:</strong> {formatDateTime(order.payLaterDueAt)}
              </div>
            )}
            {order.cancellationReason && (
              <div className="alert alert-warning text-xs">
                <strong>Cancellation Reason:</strong> {order.cancellationReason}
              </div>
            )}
            {Array.isArray(order.cancelledItems) && order.cancelledItems.length > 0 && (
              <div className="alert alert-warning text-xs">
                <strong>Partially Cancelled / Returned:</strong>{" "}
                {order.cancelledItems.map((ci) => `${ci.name} ×${ci.quantity}`).join(", ")}
              </div>
            )}
            {order.refundAmount > 0 && (
              <div className="alert alert-success text-xs">
                <strong>Refund Processed:</strong> {formatCurrency(order.refundAmount)} ({order.refundStatus?.replaceAll("_", " ")})
                {order.refundRef ? ` • Ref: ${order.refundRef}` : ""}
              </div>
            )}

            {order.paymentStatus === "pending" && ["upi", "card"].includes(order.paymentMethod) && isCustomer && order.status !== "cancelled" && (
              <button
                type="button"
                className="btn btn-primary btn-sm btn-block"
                disabled={busy}
                onClick={handlePayNow}
              >
                <CreditCard size={15} />{" "}
                {busy
                  ? "Opening Razorpay..."
                  : gatewayConfigured
                  ? "Pay Online with Razorpay"
                  : "Pay Online (Configure Razorpay Keys)"}
              </button>
            )}

            {isCustomer && (
              <div className="stack-xs" style={{ paddingTop: "0.35rem" }}>
                {order.status === "pending" && (
                  <button type="button" className="btn btn-danger btn-sm btn-block" onClick={() => { setCancelNote(""); setCancelOpen(true); }}>
                    <XCircle size={14} /> Cancel Order
                  </button>
                )}
                {canPartialCancel && (
                  <button
                    type="button"
                    className="btn btn-outline btn-sm btn-block"
                    onClick={() => { setSelectedItemIndexes([]); setCancelNote(""); setPartialOpen(true); }}
                  >
                    <XCircle size={14} /> {order.status === "delivered" ? "Return Individual Items" : "Partial Cancel Items"}
                  </button>
                )}
                {order.status === "delivered" && (
                  <Link to="/returns" className="btn btn-outline btn-sm btn-block">
                    Request Exchange / Return Pickup
                  </Link>
                )}
                <Link to="/support" className="btn btn-secondary btn-sm btn-block">
                  <HelpCircle size={14} /> Need help? Raise a Ticket
                </Link>
              </div>
            )}
          </div>
        </div>
      </div>

      {cancelOpen && (
        <div className="modal-backdrop" onClick={() => setCancelOpen(false)}>
          <form className="modal stack" onClick={(e) => e.stopPropagation()} onSubmit={handleConfirmCancel}>
            <div className="row-between">
              <h3>Cancel {order.orderCode}</h3>
              <button type="button" className="icon-btn" onClick={() => setCancelOpen(false)} aria-label="Close"><X size={16} /></button>
            </div>
            <div className="stack-xs">
              {CANCEL_REASONS.map((r) => (
                <label key={r} className={`payment-option ${cancelReason === r ? "selected" : ""}`} style={{ padding: "0.6rem 0.85rem", cursor: "pointer" }}>
                  <input type="radio" name="trkCancelReason" checked={cancelReason === r} onChange={() => setCancelReason(r)} />
                  <span className="text-sm font-semibold">{r}</span>
                </label>
              ))}
            </div>
            <textarea className="textarea" style={{ minHeight: 64 }} placeholder="Optional note..." value={cancelNote} onChange={(e) => setCancelNote(e.target.value)} />
            <div className="row" style={{ justifyContent: "flex-end", gap: "0.5rem" }}>
              <button type="button" className="btn btn-outline" onClick={() => setCancelOpen(false)}>Keep Order</button>
              <button type="submit" className="btn btn-danger" disabled={busy}>{busy ? "Cancelling..." : "Confirm Cancel"}</button>
            </div>
          </form>
        </div>
      )}

      {partialOpen && Array.isArray(order.items) && (
        <div className="modal-backdrop" onClick={() => setPartialOpen(false)}>
          <form className="modal stack" onClick={(e) => e.stopPropagation()} onSubmit={handleConfirmPartialCancel}>
            <div className="row-between">
              <h3>{order.status === "delivered" ? "Return Selected Items" : "Cancel Selected Items"}</h3>
              <button type="button" className="icon-btn" onClick={() => setPartialOpen(false)} aria-label="Close"><X size={16} /></button>
            </div>
            <p className="text-xs text-muted">Select individual dishes to cancel/return for a proportional refund.</p>
            <div className="stack-xs">
              {order.items.map((item, idx) => {
                const checked = selectedItemIndexes.includes(idx);
                return (
                  <label key={idx} className={`payment-option ${checked ? "selected" : ""}`} style={{ padding: "0.65rem 0.85rem", cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSelectedItemIndexes((prev) =>
                          prev.includes(idx) ? prev.filter((x) => x !== idx) : [...prev, idx]
                        )
                      }
                    />
                    <span className="text-sm font-semibold" style={{ flex: 1 }}>{item.name} × {item.quantity}</span>
                    <strong className="text-sm">{formatCurrency(item.price * item.quantity)}</strong>
                  </label>
                );
              })}
            </div>
            <select className="select" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)}>
              {CANCEL_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
            <textarea className="textarea" style={{ minHeight: 58 }} placeholder="Optional note..." value={cancelNote} onChange={(e) => setCancelNote(e.target.value)} />
            <div className="row" style={{ justifyContent: "flex-end", gap: "0.5rem" }}>
              <button type="button" className="btn btn-outline" onClick={() => setPartialOpen(false)}>Back</button>
              <button type="submit" className="btn btn-danger" disabled={busy || selectedItemIndexes.length === 0}>
                {busy ? "Processing..." : "Confirm Partial Refund"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

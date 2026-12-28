import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ClipboardList, Clock, Download, FileDown, Gift, Image as ImageIcon, RotateCcw, Search, X, XCircle } from "lucide-react";
import { apiRequest, downloadAuthorizedFile, downloadOrderInvoice } from "../lib/api.js";
import { onWsEvent } from "../lib/ws.js";
import { useAuth } from "../context/AuthContext.jsx";
import { useOrderDraft } from "../context/OrderDraftContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { formatCurrency, formatDateTime } from "../lib/format.js";
import { getOrderEta } from "../lib/eta.js";
import { ServiceBadge, StatusBadge } from "../components/StatusBadge.jsx";

const CANCEL_REASONS = [
  "Ordered by mistake",
  "Changed delivery address",
  "Waiting time too long",
  "Found better price / coupon",
  "Want to modify items",
  "Other",
];

export default function OrdersPage() {
  const { refreshUser } = useAuth();
  const { toast } = useToast();
  const { hydrateReorderFood, updateCourier } = useOrderDraft();
  const navigate = useNavigate();
  const [orders, setOrders] = useState([]);
  const [filterType, setFilterType] = useState("all");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelReason, setCancelReason] = useState(CANCEL_REASONS[0]);
  const [cancelNote, setCancelNote] = useState("");
  const [cancelling, setCancelling] = useState(false);

  const loadOrders = useCallback(async () => {
    try {
      const data = await apiRequest("/orders");
      setOrders(data.orders || []);
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadOrders();
    const timer = setInterval(loadOrders, 25000);
    const unsub = onWsEvent((ev) => {
      if (ev.type === "order_updated") loadOrders();
    });
    return () => {
      clearInterval(timer);
      unsub();
    };
  }, [loadOrders]);

  const openCancelModal = (order) => {
    setCancelTarget(order);
    setCancelReason(CANCEL_REASONS[0]);
    setCancelNote("");
  };

  const confirmCancel = async (e) => {
    e.preventDefault();
    if (!cancelTarget) return;
    setCancelling(true);
    try {
      const reason = cancelReason === "Other" && cancelNote.trim()
        ? cancelNote.trim()
        : cancelNote.trim()
        ? `${cancelReason} — ${cancelNote.trim()}`
        : cancelReason;
      const res = await apiRequest(`/orders/${cancelTarget.id}/cancel`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
      await refreshUser();
      toast(
        res.refund?.message
          ? `Order ${cancelTarget.orderCode} cancelled. ${res.refund.message}`
          : `Order ${cancelTarget.orderCode} cancelled.`,
        "info"
      );
      setCancelTarget(null);
      loadOrders();
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setCancelling(false);
    }
  };

  const handleDownload = async (order) => {
    try {
      await downloadAuthorizedFile(order.uploadId, order.uploadName || "document");
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const handleReorder = async (order) => {
    try {
      const res = await apiRequest(`/orders/${order.id}/reorder`, { method: "POST" });
      if (res.serviceType === "food") {
        hydrateReorderFood(res.kitchen, res.items);
        toast(`Added ${res.items.length} item(s) from ${res.kitchen.name} to your cart!`, "success");
        navigate("/food/cart");
      } else if (res.serviceType === "courier") {
        updateCourier(res.courier);
        toast("Courier route restored — review & confirm!", "success");
        navigate("/courier/parcel");
      }
    } catch (err) {
      if (order.serviceType === "print") {
        toast(err.message, "info");
        navigate("/print");
      } else {
        toast(err.message, "error");
      }
    }
  };

  const filtered = orders.filter((o) => {
    if (filterType !== "all" && o.serviceType !== filterType) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        o.orderCode.toLowerCase().includes(q) ||
        o.dropLocation.toLowerCase().includes(q) ||
        (o.vendorName || "").toLowerCase().includes(q)
      );
    }
    return true;
  });

  const describeItems = (order) => {
    if (order.serviceType === "food" && Array.isArray(order.items)) {
      return order.items.map((i) => `${i.name} ×${i.quantity}`).join(", ");
    }
    if (order.serviceType === "print" && order.items) {
      return `${order.items.fileName} (${order.items.pages} pg, ${order.items.copies}x ${order.items.printType?.toUpperCase()})`;
    }
    if (order.serviceType === "courier" && order.items) {
      return `${order.items.category} • ${order.items.parcelSize} parcel (${order.items.weightKg} kg)`;
    }
    return "—";
  };

  return (
    <div className="wrap stack-lg">
      <section className="portal-banner">
        <div>
          <div className="portal-banner-eyebrow">
            <ClipboardList size={13} /> Order History
          </div>
          <h1>My Orders</h1>
          <p>Real-time status, OTP handover codes, and payment receipts for all services.</p>
        </div>
        <div className="input-icon-wrap" style={{ width: "min(100%, 300px)", background: "rgba(255,255,255,0.96)", borderRadius: 12 }}>
          <Search size={16} className="input-icon" />
          <input
            className="input"
            style={{ background: "transparent", color: "#111318", borderColor: "transparent" }}
            placeholder="Search order ID or address..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </section>

      <div className="tabs">
        {[
          { key: "all", label: `All (${orders.length})` },
          { key: "food", label: `Food (${orders.filter((o) => o.serviceType === "food").length})` },
          { key: "courier", label: `Courier (${orders.filter((o) => o.serviceType === "courier").length})` },
          { key: "print", label: `Print (${orders.filter((o) => o.serviceType === "print").length})` },
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            className={`tab-btn ${filterType === tab.key ? "active" : ""}`}
            onClick={() => setFilterType(tab.key)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="spinner-center">
          <div className="spinner" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="card empty-state">
          <ClipboardList size={38} />
          <p className="font-semibold">No matching orders found</p>
          <Link to="/dashboard" className="btn btn-primary btn-sm">
            Place a New Order
          </Link>
        </div>
      ) : (
        <div className="stack">
          {filtered.map((order) => {
            const eta = getOrderEta(order);
            return (
            <div key={order.id} className={`order-ticket status-${order.status} stack-sm`}>
              <div className="row-between">
                <div className="row-wrap">
                  <span className="order-code-pill">{order.orderCode}</span>
                  <ServiceBadge serviceType={order.serviceType} />
                  <StatusBadge status={order.status} />
                  {eta && eta.state !== "cancelled" && (
                    <span className={`badge ${eta.state === "delivered" ? "badge-success" : "badge-info"}`}>
                      <Clock size={11} /> {eta.shortLabel}
                    </span>
                  )}
                  <span className={`badge ${order.paymentStatus === "paid" ? "badge-paid" : order.paymentStatus === "refunded" ? "badge-info" : "badge-neutral"}`}>
                    {order.paymentMethod.toUpperCase()} • {order.paymentStatus}
                  </span>
                  {order.refundAmount > 0 && (
                    <span className="badge badge-success">
                      Refunded {formatCurrency(order.refundAmount)}
                    </span>
                  )}
                </div>
                <span className="font-bold" style={{ fontSize: "1.14rem", fontVariantNumeric: "tabular-nums" }}>
                  {formatCurrency(order.totalAmount)}
                </span>
              </div>

              <div className="text-sm text-secondary">{describeItems(order)}</div>

              {(order.bundleId || order.isGift || (order.deliveryPreferences || []).length > 0 || order.couponCode || order.tipAmount > 0) && (
                <div className="row-wrap" style={{ gap: "0.35rem" }}>
                  {order.bundleId && <span className="badge badge-info">{order.bundleId}</span>}
                  {order.couponCode && <span className="badge badge-success">Coupon: {order.couponCode}</span>}
                  {order.isGift && <span className="badge badge-food"><Gift size={10} /> Gift Wrap</span>}
                  {order.tipAmount > 0 && <span className="badge badge-neutral">Tip: {formatCurrency(order.tipAmount)}</span>}
                  {(order.deliveryPreferences || []).map((pref) => (
                    <span key={pref} className="badge badge-neutral">{pref}</span>
                  ))}
                </div>
              )}

              <div className="grid-2 text-xs text-muted">
                <div>
                  <strong>From:</strong> {order.pickupLocation}
                </div>
                <div>
                  <strong>To:</strong> {order.dropLocation}
                </div>
                <div>
                  <strong>Placed:</strong> {formatDateTime(order.createdAt)}
                </div>
                <div>
                  <strong>Scheduled:</strong> {order.scheduledFor ? formatDateTime(order.scheduledFor) : "ASAP"}
                </div>
              </div>

              <div className="row-between order-ticket-footer">
                <div className="text-xs text-muted">
                  {!["delivered", "cancelled"].includes(order.status) && (
                    <span
                      className={`badge badge-raw ${
                        order.otpSmsStatus === "sent"
                          ? "badge-success"
                          : order.otpSmsStatus === "failed"
                          ? "badge-danger"
                          : "badge-neutral"
                      }`}
                    >
                      {order.otpSmsStatus === "awaiting_vendor"
                        ? "OTP pending vendor dispatch"
                        : order.otpSmsStatus === "sent"
                        ? `OTP sent via ${order.otpChannel === "email" ? "Email" : "SMS"} (${
                            order.otpChannel === "email"
                              ? order.otpEmailMasked || "email"
                              : order.otpPhoneMasked || "mobile"
                          })`
                        : order.otpSmsStatus === "failed"
                        ? "OTP delivery failed — vendor can resend"
                        : order.otpSmsStatus === "not_configured"
                        ? "OTP email gateway not configured"
                        : `OTP via ${order.otpChannel === "email" ? "Email" : "SMS"} (${
                            order.otpChannel === "email"
                              ? order.otpEmailMasked || "email"
                              : order.otpPhoneMasked || "mobile"
                          })`}
                    </span>
                  )}
                </div>
                <div className="row-wrap">
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => downloadOrderInvoice(order.id, order.orderCode).catch((e) => toast(e.message, "error"))}
                  >
                    <FileDown size={14} /> Invoice PDF
                  </button>
                  {order.deliveryProofUrl && (
                    <a href={order.deliveryProofUrl} target="_blank" rel="noreferrer" className="btn btn-outline btn-sm">
                      <ImageIcon size={14} /> Proof
                    </a>
                  )}
                  {order.serviceType === "print" && order.uploadId && (
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => handleDownload(order)}>
                      <Download size={14} /> File
                    </button>
                  )}
                  {order.status === "pending" && (
                    <button type="button" className="btn btn-danger btn-sm" onClick={() => openCancelModal(order)}>
                      <XCircle size={14} /> Cancel
                    </button>
                  )}
                  {order.status === "delivered" && (
                    <Link to="/returns" className="btn btn-outline btn-sm">
                      Return / Exchange
                    </Link>
                  )}
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => handleReorder(order)}>
                    <RotateCcw size={13} /> Buy Again
                  </button>
                  <Link to={`/tracking/${order.orderCode}`} className="btn btn-primary btn-sm">
                    Track Order
                  </Link>
                </div>
              </div>
            </div>
            );
          })}
        </div>
      )}

      {cancelTarget && (
        <div className="modal-backdrop" onClick={() => setCancelTarget(null)}>
          <form className="modal stack" onClick={(e) => e.stopPropagation()} onSubmit={confirmCancel}>
            <div className="row-between">
              <div>
                <h3>Cancel Order {cancelTarget.orderCode}</h3>
                <p className="text-xs text-muted">
                  {cancelTarget.paymentStatus === "paid"
                    ? "Paid orders are automatically refunded (Razorpay or instant Wallet credit)."
                    : "Tell us why you're cancelling so we can improve."}
                </p>
              </div>
              <button type="button" className="icon-btn" onClick={() => setCancelTarget(null)} aria-label="Close cancel modal">
                <X size={16} />
              </button>
            </div>
            <div className="stack-xs">
              {CANCEL_REASONS.map((r) => (
                <label key={r} className={`payment-option ${cancelReason === r ? "selected" : ""}`} style={{ padding: "0.65rem 0.85rem", cursor: "pointer" }}>
                  <input type="radio" name="cancelReason" checked={cancelReason === r} onChange={() => setCancelReason(r)} />
                  <span className="text-sm font-semibold">{r}</span>
                </label>
              ))}
            </div>
            <div className="field">
              <label>Additional note (optional)</label>
              <textarea className="textarea" style={{ minHeight: 68 }} placeholder="Share any extra context..." value={cancelNote} onChange={(e) => setCancelNote(e.target.value)} />
            </div>
            <div className="row" style={{ justifyContent: "flex-end", gap: "0.5rem" }}>
              <button type="button" className="btn btn-outline" onClick={() => setCancelTarget(null)}>Keep Order</button>
              <button type="submit" className="btn btn-danger" disabled={cancelling}>
                {cancelling ? "Cancelling..." : "Confirm Cancellation"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

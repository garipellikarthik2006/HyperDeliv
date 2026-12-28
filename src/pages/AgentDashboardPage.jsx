import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Bike, Camera, CheckCircle2, Map, MapPin, MessageCircle, Navigation, Phone, ShieldCheck, Truck, Wallet, X } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { apiRequest } from "../lib/api.js";
import { onWsEvent } from "../lib/ws.js";
import { formatCurrency, formatDateTime } from "../lib/format.js";
import { ServiceBadge, StatusBadge } from "../components/StatusBadge.jsx";
import OtpModal from "../components/OtpModal.jsx";
import OrderChatWidget from "../components/OrderChatWidget.jsx";

export default function AgentDashboardPage({ section = "active" }) {
  const { user, refreshUser } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [orders, setOrders] = useState([]);
  const [optRoute, setOptRoute] = useState(null);
  const [earnings, setEarnings] = useState({ assignedOrders: 0, completedDeliveries: 0, activeDeliveries: 0, totalEarned: 0, history: [] });
  const [otpTarget, setOtpTarget] = useState(null);
  const [chatOrder, setChatOrder] = useState(null);
  const [proofOrderId, setProofOrderId] = useState(null);
  const [uploadingProof, setUploadingProof] = useState(false);
  const proofInputRef = useRef(null);
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(async () => {
    try {
      const [ordRes, earnRes, rtRes] = await Promise.all([
        apiRequest("/orders"),
        apiRequest("/agent/earnings"),
        apiRequest("/agent/optimized-route").catch(() => null),
      ]);
      setOrders(ordRes.orders || []);
      setEarnings(earnRes.earnings || earnings);
      setOptRoute(rtRes);
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadData();
    const timer = setInterval(loadData, 20000);
    const unsub = onWsEvent((ev) => {
      if (ev.type === "order_updated") loadData();
    });
    return () => {
      clearInterval(timer);
      unsub();
    };
  }, [loadData]);

  const toggleOnline = async () => {
    try {
      await apiRequest("/agent/availability", {
        method: "PATCH",
        body: JSON.stringify({ isOnline: !user.isOnline }),
      });
      await refreshUser();
      toast(user.isOnline ? "You are now Offline" : "You are Online and visible for pickups!", "info");
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const shareLocation = (order) => {
    if (!navigator.geolocation) {
      toast("Geolocation is not supported by this browser.", "error");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          await apiRequest(`/orders/${order.id}/location`, {
            method: "POST",
            body: JSON.stringify({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
          });
          toast("Live GPS coordinates updated!", "success");
          loadData();
        } catch (err) {
          toast(err.message, "error");
        }
      },
      (err) => toast(`Could not access location: ${err.message}`, "error")
    );
  };

  const handleClaim = async (order) => {
    try {
      await apiRequest(`/orders/${order.id}/accept`, { method: "POST" });
      toast(`Claimed delivery ${order.orderCode}`, "success");
      loadData();
      navigate("/agent");
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const handleStatus = async (order, nextStatus, redirectToMap = false) => {
    try {
      await apiRequest(`/orders/${order.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      toast(`Marked ${nextStatus.replaceAll("_", " ")}`, "success");
      if (redirectToMap) {
        navigate(`/agent/route/${order.orderCode}`);
        return;
      }
      loadData();
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const handleVerifyOtp = async (otp) => {
    await apiRequest(`/orders/${otpTarget.id}/verify-otp`, {
      method: "POST",
      body: JSON.stringify({ otp }),
    });
    toast(`Delivered ${otpTarget.orderCode}! Earnings updated.`, "success");
    loadData();
  };

  const handleUploadProof = async (file) => {
    if (!file || !proofOrderId) return;
    setUploadingProof(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const up = await apiRequest("/uploads/proof-image", { method: "POST", body: fd });
      await apiRequest(`/orders/${proofOrderId}/delivery-proof`, {
        method: "POST",
        body: JSON.stringify({ photoUrl: up.image.url }),
      });
      toast("Proof of delivery photo uploaded!", "success");
      loadData();
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setUploadingProof(false);
      setProofOrderId(null);
      if (proofInputRef.current) proofInputRef.current.value = "";
    }
  };

  const available = orders.filter((o) => !o.agentId);
  const myActive = orders.filter((o) => o.agentId === user?.id && !["delivered", "cancelled"].includes(o.status));
  const myCompleted = orders.filter((o) => o.agentId === user?.id && o.status === "delivered");

  if (loading) {
    return (
      <div className="wrap spinner-center">
        <div className="spinner" />
      </div>
    );
  }

  return (
    <div className="wrap stack-lg">
      <input
        ref={proofInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        capture="environment"
        style={{ display: "none" }}
        onChange={(e) => handleUploadProof(e.target.files?.[0])}
      />
      <section className="portal-banner">
        <div>
          <div className="portal-banner-eyebrow">
            <Bike size={13} /> Rider Partner Console
          </div>
          <h1>Delivery Agent Console</h1>
          <p>
            {user?.vehicleType || "Vehicle"} {user?.vehicleNumber ? `• ${user.vehicleNumber}` : ""} — claim nearby pickups and verify handovers via OTP.
          </p>
        </div>
        <div className="portal-status-pill">
          <span className={user?.isOnline ? "pulse-dot" : ""} style={!user?.isOnline ? { width: 10, height: 10, borderRadius: "50%", background: "#94a3b8" } : {}} />
          <span className="text-sm font-bold">{user?.isOnline ? "Online & Ready" : "Offline"}</span>
          <button
            type="button"
            className={`switch ${user?.isOnline ? "on" : ""}`}
            onClick={toggleOnline}
            aria-label="Toggle availability"
          />
        </div>
      </section>

      {!user?.isApproved && (
        <div className="alert alert-warning">
          Your delivery agent account is <strong>awaiting admin approval</strong>. Once approved, open pickups will appear here.
        </div>
      )}

      <div className="grid-4">
        <div className="kpi-card">
          <div>
            <div className="kpi-label">Available Pickups</div>
            <div className="kpi-value">{available.length}</div>
          </div>
          <span className="kpi-icon kpi-icon-orange">
            <Bike size={20} />
          </span>
        </div>
        <div className="kpi-card">
          <div>
            <div className="kpi-label">Active Deliveries</div>
            <div className="kpi-value">{myActive.length}</div>
          </div>
          <span className="kpi-icon kpi-icon-indigo">
            <Truck size={20} />
          </span>
        </div>
        <div className="kpi-card">
          <div>
            <div className="kpi-label">Completed</div>
            <div className="kpi-value">{earnings.completedDeliveries}</div>
          </div>
          <span className="kpi-icon kpi-icon-green">
            <CheckCircle2 size={20} />
          </span>
        </div>
        <div className="kpi-card">
          <div>
            <div className="kpi-label">Total Earned</div>
            <div className="kpi-value">{formatCurrency(earnings.totalEarned)}</div>
          </div>
          <span className="kpi-icon kpi-icon-teal">
            <Wallet size={20} />
          </span>
        </div>
      </div>

      {section === "active" && (
        <div className="stack">
          {optRoute && optRoute.orderedStops?.length > 2 && (
            <div className="card stack-xs" style={{ background: "var(--surface-alt)", borderColor: "rgba(12,154,99,0.28)" }}>
              <div className="row-between" style={{ flexWrap: "wrap", gap: "0.4rem" }}>
                <strong className="text-sm">Optimized Multi-Order Stop Sequence ({optRoute.totalDistanceKm} km)</strong>
                <span className="badge badge-success">Saves ~{optRoute.savedDistanceKm} km</span>
              </div>
              <div className="row-wrap" style={{ gap: "0.35rem" }}>
                {optRoute.orderedStops.map((s, idx) => (
                  <span key={`${s.orderId}-${s.type}`} className={`badge ${s.type === "pickup" ? "badge-info" : "badge-pending"}`}>
                    {idx + 1}. {s.type === "pickup" ? "Pickup" : "Drop"} {s.orderCode}
                  </span>
                ))}
              </div>
            </div>
          )}
          {myActive.length === 0 ? (
            <div className="card empty-state">
              <Truck size={36} />
              <p className="font-semibold">No active deliveries right now</p>
              <Link to="/agent/available" className="btn btn-primary btn-sm">
                Browse Available Pickups
              </Link>
            </div>
          ) : (
            myActive.map((order) => (
              <div key={order.id} className={`order-ticket status-${order.status} stack-sm`}>
                <div className="row-between">
                  <div className="row-wrap">
                    <span className="order-code-pill">{order.orderCode}</span>
                    <ServiceBadge serviceType={order.serviceType} />
                    <StatusBadge status={order.status} />
                  </div>
                  <strong className="text-success" style={{ fontSize: "1.12rem", fontVariantNumeric: "tabular-nums" }}>
                    Fee: {formatCurrency(order.deliveryFee + (order.tipAmount || 0) + (order.serviceType === "courier" ? order.subtotal * 0.6 : 0))}
                    {order.tipAmount > 0 && <span className="text-xs text-muted"> (incl. ₹{order.tipAmount} tip)</span>}
                  </strong>
                </div>

                {(order.deliveryPreferences || []).length > 0 && (
                  <div className="row-wrap" style={{ gap: "0.35rem" }}>
                    {order.deliveryPreferences.map((pref) => (
                      <span key={pref} className="badge badge-info">{pref}</span>
                    ))}
                  </div>
                )}

                <div className="grid-2 text-sm">
                  <div><MapPin size={13} style={{ display: "inline", marginRight: 4 }} /><strong>Pickup:</strong> {order.pickupLocation}</div>
                  <div><MapPin size={13} style={{ display: "inline", marginRight: 4 }} /><strong>Drop:</strong> {order.dropLocation}</div>
                </div>
                <div className="text-xs text-muted">
                  Recipient: {order.recipientName || order.customerName}
                  {order.recipientPhone ? ` • ${order.recipientPhone}` : ""}
                  {order.vendorName && ` • Shop: ${order.vendorName}`}
                  {order.paymentMethod === "cod" && order.paymentStatus === "pending" && (
                    <span className="badge badge-pending" style={{ marginLeft: "0.5rem" }}>
                      Collect COD: {formatCurrency(order.totalAmount)}
                    </span>
                  )}
                </div>

                {["accepted", "preparing"].includes(order.status) && order.serviceType !== "courier" && (
                  <div className="alert alert-info text-xs">
                    Shop is currently preparing this order. Head over when ready for pickup.
                  </div>
                )}

                <div className="row-wrap" style={{ justifyContent: "flex-end", paddingTop: "0.35rem" }}>
                  {order.vendorPhone && order.serviceType !== "courier" && (
                    <a href={`tel:${order.vendorPhone}`} className="btn btn-outline btn-sm">
                      <Phone size={14} /> Call Shop
                    </a>
                  )}
                  {(order.recipientPhone || order.customerPhone) && (
                    <a href={`tel:${order.recipientPhone || order.customerPhone}`} className="btn btn-outline btn-sm">
                      <Phone size={14} /> Call Customer
                    </a>
                  )}
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => setChatOrder(order)}>
                    <MessageCircle size={14} /> Chat
                  </button>
                  {["picked_up", "out_for_delivery"].includes(order.status) && (
                    <button
                      type="button"
                      className={`btn btn-sm ${order.deliveryProofUrl ? "btn-outline" : "btn-secondary"}`}
                      disabled={uploadingProof && proofOrderId === order.id}
                      onClick={() => { setProofOrderId(order.id); proofInputRef.current?.click(); }}
                    >
                      <Camera size={14} />{" "}
                      {uploadingProof && proofOrderId === order.id
                        ? "Uploading..."
                        : order.deliveryProofUrl
                        ? "✓ Proof Uploaded"
                        : "Upload Delivery Photo"}
                    </button>
                  )}
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => shareLocation(order)}>
                    <Navigation size={14} /> Update GPS
                  </button>
                  {["ready_for_pickup", "picked_up", "out_for_delivery"].includes(order.status) && (
                    <Link to={`/agent/route/${order.orderCode}`} className="btn btn-outline btn-sm">
                      <Map size={14} className="text-primary" /> Map
                    </Link>
                  )}
                  {((order.serviceType === "courier" && order.status === "accepted") ||
                    order.status === "ready_for_pickup") && (
                    <button type="button" className="btn btn-teal btn-sm" onClick={() => handleStatus(order, "picked_up")}>
                      Mark Picked Up
                    </button>
                  )}
                  {((order.serviceType === "courier" && order.status === "accepted") ||
                    ["ready_for_pickup", "picked_up"].includes(order.status)) && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => handleStatus(order, "out_for_delivery", true)}
                    >
                      Start Delivery
                    </button>
                  )}
                  {["picked_up", "out_for_delivery"].includes(order.status) && (
                    <button type="button" className="btn btn-success btn-sm" onClick={() => setOtpTarget(order)}>
                      <ShieldCheck size={14} /> Verify OTP &amp; Complete
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {section === "available" && (
        <div className="stack">
          {available.length === 0 ? (
            <div className="card empty-state">
              <Bike size={36} />
              <p className="font-semibold">No pickups waiting right now</p>
              <p className="text-sm">Ready food/print orders and pending courier parcels appear here automatically.</p>
            </div>
          ) : (
            available.map((order) => (
              <div key={order.id} className="card row-between">
                <div className="stack-sm" style={{ gap: "0.3rem" }}>
                  <div className="row-wrap">
                    <span className="mono font-bold">{order.orderCode}</span>
                    <ServiceBadge serviceType={order.serviceType} />
                    <StatusBadge status={order.status} />
                  </div>
                  <div className="text-sm">
                    <strong>From:</strong> {order.pickupLocation} → <strong>To:</strong> {order.dropLocation}
                  </div>
                  <div className="text-xs text-muted">
                    Placed {formatDateTime(order.createdAt)}
                    {order.scheduledFor ? ` • Scheduled: ${formatDateTime(order.scheduledFor)}` : ""}
                  </div>
                </div>
                <div className="stack-sm" style={{ alignItems: "flex-end" }}>
                  <span className="font-bold text-success">
                    Earn {formatCurrency(order.deliveryFee + (order.serviceType === "courier" ? order.subtotal * 0.6 : 0))}
                  </span>
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => handleClaim(order)}>
                    Accept Pickup
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {section === "earnings" && (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Order</th>
                <th>Service</th>
                <th>Route</th>
                <th>Delivered</th>
                <th>Earned</th>
              </tr>
            </thead>
            <tbody>
              {(earnings.history || []).length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ textAlign: "center", padding: "2rem" }} className="text-muted">
                    No completed deliveries yet.
                  </td>
                </tr>
              ) : (
                earnings.history.map((h) => (
                  <tr key={h.orderCode}>
                    <td className="mono font-semibold">{h.orderCode}</td>
                    <td style={{ textTransform: "capitalize" }}>{h.serviceType}</td>
                    <td className="text-xs">{h.pickupLocation} → {h.dropLocation}</td>
                    <td className="text-xs text-muted">{formatDateTime(h.deliveredAt)}</td>
                    <td className="font-bold text-success">+{formatCurrency(h.amount)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      <OtpModal
        isOpen={Boolean(otpTarget)}
        orderCode={otpTarget?.orderCode}
        onClose={() => setOtpTarget(null)}
        onVerify={handleVerifyOtp}
      />

      {chatOrder && (
        <div className="modal-backdrop" onClick={() => setChatOrder(null)}>
          <div className="modal stack" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 520 }}>
            <div className="row-between">
              <h3>Chat — {chatOrder.orderCode}</h3>
              <button type="button" className="icon-btn" onClick={() => setChatOrder(null)} aria-label="Close chat">
                <X size={16} />
              </button>
            </div>
            <OrderChatWidget orderId={chatOrder.id} title="Order Chat" />
          </div>
        </div>
      )}
    </div>
  );
}

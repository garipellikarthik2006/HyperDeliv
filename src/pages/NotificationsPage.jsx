import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Bell,
  Bike,
  CheckCheck,
  CheckCircle2,
  MapPin,
  MessageSquare,
  Phone,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { apiRequest } from "../lib/api.js";
import { formatCurrency, formatDateTime } from "../lib/format.js";

function getCategoryMeta(category) {
  switch (category) {
    case "agent_assignment":
      return { label: "Customer Details Shared", icon: Bike, tone: "kpi-icon-orange" };
    case "delivery_confirmed":
      return { label: "Delivery Confirmed", icon: ShieldCheck, tone: "kpi-icon-green" };
    case "otp_sms":
      return { label: "SMS OTP", icon: MessageSquare, tone: "kpi-icon-indigo" };
    case "order_delivered":
      return { label: "Order Delivered", icon: CheckCircle2, tone: "kpi-icon-green" };
    default:
      return { label: "Order Update", icon: Bell, tone: "kpi-icon-teal" };
  }
}

export default function NotificationsPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [items, setItems] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [emailConfigured, setEmailConfigured] = useState(false);
  const [smsConfigured, setSmsConfigured] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadNotifications = useCallback(async () => {
    try {
      const data = await apiRequest("/notifications");
      setItems(data.notifications || []);
      setUnreadCount(Number(data.unreadCount || 0));
      setEmailConfigured(Boolean(data.emailConfigured));
      setSmsConfigured(Boolean(data.smsConfigured));
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  const handleMarkAllRead = async () => {
    try {
      await apiRequest("/notifications/read-all", { method: "POST" });
      toast("All notifications marked as read.", "success");
      loadNotifications();
      window.dispatchEvent(new CustomEvent("hyperdeliv:notifications-updated"));
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const handleMarkOneRead = async (id) => {
    try {
      await apiRequest(`/notifications/${id}/read`, { method: "PATCH" });
      setItems((prev) => prev.map((item) => (item.id === id ? { ...item, isRead: true } : item)));
      setUnreadCount((c) => Math.max(0, c - 1));
      window.dispatchEvent(new CustomEvent("hyperdeliv:notifications-updated"));
    } catch {
      // ignore
    }
  };

  if (loading) {
    return (
      <div className="wrap spinner-center">
        <div className="spinner" />
        <span>Loading notifications...</span>
      </div>
    );
  }

  return (
    <div className="wrap stack-lg">
      <section className="portal-banner">
        <div>
          <div className="portal-banner-eyebrow">
            <Sparkles size={13} /> Trust &amp; Dispatch Center
          </div>
          <h1>Notifications</h1>
          <p>
            {user?.role === "agent"
              ? "Auto-shared customer details from kitchens and print shops appear here instantly on assignment."
              : user?.role === "food_vendor" || user?.role === "print_vendor"
              ? "OTP-verified delivery confirmations shared automatically by delivery agents appear here."
              : "SMS handover OTP status, delivery partner assignments, and delivery confirmations."}
          </p>
        </div>

        <button
          type="button"
          className="btn btn-outline"
          disabled={unreadCount === 0}
          style={{ background: "rgba(255,255,255,0.12)", color: "#fff", borderColor: "rgba(255,255,255,0.28)" }}
          onClick={handleMarkAllRead}
        >
          <CheckCheck size={16} /> Mark All Read ({unreadCount})
        </button>
      </section>

      {!emailConfigured && !smsConfigured && (
        <div className="alert alert-warning text-xs">
          <span>
            <strong>OTP Delivery Notice:</strong> Add free Gmail SMTP keys (
            <code>SMTP_USER</code> and <code>SMTP_PASS</code> App Password) in <code>.env</code>{" "}
            to deliver 4-digit OTPs straight to customers&apos; email inboxes. Raw OTPs are hidden from the app for security.
          </span>
        </div>
      )}

      {items.length === 0 ? (
        <div className="card empty-state">
          <Bell size={40} />
          <h3>No notifications yet</h3>
          <p className="text-sm">Assignment packets, delivery confirmations, and SMS OTP logs will appear here automatically.</p>
        </div>
      ) : (
        <div className="stack">
          {items.map((n) => {
            const meta = getCategoryMeta(n.category);
            const Icon = meta.icon;
            const p = n.payload;

            return (
              <article
                key={n.id}
                className="card stack-sm"
                style={{
                  borderLeft: n.isRead ? "1px solid var(--border)" : "4px solid var(--primary)",
                }}
                onClick={() => {
                  if (!n.isRead) handleMarkOneRead(n.id);
                }}
              >
                <div className="row-between">
                  <div className="row">
                    <span className={`kpi-icon ${meta.tone}`} style={{ width: 42, height: 42 }}>
                      <Icon size={19} />
                    </span>
                    <div>
                      <div className="row-wrap" style={{ gap: "0.45rem" }}>
                        <strong style={{ fontSize: "1.02rem" }}>{n.title}</strong>
                        <span className="badge badge-neutral">{meta.label}</span>
                        {!n.isRead && <span className="badge badge-out_for_delivery">New</span>}
                        {n.smsStatus && (
                          <span className={`badge ${n.smsStatus === "sent" ? "badge-success" : "badge-pending"}`}>
                            {n.channel === "email" ? "Email" : "SMS"}: {n.smsStatus.replaceAll("_", " ")}
                          </span>
                        )}
                      </div>
                      <span className="text-xs text-muted">{formatDateTime(n.createdAt)}</span>
                    </div>
                  </div>
                  {n.orderCode && (
                    <Link
                      to={user?.role === "agent" ? "/agent" : user?.role?.includes("vendor") ? "/vendor" : `/tracking/${n.orderCode}`}
                      className="order-code-pill"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {n.orderCode}
                    </Link>
                  )}
                </div>

                <p className="text-sm text-secondary">{n.message}</p>

                {/* Auto-shared Customer Details Packet for Delivery Agent */}
                {n.category === "agent_assignment" && p && (
                  <div className="card" style={{ background: "var(--surface-alt)", boxShadow: "none", padding: "1rem 1.15rem" }}>
                    <div className="grid-2 text-sm" style={{ gap: "0.7rem" }}>
                      <div><strong>Customer:</strong> {p.customerName}</div>
                      <div>
                        <strong>Phone:</strong>{" "}
                        {p.customerPhone && p.customerPhone !== "Not provided" ? (
                          <a href={`tel:${p.customerPhone}`} className="text-primary font-bold">
                            <Phone size={12} style={{ display: "inline", marginRight: 4 }} />
                            {p.customerPhone}
                          </a>
                        ) : "Not provided"}
                      </div>
                      <div><MapPin size={12} style={{ display: "inline", marginRight: 4 }} /><strong>Pickup:</strong> {p.pickupLocation}</div>
                      <div><MapPin size={12} style={{ display: "inline", marginRight: 4 }} /><strong>Drop-off:</strong> {p.dropLocation}</div>
                      <div><strong>Items:</strong> {p.itemsSummary}</div>
                      <div>
                        <strong>Payment:</strong>{" "}
                        {String(p.paymentMethod || "").toUpperCase()} • {String(p.paymentStatus || "").toUpperCase()} ({formatCurrency(p.totalAmount)})
                      </div>
                    </div>
                    {p.specialInstructions && (
                      <div className="text-xs text-muted" style={{ marginTop: "0.5rem" }}>
                        <strong>Instructions:</strong> {p.specialInstructions}
                      </div>
                    )}
                  </div>
                )}

                {/* Auto-shared Delivery Completion Confirmation for Vendor */}
                {n.category === "delivery_confirmed" && p && (
                  <div className="card" style={{ background: "var(--emerald-soft)", borderColor: "rgba(12,154,99,0.22)", boxShadow: "none", padding: "1rem 1.15rem" }}>
                    <div className="grid-2 text-sm" style={{ gap: "0.65rem" }}>
                      <div><strong>Delivered To:</strong> {p.customerName}</div>
                      <div><strong>Delivered By:</strong> {p.agentName} {p.agentPhone ? `(${p.agentPhone})` : ""}</div>
                      <div><strong>Drop-off:</strong> {p.dropLocation}</div>
                      <div><strong>Verified At:</strong> {formatDateTime(p.deliveredAt)}</div>
                      <div><strong>OTP Check:</strong> <span className="badge badge-success">Verified via Customer SMS OTP</span></div>
                      <div><strong>Payment:</strong> {String(p.paymentMethod || "").toUpperCase()} • {formatCurrency(p.totalAmount)}</div>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

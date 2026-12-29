import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Bike,
  Camera,
  CheckCircle2,
  ClipboardList,
  Clock,
  Download,
  Image as ImageIcon,
  Loader2,
  MessageCircle,
  MessageSquare,
  Pencil,
  Phone,
  Plus,
  Printer,
  Sparkles,
  Trash2,
  Utensils,
  Wallet,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { apiRequest, downloadAuthorizedFile } from "../lib/api.js";
import { onWsEvent } from "../lib/ws.js";
import { formatCurrency, formatDateTime } from "../lib/format.js";
import { getDishImage } from "../lib/media.js";
import { StatusBadge } from "../components/StatusBadge.jsx";
import OrderChatWidget from "../components/OrderChatWidget.jsx";

export default function VendorDashboardPage({ section = "orders" }) {
  const { user, refreshUser } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const isFood = user?.role === "food_vendor";
  const editImageInputRef = useRef(null);

  const [orders, setOrders] = useState([]);
  const [earnings, setEarnings] = useState({ totalOrders: 0, completedOrders: 0, activeOrders: 0, totalEarned: 0, history: [] });
  const [menuItems, setMenuItems] = useState([]);
  const [updatingItemId, setUpdatingItemId] = useState(null);
  const [pendingPhotoItemId, setPendingPhotoItemId] = useState(null);
  const [rates, setRates] = useState({ bwPerPage: 3, colorPerPage: 8, bindingFee: 25 });
  const [sendingOtpId, setSendingOtpId] = useState(null);
  const [chatOrder, setChatOrder] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(async () => {
    try {
      const [ordRes, earnRes] = await Promise.all([
        apiRequest("/orders"),
        apiRequest("/vendor/earnings"),
      ]);
      setOrders(ordRes.orders || []);
      setEarnings(earnRes.earnings || earnings);

      if (isFood) {
        const menuRes = await apiRequest("/vendor/menu");
        setMenuItems(menuRes.items || []);
      } else {
        const rateRes = await apiRequest("/vendor/print-rates");
        if (rateRes.rates) setRates(rateRes.rates);
      }
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setLoading(false);
    }
  }, [isFood, toast]);

  useEffect(() => {
    loadData();
    const timer = setInterval(() => {
      apiRequest("/orders").then((d) => setOrders(d.orders || [])).catch(() => {});
    }, 25000);
    const unsub = onWsEvent((ev) => {
      if (ev.type === "order_updated") {
        apiRequest("/orders").then((d) => setOrders(d.orders || [])).catch(() => {});
      }
    });
    return () => {
      clearInterval(timer);
      unsub();
    };
  }, [loadData]);

  const toggleOnline = async () => {
    try {
      await apiRequest("/auth/me", { method: "PATCH", body: JSON.stringify({ isOnline: !user.isOnline }) });
      await refreshUser();
      toast(user.isOnline ? "Shop set to Offline" : "Shop is now Open!", "info");
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const handleReplaceExistingPhoto = async (file) => {
    if (!file || !pendingPhotoItemId) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      toast("Please select a PNG, JPG, or WEBP image.", "error");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast("Image must be 5 MB or smaller.", "error");
      return;
    }

    const itemId = pendingPhotoItemId;
    setUpdatingItemId(itemId);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const up = await apiRequest("/uploads/image", { method: "POST", body: formData });
      await apiRequest(`/vendor/menu/${itemId}`, {
        method: "PATCH",
        body: JSON.stringify({ imageUrl: up.image?.url || "" }),
      });
      toast("Dish photo updated!", "success");
      loadData();
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setUpdatingItemId(null);
      setPendingPhotoItemId(null);
      if (editImageInputRef.current) editImageInputRef.current.value = "";
    }
  };

  const handleAccept = async (order) => {
    try {
      const res = await apiRequest(`/orders/${order.id}/accept`, { method: "POST" });
      if (res?.otpSms?.status === "sent") {
        toast(`Accepted ${order.orderCode} — 4-digit OTP sent to customer's email!`, "success", 5000);
      } else if (res?.otpSms?.status === "not_configured" || res?.otpSms?.status === "failed") {
        toast(`Accepted ${order.orderCode}, but OTP email could not be sent: ${res.otpSms.error || "Check email gateway config."}`, "info", 6500);
      } else {
        toast(`Accepted ${order.orderCode}`, "success");
      }
      loadData();
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const handleStatus = async (order, nextStatus) => {
    try {
      await apiRequest(`/orders/${order.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      toast(`Updated ${order.orderCode}`, "success");
      loadData();
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const handleSendOtp = async (order) => {
    setSendingOtpId(order.id);
    try {
      const res = await apiRequest(`/orders/${order.id}/send-otp`, { method: "POST" });
      toast(res.message || `Handover OTP sent to customer for ${order.orderCode}`, "success");
      loadData();
    } catch (err) {
      toast(err.message, "error");
      loadData();
    } finally {
      setSendingOtpId(null);
    }
  };

  const handleAdjustEta = async (order, delta) => {
    const nextMinutes = Math.max(5, Math.min(240, Number(order.estimatedMinutes || 30) + delta));
    try {
      await apiRequest(`/orders/${order.id}/eta`, {
        method: "PATCH",
        body: JSON.stringify({ estimatedMinutes: nextMinutes }),
      });
      toast(`Updated ETA for ${order.orderCode} to ~${nextMinutes} mins`, "success");
      loadData();
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const handleToggleItem = async (item) => {
    await apiRequest(`/vendor/menu/${item.id}`, {
      method: "PATCH",
      body: JSON.stringify({ isAvailable: !item.isAvailable }),
    });
    loadData();
  };

  const handleDeleteItem = async (id) => {
    await apiRequest(`/vendor/menu/${id}`, { method: "DELETE" });
    toast("Dish removed.", "info");
    loadData();
  };

  const handleSaveRates = async (e) => {
    e.preventDefault();
    try {
      await apiRequest("/vendor/print-rates", {
        method: "PUT",
        body: JSON.stringify({
          bwPerPage: Number(rates.bwPerPage),
          colorPerPage: Number(rates.colorPerPage),
          bindingFee: Number(rates.bindingFee),
        }),
      });
      toast("Print shop rates updated.", "success");
    } catch (err) {
      toast(err.message, "error");
    }
  };

  if (loading) {
    return (
      <div className="wrap spinner-center">
        <div className="spinner" />
      </div>
    );
  }

  return (
    <div className="wrap stack-lg">
      {/* Executive Dark Portal Banner */}
      <section className="portal-banner">
        <div>
          <div className="portal-banner-eyebrow">
            <Sparkles size={13} />
            {isFood ? "Kitchen Partner Studio" : "Print Studio Partner"}
          </div>
          <h1>{user?.vendorBusinessName || (isFood ? "Home Kitchen" : "Print Shop")}</h1>
          <p>
            {isFood
              ? "Manage incoming meal orders, showcase dish photos, and track kitchen earnings."
              : "Download customer documents, process jobs quickly, and tune print rates."}
          </p>
        </div>

        <div className="portal-status-pill">
          <span
            className={user?.isOnline ? "pulse-dot" : ""}
            style={!user?.isOnline ? { width: 10, height: 10, borderRadius: "50%", background: "#94a3b8" } : {}}
          />
          <span className="text-sm font-bold">{user?.isOnline ? "Accepting Orders" : "Shop Offline"}</span>
          <button
            type="button"
            className={`switch ${user?.isOnline ? "on" : ""}`}
            onClick={toggleOnline}
            aria-label="Toggle shop availability"
          />
        </div>
      </section>

      {!user?.isApproved && (
        <div className="alert alert-warning">
          Your vendor account is <strong>pending admin approval</strong>. Once approved, customers can browse your shop and place orders.
        </div>
      )}

      {section === "orders" && (
        <div className="stack-lg">
          <div className="grid-4">
            <div className="kpi-card">
              <div>
                <div className="kpi-label">Pending Requests</div>
                <div className="kpi-value">{orders.filter((o) => o.status === "pending").length}</div>
                <div className="kpi-hint">Awaiting acceptance</div>
              </div>
              <span className="kpi-icon kpi-icon-orange">
                <Clock size={21} />
              </span>
            </div>
            <div className="kpi-card accent-indigo">
              <div>
                <div className="kpi-label">Active Jobs</div>
                <div className="kpi-value">{earnings.activeOrders}</div>
                <div className="kpi-hint">In kitchen / dispatch</div>
              </div>
              <span className="kpi-icon kpi-icon-indigo">
                <ClipboardList size={21} />
              </span>
            </div>
            <div className="kpi-card accent-green">
              <div>
                <div className="kpi-label">Completed</div>
                <div className="kpi-value">{earnings.completedOrders}</div>
                <div className="kpi-hint">OTP-verified drops</div>
              </div>
              <span className="kpi-icon kpi-icon-green">
                <CheckCircle2 size={21} />
              </span>
            </div>
            <div className="kpi-card accent-teal">
              <div>
                <div className="kpi-label">Total Earned</div>
                <div className="kpi-value">{formatCurrency(earnings.totalEarned)}</div>
                <div className="kpi-hint">Subtotal earnings</div>
              </div>
              <span className="kpi-icon kpi-icon-teal">
                <Wallet size={21} />
              </span>
            </div>
          </div>

          <div className="stack">
            {orders.length === 0 ? (
              <div className="card empty-state">
                {isFood ? <Utensils size={38} /> : <Printer size={38} />}
                <p className="font-semibold">No orders yet</p>
                <p className="text-sm">New customer orders will appear here automatically.</p>
              </div>
            ) : (
              orders.map((order) => (
                <div key={order.id} className={`order-ticket status-${order.status} stack-sm`}>
                  <div className="row-between">
                    <div className="row-wrap">
                      <span className="order-code-pill">{order.orderCode}</span>
                      <StatusBadge status={order.status} />
                      {!["delivered", "cancelled"].includes(order.status) && (
                        <span className="badge badge-info">
                          <Clock size={11} /> ETA ~{order.estimatedMinutes || 30} min
                        </span>
                      )}
                      {order.agentName && (
                        <span className="badge badge-neutral">Agent: {order.agentName}</span>
                      )}
                      {order.status !== "pending" && !["delivered", "cancelled"].includes(order.status) && (
                        <span
                          className={`badge ${
                            order.otpSmsStatus === "sent"
                              ? "badge-success"
                              : order.otpSmsStatus === "failed"
                              ? "badge-danger"
                              : "badge-pending"
                          }`}
                        >
                          {order.otpSmsStatus === "sent"
                            ? "OTP Sent"
                            : order.otpSmsStatus === "failed"
                            ? "OTP Send Failed"
                            : "OTP Not Sent Yet"}
                        </span>
                      )}
                    </div>
                    <strong className="text-primary" style={{ fontSize: "1.18rem", fontVariantNumeric: "tabular-nums" }}>
                      {formatCurrency(order.subtotal)}
                    </strong>
                  </div>

                  {order.serviceType === "food" && Array.isArray(order.items) && (
                    <div className="text-sm font-semibold">
                      {order.items.map((i) => `${i.name} × ${i.quantity}`).join(", ")}
                    </div>
                  )}

                  {order.serviceType === "print" && order.items && (
                    <div className="text-sm">
                      <strong>{order.items.fileName}</strong> — {order.items.pages} pg × {order.items.copies} copies ({order.items.printType?.toUpperCase()}
                      {order.items.doubleSided ? ", Double-sided" : ""}
                      {order.items.binding ? ", Binding" : ""})
                    </div>
                  )}

                  <div className="grid-4 text-xs text-muted" style={{ gap: "0.65rem" }}>
                    <div><strong>Customer:</strong> {order.customerName}</div>
                    <div><strong>Drop-off:</strong> {order.dropLocation}</div>
                    <div><strong>Scheduled:</strong> {order.scheduledFor ? formatDateTime(order.scheduledFor) : "ASAP"}</div>
                    <div><strong>Placed:</strong> {formatDateTime(order.createdAt)}</div>
                  </div>

                  {order.specialInstructions && (
                    <div className="alert alert-info text-xs">
                      Note: {order.specialInstructions}
                    </div>
                  )}
                  {Array.isArray(order.cancelledItems) && order.cancelledItems.length > 0 && (
                    <div className="alert alert-warning text-xs">
                      <strong>Partially Cancelled / Returned:</strong>{" "}
                      {order.cancelledItems.map((ci) => `${ci.name} ×${ci.quantity}`).join(", ")}
                    </div>
                  )}

                  <div className="row-wrap" style={{ justifyContent: "flex-end", paddingTop: "0.4rem" }}>
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => setChatOrder(order)}>
                      <MessageCircle size={14} /> Chat
                    </button>
                    {order.deliveryProofUrl && (
                      <a href={order.deliveryProofUrl} target="_blank" rel="noreferrer" className="btn btn-outline btn-sm">
                        <ImageIcon size={14} /> Delivery Proof
                      </a>
                    )}
                    {order.serviceType === "print" && order.uploadId && (
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() => downloadAuthorizedFile(order.uploadId, order.uploadName || "document")}
                      >
                        <Download size={14} /> Download File
                      </button>
                    )}

                    {order.status === "pending" && (
                      <button type="button" className="btn btn-success btn-sm" onClick={() => handleAccept(order)}>
                        Accept Order
                      </button>
                    )}
                    {order.status === "accepted" && (
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => handleStatus(order, "preparing")}>
                        {isFood ? "Start Preparing" : "Start Printing"}
                      </button>
                    )}
                    {(order.status === "accepted" || order.status === "preparing") && (
                      <button type="button" className="btn btn-teal btn-sm" onClick={() => handleStatus(order, "ready_for_pickup")}>
                        Mark Ready for Pickup
                      </button>
                    )}

                    {/* Quick ETA bump so customers always see accurate arrival timing */}
                    {!["delivered", "cancelled"].includes(order.status) && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => handleAdjustEta(order, 10)}
                        title="Add 10 minutes to customer's estimated delivery time"
                      >
                        <Clock size={13} /> +10 min ETA
                      </button>
                    )}

                    {/* Vendor controls sending the handover OTP SMS (from HyperDeliv's platform sender on vendor's behalf) */}
                    {["accepted", "preparing", "ready_for_pickup", "picked_up", "out_for_delivery"].includes(order.status) && (
                      <button
                        type="button"
                        className={`btn btn-sm ${order.otpSmsStatus === "sent" ? "btn-outline" : "btn-dark"}`}
                        disabled={sendingOtpId === order.id}
                        onClick={() => handleSendOtp(order)}
                      >
                        <MessageSquare size={14} />{" "}
                        {sendingOtpId === order.id
                          ? "Sending OTP..."
                          : order.otpSmsStatus === "sent"
                          ? "Resend OTP"
                          : "Send OTP to Customer"}
                      </button>
                    )}

                    {/* Hierarchy: Vendor contacts & assigns delivery agent; vendor NEVER delivers directly */}
                    {["accepted", "preparing", "ready_for_pickup"].includes(order.status) && !order.agentId && (
                      <Link
                        to={`/vendor/orders/${order.orderCode}/assign-agent`}
                        className={`btn btn-sm ${order.status === "ready_for_pickup" ? "btn-primary" : "btn-outline"}`}
                      >
                        <Bike size={14} /> Contact &amp; Assign Delivery Agent
                      </Link>
                    )}

                    {order.agentId && (
                      <>
                        {order.agentPhone && (
                          <a href={`tel:${order.agentPhone}`} className="btn btn-outline btn-sm">
                            <Phone size={14} /> Call {order.agentName.split(" ")[0]}
                          </a>
                        )}
                        {["accepted", "preparing", "ready_for_pickup"].includes(order.status) && (
                          <Link
                            to={`/vendor/orders/${order.orderCode}/assign-agent`}
                            className="btn btn-secondary btn-sm"
                          >
                            Change Agent
                          </Link>
                        )}
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {section === "catalog" && isFood && (
        <div className="stack-lg">
          <input
            ref={editImageInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            style={{ display: "none" }}
            onChange={(e) => handleReplaceExistingPhoto(e.target.files?.[0])}
          />

          <div className="row-between">
            <div>
              <h2>Your Kitchen Menu ({menuItems.length})</h2>
              <p className="text-sm text-muted">
                Browse your live dishes below, tap a card to edit or update its photo, or add a new item on a dedicated page.
              </p>
            </div>
          </div>

          {menuItems.length === 0 ? (
            <div className="card empty-state">
              <Utensils size={42} />
              <h3>No dishes on your menu yet</h3>
              <p className="text-sm">Click the button below to upload a photo and publish your first dish.</p>
              <Link to="/vendor/menu/new" className="btn btn-primary btn-lg">
                <Plus size={17} /> Add Items to Menu
              </Link>
            </div>
          ) : (
            <div className="grid-auto-dishes">
              {menuItems.map((item) => (
                <article key={item.id} className="menu-photo-card">
                  <div className="menu-photo-media">
                    <img src={getDishImage(item)} alt={item.name} />
                    <span className="menu-photo-veg-badge">
                      {item.isVeg ? "● Veg" : "▲ Non-Veg"}
                    </span>
                    <button
                      type="button"
                      className="menu-photo-overlay-btn"
                      disabled={updatingItemId === item.id}
                      onClick={() => {
                        setPendingPhotoItemId(item.id);
                        editImageInputRef.current?.click();
                      }}
                    >
                      {updatingItemId === item.id ? (
                        <Loader2 size={13} className="spin-icon" />
                      ) : (
                        <Camera size={13} />
                      )}
                      {item.imageUrl ? "Change Photo" : "Add Photo"}
                    </button>
                  </div>

                  <div className="menu-photo-body">
                    <div className="row-between" style={{ gap: "0.4rem" }}>
                      <div className="row-wrap" style={{ gap: "0.3rem" }}>
                        <span className="badge badge-neutral">{item.category}</span>
                        {item.stockQty !== null && item.stockQty !== undefined && (
                          <span className={`badge ${item.stockQty === 0 ? "badge-danger" : item.isLowStock ? "badge-pending" : "badge-success"}`}>
                            {item.stockQty === 0 ? "Out of stock" : item.isLowStock ? `Low: ${item.stockQty} left` : `${item.stockQty} in stock`}
                          </span>
                        )}
                      </div>
                      <span className="font-bold text-primary" style={{ fontSize: "1.08rem", fontVariantNumeric: "tabular-nums" }}>
                        {formatCurrency(item.price)}
                      </span>
                    </div>
                    <h3 style={{ fontSize: "1.04rem" }}>{item.name}</h3>
                    {item.description && (
                      <p className="text-xs text-muted" style={{ flex: 1 }}>{item.description}</p>
                    )}
                    <div className="row-between" style={{ marginTop: "auto", paddingTop: "0.55rem", borderTop: "1px solid var(--border)" }}>
                      <div className="row" style={{ gap: "0.5rem" }}>
                        <button
                          type="button"
                          className={`switch ${item.isAvailable ? "on" : ""}`}
                          onClick={() => handleToggleItem(item)}
                          title="Toggle availability"
                        />
                        <span className="text-xs font-semibold text-muted">
                          {item.isAvailable ? "In Stock" : "Paused"}
                        </span>
                      </div>
                      <div className="row" style={{ gap: "0.35rem" }}>
                        {item.stockQty !== null && item.stockQty !== undefined && (
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            style={{ padding: "0.2rem 0.45rem", fontSize: "0.7rem" }}
                            title="Add 10 stock"
                            onClick={async () => {
                              await apiRequest(`/vendor/menu/${item.id}`, {
                                method: "PATCH",
                                body: JSON.stringify({ stockQty: item.stockQty + 10, isAvailable: true }),
                              });
                              toast(`Restocked ${item.name} (+10)!`, "success");
                              loadData();
                            }}
                          >
                            +10
                          </button>
                        )}
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ width: 34, height: 34 }}
                          onClick={() => navigate(`/vendor/menu/${item.id}/edit`)}
                          aria-label={`Edit ${item.name}`}
                          title="Edit dish"
                        >
                          <Pencil size={14} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ width: 34, height: 34 }}
                          onClick={() => handleDeleteItem(item.id)}
                          aria-label={`Delete ${item.name}`}
                          title="Delete dish"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}

          {/* Dedicated bottom CTA leading to /vendor/menu/new */}
          <div className="card row-between" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: "1rem", marginTop: "0.5rem" }}>
            <div className="stack-xs" style={{ gap: "0.15rem" }}>
              <h3>Ready to add another dish?</h3>
              <p className="text-sm text-muted">Open the Add Menu Item page to upload a photo, set pricing, and publish.</p>
            </div>
            <Link to="/vendor/menu/new" className="btn btn-primary btn-lg">
              <Plus size={18} /> Add Items to Menu
            </Link>
          </div>
        </div>
      )}

      {section === "catalog" && !isFood && (
        <div className="split-layout">
          <form className="card stack" onSubmit={handleSaveRates}>
            <h3>Shop Pricing Rates</h3>
            <div className="field">
              <label>Black &amp; White per page (₹)</label>
              <input
                type="number"
                step="0.5"
                min="0.5"
                className="input"
                value={rates.bwPerPage}
                onChange={(e) => setRates({ ...rates, bwPerPage: e.target.value })}
              />
            </div>
            <div className="field">
              <label>Color per page (₹)</label>
              <input
                type="number"
                step="0.5"
                min="1"
                className="input"
                value={rates.colorPerPage}
                onChange={(e) => setRates({ ...rates, colorPerPage: e.target.value })}
              />
            </div>
            <div className="field">
              <label>Spiral Binding per copy (₹)</label>
              <input
                type="number"
                min="0"
                className="input"
                value={rates.bindingFee}
                onChange={(e) => setRates({ ...rates, bindingFee: e.target.value })}
              />
            </div>
            <button type="submit" className="btn btn-primary" style={{ alignSelf: "flex-start" }}>
              Save Rates
            </button>
          </form>
          <aside className="card stack sticky-aside">
            <h3>Live Customer Quote Preview</h3>
            <div className="summary-row"><span>10 pages B&amp;W</span><strong>{formatCurrency(Number(rates.bwPerPage || 0) * 10)}</strong></div>
            <div className="summary-row"><span>10 pages Color</span><strong>{formatCurrency(Number(rates.colorPerPage || 0) * 10)}</strong></div>
            <div className="summary-row"><span>20 pages B&amp;W + Binding</span><strong>{formatCurrency(Number(rates.bwPerPage || 0) * 20 + Number(rates.bindingFee || 0))}</strong></div>
          </aside>
        </div>
      )}

      {section === "earnings" && (
        <div className="stack-lg">
          <div className="grid-3">
            <div className="kpi-card accent-teal">
              <div><div className="kpi-label">Total Earned</div><div className="kpi-value">{formatCurrency(earnings.totalEarned)}</div></div>
              <span className="kpi-icon kpi-icon-teal"><Wallet size={20} /></span>
            </div>
            <div className="kpi-card accent-green">
              <div><div className="kpi-label">Completed Orders</div><div className="kpi-value">{earnings.completedOrders}</div></div>
              <span className="kpi-icon kpi-icon-green"><CheckCircle2 size={20} /></span>
            </div>
            <div className="kpi-card">
              <div><div className="kpi-label">Active Jobs</div><div className="kpi-value">{earnings.activeOrders}</div></div>
              <span className="kpi-icon kpi-icon-orange"><Clock size={20} /></span>
            </div>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Service</th>
                  <th>Delivered</th>
                  <th>Subtotal Earned</th>
                </tr>
              </thead>
              <tbody>
                {(earnings.history || []).length === 0 ? (
                  <tr>
                    <td colSpan={4} style={{ textAlign: "center", padding: "2rem" }} className="text-muted">
                      No completed deliveries yet.
                    </td>
                  </tr>
                ) : (
                  earnings.history.map((h) => (
                    <tr key={h.orderCode}>
                      <td className="mono font-semibold">{h.orderCode}</td>
                      <td style={{ textTransform: "capitalize" }}>{h.serviceType}</td>
                      <td className="text-xs text-muted">{formatDateTime(h.deliveredAt)}</td>
                      <td className="font-bold text-success">+{formatCurrency(h.amount)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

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

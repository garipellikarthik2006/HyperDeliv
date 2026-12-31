import { useCallback, useEffect, useState } from "react";
import {
  Ban,
  CheckCircle2,
  ClipboardList,
  Download,
  IndianRupee,
  LayoutDashboard,
  Save,
  Search,
  Settings,
  Store,
  Truck,
  Users,
} from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { apiRequest, downloadAuthorizedFile } from "../lib/api.js";
import { formatCurrency, formatDateTime, formatRole, formatStatus } from "../lib/format.js";
import { resolveUploadedUrl } from "../lib/media.js";
import { ServiceBadge, StatusBadge } from "../components/StatusBadge.jsx";

export default function AdminDashboardPage({ section = "overview" }) {
  const { user: currentAdmin, refreshSettings } = useAuth();
  const { toast } = useToast();
  const isSuperAdmin = (currentAdmin?.adminSubRole || "super_admin") === "super_admin";

  const [overview, setOverview] = useState(null);
  const [users, setUsers] = useState([]);
  const [allAgents, setAllAgents] = useState([]);
  const [orders, setOrders] = useState([]);
  const [settingsForm, setSettingsForm] = useState(null);
  const [userSearch, setUserSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [orderServiceFilter, setOrderServiceFilter] = useState("all");
  const [orderStatusFilter, setOrderStatusFilter] = useState("all");
  const [loading, setLoading] = useState(true);

  const loadOverview = useCallback(async () => {
    try {
      const ov = await apiRequest("/admin/overview");
      setOverview(ov.overview);
    } catch (err) {
      toast(err.message, "error");
    }
  }, [toast]);

  const loadAgents = useCallback(async () => {
    try {
      const ag = await apiRequest("/admin/users?role=agent");
      setAllAgents(ag.users || []);
    } catch (err) {
      toast(err.message, "error");
    }
  }, [toast]);

  const loadUsers = useCallback(async () => {
    try {
      const us = await apiRequest(
        `/admin/users?role=${encodeURIComponent(roleFilter)}&search=${encodeURIComponent(userSearch)}`
      );
      setUsers(us.users || []);
    } catch (err) {
      toast(err.message, "error");
    }
  }, [roleFilter, userSearch, toast]);

  const loadOrders = useCallback(async () => {
    try {
      const or = await apiRequest(
        `/admin/orders?serviceType=${encodeURIComponent(orderServiceFilter)}&status=${encodeURIComponent(orderStatusFilter)}`
      );
      setOrders(or.orders || []);
    } catch (err) {
      toast(err.message, "error");
    }
  }, [orderServiceFilter, orderStatusFilter, toast]);

  const loadSettings = useCallback(async () => {
    try {
      const st = await apiRequest("/admin/settings");
      setSettingsForm(st.settings);
    } catch (err) {
      toast(err.message, "error");
    }
  }, [toast]);

  useEffect(() => {
    Promise.all([loadOverview(), loadAgents(), loadSettings()]).finally(() => setLoading(false));
  }, [loadOverview, loadAgents, loadSettings]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  const approvedAgents = allAgents.filter((u) => u.isApproved && u.isActive);

  const updateUser = async (userId, patch, msg) => {
    try {
      await apiRequest(`/admin/users/${userId}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      toast(msg, "success");
      await Promise.all([loadOverview(), loadUsers(), loadAgents()]);
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const assignAgent = async (orderId, agentId) => {
    if (!agentId) return;
    try {
      const res = await apiRequest(`/admin/orders/${orderId}/assign`, {
        method: "PATCH",
        body: JSON.stringify({ agentId: Number(agentId) }),
      });
      toast(res.message, "success");
      await Promise.all([loadOverview(), loadOrders()]);
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const cancelOrder = async (orderId) => {
    try {
      await apiRequest(`/orders/${orderId}/cancel`, { method: "POST" });
      toast("Order cancelled.", "info");
      await Promise.all([loadOverview(), loadOrders()]);
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const saveSettings = async (e) => {
    e.preventDefault();
    try {
      await apiRequest("/admin/settings", {
        method: "PUT",
        body: JSON.stringify(settingsForm),
      });
      await refreshSettings();
      toast("Platform settings saved to MySQL!", "success");
    } catch (err) {
      toast(err.message, "error");
    }
  };

  if (loading && !overview) {
    return (
      <div className="wrap spinner-center">
        <div className="spinner" />
      </div>
    );
  }

  return (
    <div className="wrap stack-lg">
      <section className="portal-banner">
        <div>
          <div className="portal-banner-eyebrow">
            <Store size={13} /> Operations Suite • {(currentAdmin?.adminSubRole || "super_admin").replace("_", " ").toUpperCase()}
          </div>
          <h1>Admin Control Center</h1>
          <p>Oversee users, approve vendors &amp; agents, manage live orders, and tune platform pricing.</p>
        </div>
        {overview && (
          <div className="portal-status-pill">
            <span className="pulse-dot" />
            <span className="text-sm font-bold">{overview.activeOrders} active orders</span>
          </div>
        )}
      </section>

      {section === "overview" && overview && (
        <div className="stack-lg">
          <div className="grid-4">
            <div className="kpi-card accent-green">
              <div>
                <div className="kpi-label">Platform Revenue</div>
                <div className="kpi-value">{formatCurrency(overview.totalRevenue)}</div>
                <div className="kpi-hint">{overview.deliveredOrders} delivered</div>
              </div>
              <span className="kpi-icon kpi-icon-green">
                <IndianRupee size={20} />
              </span>
            </div>
            <div className="kpi-card">
              <div>
                <div className="kpi-label">Active Orders</div>
                <div className="kpi-value">{overview.activeOrders}</div>
                <div className="kpi-hint">{overview.totalOrders} total</div>
              </div>
              <span className="kpi-icon kpi-icon-orange">
                <ClipboardList size={20} />
              </span>
            </div>
            <div className="kpi-card accent-indigo">
              <div>
                <div className="kpi-label">Approved Partners</div>
                <div className="kpi-value">{overview.activeVendors} / {overview.activeAgents}</div>
                <div className="kpi-hint">Vendors / Delivery Agents</div>
              </div>
              <span className="kpi-icon kpi-icon-indigo">
                <Store size={20} />
              </span>
            </div>
            <div className="kpi-card accent-teal">
              <div>
                <div className="kpi-label">Pending Approvals</div>
                <div className="kpi-value">{overview.pendingApprovals}</div>
                <div className="kpi-hint">Avg Rating: {overview.avgRating || "—"} ★</div>
              </div>
              <span className="kpi-icon kpi-icon-teal">
                <Truck size={20} />
              </span>
            </div>
          </div>

          <div className="grid-2">
            <div className="card stack">
              <h3 className="card-title">Orders by Service</h3>
              <div className="stack-sm">
                <div className="summary-row"><span>Food Delivery</span><strong>{overview.byService.food}</strong></div>
                <div className="summary-row"><span>Courier Parcels</span><strong>{overview.byService.courier}</strong></div>
                <div className="summary-row"><span>Document Printing</span><strong>{overview.byService.print}</strong></div>
              </div>
            </div>

            <div className="card stack">
              <h3 className="card-title">Live Activity Feed</h3>
              <div className="stack-sm">
                {(overview.recentEvents || []).slice(0, 6).map((ev) => (
                  <div key={ev.id} className="row-between" style={{ paddingBottom: "0.45rem", borderBottom: "1px solid var(--border)" }}>
                    <div>
                      <div className="text-sm font-semibold">
                        <span className="mono">{ev.orderCode}</span> — {ev.note}
                      </div>
                      <div className="text-xs text-muted">{ev.actorName} • {formatDateTime(ev.createdAt)}</div>
                    </div>
                    <span className={`badge badge-${ev.status}`}>{formatStatus(ev.status)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {section === "users" && (
        <div className="stack">
          <div className="row-between">
            <div className="pill-group">
              {[
                ["all", "All"],
                ["customer", "Customers"],
                ["vendors", "Vendors"],
                ["agent", "Agents"],
                ["admin", "Admins"],
              ].map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  className={`pill-btn ${roleFilter === val ? "active" : ""}`}
                  onClick={() => setRoleFilter(val)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="input-icon-wrap" style={{ width: "min(100%, 280px)" }}>
              <Search size={15} className="input-icon" />
              <input
                className="input"
                placeholder="Search name, email, shop..."
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
              />
            </div>
          </div>

          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Role</th>
                  <th>Email / Phone</th>
                  <th>Approval</th>
                  <th>Account</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <div className="row" style={{ gap: "0.6rem", alignItems: "center" }}>
                        {u.vendorPhotoUrl && (
                          <img
                            src={resolveUploadedUrl(u.vendorPhotoUrl)}
                            alt={u.vendorBusinessName || u.fullName}
                            style={{ width: 38, height: 38, borderRadius: 8, objectFit: "cover", flexShrink: 0 }}
                          />
                        )}
                        <div>
                          <div className="font-semibold">{u.fullName}</div>
                          {u.vendorBusinessName && <div className="text-xs text-muted">{u.vendorBusinessName}</div>}
                        </div>
                      </div>
                    </td>
                    <td>
                      <div className="row-wrap" style={{ gap: "0.3rem" }}>
                        <span className="badge badge-neutral">{formatRole(u.role)}</span>
                        {u.role === "admin" && isSuperAdmin ? (
                          <select
                            className="select"
                            style={{ padding: "0.2rem 0.45rem", fontSize: "0.72rem", width: "auto" }}
                            value={u.adminSubRole || "super_admin"}
                            onChange={(e) =>
                              updateUser(u.id, { adminSubRole: e.target.value }, `Updated ${u.fullName} to ${e.target.value.replace("_", " ")}`)
                            }
                          >
                            <option value="super_admin">Super Admin</option>
                            <option value="support">Support</option>
                            <option value="finance">Finance</option>
                          </select>
                        ) : u.role === "admin" ? (
                          <span className="badge badge-info">{(u.adminSubRole || "super_admin").replace("_", " ")}</span>
                        ) : null}
                      </div>
                    </td>
                    <td className="text-xs">
                      <div>{u.email} {u.emailVerified && <span className="text-success" title="Email verified">✓</span>}</div>
                      <div className="text-muted">{u.phone || "—"}</div>
                    </td>
                    <td>
                      <span className={`badge ${u.isApproved ? "badge-success" : "badge-pending"}`}>
                        {u.isApproved ? "Approved" : "Pending"}
                      </span>
                    </td>
                    <td>
                      <div className="row-wrap" style={{ gap: "0.25rem" }}>
                        <span className={`badge ${u.isActive ? "badge-success" : "badge-danger"}`}>
                          {u.isActive ? "Active" : "Blocked"}
                        </span>
                        {u.lockedUntil && new Date(u.lockedUntil).getTime() > Date.now() && (
                          <span className="badge badge-danger">Locked</span>
                        )}
                      </div>
                    </td>
                    <td>
                      <div className="row-wrap">
                        {u.lockedUntil && new Date(u.lockedUntil).getTime() > Date.now() && (
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            onClick={() => updateUser(u.id, { unlockAccount: true }, `Unlocked ${u.fullName}`)}
                          >
                            Unlock
                          </button>
                        )}
                        {isSuperAdmin && !u.isApproved && (
                          <button
                            type="button"
                            className="btn btn-success btn-sm"
                            onClick={() => updateUser(u.id, { isApproved: true }, `Approved ${u.fullName}`)}
                          >
                            <CheckCircle2 size={13} /> Approve
                          </button>
                        )}
                        {isSuperAdmin && u.role !== "admin" && (
                          <button
                            type="button"
                            className={`btn btn-sm ${u.isActive ? "btn-danger" : "btn-outline"}`}
                            onClick={() =>
                              updateUser(
                                u.id,
                                { isActive: !u.isActive },
                                u.isActive ? `Blocked ${u.fullName}` : `Unblocked ${u.fullName}`
                              )
                            }
                          >
                            <Ban size={13} /> {u.isActive ? "Block" : "Unblock"}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {section === "orders" && (
        <div className="stack">
          <div className="row-wrap">
            <select
              className="select"
              style={{ width: "auto" }}
              value={orderServiceFilter}
              onChange={(e) => setOrderServiceFilter(e.target.value)}
            >
              <option value="all">All Services</option>
              <option value="food">Food Delivery</option>
              <option value="courier">Courier</option>
              <option value="print">Printing</option>
            </select>
            <select
              className="select"
              style={{ width: "auto" }}
              value={orderStatusFilter}
              onChange={(e) => setOrderStatusFilter(e.target.value)}
            >
              <option value="all">All Statuses</option>
              <option value="pending">Pending</option>
              <option value="accepted">Accepted</option>
              <option value="preparing">Preparing</option>
              <option value="ready_for_pickup">Ready for Pickup</option>
              <option value="picked_up">Picked Up</option>
              <option value="out_for_delivery">Out for Delivery</option>
              <option value="delivered">Delivered</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>

          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Service</th>
                  <th>Customer</th>
                  <th>Assign Agent</th>
                  <th>Total</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => (
                  <tr key={order.id}>
                    <td>
                      <div className="mono font-semibold">{order.orderCode}</div>
                      <div className="text-xs text-muted">{formatDateTime(order.createdAt)}</div>
                    </td>
                    <td><ServiceBadge serviceType={order.serviceType} /></td>
                    <td className="text-xs">
                      <div className="font-semibold">{order.customerName}</div>
                      <div className="text-muted">{order.dropLocation}</div>
                    </td>
                    <td>
                      {["delivered", "cancelled"].includes(order.status) ? (
                        <span className="text-xs text-muted">{order.agentName || "—"}</span>
                      ) : (
                        <select
                          className="select"
                          style={{ padding: "0.35rem 0.55rem", fontSize: "0.8rem", minWidth: 140 }}
                          value={order.agentId || ""}
                          onChange={(e) => assignAgent(order.id, e.target.value)}
                        >
                          <option value="">Unassigned</option>
                          {approvedAgents.map((ag) => (
                            <option key={ag.id} value={ag.id}>
                              {ag.fullName}
                            </option>
                          ))}
                        </select>
                      )}
                    </td>
                    <td className="font-semibold">{formatCurrency(order.totalAmount)}</td>
                    <td><StatusBadge status={order.status} /></td>
                    <td>
                      <div className="row-wrap">
                        {order.serviceType === "print" && order.uploadId && (
                          <button
                            type="button"
                            className="icon-btn"
                            title="Download document"
                            onClick={() => downloadAuthorizedFile(order.uploadId, order.uploadName || "doc")}
                          >
                            <Download size={14} />
                          </button>
                        )}
                        {!["delivered", "cancelled"].includes(order.status) && (
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => cancelOrder(order.id)}
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {section === "settings" && settingsForm && (
        <form className="card stack-lg" onSubmit={saveSettings}>
          {!isSuperAdmin && (
            <div className="alert alert-warning text-xs">
              Read-only view: only <strong>Super Admin</strong> accounts can modify platform settings.
            </div>
          )}
          <div className="stack-sm">
            <h3>Service Availability</h3>
            <div className="grid-3">
              {[
                ["serviceFoodEnabled", "Food Delivery"],
                ["serviceCourierEnabled", "Courier Parcels"],
                ["servicePrintEnabled", "Document Printing"],
              ].map(([key, label]) => (
                <div key={key} className="row-between card" style={{ padding: "0.85rem 1rem" }}>
                  <span className="text-sm font-semibold">{label}</span>
                  <button
                    type="button"
                    className={`switch ${settingsForm[key] ? "on" : ""}`}
                    onClick={() => setSettingsForm({ ...settingsForm, [key]: !settingsForm[key] })}
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="grid-2">
            <div className="field">
              <label>Base Delivery Fee (₹)</label>
              <input
                type="number"
                className="input"
                value={settingsForm.baseDeliveryFee}
                onChange={(e) => setSettingsForm({ ...settingsForm, baseDeliveryFee: Number(e.target.value) })}
              />
            </div>
            <div className="field">
              <label>Platform Service Fee (₹)</label>
              <input
                type="number"
                className="input"
                value={settingsForm.serviceFee}
                onChange={(e) => setSettingsForm({ ...settingsForm, serviceFee: Number(e.target.value) })}
              />
            </div>
            <div className="field">
              <label>Small Courier Fee (₹)</label>
              <input
                type="number"
                className="input"
                value={settingsForm.courierSmallFee}
                onChange={(e) => setSettingsForm({ ...settingsForm, courierSmallFee: Number(e.target.value) })}
              />
            </div>
            <div className="field">
              <label>Medium Courier Fee (₹)</label>
              <input
                type="number"
                className="input"
                value={settingsForm.courierMediumFee}
                onChange={(e) => setSettingsForm({ ...settingsForm, courierMediumFee: Number(e.target.value) })}
              />
            </div>
            <div className="field">
              <label>Large Courier Fee (₹)</label>
              <input
                type="number"
                className="input"
                value={settingsForm.courierLargeFee}
                onChange={(e) => setSettingsForm({ ...settingsForm, courierLargeFee: Number(e.target.value) })}
              />
            </div>
            <div className="field">
              <label>Delivery Radius (km)</label>
              <input
                type="number"
                className="input"
                value={settingsForm.deliveryRadiusKm}
                onChange={(e) => setSettingsForm({ ...settingsForm, deliveryRadiusKm: Number(e.target.value) })}
              />
            </div>
          </div>

          <div className="field">
            <label>Operational Hours</label>
            <input
              className="input"
              value={settingsForm.operationalHours}
              onChange={(e) => setSettingsForm({ ...settingsForm, operationalHours: e.target.value })}
            />
          </div>

          <div className="field">
            <label>Announcement Banner</label>
            <textarea
              className="textarea"
              value={settingsForm.announcementBanner}
              onChange={(e) => setSettingsForm({ ...settingsForm, announcementBanner: e.target.value })}
            />
          </div>

          <button type="submit" className="btn btn-primary" disabled={!isSuperAdmin} style={{ alignSelf: "flex-start" }}>
            <Save size={15} /> Save Platform Settings
          </button>
        </form>
      )}
    </div>
  );
}

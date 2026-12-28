import { useCallback, useEffect, useState } from "react";
import { RefreshCcw, Send, Truck } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { apiRequest } from "../lib/api.js";
import { formatCurrency, formatDateTime } from "../lib/format.js";

const SLOTS = ["Today • 16:00 - 19:00", "Today • 19:00 - 21:00", "Tomorrow • 09:00 - 12:00", "Tomorrow • 14:00 - 17:00"];

export default function ReturnsPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const isAdmin = user?.role === "admin";
  const isAgent = user?.role === "agent";

  const [returns, setReturns] = useState([]);
  const [orders, setOrders] = useState([]);
  const [agents, setAgents] = useState([]);
  const [form, setForm] = useState({ orderId: "", requestType: "exchange", reason: "", pickupAddress: "", scheduledSlot: SLOTS[0] });
  const [adminState, setAdminState] = useState({});
  const [loading, setLoading] = useState(true);

  const loadAll = useCallback(async () => {
    try {
      const [rRes, oRes] = await Promise.all([
        apiRequest("/extras/returns"),
        !isAgent ? apiRequest("/orders").catch(() => ({ orders: [] })) : Promise.resolve({ orders: [] }),
      ]);
      setReturns(rRes.returns || []);
      setOrders((oRes.orders || []).filter((o) => o.status === "delivered"));
      if (isAdmin) {
        apiRequest("/admin/users?role=agent").then((d) => setAgents((d.users || []).filter((u) => u.isApproved && u.isActive))).catch(() => {});
      }
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setLoading(false);
    }
  }, [isAdmin, isAgent, toast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const submitReturn = async (e) => {
    e.preventDefault();
    try {
      const res = await apiRequest("/extras/returns", {
        method: "POST",
        body: JSON.stringify({ ...form, orderId: Number(form.orderId) }),
      });
      toast(`Submitted ${res.returnRequest.returnCode}!`, "success");
      setForm({ orderId: "", requestType: "exchange", reason: "", pickupAddress: "", scheduledSlot: SLOTS[0] });
      loadAll();
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const updateReturn = async (id, status) => {
    const draft = adminState[id] || {};
    try {
      await apiRequest(`/extras/returns/${id}`, {
        method: "PATCH",
        body: JSON.stringify({
          status,
          agentId: draft.agentId ? Number(draft.agentId) : undefined,
          refundAmount: status === "completed" ? Number(draft.refundAmount || 0) : 0,
          adminNote: draft.adminNote || undefined,
        }),
      });
      toast(`Return updated to ${status.replaceAll("_", " ")}`, "success");
      loadAll();
    } catch (err) {
      toast(err.message, "error");
    }
  };

  if (loading) return <div className="wrap spinner-center"><div className="spinner" /></div>;

  return (
    <div className="wrap stack-xl">
      <section className="portal-banner">
        <div>
          <div className="portal-banner-eyebrow"><RefreshCcw size={13} /> Reverse Logistics</div>
          <h1>Package Exchange &amp; Pick-Up Returns</h1>
          <p>Schedule doorstep reverse pickups for damaged/wrong deliveries or request instant replacements &amp; refunds.</p>
        </div>
        <span className="portal-status-pill text-sm font-bold">{returns.length} request(s)</span>
      </section>

      <div className={user?.role === "customer" ? "split-layout" : "stack"}>
        <div className="stack">
          <h2>{isAdmin ? "All Return & Exchange Requests" : isAgent ? "Assigned Reverse Pickups" : "Your Returns & Exchanges"}</h2>
          {returns.length === 0 ? (
            <div className="card empty-state"><Truck size={38} /><p className="font-semibold">No return or exchange requests yet.</p></div>
          ) : (
            returns.map((r) => (
              <article key={r.id} className="order-ticket status-pending stack-sm">
                <div className="row-between" style={{ flexWrap: "wrap", gap: "0.4rem" }}>
                  <div className="row-wrap" style={{ gap: "0.4rem" }}>
                    <span className="order-code-pill">{r.returnCode}</span>
                    <span className="badge badge-neutral mono">{r.orderCode}</span>
                    <span className="badge badge-info">{r.requestType.replaceAll("_", " ")}</span>
                    <span className={`badge ${r.status === "completed" ? "badge-success" : r.status === "rejected" ? "badge-danger" : "badge-pending"}`}>
                      {r.status.replaceAll("_", " ")}
                    </span>
                  </div>
                  <span className="text-xs text-muted">{formatDateTime(r.createdAt)}</span>
                </div>
                <p className="text-sm font-semibold">{r.reason}</p>
                <div className="text-xs text-muted">
                  Pickup: {r.pickupAddress} • Slot: {r.scheduledSlot}
                  {r.agentName ? ` • Rider: ${r.agentName}` : ""}
                  {r.refundAmount > 0 ? ` • Refunded: ${formatCurrency(r.refundAmount)}` : ""}
                </div>
                {r.adminNote && <div className="alert alert-info text-xs">Note: {r.adminNote}</div>}

                {isAgent && ["pickup_scheduled", "approved"].includes(r.status) && (
                  <div className="row" style={{ gap: "0.45rem" }}>
                    <button type="button" className="btn btn-teal btn-sm" onClick={() => updateReturn(r.id, "picked_up")}>Mark Picked Up</button>
                  </div>
                )}
                {isAgent && r.status === "picked_up" && (
                  <button type="button" className="btn btn-success btn-sm" style={{ alignSelf: "flex-start" }} onClick={() => updateReturn(r.id, "completed")}>Mark Returned to Hub</button>
                )}

                {isAdmin && !["completed", "rejected"].includes(r.status) && (
                  <div className="stack-xs order-ticket-footer">
                    <div className="row-wrap" style={{ gap: "0.5rem" }}>
                      <select className="select" style={{ width: "auto" }} value={adminState[r.id]?.agentId || r.agentId || ""} onChange={(e) => setAdminState((p) => ({ ...p, [r.id]: { ...(p[r.id] || {}), agentId: e.target.value } }))}>
                        <option value="">Assign pickup rider...</option>
                        {agents.map((a) => <option key={a.id} value={a.id}>{a.fullName}</option>)}
                      </select>
                      <input type="number" min={0} className="input" style={{ width: 120 }} placeholder="Refund ₹" value={adminState[r.id]?.refundAmount || ""} onChange={(e) => setAdminState((p) => ({ ...p, [r.id]: { ...(p[r.id] || {}), refundAmount: e.target.value } }))} />
                      <input className="input" style={{ flex: "1 1 160px" }} placeholder="Admin note..." value={adminState[r.id]?.adminNote || ""} onChange={(e) => setAdminState((p) => ({ ...p, [r.id]: { ...(p[r.id] || {}), adminNote: e.target.value } }))} />
                    </div>
                    <div className="row-wrap" style={{ gap: "0.45rem" }}>
                      <button type="button" className="btn btn-outline btn-sm" onClick={() => updateReturn(r.id, "pickup_scheduled")}>Schedule Pickup</button>
                      <button type="button" className="btn btn-success btn-sm" onClick={() => updateReturn(r.id, "completed")}>Complete &amp; Refund</button>
                      <button type="button" className="btn btn-danger btn-sm" onClick={() => updateReturn(r.id, "rejected")}>Reject</button>
                    </div>
                  </div>
                )}
              </article>
            ))
          )}
        </div>

        {user?.role === "customer" && (
          <form className="card stack sticky-aside" onSubmit={submitReturn}>
            <h3>Request Exchange / Return Pickup</h3>
            <div className="field">
              <label>Delivered Order</label>
              <select className="select" value={form.orderId} onChange={(e) => {
                const chosen = orders.find((o) => String(o.id) === e.target.value);
                setForm({ ...form, orderId: e.target.value, pickupAddress: chosen?.dropLocation || form.pickupAddress });
              }} required>
                <option value="">Select delivered order...</option>
                {orders.map((o) => <option key={o.id} value={o.id}>{o.orderCode} • {formatCurrency(o.totalAmount)}</option>)}
              </select>
            </div>
            <div className="field">
              <label>Request Type</label>
              <select className="select" value={form.requestType} onChange={(e) => setForm({ ...form, requestType: e.target.value })}>
                <option value="exchange">Package / Item Exchange</option>
                <option value="return_pickup">Reverse Pick-Up Return</option>
                <option value="refund_only">Refund Only</option>
              </select>
            </div>
            <div className="field">
              <label>Pickup Slot</label>
              <select className="select" value={form.scheduledSlot} onChange={(e) => setForm({ ...form, scheduledSlot: e.target.value })}>
                {SLOTS.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div className="field">
              <label>Pickup Address</label>
              <input className="input" value={form.pickupAddress} onChange={(e) => setForm({ ...form, pickupAddress: e.target.value })} required />
            </div>
            <div className="field">
              <label>Reason</label>
              <textarea className="textarea" placeholder="Damaged packaging, wrong item, missing pages..." value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} required />
            </div>
            <button type="submit" className="btn btn-primary btn-block"><Send size={14} /> Schedule Return / Exchange</button>
          </form>
        )}
      </div>
    </div>
  );
}

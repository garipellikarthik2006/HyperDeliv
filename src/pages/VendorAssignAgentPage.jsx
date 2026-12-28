import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Bike, CheckCircle2, MapPin, Phone, Sparkles, Truck } from "lucide-react";
import { useToast } from "../context/ToastContext.jsx";
import { apiRequest } from "../lib/api.js";
import { formatCurrency } from "../lib/format.js";
import { StatusBadge } from "../components/StatusBadge.jsx";

export default function VendorAssignAgentPage() {
  const { orderCode } = useParams();
  const navigate = useNavigate();
  const { toast } = useToast();

  const [order, setOrder] = useState(null);
  const [agents, setAgents] = useState([]);
  const [assigningId, setAssigningId] = useState(null);
  const [sendOtpOnAssign, setSendOtpOnAssign] = useState(true);
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(async () => {
    try {
      const [orderRes, agentRes] = await Promise.all([
        apiRequest(`/orders/${encodeURIComponent(orderCode)}`),
        apiRequest("/vendor/agents"),
      ]);
      setOrder(orderRes.order);
      setAgents(agentRes.agents || []);
    } catch (err) {
      toast(err.message, "error");
      navigate("/vendor", { replace: true });
    } finally {
      setLoading(false);
    }
  }, [orderCode, navigate, toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleAssign = async (agent) => {
    if (!order) return;
    setAssigningId(agent.id);
    try {
      const res = await apiRequest(`/orders/${order.id}/assign-agent`, {
        method: "POST",
        body: JSON.stringify({ agentId: agent.id, sendOtp: sendOtpOnAssign }),
      });
      if (sendOtpOnAssign && res.otpSms && res.otpSms.status !== "sent") {
        toast(`Assigned ${agent.fullName}. Note: OTP email could not be sent (${res.otpSms.error || res.otpSms.status}).`, "info");
      } else {
        toast(
          sendOtpOnAssign
            ? `Assigned ${agent.fullName} & sent handover OTP to customer!`
            : `Assigned ${agent.fullName} to deliver ${order.orderCode}`,
          "success"
        );
      }
      navigate("/vendor");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setAssigningId(null);
    }
  };

  if (loading) {
    return (
      <div className="wrap spinner-center">
        <div className="spinner" />
        <span>Loading available delivery agents...</span>
      </div>
    );
  }

  if (!order) return null;

  const handleAutoDispatch = async () => {
    if (!order) return;
    setAssigningId("auto");
    try {
      const res = await apiRequest(`/orders/${order.id}/auto-dispatch`, { method: "POST" });
      toast(
        `Auto-dispatched nearest rider ${res.assignedRider.fullName} (${res.assignedRider.distanceKm} km away, ${res.candidatesEvaluated} riders scored)!`,
        "success",
        6000
      );
      navigate("/vendor");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setAssigningId(null);
    }
  };

  const canAssign = ["accepted", "preparing", "ready_for_pickup"].includes(order.status);

  return (
    <div className="wrap stack-lg">
      <section className="portal-banner">
        <div>
          <div className="portal-banner-eyebrow">
            <Bike size={13} /> Vendor → Delivery Agent Dispatch
          </div>
          <h1>Contact &amp; Assign Delivery Agent</h1>
          <p>
            Assigning automatically shares customer name, phone, address, items, and payment details with the delivery agent. After OTP-verified delivery, confirmation is sent back to you automatically.
          </p>
        </div>
        <Link
          to="/vendor"
          className="btn btn-outline"
          style={{ background: "rgba(255,255,255,0.12)", color: "#fff", borderColor: "rgba(255,255,255,0.28)" }}
        >
          <ArrowLeft size={16} /> Back to Queue
        </Link>
      </section>

      <div className="card row-between" style={{ gap: "1rem", flexWrap: "wrap" }}>
        <div className="stack-xs">
          <div className="row-wrap">
            <span className="order-code-pill">{order.orderCode}</span>
            <StatusBadge status={order.status} />
            {order.agentName && (
              <span className="badge badge-info">Currently assigned: {order.agentName}</span>
            )}
          </div>
          <div className="text-sm text-secondary">
            <MapPin size={13} style={{ display: "inline", marginRight: 4 }} />
            <strong>Pickup:</strong> {order.pickupLocation} → <strong>Drop-off:</strong> {order.dropLocation} ({order.customerName})
          </div>
        </div>
        <strong className="text-primary" style={{ fontSize: "1.18rem", fontVariantNumeric: "tabular-nums" }}>
          Subtotal: {formatCurrency(order.subtotal)}
        </strong>
      </div>

      {canAssign && (
        <div className="card row-between" style={{ padding: "1rem 1.25rem", background: "var(--primary-soft)", borderColor: "rgba(252,93,30,0.22)", flexWrap: "wrap", gap: "0.75rem" }}>
          <label className="checkbox-row" style={{ flex: 1 }}>
            <input
              type="checkbox"
              checked={sendOtpOnAssign}
              onChange={(e) => setSendOtpOnAssign(e.target.checked)}
            />
            <span className="text-sm font-semibold">
              Automatically send handover OTP to the customer when assigning
            </span>
          </label>
          <button
            type="button"
            className="btn btn-dark btn-sm"
            disabled={assigningId === "auto"}
            onClick={handleAutoDispatch}
          >
            <Sparkles size={14} /> {assigningId === "auto" ? "Dispatching..." : "Auto-Assign Nearest Rider"}
          </button>
        </div>
      )}

      {!canAssign && (
        <div className="alert alert-warning">
          This order is currently in <strong>{order.status.replaceAll("_", " ")}</strong> state and can no longer be reassigned.
        </div>
      )}

      {agents.length === 0 ? (
        <div className="card empty-state">
          <Truck size={42} />
          <h3>No approved delivery agents found</h3>
          <p className="text-sm">Ask the administrator to approve a delivery agent account so orders can be dispatched.</p>
        </div>
      ) : (
        <div className="grid-auto-cards">
          {agents.map((agent) => {
            const isAssigned = order.agentId === agent.id;
            return (
              <article
                key={agent.id}
                className="card card-hover stack"
                style={{
                  borderColor: isAssigned ? "var(--emerald)" : undefined,
                  borderWidth: isAssigned ? 2 : 1,
                }}
              >
                <div className="row-between">
                  <div className="row">
                    <span className={`kpi-icon ${agent.isOnline ? "kpi-icon-green" : "kpi-icon-orange"}`}>
                      <Bike size={21} />
                    </span>
                    <div>
                      <h3 style={{ fontSize: "1.06rem" }}>{agent.fullName}</h3>
                      <div className="text-xs text-muted">
                        {agent.vehicleType}
                        {agent.vehicleNumber ? ` • ${agent.vehicleNumber}` : ""}
                      </div>
                    </div>
                  </div>
                  <span className={`badge ${agent.isOnline ? "badge-success" : "badge-neutral"}`}>
                    {agent.isOnline ? "Online" : "Offline"}
                  </span>
                </div>

                <div className="summary-row" style={{ padding: "0.55rem 0.8rem", background: "var(--surface-alt)", borderRadius: "var(--radius-sm)" }}>
                  <span>Active Deliveries</span>
                  <strong>{agent.activeDeliveries}</strong>
                </div>

                <div className="row-wrap" style={{ marginTop: "auto", gap: "0.6rem" }}>
                  {agent.phone && (
                    <a href={`tel:${agent.phone}`} className="btn btn-outline btn-sm" style={{ flex: 1 }}>
                      <Phone size={14} /> Call {agent.phone}
                    </a>
                  )}
                  <button
                    type="button"
                    className={`btn btn-sm ${isAssigned ? "btn-success" : "btn-primary"}`}
                    style={{ flex: 1 }}
                    disabled={!canAssign || isAssigned || assigningId === agent.id}
                    onClick={() => handleAssign(agent)}
                  >
                    {isAssigned ? (
                      <>
                        <CheckCircle2 size={14} /> Assigned
                      </>
                    ) : assigningId === agent.id ? (
                      "Assigning..."
                    ) : (
                      "Assign Agent"
                    )}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

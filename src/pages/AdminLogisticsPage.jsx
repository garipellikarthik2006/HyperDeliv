import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, FileCheck2, Radio, Route, ShieldCheck, XCircle } from "lucide-react";
import { useToast } from "../context/ToastContext.jsx";
import { apiRequest, apiUrl, getToken } from "../lib/api.js";
import { formatDateTime } from "../lib/format.js";

export default function AdminLogisticsPage() {
  const { toast } = useToast();
  const [status, setStatus] = useState(null);
  const [batches, setBatches] = useState([]);
  const [agents, setAgents] = useState([]);
  const [kycDocs, setKycDocs] = useState([]);
  const [batchRider, setBatchRider] = useState({});
  const [kycNotes, setKycNotes] = useState({});
  const [loading, setLoading] = useState(true);

  const loadAll = useCallback(async () => {
    try {
      const [sRes, bRes, aRes, kRes] = await Promise.all([
        apiRequest("/logistics/status"),
        apiRequest("/logistics/batches/suggestions"),
        apiRequest("/admin/users?role=agent"),
        apiRequest("/logistics/kyc/pending").catch(() => ({ documents: [] })),
      ]);
      setStatus(sRes);
      setBatches(bRes.suggestions || []);
      setAgents((aRes.users || []).filter((u) => u.isApproved && u.isActive));
      setKycDocs(kRes.documents || []);
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCreateBatch = async (sug) => {
    try {
      const agentId = batchRider[sug.suggestedId] ? Number(batchRider[sug.suggestedId]) : null;
      const res = await apiRequest("/logistics/batches/create", {
        method: "POST",
        body: JSON.stringify({ orderIds: sug.orderIds, agentId }),
      });
      toast(`Created batch ${res.batch.batchCode} (saved ~${res.batch.savedDistanceKm} km)!`, "success");
      loadAll();
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const handleReviewKyc = async (docId, nextStatus) => {
    try {
      const res = await apiRequest(`/logistics/kyc/${docId}/review`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus, reviewNote: kycNotes[docId] || "" }),
      });
      toast(`KYC document ${nextStatus} (overall: ${res.overallKycStatus})`, "success");
      loadAll();
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const viewPrivateDoc = async (docId) => {
    try {
      const res = await fetch(apiUrl(`/logistics/kyc/file/${docId}`), {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      if (!res.ok) throw new Error("Unable to fetch KYC document");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      window.open(url, "_blank", "noopener");
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (err) {
      toast(err.message, "error");
    }
  };

  if (loading) {
    return <div className="wrap spinner-center"><div className="spinner" /></div>;
  }

  return (
    <div className="wrap stack-xl">
      <section className="portal-banner">
        <div>
          <div className="portal-banner-eyebrow">
            <Radio size={13} /> Real-Time Logistics &amp; Compliance
          </div>
          <h1>Dispatch, Batching &amp; Rider KYC</h1>
          <p>Monitor live WebSockets/Push/SMS/WhatsApp providers, batch nearby pickups, and verify rider KYC files.</p>
        </div>
        <span className="portal-status-pill text-sm font-bold">
          {status?.realtime?.connectedClients ?? 0} live WS client(s)
        </span>
      </section>

      {/* Live Channel Status */}
      {status && (
        <div className="grid-4">
          <div className="kpi-card accent-green">
            <div><div className="kpi-label">WebSockets (/ws)</div><div className="kpi-value">{status.realtime.connectedClients}</div><div className="kpi-hint">Active live connections</div></div>
          </div>
          <div className="kpi-card accent-indigo">
            <div><div className="kpi-label">SMS OTP Gateway</div><div className="kpi-value" style={{ fontSize: "1.15rem" }}>{status.sms.configured ? status.sms.provider.toUpperCase() : "Email Fallback"}</div><div className="kpi-hint">{status.sms.emailFallbackConfigured ? "Gmail SMTP ready" : "SMTP unset"}</div></div>
          </div>
          <div className="kpi-card accent-teal">
            <div><div className="kpi-label">WhatsApp Updates</div><div className="kpi-value" style={{ fontSize: "1.15rem" }}>{status.whatsapp.configured ? status.whatsapp.provider : "Standby"}</div><div className="kpi-hint">{status.whatsapp.configured ? "Live Cloud API" : "Set Meta/Twilio WA env"}</div></div>
          </div>
          <div className="kpi-card">
            <div><div className="kpi-label">Masked Voice Relay</div><div className="kpi-value" style={{ fontSize: "1.15rem" }}>{status.voiceRelay.configured ? status.voiceRelay.provider : "Virtual Demo"}</div><div className="kpi-hint">Privacy bridge ready</div></div>
          </div>
        </div>
      )}

      {/* Batch Suggestions */}
      <section className="card stack">
        <div className="row" style={{ gap: "0.45rem" }}>
          <Route size={20} className="text-primary" />
          <h2>Smart Multi-Order Batching Suggestions</h2>
        </div>
        {batches.length === 0 ? (
          <p className="text-sm text-muted">No nearby unbatched active orders (2+ within 2.5 km) waiting to be grouped right now.</p>
        ) : (
          <div className="stack-sm">
            {batches.map((b) => (
              <div key={b.suggestedId} className="row-between" style={{ padding: "0.9rem", borderRadius: "var(--radius-sm)", background: "var(--surface-alt)", border: "1px solid var(--border)", flexWrap: "wrap", gap: "0.75rem" }}>
                <div className="stack-xs">
                  <div className="row-wrap" style={{ gap: "0.35rem" }}>
                    {b.orderCodes.map((c) => <span key={c} className="order-code-pill">{c}</span>)}
                    <span className="badge badge-success">Saves ~{b.savedDistanceKm} km</span>
                  </div>
                  <span className="text-xs text-muted">{b.stopCount} optimized stops • {b.totalDistanceKm} km total</span>
                </div>
                <div className="row-wrap" style={{ gap: "0.5rem" }}>
                  <select className="select" style={{ width: "auto" }} value={batchRider[b.suggestedId] || ""} onChange={(e) => setBatchRider((prev) => ({ ...prev, [b.suggestedId]: e.target.value }))}>
                    <option value="">Assign rider later</option>
                    {agents.map((a) => <option key={a.id} value={a.id}>{a.fullName} ({a.serviceZone})</option>)}
                  </select>
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => handleCreateBatch(b)}>
                    Create Optimized Batch
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Rider KYC Verification Queue */}
      <section className="card stack">
        <div className="row" style={{ gap: "0.45rem" }}>
          <FileCheck2 size={20} className="text-primary" />
          <h2>Rider KYC Document Queue ({kycDocs.length})</h2>
        </div>
        {kycDocs.length === 0 ? (
          <p className="text-sm text-muted">No KYC documents uploaded yet.</p>
        ) : (
          <div className="stack-sm">
            {kycDocs.map((d) => (
              <div key={d.id} className="card stack-xs" style={{ background: "var(--surface-alt)", boxShadow: "none", padding: "0.9rem 1rem" }}>
                <div className="row-between" style={{ flexWrap: "wrap", gap: "0.5rem" }}>
                  <div className="row-wrap" style={{ gap: "0.4rem" }}>
                    <strong>{d.riderName}</strong>
                    <span className="badge badge-neutral" style={{ textTransform: "capitalize" }}>{d.docType.replaceAll("_", " ")}</span>
                    <span className={`badge ${d.status === "verified" ? "badge-success" : d.status === "rejected" ? "badge-danger" : "badge-pending"}`}>{d.status}</span>
                  </div>
                  <div className="row-wrap" style={{ gap: "0.4rem" }}>
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => viewPrivateDoc(d.id)}>Inspect File</button>
                    <span className="text-xs text-muted">{formatDateTime(d.createdAt)}</span>
                  </div>
                </div>
                <span className="text-xs text-muted">{d.riderEmail} • {d.originalName}</span>
                {d.status === "pending" && (
                  <div className="row-wrap" style={{ gap: "0.5rem", marginTop: "0.25rem" }}>
                    <input className="input" style={{ flex: "1 1 200px", padding: "0.4rem 0.65rem" }} placeholder="Optional verification note..." value={kycNotes[d.id] || ""} onChange={(e) => setKycNotes((prev) => ({ ...prev, [d.id]: e.target.value }))} />
                    <button type="button" className="btn btn-success btn-sm" onClick={() => handleReviewKyc(d.id, "verified")}>
                      <CheckCircle2 size={14} /> Approve
                    </button>
                    <button type="button" className="btn btn-danger btn-sm" onClick={() => handleReviewKyc(d.id, "rejected")}>
                      <XCircle size={14} /> Reject
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

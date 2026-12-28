import { useCallback, useEffect, useState } from "react";
import { BarChart3, CheckCircle2, Download, FileCheck2, History, Megaphone, Wallet, XCircle } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { apiRequest, apiUrl, getToken } from "../lib/api.js";
import { formatCurrency, formatDateTime } from "../lib/format.js";
import { PeakHoursChart, RevenueBarChart } from "../components/AnalyticsChart.jsx";

const TABS = [
  ["analytics", "Analytics & Exports", BarChart3],
  ["payouts", "Payouts & Commission", Wallet],
  ["campaigns", "Campaigns", Megaphone],
  ["vkyc", "Vendor KYC Queue", FileCheck2],
  ["audit", "Audit Log", History],
];

export default function AdminBusinessPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const sub = user?.adminSubRole || "super_admin";
  const canPayout = sub === "super_admin" || sub === "finance";

  const [tab, setTab] = useState("analytics");
  const [period, setPeriod] = useState("daily");
  const [analytics, setAnalytics] = useState(null);
  const [payoutsData, setPayoutsData] = useState(null);
  const [campaigns, setCampaigns] = useState([]);
  const [vkycDocs, setVkycDocs] = useState([]);
  const [logs, setLogs] = useState([]);
  const [logFilter, setLogFilter] = useState("");

  const loadAnalytics = useCallback(() => {
    apiRequest(`/business/analytics?period=${period}`).then(setAnalytics).catch(() => {});
  }, [period]);

  const loadAll = useCallback(() => {
    loadAnalytics();
    apiRequest("/business/payouts").then(setPayoutsData).catch(() => {});
    apiRequest("/business/campaigns").then((d) => setCampaigns(d.campaigns || [])).catch(() => {});
    apiRequest("/business/vendor-kyc/pending").then((d) => setVkycDocs(d.documents || [])).catch(() => {});
    apiRequest(`/business/audit-logs?action=${encodeURIComponent(logFilter)}`).then((d) => setLogs(d.logs || [])).catch(() => {});
  }, [loadAnalytics, logFilter]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const downloadReport = async (format) => {
    try {
      const res = await fetch(apiUrl(`/business/reports/export?format=${format}&period=${period}`), {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      if (!res.ok) throw new Error("Export failed");
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = `hyperdeliv-platform-${period}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast(`Exported ${format.toUpperCase()} report!`, "success");
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const runPayout = async (userId) => {
    try {
      const res = await apiRequest("/business/payouts/run", { method: "POST", body: JSON.stringify({ userId }) });
      toast(`Settled ${res.payoutCode}: ₹${res.netAmount.toFixed(2)} (${res.provider})`, "success");
      loadAll();
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const setCampaignStatus = async (id, status) => {
    try {
      await apiRequest(`/business/campaigns/${id}`, { method: "PATCH", body: JSON.stringify({ status }) });
      toast(`Campaign marked ${status}!`, "success");
      loadAll();
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const reviewVkyc = async (id, status) => {
    try {
      await apiRequest(`/business/vendor-kyc/${id}/review`, { method: "PATCH", body: JSON.stringify({ status }) });
      toast(`Vendor KYC ${status}!`, "success");
      loadAll();
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const inspectVkyc = async (id) => {
    const res = await fetch(apiUrl(`/business/vendor-kyc/file/${id}`), { headers: { Authorization: `Bearer ${getToken()}` } });
    if (!res.ok) return toast("Could not open KYC file", "error");
    const url = URL.createObjectURL(await res.blob());
    window.open(url, "_blank", "noopener");
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };

  return (
    <div className="wrap stack-lg">
      <section className="portal-banner">
        <div>
          <div className="portal-banner-eyebrow"><BarChart3 size={13} /> Executive BI &amp; Governance</div>
          <h1>Analytics, Payouts &amp; Audit Logs</h1>
          <p>Track revenue growth, run commission payouts, approve sponsored ads &amp; vendor KYC, and inspect admin audit logs.</p>
        </div>
        <div className="row-wrap" style={{ gap: "0.45rem" }}>
          <button type="button" className="btn btn-outline btn-sm" style={{ background: "#fff", color: "#111318", borderColor: "transparent" }} onClick={() => downloadReport("csv")}>
            <Download size={14} /> CSV
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => downloadReport("xlsx")}>
            <Download size={14} /> Excel (.xlsx)
          </button>
        </div>
      </section>

      <div className="tabs">
        {TABS.map(([key, label, Icon]) => (
          <button key={key} type="button" className={`tab-btn ${tab === key ? "active" : ""}`} onClick={() => setTab(key)}>
            <Icon size={14} /> {label}
          </button>
        ))}
      </div>

      {tab === "analytics" && analytics && (
        <div className="stack-lg">
          <div className="pill-group">
            {["daily", "weekly", "monthly"].map((p) => (
              <button key={p} type="button" className={`pill-btn ${period === p ? "active" : ""}`} onClick={() => setPeriod(p)} style={{ textTransform: "capitalize" }}>{p}</button>
            ))}
          </div>
          <div className="grid-4">
            <div className="kpi-card accent-green"><div><div className="kpi-label">Platform Revenue</div><div className="kpi-value">{formatCurrency(analytics.totals.revenue)}</div></div></div>
            <div className="kpi-card"><div><div className="kpi-label">Total Orders</div><div className="kpi-value">{analytics.totals.orders}</div></div></div>
            <div className="kpi-card accent-indigo"><div><div className="kpi-label">Delivered</div><div className="kpi-value">{analytics.totals.delivered}</div></div></div>
            <div className="kpi-card accent-teal"><div><div className="kpi-label">Avg Order Value</div><div className="kpi-value">{formatCurrency(analytics.totals.avgOrderValue)}</div></div></div>
          </div>
          <RevenueBarChart series={analytics.series} title={`Platform Revenue (${period})`} />
          <PeakHoursChart peakHours={analytics.peakHours} />
          <div className="card stack-sm">
            <h3>Best-Selling Items &amp; Services</h3>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Item</th><th>Service</th><th>Qty</th><th>Revenue</th></tr></thead>
                <tbody>
                  {analytics.bestSellers.map((it) => (
                    <tr key={it.name}>
                      <td className="font-semibold">{it.name}</td>
                      <td><span className="badge badge-neutral">{it.serviceType}</span></td>
                      <td>{it.qty}</td>
                      <td className="font-bold text-success">{formatCurrency(it.revenue)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === "payouts" && payoutsData && (
        <div className="stack-lg">
          <div className="card stack-sm">
            <div className="row-between">
              <h3>Unsettled Partner Balances (Food {payoutsData.commissions.foodPct}% / Print {payoutsData.commissions.printPct}% commission)</h3>
            </div>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Partner</th><th>Role</th><th>Gross</th><th>Commission</th><th>Net Payable</th><th>Action</th></tr></thead>
                <tbody>
                  {payoutsData.pendingBalances.map((pb) => (
                    <tr key={pb.userId}>
                      <td className="font-semibold">{pb.name}</td>
                      <td><span className="badge badge-neutral">{pb.role}</span></td>
                      <td>{formatCurrency(pb.grossPending)}</td>
                      <td>−{formatCurrency(pb.commissionAmount)} ({pb.commissionPct}%)</td>
                      <td className="font-bold text-success">{formatCurrency(pb.netPayable)}</td>
                      <td>
                        <button type="button" className="btn btn-primary btn-sm" disabled={!canPayout || pb.grossPending < 1} onClick={() => runPayout(pb.userId)}>
                          Settle Payout
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="card stack-sm">
            <h3>Processed Payout History</h3>
            {payoutsData.payouts.length === 0 ? <p className="text-sm text-muted">No payouts settled yet.</p> : (
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Payout Code</th><th>Partner</th><th>Gross</th><th>Net</th><th>Provider</th><th>Date</th></tr></thead>
                  <tbody>
                    {payoutsData.payouts.map((p) => (
                      <tr key={p.id}>
                        <td className="mono font-semibold">{p.payoutCode}</td>
                        <td>{p.recipientName}</td>
                        <td>{formatCurrency(p.grossAmount)}</td>
                        <td className="font-bold text-success">{formatCurrency(p.netAmount)}</td>
                        <td><span className="badge badge-neutral">{p.provider}</span></td>
                        <td className="text-xs text-muted">{formatDateTime(p.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === "campaigns" && (
        <div className="card stack-sm">
          <h3>Vendor Campaigns &amp; Sponsored Listings</h3>
          {campaigns.length === 0 ? <p className="text-sm text-muted">No vendor campaigns submitted yet.</p> : campaigns.map((c) => (
            <div key={c.id} className="row-between" style={{ padding: "0.8rem", background: "var(--surface-alt)", borderRadius: 8, flexWrap: "wrap", gap: "0.5rem" }}>
              <div>
                <strong>{c.title}</strong> <span className="badge badge-info">{c.campaignType}</span> <span className={`badge ${c.status === "active" ? "badge-success" : "badge-pending"}`}>{c.status}</span>
                <div className="text-xs text-muted">{c.vendorName} • {c.discountPct}% off • Budget {formatCurrency(c.budget)}</div>
              </div>
              <div className="row" style={{ gap: "0.4rem" }}>
                {c.status !== "active" && <button type="button" className="btn btn-success btn-sm" onClick={() => setCampaignStatus(c.id, "active")}>Approve &amp; Activate</button>}
                {c.status === "active" && <button type="button" className="btn btn-outline btn-sm" onClick={() => setCampaignStatus(c.id, "paused")}>Pause</button>}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === "vkyc" && (
        <div className="card stack-sm">
          <h3>Vendor Onboarding KYC Queue</h3>
          {vkycDocs.length === 0 ? <p className="text-sm text-muted">No vendor KYC files uploaded yet.</p> : vkycDocs.map((d) => (
            <div key={d.id} className="row-between" style={{ padding: "0.8rem", background: "var(--surface-alt)", borderRadius: 8, flexWrap: "wrap", gap: "0.5rem" }}>
              <div>
                <strong>{d.vendorName}</strong> <span className="badge badge-neutral">{d.docType.replaceAll("_", " ")}</span> <span className={`badge ${d.status === "verified" ? "badge-success" : d.status === "rejected" ? "badge-danger" : "badge-pending"}`}>{d.status}</span>
                <div className="text-xs text-muted">{d.email} • {d.originalName}</div>
              </div>
              <div className="row" style={{ gap: "0.4rem" }}>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => inspectVkyc(d.id)}>Inspect</button>
                {d.status === "pending" && (
                  <>
                    <button type="button" className="btn btn-success btn-sm" onClick={() => reviewVkyc(d.id, "verified")}><CheckCircle2 size={13} /> Approve</button>
                    <button type="button" className="btn btn-danger btn-sm" onClick={() => reviewVkyc(d.id, "rejected")}><XCircle size={13} /> Reject</button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === "audit" && (
        <div className="card stack-sm">
          <div className="row-between" style={{ flexWrap: "wrap", gap: "0.5rem" }}>
            <h3>Admin Action Audit Log</h3>
            <input className="input" style={{ width: "min(100%, 240px)" }} placeholder="Filter action (e.g. payout)..." value={logFilter} onChange={(e) => setLogFilter(e.target.value)} />
          </div>
          {logs.length === 0 ? <p className="text-sm text-muted">No admin actions recorded yet.</p> : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Target</th><th>Details</th></tr></thead>
                <tbody>
                  {logs.map((l) => (
                    <tr key={l.id}>
                      <td className="text-xs text-muted">{formatDateTime(l.createdAt)}</td>
                      <td><strong>{l.actorName}</strong><div className="text-xs text-muted">{l.actorRole}</div></td>
                      <td><span className="badge badge-info mono">{l.action}</span></td>
                      <td className="text-xs mono">{l.targetType}:{l.targetId}</td>
                      <td className="text-xs mono">{l.details ? JSON.stringify(l.details).slice(0, 80) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

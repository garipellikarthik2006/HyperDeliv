import { useCallback, useEffect, useRef, useState } from "react";
import { BarChart3, Building2, CalendarClock, Download, FileCheck2, Megaphone, Plus, Save, Trash2, Upload, Wallet } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { apiRequest, apiUrl, getToken } from "../lib/api.js";
import { formatCurrency, formatDateTime } from "../lib/format.js";
import { PeakHoursChart, RevenueBarChart } from "../components/AnalyticsChart.jsx";

const TABS = [
  ["analytics", "Analytics & Reports", BarChart3],
  ["payouts", "Payouts & Bank", Wallet],
  ["schedule", "Hours & Holidays", CalendarClock],
  ["branches", "Branches", Building2],
  ["campaigns", "Campaigns", Megaphone],
  ["kyc", "Store KYC", FileCheck2],
];
const DAY_KEYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

async function downloadReport(format, period, toast) {
  try {
    const res = await fetch(apiUrl(`/business/reports/export?format=${format}&period=${period}`), {
      headers: { Authorization: `Bearer ${getToken()}` },
    });
    if (!res.ok) throw new Error("Export failed");
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `hyperdeliv-report-${period}.${format}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast(`Downloaded ${format.toUpperCase()} report!`, "success");
  } catch (err) {
    toast(err.message, "error");
  }
}

export default function VendorBusinessPage() {
  const { user, refreshUser } = useAuth();
  const { toast } = useToast();
  const kycFileRef = useRef(null);

  const [tab, setTab] = useState("analytics");
  const [period, setPeriod] = useState("daily");
  const [analytics, setAnalytics] = useState(null);
  const [payoutsData, setPayoutsData] = useState(null);
  const [bankForm, setBankForm] = useState({ accountHolder: "", bankName: "", accountNumber: "", ifsc: "", upiId: "" });
  const [schedule, setSchedule] = useState(null);
  const [newHoliday, setNewHoliday] = useState({ date: "", reason: "" });
  const [branches, setBranches] = useState([]);
  const [branchForm, setBranchForm] = useState({ branchName: "", address: "", zone: "Madhapur", phone: "" });
  const [campaigns, setCampaigns] = useState([]);
  const [campForm, setCampForm] = useState({ title: "", campaignType: "discount", discountPct: 15, bannerText: "", budget: 500 });
  const [kyc, setKyc] = useState({ vendorKycStatus: user?.vendorKycStatus || "not_submitted", documents: [] });
  const [kycDocType, setKycDocType] = useState("fssai_license");

  const loadAnalytics = useCallback(() => {
    apiRequest(`/business/analytics?period=${period}`).then(setAnalytics).catch((e) => toast(e.message, "error"));
  }, [period, toast]);

  const loadAll = useCallback(() => {
    loadAnalytics();
    apiRequest("/business/payout-account").then((d) => {
      if (d.account) setBankForm({ accountHolder: d.account.accountHolder, bankName: d.account.bankName, accountNumber: d.account.accountLast4, ifsc: d.account.ifsc, upiId: d.account.upiId || "" });
    }).catch(() => {});
    apiRequest("/business/payouts").then(setPayoutsData).catch(() => {});
    apiRequest("/business/schedule").then(setSchedule).catch(() => {});
    apiRequest("/business/branches").then((d) => setBranches(d.branches || [])).catch(() => {});
    apiRequest("/business/campaigns").then((d) => setCampaigns(d.campaigns || [])).catch(() => {});
    apiRequest("/business/vendor-kyc/my").then(setKyc).catch(() => {});
  }, [loadAnalytics]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const saveBank = async (e) => {
    e.preventDefault();
    try {
      await apiRequest("/business/payout-account", { method: "POST", body: JSON.stringify(bankForm) });
      toast("Bank payout account saved (masked last-4 stored)!", "success");
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const saveSchedule = async () => {
    try {
      const res = await apiRequest("/business/schedule", {
        method: "PUT",
        body: JSON.stringify({ weeklyHours: schedule.weeklyHours, holidays: schedule.holidays }),
      });
      setSchedule(res);
      toast("Store hours & holiday calendar saved!", "success");
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const addBranch = async (e) => {
    e.preventDefault();
    try {
      await apiRequest("/business/branches", { method: "POST", body: JSON.stringify(branchForm) });
      setBranchForm({ branchName: "", address: "", zone: "Madhapur", phone: "" });
      toast("Branch added!", "success");
      apiRequest("/business/branches").then((d) => setBranches(d.branches || []));
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const addCampaign = async (e) => {
    e.preventDefault();
    try {
      await apiRequest("/business/campaigns", { method: "POST", body: JSON.stringify(campForm) });
      setCampForm({ title: "", campaignType: "discount", discountPct: 15, bannerText: "", budget: 500 });
      toast("Campaign submitted for admin approval!", "success");
      apiRequest("/business/campaigns").then((d) => setCampaigns(d.campaigns || []));
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const uploadKyc = async (file) => {
    if (!file) return;
    try {
      const fd = new FormData();
      fd.append("docType", kycDocType);
      fd.append("file", file);
      await apiRequest("/business/vendor-kyc/upload", { method: "POST", body: fd });
      toast("Store KYC document uploaded!", "success");
      refreshUser();
      apiRequest("/business/vendor-kyc/my").then(setKyc);
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const inspectDoc = async (id) => {
    try {
      const res = await fetch(apiUrl(`/business/vendor-kyc/file/${id}`), { headers: { Authorization: `Bearer ${getToken()}` } });
      if (!res.ok) throw new Error("Unable to view file");
      const url = URL.createObjectURL(await res.blob());
      window.open(url, "_blank", "noopener");
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (err) {
      toast(err.message, "error");
    }
  };

  return (
    <div className="wrap stack-lg">
      <section className="portal-banner">
        <div>
          <div className="portal-banner-eyebrow"><BarChart3 size={13} /> Vendor Business Suite</div>
          <h1>Growth, Reports &amp; Store Tools</h1>
          <p>Revenue charts, Excel/CSV exports, payouts, opening hours, branches, sponsored campaigns &amp; KYC.</p>
        </div>
        <div className="row-wrap" style={{ gap: "0.45rem" }}>
          <button type="button" className="btn btn-outline btn-sm" style={{ background: "#fff", color: "#111318", borderColor: "transparent" }} onClick={() => downloadReport("csv", period, toast)}>
            <Download size={14} /> CSV
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => downloadReport("xlsx", period, toast)}>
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
              <button key={p} type="button" className={`pill-btn ${period === p ? "active" : ""}`} onClick={() => setPeriod(p)} style={{ textTransform: "capitalize" }}>
                {p}
              </button>
            ))}
          </div>
          <div className="grid-4">
            <div className="kpi-card accent-green"><div><div className="kpi-label">Revenue</div><div className="kpi-value">{formatCurrency(analytics.totals.revenue)}</div></div></div>
            <div className="kpi-card"><div><div className="kpi-label">Orders</div><div className="kpi-value">{analytics.totals.orders}</div></div></div>
            <div className="kpi-card accent-indigo"><div><div className="kpi-label">Delivered</div><div className="kpi-value">{analytics.totals.delivered}</div></div></div>
            <div className="kpi-card accent-teal"><div><div className="kpi-label">Avg Order Value</div><div className="kpi-value">{formatCurrency(analytics.totals.avgOrderValue)}</div></div></div>
          </div>
          <RevenueBarChart series={analytics.series} title={`Store Revenue (${period})`} />
          <PeakHoursChart peakHours={analytics.peakHours} />
          <div className="card stack-sm">
            <h3>Best-Selling Items</h3>
            {analytics.bestSellers.length === 0 ? (
              <p className="text-sm text-muted">No sales recorded in this period yet.</p>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Item</th><th>Qty Sold</th><th>Revenue</th></tr></thead>
                  <tbody>
                    {analytics.bestSellers.map((it) => (
                      <tr key={it.name}>
                        <td className="font-semibold">{it.name}</td>
                        <td>{it.qty}</td>
                        <td className="font-bold text-success">{formatCurrency(it.revenue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === "payouts" && (
        <div className="grid-2">
          <form className="card stack" onSubmit={saveBank}>
            <h3>Bank / UPI Payout Account</h3>
            <p className="text-xs text-muted">Demo ledger settlement by default; only masked last-4 account digits are saved.</p>
            <input className="input" placeholder="Account holder name" value={bankForm.accountHolder} onChange={(e) => setBankForm({ ...bankForm, accountHolder: e.target.value })} required />
            <input className="input" placeholder="Bank name (e.g. HDFC Bank)" value={bankForm.bankName} onChange={(e) => setBankForm({ ...bankForm, bankName: e.target.value })} required />
            <div className="grid-2" style={{ gap: "0.5rem" }}>
              <input className="input" placeholder="Account last 4+ digits" value={bankForm.accountNumber} onChange={(e) => setBankForm({ ...bankForm, accountNumber: e.target.value })} required />
              <input className="input mono" placeholder="IFSC (e.g. HDFC0001234)" value={bankForm.ifsc} onChange={(e) => setBankForm({ ...bankForm, ifsc: e.target.value })} required />
            </div>
            <input className="input" placeholder="UPI ID (optional)" value={bankForm.upiId} onChange={(e) => setBankForm({ ...bankForm, upiId: e.target.value })} />
            <button type="submit" className="btn btn-primary" style={{ alignSelf: "flex-start" }}><Save size={14} /> Save Payout Account</button>
          </form>

          <div className="card stack">
            <h3>Commission &amp; Payout History</h3>
            {payoutsData?.pendingBalances?.[0] && (
              <div className="alert alert-info text-xs stack-xs">
                <strong>Unsettled Gross: {formatCurrency(payoutsData.pendingBalances[0].grossPending)}</strong>
                <span>Commission ({payoutsData.pendingBalances[0].commissionPct}%): −{formatCurrency(payoutsData.pendingBalances[0].commissionAmount)}</span>
                <span><strong>Net Payable: {formatCurrency(payoutsData.pendingBalances[0].netPayable)}</strong></span>
              </div>
            )}
            {(payoutsData?.payouts || []).length === 0 ? (
              <p className="text-sm text-muted">No settled payouts yet.</p>
            ) : (
              payoutsData.payouts.map((p) => (
                <div key={p.id} className="row-between" style={{ padding: "0.6rem 0.8rem", background: "var(--surface-alt)", borderRadius: 8 }}>
                  <div><strong className="mono text-xs">{p.payoutCode}</strong><div className="text-xs text-muted">{p.periodLabel} • {p.provider}</div></div>
                  <strong className="text-success">{formatCurrency(p.netAmount)}</strong>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === "schedule" && schedule && (
        <div className="card stack-lg">
          <div className="row-between">
            <h3>Opening Hours &amp; Holiday Calendar</h3>
            <span className={`badge ${schedule.isOpenNow ? "badge-success" : "badge-danger"}`}>{schedule.reason}</span>
          </div>
          <div className="stack-xs">
            {DAY_KEYS.map((day) => {
              const cfg = schedule.weeklyHours?.[day] || { open: "09:00", close: "22:00", closed: false };
              return (
                <div key={day} className="row-wrap" style={{ gap: "0.6rem", alignItems: "center", padding: "0.5rem 0.7rem", background: "var(--surface-alt)", borderRadius: 8 }}>
                  <strong style={{ width: 42 }}>{day}</strong>
                  <label className="checkbox-row"><input type="checkbox" checked={!cfg.closed} onChange={(e) => setSchedule({ ...schedule, weeklyHours: { ...schedule.weeklyHours, [day]: { ...cfg, closed: !e.target.checked } } })} /> Open</label>
                  <input type="time" className="input" style={{ width: 130 }} disabled={cfg.closed} value={cfg.open} onChange={(e) => setSchedule({ ...schedule, weeklyHours: { ...schedule.weeklyHours, [day]: { ...cfg, open: e.target.value } } })} />
                  <span>to</span>
                  <input type="time" className="input" style={{ width: 130 }} disabled={cfg.closed} value={cfg.close} onChange={(e) => setSchedule({ ...schedule, weeklyHours: { ...schedule.weeklyHours, [day]: { ...cfg, close: e.target.value } } })} />
                </div>
              );
            })}
          </div>
          <div className="stack-xs">
            <strong className="text-sm">Holiday Closures</strong>
            <div className="row-wrap" style={{ gap: "0.5rem" }}>
              <input type="date" className="input" style={{ width: "auto" }} value={newHoliday.date} onChange={(e) => setNewHoliday({ ...newHoliday, date: e.target.value })} />
              <input className="input" style={{ flex: "1 1 180px" }} placeholder="Reason (e.g. Festival)" value={newHoliday.reason} onChange={(e) => setNewHoliday({ ...newHoliday, reason: e.target.value })} />
              <button type="button" className="btn btn-outline btn-sm" onClick={() => { if (!newHoliday.date) return; setSchedule({ ...schedule, holidays: [...(schedule.holidays || []), newHoliday] }); setNewHoliday({ date: "", reason: "" }); }}><Plus size={14} /> Add</button>
            </div>
            {(schedule.holidays || []).map((h, i) => (
              <div key={`${h.date}-${i}`} className="row-between text-sm" style={{ padding: "0.4rem 0.7rem", background: "var(--surface-alt)", borderRadius: 6 }}>
                <span><strong>{h.date}</strong> — {h.reason}</span>
                <button type="button" className="icon-btn" style={{ width: 28, height: 28 }} onClick={() => setSchedule({ ...schedule, holidays: schedule.holidays.filter((_, idx) => idx !== i) })}><Trash2 size={12} /></button>
              </div>
            ))}
          </div>
          <button type="button" className="btn btn-primary" style={{ alignSelf: "flex-start" }} onClick={saveSchedule}><Save size={15} /> Save Schedule</button>
        </div>
      )}

      {tab === "branches" && (
        <div className="grid-2">
          <form className="card stack" onSubmit={addBranch}>
            <h3>Add Store Branch</h3>
            <input className="input" placeholder="Branch name (e.g. Jubilee Hills Outlet)" value={branchForm.branchName} onChange={(e) => setBranchForm({ ...branchForm, branchName: e.target.value })} required />
            <input className="input" placeholder="Full address" value={branchForm.address} onChange={(e) => setBranchForm({ ...branchForm, address: e.target.value })} required />
            <div className="grid-2" style={{ gap: "0.5rem" }}>
              <input className="input" placeholder="Zone" value={branchForm.zone} onChange={(e) => setBranchForm({ ...branchForm, zone: e.target.value })} />
              <input className="input" placeholder="Phone" value={branchForm.phone} onChange={(e) => setBranchForm({ ...branchForm, phone: e.target.value })} />
            </div>
            <button type="submit" className="btn btn-primary" style={{ alignSelf: "flex-start" }}><Plus size={15} /> Add Branch</button>
          </form>
          <div className="card stack">
            <h3>Your Branches ({branches.length})</h3>
            {branches.length === 0 ? <p className="text-sm text-muted">No extra branches added yet.</p> : branches.map((b) => (
              <div key={b.id} className="row-between" style={{ padding: "0.7rem", background: "var(--surface-alt)", borderRadius: 8 }}>
                <div><strong className="text-sm">{b.branchName}</strong><div className="text-xs text-muted">{b.address} • {b.zone}</div></div>
                <button type="button" className="icon-btn" style={{ width: 30, height: 30 }} onClick={async () => { await apiRequest(`/business/branches/${b.id}`, { method: "DELETE" }); apiRequest("/business/branches").then((d) => setBranches(d.branches || [])); }}><Trash2 size={13} /></button>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === "campaigns" && (
        <div className="grid-2">
          <form className="card stack" onSubmit={addCampaign}>
            <h3>Create Promo Campaign / Sponsored Listing</h3>
            <input className="input" placeholder="Campaign title (e.g. Weekend Biryani Fest)" value={campForm.title} onChange={(e) => setCampForm({ ...campForm, title: e.target.value })} required />
            <div className="grid-2" style={{ gap: "0.5rem" }}>
              <select className="select" value={campForm.campaignType} onChange={(e) => setCampForm({ ...campForm, campaignType: e.target.value })}>
                <option value="discount">Flat / % Discount</option>
                <option value="sponsored">Sponsored Listing</option>
                <option value="bogo">Buy 1 Get 1</option>
                <option value="flash">Flash Deal</option>
              </select>
              <input type="number" min={0} max={80} className="input" placeholder="Discount %" value={campForm.discountPct} onChange={(e) => setCampForm({ ...campForm, discountPct: e.target.value })} />
            </div>
            <input className="input" placeholder="Banner headline" value={campForm.bannerText} onChange={(e) => setCampForm({ ...campForm, bannerText: e.target.value })} />
            <input type="number" min={0} className="input" placeholder="Demo budget (₹)" value={campForm.budget} onChange={(e) => setCampForm({ ...campForm, budget: e.target.value })} />
            <button type="submit" className="btn btn-primary" style={{ alignSelf: "flex-start" }}>Submit for Approval</button>
          </form>
          <div className="card stack">
            <h3>Your Campaigns ({campaigns.length})</h3>
            {campaigns.length === 0 ? <p className="text-sm text-muted">No campaigns created yet.</p> : campaigns.map((c) => (
              <div key={c.id} className="row-between" style={{ padding: "0.7rem", background: "var(--surface-alt)", borderRadius: 8, flexWrap: "wrap", gap: "0.4rem" }}>
                <div>
                  <strong className="text-sm">{c.title}</strong>
                  <div className="text-xs text-muted">{c.campaignType} • {c.discountPct}% off • {formatCurrency(c.budget)}</div>
                </div>
                <span className={`badge ${c.status === "active" ? "badge-success" : "badge-pending"}`}>{c.status}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === "kyc" && (
        <div className="card stack">
          <div className="row-between">
            <h3>Vendor Onboarding KYC Documents</h3>
            <span className={`badge ${kyc.vendorKycStatus === "verified" ? "badge-success" : "badge-pending"}`}>{kyc.vendorKycStatus.replaceAll("_", " ").toUpperCase()}</span>
          </div>
          <div className="row-wrap" style={{ gap: "0.6rem" }}>
            <select className="select" style={{ width: "auto" }} value={kycDocType} onChange={(e) => setKycDocType(e.target.value)}>
              <option value="fssai_license">FSSAI Food License</option>
              <option value="gst_certificate">GST Certificate</option>
              <option value="shop_photo">Shopfront Photo</option>
              <option value="owner_id">Owner Govt ID</option>
            </select>
            <input ref={kycFileRef} type="file" accept="image/png,image/jpeg,image/webp,application/pdf" style={{ display: "none" }} onChange={(e) => uploadKyc(e.target.files?.[0])} />
            <button type="button" className="btn btn-primary" onClick={() => kycFileRef.current?.click()}><Upload size={14} /> Upload Document</button>
          </div>
          {kyc.documents.length === 0 ? <p className="text-sm text-muted">No KYC documents uploaded yet.</p> : kyc.documents.map((d) => (
            <div key={d.id} className="row-between" style={{ padding: "0.7rem", background: "var(--surface-alt)", borderRadius: 8 }}>
              <div>
                <strong className="text-sm" style={{ textTransform: "capitalize" }}>{d.docType.replaceAll("_", " ")}</strong>
                <div className="text-xs text-muted">{d.originalName} • {formatDateTime(d.createdAt)}</div>
              </div>
              <div className="row" style={{ gap: "0.4rem" }}>
                <span className={`badge ${d.status === "verified" ? "badge-success" : d.status === "rejected" ? "badge-danger" : "badge-pending"}`}>{d.status}</span>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => inspectDoc(d.id)}>View</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

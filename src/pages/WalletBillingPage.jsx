import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, CreditCard, Plus, Smartphone, Sparkles, Trash2, Wallet } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { apiRequest } from "../lib/api.js";
import { formatCurrency, formatDateTime } from "../lib/format.js";

const TOPUP_PRESETS = [100, 250, 500, 1000];

export default function WalletBillingPage() {
  const { refreshUser } = useAuth();
  const { toast } = useToast();

  const [balance, setBalance] = useState(0);
  const [txs, setTxs] = useState([]);
  const [methods, setMethods] = useState([]);
  const [topupAmt, setTopupAmt] = useState(500);
  const [pmForm, setPmForm] = useState({ methodType: "upi", label: "", identifier: "", network: "Visa" });
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadAll = useCallback(async () => {
    try {
      const [wRes, mRes] = await Promise.all([
        apiRequest("/billing/wallet"),
        apiRequest("/billing/payment-methods"),
      ]);
      setBalance(Number(wRes.balance || 0));
      setTxs(wRes.transactions || []);
      setMethods(mRes.methods || []);
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleTopup = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest("/billing/wallet/topup", {
        method: "POST",
        body: JSON.stringify({ amount: Number(topupAmt) }),
      });
      toast(res.message, "success");
      await refreshUser();
      loadAll();
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const handleAddMethod = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest("/billing/payment-methods", {
        method: "POST",
        body: JSON.stringify(pmForm),
      });
      toast("Saved payment method!", "success");
      setPmForm({ methodType: "upi", label: "", identifier: "", network: "Visa" });
      loadAll();
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const handleSetDefault = async (id) => {
    await apiRequest(`/billing/payment-methods/${id}/default`, { method: "PATCH" });
    loadAll();
  };

  const handleDeleteMethod = async (id) => {
    await apiRequest(`/billing/payment-methods/${id}`, { method: "DELETE" });
    toast("Removed payment method", "info");
    loadAll();
  };

  if (loading) {
    return <div className="wrap spinner-center"><div className="spinner" /></div>;
  }

  return (
    <div className="wrap stack-xl">
      <section className="portal-banner">
        <div>
          <div className="portal-banner-eyebrow">
            <Wallet size={13} /> Wallet, Cashback &amp; Saved Methods
          </div>
          <h1>HyperDeliv Wallet &amp; Billing</h1>
          <p>Pay in 1 click, earn 2% cashback on wallet orders &amp; 5% bonus on ₹500+ top-ups, and receive instant refunds.</p>
        </div>
        <div className="portal-status-pill">
          <Wallet size={18} />
          <strong style={{ fontSize: "1.12rem", fontVariantNumeric: "tabular-nums" }}>{formatCurrency(balance)}</strong>
        </div>
      </section>

      <div className="grid-2">
        {/* Wallet Top-Up Card */}
        <form className="card stack-lg" onSubmit={handleTopup}>
          <div className="row">
            <span className="kpi-icon kpi-icon-green"><Wallet size={22} /></span>
            <div>
              <h2 style={{ fontSize: "1.22rem" }}>Add Money to Wallet</h2>
              <p className="text-xs text-muted">Top up ₹500+ and earn <strong>5% instant cashback!</strong> (Demo credit)</p>
            </div>
          </div>

          <div className="row-wrap" style={{ gap: "0.5rem" }}>
            {TOPUP_PRESETS.map((amt) => (
              <button
                key={amt}
                type="button"
                className={`pill-btn ${Number(topupAmt) === amt ? "active" : ""}`}
                onClick={() => setTopupAmt(amt)}
              >
                ₹{amt}{amt >= 500 ? " (+5%)" : ""}
              </button>
            ))}
          </div>

          <div className="field">
            <label htmlFor="w-amt">Custom Amount (₹50 – ₹10,000)</label>
            <input
              id="w-amt"
              type="number"
              min={50}
              max={10000}
              className="input"
              value={topupAmt}
              onChange={(e) => setTopupAmt(e.target.value)}
            />
          </div>

          {Number(topupAmt) >= 500 && (
            <div className="alert alert-success text-xs">
              <Sparkles size={15} /> You&apos;ll also receive <strong>+{formatCurrency(Number(topupAmt) * 0.05)}</strong> instant cashback bonus!
            </div>
          )}

          <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy}>
            <Plus size={16} /> Add {formatCurrency(topupAmt)} to Wallet (Demo)
          </button>
        </form>

        {/* Saved Payment Methods */}
        <div className="card stack-lg">
          <div className="row">
            <span className="kpi-icon kpi-icon-indigo"><CreditCard size={22} /></span>
            <div>
              <h2 style={{ fontSize: "1.22rem" }}>Saved Payment Methods</h2>
              <p className="text-xs text-muted">Only UPI handles &amp; masked last-4 digits are stored (never raw card/CVV).</p>
            </div>
          </div>

          {methods.length === 0 ? (
            <p className="text-sm text-muted">No saved UPI IDs or masked cards yet.</p>
          ) : (
            <div className="stack-xs">
              {methods.map((m) => (
                <div key={m.id} className="row-between" style={{ padding: "0.7rem 0.9rem", borderRadius: "var(--radius-sm)", background: "var(--surface-alt)", border: m.isDefault ? "1.5px solid var(--primary)" : "1px solid var(--border)" }}>
                  <div className="row" style={{ gap: "0.55rem", minWidth: 0 }}>
                    {m.methodType === "upi" ? <Smartphone size={16} className="text-primary" /> : <CreditCard size={16} className="text-primary" />}
                    <div style={{ minWidth: 0 }}>
                      <div className="row-wrap" style={{ gap: "0.35rem" }}>
                        <strong className="text-sm">{m.label}</strong>
                        {m.isDefault && <span className="badge badge-success">Default</span>}
                      </div>
                      <span className="text-xs text-muted mono">{m.identifier} {m.network ? `• ${m.network}` : ""}</span>
                    </div>
                  </div>
                  <div className="row" style={{ gap: "0.35rem" }}>
                    {!m.isDefault && (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => handleSetDefault(m.id)}>
                        <CheckCircle2 size={13} /> Default
                      </button>
                    )}
                    <button type="button" className="icon-btn" style={{ width: 32, height: 32 }} onClick={() => handleDeleteMethod(m.id)} aria-label="Delete method">
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <form className="stack-sm" style={{ paddingTop: "0.75rem", borderTop: "1px dashed var(--border)" }} onSubmit={handleAddMethod}>
            <div className="pill-group">
              <button type="button" className={`pill-btn ${pmForm.methodType === "upi" ? "active" : ""}`} onClick={() => setPmForm({ ...pmForm, methodType: "upi", identifier: "" })}>
                UPI ID
              </button>
              <button type="button" className={`pill-btn ${pmForm.methodType === "card" ? "active" : ""}`} onClick={() => setPmForm({ ...pmForm, methodType: "card", identifier: "" })}>
                Card (Last 4)
              </button>
            </div>
            <div className="grid-2" style={{ gap: "0.6rem" }}>
              <input className="input" placeholder="Label (e.g. GPay Personal)" value={pmForm.label} onChange={(e) => setPmForm({ ...pmForm, label: e.target.value })} required />
              <input
                className="input"
                placeholder={pmForm.methodType === "upi" ? "name@okhdfcbank" : "Last 4 digits (e.g. 4242)"}
                value={pmForm.identifier}
                onChange={(e) => setPmForm({ ...pmForm, identifier: e.target.value })}
                required
              />
            </div>
            {pmForm.methodType === "card" && (
              <select className="select" value={pmForm.network} onChange={(e) => setPmForm({ ...pmForm, network: e.target.value })}>
                <option>Visa</option>
                <option>Mastercard</option>
                <option>RuPay</option>
                <option>Amex</option>
              </select>
            )}
            <button type="submit" className="btn btn-outline btn-sm" style={{ alignSelf: "flex-start" }} disabled={busy}>
              <Plus size={14} /> Save Method
            </button>
          </form>
        </div>
      </div>

      {/* Wallet Ledger */}
      <section className="stack">
        <h2>Wallet &amp; Cashback History</h2>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Category</th>
                <th>Description</th>
                <th>Amount</th>
              </tr>
            </thead>
            <tbody>
              {txs.length === 0 ? (
                <tr>
                  <td colSpan={4} style={{ textAlign: "center", padding: "2rem" }} className="text-muted">
                    No wallet activity yet. Top up above to earn cashback!
                  </td>
                </tr>
              ) : (
                txs.map((t) => (
                  <tr key={t.id}>
                    <td className="text-xs text-muted">{formatDateTime(t.createdAt)}</td>
                    <td><span className="badge badge-neutral">{t.category.replaceAll("_", " ")}</span></td>
                    <td className="text-sm">{t.description}</td>
                    <td className={`font-bold ${t.type === "credit" ? "text-success" : "text-danger"}`}>
                      {t.type === "credit" ? `+${formatCurrency(t.amount)}` : `−${formatCurrency(t.amount)}`}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

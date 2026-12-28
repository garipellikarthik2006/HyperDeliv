import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Copy, Crown, Gift, Sparkles, Tag, Ticket, Wallet } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { apiRequest } from "../lib/api.js";
import { formatCurrency, formatDateTime } from "../lib/format.js";

export default function RewardsPage() {
  const { refreshUser } = useAuth();
  const { toast } = useToast();

  const [rewards, setRewards] = useState({ user: null, referredCount: 0, transactions: [] });
  const [coupons, setCoupons] = useState([]);
  const [refInput, setRefInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadAll = useCallback(async () => {
    try {
      const [rRes, cRes] = await Promise.all([
        apiRequest("/offers/rewards"),
        apiRequest("/offers/coupons"),
      ]);
      setRewards(rRes);
      setCoupons(cRes.coupons || []);
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const copyText = (txt) => {
    navigator.clipboard?.writeText(txt).then(
      () => toast(`Copied "${txt}"!`, "success"),
      () => toast(`Code: ${txt}`, "info")
    );
  };

  const applyReferral = async (e) => {
    e.preventDefault();
    if (!refInput.trim()) return;
    setBusy(true);
    try {
      const res = await apiRequest("/offers/referral/apply", {
        method: "POST",
        body: JSON.stringify({ code: refInput.trim() }),
      });
      toast(res.message, "success");
      setRefInput("");
      await refreshUser();
      loadAll();
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const activatePlus = async (plan) => {
    setBusy(true);
    try {
      const res = await apiRequest("/offers/membership/activate", {
        method: "POST",
        body: JSON.stringify({ plan }),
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

  if (loading) {
    return (
      <div className="wrap spinner-center">
        <div className="spinner" />
      </div>
    );
  }

  const me = rewards.user;

  return (
    <div className="wrap stack-xl">
      <section className="portal-banner">
        <div>
          <div className="portal-banner-eyebrow">
            <Crown size={13} /> Rewards, Pass &amp; Offers
          </div>
          <h1>HyperDeliv Rewards &amp; Plus</h1>
          <p>Unlock free deliveries, earn 2× loyalty points, refer friends, and browse active promo codes.</p>
        </div>
        <div className="portal-status-pill">
          <Wallet size={16} />
          <strong className="text-sm">{me?.loyaltyPoints || 0} pts (= ₹{me?.loyaltyPoints || 0})</strong>
        </div>
      </section>

      <div className="grid-2">
        {/* Membership Pass Card */}
        <article className="card stack-lg" style={{ border: me?.isPlusMember ? "2px solid var(--emerald)" : undefined }}>
          <div className="row-between">
            <div className="row">
              <span className="kpi-icon kpi-icon-orange"><Crown size={22} /></span>
              <div>
                <h2 style={{ fontSize: "1.25rem" }}>HyperDeliv Plus Pass</h2>
                <p className="text-xs text-muted">
                  {me?.isPlusMember
                    ? `Active until ${formatDateTime(me.membershipExpiresAt)}`
                    : "Save on every single food, parcel & print order"}
                </p>
              </div>
            </div>
            {me?.isPlusMember && <span className="badge badge-success">Active</span>}
          </div>

          <div className="stack-xs text-sm text-secondary">
            <div className="row"><CheckCircle2 size={15} className="text-success" /> <span><strong>FREE Delivery</strong> on all orders (no ₹299 minimum)</span></div>
            <div className="row"><CheckCircle2 size={15} className="text-success" /> <span><strong>₹0 Service Fee</strong> waived automatically at checkout</span></div>
            <div className="row"><CheckCircle2 size={15} className="text-success" /> <span><strong>2× Loyalty Points</strong> on every order you place</span></div>
          </div>

          <div className="grid-2">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => activatePlus("monthly")}>
              {me?.isPlusMember ? "Extend +30 Days (Demo)" : "Try Monthly • ₹99 (Demo)"}
            </button>
            <button type="button" className="btn btn-dark" disabled={busy} onClick={() => activatePlus("quarterly")}>
              {me?.isPlusMember ? "Extend +90 Days (Demo)" : "Quarterly • ₹249 (Demo)"}
            </button>
          </div>
          <p className="text-xs text-muted">Instant demo activation grants Plus benefits + bonus loyalty points immediately.</p>
        </article>

        {/* Referral Rewards Card */}
        <article className="card stack-lg">
          <div className="row">
            <span className="kpi-icon kpi-icon-indigo"><Gift size={22} /></span>
            <div>
              <h2 style={{ fontSize: "1.25rem" }}>Refer &amp; Earn Points</h2>
              <p className="text-xs text-muted">Share your code: your friend gets +50 pts and you earn +100 pts!</p>
            </div>
          </div>

          <div className="row-between" style={{ padding: "0.85rem 1rem", borderRadius: "var(--radius-sm)", background: "var(--surface-alt)", border: "1px dashed var(--border-strong)" }}>
            <div>
              <div className="text-xs font-bold text-muted" style={{ textTransform: "uppercase" }}>Your Referral Code</div>
              <strong className="mono" style={{ fontSize: "1.28rem", letterSpacing: "0.08em" }}>{me?.referralCode || "HDUSER"}</strong>
            </div>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => copyText(me?.referralCode || "")}>
              <Copy size={14} /> Copy
            </button>
          </div>

          <div className="summary-row">
            <span>Friends Referred</span>
            <strong>{rewards.referredCount}</strong>
          </div>

          {!me?.referredBy ? (
            <form className="row-wrap" onSubmit={applyReferral}>
              <input
                className="input"
                style={{ flex: "1 1 160px" }}
                placeholder="Have a friend's referral code?"
                value={refInput}
                onChange={(e) => setRefInput(e.target.value)}
              />
              <button type="submit" className="btn btn-outline" disabled={busy || !refInput.trim()}>
                Apply Code
              </button>
            </form>
          ) : (
            <div className="alert alert-success text-xs">
              <CheckCircle2 size={15} /> Referral bonus already redeemed on this account.
            </div>
          )}
        </article>
      </div>

      {/* Active Coupons */}
      <section className="stack">
        <div className="row" style={{ gap: "0.5rem" }}>
          <Ticket size={20} className="text-primary" />
          <h2>Available Coupons &amp; Offers</h2>
        </div>
        <div className="grid-auto-cards">
          {coupons.map((c) => (
            <article key={c.id} className="card stack-sm">
              <div className="row-between">
                <span className="order-code-pill" style={{ background: "var(--primary-soft)", color: "var(--primary-dark)", borderColor: "rgba(255,77,21,0.25)" }}>
                  <Tag size={12} style={{ marginRight: 5 }} /> {c.code}
                </span>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => copyText(c.code)}>
                  <Copy size={13} /> Copy
                </button>
              </div>
              <h3 style={{ fontSize: "1.05rem" }}>{c.title}</h3>
              <p className="text-xs text-muted">{c.description}</p>
              <div className="row-wrap">
                <span className="badge badge-neutral">Min ₹{c.minOrder}</span>
                {c.firstOrderOnly && <span className="badge badge-info">1st Order</span>}
                {c.applicableService !== "all" && <span className="badge badge-neutral">{c.applicableService}</span>}
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Loyalty Ledger */}
      <section className="stack">
        <div className="row" style={{ gap: "0.5rem" }}>
          <Sparkles size={20} className="text-primary" />
          <h2>Loyalty Points History</h2>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Activity</th>
                <th>Points</th>
              </tr>
            </thead>
            <tbody>
              {(rewards.transactions || []).length === 0 ? (
                <tr>
                  <td colSpan={3} style={{ textAlign: "center", padding: "2rem" }} className="text-muted">
                    Place an order or apply a referral code to start earning points!
                  </td>
                </tr>
              ) : (
                rewards.transactions.map((tx) => (
                  <tr key={tx.id}>
                    <td className="text-xs text-muted">{formatDateTime(tx.createdAt)}</td>
                    <td className="text-sm font-semibold">{tx.reason}</td>
                    <td className={`font-bold ${tx.delta >= 0 ? "text-success" : "text-danger"}`}>
                      {tx.delta >= 0 ? `+${tx.delta}` : tx.delta} pts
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

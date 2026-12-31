import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Box, Building2, CheckCircle2, MapPin, Send, Star, Store } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { apiRequest } from "../lib/api.js";
import { formatCurrency, formatDateTime } from "../lib/format.js";
import { getDishImage, getStoreImage } from "../lib/media.js";
import ArPreviewModal from "../components/ArPreviewModal.jsx";

export default function BrandStoresPage() {
  const { vendorId } = useParams();
  const { user } = useAuth();
  const { toast } = useToast();

  const [stores, setStores] = useState([]);
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [selectedTags, setSelectedTags] = useState([]);
  const [arOpen, setArOpen] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      if (vendorId) {
        const res = await apiRequest(`/extras/stores/${vendorId}`);
        setDetail(res);
      } else {
        const res = await apiRequest("/extras/stores");
        setStores(res.stores || []);
      }
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setLoading(false);
    }
  }, [vendorId, toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const submitSellerReview = async (e) => {
    e.preventDefault();
    if (!user) return toast("Sign in to rate this store.", "info");
    try {
      await apiRequest(`/extras/stores/${vendorId}/reviews`, {
        method: "POST",
        body: JSON.stringify({ rating, comment, tags: selectedTags }),
      });
      toast("Storefront rating submitted!", "success");
      setComment("");
      setSelectedTags([]);
      loadData();
    } catch (err) {
      toast(err.message, "error");
    }
  };

  if (loading) return <div className="wrap spinner-center"><div className="spinner" /></div>;

  if (!vendorId) {
    return (
      <div className="wrap stack-lg">
        <section className="portal-banner">
          <div>
            <div className="portal-banner-eyebrow"><Store size={13} /> Verified Partner Brands</div>
            <h1>Brand Stores &amp; Ratings</h1>
            <p>Browse official storefront pages, customer seller ratings, branch locations, and active promotions.</p>
          </div>
        </section>

        <div className="grid-auto-kitchens">
          {stores.map((s, idx) => (
            <article key={s.id} className="store-card">
              <div className="store-card-media" style={{ height: 185 }}>
                <img src={getStoreImage(s, idx)} alt={s.name} />
                <span className={`store-media-chip ${s.isOnline ? "open" : ""}`}>{s.isOnline ? "Open" : "Offline"}</span>
                {s.activePromo && <span className="store-media-eta">{s.activePromo}</span>}
              </div>
              <div className="store-card-body">
                <div className="row-between">
                  <div className="row-wrap" style={{ gap: "0.35rem" }}>
                    <h3>{s.name}</h3>
                    {s.kycVerified && <span className="badge badge-success" style={{ fontSize: "0.65rem" }}><CheckCircle2 size={10} /> Verified</span>}
                  </div>
                  <span className="rating-pill"><Star size={11} fill="currentColor" /> {s.rating}</span>
                </div>
                <p className="text-xs text-muted">{s.role === "print_vendor" ? "Document Printing" : "Home Kitchen"} • {s.serviceZone} • {s.completedOrders} orders</p>
                <p className="text-sm text-secondary" style={{ flex: 1 }}>{s.bio || "Trusted local HyperDeliv partner."}</p>
                <div className="row-between">
                  <span className="text-xs text-muted">{s.branchCount > 0 ? `${s.branchCount} branch(es)` : `${s.itemCount} items`}</span>
                  <Link to={`/stores/${s.id}`} className="btn btn-primary btn-sm">Visit Storefront</Link>
                </div>
              </div>
            </article>
          ))}
        </div>
      </div>
    );
  }

  if (!detail?.store) return null;
  const { store, branches, campaigns, reviews, menu } = detail;
  const TAGS = ["Fresh Quality", "Fast Dispatch", "Great Packaging", "Accurate Order", "Fair Pricing"];

  return (
    <div className="wrap stack-xl">
      <div className="row-between">
        <Link to="/stores" className="btn btn-outline btn-sm"><ArrowLeft size={14} /> All Brand Stores</Link>
        {store.role === "print_vendor" && (
          <button type="button" className="btn btn-dark btn-sm" onClick={() => setArOpen(true)}>
            <Box size={14} /> AR Sheet Size Preview
          </button>
        )}
      </div>

      <section className="portal-banner">
        <div className="row" style={{ gap: "1rem", alignItems: "center" }}>
          {store.photoUrl && (
            <img
              src={getStoreImage(store)}
              alt={store.name}
              style={{
                width: 72,
                height: 72,
                borderRadius: 14,
                objectFit: "cover",
                border: "2px solid rgba(255,255,255,0.35)",
                flexShrink: 0,
              }}
            />
          )}
          <div>
            <div className="portal-banner-eyebrow">
              <Store size={13} /> {store.role === "print_vendor" ? "Official Print Storefront" : "Official Kitchen Storefront"}
              {store.kycVerified && " • ✓ KYC VERIFIED"}
            </div>
            <h1>{store.name}</h1>
            <p>{store.bio || "Verified local brand on HyperDeliv."} • {store.serviceZone}</p>
          </div>
        </div>
        <div className="portal-status-pill">
          <Star size={16} fill="#f59e0b" color="#f59e0b" />
          <strong>{store.avgRating} / 5</strong>
          <span className="text-xs text-muted">({store.reviewCount} reviews)</span>
        </div>
      </section>

      {campaigns.length > 0 && (
        <div className="row-wrap" style={{ gap: "0.6rem" }}>
          {campaigns.map((c) => (
            <span key={c.id} className="badge badge-pending" style={{ padding: "0.45rem 0.85rem", fontSize: "0.8rem" }}>
              {c.title} {c.discountPct > 0 ? `• ${c.discountPct}% OFF` : ""}
            </span>
          ))}
        </div>
      )}

      {branches.length > 0 && (
        <section className="card stack-sm">
          <div className="row" style={{ gap: "0.45rem" }}><Building2 size={18} className="text-primary" /><h3>Store Branches ({branches.length})</h3></div>
          <div className="grid-auto-cards">
            {branches.map((b) => (
              <div key={b.id} style={{ padding: "0.75rem", background: "var(--surface-alt)", borderRadius: 10 }}>
                <strong className="text-sm">{b.branchName}</strong>
                <div className="text-xs text-muted"><MapPin size={11} style={{ display: "inline" }} /> {b.address} ({b.zone})</div>
              </div>
            ))}
          </div>
        </section>
      )}

      {store.role === "food_vendor" && menu.length > 0 && (
        <section className="stack">
          <h2>Storefront Catalog ({menu.length})</h2>
          <div className="grid-auto-dishes">
            {menu.map((m) => (
              <Link key={m.id} to={`/food/kitchen/${store.id}/item/${m.id}`} className="menu-photo-card">
                <div className="menu-photo-media">
                  <img src={getDishImage(m)} alt={m.name} />
                  <span className="menu-photo-veg-badge">{m.isVeg ? "● Veg" : "▲ Non-Veg"}</span>
                </div>
                <div className="menu-photo-body">
                  <div className="row-between">
                    <span className="badge badge-neutral">{m.category}</span>
                    <strong className="text-primary">{formatCurrency(m.price)}</strong>
                  </div>
                  <h3 style={{ fontSize: "1rem" }}>{m.name}</h3>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {store.role === "print_vendor" && store.printRates && (
        <div className="card stack-sm">
          <h3>Live Print Rates</h3>
          <div className="grid-3">
            <div className="summary-row"><span>B&amp;W / page</span><strong>{formatCurrency(store.printRates.bwPerPage)}</strong></div>
            <div className="summary-row"><span>Color / page</span><strong>{formatCurrency(store.printRates.colorPerPage)}</strong></div>
            <div className="summary-row"><span>Spiral Binding</span><strong>{formatCurrency(store.printRates.bindingFee)}</strong></div>
          </div>
          <Link to="/print" className="btn btn-primary btn-sm" style={{ alignSelf: "flex-start" }}>Start Print Order →</Link>
        </div>
      )}

      {/* Seller Storefront Ratings & Review Form */}
      <section className="split-layout">
        <div className="card stack">
          <h3>Seller Storefront Ratings</h3>
          <div className="stack-xs">
            {[5, 4, 3, 2, 1].map((st) => {
              const cnt = store.distribution?.[st] || 0;
              const pct = store.reviewCount ? Math.round((cnt / store.reviewCount) * 100) : 0;
              return (
                <div key={st} className="rating-bar-row">
                  <span className="text-xs font-bold" style={{ width: 28 }}>{st}★</span>
                  <div className="rating-bar-track"><div className="rating-bar-fill" style={{ width: `${pct}%` }} /></div>
                  <span className="text-xs text-muted" style={{ width: 24, textAlign: "right" }}>{cnt}</span>
                </div>
              );
            })}
          </div>
          <div className="divider" />
          {reviews.length === 0 ? <p className="text-sm text-muted">No storefront reviews yet — share your experience!</p> : reviews.map((rv) => (
            <div key={rv.id} className="review-card stack-xs">
              <div className="row-between">
                <div><strong className="text-sm">{rv.userName}</strong><div className="text-xs text-muted">{formatDateTime(rv.createdAt)}</div></div>
                <span className="rating-pill"><Star size={10} fill="currentColor" /> {rv.rating}.0</span>
              </div>
              {rv.tags?.length > 0 && <div className="row-wrap" style={{ gap: "0.3rem" }}>{rv.tags.map((t) => <span key={t} className="badge badge-info">{t}</span>)}</div>}
              {rv.comment && <p className="text-sm text-secondary">{rv.comment}</p>}
            </div>
          ))}
        </div>

        <form className="card stack sticky-aside" onSubmit={submitSellerReview}>
          <h3>Rate This Storefront</h3>
          <div className="stars">
            {[1, 2, 3, 4, 5].map((s) => (
              <button key={s} type="button" className={`star-btn ${s <= rating ? "active" : ""}`} onClick={() => setRating(s)}>
                <Star size={26} fill={s <= rating ? "currentColor" : "none"} />
              </button>
            ))}
          </div>
          <div className="row-wrap" style={{ gap: "0.35rem" }}>
            {TAGS.map((tg) => (
              <button
                key={tg}
                type="button"
                className={`pill-btn ${selectedTags.includes(tg) ? "active" : ""}`}
                style={{ padding: "0.25rem 0.6rem", fontSize: "0.74rem" }}
                onClick={() => setSelectedTags((prev) => prev.includes(tg) ? prev.filter((x) => x !== tg) : [...prev, tg])}
              >
                {tg}
              </button>
            ))}
          </div>
          <textarea className="textarea" placeholder="Packaging, speed, accuracy, hygiene..." value={comment} onChange={(e) => setComment(e.target.value)} />
          <button type="submit" className="btn btn-primary"><Send size={14} /> Submit Store Rating</button>
        </form>
      </section>

      <ArPreviewModal isOpen={arOpen} onClose={() => setArOpen(false)} title={store.name} mode="print" subtitle="A4 / A3 Sheet Guide" />
    </div>
  );
}

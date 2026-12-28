import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Box,
  Camera,
  Check,
  Clock,
  HelpCircle,
  Scale,
  Send,
  ShoppingBag,
  Star,
  Store,
  ThumbsUp,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useCompare } from "../context/CompareContext.jsx";
import { useOrderDraft } from "../context/OrderDraftContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { apiRequest } from "../lib/api.js";
import { formatCurrency, formatDateTime } from "../lib/format.js";
import { getDishImage } from "../lib/media.js";
import FavoriteButton from "../components/FavoriteButton.jsx";
import ArPreviewModal from "../components/ArPreviewModal.jsx";

export default function DishDetailPage() {
  const { kitchenId, itemId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { toggleCompare, isCompared } = useCompare();
  const { draft, foodItemCount, addConfiguredDish } = useOrderDraft();
  const { toast } = useToast();
  const photoRef = useRef(null);

  const [item, setItem] = useState(null);
  const [kitchen, setKitchen] = useState(null);
  const [reviews, setReviews] = useState([]);
  const [questions, setQuestions] = useState([]);
  const [newQuestion, setNewQuestion] = useState("");
  const [answerDrafts, setAnswerDrafts] = useState({});
  const [arOpen, setArOpen] = useState(false);
  const [selectedVariantIdx, setSelectedVariantIdx] = useState(0);
  const [selectedAddons, setSelectedAddons] = useState([]);
  const [qty, setQty] = useState(1);
  const [loading, setLoading] = useState(true);

  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [reviewPhotoUrl, setReviewPhotoUrl] = useState("");
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [submittingReview, setSubmittingReview] = useState(false);

  const loadDetail = useCallback(async () => {
    try {
      const [res, qaRes] = await Promise.all([
        apiRequest(`/catalog/items/${itemId}`),
        apiRequest(`/extras/qa/${itemId}`).catch(() => ({ questions: [] })),
      ]);
      setItem(res.item);
      setKitchen(res.kitchen);
      setReviews(res.reviews || []);
      setQuestions(qaRes.questions || []);
    } catch (err) {
      toast(err.message, "error");
      navigate(kitchenId ? `/food/kitchen/${kitchenId}` : "/food", { replace: true });
    } finally {
      setLoading(false);
    }
  }, [itemId, kitchenId, navigate, toast]);

  useEffect(() => {
    setLoading(true);
    setSelectedVariantIdx(0);
    setSelectedAddons([]);
    setQty(1);
    loadDetail();
  }, [loadDetail]);

  // Track Recently Viewed in MySQL when logged in
  useEffect(() => {
    if (!user || !item?.id) return;
    apiRequest("/discovery/recently-viewed", {
      method: "POST",
      body: JSON.stringify({ menuItemId: item.id }),
    }).catch(() => {});
  }, [user, item?.id]);

  if (loading) {
    return (
      <div className="wrap spinner-center">
        <div className="spinner" />
      </div>
    );
  }
  if (!item || !kitchen) return null;

  const variants = item.variants || [];
  const addons = item.addons || [];
  const chosenVariant = variants.length > 0 ? variants[selectedVariantIdx] || variants[0] : null;
  const chosenAddons = addons.filter((a) => selectedAddons.includes(a.name));
  const unitPrice =
    Number(item.price) +
    Number(chosenVariant?.priceDelta || 0) +
    chosenAddons.reduce((sum, a) => sum + Number(a.price || 0), 0);
  const lineTotal = unitPrice * qty;

  const toggleAddon = (name) => {
    setSelectedAddons((prev) =>
      prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name]
    );
  };

  const handleAdd = () => {
    if (!user) {
      toast("Sign in as a customer to add dishes to your cart.", "info");
      navigate("/login");
      return;
    }
    if (user.role !== "customer") {
      toast("Ordering is available on customer accounts.", "info");
      return;
    }
    const switched = foodItemCount > 0 && draft.food.kitchen?.id !== kitchen.id;
    addConfiguredDish(item, kitchen, {
      variant: chosenVariant,
      addons: chosenAddons,
      qty,
    });
    toast(
      switched
        ? `Switched cart to ${kitchen.name} & added ${item.name}`
        : `Added ${qty}× ${item.name} to cart`,
      "success"
    );
  };

  const handleReviewPhoto = async (file) => {
    if (!file) return;
    setUploadingPhoto(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await apiRequest("/uploads/review-image", { method: "POST", body: fd });
      setReviewPhotoUrl(res.image?.url || "");
      toast("Review photo attached!", "success");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSubmitReview = async (e) => {
    e.preventDefault();
    if (!user) {
      toast("Sign in to leave a review.", "info");
      navigate("/login");
      return;
    }
    setSubmittingReview(true);
    try {
      await apiRequest(`/catalog/items/${item.id}/reviews`, {
        method: "POST",
        body: JSON.stringify({ rating, comment, photoUrl: reviewPhotoUrl || null }),
      });
      toast("Thank you for reviewing this dish!", "success");
      setComment("");
      setReviewPhotoUrl("");
      setRating(5);
      loadDetail();
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setSubmittingReview(false);
    }
  };

  return (
    <div className="wrap stack-xl">
      <div className="row-between">
        <Link to={`/food/kitchen/${kitchen.id}`} className="btn btn-outline btn-sm">
          <ArrowLeft size={15} /> {kitchen.name}
        </Link>
        {user?.role === "customer" && foodItemCount > 0 && (
          <Link to="/food/cart" className="btn btn-dark btn-sm">
            <ShoppingBag size={14} /> Open Cart ({foodItemCount})
          </Link>
        )}
      </div>

      <section className="dish-detail-grid">
        <div className="dish-detail-media">
          <img src={getDishImage(item)} alt={item.name} />
          <FavoriteButton
            entityType="dish"
            entityId={item.id}
            label={item.name}
            floating
          />
          <span className="menu-photo-veg-badge">
            {item.isVeg ? "● Veg" : "▲ Non-Veg"}
          </span>
        </div>

        <div className="card stack-lg">
          <div className="stack-xs">
            <div className="row-wrap" style={{ gap: "0.45rem" }}>
              <span className="badge badge-neutral">{item.category}</span>
              <span className="rating-pill">
                <Star size={11} fill="currentColor" /> {item.avgRating || "New"} ({item.reviewCount})
              </span>
              <span className="badge badge-info">
                <Clock size={11} /> ~{item.etaMinutes || 28} min
              </span>
            </div>
            <h1 style={{ fontSize: "clamp(1.65rem, 2.8vw, 2.25rem)" }}>{item.name}</h1>
            <Link to={`/stores/${kitchen.id}`} className="row text-sm text-muted" style={{ gap: "0.4rem" }}>
              <Store size={14} className="text-primary" /> {kitchen.name} • {kitchen.isOnline ? "Open Now" : "Closed"} (Visit Brand Store →)
            </Link>
            <div className="row-wrap" style={{ gap: "0.45rem", marginTop: "0.35rem" }}>
              <button type="button" className="btn btn-dark btn-sm" onClick={() => setArOpen(true)}>
                <Box size={14} /> Virtual / AR Table Preview
              </button>
              <button
                type="button"
                className={`btn btn-sm ${isCompared(item.id) ? "btn-primary" : "btn-outline"}`}
                onClick={() => {
                  const r = toggleCompare(item);
                  if (r.full) toast("Compare limit reached (max 4 dishes).", "info");
                  else toast(r.added ? `Added ${item.name} to Compare` : `Removed from Compare`, "info");
                }}
              >
                <Scale size={14} /> {isCompared(item.id) ? "Comparing ✓" : "Compare Dish"}
              </button>
            </div>
            {item.description && (
              <p className="text-sm text-secondary" style={{ marginTop: "0.35rem", lineHeight: 1.6 }}>
                {item.description}
              </p>
            )}
          </div>

          <div className="row-between" style={{ padding: "0.85rem 1rem", borderRadius: "var(--radius-sm)", background: "var(--surface-alt)" }}>
            <span className="text-sm font-semibold text-secondary">Base price</span>
            <strong className="text-primary" style={{ fontSize: "1.35rem", fontVariantNumeric: "tabular-nums" }}>
              {formatCurrency(item.price)}
            </strong>
          </div>

          {variants.length > 0 && (
            <div className="stack-sm">
              <div className="row-between">
                <h3>Choose Portion / Variant</h3>
                <span className="badge badge-neutral">Required</span>
              </div>
              <div className="stack-xs">
                {variants.map((v, idx) => (
                  <button
                    key={v.name}
                    type="button"
                    className={`option-row ${selectedVariantIdx === idx ? "selected" : ""}`}
                    onClick={() => setSelectedVariantIdx(idx)}
                  >
                    <span className="row" style={{ gap: "0.6rem" }}>
                      <span className={`option-radio ${selectedVariantIdx === idx ? "checked" : ""}`} />
                      <span className="text-sm font-semibold">{v.name}</span>
                    </span>
                    <span className="text-sm font-bold" style={{ fontVariantNumeric: "tabular-nums" }}>
                      {Number(v.priceDelta) > 0 ? `+${formatCurrency(v.priceDelta)}` : "Included"}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {addons.length > 0 && (
            <div className="stack-sm">
              <div className="row-between">
                <h3>Optional Add-ons</h3>
                <span className="text-xs text-muted">{selectedAddons.length} selected</span>
              </div>
              <div className="stack-xs">
                {addons.map((a) => {
                  const checked = selectedAddons.includes(a.name);
                  return (
                    <button
                      key={a.name}
                      type="button"
                      className={`option-row ${checked ? "selected" : ""}`}
                      onClick={() => toggleAddon(a.name)}
                    >
                      <span className="row" style={{ gap: "0.6rem" }}>
                        <span className={`option-check ${checked ? "checked" : ""}`}>
                          {checked && <Check size={12} />}
                        </span>
                        <span className="text-sm font-semibold">{a.name}</span>
                      </span>
                      <span className="text-sm font-bold" style={{ fontVariantNumeric: "tabular-nums" }}>
                        +{formatCurrency(a.price)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="row-wrap" style={{ gap: "0.85rem", paddingTop: "0.35rem" }}>
            <div className="qty-control" style={{ height: 48 }}>
              <button type="button" style={{ width: 42, height: "100%" }} onClick={() => setQty((q) => Math.max(1, q - 1))}>−</button>
              <span style={{ minWidth: 34 }}>{qty}</span>
              <button type="button" style={{ width: 42, height: "100%" }} onClick={() => setQty((q) => Math.min(25, q + 1))}>+</button>
            </div>
            <button type="button" className="btn btn-primary btn-lg" style={{ flex: 1 }} onClick={handleAdd}>
              <ShoppingBag size={17} /> Add to Cart • {formatCurrency(lineTotal)}
            </button>
          </div>
        </div>
      </section>

      {/* Ratings, Distribution, Review Form & Photo Gallery */}
      <section className="split-layout">
        <div className="card stack-lg">
          <div className="row-between">
            <div>
              <h2>Reviews ({item.reviewCount})</h2>
              <p className="text-sm text-muted">Verified customer impressions and real dish photos.</p>
            </div>
            <span className="rating-pill" style={{ fontSize: "1rem", padding: "0.35rem 0.75rem" }}>
              <Star size={14} fill="currentColor" /> {item.avgRating || "0.0"}
            </span>
          </div>

          <div className="stack-xs">
            {[5, 4, 3, 2, 1].map((star) => {
              const count = item.distribution?.[star] || 0;
              const pct = item.reviewCount > 0 ? Math.round((count / item.reviewCount) * 100) : 0;
              return (
                <div key={star} className="rating-bar-row">
                  <span className="text-xs font-bold" style={{ width: 28 }}>{star}★</span>
                  <div className="rating-bar-track">
                    <div className="rating-bar-fill" style={{ width: `${pct}%` }} />
                  </div>
                  <span className="text-xs text-muted" style={{ width: 28, textAlign: "right" }}>{count}</span>
                </div>
              );
            })}
          </div>

          <div className="divider" />

          {reviews.length === 0 ? (
            <div className="empty-state" style={{ padding: "2rem 1rem" }}>
              <Star size={32} />
              <p className="text-sm">No reviews yet. Be the first to review {item.name}!</p>
            </div>
          ) : (
            <div className="stack">
              {reviews.map((rv) => (
                <article key={rv.id} className="review-card stack-xs">
                  <div className="row-between">
                    <div className="row" style={{ gap: "0.55rem" }}>
                      <span className="avatar" style={{ width: 30, height: 30, fontSize: "0.78rem" }}>
                        {(rv.userName || "U").charAt(0).toUpperCase()}
                      </span>
                      <div>
                        <div className="text-sm font-bold">{rv.userName}</div>
                        <div className="text-xs text-muted">{formatDateTime(rv.createdAt)}</div>
                      </div>
                    </div>
                    <span className="rating-pill">
                      <Star size={11} fill="currentColor" /> {rv.rating}.0
                    </span>
                  </div>
                  {rv.comment && <p className="text-sm text-secondary">{rv.comment}</p>}
                  {rv.photoUrl && (
                    <img
                      src={getDishImage({ imageUrl: rv.photoUrl })}
                      alt={`Review photo by ${rv.userName}`}
                      className="review-photo-thumb"
                    />
                  )}
                </article>
              ))}
            </div>
          )}
        </div>

        <aside className="card stack sticky-aside">
          <h3>Write a Review</h3>
          <form className="stack" onSubmit={handleSubmitReview}>
            <div className="stars">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  className={`star-btn ${star <= rating ? "active" : ""}`}
                  onClick={() => setRating(star)}
                  aria-label={`Rate ${star} stars`}
                >
                  <Star size={28} fill={star <= rating ? "currentColor" : "none"} />
                </button>
              ))}
            </div>
            <textarea
              className="textarea"
              placeholder="How was the taste, freshness, portion size, and packaging?"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
            />

            <input
              ref={photoRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              style={{ display: "none" }}
              onChange={(e) => handleReviewPhoto(e.target.files?.[0])}
            />
            {reviewPhotoUrl ? (
              <div style={{ position: "relative", display: "inline-block", alignSelf: "flex-start" }}>
                <img
                  src={getDishImage({ imageUrl: reviewPhotoUrl })}
                  alt="Attached review preview"
                  className="review-photo-thumb"
                />
                <button
                  type="button"
                  className="icon-btn"
                  style={{ position: "absolute", top: 6, right: 6, width: 28, height: 28 }}
                  onClick={() => setReviewPhotoUrl("")}
                  aria-label="Remove review photo"
                >
                  <X size={13} />
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn btn-outline btn-sm"
                style={{ alignSelf: "flex-start" }}
                disabled={uploadingPhoto}
                onClick={() => photoRef.current?.click()}
              >
                <Camera size={14} /> {uploadingPhoto ? "Uploading..." : "Attach Photo (optional)"}
              </button>
            )}

            <button type="submit" className="btn btn-primary btn-block" disabled={submittingReview || uploadingPhoto}>
              <Send size={15} /> {submittingReview ? "Posting..." : "Submit Review"}
            </button>
          </form>
        </aside>
      </section>

      {/* Product Q&A Section */}
      <section className="card stack-lg">
        <div className="row-between" style={{ flexWrap: "wrap", gap: "0.5rem" }}>
          <div className="row" style={{ gap: "0.5rem" }}>
            <HelpCircle size={20} className="text-primary" />
            <h2>Questions &amp; Answers ({questions.length})</h2>
          </div>
          <span className="text-xs text-muted">Ask about ingredients, allergens, spice level, or portion size.</span>
        </div>

        <form
          className="row-wrap"
          style={{ gap: "0.5rem" }}
          onSubmit={async (e) => {
            e.preventDefault();
            if (!user) return navigate("/login");
            if (newQuestion.trim().length < 5) return toast("Write a clear question (5+ chars).", "error");
            try {
              await apiRequest(`/extras/qa/${item.id}`, {
                method: "POST",
                body: JSON.stringify({ question: newQuestion.trim() }),
              });
              setNewQuestion("");
              toast("Question posted! The kitchen has been notified.", "success");
              loadDetail();
            } catch (err) {
              toast(err.message, "error");
            }
          }}
        >
          <input
            className="input"
            style={{ flex: "1 1 260px" }}
            placeholder={`Ask a question about ${item.name}...`}
            value={newQuestion}
            onChange={(e) => setNewQuestion(e.target.value)}
          />
          <button type="submit" className="btn btn-primary">Ask Question</button>
        </form>

        {questions.length === 0 ? (
          <p className="text-sm text-muted">No questions yet — be the first to ask!</p>
        ) : (
          <div className="stack-sm">
            {questions.map((qa) => (
              <article key={qa.id} className="review-card stack-xs">
                <div className="row-between" style={{ gap: "0.5rem", flexWrap: "wrap" }}>
                  <strong className="text-sm">Q: {qa.question}</strong>
                  <span className="text-xs text-muted">{qa.askerName} • {formatDateTime(qa.createdAt)}</span>
                </div>
                {qa.answer ? (
                  <div className="stack-xs" style={{ paddingLeft: "0.75rem", borderLeft: "3px solid var(--primary)" }}>
                    <p className="text-sm text-secondary"><strong>A:</strong> {qa.answer}</p>
                    <div className="row-wrap" style={{ gap: "0.45rem" }}>
                      <span className={`badge ${qa.answeredRole === "seller" ? "badge-success" : "badge-neutral"}`} style={{ fontSize: "0.66rem" }}>
                        {qa.answeredRole === "seller" ? "✓ Verified Kitchen" : qa.answeredRole === "admin" ? "HyperDeliv Team" : "Community"} • {qa.answeredByName}
                      </span>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ padding: "0.1rem 0.45rem", fontSize: "0.72rem" }}
                        onClick={async () => {
                          if (!user) return navigate("/login");
                          await apiRequest(`/extras/qa/${qa.id}/helpful`, { method: "POST" });
                          loadDetail();
                        }}
                      >
                        <ThumbsUp size={12} /> Helpful ({qa.helpfulCount})
                      </button>
                    </div>
                  </div>
                ) : user && (
                  <form
                    className="row"
                    style={{ gap: "0.45rem", marginTop: "0.25rem" }}
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const ans = String(answerDrafts[qa.id] || "").trim();
                      if (!ans) return;
                      await apiRequest(`/extras/qa/${qa.id}/answer`, { method: "PATCH", body: JSON.stringify({ answer: ans }) });
                      toast("Answer posted!", "success");
                      setAnswerDrafts((p) => ({ ...p, [qa.id]: "" }));
                      loadDetail();
                    }}
                  >
                    <input
                      className="input"
                      style={{ padding: "0.35rem 0.65rem", fontSize: "0.82rem" }}
                      placeholder="Write an answer..."
                      value={answerDrafts[qa.id] || ""}
                      onChange={(e) => setAnswerDrafts((p) => ({ ...p, [qa.id]: e.target.value }))}
                    />
                    <button type="submit" className="btn btn-outline btn-sm">Reply</button>
                  </form>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      <ArPreviewModal
        isOpen={arOpen}
        onClose={() => setArOpen(false)}
        title={item.name}
        subtitle={`${kitchen.name} • ${formatCurrency(item.price)}`}
        imageUrl={getDishImage(item)}
        mode="dish"
      />
    </div>
  );
}

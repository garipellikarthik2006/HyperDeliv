import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, Clock, Scale, ShoppingBag, Star } from "lucide-react";
import { useCompare } from "../context/CompareContext.jsx";
import { useOrderDraft } from "../context/OrderDraftContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { apiRequest } from "../lib/api.js";
import { formatCurrency } from "../lib/format.js";
import { getDishImage, getKitchenImage } from "../lib/media.js";
import StepIndicator from "../components/StepIndicator.jsx";
import FavoriteButton from "../components/FavoriteButton.jsx";

const FOOD_STEPS = ["Kitchen", "Menu", "Cart", "Delivery", "Payment"];

export default function FoodMenuPage() {
  const { kitchenId } = useParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { toggleCompare, isCompared } = useCompare();
  const { draft, foodItemCount, foodSubtotal, adjustFoodQty, getItemQty } = useOrderDraft();

  const [kitchen, setKitchen] = useState(null);
  const [vegOnly, setVegOnly] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState("All");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest("/catalog/kitchens")
      .then((data) => {
        const found = (data.kitchens || []).find((k) => String(k.id) === String(kitchenId));
        if (!found) {
          toast("Kitchen not found.", "error");
          navigate("/food", { replace: true });
          return;
        }
        setKitchen(found);
      })
      .catch((err) => toast(err.message, "error"))
      .finally(() => setLoading(false));
  }, [kitchenId, navigate, toast]);

  if (loading) {
    return (
      <div className="wrap spinner-center">
        <div className="spinner" />
      </div>
    );
  }
  if (!kitchen) return null;

  const categories = ["All", ...Array.from(new Set(kitchen.menu.map((m) => m.category)))];
  const filteredMenu = kitchen.menu.filter((item) => {
    if (vegOnly && !item.isVeg) return false;
    if (categoryFilter !== "All" && item.category !== categoryFilter) return false;
    return true;
  });

  return (
    <div className="wrap stack-lg">
      <div className="kitchen-cover">
        <img src={getKitchenImage(kitchen.name, 0, kitchen.photoUrl)} alt={kitchen.name} />
        <div className="kitchen-cover-overlay" />
        <div className="kitchen-cover-content">
          <div className="stack-xs">
            <button
              type="button"
              className="btn btn-sm"
              style={{ alignSelf: "flex-start", background: "rgba(255,255,255,0.18)", color: "#fff" }}
              onClick={() => navigate("/food")}
            >
              <ArrowLeft size={14} /> All Kitchens
            </button>
            <h1 style={{ fontSize: "clamp(1.6rem, 3vw, 2.3rem)" }}>{kitchen.name}</h1>
            <p className="text-sm" style={{ color: "rgba(248,250,252,0.85)" }}>{kitchen.bio}</p>
          </div>
          <div className="row-wrap">
            <span className="rating-pill"><Star size={12} fill="currentColor" /> 4.8</span>
            <span className="badge" style={{ background: "rgba(255,255,255,0.92)", color: "#111318" }}>
              <Clock size={12} /> 25–30 min
            </span>
            <Link to={`/stores/${kitchen.id}`} className="btn btn-sm" style={{ background: "rgba(255,255,255,0.92)", color: "#111318" }}>
              Brand Storefront →
            </Link>
          </div>
        </div>
      </div>

      <StepIndicator steps={FOOD_STEPS} currentStep={2} />

      {foodItemCount > 0 && draft.food.kitchen?.id !== kitchen.id && (
        <div className="alert alert-info row-between" style={{ flexWrap: "wrap", gap: "0.75rem" }}>
          <span className="text-sm">
            Unified Cart active: you have <strong>{foodItemCount}</strong>{" "}
            {foodItemCount === 1 ? "item" : "items"} in your cart already. Dishes from{" "}
            <strong>{kitchen.name}</strong> will be combined in the same checkout!
          </span>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => navigate("/food/cart")}>
            View Unified Cart
          </button>
        </div>
      )}

      <div className="row-between">
        <div className="pill-group">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              className={`pill-btn ${categoryFilter === cat ? "active" : ""}`}
              onClick={() => setCategoryFilter(cat)}
            >
              {cat}
            </button>
          ))}
        </div>
        <label className="checkbox-row">
          <input type="checkbox" checked={vegOnly} onChange={(e) => setVegOnly(e.target.checked)} />
          <span className="font-semibold">Veg Only</span>
        </label>
      </div>

      {filteredMenu.length === 0 ? (
        <div className="card empty-state">No dishes match your filter.</div>
      ) : (
        <div className="grid-auto-kitchens">
          {filteredMenu.map((item, idx) => {
            const qty = getItemQty(item.id, kitchen.id);
            const hasCustom = (item.variants?.length || 0) > 0 || (item.addons?.length || 0) > 0;
            return (
              <div key={item.id} className="dish-card" style={{ position: "relative" }}>
                <div className="stack-xs">
                  <div className="row-wrap">
                    <span className={`badge ${item.isVeg ? "badge-veg" : "badge-nonveg"}`}>
                      {item.isVeg ? "● Veg" : "▲ Non-Veg"}
                    </span>
                    <span className="badge badge-neutral">{item.category}</span>
                    {item.reviewCount > 0 && (
                      <span className="rating-pill">
                        <Star size={10} fill="currentColor" /> {item.avgRating}
                      </span>
                    )}
                  </div>
                  <Link to={`/food/kitchen/${kitchen.id}/item/${item.id}`}>
                    <h3 style={{ fontSize: "1.06rem" }}>{item.name}</h3>
                  </Link>
                  <div className="font-bold" style={{ fontSize: "1.02rem" }}>{formatCurrency(item.price)}</div>
                  {item.description && <p className="text-xs text-muted">{item.description}</p>}
                  <div className="row-wrap" style={{ gap: "0.55rem", marginTop: "0.2rem" }}>
                    <Link
                      to={`/food/kitchen/${kitchen.id}/item/${item.id}`}
                      className="text-xs font-bold text-primary"
                    >
                      {hasCustom ? "Customize & Reviews →" : "Details & Q&A →"}
                    </Link>
                    <button
                      type="button"
                      className={`pill-btn ${isCompared(item.id) ? "active" : ""}`}
                      style={{ padding: "0.15rem 0.5rem", fontSize: "0.68rem" }}
                      onClick={() => {
                        const r = toggleCompare(item);
                        if (r.full) toast("Compare limit reached (max 4).", "info");
                      }}
                    >
                      <Scale size={10} /> {isCompared(item.id) ? "Compared" : "Compare"}
                    </button>
                  </div>
                </div>

                <div className="dish-thumb-wrap">
                  <FavoriteButton entityType="dish" entityId={item.id} label={item.name} floating />
                  <Link to={`/food/kitchen/${kitchen.id}/item/${item.id}`} style={{ display: "block", width: "100%", height: "100%" }}>
                    <img src={getDishImage(item, idx)} alt={item.name} />
                  </Link>
                  <div className="dish-add-float">
                    {qty === 0 ? (
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ background: "#fff", color: "#0c9a63", borderColor: "#0c9a63", boxShadow: "0 4px 12px rgba(0,0,0,0.14)", minWidth: 88 }}
                        onClick={() => adjustFoodQty(item, 1, kitchen)}
                      >
                        ADD +
                      </button>
                    ) : (
                      <div className="qty-control" style={{ boxShadow: "0 4px 12px rgba(0,0,0,0.14)" }}>
                        <button type="button" onClick={() => adjustFoodQty(item, -1, kitchen)}>−</button>
                        <span>{qty}</span>
                        <button type="button" onClick={() => adjustFoodQty(item, 1, kitchen)}>+</button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {foodItemCount > 0 && (
        <div className="bottom-action-bar">
          <div className="row">
            <ShoppingBag size={20} />
            <div>
              <div className="font-bold">
                {foodItemCount} {foodItemCount === 1 ? "item" : "items"} • {formatCurrency(foodSubtotal)}
              </div>
              <div className="text-xs" style={{ opacity: 0.9 }}>
                From {draft.food.kitchen?.name} • Ready for checkout
              </div>
            </div>
          </div>
          <button
            type="button"
            className="btn"
            style={{ background: "#fff", color: "#0c9a63" }}
            onClick={() => navigate("/food/cart")}
          >
            View Cart <ArrowRight size={16} />
          </button>
        </div>
      )}
    </div>
  );
}

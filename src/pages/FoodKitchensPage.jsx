import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, Clock, ShoppingBag, Star, Store } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useOrderDraft } from "../context/OrderDraftContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { apiRequest } from "../lib/api.js";
import { getKitchenImage } from "../lib/media.js";
import StepIndicator from "../components/StepIndicator.jsx";
import FavoriteButton from "../components/FavoriteButton.jsx";

const FOOD_STEPS = ["Kitchen", "Menu", "Cart", "Delivery", "Payment"];

export default function FoodKitchensPage() {
  const { settings } = useAuth();
  const { foodItemCount } = useOrderDraft();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [kitchens, setKitchens] = useState([]);
  const [sponsoredByVendor, setSponsoredByVendor] = useState({});
  const [filterOpen, setFilterOpen] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      apiRequest("/catalog/kitchens"),
      apiRequest("/business/sponsored").catch(() => ({ campaigns: [] })),
    ])
      .then(([data, sp]) => {
        setKitchens(data.kitchens || []);
        const map = {};
        for (const c of sp.campaigns || []) {
          if (!map[c.vendorId]) map[c.vendorId] = c;
        }
        setSponsoredByVendor(map);
      })
      .catch((err) => toast(err.message, "error"))
      .finally(() => setLoading(false));
  }, [toast]);

  const displayed = kitchens.filter((k) => (!filterOpen ? true : k.isOnline));

  if (loading) {
    return (
      <div className="wrap spinner-center">
        <div className="spinner" />
        <span>Finding kitchens near you...</span>
      </div>
    );
  }

  return (
    <div className="wrap stack-lg">
      <div className="page-header">
        <div>
          <h1 className="page-title">Local Home Kitchens</h1>
          <p className="page-subtitle">Pick a kitchen to explore freshly cooked dishes.</p>
        </div>
        <div className="row-wrap">
          <button
            type="button"
            className={`pill-btn ${filterOpen ? "active" : ""}`}
            onClick={() => setFilterOpen((f) => !f)}
          >
            Open Now Only
          </button>
          {foodItemCount > 0 && (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => navigate("/food/cart")}>
              <ShoppingBag size={15} /> View Cart ({foodItemCount})
            </button>
          )}
        </div>
      </div>

      <StepIndicator steps={FOOD_STEPS} currentStep={1} />

      {settings && !settings.serviceFoodEnabled && (
        <div className="alert alert-warning">
          Food delivery is temporarily paused by the administrator.
        </div>
      )}

      {displayed.length === 0 ? (
        <div className="card empty-state">
          <Store size={40} />
          <p className="font-semibold">No matching kitchens found.</p>
        </div>
      ) : (
        <div className="grid-auto-kitchens">
          {displayed.map((kitchen, idx) => (
            <article key={kitchen.id} className="store-card" style={{ position: "relative" }}>
              <FavoriteButton entityType="kitchen" entityId={kitchen.id} label={kitchen.name} floating />
              <div className="store-card-media" style={{ height: 220 }}>
                <img src={getKitchenImage(kitchen.name, idx, kitchen.photoUrl)} alt={kitchen.name} />
                <span className={`store-media-chip ${kitchen.isOnline ? "open" : ""}`} style={{ right: 54 }}>
                  {kitchen.isOnline ? "Accepting Orders" : "Offline"}
                </span>
                <span className="store-media-eta">
                  <Clock size={12} style={{ display: "inline", marginRight: 4 }} />
                  ~{kitchen.etaMinutes || 28} min • ₹20 delivery
                </span>
              </div>
              <div className="store-card-body">
                <div className="row-between">
                  <div className="row-wrap" style={{ gap: "0.4rem" }}>
                    <h2 style={{ fontSize: "1.28rem" }}>{kitchen.name}</h2>
                    {sponsoredByVendor[kitchen.id] && (
                      <span className="badge badge-pending" style={{ fontSize: "0.66rem" }}>
                        {sponsoredByVendor[kitchen.id].campaignType === "sponsored" ? "Ad • Sponsored" : sponsoredByVendor[kitchen.id].title}
                      </span>
                    )}
                  </div>
                  <span className="rating-pill">
                    <Star size={12} fill="currentColor" /> {kitchen.avgRating || "4.7"}
                  </span>
                </div>
                <p className="text-sm text-secondary" style={{ flex: 1 }}>
                  {kitchen.bio || "Fresh homemade meals prepared daily."}
                </p>
                <div className="row-between" style={{ paddingTop: "0.45rem" }}>
                  <span className="text-xs font-semibold text-muted">
                    {kitchen.menu.length} items on menu
                  </span>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={settings && !settings.serviceFoodEnabled}
                    onClick={() => navigate(`/food/kitchen/${kitchen.id}`)}
                  >
                    Explore Menu <ArrowRight size={15} />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

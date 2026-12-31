import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  Clock,
  Printer,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Star,
  Store,
} from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useOrderDraft } from "../context/OrderDraftContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { apiRequest } from "../lib/api.js";
import { formatCurrency, formatRole } from "../lib/format.js";
import { getDishImage, getKitchenImage, getPrintShopImage, MEDIA } from "../lib/media.js";
import FavoriteButton from "../components/FavoriteButton.jsx";

export default function SearchPage() {
  const [searchParams] = useSearchParams();
  const q = (searchParams.get("q") || "").trim();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { adjustFoodQty, updatePrint } = useOrderDraft();
  const { toast } = useToast();
  const isGuest = !user;
  const isCustomer = user?.role === "customer";

  const [type, setType] = useState("all");
  const [vegOnly, setVegOnly] = useState(false);
  const [openNow, setOpenNow] = useState(false);
  const [category, setCategory] = useState("All");
  const [maxPrice, setMaxPrice] = useState("");
  const [minRating, setMinRating] = useState(0);
  const [sort, setSort] = useState("relevance");

  const [results, setResults] = useState({
    dishes: [],
    kitchens: [],
    printShops: [],
    categories: [],
    usedFuzzy: false,
  });
  const [loading, setLoading] = useState(true);

  const runSearch = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        q,
        type,
        vegOnly: String(vegOnly),
        openNow: String(openNow),
        category,
        maxPrice,
        minRating: String(minRating),
        sort,
      });
      const data = await apiRequest(`/catalog/search?${qs.toString()}`);
      setResults({
        dishes: data.dishes || [],
        kitchens: data.kitchens || [],
        printShops: data.printShops || [],
        categories: data.categories || [],
        usedFuzzy: Boolean(data.usedFuzzy),
      });
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setLoading(false);
    }
  }, [q, type, vegOnly, openNow, category, maxPrice, minRating, sort, toast]);

  useEffect(() => {
    runSearch();
  }, [runSearch]);

  const clearFilters = () => {
    setType("all");
    setVegOnly(false);
    setOpenNow(false);
    setCategory("All");
    setMaxPrice("");
    setMinRating(0);
    setSort("relevance");
  };

  const hasFilters =
    type !== "all" || vegOnly || openNow || category !== "All" || Boolean(maxPrice) || minRating > 0 || sort !== "relevance";

  const quickAdd = (e, dish) => {
    e.preventDefault();
    e.stopPropagation();
    if (isGuest) {
      toast("Sign in as a customer to add dishes to your cart.", "info");
      navigate("/login");
      return;
    }
    if (!isCustomer) {
      toast(`Signed in as ${formatRole(user.role)}. Ordering is available on customer accounts.`, "info");
      return;
    }
    adjustFoodQty(dish, 1, dish.kitchen);
    toast(`Added ${dish.name} to cart`, "success");
  };

  const totalCount =
    results.dishes.length + results.kitchens.length + results.printShops.length;

  return (
    <div className="wrap stack-lg">
      <div className="page-header">
        <div>
          <h1 className="page-title">{q ? `Results for “${q}”` : "Explore Everything"}</h1>
          <p className="page-subtitle">
            {results.dishes.length} dishes • {results.kitchens.length} kitchens • {results.printShops.length} print shops
          </p>
        </div>
        {isCustomer ? (
          <Link to="/food/cart" className="btn btn-primary btn-sm">
            Open Cart <ArrowRight size={14} />
          </Link>
        ) : isGuest ? (
          <Link to="/login" className="btn btn-primary btn-sm">
            Sign In <ArrowRight size={14} />
          </Link>
        ) : (
          <span className="badge badge-neutral">Viewing as {formatRole(user.role)}</span>
        )}
      </div>

      {/* Advanced Filter & Sort Toolbar */}
      <div className="card filter-toolbar stack-sm">
        <div className="row-between" style={{ gap: "0.75rem" }}>
          <div className="row-wrap" style={{ gap: "0.45rem" }}>
            <span className="row text-xs font-bold text-muted" style={{ gap: "0.35rem", marginRight: "0.25rem" }}>
              <SlidersHorizontal size={14} /> Filter:
            </span>
            {[
              ["all", "All"],
              ["dishes", "Dishes"],
              ["kitchens", "Kitchens"],
              ["print_shops", "Print Shops"],
            ].map(([val, label]) => (
              <button
                key={val}
                type="button"
                className={`pill-btn ${type === val ? "active" : ""}`}
                onClick={() => setType(val)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="row-wrap" style={{ gap: "0.5rem" }}>
            <label className="text-xs font-bold text-muted" htmlFor="search-sort">Sort by:</label>
            <select
              id="search-sort"
              className="select"
              style={{ width: "auto", padding: "0.42rem 0.7rem", fontSize: "0.84rem" }}
              value={sort}
              onChange={(e) => setSort(e.target.value)}
            >
              <option value="relevance">Relevance</option>
              <option value="rating_desc">Rating: High to Low</option>
              <option value="price_asc">Price: Low to High</option>
              <option value="price_desc">Price: High to Low</option>
              <option value="eta_asc">Fastest ETA</option>
            </select>
          </div>
        </div>

        <div className="row-wrap" style={{ gap: "0.55rem", paddingTop: "0.35rem", borderTop: "1px dashed var(--border)" }}>
          <button
            type="button"
            className={`pill-btn ${vegOnly ? "active" : ""}`}
            onClick={() => setVegOnly((v) => !v)}
          >
            ● Veg Only
          </button>
          <button
            type="button"
            className={`pill-btn ${openNow ? "active" : ""}`}
            onClick={() => setOpenNow((v) => !v)}
          >
            Open Now
          </button>
          <button
            type="button"
            className={`pill-btn ${minRating >= 4 ? "active" : ""}`}
            onClick={() => setMinRating((r) => (r >= 4 ? 0 : 4))}
          >
            ★ 4.0+ Rated
          </button>
          <select
            className="select"
            aria-label="Filter by category"
            style={{ width: "auto", padding: "0.38rem 0.7rem", fontSize: "0.82rem" }}
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="All">Category: All</option>
            {results.categories.map((cat) => (
              <option key={cat} value={cat}>{cat}</option>
            ))}
          </select>
          <input
            type="number"
            min={0}
            className="input"
            aria-label="Max price"
            placeholder="Max ₹"
            style={{ width: 98, padding: "0.38rem 0.65rem", fontSize: "0.82rem" }}
            value={maxPrice}
            onChange={(e) => setMaxPrice(e.target.value)}
          />
          {hasFilters && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={clearFilters}>
              <RotateCcw size={13} /> Clear Filters
            </button>
          )}
        </div>
      </div>

      {results.usedFuzzy && q && (
        <div className="alert alert-info text-xs">
          <Sparkles size={15} style={{ flexShrink: 0 }} />
          <span>No exact match — showing closest typo-tolerant results for <strong>“{q}”</strong></span>
        </div>
      )}

      {loading ? (
        <div className="spinner-center">
          <div className="spinner" />
        </div>
      ) : totalCount === 0 ? (
        <div className="card empty-state">
          <Search size={42} />
          <h3>No matches found{q ? ` for “${q}”` : ""}</h3>
          <p className="text-sm">Try relaxing your filters or searching for biryani, thali, print, or poha.</p>
          <button type="button" className="btn btn-primary btn-sm" onClick={clearFilters}>
            Clear Filters
          </button>
        </div>
      ) : (
        <div className="stack-xl">
          {results.dishes.length > 0 && (
            <section className="stack">
              <h2>Dishes ({results.dishes.length})</h2>
              <div className="grid-auto-dishes">
                {results.dishes.map((dish, idx) => (
                  <div
                    key={`${dish.kitchen.id}-${dish.id}`}
                    className="product-tile"
                    style={{ position: "relative", cursor: "pointer" }}
                    onClick={() => navigate(`/food/kitchen/${dish.kitchen.id}/item/${dish.id}`)}
                  >
                    <FavoriteButton entityType="dish" entityId={dish.id} label={dish.name} floating />
                    <img src={getDishImage(dish, idx)} alt={dish.name} />
                    <div className="product-tile-body">
                      <div className="row-between">
                        <span className={`badge ${dish.isVeg ? "badge-veg" : "badge-nonveg"}`}>
                          {dish.isVeg ? "Veg" : "Non-Veg"}
                        </span>
                        {dish.reviewCount > 0 && (
                          <span className="rating-pill"><Star size={10} fill="currentColor" /> {dish.avgRating}</span>
                        )}
                      </div>
                      <strong className="text-sm">{dish.name}</strong>
                      <span className="text-xs text-muted">
                        {dish.kitchen.name} • <Clock size={10} style={{ display: "inline" }} /> ~{dish.etaMinutes}m
                      </span>
                      <div className="row-between" style={{ marginTop: "auto", paddingTop: "0.4rem" }}>
                        <strong className="text-primary">{formatCurrency(dish.price)}</strong>
                        {isCustomer ? (
                          <button type="button" className="btn btn-outline btn-sm" onClick={(e) => quickAdd(e, dish)}>
                            + Add
                          </button>
                        ) : isGuest ? (
                          <Link to="/login" className="btn btn-outline btn-sm" onClick={(e) => e.stopPropagation()}>
                            Sign In
                          </Link>
                        ) : null}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {results.kitchens.length > 0 && (
            <section className="stack">
              <h2>Local Kitchens ({results.kitchens.length})</h2>
              <div className="grid-auto-kitchens">
                {results.kitchens.map((k, idx) => (
                  <div key={k.id} className="store-card" style={{ position: "relative" }}>
                    <FavoriteButton entityType="kitchen" entityId={k.id} label={k.name} floating />
                    <div className="store-card-media">
                      <img src={getKitchenImage(k.name, idx, k.photoUrl)} alt={k.name} />
                      <span className={`store-media-chip ${k.isOnline ? "open" : ""}`} style={{ right: 54 }}>
                        {k.isOnline ? "Open Now" : "Closed"}
                      </span>
                      <span className="store-media-eta">~{k.etaMinutes} min</span>
                    </div>
                    <div className="store-card-body">
                      <div className="row-between">
                        <strong>{k.name}</strong>
                        <span className="rating-pill"><Star size={11} fill="currentColor" /> {k.avgRating}</span>
                      </div>
                      <p className="text-xs text-muted">{k.bio}</p>
                      {isCustomer ? (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          style={{ marginTop: "auto" }}
                          onClick={() => navigate(`/food/kitchen/${k.id}`)}
                        >
                          <Store size={14} /> View Menu
                        </button>
                      ) : isGuest ? (
                        <Link to="/login" className="btn btn-primary btn-sm" style={{ marginTop: "auto" }}>
                          <Store size={14} /> Sign In
                        </Link>
                      ) : (
                        <span className="text-xs text-muted" style={{ marginTop: "auto" }}>
                          {k.menu.length} dishes available
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {results.printShops.length > 0 && (
            <section className="stack">
              <h2>Print Shops ({results.printShops.length})</h2>
              <div className="grid-auto-cards">
                {results.printShops.map((s) => (
                  <div key={s.id} className="store-card" style={{ position: "relative" }}>
                    <FavoriteButton entityType="print_shop" entityId={s.id} label={s.name} floating />
                    <div className="store-card-media" style={{ height: 170 }}>
                      <img src={getPrintShopImage(s.photoUrl)} alt={s.name} />
                      <span className={`store-media-chip ${s.isOnline ? "open" : ""}`} style={{ right: 54 }}>
                        {s.isOnline ? "Open" : "Offline"}
                      </span>
                    </div>
                    <div className="store-card-body">
                      <div className="row-between">
                        <strong>{s.name}</strong>
                        <span className="rating-pill"><Star size={11} fill="currentColor" /> {s.avgRating}</span>
                      </div>
                      <div className="text-xs text-muted">
                        B&amp;W {formatCurrency(s.rates.bwPerPage)}/pg • Color {formatCurrency(s.rates.colorPerPage)}/pg
                      </div>
                      {isCustomer ? (
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          style={{ marginTop: "auto" }}
                          onClick={() => {
                            updatePrint({ shop: s });
                            navigate("/print/upload");
                          }}
                        >
                          <Printer size={14} /> Upload Document
                        </button>
                      ) : isGuest ? (
                        <Link to="/login" className="btn btn-outline btn-sm" style={{ marginTop: "auto" }}>
                          <Printer size={14} /> Sign In
                        </Link>
                      ) : (
                        <span className="text-xs text-muted" style={{ marginTop: "auto" }}>
                          Binding {formatCurrency(s.rates.bindingFee)}/copy
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}

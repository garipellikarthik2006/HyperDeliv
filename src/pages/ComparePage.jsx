import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Clock, Scale, ShoppingBag, Star, Trash2 } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useCompare } from "../context/CompareContext.jsx";
import { useOrderDraft } from "../context/OrderDraftContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { apiRequest } from "../lib/api.js";
import { formatCurrency } from "../lib/format.js";
import { getDishImage } from "../lib/media.js";

export default function ComparePage() {
  const { user } = useAuth();
  const { compareItems, toggleCompare, clearCompare } = useCompare();
  const { addConfiguredDish } = useOrderDraft();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const ids = compareItems.map((i) => i.id).join(",");
    if (!ids) {
      setItems([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    apiRequest(`/extras/compare?ids=${encodeURIComponent(ids)}`)
      .then((d) => setItems(d.items || []))
      .catch((e) => toast(e.message, "error"))
      .finally(() => setLoading(false));
  }, [compareItems, toast]);

  const lowestPrice = items.length > 0 ? Math.min(...items.map((i) => i.price)) : 0;
  const highestRating = items.length > 0 ? Math.max(...items.map((i) => i.avgRating)) : 0;

  return (
    <div className="wrap stack-lg">
      <section className="portal-banner">
        <div>
          <div className="portal-banner-eyebrow"><Scale size={13} /> Side-by-Side Comparison</div>
          <h1>Compare Dishes ({items.length}/4)</h1>
          <p>Compare price, ratings, seller storefront score, ETA, diet, and customization options before ordering.</p>
        </div>
        {items.length > 0 && (
          <button type="button" className="btn btn-outline" style={{ background: "#fff", color: "#111318", borderColor: "transparent" }} onClick={clearCompare}>
            Clear All
          </button>
        )}
      </section>

      {loading ? (
        <div className="spinner-center"><div className="spinner" /></div>
      ) : items.length === 0 ? (
        <div className="card empty-state">
          <Scale size={40} />
          <h3>Nothing selected to compare</h3>
          <p className="text-sm">Tap “Compare” on up to 4 dishes across any kitchen menu or search page.</p>
          <Link to="/food" className="btn btn-primary btn-sm">Browse Kitchens</Link>
        </div>
      ) : (
        <div className="table-wrap card" style={{ padding: 0 }}>
          <table className="table">
            <thead>
              <tr>
                <th style={{ minWidth: 140 }}>Attribute</th>
                {items.map((it) => (
                  <th key={it.id} style={{ minWidth: 200 }}>
                    <div className="stack-xs">
                      <img src={getDishImage(it)} alt={it.name} style={{ width: "100%", height: 120, objectFit: "cover", borderRadius: 10 }} />
                      <div className="row-between">
                        <Link to={`/food/kitchen/${it.kitchen.id}/item/${it.id}`} className="font-bold text-sm">{it.name}</Link>
                        <button type="button" className="icon-btn" style={{ width: 26, height: 26 }} onClick={() => toggleCompare(it)} aria-label="Remove">
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="font-bold">Price</td>
                {items.map((it) => (
                  <td key={it.id}>
                    <strong className={it.price === lowestPrice ? "text-success" : ""}>{formatCurrency(it.price)}</strong>
                    {it.price === lowestPrice && <span className="badge badge-success" style={{ marginLeft: 6, fontSize: "0.65rem" }}>Best Price</span>}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="font-bold">Dish Rating</td>
                {items.map((it) => (
                  <td key={it.id}>
                    <span className="rating-pill"><Star size={11} fill="currentColor" /> {it.avgRating || "New"}</span>{" "}
                    <span className="text-xs text-muted">({it.reviewCount})</span>
                    {it.avgRating > 0 && it.avgRating === highestRating && <span className="badge badge-success" style={{ marginLeft: 6, fontSize: "0.65rem" }}>Top Rated</span>}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="font-bold">Seller Storefront</td>
                {items.map((it) => (
                  <td key={it.id}>
                    <Link to={`/stores/${it.kitchen.id}`} className="font-semibold text-primary text-sm">{it.kitchen.name}</Link>
                    <div className="text-xs text-muted">★ {it.kitchen.sellerRating} {it.kitchen.kycVerified ? "• ✓ Verified" : ""}</div>
                  </td>
                ))}
              </tr>
              <tr>
                <td className="font-bold">Diet &amp; Category</td>
                {items.map((it) => (
                  <td key={it.id}>
                    <span className={`badge ${it.isVeg ? "badge-veg" : "badge-nonveg"}`}>{it.isVeg ? "Veg" : "Non-Veg"}</span>{" "}
                    <span className="badge badge-neutral">{it.category}</span>
                  </td>
                ))}
              </tr>
              <tr>
                <td className="font-bold">Estimated ETA</td>
                {items.map((it) => (
                  <td key={it.id}><Clock size={12} style={{ display: "inline", marginRight: 4 }} /> ~{it.etaMinutes} min</td>
                ))}
              </tr>
              <tr>
                <td className="font-bold">Customizations</td>
                {items.map((it) => (
                  <td key={it.id} className="text-xs">{it.variantsCount} variants • {it.addonsCount} add-ons</td>
                ))}
              </tr>
              <tr>
                <td className="font-bold">Availability</td>
                {items.map((it) => (
                  <td key={it.id}>
                    <span className={`badge ${it.isAvailable ? "badge-success" : "badge-danger"}`}>
                      {!it.isAvailable ? "Unavailable" : it.stockQty !== null ? `${it.stockQty} left` : "In Stock"}
                    </span>
                  </td>
                ))}
              </tr>
              <tr>
                <td className="font-bold">Action</td>
                {items.map((it) => (
                  <td key={it.id}>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={!it.isAvailable}
                      onClick={() => {
                        if (!user) return navigate("/login");
                        addConfiguredDish(it, it.kitchen, { qty: 1 });
                        toast(`Added ${it.name} to cart!`, "success");
                      }}
                    >
                      <ShoppingBag size={13} /> Add to Cart
                    </button>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

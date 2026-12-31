import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, Heart, Printer, Star, Store } from "lucide-react";
import { useFavorites } from "../context/FavoritesContext.jsx";
import { useOrderDraft } from "../context/OrderDraftContext.jsx";
import { formatCurrency } from "../lib/format.js";
import { getDishImage, getKitchenImage, getPrintShopImage } from "../lib/media.js";
import FavoriteButton from "../components/FavoriteButton.jsx";

export default function FavoritesPage() {
  const { favorites, totalFavorites } = useFavorites();
  const { updatePrint } = useOrderDraft();
  const navigate = useNavigate();
  const [tab, setTab] = useState("all");

  const showDishes = tab === "all" || tab === "dishes";
  const showKitchens = tab === "all" || tab === "kitchens";
  const showShops = tab === "all" || tab === "print";

  return (
    <div className="wrap stack-lg">
      <section className="portal-banner">
        <div>
          <div className="portal-banner-eyebrow">
            <Heart size={13} fill="currentColor" /> Saved Collection
          </div>
          <h1>My Wishlist</h1>
          <p>Saved dishes, kitchens, and print shops for quick ordering.</p>
        </div>
        <span className="portal-status-pill text-sm font-bold">
          {totalFavorites} saved
        </span>
      </section>

      <div className="tabs">
        {[
          { key: "all", label: `All (${totalFavorites})` },
          { key: "dishes", label: `Dishes (${favorites.dishes.length})` },
          { key: "kitchens", label: `Kitchens (${favorites.kitchens.length})` },
          { key: "print", label: `Print Shops (${favorites.printShops.length})` },
        ].map((item) => (
          <button
            key={item.key}
            type="button"
            className={`tab-btn ${tab === item.key ? "active" : ""}`}
            onClick={() => setTab(item.key)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {totalFavorites === 0 ? (
        <div className="card empty-state">
          <Heart size={42} />
          <h3>Your wishlist is empty</h3>
          <p className="text-sm">Tap the heart icon on any dish, kitchen, or print shop to save it here.</p>
          <Link to="/dashboard" className="btn btn-primary btn-sm">
            Explore Storefront <ArrowRight size={14} />
          </Link>
        </div>
      ) : (
        <div className="stack-xl">
          {showDishes && favorites.dishes.length > 0 && (
            <section className="stack">
              <h2>Saved Dishes</h2>
              <div className="grid-auto-dishes">
                {favorites.dishes.map((dish, idx) => (
                  <Link
                    key={dish.id}
                    to={`/food/kitchen/${dish.kitchen.id}/item/${dish.id}`}
                    className="product-tile"
                    style={{ position: "relative" }}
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
                      <span className="text-xs text-muted">{dish.kitchen.name}</span>
                      <div className="row-between" style={{ marginTop: "auto", paddingTop: "0.4rem" }}>
                        <strong className="text-primary">{formatCurrency(dish.price)}</strong>
                        <span className="text-xs font-bold text-primary">View Details →</span>
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {showKitchens && favorites.kitchens.length > 0 && (
            <section className="stack">
              <h2>Saved Kitchens</h2>
              <div className="grid-auto-kitchens">
                {favorites.kitchens.map((k, idx) => (
                  <div key={k.id} className="store-card" style={{ position: "relative" }}>
                    <FavoriteButton entityType="kitchen" entityId={k.id} label={k.name} floating />
                    <div className="store-card-media">
                      <img src={getKitchenImage(k.name, idx, k.photoUrl)} alt={k.name} />
                      <span className={`store-media-chip ${k.isOnline ? "open" : ""}`} style={{ right: 54 }}>
                        {k.isOnline ? "Open Now" : "Closed"}
                      </span>
                    </div>
                    <div className="store-card-body">
                      <strong>{k.name}</strong>
                      <p className="text-xs text-muted">{k.bio}</p>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        style={{ marginTop: "auto" }}
                        onClick={() => navigate(`/food/kitchen/${k.id}`)}
                      >
                        <Store size={14} /> View Menu
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {showShops && favorites.printShops.length > 0 && (
            <section className="stack">
              <h2>Saved Print Shops</h2>
              <div className="grid-auto-cards">
                {favorites.printShops.map((s) => (
                  <div key={s.id} className="store-card" style={{ position: "relative" }}>
                    <FavoriteButton entityType="print_shop" entityId={s.id} label={s.name} floating />
                    <div className="store-card-media" style={{ height: 170 }}>
                      <img src={getPrintShopImage(s.photoUrl)} alt={s.name} />
                    </div>
                    <div className="store-card-body">
                      <strong>{s.name}</strong>
                      <div className="text-xs text-muted">
                        B&amp;W {formatCurrency(s.rates.bwPerPage)}/pg • Color {formatCurrency(s.rates.colorPerPage)}/pg
                      </div>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        style={{ marginTop: "auto" }}
                        onClick={() => {
                          updatePrint({ shop: s });
                          navigate("/print/upload");
                        }}
                      >
                        <Printer size={14} /> Upload Document
                      </button>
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

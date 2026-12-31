import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, Clock, Printer, Sparkles, Star } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useOrderDraft } from "../context/OrderDraftContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { apiRequest } from "../lib/api.js";
import { formatCurrency, formatDateTime } from "../lib/format.js";
import { getOrderEta } from "../lib/eta.js";
import { getDishImage, getKitchenImage, MEDIA } from "../lib/media.js";
import { ServiceBadge, StatusBadge } from "../components/StatusBadge.jsx";
import BannerCarousel from "../components/BannerCarousel.jsx";
import FavoriteButton from "../components/FavoriteButton.jsx";

export default function DashboardPage() {
  const { user } = useAuth();
  const { adjustFoodQty, updatePrint } = useOrderDraft();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [orders, setOrders] = useState([]);
  const [kitchens, setKitchens] = useState([]);
  const [shops, setShops] = useState([]);
  const [banners, setBanners] = useState([]);
  const [recommended, setRecommended] = useState([]);
  const [recentlyViewed, setRecentlyViewed] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      apiRequest("/orders"),
      apiRequest("/catalog/kitchens"),
      apiRequest("/catalog/print-shops"),
      apiRequest("/catalog/banners").catch(() => ({ banners: [] })),
      apiRequest("/discovery/recommendations").catch(() => ({ items: [] })),
      apiRequest("/discovery/recently-viewed").catch(() => ({ items: [] })),
    ])
      .then(([oRes, kRes, sRes, bRes, recRes, rvRes]) => {
        setOrders(oRes.orders || []);
        setKitchens(kRes.kitchens || []);
        setShops(sRes.printShops || []);
        setBanners(bRes.banners || []);
        setRecommended(recRes.items || []);
        setRecentlyViewed(rvRes.items || []);
      })
      .finally(() => setLoading(false));
  }, []);

  const activeOrder = orders.find((o) => !["delivered", "cancelled"].includes(o.status));
  const activeEta = activeOrder ? getOrderEta(activeOrder) : null;
  const featuredDishes = kitchens.flatMap((k) =>
    k.menu.slice(0, 2).map((item) => ({ ...item, kitchen: k }))
  );

  const handleQuickAdd = (e, dish) => {
    e.preventDefault();
    e.stopPropagation();
    adjustFoodQty(dish, 1, dish.kitchen);
    toast(`Added ${dish.name} to cart`, "success");
  };

  if (loading) {
    return (
      <div className="wrap spinner-center">
        <div className="spinner" />
        <span>Loading storefront...</span>
      </div>
    );
  }

  return (
    <div className="wrap stack-xl">
      {activeOrder && (
        <div className="live-order-ribbon">
          <div className="row">
            <span className="pulse-dot" />
            <div>
              <div className="text-sm font-bold">
                Live order <span className="mono">{activeOrder.orderCode}</span> • {activeOrder.status.replaceAll("_", " ")}
              </div>
              <div className="text-xs" style={{ color: "rgba(248,250,252,0.78)" }}>
                {activeEta ? `${activeEta.headline} • ` : ""}Delivering to {activeOrder.dropLocation} • Handover OTP via {activeOrder.otpChannel === "email" ? "Email" : "SMS"}
              </div>
            </div>
          </div>
          <Link to={`/tracking/${activeOrder.orderCode}`} className="btn btn-primary btn-sm">
            Track Live <ArrowRight size={14} />
          </Link>
        </div>
      )}

      {/* Storefront Banner Carousel & Featured Deals */}
      {banners.length > 0 && <BannerCarousel banners={banners} />}

      {/* Visual Department Tiles */}
      <section className="stack">
        <div className="row-between">
          <h2>Explore Services</h2>
        </div>
        <div className="grid-3">
          <Link to="/food" className="dept-tile">
            <img src={MEDIA.kitchenBiryani} alt="Food delivery" />
            <div className="dept-tile-overlay" />
            <span className="dept-tile-badge">25–30 min</span>
            <div className="dept-tile-body">
              <h3>Food</h3>
              <p>{kitchens.length} local kitchens open near you</p>
            </div>
          </Link>
          <Link to="/courier" className="dept-tile">
            <img src={MEDIA.serviceCourier} alt="Express parcel courier" />
            <div className="dept-tile-overlay" />
            <span className="dept-tile-badge">Instant Pickup</span>
            <div className="dept-tile-body">
              <h3>Parcels</h3>
              <p>Documents, electronics, keys &amp; gifts</p>
            </div>
          </Link>
          <Link to="/print" className="dept-tile">
            <img src={MEDIA.servicePrint} alt="Online printing" />
            <div className="dept-tile-overlay" />
            <span className="dept-tile-badge">{shops.length} Print Shops</span>
            <div className="dept-tile-body">
              <h3>Print Docs</h3>
              <p>Upload PDFs and receive doorstep printouts</p>
            </div>
          </Link>
        </div>
      </section>

      {/* Personalized Recommendations ("Recommended for You") */}
      {recommended.length > 0 && (
        <section className="stack">
          <div className="row-between">
            <div>
              <h2 className="row" style={{ gap: "0.45rem" }}>
                <Sparkles size={20} className="text-primary" /> Recommended for You
              </h2>
              <p className="text-sm text-muted">Handpicked from your orders, favorites, and top neighborhood ratings.</p>
            </div>
            <Link to="/search" className="btn btn-outline btn-sm">
              See all <ArrowRight size={14} />
            </Link>
          </div>
          <div className="h-scroll-shelf">
            {recommended.map((dish, idx) => (
              <div
                key={`rec-${dish.id}`}
                className="product-tile"
                style={{ position: "relative", cursor: "pointer" }}
                onClick={() => navigate(`/food/kitchen/${dish.kitchen.id}/item/${dish.id}`)}
              >
                <FavoriteButton entityType="dish" entityId={dish.id} label={dish.name} floating />
                <img src={getDishImage(dish, idx)} alt={dish.name} />
                <div className="product-tile-body">
                  <span className="reason-chip">{dish.reason}</span>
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
                    <button type="button" className="btn btn-outline btn-sm" onClick={(e) => handleQuickAdd(e, dish)}>
                      + Add
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Recently Viewed Items */}
      {recentlyViewed.length > 0 && (
        <section className="stack">
          <div>
            <h2>Recently Viewed</h2>
            <p className="text-sm text-muted">Pick up right where you left off.</p>
          </div>
          <div className="h-scroll-shelf">
            {recentlyViewed.map((dish, idx) => (
              <Link
                key={`rv-${dish.id}`}
                to={`/food/kitchen/${dish.kitchen.id}/item/${dish.id}`}
                className="product-tile"
                style={{ position: "relative" }}
              >
                <FavoriteButton entityType="dish" entityId={dish.id} label={dish.name} floating />
                <img src={getDishImage(dish, idx)} alt={dish.name} />
                <div className="product-tile-body">
                  <strong className="text-sm">{dish.name}</strong>
                  <span className="text-xs text-muted">{dish.kitchen.name}</span>
                  <div className="row-between" style={{ marginTop: "auto", paddingTop: "0.35rem" }}>
                    <strong className="text-primary">{formatCurrency(dish.price)}</strong>
                    <span className="text-xs font-bold text-primary">View Details →</span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Local Kitchens Row */}
      {kitchens.length > 0 && (
        <section className="stack">
          <div className="row-between">
            <div>
              <h2>Top Local Kitchens</h2>
              <p className="text-sm text-muted">Homestyle meals prepared fresh every day.</p>
            </div>
            <Link to="/food" className="btn btn-outline btn-sm">
              See all <ArrowRight size={14} />
            </Link>
          </div>
          <div className="grid-auto-kitchens">
            {kitchens.map((k, idx) => (
              <div
                key={k.id}
                className="store-card"
                style={{ cursor: "pointer", position: "relative" }}
                onClick={() => navigate(`/food/kitchen/${k.id}`)}
              >
                <FavoriteButton entityType="kitchen" entityId={k.id} label={k.name} floating />
                <div className="store-card-media">
                  <img src={getKitchenImage(k.name, idx, k.photoUrl)} alt={k.name} />
                  <span className={`store-media-chip ${k.isOnline ? "open" : ""}`} style={{ right: 54 }}>
                    {k.isOnline ? "Open Now" : "Closed"}
                  </span>
                  <span className="store-media-eta">
                    <Clock size={12} style={{ display: "inline", marginRight: 4 }} />
                    ~{k.etaMinutes || 28} min
                  </span>
                </div>
                <div className="store-card-body">
                  <div className="row-between">
                    <h3 style={{ fontSize: "1.15rem" }}>{k.name}</h3>
                    <span className="rating-pill"><Star size={11} fill="currentColor" /> {k.avgRating || "4.7"}</span>
                  </div>
                  <p className="text-sm text-muted">{k.bio}</p>
                  <div className="row-between" style={{ marginTop: "auto", paddingTop: "0.35rem" }}>
                    <span className="text-xs font-semibold text-secondary">{k.menu.length} homemade dishes</span>
                    <span className="text-sm font-bold text-primary">View Menu →</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Popular Dishes Quick Add + Detail Link */}
      {featuredDishes.length > 0 && (
        <section className="stack">
          <div className="row-between">
            <div>
              <h2>Popular Dishes Today</h2>
              <p className="text-sm text-muted">Tap any dish to customize portions, add-ons, and read reviews.</p>
            </div>
            <Link to="/food/cart" className="btn btn-dark btn-sm">
              Open Cart
            </Link>
          </div>
          <div className="grid-auto-dishes">
            {featuredDishes.map((dish, idx) => (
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
                    {dish.reviewCount > 0 ? (
                      <span className="rating-pill"><Star size={10} fill="currentColor" /> {dish.avgRating}</span>
                    ) : (
                      <span className="text-xs text-muted">{dish.category}</span>
                    )}
                  </div>
                  <strong className="text-sm">{dish.name}</strong>
                  <span className="text-xs text-muted">{dish.kitchen.name}</span>
                  <div className="row-between" style={{ marginTop: "auto", paddingTop: "0.45rem" }}>
                    <strong className="text-primary">{formatCurrency(dish.price)}</strong>
                    <button type="button" className="btn btn-outline btn-sm" onClick={(e) => handleQuickAdd(e, dish)}>
                      + Add
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Print Shops strip */}
      {shops.length > 0 && (
        <section className="stack">
          <div className="row-between">
            <h2>Nearby Print Shops</h2>
            <Link to="/print" className="btn btn-outline btn-sm">
              See all <ArrowRight size={14} />
            </Link>
          </div>
          <div className="grid-auto-cards">
            {shops.map((shop) => (
              <div key={shop.id} className="card row-between" style={{ position: "relative" }}>
                <div className="row" style={{ flex: 1, minWidth: 0 }}>
                  <span className="kpi-icon kpi-icon-indigo"><Printer size={21} /></span>
                  <div style={{ minWidth: 0 }}>
                    <div className="font-bold">{shop.name}</div>
                    <div className="text-xs text-muted">
                      B&amp;W {formatCurrency(shop.rates.bwPerPage)}/pg • Color {formatCurrency(shop.rates.colorPerPage)}/pg • Binding {formatCurrency(shop.rates.bindingFee)}
                    </div>
                  </div>
                </div>
                <div className="row" style={{ gap: "0.45rem" }}>
                  <FavoriteButton entityType="print_shop" entityId={shop.id} label={shop.name} />
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      updatePrint({ shop });
                      navigate("/print/upload");
                    }}
                  >
                    Upload File
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Recent orders */}
      {orders.length > 0 && (
        <section className="stack">
          <div className="row-between">
            <h2>Recent Orders</h2>
            <Link to="/orders" className="text-sm text-primary font-bold">See all →</Link>
          </div>
          <div className="grid-3">
            {orders.slice(0, 3).map((order) => (
              <Link key={order.id} to={`/tracking/${order.orderCode}`} className="card card-hover stack-sm">
                <div className="row-between">
                  <ServiceBadge serviceType={order.serviceType} />
                  <StatusBadge status={order.status} />
                </div>
                <div className="mono font-bold text-sm">{order.orderCode}</div>
                <div className="text-xs text-muted">{order.dropLocation}</div>
                <div className="row-between" style={{ marginTop: "auto", paddingTop: "0.35rem" }}>
                  <span className="text-xs text-muted">{formatDateTime(order.createdAt)}</span>
                  <strong>{formatCurrency(order.totalAmount)}</strong>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

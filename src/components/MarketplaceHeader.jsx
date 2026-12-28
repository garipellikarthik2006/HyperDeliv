import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  Bell,
  Bike,
  CalendarClock,
  ChevronDown,
  ClipboardList,
  Compass,
  Crown,
  Heart,
  HelpCircle,
  History,
  LayoutDashboard,
  Lock,
  LogOut,
  MapPin,
  Package,
  Printer,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Store,
  User,
  Users,
  Utensils,
  Wallet,
  X,
} from "lucide-react";
import HyperDelivLogo from "./HyperDelivLogo.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { useFavorites } from "../context/FavoritesContext.jsx";
import { useOrderDraft } from "../context/OrderDraftContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { apiRequest } from "../lib/api.js";
import { onWsEvent } from "../lib/ws.js";
import { formatCurrency, formatRole, getHomeRouteForRole } from "../lib/format.js";
import { getDishImage } from "../lib/media.js";
import LocationMapPicker from "./LocationMapPicker.jsx";

const RECENT_SEARCHES_KEY = "hyperdeliv_recent_searches";

function loadRecentSearches() {
  try {
    const raw = localStorage.getItem(RECENT_SEARCHES_KEY);
    const parsed = JSON.parse(raw || "[]");
    return Array.isArray(parsed) ? parsed.slice(0, 6) : [];
  } catch {
    return [];
  }
}

function getSubnavItems(role) {
  if (role === "food_vendor" || role === "print_vendor") {
    return [
      { to: "/vendor", label: role === "food_vendor" ? "Order Queue" : "Print Queue", icon: ClipboardList, end: true },
      {
        to: role === "food_vendor" ? "/vendor/menu" : "/vendor/rates",
        label: role === "food_vendor" ? "Menu Manager" : "Print Rates",
        icon: role === "food_vendor" ? Utensils : Printer,
      },
      { to: "/vendor/earnings", label: "Earnings", icon: Wallet },
      { to: "/vendor/business", label: "Business Tools", icon: Store },
      { to: "/account", label: "Shop Profile", icon: User, end: true },
    ];
  }
  if (role === "agent") {
    return [
      { to: "/agent", label: "Active Deliveries", icon: Bike, end: true, matchPaths: ["/agent/route"] },
      { to: "/agent/available", label: "Available Pickups", icon: Package },
      { to: "/agent/earnings", label: "Earnings & History", icon: Wallet },
      { to: "/agent/kyc", label: "KYC & Shifts", icon: ShieldCheck },
      { to: "/account", label: "Profile", icon: User, end: true },
    ];
  }
  if (role === "admin") {
    return [
      { to: "/admin", label: "Overview", icon: LayoutDashboard, end: true },
      { to: "/admin/users", label: "Users & Approvals", icon: Users },
      { to: "/admin/orders", label: "All Orders", icon: ClipboardList },
      { to: "/admin/logistics", label: "Dispatch & KYC", icon: Bike },
      { to: "/admin/business", label: "Analytics & Audit", icon: Store },
      { to: "/support", label: "Tickets", icon: HelpCircle },
      { to: "/admin/settings", label: "Platform Settings", icon: Settings },
    ];
  }
  return [
    { to: "/dashboard", label: "Explore", icon: Compass, end: true },
    { to: "/food", label: "Food", icon: Utensils },
    { to: "/courier", label: "Parcels", icon: Package },
    { to: "/print", label: "Print Docs", icon: Printer },
    { to: "/favorites", label: "Wishlist", icon: Heart },
    { to: "/orders", label: "My Orders", icon: ClipboardList, matchPaths: ["/orders", "/tracking"] },
  ];
}

export default function MarketplaceHeader({ minimal = false }) {
  const { user, settings, logout } = useAuth();
  const { totalFavorites } = useFavorites();
  const { draft, foodItemCount, foodSubtotal, totalCartCount, updateDelivery, resetDraft } = useOrderDraft();
  const { toast } = useToast();
  const location = useLocation();
  const navigate = useNavigate();

  const [query, setQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [recentSearches, setRecentSearches] = useState(loadRecentSearches);
  const [suggestions, setSuggestions] = useState({ dishes: [], kitchens: [], printShops: [], categories: [] });
  const [menuOpen, setMenuOpen] = useState(false);
  const [locModalOpen, setLocModalOpen] = useState(false);
  const [addresses, setAddresses] = useState([]);
  const [mapSelection, setMapSelection] = useState({ address: "", coords: null, landmark: "" });
  const [saveLabel, setSaveLabel] = useState("");
  const [savingAddr, setSavingAddr] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const menuRef = useRef(null);
  const searchRef = useRef(null);

  useEffect(() => {
    if (!user) {
      setUnreadCount(0);
      return;
    }
    const fetchUnread = () => {
      apiRequest("/notifications")
        .then((d) => setUnreadCount(Number(d.unreadCount || 0)))
        .catch(() => {});
    };
    fetchUnread();
    const timer = setInterval(fetchUnread, 30000);
    const unsubWs = onWsEvent((ev) => {
      if (ev.type === "notification") fetchUnread();
    });
    window.addEventListener("hyperdeliv:notifications-updated", fetchUnread);
    return () => {
      clearInterval(timer);
      unsubWs();
      window.removeEventListener("hyperdeliv:notifications-updated", fetchUnread);
    };
  }, [user?.id]);

  useEffect(() => {
    if (user?.role === "customer") {
      apiRequest("/addresses")
        .then((d) => {
          const list = d.addresses || [];
          setAddresses(list);
          if (!draft.delivery.dropLocation && list.length > 0) {
            const def = list.find((a) => a.isDefault) || list[0];
            updateDelivery({
              dropLocation: def.addressLine,
              dropCoords: def.lat !== null && def.lng !== null ? { lat: def.lat, lng: def.lng } : null,
            });
          }
        })
        .catch(() => {});
    }
  }, [user?.id, user?.role]);

  // Debounced live autocomplete suggestions
  useEffect(() => {
    if (!searchFocused || location.pathname === "/" || ["/login", "/register", "/forgot-password"].includes(location.pathname)) return;
    const timer = setTimeout(() => {
      apiRequest(`/catalog/suggest?q=${encodeURIComponent(query.trim())}`)
        .then((res) => {
          setSuggestions({
            dishes: res.dishes || [],
            kitchens: res.kitchens || [],
            printShops: res.printShops || [],
            categories: res.categories || [],
          });
        })
        .catch(() => {});
    }, 180);
    return () => clearTimeout(timer);
  }, [query, searchFocused]);

  useEffect(() => {
    const onDocClick = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false);
      if (searchRef.current && !searchRef.current.contains(e.target)) setSearchFocused(false);
    };
    const onOpenPicker = () => {
      setMapSelection({
        address: draft.delivery.dropLocation || "",
        coords: draft.delivery.dropCoords || null,
        landmark: "",
      });
      setSaveLabel("");
      setLocModalOpen(true);
    };
    document.addEventListener("mousedown", onDocClick);
    window.addEventListener("hyperdeliv:open-location-picker", onOpenPicker);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      window.removeEventListener("hyperdeliv:open-location-picker", onOpenPicker);
    };
  }, [draft.delivery.dropLocation, draft.delivery.dropCoords]);

  const saveRecentSearch = (term) => {
    const clean = term.trim();
    if (!clean) return;
    setRecentSearches((prev) => {
      const next = [clean, ...prev.filter((x) => x.toLowerCase() !== clean.toLowerCase())].slice(0, 6);
      try {
        localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const removeRecentSearch = (e, term) => {
    e.stopPropagation();
    setRecentSearches((prev) => {
      const next = prev.filter((x) => x !== term);
      try {
        localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const clearRecentSearches = () => {
    setRecentSearches([]);
    try {
      localStorage.removeItem(RECENT_SEARCHES_KEY);
    } catch {
      // ignore
    }
  };

  if (minimal) {
    return (
      <header className="checkout-header">
        <div className="checkout-header-inner">
          <Link to={user ? getHomeRouteForRole(user.role) : "/"} className="mp-brand">
            <HyperDelivLogo size={36} fontSize="1.26rem" />
          </Link>
          <span className="secure-pill">
            <ShieldCheck size={15} />
            100% Secure Checkout
          </span>
        </div>
      </header>
    );
  }

  const submitSearchTerm = (term) => {
    const q = term.trim();
    if (!q) return;
    saveRecentSearch(q);
    setQuery(q);
    setSearchFocused(false);
    navigate(`/search?q=${encodeURIComponent(q)}`);
  };

  const handleSearch = (e) => {
    e.preventDefault();
    submitSearchTerm(query);
  };

  const handleLogout = () => {
    setMenuOpen(false);
    resetDraft();
    logout();
    navigate("/");
  };

  const isCustomer = !user || user.role === "customer";
  const isAuthPage = ["/login", "/register", "/forgot-password"].includes(location.pathname);
  const showSearch = isCustomer && location.pathname !== "/" && !isAuthPage;
  const subnavItems = user ? getSubnavItems(user.role) : [];
  const activeLocationLabel =
    draft.delivery.dropLocation || addresses.find((a) => a.isDefault)?.addressLine || "Set delivery address";

  const hasDropdownContent =
    recentSearches.length > 0 ||
    suggestions.dishes.length > 0 ||
    suggestions.kitchens.length > 0 ||
    suggestions.printShops.length > 0 ||
    suggestions.categories.length > 0;

  return (
    <>
      {settings?.announcementBanner && (
        <div className="promo-strip">{settings.announcementBanner}</div>
      )}

      <header className="mp-header">
        <div className="mp-header-inner">
          <Link to={user ? getHomeRouteForRole(user.role) : "/"} className="mp-brand">
            <HyperDelivLogo size={36} fontSize="1.26rem" />
          </Link>

          {user?.role === "customer" && (
            <button
              type="button"
              className="mp-location-btn"
              onClick={() => {
                setMapSelection({
                  address: draft.delivery.dropLocation || "",
                  coords: draft.delivery.dropCoords || null,
                  landmark: "",
                });
                setSaveLabel("");
                setLocModalOpen(true);
              }}
            >
              <span className="mp-loc-pin">
                <MapPin size={15} />
              </span>
              <span>
                <span className="mp-loc-label">Deliver to</span>
                <span className="mp-loc-value">{activeLocationLabel}</span>
              </span>
              <ChevronDown size={14} className="text-muted" />
            </button>
          )}

          {showSearch && (
            <form className="mp-search-form" ref={searchRef} onSubmit={handleSearch}>
              <Search size={17} className="mp-search-icon" />
              <input
                className="mp-search-input"
                type="search"
                placeholder="Search homemade meals, kitchens, print shops..."
                value={query}
                onFocus={() => setSearchFocused(true)}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Search HyperDeliv"
              />
              <button type="submit" className="mp-search-go">
                Search
              </button>

              {searchFocused && hasDropdownContent && (
                <div className="search-dropdown" role="listbox" aria-label="Search suggestions">
                  {recentSearches.length > 0 && !query.trim() && (
                    <div className="search-dd-section">
                      <div className="search-dd-head">
                        <span>Recent Searches</span>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{ padding: "0.1rem 0.35rem", fontSize: "0.7rem" }}
                          onClick={clearRecentSearches}
                        >
                          Clear All
                        </button>
                      </div>
                      {recentSearches.map((term) => (
                        <div key={term} className="search-dd-item" onClick={() => submitSearchTerm(term)}>
                          <span className="row text-sm" style={{ gap: "0.55rem" }}>
                            <History size={14} className="text-muted" /> {term}
                          </span>
                          <button
                            type="button"
                            className="icon-btn"
                            style={{ width: 24, height: 24, border: "none" }}
                            aria-label={`Remove ${term}`}
                            onClick={(e) => removeRecentSearch(e, term)}
                          >
                            <X size={12} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {suggestions.dishes.length > 0 && (
                    <div className="search-dd-section">
                      <div className="search-dd-head"><span>Dishes</span></div>
                      {suggestions.dishes.map((d) => (
                        <button
                          key={`sd-${d.id}`}
                          type="button"
                          className="search-dd-item"
                          onClick={() => {
                            saveRecentSearch(d.name);
                            setSearchFocused(false);
                            navigate(`/food/kitchen/${d.kitchenId}/item/${d.id}`);
                          }}
                        >
                          <span className="row" style={{ gap: "0.6rem", minWidth: 0 }}>
                            <img src={getDishImage(d)} alt={d.name} className="search-dd-thumb" />
                            <span style={{ minWidth: 0 }}>
                              <strong className="text-sm" style={{ display: "block" }}>
                                {d.name} {d.fuzzy && <span className="badge badge-info" style={{ fontSize: "0.62rem" }}>Match</span>}
                              </strong>
                              <span className="text-xs text-muted">{d.kitchenName} • {d.category}</span>
                            </span>
                          </span>
                          <strong className="text-xs text-primary">{formatCurrency(d.price)}</strong>
                        </button>
                      ))}
                    </div>
                  )}

                  {suggestions.kitchens.length > 0 && (
                    <div className="search-dd-section">
                      <div className="search-dd-head"><span>Kitchens</span></div>
                      {suggestions.kitchens.map((k) => (
                        <button
                          key={`sk-${k.id}`}
                          type="button"
                          className="search-dd-item"
                          onClick={() => {
                            saveRecentSearch(k.name);
                            setSearchFocused(false);
                            navigate(`/food/kitchen/${k.id}`);
                          }}
                        >
                          <span className="row text-sm" style={{ gap: "0.55rem" }}>
                            <Store size={15} className="text-primary" /> {k.name}
                          </span>
                          <span className="text-xs text-muted">~{k.etaMinutes}m</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {suggestions.printShops.length > 0 && (
                    <div className="search-dd-section">
                      <div className="search-dd-head"><span>Print Shops</span></div>
                      {suggestions.printShops.map((s) => (
                        <button
                          key={`sp-${s.id}`}
                          type="button"
                          className="search-dd-item"
                          onClick={() => {
                            saveRecentSearch(s.name);
                            setSearchFocused(false);
                            navigate("/print");
                          }}
                        >
                          <span className="row text-sm" style={{ gap: "0.55rem" }}>
                            <Printer size={15} className="text-primary" /> {s.name}
                          </span>
                          <span className="text-xs text-muted">₹{s.bwPerPage}/pg</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {suggestions.categories.length > 0 && (
                    <div className="search-dd-section">
                      <div className="search-dd-head"><span>Categories</span></div>
                      <div className="row-wrap" style={{ padding: "0.25rem 0.5rem" }}>
                        {suggestions.categories.map((cat) => (
                          <button
                            key={cat}
                            type="button"
                            className="pill-btn"
                            style={{ padding: "0.28rem 0.72rem", fontSize: "0.78rem" }}
                            onClick={() => submitSearchTerm(cat)}
                          >
                            {cat}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </form>
          )}

          {!showSearch && <div style={{ flex: 1 }} />}

          <div className="mp-actions">
            {user?.role === "customer" && (
              <Link
                to="/favorites"
                className="icon-btn hide-mobile"
                style={{ position: "relative" }}
                title="Wishlist"
                aria-label="Wishlist"
              >
                <Heart size={16} />
                {totalFavorites > 0 && (
                  <span
                    style={{
                      position: "absolute",
                      top: -4,
                      right: -4,
                      minWidth: 18,
                      height: 18,
                      padding: "0 4px",
                      borderRadius: 999,
                      background: "#e11d48",
                      color: "#fff",
                      fontSize: "0.66rem",
                      fontWeight: 800,
                      display: "grid",
                      placeItems: "center",
                    }}
                  >
                    {totalFavorites > 9 ? "9+" : totalFavorites}
                  </span>
                )}
              </Link>
            )}

            {user && (
              <Link
                to="/notifications"
                className="icon-btn"
                style={{ position: "relative" }}
                title="Notifications"
                aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ""}`}
              >
                <Bell size={17} />
                {unreadCount > 0 && (
                  <span
                    style={{
                      position: "absolute",
                      top: -4,
                      right: -4,
                      minWidth: 18,
                      height: 18,
                      padding: "0 4px",
                      borderRadius: 999,
                      background: "var(--primary)",
                      color: "#fff",
                      fontSize: "0.68rem",
                      fontWeight: 800,
                      display: "grid",
                      placeItems: "center",
                    }}
                  >
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </span>
                )}
              </Link>
            )}

            {!user && !isAuthPage && (
              <>
                <Link to="/login" className="btn btn-outline btn-sm">
                  Sign In
                </Link>
                <Link to="/register" className="btn btn-primary btn-sm">
                  Join Free
                </Link>
              </>
            )}
            {user && (
              <>
                <div className="mp-account-wrap" ref={menuRef}>
                  <button
                    type="button"
                    className="mp-account-btn"
                    onClick={() => setMenuOpen((o) => !o)}
                  >
                    <span className="avatar" style={{ width: 26, height: 26, fontSize: "0.75rem" }}>
                      {(user.fullName || "U").charAt(0).toUpperCase()}
                    </span>
                    <span className="mp-account-name">{user.fullName?.split(" ")[0]}</span>
                    <ChevronDown size={14} />
                  </button>

                  {menuOpen && (
                    <div className="mp-dropdown">
                      <div className="mp-dropdown-head">
                        <div className="font-bold text-sm">{user.fullName}</div>
                        <div className="text-xs text-muted">{formatRole(user.role)} • {user.email}</div>
                      </div>
                      <Link className="mp-dropdown-item" to="/account" onClick={() => setMenuOpen(false)}>
                        <User size={15} /> Profile Settings
                      </Link>
                      {user.role === "customer" && (
                        <>
                          <Link className="mp-dropdown-item" to="/wallet" onClick={() => setMenuOpen(false)}>
                            <Wallet size={15} /> Wallet &amp; Billing ({formatCurrency(user.walletBalance || 0)})
                          </Link>
                          <Link className="mp-dropdown-item" to="/rewards" onClick={() => setMenuOpen(false)}>
                            <Crown size={15} /> Rewards &amp; Plus ({user.loyaltyPoints || 0} pts)
                          </Link>
                          <Link className="mp-dropdown-item" to="/subscriptions" onClick={() => setMenuOpen(false)}>
                            <CalendarClock size={15} /> Daily Tiffin Plans
                          </Link>
                          <Link className="mp-dropdown-item" to="/favorites" onClick={() => setMenuOpen(false)}>
                            <Heart size={15} /> Wishlist ({totalFavorites})
                          </Link>
                          <Link className="mp-dropdown-item" to="/orders" onClick={() => setMenuOpen(false)}>
                            <ClipboardList size={15} /> My Orders
                          </Link>
                          <Link className="mp-dropdown-item" to="/stores" onClick={() => setMenuOpen(false)}>
                            <Store size={15} /> Brand Stores &amp; Ratings
                          </Link>
                          <Link className="mp-dropdown-item" to="/compare" onClick={() => setMenuOpen(false)}>
                            <Compass size={15} /> Compare Dishes
                          </Link>
                          <Link className="mp-dropdown-item" to="/returns" onClick={() => setMenuOpen(false)}>
                            <Package size={15} /> Returns &amp; Exchanges
                          </Link>
                          <Link className="mp-dropdown-item" to="/account/addresses" onClick={() => setMenuOpen(false)}>
                            <MapPin size={15} /> Saved Addresses
                          </Link>
                        </>
                      )}
                      <Link className="mp-dropdown-item" to="/support" onClick={() => setMenuOpen(false)}>
                        <HelpCircle size={15} /> Help &amp; Support
                      </Link>
                      {user.role !== "customer" && (
                        <Link className="mp-dropdown-item" to="/returns" onClick={() => setMenuOpen(false)}>
                          <Package size={15} /> Returns &amp; Exchanges
                        </Link>
                      )}
                      <Link className="mp-dropdown-item" to="/account/security" onClick={() => setMenuOpen(false)}>
                        <Lock size={15} /> Security &amp; Password
                      </Link>
                      <button type="button" className="mp-dropdown-item danger" onClick={handleLogout}>
                        <LogOut size={15} /> Sign Out
                      </button>
                    </div>
                  )}
                </div>

                {user.role === "customer" && (
                  <Link to="/food/cart" className="mp-cart-btn">
                    <ShoppingBag size={17} />
                    <span className="hide-mobile">
                      {foodItemCount > 0 ? formatCurrency(foodSubtotal) : "Cart"}
                    </span>
                    <span className="mp-cart-count">{totalCartCount}</span>
                  </Link>
                )}
              </>
            )}
          </div>
        </div>

        {user?.role === "customer" && (
          <button
            type="button"
            className="mp-location-mobile-bar"
            onClick={() => {
              setMapSelection({
                address: draft.delivery.dropLocation || "",
                coords: draft.delivery.dropCoords || null,
                landmark: "",
              });
              setSaveLabel("");
              setLocModalOpen(true);
            }}
          >
            <MapPin size={14} className="text-primary" style={{ flexShrink: 0 }} />
            <span>Deliver to: <strong>{activeLocationLabel}</strong></span>
            <ChevronDown size={13} className="text-muted" style={{ marginLeft: "auto", flexShrink: 0 }} />
          </button>
        )}

        {user && (
          <div className="mp-subnav">
            <div className="mp-subnav-inner">
              {subnavItems.map((item) => {
                const Icon = item.icon;
                const extraActive =
                  item.matchPaths?.some((prefix) => location.pathname.startsWith(prefix)) || false;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) => `mp-sublink ${isActive || extraActive ? "active" : ""}`}
                  >
                    <Icon size={15} />
                    <span>{item.label}</span>
                  </NavLink>
                );
              })}
              {settings && (
                <div className="mp-subnav-right hide-mobile">
                  <span className="mp-hours-pill">
                    <span className="pulse-dot" style={{ width: 7, height: 7 }} />
                    {settings.operationalHours} • {settings.deliveryRadiusKm} km radius
                  </span>
                </div>
              )}
            </div>
          </div>
        )}
      </header>

      {locModalOpen && (
        <div className="modal-backdrop" onClick={() => setLocModalOpen(false)}>
          <div className="modal modal-lg stack-lg" onClick={(e) => e.stopPropagation()}>
            <div className="row-between">
              <div>
                <h3>Choose Delivery Location</h3>
                <p className="text-xs text-muted">Search, click on the map, use GPS, or pick a saved address.</p>
              </div>
              <button type="button" className="icon-btn" onClick={() => setLocModalOpen(false)} aria-label="Close location picker">
                <X size={16} />
              </button>
            </div>

            <div className="modal-map-grid">
              <LocationMapPicker
                coords={mapSelection.coords}
                address={mapSelection.address}
                height={330}
                onChange={(loc) => {
                  setMapSelection({
                    address: loc.address,
                    coords: { lat: loc.lat, lng: loc.lng },
                    landmark: loc.landmark || "",
                  });
                }}
              />

              <div className="stack">
                <div className="field">
                  <label htmlFor="hdr-map-addr">Delivery Address</label>
                  <textarea
                    id="hdr-map-addr"
                    className="textarea"
                    style={{ minHeight: 74 }}
                    placeholder="Add flat/room number, street, or select a pin on the map..."
                    value={mapSelection.address}
                    onChange={(e) => setMapSelection((prev) => ({ ...prev, address: e.target.value }))}
                  />
                </div>

                <div className="field">
                  <label htmlFor="hdr-save-lbl">Save as (optional)</label>
                  <input
                    id="hdr-save-lbl"
                    className="input"
                    placeholder="Home, Hostel, Office..."
                    value={saveLabel}
                    onChange={(e) => setSaveLabel(e.target.value)}
                  />
                </div>

                <button
                  type="button"
                  className="btn btn-primary btn-block"
                  disabled={!mapSelection.address.trim() || savingAddr}
                  onClick={async () => {
                    const finalAddr = mapSelection.address.trim();
                    if (!finalAddr) return;
                    if (saveLabel.trim()) {
                      setSavingAddr(true);
                      try {
                        const res = await apiRequest("/addresses", {
                          method: "POST",
                          body: JSON.stringify({
                            label: saveLabel.trim(),
                            addressLine: finalAddr,
                            landmark: mapSelection.landmark || "",
                            lat: mapSelection.coords?.lat ?? null,
                            lng: mapSelection.coords?.lng ?? null,
                            isDefault: addresses.length === 0,
                          }),
                        });
                        setAddresses((prev) => [res.address, ...prev]);
                        toast(`Saved "${saveLabel.trim()}" to addresses`, "success");
                      } catch (err) {
                        toast(err.message, "error");
                      } finally {
                        setSavingAddr(false);
                      }
                    }
                    updateDelivery({
                      dropLocation: finalAddr,
                      dropCoords: mapSelection.coords,
                    });
                    setLocModalOpen(false);
                  }}
                >
                  {savingAddr ? "Saving..." : "Confirm Delivery Location"}
                </button>

                {addresses.length > 0 && (
                  <div className="stack-xs">
                    <span className="text-xs font-bold text-muted">Saved Addresses</span>
                    <div className="stack-xs" style={{ maxHeight: 145, overflowY: "auto" }}>
                      {addresses.map((addr) => (
                        <button
                          key={addr.id}
                          type="button"
                          className={`payment-option ${draft.delivery.dropLocation === addr.addressLine ? "selected" : ""}`}
                          style={{ padding: "0.65rem 0.8rem" }}
                          onClick={() => {
                            const savedCoords =
                              addr.lat !== null && addr.lng !== null
                                ? { lat: addr.lat, lng: addr.lng }
                                : null;
                            updateDelivery({ dropLocation: addr.addressLine, dropCoords: savedCoords });
                            setLocModalOpen(false);
                          }}
                        >
                          <MapPin size={15} className="text-primary" style={{ flexShrink: 0 }} />
                          <div className="stack-xs" style={{ textAlign: "left", gap: "0.1rem", minWidth: 0 }}>
                            <span className="font-bold text-xs">{addr.label}</span>
                            <span className="text-xs text-muted" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {addr.addressLine}
                            </span>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <Link
                  to="/account/addresses"
                  className="btn btn-outline btn-sm btn-block"
                  onClick={() => setLocModalOpen(false)}
                >
                  Manage Saved Addresses
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

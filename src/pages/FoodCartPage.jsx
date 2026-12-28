import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  CheckCircle2,
  Crown,
  Package,
  Printer,
  ShieldCheck,
  ShoppingBag,
  Tag,
  Trash2,
  Truck,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useOrderDraft } from "../context/OrderDraftContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { apiRequest } from "../lib/api.js";
import { formatCurrency } from "../lib/format.js";
import { getDishImage } from "../lib/media.js";
import StepIndicator from "../components/StepIndicator.jsx";

const FOOD_STEPS = ["Browse", "Customize", "Unified Cart", "Delivery", "Payment"];

export default function FoodCartPage() {
  const navigate = useNavigate();
  const { user, settings } = useAuth();
  const { toast } = useToast();
  const {
    draft,
    foodGroups,
    foodItemCount,
    foodSubtotal,
    hasPrintJob,
    hasCourierJob,
    totalCartCount,
    adjustFoodQty,
    addConfiguredDish,
    clearFoodCart,
    clearPrintDraft,
    clearCourierDraft,
    updateOffers,
    setServiceType,
  } = useOrderDraft();

  const [savedItems, setSavedItems] = useState([]);
  const [coupons, setCoupons] = useState([]);
  const [couponInput, setCouponInput] = useState(draft.offers?.couponCode || "");
  const [preview, setPreview] = useState(null);

  const printSubtotal = hasPrintJob
    ? (() => {
        const { shop, pages, copies, printType, doubleSided, binding } = draft.print;
        const rate = printType === "color" ? shop.rates.colorPerPage : shop.rates.bwPerPage;
        return Number(
          (pages * copies * rate * (doubleSided ? 0.9 : 1) + (binding ? shop.rates.bindingFee * copies : 0)).toFixed(2)
        );
      })()
    : 0;

  const courierSubtotal = hasCourierJob
    ? (() => {
        const fees = {
          small: settings?.courierSmallFee ?? 35,
          medium: settings?.courierMediumFee ?? 65,
          large: settings?.courierLargeFee ?? 110,
        };
        return (fees[draft.courier.parcelSize] ?? 35) + (draft.courier.fragile ? 15 : 0);
      })()
    : 0;

  const combinedSubtotal = Number((foodSubtotal + printSubtotal + courierSubtotal).toFixed(2));
  const isBundle = foodGroups.length + (hasPrintJob ? 1 : 0) + (hasCourierJob ? 1 : 0) > 1;

  const loadExtras = useCallback(async () => {
    try {
      const [cRes, sRes] = await Promise.all([
        apiRequest("/offers/coupons"),
        user ? apiRequest("/offers/saved-for-later") : Promise.resolve({ items: [] }),
      ]);
      setCoupons(cRes.coupons || []);
      setSavedItems(sRes.items || []);
    } catch {
      // silent
    }
  }, [user]);

  useEffect(() => {
    loadExtras();
  }, [loadExtras]);

  useEffect(() => {
    if (!user || combinedSubtotal <= 0) {
      setPreview(null);
      return;
    }
    apiRequest("/offers/preview", {
      method: "POST",
      body: JSON.stringify({
        subtotal: combinedSubtotal,
        serviceType: isBundle ? "bundle" : foodItemCount > 0 ? "food" : hasPrintJob ? "print" : "courier",
        couponCode: draft.offers?.couponCode || "",
        redeemPoints: draft.offers?.redeemPoints || 0,
        tipAmount: draft.offers?.tipAmount || 0,
        isGift: Boolean(draft.offers?.isGift),
      }),
    })
      .then((res) => setPreview(res.pricing))
      .catch(() => {});
  }, [user, combinedSubtotal, isBundle, foodItemCount, hasPrintJob, draft.offers]);

  const handleSaveForLater = async (entry) => {
    try {
      await apiRequest("/offers/saved-for-later", {
        method: "POST",
        body: JSON.stringify({
          menuItemId: entry.item.id,
          variantName: entry.variantName || "",
          addonNames: entry.addonNames || [],
          qty: entry.qty,
        }),
      });
      adjustFoodQty(entry.item, -entry.qty, null, entry.cartKey);
      toast(`Saved ${entry.item.name} for later`, "info");
      loadExtras();
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const handleMoveToCart = async (saved) => {
    const variant = saved.variantName
      ? (saved.dish.variants || []).find((v) => v.name === saved.variantName) || { name: saved.variantName, priceDelta: 0 }
      : null;
    const addons = (saved.dish.addons || []).filter((a) => (saved.addonNames || []).includes(a.name));
    addConfiguredDish(saved.dish, saved.kitchen, { variant, addons, qty: saved.qty });
    await apiRequest(`/offers/saved-for-later/${saved.id}`, { method: "DELETE" }).catch(() => {});
    toast(`Moved ${saved.dish.name} to cart`, "success");
    loadExtras();
  };

  const handleRemoveSaved = async (id) => {
    await apiRequest(`/offers/saved-for-later/${id}`, { method: "DELETE" }).catch(() => {});
    loadExtras();
  };

  const applyCoupon = async (code) => {
    const clean = String(code || "").trim().toUpperCase();
    if (!clean) {
      updateOffers({ couponCode: "" });
      setCouponInput("");
      return;
    }
    try {
      const res = await apiRequest("/offers/coupons/apply", {
        method: "POST",
        body: JSON.stringify({
          code: clean,
          subtotal: combinedSubtotal,
          serviceType: isBundle ? "bundle" : foodItemCount > 0 ? "food" : hasPrintJob ? "print" : "courier",
        }),
      });
      updateOffers({ couponCode: res.coupon.code });
      setCouponInput(res.coupon.code);
      toast(`Coupon ${res.coupon.code} applied!`, "success");
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const handleContinue = () => {
    if (foodItemCount > 0) setServiceType("food");
    else if (hasPrintJob) setServiceType("print");
    else if (hasCourierJob) setServiceType("courier");
    navigate("/checkout/delivery");
  };

  const threshold = preview?.freeDeliveryThreshold ?? settings?.freeDeliveryThreshold ?? 299;
  const pct = Math.min(100, Math.round((combinedSubtotal / Math.max(1, threshold)) * 100));
  const unlockedFree = Boolean(preview?.isPlus || preview?.deliveryFee === 0 || combinedSubtotal >= threshold);

  return (
    <div className="wrap stack-lg flow-page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Unified Cart</h1>
          <p className="page-subtitle">
            {isBundle
              ? `Combining ${foodGroups.length} kitchen(s)${hasPrintJob ? " + 1 print job" : ""}${hasCourierJob ? " + 1 parcel" : ""} in a single checkout!`
              : "Combine dishes from multiple kitchens, printing, and parcels in one cart."}
          </p>
        </div>
        {totalCartCount > 0 && (
          <div className="row-wrap">
            {foodItemCount > 0 && (
              <button type="button" className="btn btn-outline btn-sm" onClick={clearFoodCart}>
                <Trash2 size={14} /> Clear Food
              </button>
            )}
            <Link to="/rewards" className="btn btn-secondary btn-sm">
              <Crown size={14} className="text-primary" /> Offers &amp; Plus
            </Link>
          </div>
        )}
      </div>

      <StepIndicator steps={FOOD_STEPS} currentStep={3} />

      {/* Free Delivery Threshold Progress Bar */}
      {totalCartCount > 0 && (
        <div className="card stack-xs" style={{ padding: "1rem 1.25rem", background: unlockedFree ? "var(--emerald-soft)" : "var(--surface)" }}>
          <div className="row-between">
            <span className="row text-sm font-bold" style={{ color: unlockedFree ? "var(--success)" : "var(--ink)" }}>
              <Truck size={16} />
              {preview?.isPlus
                ? "HyperDeliv Plus active — FREE delivery & ₹0 service fee unlocked!"
                : unlockedFree
                ? "🎉 You unlocked FREE delivery on this order!"
                : `Add ${formatCurrency(Math.max(0, threshold - combinedSubtotal))} more for FREE delivery!`}
            </span>
            <span className="text-xs font-bold text-muted">{unlockedFree ? "100%" : `${pct}%`}</span>
          </div>
          <div style={{ height: 8, borderRadius: 999, background: unlockedFree ? "rgba(5,150,105,0.22)" : "var(--surface-alt)", overflow: "hidden" }}>
            <div
              style={{
                width: `${unlockedFree ? 100 : pct}%`,
                height: "100%",
                borderRadius: 999,
                background: unlockedFree
                  ? "linear-gradient(90deg, #059669 0%, #10b981 100%)"
                  : "linear-gradient(90deg, #ff4d15 0%, #f59e0b 100%)",
                transition: "width 0.35s ease",
              }}
            />
          </div>
        </div>
      )}

      {totalCartCount === 0 ? (
        <div className="card empty-state">
          <ShoppingBag size={44} />
          <h3>Your unified cart is empty</h3>
          <p className="text-sm">Add dishes from one or more kitchens, upload printouts, or schedule a parcel pickup.</p>
          <div className="row-wrap" style={{ justifyContent: "center" }}>
            <Link to="/food" className="btn btn-primary">Browse Kitchens <ArrowRight size={16} /></Link>
            <Link to="/print" className="btn btn-outline">Print Docs</Link>
            <Link to="/courier" className="btn btn-outline">Send Parcel</Link>
          </div>
        </div>
      ) : (
        <div className="flow-grid">
          <div className="stack">
            {/* Multi-Vendor Food Kitchen Groups */}
            {foodGroups.map((group) => (
              <div key={`k-${group.vendorId}`} className="card stack">
                <div className="row-between">
                  <div className="row-wrap">
                    <span className="badge badge-food">Food Order</span>
                    <strong style={{ fontSize: "1.06rem" }}>{group.kitchen?.name || "Local Kitchen"}</strong>
                  </div>
                  <Link to={`/food/kitchen/${group.vendorId}`} className="text-xs font-bold text-primary">
                    + Add more
                  </Link>
                </div>

                {group.entries.map((entry, idx) => {
                  const { item, qty, cartKey } = entry;
                  const customSummary = [
                    entry.variantName || item.variantName,
                    ...(entry.addonNames || item.addonNames || []),
                  ].filter(Boolean).join(" • ");
                  return (
                    <div
                      key={cartKey || item.id}
                      className="row-between"
                      style={{
                        paddingBottom: idx < group.entries.length - 1 ? "1rem" : 0,
                        borderBottom: idx < group.entries.length - 1 ? "1px solid var(--border)" : "none",
                      }}
                    >
                      <div className="row" style={{ flex: "1 1 210px", minWidth: 0 }}>
                        <img
                          src={getDishImage(item, idx)}
                          alt={item.name}
                          style={{ width: 74, height: 66, borderRadius: 12, objectFit: "cover", flexShrink: 0 }}
                        />
                        <div className="stack-xs" style={{ minWidth: 0 }}>
                          <div className="row-wrap">
                            <strong style={{ fontSize: "0.96rem" }}>{item.name}</strong>
                            <span className={`badge ${item.isVeg ? "badge-veg" : "badge-nonveg"}`}>
                              {item.isVeg ? "Veg" : "Non-Veg"}
                            </span>
                          </div>
                          {customSummary && (
                            <span className="text-xs text-primary font-semibold">{customSummary}</span>
                          )}
                          <div className="row-wrap" style={{ gap: "0.6rem" }}>
                            <span className="text-xs text-muted">{formatCurrency(item.price)} each</span>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              style={{ padding: "0.1rem 0.35rem", fontSize: "0.73rem" }}
                              onClick={() => handleSaveForLater(entry)}
                            >
                              <Bookmark size={12} /> Save for later
                            </button>
                          </div>
                        </div>
                      </div>

                      <div className="row" style={{ marginLeft: "auto" }}>
                        <div className="qty-control">
                          <button type="button" onClick={() => adjustFoodQty(item, -1, null, cartKey)}>−</button>
                          <span>{qty}</span>
                          <button type="button" onClick={() => adjustFoodQty(item, 1, null, cartKey)}>+</button>
                        </div>
                        <strong style={{ minWidth: 66, textAlign: "right", fontSize: "0.96rem", fontVariantNumeric: "tabular-nums" }}>
                          {formatCurrency(item.price * qty)}
                        </strong>
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}

            {/* Unified Print Job in Cart */}
            {hasPrintJob && (
              <div className="card row-between">
                <div className="row" style={{ flex: 1, minWidth: 0 }}>
                  <span className="kpi-icon kpi-icon-indigo"><Printer size={20} /></span>
                  <div style={{ minWidth: 0 }}>
                    <div className="row-wrap">
                      <span className="badge badge-print">Print Job</span>
                      <strong>{draft.print.shop.name}</strong>
                    </div>
                    <div className="text-xs text-muted">
                      {draft.print.upload.originalName} • {draft.print.pages} pg × {draft.print.copies} ({draft.print.printType.toUpperCase()})
                    </div>
                  </div>
                </div>
                <div className="row">
                  <strong>{formatCurrency(printSubtotal)}</strong>
                  <button type="button" className="icon-btn" style={{ width: 32, height: 32 }} onClick={clearPrintDraft} aria-label="Remove print job">
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            )}

            {/* Unified Courier Parcel in Cart */}
            {hasCourierJob && (
              <div className="card row-between">
                <div className="row" style={{ flex: 1, minWidth: 0 }}>
                  <span className="kpi-icon kpi-icon-teal"><Package size={20} /></span>
                  <div style={{ minWidth: 0 }}>
                    <div className="row-wrap">
                      <span className="badge badge-courier">Courier Parcel</span>
                      <strong>{draft.courier.category} ({draft.courier.parcelSize})</strong>
                    </div>
                    <div className="text-xs text-muted">
                      {draft.courier.pickupLocation} → {draft.courier.dropLocation}
                    </div>
                  </div>
                </div>
                <div className="row">
                  <strong>{formatCurrency(courierSubtotal)}</strong>
                  <button type="button" className="icon-btn" style={{ width: 32, height: 32 }} onClick={clearCourierDraft} aria-label="Remove parcel">
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            )}

            <div className="row-wrap" style={{ gap: "0.65rem" }}>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => navigate("/food")}>
                <ArrowLeft size={14} /> Add Dishes from Another Kitchen
              </button>
              {!hasPrintJob && <Link to="/print" className="btn btn-ghost btn-sm">+ Add Print Job</Link>}
              {!hasCourierJob && <Link to="/courier" className="btn btn-ghost btn-sm">+ Add Parcel</Link>}
            </div>
          </div>

          <aside className="card stack sticky-aside">
            <h3 className="card-title">Bill &amp; Offers Summary</h3>

            {/* Coupon Input & Quick Apply */}
            <div className="stack-xs">
              <label className="text-xs font-bold text-muted" htmlFor="cart-coupon">
                <Tag size={12} style={{ display: "inline", marginRight: 4 }} /> Apply Coupon / Promo Code
              </label>
              <div className="row" style={{ gap: "0.45rem" }}>
                <input
                  id="cart-coupon"
                  className="input"
                  style={{ padding: "0.52rem 0.75rem", fontSize: "0.85rem", textTransform: "uppercase" }}
                  placeholder="e.g. SAVE30, FIRST50"
                  value={couponInput}
                  onChange={(e) => setCouponInput(e.target.value)}
                />
                {draft.offers?.couponCode ? (
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => applyCoupon("")}>
                    <X size={13} /> Clear
                  </button>
                ) : (
                  <button type="button" className="btn btn-dark btn-sm" onClick={() => applyCoupon(couponInput)}>
                    Apply
                  </button>
                )}
              </div>
              {coupons.length > 0 && (
                <div className="row-wrap" style={{ gap: "0.35rem", marginTop: "0.2rem" }}>
                  {coupons.slice(0, 4).map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className={`pill-btn ${draft.offers?.couponCode === c.code ? "active" : ""}`}
                      style={{ padding: "0.2rem 0.6rem", fontSize: "0.71rem" }}
                      onClick={() => applyCoupon(c.code)}
                    >
                      {c.code}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="divider" />

            <div className="stack-sm">
              <div className="summary-row">
                <span>Combined Subtotal</span>
                <span className="font-semibold">{formatCurrency(combinedSubtotal)}</span>
              </div>
              {preview?.autoDiscountAmount > 0 && (
                <div className="summary-row text-success">
                  <span>{preview.autoDiscountLabel}</span>
                  <span>−{formatCurrency(preview.autoDiscountAmount)}</span>
                </div>
              )}
              {preview?.couponDiscountAmount > 0 && (
                <div className="summary-row text-success">
                  <span>Coupon ({preview.couponCode})</span>
                  <span>−{formatCurrency(preview.couponDiscountAmount)}</span>
                </div>
              )}
              <div className="summary-row">
                <span>Delivery Fee</span>
                <span>
                  {preview
                    ? preview.deliveryFee === 0
                      ? <strong className="text-success">FREE</strong>
                      : formatCurrency(preview.deliveryFee)
                    : formatCurrency(settings?.baseDeliveryFee ?? 20)}
                </span>
              </div>
              <div className="summary-row">
                <span>Service Fee</span>
                <span>
                  {preview
                    ? preview.serviceFee === 0
                      ? <strong className="text-success">₹0 (Plus)</strong>
                      : formatCurrency(preview.serviceFee)
                    : formatCurrency(settings?.serviceFee ?? 10)}
                </span>
              </div>
              <div className="summary-total">
                <span>Estimated Total</span>
                <span className="text-primary">
                  {formatCurrency(
                    preview ? preview.totalAmount : combinedSubtotal + (settings?.baseDeliveryFee ?? 20) + (settings?.serviceFee ?? 10)
                  )}
                </span>
              </div>
            </div>

            {preview?.loyaltyPointsEarned > 0 && (
              <div className="alert alert-success text-xs">
                <CheckCircle2 size={15} style={{ flexShrink: 0 }} />
                <span>You&apos;ll earn <strong>+{preview.loyaltyPointsEarned} loyalty pts</strong> {preview.isPlus ? "(2× Plus bonus) " : ""}on this order!</span>
              </div>
            )}

            <button type="button" className="btn btn-primary btn-lg btn-block" onClick={handleContinue}>
              Continue to Delivery <ArrowRight size={16} />
            </button>

            <div className="alert alert-info text-xs">
              <ShieldCheck size={15} style={{ flexShrink: 0 }} />
              <span>Multi-kitchen orders split cleanly into tracked orders with a single checkout &amp; shared savings.</span>
            </div>
          </aside>
        </div>
      )}

      {/* Save for Later Shelf */}
      {savedItems.length > 0 && (
        <section className="stack" style={{ marginTop: "0.75rem" }}>
          <div className="row" style={{ gap: "0.45rem" }}>
            <Bookmark size={18} className="text-primary" />
            <h2>Saved for Later ({savedItems.length})</h2>
          </div>
          <div className="grid-auto-dishes">
            {savedItems.map((saved, idx) => (
              <article key={saved.id} className="product-tile">
                <img src={getDishImage(saved.dish, idx)} alt={saved.dish.name} />
                <div className="product-tile-body">
                  <strong className="text-sm">{saved.dish.name}</strong>
                  <span className="text-xs text-muted">{saved.kitchen.name} • Qty {saved.qty}</span>
                  <strong className="text-primary">{formatCurrency(saved.dish.price)}</strong>
                  <div className="row" style={{ marginTop: "auto", gap: "0.4rem", paddingTop: "0.4rem" }}>
                    <button type="button" className="btn btn-primary btn-sm" style={{ flex: 1 }} onClick={() => handleMoveToCart(saved)}>
                      Move to Cart
                    </button>
                    <button type="button" className="icon-btn" style={{ width: 32, height: 32 }} onClick={() => handleRemoveSaved(saved.id)} aria-label="Remove saved item">
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

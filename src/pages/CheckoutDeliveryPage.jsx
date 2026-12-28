import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, ArrowLeft, ArrowRight, Calendar, CheckCircle2, Gift, MapPin, ShieldCheck } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useOrderDraft } from "../context/OrderDraftContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { apiRequest } from "../lib/api.js";
import { formatCurrency, formatService } from "../lib/format.js";
import StepIndicator from "../components/StepIndicator.jsx";
import LocationMapPicker from "../components/LocationMapPicker.jsx";

const PREFERENCE_OPTIONS = [
  "Leave at door (Contactless)",
  "Do not ring doorbell",
  "Call on arrival",
  "Avoid plastic cutlery",
];

function getStepMeta(serviceType, totalCartCount) {
  if (totalCartCount > 1 || serviceType === "food") {
    return { steps: ["Browse", "Customize", "Unified Cart", "Delivery", "Payment"], current: 4, back: "/food/cart" };
  }
  if (serviceType === "courier") {
    return { steps: ["Locations", "Parcel", "Schedule", "Payment"], current: 3, back: "/courier/parcel" };
  }
  return { steps: ["Print Shop", "Upload & Options", "Delivery", "Payment"], current: 3, back: "/print/upload" };
}

export default function CheckoutDeliveryPage() {
  const { settings } = useAuth();
  const {
    draft,
    updateDelivery,
    updateOffers,
    foodItemCount,
    foodSubtotal,
    hasPrintJob,
    hasCourierJob,
    totalCartCount,
  } = useOrderDraft();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [addresses, setAddresses] = useState([]);
  const [dropLocation, setDropLocation] = useState(
    draft.serviceType === "courier" && !foodItemCount && !hasPrintJob
      ? draft.courier.dropLocation
      : draft.delivery.dropLocation
  );
  const [dropCoords, setDropCoords] = useState(
    draft.serviceType === "courier" && !foodItemCount && !hasPrintJob
      ? draft.courier.dropCoords
      : draft.delivery.dropCoords
  );
  const [scheduledFor, setScheduledFor] = useState(draft.delivery.scheduledFor || "");
  const [specialInstructions, setSpecialInstructions] = useState(draft.delivery.specialInstructions || "");
  const [isGift, setIsGift] = useState(Boolean(draft.offers?.isGift));
  const [giftMessage, setGiftMessage] = useState(draft.offers?.giftMessage || "");
  const [prefs, setPrefs] = useState(draft.offers?.deliveryPreferences || []);
  const [addrError, setAddrError] = useState("");
  const [geofence, setGeofence] = useState(null);
  const [pricing, setPricing] = useState(null);

  const isValidDraft = totalCartCount > 0;

  useEffect(() => {
    if (!isValidDraft) {
      navigate("/dashboard", { replace: true });
      return;
    }
    apiRequest("/addresses")
      .then((data) => {
        const list = data.addresses || [];
        setAddresses(list);
        if (!dropLocation && list.length > 0) {
          const def = list.find((a) => a.isDefault) || list[0];
          setDropLocation(def.addressLine);
          if (!dropCoords && def.lat !== null && def.lng !== null) {
            setDropCoords({ lat: def.lat, lng: def.lng });
          }
        }
      })
      .catch(() => {});
  }, [isValidDraft, navigate]);

  const printSubtotal = hasPrintJob
    ? (() => {
        const { shop, pages, copies, printType, doubleSided, binding } = draft.print;
        const rate = printType === "color" ? shop.rates.colorPerPage : shop.rates.bwPerPage;
        return Number((pages * copies * rate * (doubleSided ? 0.9 : 1) + (binding ? shop.rates.bindingFee * copies : 0)).toFixed(2));
      })()
    : 0;
  const courierSubtotal = hasCourierJob
    ? (() => {
        const fees = { small: settings?.courierSmallFee ?? 35, medium: settings?.courierMediumFee ?? 65, large: settings?.courierLargeFee ?? 110 };
        return (fees[draft.courier.parcelSize] ?? 35) + (draft.courier.fragile ? 15 : 0);
      })()
    : 0;
  const subtotal = Number((foodSubtotal + printSubtotal + courierSubtotal).toFixed(2));

  // Live server-side geofence + pricing check whenever coordinates or gift toggle change
  useEffect(() => {
    apiRequest("/offers/preview", {
      method: "POST",
      body: JSON.stringify({
        subtotal,
        serviceType: totalCartCount > 1 ? "bundle" : draft.serviceType || "food",
        couponCode: draft.offers?.couponCode || "",
        redeemPoints: draft.offers?.redeemPoints || 0,
        tipAmount: draft.offers?.tipAmount || 0,
        isGift,
        dropLat: dropCoords?.lat ?? null,
        dropLng: dropCoords?.lng ?? null,
      }),
    })
      .then((res) => {
        setPricing(res.pricing);
        setGeofence(res.geofence);
      })
      .catch(() => {});
  }, [subtotal, totalCartCount, draft.serviceType, draft.offers, isGift, dropCoords]);

  if (!isValidDraft) return null;

  const meta = getStepMeta(draft.serviceType, totalCartCount);
  const outOfRange = Boolean(geofence?.checked && !geofence.allowed);

  const togglePref = (label) => {
    setPrefs((prev) => (prev.includes(label) ? prev.filter((p) => p !== label) : [...prev, label]));
  };

  const handleNext = (e) => {
    e.preventDefault();
    const targetDrop = dropLocation.trim();
    if (!targetDrop) {
      setAddrError("Please choose a saved address or pin your delivery address below.");
      toast("Enter a delivery address to continue.", "error");
      return;
    }
    if (outOfRange) {
      toast(`Selected address is ${geofence.distanceKm} km away (outside our ${geofence.radiusKm} km radius).`, "error");
      return;
    }
    setAddrError("");
    updateDelivery({
      dropLocation: targetDrop,
      dropCoords: dropCoords || null,
      scheduledFor,
      specialInstructions: specialInstructions.trim(),
    });
    updateOffers({
      isGift,
      giftMessage: isGift ? giftMessage.trim() : "",
      deliveryPreferences: prefs,
    });
    navigate("/checkout/payment");
  };

  return (
    <div className="wrap stack-lg flow-page" style={{ paddingTop: "1.75rem", paddingBottom: "3rem" }}>
      <div>
        <h1 className="page-title">Delivery Address &amp; Preferences</h1>
        <p className="page-subtitle">Confirm geofenced drop-off, contactless delivery preferences, and optional gift wrap.</p>
      </div>

      <StepIndicator steps={meta.steps} currentStep={meta.current} />

      <form className="flow-grid" noValidate onSubmit={handleNext}>
        <div className="card stack-lg">
          <div className="field">
            <label htmlFor="chk-addr">
              <MapPin size={13} style={{ display: "inline", marginRight: 4 }} />
              Pin Delivery Location on Map
            </label>
            <LocationMapPicker
              coords={dropCoords}
              address={dropLocation}
              height={300}
              onChange={(loc) => {
                setDropCoords({ lat: loc.lat, lng: loc.lng });
                setDropLocation(loc.address);
                setAddrError("");
              }}
            />

            {/* Strict Geofence Status Pill */}
            {geofence?.checked && (
              <div className={`alert ${geofence.allowed ? "alert-success" : "alert-error"} text-xs`} style={{ marginTop: "0.45rem" }}>
                {geofence.allowed ? <CheckCircle2 size={16} style={{ flexShrink: 0 }} /> : <AlertTriangle size={16} style={{ flexShrink: 0 }} />}
                <span>
                  {geofence.allowed
                    ? `Within delivery zone! (${geofence.distanceKm} km from hub — max ${geofence.radiusKm} km)`
                    : `Out of delivery zone: ${geofence.distanceKm} km away (strict limit is ${geofence.radiusKm} km). Pick a closer address to proceed.`}
                </span>
              </div>
            )}

            {addresses.length > 0 && (
              <div className="pill-group" style={{ marginTop: "0.45rem", marginBottom: "0.25rem" }}>
                {addresses.map((addr) => (
                  <button
                    key={addr.id}
                    type="button"
                    className={`pill-btn ${dropLocation === addr.addressLine ? "active" : ""}`}
                    onClick={() => {
                      setDropLocation(addr.addressLine);
                      setDropCoords(addr.lat !== null && addr.lng !== null ? { lat: addr.lat, lng: addr.lng } : null);
                      setAddrError("");
                    }}
                  >
                    {addr.label}
                  </button>
                ))}
              </div>
            )}
            <textarea
              id="chk-addr"
              className={`textarea ${addrError ? "error" : ""}`}
              placeholder="Hostel block, room/flat number, street, landmark"
              value={dropLocation}
              onChange={(e) => {
                setDropLocation(e.target.value);
                setAddrError("");
              }}
            />
            {addrError && <span className="field-error">{addrError}</span>}
          </div>

          {/* Contactless & Delivery Preferences */}
          <div className="stack-xs">
            <label className="text-sm font-bold text-secondary">Delivery Preferences</label>
            <div className="grid-2" style={{ gap: "0.55rem" }}>
              {PREFERENCE_OPTIONS.map((opt) => (
                <label key={opt} className="option-row" style={{ padding: "0.62rem 0.85rem" }}>
                  <input
                    type="checkbox"
                    checked={prefs.includes(opt)}
                    onChange={() => togglePref(opt)}
                    style={{ width: 16, height: 16, accentColor: "var(--primary)" }}
                  />
                  <span className="text-sm font-semibold">{opt}</span>
                </label>
              ))}
            </div>
          </div>

          {/* Gift Wrap & Note */}
          <div className="card stack-sm" style={{ background: isGift ? "var(--primary-soft)" : "var(--surface-alt)", boxShadow: "none" }}>
            <label className="checkbox-row">
              <input type="checkbox" checked={isGift} onChange={(e) => setIsGift(e.target.checked)} />
              <Gift size={16} className="text-primary" />
              <span className="font-bold">Add Gift Wrapping &amp; Message (+₹20)</span>
            </label>
            {isGift && (
              <textarea
                className="textarea"
                style={{ minHeight: 68, background: "#fff" }}
                maxLength={240}
                placeholder="Write a warm note for the recipient..."
                value={giftMessage}
                onChange={(e) => setGiftMessage(e.target.value)}
              />
            )}
          </div>

          <div className="field">
            <label htmlFor="chk-sched">
              <Calendar size={13} style={{ display: "inline", marginRight: 4 }} />
              Schedule Delivery Time (leave blank for ASAP)
            </label>
            <input
              id="chk-sched"
              type="datetime-local"
              className="input"
              value={scheduledFor}
              onChange={(e) => setScheduledFor(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="chk-notes">Special Instructions (optional)</label>
            <textarea
              id="chk-notes"
              className="textarea"
              placeholder="Gate instructions, spice level, printing note, or fragile handling note..."
              value={specialInstructions}
              onChange={(e) => setSpecialInstructions(e.target.value)}
            />
          </div>

          <div className="flow-actions">
            <button type="button" className="btn btn-outline" onClick={() => navigate(meta.back)}>
              <ArrowLeft size={16} /> Back
            </button>
            <button type="submit" className="btn btn-primary btn-lg" disabled={outOfRange}>
              Continue to Payment <ArrowRight size={16} />
            </button>
          </div>
        </div>

        <aside className="card stack sticky-aside">
          <h3 className="card-title">Order Snapshot</h3>
          <div className="stack-sm">
            <div className="summary-row">
              <span>Service</span>
              <strong>{totalCartCount > 1 && hasPrintJob ? "Unified Bundle" : formatService(draft.serviceType || "food")}</strong>
            </div>
            <div className="summary-row">
              <span>Items / Charge</span>
              <span>{formatCurrency(subtotal)}</span>
            </div>
            {pricing?.autoDiscountAmount > 0 && (
              <div className="summary-row text-success">
                <span>{pricing.autoDiscountLabel}</span>
                <span>−{formatCurrency(pricing.autoDiscountAmount)}</span>
              </div>
            )}
            {pricing?.couponDiscountAmount > 0 && (
              <div className="summary-row text-success">
                <span>Coupon ({pricing.couponCode})</span>
                <span>−{formatCurrency(pricing.couponDiscountAmount)}</span>
              </div>
            )}
            {isGift && (
              <div className="summary-row">
                <span>Gift Wrap &amp; Note</span>
                <span>{formatCurrency(20)}</span>
              </div>
            )}
            <div className="summary-row">
              <span>Delivery Fee</span>
              <span>{pricing?.deliveryFee === 0 ? <strong className="text-success">FREE</strong> : formatCurrency(pricing?.deliveryFee ?? settings?.baseDeliveryFee ?? 20)}</span>
            </div>
            <div className="summary-row">
              <span>Service Fee</span>
              <span>{formatCurrency(pricing?.serviceFee ?? settings?.serviceFee ?? 10)}</span>
            </div>
            <div className="summary-total">
              <span>Total Payable</span>
              <span className="text-primary">{formatCurrency(pricing?.totalAmount ?? subtotal + 30)}</span>
            </div>
          </div>
          <div className="alert alert-info text-xs">
            <ShieldCheck size={15} style={{ flexShrink: 0 }} />
            <span>Next step: add an optional rider tip, redeem loyalty points &amp; pay via Razorpay or COD.</span>
          </div>
        </aside>
      </form>
    </div>
  );
}

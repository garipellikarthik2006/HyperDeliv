import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, ArrowRight, Package, ShieldCheck } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useOrderDraft } from "../context/OrderDraftContext.jsx";
import { formatCurrency } from "../lib/format.js";
import StepIndicator from "../components/StepIndicator.jsx";

const COURIER_STEPS = ["Locations", "Parcel", "Schedule", "Payment"];

export default function CourierParcelPage() {
  const { settings } = useAuth();
  const { draft, updateCourier, setServiceType } = useOrderDraft();
  const navigate = useNavigate();

  const [parcelSize, setParcelSize] = useState(draft.courier.parcelSize || "small");
  const [category, setCategory] = useState(draft.courier.category || "Documents");
  const [weightKg, setWeightKg] = useState(draft.courier.weightKg || "1");
  const [fragile, setFragile] = useState(Boolean(draft.courier.fragile));

  useEffect(() => {
    if (!draft.courier.pickupLocation || !draft.courier.dropLocation) {
      navigate("/courier", { replace: true });
    }
  }, [draft.courier.pickupLocation, draft.courier.dropLocation, navigate]);

  const tiers = [
    { id: "small", label: "Small Parcel", range: "Up to 1 kg", fee: settings?.courierSmallFee ?? 35 },
    { id: "medium", label: "Medium Parcel", range: "1 – 5 kg", fee: settings?.courierMediumFee ?? 65 },
    { id: "large", label: "Large Parcel", range: "5 – 15 kg", fee: settings?.courierLargeFee ?? 110 },
  ];
  const activeTier = tiers.find((t) => t.id === parcelSize) || tiers[0];
  const deliveryFee = settings?.baseDeliveryFee ?? 20;
  const serviceFee = settings?.serviceFee ?? 10;
  const parcelCharge = activeTier.fee + (fragile ? 15 : 0);
  const estimatedTotal = parcelCharge + deliveryFee + serviceFee;

  const handleNext = (e) => {
    e.preventDefault();
    updateCourier({ parcelSize, category, weightKg, fragile });
    setServiceType("courier");
    navigate("/checkout/delivery");
  };

  return (
    <div className="wrap stack-lg flow-page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Parcel Size &amp; Category</h1>
          <p className="page-subtitle">Step 2: Choose parcel dimensions and special handling options.</p>
        </div>
      </div>

      <StepIndicator steps={COURIER_STEPS} currentStep={2} />

      <form className="flow-grid" onSubmit={handleNext}>
        <div className="card stack-lg">
          <div className="tier-grid">
            {tiers.map((tier) => (
              <button
                key={tier.id}
                type="button"
                className={`tier-card ${parcelSize === tier.id ? "selected" : ""}`}
                onClick={() => setParcelSize(tier.id)}
              >
                <Package size={26} style={{ margin: "0 auto 0.5rem", color: "var(--teal)" }} />
                <div className="font-bold text-sm">{tier.label}</div>
                <div className="text-xs text-muted">{tier.range}</div>
                <div className="font-bold text-primary" style={{ marginTop: "0.35rem", fontSize: "1.05rem" }}>
                  {formatCurrency(tier.fee)}
                </div>
              </button>
            ))}
          </div>

          <div className="grid-2">
            <div className="field">
              <label htmlFor="p-cat">Parcel Category</label>
              <select id="p-cat" className="select" value={category} onChange={(e) => setCategory(e.target.value)}>
                <option>Documents</option>
                <option>Electronics</option>
                <option>Keys &amp; Essentials</option>
                <option>Clothing / Gifts</option>
                <option>Books / Stationery</option>
                <option>Groceries</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="p-weight">Approximate Weight (kg)</label>
              <input
                id="p-weight"
                type="number"
                min="0.1"
                max="15"
                step="0.1"
                className="input"
                value={weightKg}
                onChange={(e) => setWeightKg(e.target.value)}
              />
            </div>
          </div>

          <label className="checkbox-row">
            <input type="checkbox" checked={fragile} onChange={(e) => setFragile(e.target.checked)} />
            <span>Fragile item — extra careful handling (+₹15)</span>
          </label>

          <div className="flow-actions">
            <button type="button" className="btn btn-outline" onClick={() => navigate("/courier")}>
              <ArrowLeft size={16} /> Back to Locations
            </button>
            <button type="submit" className="btn btn-teal btn-lg">
              Continue to Schedule <ArrowRight size={16} />
            </button>
          </div>
        </div>

        <aside className="card stack sticky-aside">
          <h3 className="card-title">Route &amp; Fare Estimate</h3>
          <div className="route-endpoint-card">
            <span className="route-endpoint-dot pickup" />
            <div className="stack-xs" style={{ gap: "0.15rem" }}>
              <span className="text-xs font-bold text-muted">PICKUP</span>
              <span className="text-sm font-semibold">{draft.courier.pickupLocation}</span>
            </div>
          </div>
          <div className="route-endpoint-card">
            <span className="route-endpoint-dot drop" />
            <div className="stack-xs" style={{ gap: "0.15rem" }}>
              <span className="text-xs font-bold text-muted">DROP-OFF • {draft.courier.recipientName}</span>
              <span className="text-sm font-semibold">{draft.courier.dropLocation}</span>
            </div>
          </div>
          <div className="divider" />
          <div className="stack-sm">
            <div className="summary-row">
              <span>{activeTier.label}</span>
              <span>{formatCurrency(activeTier.fee)}</span>
            </div>
            {fragile && (
              <div className="summary-row">
                <span>Fragile handling</span>
                <span>{formatCurrency(15)}</span>
              </div>
            )}
            <div className="summary-row">
              <span>Delivery Fee</span>
              <span>{formatCurrency(deliveryFee)}</span>
            </div>
            <div className="summary-row">
              <span>Service Fee</span>
              <span>{formatCurrency(serviceFee)}</span>
            </div>
            <div className="summary-total">
              <span>Estimated Total</span>
              <span className="text-primary">{formatCurrency(estimatedTotal)}</span>
            </div>
          </div>
          <div className="alert alert-info text-xs">
            <ShieldCheck size={15} style={{ flexShrink: 0 }} />
            <span>Final bill is confirmed server-side before Razorpay or COD checkout.</span>
          </div>
        </aside>
      </form>
    </div>
  );
}

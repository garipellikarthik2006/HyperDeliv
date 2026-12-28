import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, Clock, MapPin, Package, ShieldCheck } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useOrderDraft } from "../context/OrderDraftContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { apiRequest } from "../lib/api.js";
import { formatCurrency } from "../lib/format.js";
import { MEDIA } from "../lib/media.js";
import StepIndicator from "../components/StepIndicator.jsx";
import LocationMapPicker from "../components/LocationMapPicker.jsx";

const COURIER_STEPS = ["Locations", "Parcel", "Schedule", "Payment"];

export default function CourierLocationsPage() {
  const { user, settings } = useAuth();
  const { draft, updateCourier } = useOrderDraft();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [addresses, setAddresses] = useState([]);
  const [activePinMode, setActivePinMode] = useState("pickup");
  const [form, setForm] = useState({
    pickupLocation: draft.courier.pickupLocation || "",
    pickupCoords: draft.courier.pickupCoords || null,
    dropLocation: draft.courier.dropLocation || "",
    dropCoords: draft.courier.dropCoords || null,
    recipientName: draft.courier.recipientName || "",
    recipientPhone: draft.courier.recipientPhone || user?.phone || "",
  });
  const [errors, setErrors] = useState({});

  useEffect(() => {
    apiRequest("/addresses")
      .then((data) => {
        const list = data.addresses || [];
        setAddresses(list);
        if (!form.pickupLocation && list.length > 0) {
          const def = list.find((a) => a.isDefault) || list[0];
          setForm((prev) => ({
            ...prev,
            pickupLocation: def.addressLine,
            pickupCoords:
              def.lat !== null && def.lng !== null ? { lat: def.lat, lng: def.lng } : prev.pickupCoords,
          }));
        }
      })
      .catch(() => {});
  }, []);

  const handleNext = (e) => {
    e.preventDefault();
    const nextErr = {};
    if (!form.pickupLocation.trim()) nextErr.pickupLocation = "Please enter a pickup address.";
    if (!form.dropLocation.trim()) nextErr.dropLocation = "Please enter a drop-off address.";
    if (!form.recipientName.trim()) nextErr.recipientName = "Enter the recipient's name.";
    if (!form.recipientPhone.trim()) nextErr.recipientPhone = "Enter a contact number.";
    setErrors(nextErr);
    if (Object.keys(nextErr).length > 0) {
      toast("Please fill in the highlighted fields.", "error");
      return;
    }

    updateCourier({
      pickupLocation: form.pickupLocation.trim(),
      pickupCoords: form.pickupCoords,
      dropLocation: form.dropLocation.trim(),
      dropCoords: form.dropCoords,
      recipientName: form.recipientName.trim(),
      recipientPhone: form.recipientPhone.trim(),
    });
    navigate("/courier/parcel");
  };

  return (
    <div className="wrap stack-lg">
      <div className="kitchen-cover">
        <img src={MEDIA.serviceCourier} alt="Express local parcel courier" />
        <div className="kitchen-cover-overlay" />
        <div className="kitchen-cover-content">
          <div className="stack-xs">
            <h1 style={{ fontSize: "clamp(1.7rem, 3vw, 2.45rem)" }}>Send a Local Parcel</h1>
            <p className="text-sm" style={{ color: "rgba(248,250,252,0.86)" }}>
              Door-to-door pickup for keys, documents, gadgets, gifts &amp; everyday packages.
            </p>
          </div>
          <span className="badge" style={{ background: "rgba(255,255,255,0.95)", color: "#111318" }}>
            OTP-secured handover
          </span>
        </div>
      </div>

      <StepIndicator steps={COURIER_STEPS} currentStep={1} />

      {settings && !settings.serviceCourierEnabled && (
        <div className="alert alert-warning">
          Courier service is temporarily paused by the administrator.
        </div>
      )}

      <div className="flow-grid">
        <form className="card stack-lg" noValidate onSubmit={handleNext}>
          <div className="stack-sm">
            <div className="row-between">
              <h3 className="card-title">Pin Pickup &amp; Drop-off on Map</h3>
              <div className="map-mode-toggle" role="group" aria-label="Choose which pin to place">
                <button
                  type="button"
                  className={`map-mode-btn ${activePinMode === "pickup" ? "active-pickup" : ""}`}
                  onClick={() => setActivePinMode("pickup")}
                >
                  <MapPin size={13} /> Pickup Pin
                </button>
                <button
                  type="button"
                  className={`map-mode-btn ${activePinMode === "drop" ? "active-drop" : ""}`}
                  onClick={() => setActivePinMode("drop")}
                >
                  <MapPin size={13} /> Drop-off Pin
                </button>
              </div>
            </div>

            <LocationMapPicker
              coords={activePinMode === "pickup" ? form.pickupCoords : form.dropCoords}
              address={activePinMode === "pickup" ? form.pickupLocation : form.dropLocation}
              secondaryCoords={activePinMode === "pickup" ? form.dropCoords : form.pickupCoords}
              pinVariant={activePinMode}
              height={320}
              hint={
                activePinMode === "pickup"
                  ? "Green pin: click map or search for pickup spot"
                  : "Orange pin: click map or search for drop-off spot"
              }
              onChange={(loc) => {
                if (activePinMode === "pickup") {
                  setForm((prev) => ({
                    ...prev,
                    pickupLocation: loc.address,
                    pickupCoords: { lat: loc.lat, lng: loc.lng },
                  }));
                  setErrors((p) => ({ ...p, pickupLocation: "" }));
                } else {
                  setForm((prev) => ({
                    ...prev,
                    dropLocation: loc.address,
                    dropCoords: { lat: loc.lat, lng: loc.lng },
                  }));
                  setErrors((p) => ({ ...p, dropLocation: "" }));
                }
              }}
            />
          </div>

          {addresses.length > 0 && (
            <div className="stack-xs">
              <span className="text-xs font-bold text-muted">Quick-fill pickup from saved addresses</span>
              <div className="pill-group">
                {addresses.map((addr) => (
                  <button
                    key={addr.id}
                    type="button"
                    className={`pill-btn ${form.pickupLocation === addr.addressLine ? "active" : ""}`}
                    onClick={() => {
                      setForm((prev) => ({
                        ...prev,
                        pickupLocation: addr.addressLine,
                        pickupCoords:
                          addr.lat !== null && addr.lng !== null
                            ? { lat: addr.lat, lng: addr.lng }
                            : null,
                      }));
                      setErrors((prev) => ({ ...prev, pickupLocation: "" }));
                    }}
                  >
                    {addr.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid-2">
            <div className="field">
              <label htmlFor="c-pickup">
                <MapPin size={13} style={{ display: "inline", marginRight: 4 }} /> Pickup Address
              </label>
              <input
                id="c-pickup"
                className={`input ${errors.pickupLocation ? "error" : ""}`}
                placeholder="Building, room/flat, street, area"
                value={form.pickupLocation}
                onFocus={() => setActivePinMode("pickup")}
                onChange={(e) => {
                  setForm({ ...form, pickupLocation: e.target.value });
                  setErrors((p) => ({ ...p, pickupLocation: "" }));
                }}
              />
              {errors.pickupLocation && <span className="field-error">{errors.pickupLocation}</span>}
            </div>

            <div className="field">
              <label htmlFor="c-drop">
                <MapPin size={13} style={{ display: "inline", marginRight: 4 }} /> Drop-off Address
              </label>
              <input
                id="c-drop"
                className={`input ${errors.dropLocation ? "error" : ""}`}
                placeholder="Destination street, landmark, office/room"
                value={form.dropLocation}
                onFocus={() => setActivePinMode("drop")}
                onChange={(e) => {
                  setForm({ ...form, dropLocation: e.target.value });
                  setErrors((p) => ({ ...p, dropLocation: "" }));
                }}
              />
              {errors.dropLocation && <span className="field-error">{errors.dropLocation}</span>}
            </div>
          </div>

          <div className="grid-2">
            <div className="field">
              <label htmlFor="c-rname">Recipient Name</label>
              <input
                id="c-rname"
                className={`input ${errors.recipientName ? "error" : ""}`}
                placeholder="Who will receive it?"
                value={form.recipientName}
                onChange={(e) => {
                  setForm({ ...form, recipientName: e.target.value });
                  setErrors((p) => ({ ...p, recipientName: "" }));
                }}
              />
              {errors.recipientName && <span className="field-error">{errors.recipientName}</span>}
            </div>
            <div className="field">
              <label htmlFor="c-rphone">Recipient Phone</label>
              <input
                id="c-rphone"
                className={`input ${errors.recipientPhone ? "error" : ""}`}
                placeholder="+91 98765 43210"
                value={form.recipientPhone}
                onChange={(e) => {
                  setForm({ ...form, recipientPhone: e.target.value });
                  setErrors((p) => ({ ...p, recipientPhone: "" }));
                }}
              />
              {errors.recipientPhone && <span className="field-error">{errors.recipientPhone}</span>}
            </div>
          </div>

          <div className="flow-actions" style={{ justifyContent: "flex-end" }}>
            <button
              type="submit"
              className="btn btn-teal btn-lg"
              disabled={settings && !settings.serviceCourierEnabled}
            >
              Next: Parcel Details <ArrowRight size={16} />
            </button>
          </div>
        </form>

        <aside className="card stack sticky-aside">
          <h3 className="card-title">Transparent Local Pricing</h3>
          <div className="stack-sm">
            {[
              { label: "Small Parcel (up to 1 kg)", price: settings?.courierSmallFee ?? 35 },
              { label: "Medium Parcel (1 – 5 kg)", price: settings?.courierMediumFee ?? 65 },
              { label: "Large Parcel (5 – 15 kg)", price: settings?.courierLargeFee ?? 110 },
            ].map((row) => (
              <div key={row.label} className="summary-row" style={{ padding: "0.45rem 0", borderBottom: "1px solid var(--border)" }}>
                <span>{row.label}</span>
                <strong>{formatCurrency(row.price)}</strong>
              </div>
            ))}
          </div>
          <div className="trust-list">
            <div className="trust-item">
              <Clock size={16} className="text-primary" style={{ flexShrink: 0, marginTop: 2 }} />
              <span>Pickup within minutes inside our {settings?.deliveryRadiusKm ?? 8} km hyperlocal radius.</span>
            </div>
            <div className="trust-item">
              <Package size={16} className="text-primary" style={{ flexShrink: 0, marginTop: 2 }} />
              <span>Live step-by-step tracking from pickup through doorstep drop.</span>
            </div>
            <div className="trust-item">
              <ShieldCheck size={16} className="text-success" style={{ flexShrink: 0, marginTop: 2 }} />
              <span>Every parcel delivery is protected by a 4-digit handover OTP.</span>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

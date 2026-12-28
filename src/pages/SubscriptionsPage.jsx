import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CalendarClock, Pause, Play, Plus, Trash2, Zap } from "lucide-react";
import { useToast } from "../context/ToastContext.jsx";
import { apiRequest } from "../lib/api.js";
import { formatCurrency } from "../lib/format.js";
import LocationMapPicker from "../components/LocationMapPicker.jsx";

export default function SubscriptionsPage() {
  const { toast } = useToast();
  const navigate = useNavigate();

  const [subs, setSubs] = useState([]);
  const [kitchens, setKitchens] = useState([]);
  const [addresses, setAddresses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    vendorId: "",
    menuItemId: "",
    qty: 1,
    planType: "daily",
    deliveryTime: "12:30",
    dropLocation: "",
    dropCoords: null,
  });

  const loadAll = useCallback(async () => {
    try {
      const [sRes, kRes, aRes] = await Promise.all([
        apiRequest("/subscriptions"),
        apiRequest("/catalog/kitchens"),
        apiRequest("/addresses").catch(() => ({ addresses: [] })),
      ]);
      setSubs(sRes.subscriptions || []);
      const kList = kRes.kitchens || [];
      setKitchens(kList);
      const aList = aRes.addresses || [];
      setAddresses(aList);
      if (!form.dropLocation && aList.length > 0) {
        const def = aList.find((a) => a.isDefault) || aList[0];
        setForm((prev) => ({
          ...prev,
          dropLocation: def.addressLine,
          dropCoords: def.lat !== null && def.lng !== null ? { lat: def.lat, lng: def.lng } : null,
        }));
      }
      if (!form.vendorId && kList.length > 0) {
        setForm((prev) => ({
          ...prev,
          vendorId: String(kList[0].id),
          menuItemId: String(kList[0].menu?.[0]?.id || ""),
        }));
      }
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const activeKitchen = kitchens.find((k) => String(k.id) === String(form.vendorId));
  const menuOptions = activeKitchen?.menu || [];

  const createPlan = async (e) => {
    e.preventDefault();
    if (!form.menuItemId || !form.dropLocation.trim()) {
      toast("Pick a dish and delivery address.", "error");
      return;
    }
    setSaving(true);
    try {
      await apiRequest("/subscriptions", {
        method: "POST",
        body: JSON.stringify({
          menuItemId: Number(form.menuItemId),
          qty: Number(form.qty) || 1,
          planType: form.planType,
          deliveryTime: form.deliveryTime,
          dropLocation: form.dropLocation.trim(),
          dropLat: form.dropCoords?.lat ?? null,
          dropLng: form.dropCoords?.lng ?? null,
        }),
      });
      toast("Recurring meal plan created (10% off every meal)!", "success");
      loadAll();
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const updateStatus = async (id, status) => {
    try {
      await apiRequest(`/subscriptions/${id}`, { method: "PATCH", body: JSON.stringify({ status }) });
      toast(`Plan marked ${status}.`, "info");
      loadAll();
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const dispatchNow = async (sub) => {
    try {
      const res = await apiRequest(`/subscriptions/${sub.id}/dispatch-now`, { method: "POST" });
      toast(`Dispatched order ${res.orderCode} with ₹${res.autoDiscount} plan discount!`, "success");
      navigate(`/tracking/${res.orderCode}`);
    } catch (err) {
      toast(err.message, "error");
    }
  };

  if (loading) {
    return (
      <div className="wrap spinner-center">
        <div className="spinner" />
      </div>
    );
  }

  return (
    <div className="wrap stack-xl">
      <section className="portal-banner">
        <div>
          <div className="portal-banner-eyebrow">
            <CalendarClock size={13} /> Recurring Meal Plans
          </div>
          <h1>Daily Tiffin &amp; Bulk Subscriptions</h1>
          <p>Automate your daily lunch/dinner schedule and save a flat 10% on every recurring meal order.</p>
        </div>
        <span className="portal-status-pill text-sm font-bold">
          {subs.filter((s) => s.status === "active").length} active plans
        </span>
      </section>

      <div className="split-layout">
        <div className="stack">
          <h2>Your Meal Plans ({subs.length})</h2>
          {subs.length === 0 ? (
            <div className="card empty-state">
              <CalendarClock size={40} />
              <h3>No active tiffin plans yet</h3>
              <p className="text-sm">Set up a Daily, Weekdays, or Weekly meal plan on the right to save 10% automatically.</p>
            </div>
          ) : (
            subs.map((sub) => (
              <article key={sub.id} className={`order-ticket status-${sub.status === "active" ? "delivered" : sub.status === "paused" ? "pending" : "cancelled"} stack-sm`}>
                <div className="row-between">
                  <div className="row-wrap">
                    <strong style={{ fontSize: "1.06rem" }}>{sub.dishName} × {sub.qty}</strong>
                    <span className={`badge ${sub.status === "active" ? "badge-success" : sub.status === "paused" ? "badge-pending" : "badge-danger"}`}>
                      {sub.status}
                    </span>
                    <span className="badge badge-info">{sub.discountPct}% Plan Discount</span>
                  </div>
                  <strong className="text-primary">
                    {formatCurrency((sub.unitPrice * sub.qty * (100 - sub.discountPct)) / 100)} / meal
                  </strong>
                </div>
                <div className="text-xs text-muted">
                  <strong>{sub.kitchenName}</strong> • {sub.planType} at <strong>{sub.deliveryTime}</strong> • Next: {String(sub.nextDeliveryDate).slice(0, 10)}
                </div>
                <div className="text-xs text-secondary">Drop-off: {sub.dropLocation}</div>
                <div className="row-wrap order-ticket-footer" style={{ justifyContent: "flex-end" }}>
                  {sub.status !== "cancelled" && (
                    <>
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => dispatchNow(sub)}>
                        <Zap size={13} /> Dispatch Next Meal Now
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() => updateStatus(sub.id, sub.status === "active" ? "paused" : "active")}
                      >
                        {sub.status === "active" ? <><Pause size={13} /> Pause</> : <><Play size={13} /> Resume</>}
                      </button>
                      <button type="button" className="btn btn-danger btn-sm" onClick={() => updateStatus(sub.id, "cancelled")}>
                        <Trash2 size={13} /> Cancel
                      </button>
                    </>
                  )}
                </div>
              </article>
            ))
          )}
        </div>

        <form className="card stack sticky-aside" onSubmit={createPlan}>
          <h3><Plus size={16} style={{ display: "inline", marginRight: 5 }} /> Start Recurring Tiffin Plan</h3>
          <div className="field">
            <label>Kitchen</label>
            <select
              className="select"
              value={form.vendorId}
              onChange={(e) => {
                const nextK = kitchens.find((k) => String(k.id) === e.target.value);
                setForm({
                  ...form,
                  vendorId: e.target.value,
                  menuItemId: String(nextK?.menu?.[0]?.id || ""),
                });
              }}
            >
              {kitchens.map((k) => (
                <option key={k.id} value={k.id}>{k.name}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Meal / Dish</label>
            <select
              className="select"
              value={form.menuItemId}
              onChange={(e) => setForm({ ...form, menuItemId: e.target.value })}
            >
              {menuOptions.map((m) => (
                <option key={m.id} value={m.id}>{m.name} ({formatCurrency(m.price)})</option>
              ))}
            </select>
          </div>
          <div className="grid-3">
            <div className="field">
              <label>Qty</label>
              <input type="number" min={1} max={20} className="input" value={form.qty} onChange={(e) => setForm({ ...form, qty: Number(e.target.value) || 1 })} />
            </div>
            <div className="field">
              <label>Schedule</label>
              <select className="select" value={form.planType} onChange={(e) => setForm({ ...form, planType: e.target.value })}>
                <option value="daily">Daily</option>
                <option value="weekdays">Weekdays</option>
                <option value="weekly">Weekly</option>
              </select>
            </div>
            <div className="field">
              <label>Time</label>
              <input type="time" className="input" value={form.deliveryTime} onChange={(e) => setForm({ ...form, deliveryTime: e.target.value })} />
            </div>
          </div>

          {addresses.length > 0 && (
            <div className="pill-group">
              {addresses.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  className={`pill-btn ${form.dropLocation === a.addressLine ? "active" : ""}`}
                  onClick={() => setForm({
                    ...form,
                    dropLocation: a.addressLine,
                    dropCoords: a.lat !== null && a.lng !== null ? { lat: a.lat, lng: a.lng } : null,
                  })}
                >
                  {a.label}
                </button>
              ))}
            </div>
          )}

          <div className="field">
            <label>Delivery Address (pinned for geofence check)</label>
            <LocationMapPicker
              coords={form.dropCoords}
              address={form.dropLocation}
              height={190}
              onChange={(loc) => setForm({ ...form, dropLocation: loc.address, dropCoords: { lat: loc.lat, lng: loc.lng } })}
            />
            <textarea
              className="textarea"
              style={{ minHeight: 58 }}
              value={form.dropLocation}
              onChange={(e) => setForm({ ...form, dropLocation: e.target.value })}
              required
            />
          </div>

          <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={saving}>
            {saving ? "Creating..." : "Create Plan • Save 10% Every Meal"}
          </button>
        </form>
      </div>
    </div>
  );
}

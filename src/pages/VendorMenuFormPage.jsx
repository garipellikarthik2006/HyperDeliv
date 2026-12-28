import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Camera,
  ImagePlus,
  Plus,
  Save,
  Sparkles,
  X,
} from "lucide-react";
import { useToast } from "../context/ToastContext.jsx";
import { apiRequest } from "../lib/api.js";
import { getDishImage } from "../lib/media.js";

export default function VendorMenuFormPage() {
  const { itemId } = useParams();
  const isEdit = Boolean(itemId);
  const navigate = useNavigate();
  const { toast } = useToast();
  const fileInputRef = useRef(null);

  const [form, setForm] = useState({
    name: "",
    description: "",
    category: "Meals",
    price: "",
    isVeg: true,
    isAvailable: true,
    stockQty: "",
    lowStockThreshold: 5,
    imageUrl: "",
    variants: [],
    addons: [],
  });
  const [errors, setErrors] = useState({});
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(isEdit);

  useEffect(() => {
    if (!isEdit) return;
    apiRequest("/vendor/menu")
      .then((res) => {
        const found = (res.items || []).find((m) => String(m.id) === String(itemId));
        if (!found) {
          toast("Menu item not found.", "error");
          navigate("/vendor/menu", { replace: true });
          return;
        }
        setForm({
          name: found.name,
          description: found.description || "",
          category: found.category || "Meals",
          price: String(found.price),
          isVeg: Boolean(found.isVeg),
          isAvailable: Boolean(found.isAvailable),
          stockQty: found.stockQty !== null && found.stockQty !== undefined ? String(found.stockQty) : "",
          lowStockThreshold: found.lowStockThreshold ?? 5,
          imageUrl: found.imageUrl || "",
          variants: Array.isArray(found.variants) ? found.variants : [],
          addons: Array.isArray(found.addons) ? found.addons : [],
        });
      })
      .catch((err) => {
        toast(err.message, "error");
        navigate("/vendor/menu", { replace: true });
      })
      .finally(() => setLoading(false));
  }, [isEdit, itemId, navigate, toast]);

  const handleImageFile = async (file) => {
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      toast("Please choose a PNG, JPG, or WEBP image.", "error");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast("Image must be 5 MB or smaller.", "error");
      return;
    }

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await apiRequest("/uploads/image", { method: "POST", body: formData });
      setForm((prev) => ({ ...prev, imageUrl: res.image?.url || "" }));
      toast("Dish photo uploaded!", "success");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const errs = {};
    if (!form.name.trim()) errs.name = "Please enter the dish name.";
    if (!form.price || Number(form.price) <= 0) errs.price = "Enter a valid positive price.";
    setErrors(errs);
    if (Object.keys(errs).length > 0) {
      toast("Please fix the highlighted fields.", "error");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        description: form.description.trim(),
        category: form.category.trim() || "Meals",
        price: Number(form.price),
        isVeg: form.isVeg,
        isAvailable: form.isAvailable,
        stockQty: form.stockQty === "" ? null : Number(form.stockQty),
        lowStockThreshold: Number(form.lowStockThreshold) || 5,
        imageUrl: form.imageUrl || null,
        variants: form.variants.filter((v) => v.name?.trim()).map((v) => ({ name: v.name.trim(), priceDelta: Number(v.priceDelta) || 0 })),
        addons: form.addons.filter((a) => a.name?.trim()).map((a) => ({ name: a.name.trim(), price: Number(a.price) || 0 })),
      };

      if (isEdit) {
        await apiRequest(`/vendor/menu/${itemId}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        toast("Menu item updated!", "success");
      } else {
        await apiRequest("/vendor/menu", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        toast("New dish added to your menu!", "success");
      }
      navigate("/vendor/menu");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="wrap spinner-center">
        <div className="spinner" />
        <span>Loading dish details...</span>
      </div>
    );
  }

  return (
    <div className="wrap stack-lg">
      <section className="portal-banner">
        <div>
          <div className="portal-banner-eyebrow">
            <Sparkles size={13} /> Kitchen Menu Studio
          </div>
          <h1>{isEdit ? "Edit Menu Item" : "Add Item to Menu"}</h1>
          <p>
            {isEdit
              ? "Update your dish photo, pricing, category, or availability."
              : "Upload a crisp dish photo and enter its details for customers to discover."}
          </p>
        </div>
        <button type="button" className="btn btn-outline" style={{ background: "rgba(255,255,255,0.12)", color: "#fff", borderColor: "rgba(255,255,255,0.28)" }} onClick={() => navigate("/vendor/menu")}>
          <ArrowLeft size={16} /> Back to Menu
        </button>
      </section>

      <form className="flow-grid" noValidate onSubmit={handleSubmit}>
        <div className="card stack-lg">
          <div className="stack-sm">
            <h3>1. Upload Dish Photo</h3>
            <p className="text-xs text-muted">PNG, JPG, or WEBP up to 5 MB. High-resolution horizontal photos look best.</p>
            <div
              className="dish-upload-box"
              style={{ minHeight: 260 }}
              onClick={() => !uploading && fileInputRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                handleImageFile(e.dataTransfer.files?.[0]);
              }}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                style={{ display: "none" }}
                onChange={(e) => handleImageFile(e.target.files?.[0])}
              />

              {uploading ? (
                <div className="stack-xs" style={{ alignItems: "center", padding: "2rem" }}>
                  <div className="spinner" />
                  <span className="text-sm font-semibold text-muted">Uploading dish photo...</span>
                </div>
              ) : form.imageUrl ? (
                <>
                  <img
                    src={getDishImage({ imageUrl: form.imageUrl })}
                    alt="Uploaded dish preview"
                    className="dish-upload-preview"
                    style={{ height: 300 }}
                  />
                  <div className="dish-upload-actions" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      className="menu-photo-overlay-btn"
                      style={{ position: "static" }}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <Camera size={13} /> Replace Photo
                    </button>
                    <button
                      type="button"
                      className="menu-photo-overlay-btn"
                      style={{ position: "static", padding: "0.38rem" }}
                      onClick={() => setForm((prev) => ({ ...prev, imageUrl: "" }))}
                      aria-label="Remove uploaded image"
                    >
                      <X size={14} />
                    </button>
                  </div>
                </>
              ) : (
                <div className="stack-xs" style={{ alignItems: "center", padding: "2.25rem" }}>
                  <span className="kpi-icon kpi-icon-orange" style={{ width: 58, height: 58, marginBottom: "0.35rem" }}>
                    <ImagePlus size={26} />
                  </span>
                  <strong style={{ fontSize: "1.02rem" }}>Click or drag &amp; drop dish photo here</strong>
                  <span className="text-xs text-muted">Real kitchen photos boost customer clicks and orders</span>
                </div>
              )}
            </div>
          </div>

          <div className="divider" />

          <div className="stack">
            <h3>2. Dish Details</h3>
            <div className="field">
              <label htmlFor="dish-name">Dish Name</label>
              <input
                id="dish-name"
                className={`input ${errors.name ? "error" : ""}`}
                placeholder="e.g. Paneer Butter Masala Combo"
                value={form.name}
                onChange={(e) => {
                  setForm({ ...form, name: e.target.value });
                  setErrors((p) => ({ ...p, name: "" }));
                }}
              />
              {errors.name && <span className="field-error">{errors.name}</span>}
            </div>

            <div className="grid-2">
              <div className="field">
                <label htmlFor="dish-cat">Category</label>
                <input
                  id="dish-cat"
                  className="input"
                  placeholder="Meals, Thali, Breakfast, Snacks..."
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                />
              </div>
              <div className="field">
                <label htmlFor="dish-price">Price (₹)</label>
                <input
                  id="dish-price"
                  type="number"
                  min={1}
                  className={`input ${errors.price ? "error" : ""}`}
                  placeholder="140"
                  value={form.price}
                  onChange={(e) => {
                    setForm({ ...form, price: e.target.value });
                    setErrors((p) => ({ ...p, price: "" }));
                  }}
                />
                {errors.price && <span className="field-error">{errors.price}</span>}
              </div>
            </div>

            <div className="field">
              <label htmlFor="dish-desc">Description</label>
              <textarea
                id="dish-desc"
                className="textarea"
                placeholder="Ingredients, portion size, spice level, included sides..."
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </div>

            <div className="grid-2">
              <div className="field">
                <label htmlFor="dish-stock">Stock Qty (optional — blank = unlimited)</label>
                <input
                  id="dish-stock"
                  type="number"
                  min={0}
                  className="input"
                  placeholder="Unlimited"
                  value={form.stockQty}
                  onChange={(e) => setForm({ ...form, stockQty: e.target.value })}
                />
              </div>
              <div className="field">
                <label htmlFor="dish-low">Low-Stock Alert Threshold</label>
                <input
                  id="dish-low"
                  type="number"
                  min={1}
                  className="input"
                  value={form.lowStockThreshold}
                  onChange={(e) => setForm({ ...form, lowStockThreshold: e.target.value })}
                />
              </div>
            </div>

            <div className="row-wrap" style={{ gap: "1.75rem" }}>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={form.isVeg}
                  onChange={(e) => setForm({ ...form, isVeg: e.target.checked })}
                />
                <span>Vegetarian dish</span>
              </label>

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={form.isAvailable}
                  onChange={(e) => setForm({ ...form, isAvailable: e.target.checked })}
                />
                <span>Available immediately on storefront</span>
              </label>
            </div>
          </div>

          <div className="divider" />

          <div className="stack">
            <div className="row-between">
              <div>
                <h3>3. Portions / Variants (Optional)</h3>
                <p className="text-xs text-muted">Add size options like Regular (+₹0), Large (+₹45), or Family Pack (+₹120).</p>
              </div>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setForm((prev) => ({ ...prev, variants: [...prev.variants, { name: "", priceDelta: 0 }] }))}
              >
                <Plus size={14} /> Add Variant
              </button>
            </div>
            {form.variants.map((v, idx) => (
              <div key={idx} className="row-wrap" style={{ gap: "0.5rem" }}>
                <input
                  className="input"
                  style={{ flex: "1 1 180px" }}
                  placeholder="Variant name (e.g. Large)"
                  value={v.name}
                  onChange={(e) => {
                    const next = [...form.variants];
                    next[idx] = { ...next[idx], name: e.target.value };
                    setForm({ ...form, variants: next });
                  }}
                />
                <input
                  type="number"
                  min={0}
                  className="input"
                  style={{ width: 120 }}
                  placeholder="+₹"
                  value={v.priceDelta}
                  onChange={(e) => {
                    const next = [...form.variants];
                    next[idx] = { ...next[idx], priceDelta: e.target.value };
                    setForm({ ...form, variants: next });
                  }}
                />
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Remove variant"
                  onClick={() => setForm({ ...form, variants: form.variants.filter((_, i) => i !== idx) })}
                >
                  <X size={14} />
                </button>
              </div>
            ))}
          </div>

          <div className="stack">
            <div className="row-between">
              <div>
                <h3>4. Optional Add-ons</h3>
                <p className="text-xs text-muted">Add extras like Extra Roti (+₹25), Curd (+₹20), or Sweet (+₹35).</p>
              </div>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setForm((prev) => ({ ...prev, addons: [...prev.addons, { name: "", price: 0 }] }))}
              >
                <Plus size={14} /> Add Add-on
              </button>
            </div>
            {form.addons.map((a, idx) => (
              <div key={idx} className="row-wrap" style={{ gap: "0.5rem" }}>
                <input
                  className="input"
                  style={{ flex: "1 1 180px" }}
                  placeholder="Add-on name (e.g. Extra Raita)"
                  value={a.name}
                  onChange={(e) => {
                    const next = [...form.addons];
                    next[idx] = { ...next[idx], name: e.target.value };
                    setForm({ ...form, addons: next });
                  }}
                />
                <input
                  type="number"
                  min={0}
                  className="input"
                  style={{ width: 120 }}
                  placeholder="₹"
                  value={a.price}
                  onChange={(e) => {
                    const next = [...form.addons];
                    next[idx] = { ...next[idx], price: e.target.value };
                    setForm({ ...form, addons: next });
                  }}
                />
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Remove add-on"
                  onClick={() => setForm({ ...form, addons: form.addons.filter((_, i) => i !== idx) })}
                >
                  <X size={14} />
                </button>
              </div>
            ))}
          </div>

          <div className="flow-actions">
            <button type="button" className="btn btn-outline" onClick={() => navigate("/vendor/menu")}>
              <ArrowLeft size={16} /> Cancel
            </button>
            <button type="submit" className="btn btn-primary btn-lg" disabled={saving || uploading}>
              {isEdit ? <Save size={16} /> : <Plus size={16} />}
              {saving ? "Saving..." : isEdit ? "Save Changes" : "Add Dish to Menu"}
            </button>
          </div>
        </div>

        <aside className="card stack sticky-aside">
          <h3 className="card-title">Live Customer Preview</h3>
          <p className="text-xs text-muted">How this dish will look to customers browsing your kitchen.</p>

          <article className="menu-photo-card" style={{ pointerEvents: "none" }}>
            <div className="menu-photo-media">
              <img src={getDishImage(form)} alt={form.name || "Dish preview"} />
              <span className="menu-photo-veg-badge">
                {form.isVeg ? "● Veg" : "▲ Non-Veg"}
              </span>
            </div>
            <div className="menu-photo-body">
              <div className="row-between">
                <span className="badge badge-neutral">{form.category || "Meals"}</span>
                <span className="font-bold text-primary" style={{ fontSize: "1.05rem" }}>
                  ₹{Number(form.price) > 0 ? Number(form.price) : "0"}
                </span>
              </div>
              <h3 style={{ fontSize: "1.04rem" }}>{form.name || "Your Dish Name"}</h3>
              <p className="text-xs text-muted">
                {form.description || "Add a short appetizing description of your dish."}
              </p>
            </div>
          </article>
        </aside>
      </form>
    </div>
  );
}

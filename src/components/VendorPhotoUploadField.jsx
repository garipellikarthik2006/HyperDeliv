import { useRef, useState } from "react";
import { Camera, ImagePlus, X } from "lucide-react";
import { useToast } from "../context/ToastContext.jsx";
import { apiRequest } from "../lib/api.js";
import { resolveUploadedUrl } from "../lib/media.js";

/**
 * Reusable vendor shop / signature dish photo uploader for registration and profile settings.
 */
export default function VendorPhotoUploadField({
  role = "food_vendor",
  value = "",
  onChange,
  onUploadingChange,
}) {
  const { toast } = useToast();
  const inputRef = useRef(null);
  const [uploading, setUploading] = useState(false);

  const isPrint = role === "print_vendor";
  const label = isPrint ? "Print Shop Photo (optional)" : "Kitchen / Signature Food Photo (optional)";
  const helper = isPrint
    ? "Add a photo of your print shop storefront or counter (PNG, JPG, WEBP up to 5 MB)."
    : "Add a photo of your kitchen's famous dish or storefront (PNG, JPG, WEBP up to 5 MB).";

  const setBusy = (busy) => {
    setUploading(busy);
    onUploadingChange?.(busy);
  };

  const handleFile = async (file) => {
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      toast("Please choose a PNG, JPG, or WEBP image.", "error");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast("Image must be 5 MB or smaller.", "error");
      return;
    }

    setBusy(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await apiRequest("/uploads/vendor-photo", {
        method: "POST",
        body: formData,
      });
      onChange?.(res.image?.url || "");
      toast(isPrint ? "Shop photo uploaded!" : "Kitchen photo uploaded!", "success");
    } catch (err) {
      toast(err.message || "Could not upload photo", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="field">
      <label>{label}</label>
      <div
        className="dish-upload-box"
        style={{ minHeight: value ? 185 : 135 }}
        onClick={() => !uploading && inputRef.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const dropped = e.dataTransfer?.files?.[0];
          if (dropped && !uploading) handleFile(dropped);
        }}
      >
        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          style={{ display: "none" }}
          onChange={(e) => {
            const picked = e.target.files?.[0];
            e.target.value = "";
            handleFile(picked);
          }}
        />

        {value ? (
          <>
            <img
              src={resolveUploadedUrl(value)}
              alt={isPrint ? "Print shop preview" : "Kitchen signature dish preview"}
              className="dish-upload-preview"
            />
            <div className="dish-upload-actions" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                className="btn btn-sm"
                style={{ background: "rgba(17,19,24,0.78)", color: "#fff" }}
                disabled={uploading}
                onClick={() => inputRef.current?.click()}
              >
                <Camera size={13} /> Change
              </button>
              <button
                type="button"
                className="btn btn-sm btn-danger"
                disabled={uploading}
                onClick={() => onChange?.("")}
                title="Remove photo"
              >
                <X size={13} />
              </button>
            </div>
          </>
        ) : (
          <div className="stack-xs" style={{ alignItems: "center", padding: "0.85rem" }}>
            <ImagePlus size={24} className="text-primary" />
            <span className="text-sm font-semibold">
              {uploading
                ? "Uploading photo..."
                : isPrint
                ? "Click or drop your print shop photo"
                : "Click or drop your famous food / kitchen photo"}
            </span>
            <span className="text-xs text-muted">{helper}</span>
          </div>
        )}
      </div>
    </div>
  );
}

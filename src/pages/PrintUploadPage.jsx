import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, ArrowRight, CheckCircle2, FileText, ShieldCheck, UploadCloud } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useOrderDraft } from "../context/OrderDraftContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { apiRequest } from "../lib/api.js";
import { formatCurrency, formatFileSize } from "../lib/format.js";
import StepIndicator from "../components/StepIndicator.jsx";

const PRINT_STEPS = ["Print Shop", "Upload & Options", "Delivery", "Payment"];

export default function PrintUploadPage() {
  const { settings } = useAuth();
  const { draft, updatePrint, setServiceType } = useOrderDraft();
  const { toast } = useToast();
  const navigate = useNavigate();
  const fileRef = useRef(null);

  const shop = draft.print.shop;
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (!shop) navigate("/print", { replace: true });
  }, [shop, navigate]);

  if (!shop) return null;

  const { upload, pages, copies, printType, doubleSided, binding } = draft.print;
  const rate = printType === "color" ? shop.rates.colorPerPage : shop.rates.bwPerPage;
  const printBase = Number((Math.max(1, pages) * Math.max(1, copies) * rate * (doubleSided ? 0.9 : 1)).toFixed(2));
  const bindingTotal = binding ? Number((shop.rates.bindingFee * Math.max(1, copies)).toFixed(2)) : 0;
  const printSubtotal = Number((printBase + bindingTotal).toFixed(2));
  const deliveryFee = settings?.baseDeliveryFee ?? 20;
  const serviceFee = settings?.serviceFee ?? 10;
  const estimatedTotal = Number((printSubtotal + deliveryFee + serviceFee).toFixed(2));

  const handleFile = async (file) => {
    if (!file) return;
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await apiRequest("/uploads/document", { method: "POST", body: formData });
      updatePrint({ upload: res.upload });
      toast(`Uploaded "${res.upload.originalName}"`, "success");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setUploading(false);
    }
  };

  const handleNext = (e) => {
    e.preventDefault();
    if (!upload) {
      toast("Please upload a document first.", "error");
      return;
    }
    setServiceType("print");
    navigate("/checkout/delivery");
  };

  return (
    <div className="wrap stack-lg flow-page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Upload &amp; Configure Print</h1>
          <p className="page-subtitle">Step 2: Upload your file for {shop.name} and choose print settings.</p>
        </div>
      </div>

      <StepIndicator steps={PRINT_STEPS} currentStep={2} />

      <form className="flow-grid" onSubmit={handleNext}>
        <div className="card stack-lg">
          <div
            className="dropzone"
            onClick={() => fileRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              handleFile(e.dataTransfer.files?.[0]);
            }}
          >
            <input
              ref={fileRef}
              type="file"
              accept=".pdf,.doc,.docx,.png,.jpg,.jpeg,.txt"
              style={{ display: "none" }}
              onChange={(e) => handleFile(e.target.files?.[0])}
            />
            {uploading ? (
              <div className="stack-sm" style={{ alignItems: "center" }}>
                <div className="spinner" />
                <span className="text-sm">Uploading document...</span>
              </div>
            ) : upload ? (
              <div className="stack-sm" style={{ alignItems: "center" }}>
                <CheckCircle2 size={36} className="text-success" />
                <strong>{upload.originalName}</strong>
                <span className="text-xs text-muted">
                  {formatFileSize(upload.fileSize)} • Stored securely • Click to replace
                </span>
              </div>
            ) : (
              <div className="stack-sm" style={{ alignItems: "center" }}>
                <UploadCloud size={38} className="text-primary" />
                <strong>Click or drag &amp; drop document here</strong>
                <span className="text-xs text-muted">PDF, DOC, DOCX, PNG, JPG, TXT (max 15 MB)</span>
              </div>
            )}
          </div>

          <div className="grid-2">
            <div className="field">
              <label htmlFor="pr-pages">Page Count</label>
              <input
                id="pr-pages"
                type="number"
                min={1}
                max={1000}
                className="input"
                value={pages}
                onChange={(e) => updatePrint({ pages: Math.max(1, Number(e.target.value) || 1) })}
              />
            </div>
            <div className="field">
              <label htmlFor="pr-copies">Copies</label>
              <input
                id="pr-copies"
                type="number"
                min={1}
                max={100}
                className="input"
                value={copies}
                onChange={(e) => updatePrint({ copies: Math.max(1, Number(e.target.value) || 1) })}
              />
            </div>
          </div>

          <div className="pill-group">
            <button
              type="button"
              className={`pill-btn ${printType === "bw" ? "active" : ""}`}
              onClick={() => updatePrint({ printType: "bw" })}
            >
              Black &amp; White ({formatCurrency(shop.rates.bwPerPage)}/pg)
            </button>
            <button
              type="button"
              className={`pill-btn ${printType === "color" ? "active" : ""}`}
              onClick={() => updatePrint({ printType: "color" })}
            >
              Full Color ({formatCurrency(shop.rates.colorPerPage)}/pg)
            </button>
          </div>

          <div className="row-wrap" style={{ gap: "1.5rem" }}>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={doubleSided}
                onChange={(e) => updatePrint({ doubleSided: e.target.checked })}
              />
              <span>Double-sided (10% discount)</span>
            </label>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={binding}
                onChange={(e) => updatePrint({ binding: e.target.checked })}
              />
              <span>Spiral binding (+{formatCurrency(shop.rates.bindingFee)}/copy)</span>
            </label>
          </div>

          <div className="flow-actions">
            <button type="button" className="btn btn-outline" onClick={() => navigate("/print")}>
              <ArrowLeft size={16} /> Change Print Shop
            </button>
            <button type="submit" className="btn btn-primary btn-lg" disabled={!upload || uploading}>
              Continue to Delivery <ArrowRight size={16} />
            </button>
          </div>
        </div>

        <aside className="card stack sticky-aside">
          <h3 className="card-title">Live Print Quote</h3>
          <div className="row" style={{ padding: "0.75rem 0.9rem", borderRadius: "var(--radius-sm)", background: "var(--surface-alt)" }}>
            <FileText size={20} className="text-primary" style={{ flexShrink: 0 }} />
            <div className="stack-xs" style={{ gap: "0.1rem", minWidth: 0 }}>
              <strong className="text-sm" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {upload ? upload.originalName : "No file uploaded yet"}
              </strong>
              <span className="text-xs text-muted">{shop.name}</span>
            </div>
          </div>
          <div className="stack-sm">
            <div className="summary-row">
              <span>{pages} pg × {copies} ({printType.toUpperCase()}{doubleSided ? ", 2-sided" : ""})</span>
              <span>{formatCurrency(printBase)}</span>
            </div>
            {binding && (
              <div className="summary-row">
                <span>Spiral binding × {copies}</span>
                <span>{formatCurrency(bindingTotal)}</span>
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
            <span>Your uploaded files are private and only downloadable by you and your assigned print shop.</span>
          </div>
        </aside>
      </form>
    </div>
  );
}

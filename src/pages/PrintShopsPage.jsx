import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, Printer, Star } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useOrderDraft } from "../context/OrderDraftContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { apiRequest } from "../lib/api.js";
import { formatCurrency } from "../lib/format.js";
import { getPrintShopImage, MEDIA } from "../lib/media.js";
import StepIndicator from "../components/StepIndicator.jsx";
import FavoriteButton from "../components/FavoriteButton.jsx";

const PRINT_STEPS = ["Print Shop", "Upload & Options", "Delivery", "Payment"];

export default function PrintShopsPage() {
  const { settings } = useAuth();
  const { updatePrint } = useOrderDraft();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [shops, setShops] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest("/catalog/print-shops")
      .then((data) => setShops(data.printShops || []))
      .catch((err) => toast(err.message, "error"))
      .finally(() => setLoading(false));
  }, [toast]);

  if (loading) {
    return (
      <div className="wrap spinner-center">
        <div className="spinner" />
        <span>Loading nearby print shops...</span>
      </div>
    );
  }

  return (
    <div className="wrap stack-lg">
      <div className="kitchen-cover">
        <img src={MEDIA.servicePrint} alt="Online document printing studio" />
        <div className="kitchen-cover-overlay" />
        <div className="kitchen-cover-content">
          <div className="stack-xs">
            <h1 style={{ fontSize: "clamp(1.6rem, 3vw, 2.3rem)" }}>Online Document Printing</h1>
            <p className="text-sm" style={{ color: "rgba(248,250,252,0.86)" }}>
              Compare rates across local print shops, upload PDFs securely, and get crisp bound prints delivered.
            </p>
          </div>
          <span className="badge" style={{ background: "rgba(255,255,255,0.94)", color: "#111318" }}>
            Same-hour doorstep delivery
          </span>
        </div>
      </div>

      <StepIndicator steps={PRINT_STEPS} currentStep={1} />

      {settings && !settings.servicePrintEnabled && (
        <div className="alert alert-warning">
          Document printing service is temporarily paused by the administrator.
        </div>
      )}

      {shops.length === 0 ? (
        <div className="card empty-state">
          <Printer size={38} />
          <p>No approved print shops available yet.</p>
        </div>
      ) : (
        <div className="grid-auto-kitchens">
          {shops.map((shop, idx) => (
            <article key={shop.id} className="store-card" style={{ position: "relative" }}>
              <FavoriteButton entityType="print_shop" entityId={shop.id} label={shop.name} floating />
              <div className="store-card-media" style={{ height: 185 }}>
                <img src={getPrintShopImage(shop.photoUrl)} alt={shop.name} />
                <span className={`store-media-chip ${shop.isOnline ? "open" : ""}`} style={{ right: 54 }}>
                  {shop.isOnline ? "Open Now" : "Offline"}
                </span>
                <span className="store-media-eta">
                  From {formatCurrency(shop.rates.bwPerPage)}/page
                </span>
              </div>
              <div className="store-card-body">
                <div className="row-between">
                  <h2 style={{ fontSize: "1.22rem" }}>{shop.name}</h2>
                  <span className="rating-pill"><Star size={11} fill="currentColor" /> {idx === 0 ? "4.9" : "4.7"}</span>
                </div>
                <p className="text-sm text-muted">{shop.bio || "Fast academic and office printing."}</p>

                <div className="grid-3" style={{ marginTop: "0.25rem" }}>
                  <div className="card" style={{ padding: "0.65rem", textAlign: "center", background: "var(--surface-alt)" }}>
                    <div className="text-xs text-muted">B&amp;W / pg</div>
                    <div className="font-bold">{formatCurrency(shop.rates.bwPerPage)}</div>
                  </div>
                  <div className="card" style={{ padding: "0.65rem", textAlign: "center", background: "var(--surface-alt)" }}>
                    <div className="text-xs text-muted">Color / pg</div>
                    <div className="font-bold">{formatCurrency(shop.rates.colorPerPage)}</div>
                  </div>
                  <div className="card" style={{ padding: "0.65rem", textAlign: "center", background: "var(--surface-alt)" }}>
                    <div className="text-xs text-muted">Binding</div>
                    <div className="font-bold">{formatCurrency(shop.rates.bindingFee)}</div>
                  </div>
                </div>

                <button
                  type="button"
                  className="btn btn-primary btn-block"
                  style={{ marginTop: "0.35rem" }}
                  disabled={settings && !settings.servicePrintEnabled}
                  onClick={() => {
                    updatePrint({ shop });
                    navigate("/print/upload");
                  }}
                >
                  Select Shop &amp; Upload File <ArrowRight size={16} />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

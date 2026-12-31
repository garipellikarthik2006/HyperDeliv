import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowRight, CheckCircle2, Zap } from "lucide-react";
import GoogleSignInButton from "../components/GoogleSignInButton.jsx";
import VendorPhotoUploadField from "../components/VendorPhotoUploadField.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { getHomeRouteForRole } from "../lib/format.js";
import { MEDIA } from "../lib/media.js";

const ROLE_OPTIONS = [
  { value: "customer", label: "Customer" },
  { value: "food_vendor", label: "Food Kitchen" },
  { value: "print_vendor", label: "Print Shop" },
  { value: "agent", label: "Delivery Agent" },
];

export default function RegisterPage() {
  const [searchParams] = useSearchParams();
  const initialRole = ROLE_OPTIONS.some((r) => r.value === searchParams.get("role"))
    ? searchParams.get("role")
    : "customer";

  const { register, completeAuthSession } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [form, setForm] = useState({
    role: initialRole,
    fullName: "",
    email: "",
    phone: "",
    password: "",
    vendorBusinessName: "",
    vendorPhotoUrl: "",
    vehicleType: "",
    vehicleNumber: "",
    referralCode: "",
  });
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [photoUploading, setPhotoUploading] = useState(false);
  const [createdUser, setCreatedUser] = useState(null);

  useEffect(() => {
    if (!createdUser) return undefined;
    const timer = window.setTimeout(() => {
      navigate(getHomeRouteForRole(createdUser.role), { replace: true });
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [createdUser, navigate]);

  const update = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.fullName.trim() || !form.email.trim() || form.password.length < 6) {
      setError("Please enter your name, valid email, and a password of at least 6 characters.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const user = await register(form);
      setCreatedUser(user);
      if (!user.isApproved) {
        toast("Account created successfully! Pending admin approval.", "success", 5000);
      } else {
        toast(`Account created successfully! Welcome, ${user.fullName}!`, "success", 5000);
      }
    } catch (err) {
      setError(err.message || "Could not create account");
    } finally {
      setSubmitting(false);
    }
  };

  const isVendor = form.role === "food_vendor" || form.role === "print_vendor";
  const isAgent = form.role === "agent";

  return (
    <div className="auth-split">
      <div className="auth-visual">
        <img src={MEDIA.serviceCourier} alt="Join HyperDeliv local marketplace" />
        <div className="auth-visual-copy stack-sm">
          <span className="store-hero-eyebrow"><Zap size={14} /> Built for neighborhoods</span>
          <h2 style={{ fontSize: "2.2rem", lineHeight: 1.12, color: "#fff" }}>
            Order daily essentials or grow your local business with us.
          </h2>
          <p className="text-sm" style={{ color: "rgba(248,250,252,0.82)" }}>
            Join customers, home kitchens, printing shops, and riders already on HyperDeliv.
          </p>
        </div>
      </div>

      <div className="auth-panel">
        <div className="auth-card stack">
          {createdUser ? (
            <div className="stack" style={{ textAlign: "center", padding: "1.25rem 0.5rem", alignItems: "center" }}>
              <span
                style={{
                  width: 60,
                  height: 60,
                  borderRadius: "50%",
                  background: "rgba(16, 185, 129, 0.14)",
                  color: "#059669",
                  display: "grid",
                  placeItems: "center",
                }}
              >
                <CheckCircle2 size={34} />
              </span>
              <h1 style={{ fontSize: "1.65rem" }}>Account created successfully!</h1>
              <p className="text-sm text-muted" style={{ maxWidth: 320, lineHeight: 1.55 }}>
                {!createdUser.isApproved
                  ? `Welcome, ${createdUser.fullName}! Your partner account is awaiting admin approval.`
                  : createdUser.emailSent
                  ? `Welcome, ${createdUser.fullName}! We sent a verification code to ${createdUser.email}.`
                  : `Welcome to HyperDeliv, ${createdUser.fullName}! Taking you in now...`}
              </p>
              <button
                type="button"
                className="btn btn-primary btn-block btn-lg"
                onClick={() => navigate(getHomeRouteForRole(createdUser.role), { replace: true })}
              >
                Continue to HyperDeliv <ArrowRight size={16} />
              </button>
            </div>
          ) : (
            <>
              <div className="stack-xs">
                <h1 style={{ fontSize: "1.75rem" }}>Create account</h1>
                <p className="text-sm text-muted">Choose how you want to use HyperDeliv.</p>
              </div>

          <div className="pill-group">
            {ROLE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className={`pill-btn ${form.role === opt.value ? "active" : ""}`}
                onClick={() => update("role", opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {(isVendor || isAgent) && (
            <div className="alert alert-info text-xs">
              New partner accounts start in pending approval until verified by an administrator.
            </div>
          )}

          {error && <div className="alert alert-error">{error}</div>}

          <form className="stack" noValidate onSubmit={handleSubmit}>
            <div className="grid-2">
              <div className="field">
                <label>Full Name</label>
                <input className="input" value={form.fullName} onChange={(e) => update("fullName", e.target.value)} />
              </div>
              <div className="field">
                <label>Phone</label>
                <input className="input" placeholder="+91 ..." value={form.phone} onChange={(e) => update("phone", e.target.value)} />
              </div>
            </div>

            {isVendor && (
              <>
                <div className="field">
                  <label>{form.role === "food_vendor" ? "Kitchen Name" : "Print Shop Name"}</label>
                  <input
                    className="input"
                    value={form.vendorBusinessName}
                    onChange={(e) => update("vendorBusinessName", e.target.value)}
                  />
                </div>
                <VendorPhotoUploadField
                  role={form.role}
                  value={form.vendorPhotoUrl}
                  onChange={(url) => update("vendorPhotoUrl", url)}
                  onUploadingChange={setPhotoUploading}
                />
              </>
            )}

            {isAgent && (
              <div className="grid-2">
                <div className="field">
                  <label>Vehicle Type</label>
                  <input className="input" placeholder="Honda Activa" value={form.vehicleType} onChange={(e) => update("vehicleType", e.target.value)} />
                </div>
                <div className="field">
                  <label>Vehicle Number</label>
                  <input className="input" placeholder="TS 08 AB 1234" value={form.vehicleNumber} onChange={(e) => update("vehicleNumber", e.target.value)} />
                </div>
              </div>
            )}

            <div className="field">
              <label>Email</label>
              <input type="email" className="input" value={form.email} onChange={(e) => update("email", e.target.value)} />
            </div>

            <div className="field">
              <label>Password (6+ chars)</label>
              <input type="password" className="input" value={form.password} onChange={(e) => update("password", e.target.value)} />
            </div>

            {form.role === "customer" && (
              <div className="field">
                <label>Referral Code (optional — get +50 bonus pts!)</label>
                <input
                  className="input"
                  style={{ textTransform: "uppercase" }}
                  placeholder="e.g. HDPRI19"
                  value={form.referralCode}
                  onChange={(e) => update("referralCode", e.target.value)}
                />
              </div>
            )}

            <button type="submit" className="btn btn-primary btn-block btn-lg" disabled={submitting || photoUploading}>
              {submitting ? "Creating account..." : photoUploading ? "Uploading photo..." : <>Create Account <ArrowRight size={16} /></>}
            </button>
            <p className="text-xs text-muted" style={{ textAlign: "center", lineHeight: 1.5 }}>
              By creating an account, you agree to our{" "}
              <Link to="/terms" className="text-primary font-semibold">Terms</Link>,{" "}
              <Link to="/privacy" className="text-primary font-semibold">Privacy Policy</Link>, and{" "}
              <Link to="/refund-policy" className="text-primary font-semibold">Refund Policy</Link>.
            </p>
          </form>

          <div className="row" style={{ gap: "0.75rem", alignItems: "center" }}>
            <div className="divider" style={{ flex: 1 }} />
            <span className="text-xs text-muted font-semibold">OR</span>
            <div className="divider" style={{ flex: 1 }} />
          </div>

          <GoogleSignInButton
            text="signup_with"
            role={form.role}
            referralCode={form.referralCode}
            vendorBusinessName={form.vendorBusinessName}
            vendorPhotoUrl={form.vendorPhotoUrl}
            vehicleType={form.vehicleType}
            vehicleNumber={form.vehicleNumber}
            phone={form.phone}
            disabled={submitting}
            onLoadingChange={setSubmitting}
            onError={setError}
            onRequires2fa={() => {
              toast("This account has 2FA enabled — please sign in on the Sign In page.", "info", 5000);
              navigate("/login");
            }}
            onSuccess={(res) => {
              const user = completeAuthSession(res);
              if (res.isNewUser) {
                setCreatedUser({ ...user, emailSent: false });
                toast(
                  !user.isApproved
                    ? "Account created successfully — pending admin approval."
                    : `Account created successfully! Welcome, ${user.fullName}!`,
                  "success",
                  5000
                );
              } else {
                toast(`Welcome back, ${user.fullName}!`, "success", 4000);
                navigate(getHomeRouteForRole(user.role), { replace: true });
              }
            }}
          />

          <p className="text-sm text-muted" style={{ textAlign: "center" }}>
            Already have an account?{" "}
            <Link to="/login" className="text-primary font-bold">Sign in</Link>
          </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

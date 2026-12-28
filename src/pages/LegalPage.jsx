import { Link } from "react-router-dom";
import { FileText, RefreshCcw, ShieldCheck } from "lucide-react";

const DOCS = {
  terms: {
    title: "Terms of Service",
    icon: FileText,
    updated: "December 27, 2026",
    intro:
      "By creating an account or placing an order on HyperDeliv, you agree to these terms covering local food delivery, parcel courier dispatch, and online document printing.",
    sections: [
      {
        heading: "1. Platform Scope & Service Area",
        body: "HyperDeliv connects customers with verified local kitchens, printing shops, and independent delivery partners within the active service radius configured by platform administrators (currently 8 km from the Hyderabad hub). Orders outside the geofence are blocked at checkout.",
      },
      {
        heading: "2. Handover OTP & Order Acceptance",
        body: "All deliveries require a 4-digit handover OTP delivered privately via Email (or SMS when configured). Never share your OTP prior to physically inspecting or receiving your order. Vendors prepare orders and dispatch through HyperDeliv delivery partners rather than delivering directly.",
      },
      {
        heading: "3. Payments, Wallet, EMI & Pay-Later",
        body: "Online UPI/Card payments are processed via Razorpay with server-side HMAC-SHA256 verification. Wallet top-ups, HyperDeliv Plus activations, Easy EMI plans, and Pay-Later credits in this build operate in clearly labeled demo mode and carry no external credit/lending obligation.",
      },
      {
        heading: "4. Account Security & Fair Use",
        body: "You are responsible for keeping your password, authenticator app, and backup codes secure. API rate limiting and automatic account lockouts protect against abusive traffic (5 consecutive failed logins trigger a temporary 15-minute lock).",
      },
      {
        heading: "5. Prohibited Items & Printing Rules",
        body: "Customers must not send illegal, hazardous, or perishable contraband via courier, nor upload unlawful or copyrighted material they are not authorized to reproduce.",
      },
    ],
  },
  privacy: {
    title: "Privacy Policy",
    icon: ShieldCheck,
    updated: "December 27, 2026",
    intro:
      "Your privacy matters. This policy explains what information HyperDeliv collects, how we protect it, and how you can export or permanently delete your data.",
    sections: [
      {
        heading: "1. Data We Collect",
        body: "We collect your name, email address, phone number, saved delivery addresses and map coordinates, order history, uploaded print documents, optional review/dispute proof photos, order chat messages, and active session metadata (device label and IP address).",
      },
      {
        heading: "2. Payment Safety",
        body: "We NEVER store raw card numbers, CVVs, or UPI PINs. Saved payment methods store only UPI handles (e.g., name@okhdfcbank) and masked last-4 digits plus card network.",
      },
      {
        heading: "3. Authentication & Security Controls",
        body: "Passwords are hashed with bcrypt. OTP codes and refresh tokens are stored as SHA-256 hashes with strict expiry times. Active sessions can be inspected and revoked immediately from Account → Security.",
      },
      {
        heading: "4. How We Share Order Details",
        body: "When a vendor accepts and assigns a delivery partner, relevant pickup/drop details and recipient contact details are shared solely to fulfill that order. Unassigned riders cannot see customer personal contact details.",
      },
      {
        heading: "5. Data Export & Right to Deletion",
        body: "You can download a complete JSON archive of your account data or permanently deactivate and anonymize your account at any time from Account → Security.",
      },
    ],
  },
  refund: {
    title: "Refund & Cancellation Policy",
    icon: RefreshCcw,
    updated: "December 27, 2026",
    intro:
      "We aim for transparent, fair cancellations and fast refunds across food, courier, and document printing orders.",
    sections: [
      {
        heading: "1. Full Order Cancellation",
        body: "Orders in 'Pending' status may be cancelled directly from My Orders or Tracking with a reason picker. Once a vendor accepts or begins preparing/printing an order, full cancellation requires administrator assistance.",
      },
      {
        heading: "2. Refund Method & Timelines",
        body: "Paid Razorpay orders (payment ref starting with pay_) are automatically submitted to the Razorpay Refunds API when configured. Standard banking settlement takes 3–7 business days. Wallet orders and demo/fallback refunds are credited instantaneously to your HyperDeliv Wallet.",
      },
      {
        heading: "3. Partial Cancellations & Returns",
        body: "On multi-item food orders, you may request a partial cancellation or item return via the Order Tracking page. Approved line-item amounts are refunded proportionally to your original method or Wallet.",
      },
      {
        heading: "4. Damaged, Wrong, or Missing Items",
        body: "Submit a dispute or replacement ticket from Help & Support with optional photo proof within 24 hours of delivery. Support and Finance admins review tickets and issue replacements or wallet/Razorpay refunds.",
      },
      {
        heading: "5. GST Tax Invoices",
        body: "Downloadable GST tax invoices (PDF) reflecting CGST (2.5%), SGST (2.5%), discounts, tips, and any processed refund lines are available for every order.",
      },
    ],
  },
};

export default function LegalPage({ doc = "terms" }) {
  const info = DOCS[doc] || DOCS.terms;
  const Icon = info.icon;

  return (
    <div className="wrap stack-lg" style={{ maxWidth: 920 }}>
      <section className="portal-banner">
        <div>
          <div className="portal-banner-eyebrow">
            <Icon size={13} /> Legal &amp; Policies
          </div>
          <h1>{info.title}</h1>
          <p>Last updated: {info.updated}</p>
        </div>
        <Link to="/support" className="btn btn-outline" style={{ background: "#fff", color: "#111318", borderColor: "transparent" }}>
          Contact Support
        </Link>
      </section>

      <div className="pill-group">
        <Link to="/terms" className={`pill-btn ${doc === "terms" ? "active" : ""}`}>Terms of Service</Link>
        <Link to="/privacy" className={`pill-btn ${doc === "privacy" ? "active" : ""}`}>Privacy Policy</Link>
        <Link to="/refund-policy" className={`pill-btn ${doc === "refund" ? "active" : ""}`}>Refund Policy</Link>
      </div>

      <article className="card stack-lg" style={{ padding: "2rem" }}>
        <p className="text-secondary" style={{ fontSize: "1rem", lineHeight: 1.7 }}>{info.intro}</p>
        <div className="divider" />
        <div className="stack-lg">
          {info.sections.map((s) => (
            <section key={s.heading} className="stack-xs">
              <h2 style={{ fontSize: "1.18rem" }}>{s.heading}</h2>
              <p className="text-sm text-secondary" style={{ lineHeight: 1.75 }}>{s.body}</p>
            </section>
          ))}
        </div>
      </article>
    </div>
  );
}

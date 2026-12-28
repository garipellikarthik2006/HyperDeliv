export function HyperDelivMark({ size = 38, className = "" }) {
  const gradId = `hd-logo-grad-${size}`;
  const shineId = `hd-logo-shine-${size}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
      style={{ flexShrink: 0, display: "block", borderRadius: Math.round(size * 0.28), boxShadow: "0 8px 20px rgba(255, 69, 28, 0.34)" }}
    >
      <defs>
        <linearGradient id={gradId} x1="4" y1="2" x2="60" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF8A2B" />
          <stop offset="48%" stopColor="#FF471A" />
          <stop offset="100%" stopColor="#D61F45" />
        </linearGradient>
        <linearGradient id={shineId} x1="0" y1="0" x2="0" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.34" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* Squircle emblem base */}
      <rect width="64" height="64" rx="18" fill={`url(#${gradId})`} />
      <rect x="2" y="2" width="60" height="30" rx="16" fill={`url(#${shineId})`} />
      <rect x="1" y="1" width="62" height="62" rx="17" stroke="rgba(255,255,255,0.28)" strokeWidth="2" />

      {/* Speed motion lines (left) */}
      <rect x="9" y="23" width="10" height="3.6" rx="1.8" fill="#FFFFFF" fillOpacity="0.82" />
      <rect x="6" y="30.2" width="13" height="3.6" rx="1.8" fill="#FFFFFF" fillOpacity="0.58" />
      <rect x="11" y="37.4" width="8" height="3.6" rx="1.8" fill="#FFFFFF" fillOpacity="0.4" />

      {/* Isometric folded express box + dynamic directional chevron forming a sleek "D / Wing" */}
      <path
        d="M25 16L43.5 16C50.4 16 55 21.8 53.2 29.5C51.5 36.8 45.6 46 37.5 48H21L25 16Z"
        fill="#FFFFFF"
        fillOpacity="0.98"
      />
      {/* Cutout dynamic lightning-wing / pin notch inside the mark */}
      <path
        d="M31 24H41.5C44.4 24 45.9 26.2 45.2 29.2C44.5 32.2 42 34.8 39 34.8H35.2L33.5 42L27.5 42L31 24Z"
        fill={`url(#${gradId})`}
      />
      {/* Crisp forward spark dot */}
      <circle cx="49.5" cy="46.5" r="4" fill="#FFE08A" />
    </svg>
  );
}

export default function HyperDelivLogo({ size = 38, showText = true, light = false, fontSize = "1.28rem" }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: "0.58rem", lineHeight: 1 }}>
      <HyperDelivMark size={size} />
      {showText && (
        <span
          style={{
            fontFamily: "var(--font-display)",
            fontWeight: 800,
            fontSize,
            letterSpacing: "-0.035em",
            color: light ? "#FFFFFF" : "var(--text)",
            display: "inline-flex",
            alignItems: "baseline",
          }}
        >
          <span>Hyper</span>
          <span
            style={{
              background: light
                ? "linear-gradient(90deg, #FF9E6D 0%, #FFD166 100%)"
                : "linear-gradient(90deg, #FF471A 0%, #E11D48 100%)",
              WebkitBackgroundClip: "text",
              WebkitTextFillColor: "transparent",
              backgroundClip: "text",
            }}
          >
            Deliv
          </span>
        </span>
      )}
    </span>
  );
}

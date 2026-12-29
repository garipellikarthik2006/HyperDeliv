import { useId } from "react";

export function HyperDelivMark({ size = 38, className = "" }) {
  const uid = useId().replace(/:/g, "");
  const bgGradId = `hd-bg-${uid}`;
  const sheenGradId = `hd-sheen-${uid}`;
  const sparkGradId = `hd-spark-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
      style={{
        flexShrink: 0,
        display: "block",
        borderRadius: Math.round(size * 0.29),
        boxShadow: "0 10px 24px -6px rgba(255, 61, 16, 0.42), 0 2px 6px rgba(15, 23, 42, 0.08)",
      }}
    >
      <defs>
        <linearGradient id={bgGradId} x1="6" y1="2" x2="58" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF7A1A" />
          <stop offset="46%" stopColor="#FF3D14" />
          <stop offset="100%" stopColor="#D61F45" />
        </linearGradient>
        <linearGradient id={sheenGradId} x1="32" y1="0" x2="32" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.34" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={sparkGradId} x1="40" y1="12" x2="52" y2="24" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFF7CC" />
          <stop offset="100%" stopColor="#FFD166" />
        </linearGradient>
      </defs>

      {/* Continuous squircle base */}
      <rect width="64" height="64" rx="18.5" fill={`url(#${bgGradId})`} />
      {/* Subtle overhead glass sheen */}
      <rect x="1.5" y="1.5" width="61" height="30" rx="17" fill={`url(#${sheenGradId})`} />
      {/* Crisp inner hairline rim */}
      <rect x="1" y="1" width="62" height="62" rx="17.5" stroke="rgba(255,255,255,0.28)" strokeWidth="1.8" />

      {/* Minimalist sculpted H-velocity monogram (forward arrow integrated into negative space) */}
      {/* Left aerodynamic pillar */}
      <path
        d="M15.5 47L21.5 18.5C22 16.4 23.8 15 25.9 15H29.6C30.8 15 31.6 16.1 31.3 17.3L25.2 46.2C24.8 47.8 23.4 49 21.7 49H17.3C16 49 15.2 48.2 15.5 47Z"
        fill="#FFFFFF"
      />
      {/* Forward sweeping velocity crossbar + right pillar ribbon */}
      <path
        d="M27.8 31.2C28.2 29.4 29.8 28.2 31.6 28.2H39.6L41.8 17.6C42.2 16 43.6 15 45.2 15H47.6C48.9 15 49.8 16.2 49.5 17.5L43.5 46.2C43.1 47.8 41.7 49 40 49H36.2C34.9 49 34 47.8 34.3 46.5L36.7 35.4H29.4C28.2 35.4 27.5 32.8 27.8 31.2Z"
        fill="#FFFFFF"
      />
      {/* Crisp forward-direction spark cleanly beside right pillar */}
      <path
        d="M48.5 27.6L56.2 32L48.5 36.4L50.4 32L48.5 27.6Z"
        fill={`url(#${sparkGradId})`}
      />
    </svg>
  );
}

export default function HyperDelivLogo({
  size = 38,
  showText = true,
  light = false,
  fontSize = "1.28rem",
}) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: "0.62rem", lineHeight: 1 }}>
      <HyperDelivMark size={size} />
      {showText && (
        <span
          style={{
            fontFamily: "var(--font-display)",
            fontWeight: 800,
            fontSize,
            letterSpacing: "-0.04em",
            color: light ? "#FFFFFF" : "var(--ink)",
            display: "inline-flex",
            alignItems: "baseline",
          }}
        >
          <span>Hyper</span>
          <span
            style={{
              background: light
                ? "linear-gradient(95deg, #FFAD75 0%, #FFD166 100%)"
                : "linear-gradient(95deg, #FF551A 0%, #E11D48 100%)",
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

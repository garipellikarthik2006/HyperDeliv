import { formatCurrency } from "../lib/format.js";

export function RevenueBarChart({ series = [], title = "Revenue Trend" }) {
  const maxRev = Math.max(1, ...series.map((s) => Number(s.revenue || 0)));

  return (
    <div className="card stack-sm">
      <div className="row-between">
        <h3>{title}</h3>
        <span className="text-xs text-muted">{series.length} bucket(s)</span>
      </div>
      {series.length === 0 ? (
        <p className="text-sm text-muted" style={{ padding: "1.5rem 0", textAlign: "center" }}>
          No completed or active orders inside this period yet.
        </p>
      ) : (
        <div style={{ overflowX: "auto", paddingBottom: "0.4rem" }}>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: `repeat(${series.length}, minmax(44px, 1fr))`,
              gap: "0.5rem",
              alignItems: "end",
              height: 190,
              paddingTop: "1.2rem",
            }}
          >
            {series.map((pt) => {
              const pct = Math.max(6, Math.round((Number(pt.revenue || 0) / maxRev) * 100));
              return (
                <div
                  key={pt.label}
                  title={`${pt.label}: ${formatCurrency(pt.revenue)} (${pt.orders} orders)`}
                  style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "0.3rem", height: "100%", justifyContent: "flex-end" }}
                >
                  <span style={{ fontSize: "0.66rem", fontWeight: 700, color: "var(--text-secondary)", fontVariantNumeric: "tabular-nums" }}>
                    ₹{Math.round(pt.revenue)}
                  </span>
                  <div
                    style={{
                      width: "100%",
                      maxWidth: 38,
                      height: `${pct * 0.72}%`,
                      minHeight: 8,
                      borderRadius: "8px 8px 4px 4px",
                      background: "linear-gradient(180deg, #ff4d15 0%, #fb923c 100%)",
                      boxShadow: "0 4px 10px rgba(255,77,21,0.22)",
                      transition: "height 0.35s ease",
                    }}
                  />
                  <span style={{ fontSize: "0.66rem", color: "var(--muted)", whiteSpace: "nowrap" }}>{pt.label}</span>
                  <span style={{ fontSize: "0.62rem", color: "var(--muted)" }}>{pt.orders} ord</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

export function PeakHoursChart({ peakHours = [] }) {
  const maxOrd = Math.max(1, ...peakHours.map((h) => Number(h.orders || 0)));

  return (
    <div className="card stack-sm">
      <div className="row-between">
        <h3>Peak-Hour Demand (24h IST)</h3>
        <span className="text-xs text-muted">Orders per hour</span>
      </div>
      <div style={{ overflowX: "auto", paddingBottom: "0.3rem" }}>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(24, minmax(16px, 1fr))",
            gap: "3px",
            alignItems: "end",
            height: 110,
          }}
        >
          {peakHours.map((h) => {
            const pct = h.orders > 0 ? Math.max(12, Math.round((h.orders / maxOrd) * 100)) : 5;
            const hot = h.orders > 0 && h.orders >= maxOrd * 0.75;
            return (
              <div
                key={h.hour}
                title={`${h.label}: ${h.orders} order(s), ${formatCurrency(h.revenue)}`}
                style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 3, height: "100%", justifyContent: "flex-end" }}
              >
                <div
                  style={{
                    width: "100%",
                    height: `${pct * 0.76}%`,
                    borderRadius: 4,
                    background: hot ? "#e11d48" : h.orders > 0 ? "#0ea5e9" : "var(--border)",
                  }}
                />
                <span style={{ fontSize: "0.56rem", color: "var(--muted)" }}>{h.hour % 3 === 0 ? h.hour : ""}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

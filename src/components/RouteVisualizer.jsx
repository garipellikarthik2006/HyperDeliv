import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "../styles/map.css";
import { Bike, CheckCircle2, Clock, Home, MapPin, Package, Store, Truck, Wifi } from "lucide-react";
import { getOrderEta } from "../lib/eta.js";

const STAGES = [
  { key: "pending", label: "Placed", icon: Package },
  { key: "accepted", label: "Accepted", icon: Store },
  { key: "ready_for_pickup", label: "Ready", icon: CheckCircle2 },
  { key: "out_for_delivery", label: "On the Way", icon: Truck },
  { key: "delivered", label: "Delivered", icon: Home },
];

function getStageIndex(status) {
  switch (status) {
    case "pending":
      return 0;
    case "accepted":
    case "preparing":
      return 1;
    case "ready_for_pickup":
    case "picked_up":
      return 2;
    case "out_for_delivery":
      return 3;
    case "delivered":
      return 4;
    default:
      return 0;
  }
}

function makePin(variant) {
  return L.divIcon({
    className: "hd-pin-wrapper",
    html: `<div class="hd-pin ${variant}"><span class="hd-pin-dot"></span></div>`,
    iconSize: [30, 30],
    iconAnchor: [15, 30],
  });
}

function makeRiderPin(heading = 0) {
  return L.divIcon({
    className: "hd-gps-puck-wrap",
    html: `
      <div class="hd-gps-puck">
        <div class="hd-gps-halo"></div>
        <div class="hd-gps-arrow-circle" style="transform: rotate(${Number(heading) || 0}deg)">
          <div class="hd-gps-arrow-triangle"></div>
        </div>
      </div>`,
    iconSize: [42, 42],
    iconAnchor: [21, 21],
  });
}

export default function RouteVisualizer({ order, nowMs, liveRiderPos = null, wsLive = false }) {
  const currentIndex = getStageIndex(order.status);
  const isCancelled = order.status === "cancelled";
  const pct = isCancelled ? 0 : (currentIndex / (STAGES.length - 1)) * 100;
  const eta = getOrderEta(order, nowMs);

  const prepMin = Number(order.prepMinutes || Math.round((order.estimatedMinutes || 30) * 0.55));
  const transitMin = Number(order.transitMinutes || Math.max(6, (order.estimatedMinutes || 30) - prepMin));
  const totalEta = Math.max(1, prepMin + transitMin);
  const prepPct = Math.round((prepMin / totalEta) * 100);

  const riderLat = liveRiderPos?.lat ?? order.agentLat;
  const riderLng = liveRiderPos?.lng ?? order.agentLng;
  const riderHeading = liveRiderPos?.heading ?? 0;

  const pLat = order.pickupLat ?? 17.4325;
  const pLng = order.pickupLng ?? 78.4071;
  const dLat = order.dropLat ?? 17.4485;
  const dLng = order.dropLng ?? 78.3915;
  const showMap = !isCancelled && order.status !== "delivered" && (order.pickupLat !== null || order.dropLat !== null || (riderLat !== null && riderLng !== null));

  const mapElRef = useRef(null);
  const mapRef = useRef(null);
  const riderMarkerRef = useRef(null);
  const lineRef = useRef(null);

  useEffect(() => {
    if (!showMap || !mapElRef.current) return;
    if (!mapRef.current) {
      const map = L.map(mapElRef.current, { zoomControl: true, attributionControl: false }).setView([pLat, pLng], 13);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19 }).addTo(map);
      L.marker([pLat, pLng], { icon: makePin("pickup") }).addTo(map).bindTooltip(`Pickup: ${order.pickupLocation}`);
      L.marker([dLat, dLng], { icon: makePin("drop") }).addTo(map).bindTooltip(`Drop: ${order.dropLocation}`);
      lineRef.current = L.polyline([[pLat, pLng], [dLat, dLng]], { color: "#ff4d15", weight: 3.5, dashArray: "8 8", opacity: 0.85 }).addTo(map);
      map.fitBounds(L.latLngBounds([[pLat, pLng], [dLat, dLng]]).pad(0.28));
      mapRef.current = map;
    }

    if (riderLat !== null && riderLng !== null) {
      if (!riderMarkerRef.current) {
        riderMarkerRef.current = L.marker([riderLat, riderLng], { icon: makeRiderPin(riderHeading), zIndexOffset: 500 })
          .addTo(mapRef.current)
          .bindTooltip(order.agentName ? `Rider: ${order.agentName}` : "Live Rider Location");
      } else {
        riderMarkerRef.current.setLatLng([riderLat, riderLng]);
        riderMarkerRef.current.setIcon(makeRiderPin(riderHeading));
      }
      if (lineRef.current) {
        lineRef.current.setLatLngs([[pLat, pLng], [riderLat, riderLng], [dLat, dLng]]);
      }
    }
  }, [showMap, pLat, pLng, dLat, dLng, riderLat, riderLng, riderHeading, order.pickupLocation, order.dropLocation, order.agentName]);

  useEffect(() => {
    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        riderMarkerRef.current = null;
        lineRef.current = null;
      }
    };
  }, []);

  return (
    <div className="route-visual stack">
      <div className="row-between" style={{ flexWrap: "wrap", gap: "0.5rem" }}>
        <div>
          <div className="row" style={{ gap: "0.45rem" }}>
            <h3 className="card-title">Live Delivery Route</h3>
            {wsLive && (
              <span className="badge badge-success" style={{ fontSize: "0.66rem" }}>
                <Wifi size={10} /> Real-Time WS
              </span>
            )}
          </div>
          <p className="text-xs text-muted">
            {isCancelled
              ? "This order was cancelled."
              : order.status === "delivered"
              ? "Package reached destination safely."
              : eta?.headline || `Estimated arrival: ~${order.estimatedMinutes || 30} mins`}
          </p>
        </div>
        {riderLat !== null && riderLng !== null && (
          <span className="badge badge-info mono">
            <Bike size={12} />
            {Number(riderLat).toFixed(4)}, {Number(riderLng).toFixed(4)}
          </span>
        )}
      </div>

      {/* Live Moving Rider Pin Map */}
      {showMap && (
        <div style={{ borderRadius: "var(--radius-sm)", overflow: "hidden", border: "1px solid var(--border)" }}>
          <div ref={mapElRef} style={{ height: 260, width: "100%" }} />
          <div className="row-between text-xs text-muted" style={{ padding: "0.45rem 0.75rem", background: "var(--surface-alt)" }}>
            <span>🟢 Pickup • 🟠 Drop-off {riderLat !== null ? "• 🔵 Live Rider Pin" : "• Waiting for rider GPS"}</span>
            {order.batchId && <span className="badge badge-neutral">Batch {order.batchId}</span>}
          </div>
        </div>
      )}

      {/* Prep-Time vs Transit-Time Breakdown */}
      {!isCancelled && order.status !== "delivered" && (
        <div className="stack-xs" style={{ padding: "0.75rem 0.9rem", borderRadius: "var(--radius-sm)", background: "var(--surface-alt)", border: "1px solid var(--border)" }}>
          <div className="row-between text-xs">
            <span className="row font-bold" style={{ gap: "0.3rem" }}><Clock size={12} className="text-primary" /> Prep vs Transit Breakdown</span>
            <span className="font-semibold">Total ~{totalEta} min</span>
          </div>
          <div style={{ display: "flex", height: 9, borderRadius: 999, overflow: "hidden", gap: 2 }}>
            <div style={{ width: `${prepPct}%`, background: "#f59e0b" }} title={`Prep / Print: ~${prepMin} min`} />
            <div style={{ width: `${100 - prepPct}%`, background: "#0ea5e9" }} title={`Transit / Delivery: ~${transitMin} min`} />
          </div>
          <div className="row-between text-xs text-muted">
            <span><strong style={{ color: "#b45309" }}>●</strong> {order.serviceType === "print" ? "Printing" : order.serviceType === "courier" ? "Pickup Prep" : "Kitchen Prep"}: ~{prepMin} min</span>
            <span><strong style={{ color: "#0284c7" }}>●</strong> Rider Transit: ~{transitMin} min</span>
          </div>
        </div>
      )}

      <div className="route-track">
        <div className="route-line-bg" />
        <div className="route-line-fill" style={{ width: `calc(${pct}% - 20px)` }} />
        {STAGES.map((stage, idx) => {
          const Icon = stage.icon;
          const cls =
            isCancelled
              ? "route-node"
              : idx < currentIndex || order.status === "delivered"
              ? "route-node done"
              : idx === currentIndex
              ? "route-node current"
              : "route-node";
          return (
            <div key={stage.key} className="stack-sm" style={{ alignItems: "center", gap: "0.35rem" }}>
              <div className={cls} title={stage.label}>
                <Icon size={16} />
              </div>
              <span className="text-xs font-semibold hide-mobile">{stage.label}</span>
            </div>
          );
        })}
      </div>

      <div className="route-endpoints">
        <div className="route-endpoint-card">
          <span className="route-endpoint-dot pickup" />
          <div className="stack-xs" style={{ gap: "0.15rem" }}>
            <div className="text-xs font-bold text-muted" style={{ textTransform: "uppercase", letterSpacing: "0.05em" }}>
              Pickup
            </div>
            <div className="text-sm font-semibold">{order.pickupLocation}</div>
          </div>
        </div>
        <div className="route-endpoint-card">
          <span className="route-endpoint-dot drop" />
          <div className="stack-xs" style={{ gap: "0.15rem" }}>
            <div className="text-xs font-bold text-muted" style={{ textTransform: "uppercase", letterSpacing: "0.05em" }}>
              Drop-off
            </div>
            <div className="text-sm font-semibold">{order.dropLocation}</div>
          </div>
        </div>
      </div>
    </div>
  );
}

import { query } from "../db.js";
import { haversineKm, safeJsonParse } from "./helpers.js";

export const SERVICE_ZONES = [
  "Madhapur",
  "Hitec City",
  "Jubilee Hills",
  "Banjara Hills",
  "Gachibowli",
  "Central Hub",
  "Kukatpally",
  "Secunderabad",
];

function isWithinShiftNow(shiftStart = "09:00", shiftEnd = "21:00", shiftDays = null) {
  const nowIst = new Date(new Date().toLocaleString("en-US", { timeZone: process.env.DISPLAY_TIMEZONE || "Asia/Kolkata" }));
  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const today = dayNames[nowIst.getDay()];
  if (Array.isArray(shiftDays) && shiftDays.length > 0 && !shiftDays.includes(today)) {
    return false;
  }
  const minsNow = nowIst.getHours() * 60 + nowIst.getMinutes();
  const [sh, sm] = String(shiftStart || "09:00").split(":").map(Number);
  const [eh, em] = String(shiftEnd || "21:00").split(":").map(Number);
  const startM = (Number.isFinite(sh) ? sh : 9) * 60 + (Number.isFinite(sm) ? sm : 0);
  const endM = (Number.isFinite(eh) ? eh : 21) * 60 + (Number.isFinite(em) ? em : 0);
  if (endM >= startM) return minsNow >= startM && minsNow <= endM;
  return minsNow >= startM || minsNow <= endM; // overnight shift
}

function inferZoneFromText(text = "") {
  const lower = String(text || "").toLowerCase();
  return SERVICE_ZONES.find((z) => lower.includes(z.toLowerCase())) || "";
}

export async function findBestNearestRider(order) {
  const targetLat = Number.isFinite(Number(order.pickup_lat)) ? Number(order.pickup_lat) : 17.4325;
  const targetLng = Number.isFinite(Number(order.pickup_lng)) ? Number(order.pickup_lng) : 78.4071;
  const targetZone = inferZoneFromText(`${order.pickup_location || ""} ${order.drop_location || ""}`);

  const riders = await query(
    `SELECT u.id, u.full_name, u.email, u.phone, u.vehicle_type, u.vehicle_number,
            u.current_lat, u.current_lng, u.is_online, u.kyc_status,
            u.service_zone, u.shift_start, u.shift_end, u.shift_days_json,
            (SELECT COUNT(*) FROM orders o WHERE o.agent_id = u.id AND o.status IN ('accepted','preparing','ready_for_pickup','picked_up','out_for_delivery')) AS active_count
     FROM users u
     WHERE u.role = 'agent' AND u.is_approved = 1 AND u.is_active = 1 AND u.deleted_at IS NULL`
  );

  if (riders.length === 0) return { selected: null, candidates: [] };

  const scored = riders.map((r) => {
    const hasGps = r.current_lat !== null && r.current_lng !== null;
    const distanceKm = hasGps
      ? Number(haversineKm(Number(r.current_lat), Number(r.current_lng), targetLat, targetLng).toFixed(2))
      : 5.0;
    const activeCount = Number(r.active_count || 0);
    const sameZone = Boolean(targetZone && r.service_zone && r.service_zone.toLowerCase() === targetZone.toLowerCase());
    const shiftDays = safeJsonParse(r.shift_days_json, null);
    const inShift = isWithinShiftNow(r.shift_start, r.shift_end, shiftDays);
    const kycVerified = r.kyc_status === "verified";

    // Lower score = better match
    let score = distanceKm * 1.0 + activeCount * 2.5;
    if (!r.is_online) score += 20;
    if (sameZone) score -= 1.5;
    if (inShift) score -= 1.0;
    if (kycVerified) score -= 0.75;
    if (activeCount >= 3) score += 15;

    return {
      ...r,
      distanceKm,
      activeCount,
      sameZone,
      inShift,
      kycVerified,
      score: Number(score.toFixed(2)),
    };
  });

  scored.sort((a, b) => a.score - b.score);
  return { selected: scored[0], candidates: scored };
}

// Greedy precedence-aware nearest-neighbor TSP stop optimizer for a rider's active orders
export function optimizeStopSequence(orders, startLat = 17.4325, startLng = 78.4071) {
  const stops = [];
  const pickedSet = new Set();

  for (const o of orders) {
    const pLat = o.pickup_lat !== null && o.pickup_lat !== undefined ? Number(o.pickup_lat) : 17.438;
    const pLng = o.pickup_lng !== null && o.pickup_lng !== undefined ? Number(o.pickup_lng) : 78.402;
    const dLat = o.drop_lat !== null && o.drop_lat !== undefined ? Number(o.drop_lat) : 17.448;
    const dLng = o.drop_lng !== null && o.drop_lng !== undefined ? Number(o.drop_lng) : 78.391;
    const alreadyPicked = ["picked_up", "out_for_delivery"].includes(o.status);

    if (alreadyPicked) {
      pickedSet.add(o.id);
    } else {
      stops.push({
        orderId: o.id,
        orderCode: o.order_code,
        type: "pickup",
        label: o.pickup_location,
        lat: pLat,
        lng: pLng,
      });
    }
    stops.push({
      orderId: o.id,
      orderCode: o.order_code,
      type: "drop",
      label: o.drop_location,
      lat: dLat,
      lng: dLng,
    });
  }

  // Baseline naive sequential distance (unoptimized)
  let naiveKm = 0;
  let nLat = startLat, nLng = startLng;
  for (const s of stops) {
    naiveKm += haversineKm(nLat, nLng, s.lat, s.lng);
    nLat = s.lat; nLng = s.lng;
  }

  const remaining = [...stops];
  const ordered = [];
  let curLat = startLat, curLng = startLng;
  let optKm = 0;

  while (remaining.length > 0) {
    let bestIdx = -1;
    let bestDist = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const s = remaining[i];
      if (s.type === "drop" && !pickedSet.has(s.orderId)) continue;
      const d = haversineKm(curLat, curLng, s.lat, s.lng);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    if (bestIdx === -1) bestIdx = 0;
    const chosen = remaining.splice(bestIdx, 1)[0];
    if (chosen.type === "pickup") pickedSet.add(chosen.orderId);
    optKm += bestDist === Infinity ? 0 : bestDist;
    ordered.push({ ...chosen, legDistanceKm: Number((bestDist === Infinity ? 0 : bestDist).toFixed(2)) });
    curLat = chosen.lat;
    curLng = chosen.lng;
  }

  return {
    orderedStops: ordered,
    totalDistanceKm: Number(optKm.toFixed(2)),
    naiveDistanceKm: Number(naiveKm.toFixed(2)),
    savedDistanceKm: Number(Math.max(0, naiveKm - optKm).toFixed(2)),
  };
}

export function buildBatchSuggestions(orders) {
  const unbatched = orders.filter((o) => !o.batch_id && ["accepted", "preparing", "ready_for_pickup"].includes(o.status));
  const groups = [];
  const used = new Set();

  for (let i = 0; i < unbatched.length; i++) {
    const seed = unbatched[i];
    if (used.has(seed.id)) continue;
    const cluster = [seed];
    used.add(seed.id);

    const sLat = seed.pickup_lat !== null ? Number(seed.pickup_lat) : 17.4325;
    const sLng = seed.pickup_lng !== null ? Number(seed.pickup_lng) : 78.4071;

    for (let j = i + 1; j < unbatched.length && cluster.length < 3; j++) {
      const cand = unbatched[j];
      if (used.has(cand.id)) continue;
      const sameVendor = seed.vendor_id && cand.vendor_id && seed.vendor_id === cand.vendor_id;
      const cLat = cand.pickup_lat !== null ? Number(cand.pickup_lat) : 17.4325;
      const cLng = cand.pickup_lng !== null ? Number(cand.pickup_lng) : 78.4071;
      const nearPickup = haversineKm(sLat, sLng, cLat, cLng) <= 2.5;
      if (sameVendor || nearPickup) {
        cluster.push(cand);
        used.add(cand.id);
      }
    }

    if (cluster.length >= 2) {
      const opt = optimizeStopSequence(cluster, sLat, sLng);
      groups.push({
        suggestedId: `SUG-${cluster.map((c) => c.id).join("-")}`,
        orderIds: cluster.map((c) => c.id),
        orderCodes: cluster.map((c) => c.order_code),
        stopCount: opt.orderedStops.length,
        totalDistanceKm: opt.totalDistanceKm,
        savedDistanceKm: opt.savedDistanceKm,
        orderedStops: opt.orderedStops,
      });
    }
  }
  return groups;
}

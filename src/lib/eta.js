function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.asin(Math.sqrt(a));
}

export function formatClockTime(dateInput) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("en-IN", {
    hour: "numeric",
    minute: "2-digit",
  });
}

/**
 * Computes human-readable live ETA info for any order.
 */
export function getOrderEta(order, nowMs = Date.now()) {
  if (!order) return null;

  if (order.status === "delivered") {
    const deliveredAt = order.deliveredAt || order.updatedAt || order.createdAt;
    return {
      state: "delivered",
      headline: `Delivered at ${formatClockTime(deliveredAt)}`,
      shortLabel: `Delivered ${formatClockTime(deliveredAt)}`,
      remainingMinutes: 0,
      arrivalTimeLabel: formatClockTime(deliveredAt),
      progressPct: 100,
    };
  }

  if (order.status === "cancelled") {
    return {
      state: "cancelled",
      headline: "Order Cancelled",
      shortLabel: "Cancelled",
      remainingMinutes: 0,
      arrivalTimeLabel: "—",
      progressPct: 0,
    };
  }

  const totalMinutes = Math.max(5, Number(order.estimatedMinutes || 30));
  const createdMs = new Date(order.createdAt || nowMs).getTime();
  const baseTargetMs = Number.isNaN(createdMs) ? nowMs + totalMinutes * 60000 : createdMs + totalMinutes * 60000;

  // Use live rider GPS -> customer drop distance when available during active transit
  let liveTargetMs = baseTargetMs;
  let source = "estimated";
  if (
    ["picked_up", "out_for_delivery"].includes(order.status) &&
    Number.isFinite(order.agentLat) &&
    Number.isFinite(order.agentLng) &&
    Number.isFinite(order.dropLat) &&
    Number.isFinite(order.dropLng)
  ) {
    const km = haversineKm(order.agentLat, order.agentLng, order.dropLat, order.dropLng);
    const liveTravelMin = Math.max(2, Math.round((km / 22) * 60) + 1);
    liveTargetMs = nowMs + liveTravelMin * 60000;
    source = "live_gps";
  }

  const diffMin = Math.ceil((liveTargetMs - nowMs) / 60000);
  const arrivalTimeLabel = formatClockTime(liveTargetMs);
  const elapsedMin = Math.max(0, (nowMs - createdMs) / 60000);
  const progressPct = Math.max(6, Math.min(96, Math.round((elapsedMin / totalMinutes) * 100)));

  if (diffMin <= 0) {
    return {
      state: "arriving",
      source,
      headline: "Arriving shortly",
      shortLabel: "Arriving shortly",
      remainingMinutes: 0,
      arrivalTimeLabel: formatClockTime(nowMs + 5 * 60000),
      progressPct: 95,
      totalMinutes,
    };
  }

  return {
    state: "active",
    source,
    headline: `Arriving by ${arrivalTimeLabel} (~${diffMin} min${diffMin === 1 ? "" : "s"} left)`,
    shortLabel: `ETA ~${diffMin} min (${arrivalTimeLabel})`,
    remainingMinutes: diffMin,
    arrivalTimeLabel,
    progressPct,
    totalMinutes,
  };
}

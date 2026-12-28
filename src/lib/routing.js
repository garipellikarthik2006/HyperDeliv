const OSRM_BASE = "https://router.project-osrm.org/route/v1/driving";

export function haversineMeters(a, b) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function computeBearingDegrees(from, to) {
  const toRad = (d) => (d * Math.PI) / 180;
  const toDeg = (r) => (r * 180) / Math.PI;
  const dLng = toRad(to.lng - from.lng);
  const lat1 = toRad(from.lat);
  const lat2 = toRad(to.lat);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export function minDistanceToPolylineMeters(point, coords = []) {
  if (!coords || coords.length === 0) return Infinity;
  let min = Infinity;
  for (let i = 0; i < coords.length; i += 1) {
    const d = haversineMeters(point, { lat: coords[i][0], lng: coords[i][1] });
    if (d < min) min = d;
  }
  return min;
}

function formatModifier(modifier = "") {
  if (modifier === "uturn") return "U-turn";
  return modifier.replaceAll("_", " ");
}

function formatStepInstruction(step) {
  const type = step?.maneuver?.type || "continue";
  const rawMod = step?.maneuver?.modifier || "";
  const mod = formatModifier(rawMod);
  const name = step?.name ? ` onto ${step.name}` : "";

  if (type === "depart") return `Head ${mod || "out"}${step?.name ? ` on ${step.name}` : ""}`.trim();
  if (type === "arrive") return "Arrive at customer destination";
  if (rawMod === "uturn") return `Make a U-turn${name}`;
  if (type === "roundabout" || type === "rotary") {
    const exit = step?.maneuver?.exit ? ` (take exit ${step.maneuver.exit})` : "";
    return `At roundabout${exit}${name}`;
  }
  if (type === "turn") return `Turn ${mod || "ahead"}${name}`;
  if (type === "fork") return `Keep ${mod || "straight"}${name}`;
  if (type === "merge") return `Merge ${mod || ""}${name}`.trim();
  if (type === "end of road") return `Turn ${mod || "ahead"}${name}`;
  if (type === "new name") return `Continue${name}`;
  return `${mod ? `Continue ${mod}` : "Continue"}${name}`;
}

function normalizeOsrmRoute(route, index) {
  const coordinates = route.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
  const rawSteps = route.legs?.[0]?.steps || [];
  const steps = rawSteps.map((s, idx) => ({
    id: `${index}-${idx}-${s.maneuver?.type || "step"}`,
    instruction: formatStepInstruction(s),
    roadName: s.name || "",
    distanceMeters: Number(s.distance || 0),
    durationSeconds: Number(s.duration || 0),
    type: s.maneuver?.type || "continue",
    modifier: s.maneuver?.modifier || "",
    location: Array.isArray(s.maneuver?.location)
      ? { lat: Number(s.maneuver.location[1]), lng: Number(s.maneuver.location[0]) }
      : null,
  }));

  const majorRoad =
    steps.find((s) => s.roadName && s.distanceMeters > 300)?.roadName ||
    steps.find((s) => s.roadName)?.roadName ||
    "Fastest route";

  return {
    id: `route-${index}`,
    summary: majorRoad,
    coordinates,
    distanceMeters: Number(route.distance || 0),
    durationSeconds: Number(route.duration || 0),
    steps,
    isFallback: false,
  };
}

/**
 * Fetches 1–3 real driving route alternatives from OSRM.
 */
export async function fetchDrivingRoutes(origin, destination, signal) {
  const url = `${OSRM_BASE}/${encodeURIComponent(origin.lng)},${encodeURIComponent(
    origin.lat
  )};${encodeURIComponent(destination.lng)},${encodeURIComponent(
    destination.lat
  )}?overview=full&geometries=geojson&steps=true&alternatives=true`;

  try {
    const res = await fetch(url, { signal });
    if (!res.ok) throw new Error(`OSRM HTTP ${res.status}`);
    const data = await res.json();
    const list = (data?.routes || []).filter((r) => r?.geometry?.coordinates?.length > 0);
    if (list.length === 0) throw new Error("No driving route returned");
    return list.slice(0, 3).map(normalizeOsrmRoute);
  } catch (err) {
    if (err.name === "AbortError") throw err;
    const dist = haversineMeters(origin, destination);
    return [
      {
        id: "route-fallback",
        summary: "Direct line estimate",
        coordinates: [
          [origin.lat, origin.lng],
          [destination.lat, destination.lng],
        ],
        distanceMeters: dist,
        durationSeconds: Math.max(60, Math.round((dist / 1000 / 24) * 3600)),
        steps: [
          {
            id: "fb-0",
            instruction: "Head toward the customer destination pin",
            distanceMeters: dist,
            durationSeconds: 0,
            type: "depart",
            modifier: "",
            location: origin,
          },
          {
            id: "fb-1",
            instruction: "Arrive at customer destination",
            distanceMeters: 0,
            durationSeconds: 0,
            type: "arrive",
            modifier: "",
            location: destination,
          },
        ],
        isFallback: true,
      },
    ];
  }
}

export function buildGoogleMapsUrl({ origin, destination, originText, destinationText }) {
  const params = new URLSearchParams({
    api: "1",
    travelmode: "driving",
  });
  if (origin && Number.isFinite(origin.lat) && Number.isFinite(origin.lng)) {
    params.set("origin", `${origin.lat},${origin.lng}`);
  } else if (originText) {
    params.set("origin", originText);
  }

  if (destination && Number.isFinite(destination.lat) && Number.isFinite(destination.lng)) {
    params.set("destination", `${destination.lat},${destination.lng}`);
  } else if (destinationText) {
    params.set("destination", destinationText);
  }

  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

export function formatDistance(meters) {
  const m = Number(meters || 0);
  if (m < 1000) return `${Math.round(m)} m`;
  return `${(m / 1000).toFixed(m >= 10000 ? 1 : 2)} km`;
}

export function formatDuration(seconds) {
  const mins = Math.max(1, Math.round(Number(seconds || 0) / 60));
  if (mins < 60) return `${mins} min`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem ? `${hrs} hr ${rem} min` : `${hrs} hr`;
}

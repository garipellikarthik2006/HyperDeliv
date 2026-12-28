const NOMINATIM_BASE = "https://nominatim.openstreetmap.org";

export const DEFAULT_MAP_CENTER = { lat: 17.385, lng: 78.4867 };

function formatAddressFromNominatim(data) {
  if (!data) return "";
  if (data.display_name) {
    const parts = data.display_name
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    return parts.slice(0, 6).join(", ");
  }
  return "";
}

export async function searchLocations(query, signal, options = {}) {
  const trimmed = String(query || "").trim();
  if (trimmed.length < 3) return [];

  const params = new URLSearchParams({
    format: "jsonv2",
    addressdetails: "1",
    limit: "5",
    "accept-language": "en",
    q: trimmed,
  });

  // Bias local searches to India by default so short neighborhood names never jump 10,000 km away
  if (options.countryCodes !== null) {
    params.set("countrycodes", options.countryCodes || "in");
  }

  const url = `${NOMINATIM_BASE}/search?${params.toString()}`;
  const res = await fetch(url, {
    signal,
    headers: { Accept: "application/json" },
  });

  if (!res.ok) {
    throw new Error("Location search is temporarily unavailable.");
  }

  const rows = await res.json();
  return (Array.isArray(rows) ? rows : []).map((row) => ({
    id: `${row.place_id}-${row.lat}-${row.lon}`,
    label: row.name || row.display_name?.split(",")[0] || "Selected location",
    address: formatAddressFromNominatim(row),
    lat: Number(row.lat),
    lng: Number(row.lon),
    landmark: row.address?.suburb || row.address?.neighbourhood || row.address?.road || "",
  }));
}

export async function reverseGeocode(lat, lng, signal) {
  const url = `${NOMINATIM_BASE}/reverse?format=jsonv2&zoom=18&addressdetails=1&accept-language=en&lat=${encodeURIComponent(
    lat
  )}&lon=${encodeURIComponent(lng)}`;

  const res = await fetch(url, {
    signal,
    headers: { Accept: "application/json" },
  });

  if (!res.ok) {
    throw new Error("Unable to fetch address for this pin.");
  }

  const data = await res.json();
  return {
    address: formatAddressFromNominatim(data) || `${Number(lat).toFixed(5)}, ${Number(lng).toFixed(5)}`,
    landmark:
      data.address?.neighbourhood ||
      data.address?.suburb ||
      data.address?.road ||
      data.address?.city_district ||
      "",
  };
}

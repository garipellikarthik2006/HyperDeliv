import { useCallback, useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "../styles/map.css";
import { Crosshair, Loader2, LocateFixed, MapPin, Search } from "lucide-react";
import { DEFAULT_MAP_CENTER, reverseGeocode, searchLocations } from "../lib/geocoding.js";

function createPinIcon(variant = "drop") {
  return L.divIcon({
    className: "hd-pin-wrapper",
    html: `<div class="hd-pin ${variant === "pickup" ? "pickup" : "drop"}"><span class="hd-pin-dot"></span></div>`,
    iconSize: [34, 34],
    iconAnchor: [17, 34],
  });
}

/**
 * Interactive OpenStreetMap + Leaflet location picker.
 * Supports: click-to-drop-pin, draggable pin, place search (Nominatim),
 * GPS "Use My Location", and optional secondary marker (for courier routes).
 */
export default function LocationMapPicker({
  coords = null,
  address = "",
  secondaryCoords = null,
  pinVariant = "drop",
  height = 310,
  hint = "Click anywhere or drag the pin to select location",
  placeholder = "Search area, street, college, or landmark...",
  onChange,
}) {
  const mapElRef = useRef(null);
  const mapRef = useRef(null);
  const primaryMarkerRef = useRef(null);
  const secondaryMarkerRef = useRef(null);
  const routeLineRef = useRef(null);
  const onChangeRef = useRef(onChange);
  const pinVariantRef = useRef(pinVariant);
  const activeAbortRef = useRef(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [suggestions, setSuggestions] = useState([]);
  const [searching, setSearching] = useState(false);
  const [locating, setLocating] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [statusError, setStatusError] = useState("");
  const [currentCoords, setCurrentCoords] = useState(coords || null);
  const [currentAddress, setCurrentAddress] = useState(address || "");

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    pinVariantRef.current = pinVariant;
    if (primaryMarkerRef.current) {
      primaryMarkerRef.current.setIcon(createPinIcon(pinVariant));
    }
  }, [pinVariant]);

  useEffect(() => {
    setCurrentAddress(address || "");
  }, [address]);

  const emitLocation = useCallback(async (lat, lng, presetAddress = null, presetLandmark = "") => {
    const cleanLat = Number(lat);
    const cleanLng = Number(lng);
    setCurrentCoords({ lat: cleanLat, lng: cleanLng });
    setStatusError("");

    if (presetAddress) {
      setCurrentAddress(presetAddress);
      onChangeRef.current?.({
        lat: cleanLat,
        lng: cleanLng,
        address: presetAddress,
        landmark: presetLandmark,
      });
      return;
    }

    if (activeAbortRef.current) activeAbortRef.current.abort();
    const controller = new AbortController();
    activeAbortRef.current = controller;

    setResolving(true);
    try {
      const geo = await reverseGeocode(cleanLat, cleanLng, controller.signal);
      if (controller.signal.aborted) return;
      setCurrentAddress(geo.address);
      onChangeRef.current?.({
        lat: cleanLat,
        lng: cleanLng,
        address: geo.address,
        landmark: geo.landmark,
      });
    } catch (err) {
      if (err.name === "AbortError") return;
      const fallback = `${cleanLat.toFixed(5)}, ${cleanLng.toFixed(5)}`;
      setCurrentAddress(fallback);
      setStatusError("Pin placed! Couldn't auto-resolve street name — you can edit the address manually.");
      onChangeRef.current?.({
        lat: cleanLat,
        lng: cleanLng,
        address: fallback,
        landmark: "",
      });
    } finally {
      if (!controller.signal.aborted) setResolving(false);
    }
  }, []);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!mapElRef.current || mapRef.current) return;

    const initialCenter = coords ? [coords.lat, coords.lng] : [DEFAULT_MAP_CENTER.lat, DEFAULT_MAP_CENTER.lng];
    const map = L.map(mapElRef.current, {
      center: initialCenter,
      zoom: coords ? 16 : 13,
      zoomControl: true,
      attributionControl: true,
    });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 19,
    }).addTo(map);

    mapRef.current = map;

    const placePrimaryMarker = (lat, lng, pan = false) => {
      if (primaryMarkerRef.current) {
        primaryMarkerRef.current.setLatLng([lat, lng]);
      } else {
        const marker = L.marker([lat, lng], {
          draggable: true,
          icon: createPinIcon(pinVariantRef.current),
        }).addTo(map);

        marker.on("dragend", () => {
          const pos = marker.getLatLng();
          emitLocation(pos.lat, pos.lng);
        });
        primaryMarkerRef.current = marker;
      }
      if (pan) {
        map.setView([lat, lng], Math.max(map.getZoom(), 16), { animate: true });
      }
    };

    if (coords) {
      placePrimaryMarker(coords.lat, coords.lng, false);
    }

    map.on("click", (e) => {
      const { lat, lng } = e.latlng;
      placePrimaryMarker(lat, lng, true);
      emitLocation(lat, lng);
    });

    // Ensure proper sizing when rendered inside modals or dynamic grids
    const timer1 = setTimeout(() => map.invalidateSize(), 120);
    const timer2 = setTimeout(() => map.invalidateSize(), 420);

    let observer;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => map.invalidateSize());
      observer.observe(mapElRef.current);
    }

    return () => {
      clearTimeout(timer1);
      clearTimeout(timer2);
      if (observer) observer.disconnect();
      if (activeAbortRef.current) activeAbortRef.current.abort();
      map.remove();
      mapRef.current = null;
      primaryMarkerRef.current = null;
      secondaryMarkerRef.current = null;
      routeLineRef.current = null;
    };
  }, [emitLocation]);

  // Sync external coords prop changes (e.g., switching between Pickup and Drop-off on courier page)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (coords && Number.isFinite(coords.lat) && Number.isFinite(coords.lng)) {
      setCurrentCoords({ lat: coords.lat, lng: coords.lng });
      if (primaryMarkerRef.current) {
        primaryMarkerRef.current.setLatLng([coords.lat, coords.lng]);
      } else {
        const marker = L.marker([coords.lat, coords.lng], {
          draggable: true,
          icon: createPinIcon(pinVariantRef.current),
        }).addTo(map);
        marker.on("dragend", () => {
          const pos = marker.getLatLng();
          emitLocation(pos.lat, pos.lng);
        });
        primaryMarkerRef.current = marker;
      }
      map.setView([coords.lat, coords.lng], Math.max(map.getZoom(), 15), { animate: true });
    } else if (!coords && primaryMarkerRef.current) {
      map.removeLayer(primaryMarkerRef.current);
      primaryMarkerRef.current = null;
      setCurrentCoords(null);
    }
  }, [coords?.lat, coords?.lng, emitLocation]);

  // Render optional secondary marker + dashed route line (for Courier Pickup -> Drop preview)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (secondaryMarkerRef.current) {
      map.removeLayer(secondaryMarkerRef.current);
      secondaryMarkerRef.current = null;
    }
    if (routeLineRef.current) {
      map.removeLayer(routeLineRef.current);
      routeLineRef.current = null;
    }

    if (secondaryCoords && Number.isFinite(secondaryCoords.lat) && Number.isFinite(secondaryCoords.lng)) {
      const otherVariant = pinVariant === "pickup" ? "drop" : "pickup";
      secondaryMarkerRef.current = L.marker([secondaryCoords.lat, secondaryCoords.lng], {
        draggable: false,
        icon: createPinIcon(otherVariant),
      }).addTo(map);

      if (currentCoords && Number.isFinite(currentCoords.lat) && Number.isFinite(currentCoords.lng)) {
        routeLineRef.current = L.polyline(
          [
            [currentCoords.lat, currentCoords.lng],
            [secondaryCoords.lat, secondaryCoords.lng],
          ],
          { color: "#fc5d1e", weight: 3, dashArray: "7 7", opacity: 0.85 }
        ).addTo(map);
        map.fitBounds(routeLineRef.current.getBounds(), { padding: [46, 46], maxZoom: 15 });
      }
    }
  }, [secondaryCoords?.lat, secondaryCoords?.lng, currentCoords?.lat, currentCoords?.lng, pinVariant]);

  const handleSearch = async () => {
    const q = searchQuery.trim();
    if (q.length < 3) {
      setStatusError("Type at least 3 characters to search.");
      return;
    }
    setSearching(true);
    setStatusError("");
    try {
      const results = await searchLocations(q);
      setSuggestions(results);
      if (results.length === 0) {
        setStatusError("No matching locations found. Try a broader area or landmark.");
      }
    } catch (err) {
      setStatusError(err.message);
    } finally {
      setSearching(false);
    }
  };

  const handleSelectSuggestion = (item) => {
    setSuggestions([]);
    setSearchQuery(item.label);
    const map = mapRef.current;
    if (map) {
      if (primaryMarkerRef.current) {
        primaryMarkerRef.current.setLatLng([item.lat, item.lng]);
      } else {
        const marker = L.marker([item.lat, item.lng], {
          draggable: true,
          icon: createPinIcon(pinVariantRef.current),
        }).addTo(map);
        marker.on("dragend", () => {
          const pos = marker.getLatLng();
          emitLocation(pos.lat, pos.lng);
        });
        primaryMarkerRef.current = marker;
      }
      map.setView([item.lat, item.lng], 16, { animate: true });
    }
    emitLocation(item.lat, item.lng, item.address, item.landmark);
  };

  const handleLocateMe = () => {
    if (!navigator.geolocation) {
      setStatusError("Your browser does not support GPS location.");
      return;
    }
    setLocating(true);
    setStatusError("");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        const map = mapRef.current;
        if (map) {
          if (primaryMarkerRef.current) {
            primaryMarkerRef.current.setLatLng([latitude, longitude]);
          } else {
            const marker = L.marker([latitude, longitude], {
              draggable: true,
              icon: createPinIcon(pinVariantRef.current),
            }).addTo(map);
            marker.on("dragend", () => {
              const p = marker.getLatLng();
              emitLocation(p.lat, p.lng);
            });
            primaryMarkerRef.current = marker;
          }
          map.setView([latitude, longitude], 17, { animate: true });
        }
        emitLocation(latitude, longitude);
        setLocating(false);
      },
      (err) => {
        setLocating(false);
        setStatusError(
          err.code === 1
            ? "Location permission denied. Allow location access or click directly on the map."
            : "Could not detect your current location. Try searching or clicking on the map."
        );
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleRecenter = () => {
    const map = mapRef.current;
    if (!map) return;
    const target = currentCoords || DEFAULT_MAP_CENTER;
    map.setView([target.lat, target.lng], currentCoords ? 16 : 13, { animate: true });
  };

  return (
    <div className="map-picker">
      <div className="map-toolbar">
        <div className="map-search-wrap">
          <Search size={16} className="map-search-icon" />
          <input
            type="text"
            className="map-search-input"
            placeholder={placeholder}
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              if (e.target.value.trim().length < 3) setSuggestions([]);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleSearch();
              }
            }}
          />
          <button type="button" className="map-search-btn" onClick={handleSearch} disabled={searching}>
            {searching ? "..." : "Find"}
          </button>

          {suggestions.length > 0 && (
            <div className="map-suggestions">
              {suggestions.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="map-suggestion-item"
                  onClick={() => handleSelectSuggestion(item)}
                >
                  <MapPin size={15} className="text-primary" style={{ flexShrink: 0, marginTop: 2 }} />
                  <div className="stack-xs" style={{ gap: "0.1rem", minWidth: 0 }}>
                    <strong className="text-sm">{item.label}</strong>
                    <span className="text-xs text-muted">{item.address}</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          className="btn btn-outline btn-sm"
          style={{ height: 42, whiteSpace: "nowrap" }}
          onClick={handleLocateMe}
          disabled={locating}
        >
          {locating ? <Loader2 size={15} className="spin-icon" /> : <LocateFixed size={15} className="text-primary" />}
          {locating ? "Locating..." : "Use My Location"}
        </button>
      </div>

      <div className="map-frame" style={{ height }}>
        <div ref={mapElRef} className="map-canvas" />
        <div className="map-hint-chip">
          <MapPin size={12} /> {resolving ? "Finding street address..." : hint}
        </div>
        <button
          type="button"
          className="map-recenter-btn"
          title="Recenter map"
          aria-label="Recenter map"
          onClick={handleRecenter}
        >
          <Crosshair size={16} />
        </button>
      </div>

      {statusError && <p className="field-error">{statusError}</p>}

      {currentCoords && (
        <div className="map-footer-bar">
          <div className="stack-xs" style={{ gap: "0.12rem", flex: 1, minWidth: 0 }}>
            <span className="text-xs font-bold text-muted" style={{ textTransform: "uppercase", letterSpacing: "0.04em" }}>
              {pinVariant === "pickup" ? "Selected Pickup Pin" : "Selected Delivery Pin"}
            </span>
            <span className="text-sm font-semibold">
              {resolving ? "Resolving address..." : currentAddress || "Pin placed on map"}
            </span>
          </div>
          <span className="map-coords-pill">
            {currentCoords.lat.toFixed(5)}, {currentCoords.lng.toFixed(5)}
          </span>
        </div>
      )}
    </div>
  );
}

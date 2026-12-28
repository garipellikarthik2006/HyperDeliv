import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "../styles/map.css";
import {
  ArrowLeft,
  ArrowUp,
  ArrowUpDown,
  CornerUpLeft,
  CornerUpRight,
  ExternalLink,
  Flag,
  Loader2,
  LocateFixed,
  Navigation,
  Phone,
  Play,
  RotateCcw,
  ShieldCheck,
  Square,
} from "lucide-react";
import { useToast } from "../context/ToastContext.jsx";
import { apiRequest } from "../lib/api.js";
import { DEFAULT_MAP_CENTER, reverseGeocode, searchLocations } from "../lib/geocoding.js";
import {
  buildGoogleMapsUrl,
  computeBearingDegrees,
  fetchDrivingRoutes,
  formatDistance,
  formatDuration,
  haversineMeters,
  minDistanceToPolylineMeters,
} from "../lib/routing.js";
import { formatCurrency } from "../lib/format.js";
import { ServiceBadge, StatusBadge } from "../components/StatusBadge.jsx";
import OtpModal from "../components/OtpModal.jsx";

function createEndpointPin(variant) {
  return L.divIcon({
    className: "hd-pin-wrapper",
    html: `<div class="hd-pin ${variant === "start" ? "pickup" : "drop"}"><span class="hd-pin-dot"></span></div>`,
    iconSize: [34, 34],
    iconAnchor: [17, 34],
  });
}

function createGpsPuckIcon(heading = 0) {
  const safeDeg = Number.isFinite(heading) ? heading : 0;
  return L.divIcon({
    className: "hd-gps-puck-wrap",
    html: `
      <div class="hd-gps-puck">
        <div class="hd-gps-halo"></div>
        <div class="hd-gps-arrow-circle" style="transform: rotate(${safeDeg}deg)">
          <div class="hd-gps-arrow-triangle"></div>
        </div>
      </div>
    `,
    iconSize: [44, 44],
    iconAnchor: [22, 22],
  });
}

function ManeuverIcon({ type, modifier, size = 18 }) {
  if (type === "arrive") return <Flag size={size} />;
  if (modifier === "uturn") return <RotateCcw size={size} />;
  if (modifier && modifier.includes("left")) return <CornerUpLeft size={size} />;
  if (modifier && modifier.includes("right")) return <CornerUpRight size={size} />;
  return <ArrowUp size={size} />;
}

export default function AgentRoutePage() {
  const { orderCode } = useParams();
  const navigate = useNavigate();
  const { toast } = useToast();

  const mapElRef = useRef(null);
  const mapRef = useRef(null);
  const startMarkerRef = useRef(null);
  const destMarkerRef = useRef(null);
  const gpsMarkerRef = useRef(null);
  const routeLayersRef = useRef([]);
  const routeAbortRef = useRef(null);
  const watchIdRef = useRef(null);
  const simTimerRef = useRef(null);
  const lastLocationPostRef = useRef(0);
  const lastRerouteRef = useRef(0);
  const prevLivePosRef = useRef(null);
  const followGpsRef = useRef(true);
  const editModeRef = useRef("dest");
  const activeRouteRef = useRef(null);

  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);

  const [startCoords, setStartCoords] = useState(null);
  const [startQuery, setStartQuery] = useState("");
  const [startSuggestions, setStartSuggestions] = useState([]);
  const [destCoords, setDestCoords] = useState(null);
  const [destQuery, setDestQuery] = useState("");
  const [destSuggestions, setDestSuggestions] = useState([]);
  const [searchingField, setSearchingField] = useState(null);
  const [editMode, setEditMode] = useState("dest");
  const [geocodeWarning, setGeocodeWarning] = useState("");

  const [routes, setRoutes] = useState([]);
  const [selectedRouteIdx, setSelectedRouteIdx] = useState(0);
  const [routingBusy, setRoutingBusy] = useState(false);

  // Live navigation state
  const [navMode, setNavMode] = useState("idle"); // idle | gps | simulating
  const [livePos, setLivePos] = useState(null);
  const [liveHeading, setLiveHeading] = useState(0);
  const [liveSpeedMps, setLiveSpeedMps] = useState(0);
  const [followGps, setFollowGps] = useState(true);
  const [activeStepIdx, setActiveStepIdx] = useState(0);
  const [nextTurnDistMeters, setNextTurnDistMeters] = useState(0);
  const [remainingMeters, setRemainingMeters] = useState(0);
  const [arrived, setArrived] = useState(false);
  const [locating, setLocating] = useState(false);
  const [otpOpen, setOtpOpen] = useState(false);

  const activeRoute = routes[selectedRouteIdx] || routes[0] || null;

  useEffect(() => {
    activeRouteRef.current = activeRoute;
  }, [activeRoute]);

  useEffect(() => {
    followGpsRef.current = followGps;
  }, [followGps]);

  useEffect(() => {
    editModeRef.current = editMode;
  }, [editMode]);

  const stopNavigation = useCallback(() => {
    if (watchIdRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    if (simTimerRef.current !== null) {
      clearInterval(simTimerRef.current);
      simTimerRef.current = null;
    }
    setNavMode("idle");
    setArrived(false);
    setLiveSpeedMps(0);
    setFollowGps(true);
    if (gpsMarkerRef.current && mapRef.current) {
      mapRef.current.removeLayer(gpsMarkerRef.current);
      gpsMarkerRef.current = null;
    }
  }, []);

  useEffect(() => () => stopNavigation(), [stopNavigation]);

  // Load order and safely resolve local coordinates (rejecting wild >250 km false matches)
  const initOrder = useCallback(async () => {
    try {
      const data = await apiRequest(`/orders/${encodeURIComponent(orderCode)}`);
      const ord = data.order;
      setOrder(ord);
      setStartQuery(ord.pickupLocation || "");
      setDestQuery(ord.dropLocation || "");

      let sCoords = null;
      if (Number.isFinite(ord.agentLat) && Number.isFinite(ord.agentLng)) {
        sCoords = { lat: ord.agentLat, lng: ord.agentLng };
        setStartQuery("Your Live GPS Location");
      } else if (Number.isFinite(ord.pickupLat) && Number.isFinite(ord.pickupLng)) {
        sCoords = { lat: ord.pickupLat, lng: ord.pickupLng };
      }

      let dCoords = null;
      if (Number.isFinite(ord.dropLat) && Number.isFinite(ord.dropLng)) {
        dCoords = { lat: ord.dropLat, lng: ord.dropLng };
      }

      const warnings = [];
      if (!sCoords && ord.pickupLocation && ord.pickupLocation.length >= 3) {
        const hits = await searchLocations(ord.pickupLocation).catch(() => []);
        const ref = DEFAULT_MAP_CENTER;
        const nearby = hits.find((h) => haversineMeters(ref, { lat: h.lat, lng: h.lng }) < 250000);
        if (nearby) sCoords = { lat: nearby.lat, lng: nearby.lng };
        else warnings.push(`Could not locate "${ord.pickupLocation}" nearby. Enter a starting point or tap "My GPS".`);
      }

      const anchor = sCoords || DEFAULT_MAP_CENTER;
      if (!dCoords && ord.dropLocation) {
        const hits = await searchLocations(ord.dropLocation).catch(() => []);
        const nearby = hits.find((h) => haversineMeters(anchor, { lat: h.lat, lng: h.lng }) < 250000);
        if (nearby) {
          dCoords = { lat: nearby.lat, lng: nearby.lng };
        } else {
          warnings.push(
            `Could not find a local destination matching "${ord.dropLocation}". Search the real area (e.g. "Alwal, Hyderabad") or click directly on the map.`
          );
        }
      }

      setStartCoords(sCoords);
      setDestCoords(dCoords);
      setGeocodeWarning(warnings.join(" "));
    } catch (err) {
      toast(err.message, "error");
      navigate("/agent", { replace: true });
    } finally {
      setLoading(false);
    }
  }, [orderCode, navigate, toast]);

  useEffect(() => {
    initOrder();
  }, [initOrder]);

  // Initialize Leaflet map (noWrap prevents repeated world copies!)
  useEffect(() => {
    if (loading || !mapElRef.current || mapRef.current) return;

    const map = L.map(mapElRef.current, {
      center: [DEFAULT_MAP_CENTER.lat, DEFAULT_MAP_CENTER.lng],
      zoom: 12,
      minZoom: 4,
      maxBounds: [
        [-85, -180],
        [85, 180],
      ],
      maxBoundsViscosity: 1.0,
      zoomControl: true,
    });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 19,
      noWrap: true,
    }).addTo(map);

    map.on("dragstart", () => {
      if (watchIdRef.current !== null || simTimerRef.current !== null) {
        setFollowGps(false);
      }
    });

    map.on("click", async (e) => {
      if (watchIdRef.current !== null || simTimerRef.current !== null) return;
      const { lat, lng } = e.latlng;
      const geo = await reverseGeocode(lat, lng).catch(() => ({
        address: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
      }));
      if (editModeRef.current === "start") {
        setStartCoords({ lat, lng });
        setStartQuery(geo.address);
      } else {
        setDestCoords({ lat, lng });
        setDestQuery(geo.address);
      }
      setGeocodeWarning("");
    });

    mapRef.current = map;
    const t = setTimeout(() => map.invalidateSize(), 180);
    return () => {
      clearTimeout(t);
      if (routeAbortRef.current) routeAbortRef.current.abort();
      map.remove();
      mapRef.current = null;
      startMarkerRef.current = null;
      destMarkerRef.current = null;
      gpsMarkerRef.current = null;
      routeLayersRef.current = [];
    };
  }, [loading]);

  // Fetch route alternatives whenever start & destination coordinates change (when not navigating)
  const loadRoutes = useCallback(
    async (origin, destination, keepSelection = false) => {
      if (!origin || !destination) {
        setRoutes([]);
        return;
      }
      if (routeAbortRef.current) routeAbortRef.current.abort();
      const controller = new AbortController();
      routeAbortRef.current = controller;

      setRoutingBusy(true);
      try {
        const list = await fetchDrivingRoutes(origin, destination, controller.signal);
        if (controller.signal.aborted) return;
        setRoutes(list);
        if (!keepSelection) setSelectedRouteIdx(0);
        setRemainingMeters(list[0]?.distanceMeters || 0);
      } catch (err) {
        if (err.name !== "AbortError") toast("Unable to calculate route.", "error");
      } finally {
        if (!controller.signal.aborted) setRoutingBusy(false);
      }
    },
    [toast]
  );

  useEffect(() => {
    if (navMode !== "idle") return;
    loadRoutes(startCoords, destCoords);
  }, [startCoords?.lat, startCoords?.lng, destCoords?.lat, destCoords?.lng, navMode, loadRoutes]);

  // Draw start/dest pins + Google Maps blue active route + clickable grey alternative routes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    routeLayersRef.current.forEach((layer) => map.removeLayer(layer));
    routeLayersRef.current = [];

    if (startMarkerRef.current) {
      map.removeLayer(startMarkerRef.current);
      startMarkerRef.current = null;
    }
    if (destMarkerRef.current) {
      map.removeLayer(destMarkerRef.current);
      destMarkerRef.current = null;
    }

    if (startCoords) {
      startMarkerRef.current = L.marker([startCoords.lat, startCoords.lng], {
        draggable: navMode === "idle",
        icon: createEndpointPin("start"),
      }).addTo(map);
      startMarkerRef.current.on("dragend", async (ev) => {
        const pos = ev.target.getLatLng();
        setStartCoords({ lat: pos.lat, lng: pos.lng });
        const geo = await reverseGeocode(pos.lat, pos.lng).catch(() => null);
        if (geo?.address) setStartQuery(geo.address);
      });
    }

    if (destCoords) {
      destMarkerRef.current = L.marker([destCoords.lat, destCoords.lng], {
        draggable: navMode === "idle",
        icon: createEndpointPin("drop"),
      }).addTo(map);
      destMarkerRef.current.on("dragend", async (ev) => {
        const pos = ev.target.getLatLng();
        setDestCoords({ lat: pos.lat, lng: pos.lng });
        const geo = await reverseGeocode(pos.lat, pos.lng).catch(() => null);
        if (geo?.address) setDestQuery(geo.address);
      });
    }

    // Draw inactive alternatives first (grey clickable lines)
    routes.forEach((r, idx) => {
      if (idx === selectedRouteIdx) return;
      const altLine = L.polyline(r.coordinates, {
        color: "#64748b",
        weight: 6,
        opacity: 0.52,
        lineJoin: "round",
        lineCap: "round",
      }).addTo(map);
      altLine.on("click", () => setSelectedRouteIdx(idx));
      routeLayersRef.current.push(altLine);
    });

    // Draw selected route in crisp Google Maps blue with white casing
    if (activeRoute) {
      const casing = L.polyline(activeRoute.coordinates, {
        color: "#ffffff",
        weight: 10,
        opacity: 0.96,
        lineJoin: "round",
        lineCap: "round",
      }).addTo(map);
      const line = L.polyline(activeRoute.coordinates, {
        color: activeRoute.isFallback ? "#fc5d1e" : "#2563eb",
        weight: 6,
        opacity: 0.96,
        dashArray: activeRoute.isFallback ? "10 10" : undefined,
        lineJoin: "round",
        lineCap: "round",
      }).addTo(map);
      routeLayersRef.current.push(casing, line);

      if (navMode === "idle") {
        map.fitBounds(line.getBounds(), { padding: [60, 60], maxZoom: 16 });
      }
    } else if (startCoords && navMode === "idle") {
      map.setView([startCoords.lat, startCoords.lng], 14, { animate: true });
    } else if (destCoords && navMode === "idle") {
      map.setView([destCoords.lat, destCoords.lng], 14, { animate: true });
    }
  }, [routes, selectedRouteIdx, startCoords?.lat, startCoords?.lng, destCoords?.lat, destCoords?.lng, activeRoute, navMode]);

  // Update rotating blue live GPS puck position & step guidance
  const applyLivePosition = useCallback(
    (pos, rawHeading = null, speedMps = 0, pushToServer = true) => {
      const map = mapRef.current;
      const route = activeRouteRef.current;
      const prev = prevLivePosRef.current;

      let heading = Number.isFinite(rawHeading) ? rawHeading : 0;
      if (!Number.isFinite(rawHeading) && prev) {
        const moved = haversineMeters(prev, pos);
        if (moved > 2) heading = computeBearingDegrees(prev, pos);
      }
      prevLivePosRef.current = pos;

      setLivePos(pos);
      setLiveHeading(heading);
      setLiveSpeedMps(Number.isFinite(speedMps) ? speedMps : 0);

      if (map) {
        if (gpsMarkerRef.current) {
          gpsMarkerRef.current.setLatLng([pos.lat, pos.lng]);
          gpsMarkerRef.current.setIcon(createGpsPuckIcon(heading));
        } else {
          gpsMarkerRef.current = L.marker([pos.lat, pos.lng], {
            icon: createGpsPuckIcon(heading),
            zIndexOffset: 1000,
          }).addTo(map);
        }

        if (followGpsRef.current) {
          map.setView([pos.lat, pos.lng], Math.max(map.getZoom(), 17), { animate: true, duration: 0.45 });
        }
      }

      if (destCoords) {
        const distToDest = haversineMeters(pos, destCoords);
        setRemainingMeters(distToDest);
        if (distToDest <= 60) {
          setArrived(true);
        } else {
          setArrived(false);
        }
      }

      if (route?.steps?.length) {
        // Advance to closest upcoming maneuver ahead of rider
        let bestIdx = 0;
        let bestDist = Infinity;
        for (let i = 0; i < route.steps.length; i += 1) {
          const st = route.steps[i];
          if (!st.location) continue;
          const d = haversineMeters(pos, st.location);
          if (d < bestDist) {
            bestDist = d;
            bestIdx = i;
          }
        }
        const nextIdx = Math.min(route.steps.length - 1, bestIdx + (bestDist < 35 ? 1 : 0));
        setActiveStepIdx(nextIdx);
        const nextLoc = route.steps[nextIdx]?.location;
        setNextTurnDistMeters(nextLoc ? haversineMeters(pos, nextLoc) : bestDist);
      }

      // Throttled live GPS sync to backend for customer live tracking page
      const now = Date.now();
      if (pushToServer && order && now - lastLocationPostRef.current > 5000) {
        lastLocationPostRef.current = now;
        apiRequest(`/orders/${order.id}/location`, {
          method: "POST",
          body: JSON.stringify({ lat: pos.lat, lng: pos.lng }),
        }).catch(() => {});
      }

      // Auto-reroute if rider drifts >60m off the active driving polyline during real GPS mode
      if (
        pushToServer &&
        route &&
        !route.isFallback &&
        destCoords &&
        now - lastRerouteRef.current > 12000 &&
        minDistanceToPolylineMeters(pos, route.coordinates) > 60
      ) {
        lastRerouteRef.current = now;
        toast("Off route — recalculating fastest path...", "info");
        loadRoutes(pos, destCoords, false);
      }
    },
    [destCoords, order, toast, loadRoutes]
  );

  // Start continuous live GPS tracking (Google Maps "Start" button!)
  const handleStartLiveGps = () => {
    if (!startCoords || !destCoords) {
      toast("Set both a starting point and destination first.", "error");
      return;
    }
    if (!navigator.geolocation) {
      toast("Live GPS is not supported in this browser.", "error");
      return;
    }

    stopNavigation();
    setNavMode("gps");
    setFollowGps(true);
    setArrived(false);
    toast("Live GPS navigation started!", "success");

    // Place initial puck right at start while waiting for first GPS tick
    applyLivePosition(startCoords, 0, 0, false);

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        applyLivePosition(
          { lat: pos.coords.latitude, lng: pos.coords.longitude },
          pos.coords.heading,
          pos.coords.speed || 0,
          true
        );
      },
      (err) => {
        toast(
          err.code === 1
            ? "GPS permission denied. Allow location access or use Simulate Drive to preview."
            : "Waiting for GPS signal...",
          "error"
        );
      },
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 12000 }
    );
  };

  // Demo simulation smoothly glides the blue arrow along the real road polyline
  const handleSimulateDrive = () => {
    if (!activeRoute || activeRoute.coordinates.length < 2) {
      toast("Calculate a valid route first.", "error");
      return;
    }
    stopNavigation();
    setNavMode("simulating");
    setFollowGps(true);
    setArrived(false);

    const coords = activeRoute.coordinates;
    const stride = Math.max(1, Math.floor(coords.length / 90));
    let idx = 0;

    applyLivePosition({ lat: coords[0][0], lng: coords[0][1] }, null, 11, false);

    simTimerRef.current = setInterval(() => {
      idx = Math.min(coords.length - 1, idx + stride);
      const curr = { lat: coords[idx][0], lng: coords[idx][1] };
      applyLivePosition(curr, null, 11.1, false);

      if (idx >= coords.length - 1) {
        clearInterval(simTimerRef.current);
        simTimerRef.current = null;
        setArrived(true);
        toast("Simulated arrival at customer destination!", "success");
      }
    }, 350);
  };

  const handleUseGpsAsStart = () => {
    if (!navigator.geolocation) {
      toast("GPS location is not supported in this browser.", "error");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const next = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setStartCoords(next);
        setStartQuery("Your Live GPS Location");
        setGeocodeWarning("");
        if (order) {
          await apiRequest(`/orders/${order.id}/location`, {
            method: "POST",
            body: JSON.stringify(next),
          }).catch(() => {});
        }
        toast("Updated starting point to your live GPS!", "success");
        setLocating(false);
      },
      () => {
        setLocating(false);
        toast("Could not access GPS location.", "error");
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const runSearch = async (field) => {
    const q = (field === "start" ? startQuery : destQuery).trim();
    if (q.length < 3) {
      toast("Type at least 3 characters to search.", "info");
      return;
    }
    setSearchingField(field);
    try {
      const hits = await searchLocations(q);
      if (field === "start") setStartSuggestions(hits);
      else setDestSuggestions(hits);
      if (hits.length === 0) toast("No matching Indian location found. Try a broader area name.", "info");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setSearchingField(null);
    }
  };

  const handleSwapEndpoints = () => {
    const prevS = startCoords;
    const prevSQ = startQuery;
    setStartCoords(destCoords);
    setStartQuery(destQuery);
    setDestCoords(prevS);
    setDestQuery(prevSQ);
  };

  const handleVerifyOtp = async (otp) => {
    await apiRequest(`/orders/${order.id}/verify-otp`, {
      method: "POST",
      body: JSON.stringify({ otp }),
    });
    stopNavigation();
    toast(`Delivered ${order.orderCode}! Confirmation sent to vendor.`, "success");
    navigate("/agent");
  };

  const currentStep = useMemo(
    () => activeRoute?.steps?.[activeStepIdx] || activeRoute?.steps?.[0] || null,
    [activeRoute, activeStepIdx]
  );

  const etaSecondsRemaining = useMemo(() => {
    if (!activeRoute) return 0;
    if (navMode === "idle") return activeRoute.durationSeconds;
    const ratio = activeRoute.distanceMeters > 0 ? remainingMeters / activeRoute.distanceMeters : 0;
    return Math.max(0, Math.round(activeRoute.durationSeconds * Math.min(1, ratio)));
  }, [activeRoute, navMode, remainingMeters]);

  if (loading) {
    return (
      <div className="wrap spinner-center">
        <div className="spinner" />
        <span>Loading Google Maps-style navigation...</span>
      </div>
    );
  }

  if (!order) return null;

  const googleMapsUrl = buildGoogleMapsUrl({
    origin: livePos || startCoords,
    destination: destCoords,
    originText: startQuery,
    destinationText: destQuery,
  });

  const isNavigating = navMode !== "idle";

  return (
    <div className="wrap stack-lg">
      <div className="gmaps-layout">
        {/* Left Navigation Panel (Google Maps style!) */}
        <aside className="card gmaps-sidebar">
          <div className="row-between">
            <Link to="/agent" className="btn btn-outline btn-sm">
              <ArrowLeft size={15} /> Back
            </Link>
            <div className="row-wrap" style={{ gap: "0.4rem" }}>
              <span className="order-code-pill" style={{ fontSize: "0.78rem" }}>{order.orderCode}</span>
              <StatusBadge status={order.status} />
            </div>
          </div>

          <div className="row-wrap" style={{ justifyContent: "space-between" }}>
            <ServiceBadge serviceType={order.serviceType} />
            <span className="text-xs font-semibold text-muted">
              {order.paymentMethod === "cod" && order.paymentStatus === "pending"
                ? `Collect COD ${formatCurrency(order.totalAmount)}`
                : "Prepaid Order"}
            </span>
          </div>

          {/* Route Inputs */}
          <div className="stack-xs" style={{ position: "relative" }}>
            <div className="gmaps-route-input-box">
              <span className="route-endpoint-dot pickup" style={{ marginTop: 0 }} />
              <div className="map-search-wrap" style={{ minWidth: 0 }}>
                <input
                  className="map-search-input"
                  style={{ paddingLeft: "0.85rem", paddingRight: "4.2rem" }}
                  placeholder="Choose starting point..."
                  value={startQuery}
                  onFocus={() => setEditMode("start")}
                  onChange={(e) => {
                    setStartQuery(e.target.value);
                    if (e.target.value.length < 3) setStartSuggestions([]);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      runSearch("start");
                    }
                  }}
                />
                <button
                  type="button"
                  className="map-search-btn"
                  disabled={searchingField === "start"}
                  onClick={() => runSearch("start")}
                >
                  {searchingField === "start" ? "..." : "Find"}
                </button>
                {startSuggestions.length > 0 && (
                  <div className="map-suggestions">
                    {startSuggestions.map((hit) => (
                      <button
                        key={hit.id}
                        type="button"
                        className="map-suggestion-item"
                        onClick={() => {
                          setStartSuggestions([]);
                          setStartQuery(hit.address);
                          setStartCoords({ lat: hit.lat, lng: hit.lng });
                          setGeocodeWarning("");
                        }}
                      >
                        <div className="stack-xs" style={{ gap: "0.1rem" }}>
                          <strong className="text-xs">{hit.label}</strong>
                          <span className="text-xs text-muted">{hit.address}</span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <button
                type="button"
                className="icon-btn"
                title="Use my live GPS as start"
                onClick={handleUseGpsAsStart}
                disabled={locating}
                style={{ width: 38, height: 38, flexShrink: 0 }}
              >
                {locating ? <Loader2 size={15} className="spin-icon" /> : <LocateFixed size={15} className="text-success" />}
              </button>
            </div>

            <div className="gmaps-route-input-box">
              <span className="route-endpoint-dot drop" style={{ marginTop: 0 }} />
              <div className="map-search-wrap" style={{ minWidth: 0 }}>
                <input
                  className="map-search-input"
                  style={{ paddingLeft: "0.85rem", paddingRight: "4.2rem" }}
                  placeholder="Choose customer destination..."
                  value={destQuery}
                  onFocus={() => setEditMode("dest")}
                  onChange={(e) => {
                    setDestQuery(e.target.value);
                    if (e.target.value.length < 3) setDestSuggestions([]);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      runSearch("dest");
                    }
                  }}
                />
                <button
                  type="button"
                  className="map-search-btn"
                  disabled={searchingField === "dest"}
                  onClick={() => runSearch("dest")}
                >
                  {searchingField === "dest" ? "..." : "Find"}
                </button>
                {destSuggestions.length > 0 && (
                  <div className="map-suggestions">
                    {destSuggestions.map((hit) => (
                      <button
                        key={hit.id}
                        type="button"
                        className="map-suggestion-item"
                        onClick={() => {
                          setDestSuggestions([]);
                          setDestQuery(hit.address);
                          setDestCoords({ lat: hit.lat, lng: hit.lng });
                          setGeocodeWarning("");
                        }}
                      >
                        <div className="stack-xs" style={{ gap: "0.1rem" }}>
                          <strong className="text-xs">{hit.label}</strong>
                          <span className="text-xs text-muted">{hit.address}</span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <button
                type="button"
                className="icon-btn"
                title="Swap start and destination"
                onClick={handleSwapEndpoints}
                style={{ width: 38, height: 38, flexShrink: 0 }}
              >
                <ArrowUpDown size={15} />
              </button>
            </div>
          </div>

          {geocodeWarning && (
            <div className="alert alert-warning text-xs">{geocodeWarning}</div>
          )}

          {/* Alternative Routes Selector (Google Maps style!) */}
          {routes.length > 0 && (
            <div className="gmaps-alt-list">
              {routes.map((r, idx) => (
                <button
                  key={r.id}
                  type="button"
                  className={`gmaps-alt-pill ${idx === selectedRouteIdx ? "active" : ""}`}
                  onClick={() => setSelectedRouteIdx(idx)}
                >
                  <div className="stack-xs" style={{ gap: "0.08rem" }}>
                    <strong style={{ fontSize: "0.96rem", color: idx === selectedRouteIdx ? "#1d4ed8" : "var(--ink)" }}>
                      {formatDuration(r.durationSeconds)}
                    </strong>
                    <span className="text-xs text-muted">via {r.summary}</span>
                  </div>
                  <span className="font-semibold text-sm">{formatDistance(r.distanceMeters)}</span>
                </button>
              ))}
            </div>
          )}

          {/* Prominent Start / Stop Navigation Controls */}
          {!isNavigating ? (
            <div className="stack-xs">
              <button
                type="button"
                className="btn gmaps-start-btn btn-lg btn-block"
                disabled={!startCoords || !destCoords || routingBusy}
                onClick={handleStartLiveGps}
              >
                <Navigation size={18} /> Start Live GPS Navigation
              </button>
              <button
                type="button"
                className="btn btn-outline btn-sm btn-block"
                disabled={!activeRoute || activeRoute.coordinates.length < 2}
                onClick={handleSimulateDrive}
              >
                <Play size={14} /> Preview Moving Route (Demo Simulation)
              </button>
            </div>
          ) : (
            <button type="button" className="btn btn-danger btn-block" onClick={stopNavigation}>
              <Square size={15} fill="currentColor" /> Stop Navigation
            </button>
          )}

          {/* Turn-by-Turn Directions */}
          {activeRoute?.steps?.length > 0 && (
            <div className="stack-xs">
              <div className="row-between">
                <h3 className="card-title" style={{ fontSize: "0.94rem" }}>Turn-by-Turn Steps</h3>
                <span className="text-xs text-muted">{activeRoute.steps.length} steps</span>
              </div>
              <div className="direction-list" style={{ maxHeight: 230 }}>
                {activeRoute.steps.map((s, idx) => (
                  <div
                    key={s.id}
                    className={`direction-step ${isNavigating && idx === activeStepIdx ? "active-step" : ""}`}
                  >
                    <div className="row" style={{ alignItems: "flex-start", gap: "0.55rem" }}>
                      <span className="direction-step-num" style={isNavigating && idx === activeStepIdx ? { background: "var(--emerald)", color: "#fff", borderColor: "var(--emerald)" } : {}}>
                        <ManeuverIcon type={s.type} modifier={s.modifier} size={12} />
                      </span>
                      <span>{s.instruction}</span>
                    </div>
                    {s.distanceMeters > 0 && (
                      <span className="text-xs text-muted" style={{ whiteSpace: "nowrap" }}>
                        {formatDistance(s.distanceMeters)}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Contacts, Google Maps fallback, and OTP completion */}
          <div className="stack-xs" style={{ marginTop: "auto", paddingTop: "0.4rem" }}>
            <a href={googleMapsUrl} target="_blank" rel="noopener noreferrer" className="btn gmaps-btn btn-sm btn-block">
              <ExternalLink size={14} /> Open in Google Maps App
            </a>
            <div className="grid-2" style={{ gap: "0.5rem" }}>
              {order.vendorPhone && order.serviceType !== "courier" && (
                <a href={`tel:${order.vendorPhone}`} className="btn btn-outline btn-sm">
                  <Phone size={13} /> Call Shop
                </a>
              )}
              {(order.recipientPhone || order.customerPhone) && (
                <a href={`tel:${order.recipientPhone || order.customerPhone}`} className="btn btn-outline btn-sm">
                  <Phone size={13} /> Call Customer
                </a>
              )}
            </div>
            {!["delivered", "cancelled"].includes(order.status) && (
              <button type="button" className="btn btn-success btn-block" onClick={() => setOtpOpen(true)}>
                <ShieldCheck size={16} /> Verify OTP &amp; Complete Delivery
              </button>
            )}
          </div>
        </aside>

        {/* Huge Interactive Map Stage */}
        <div className="gmaps-map-stage">
          <div ref={mapElRef} className="map-canvas" style={{ height: "100%", minHeight: 700 }} />

          {/* Floating Google Maps Top Turn Banner (during live GPS / simulation) */}
          {isNavigating && currentStep && (
            <div className="gmaps-nav-banner">
              <div className="gmaps-nav-icon">
                <ManeuverIcon
                  type={arrived ? "arrive" : currentStep.type}
                  modifier={currentStep.modifier}
                  size={28}
                />
              </div>
              <div className="stack-xs" style={{ gap: "0.12rem", flex: 1 }}>
                <div className="gmaps-nav-distance">
                  {arrived ? "Arrived!" : formatDistance(nextTurnDistMeters || currentStep.distanceMeters)}
                </div>
                <div className="text-sm font-semibold" style={{ opacity: 0.96 }}>
                  {arrived ? "You have reached the customer destination." : currentStep.instruction}
                </div>
              </div>
              {navMode === "simulating" && (
                <span className="badge" style={{ background: "rgba(255,255,255,0.22)", color: "#fff" }}>
                  DEMO
                </span>
              )}
            </div>
          )}

          {!isNavigating && (
            <div className="map-hint-chip">
              <Navigation size={12} />{" "}
              {routingBusy
                ? "Calculating driving routes..."
                : `Click map to move ${editMode === "start" ? "Green Start" : "Orange Destination"} pin • Click a route to select`}
            </div>
          )}

          {isNavigating && !followGps && (
            <button
              type="button"
              className="gmaps-floating-recenter"
              onClick={() => {
                setFollowGps(true);
                if (livePos && mapRef.current) {
                  mapRef.current.setView([livePos.lat, livePos.lng], 17, { animate: true });
                }
              }}
            >
              <LocateFixed size={15} className="text-primary" /> Re-center
            </button>
          )}

          {/* Floating Bottom Live HUD */}
          {isNavigating && (
            <div className="gmaps-bottom-hud">
              <div className="row" style={{ gap: "1.35rem" }}>
                <div>
                  <div style={{ fontSize: "1.35rem", fontWeight: 800, color: "#4ade80", fontVariantNumeric: "tabular-nums" }}>
                    {arrived ? "0 min" : formatDuration(etaSecondsRemaining)}
                  </div>
                  <div className="text-xs" style={{ opacity: 0.78 }}>
                    {arrived ? "At destination" : `${formatDistance(remainingMeters)} remaining`}
                  </div>
                </div>
                <div className="hide-mobile">
                  <div className="font-bold text-sm">
                    {liveSpeedMps > 0 ? `${Math.round(liveSpeedMps * 3.6)} km/h` : "0 km/h"}
                  </div>
                  <div className="text-xs" style={{ opacity: 0.72 }}>
                    {navMode === "simulating" ? "Simulated preview" : "Live GPS tracking"}
                  </div>
                </div>
              </div>

              <div className="row-wrap">
                {arrived && !["delivered", "cancelled"].includes(order.status) && (
                  <button type="button" className="btn btn-success btn-sm" onClick={() => setOtpOpen(true)}>
                    <ShieldCheck size={14} /> Enter Customer OTP
                  </button>
                )}
                <button type="button" className="btn btn-danger btn-sm" onClick={stopNavigation}>
                  <Square size={13} fill="currentColor" /> Stop
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <OtpModal
        isOpen={otpOpen}
        orderCode={order.orderCode}
        onClose={() => setOtpOpen(false)}
        onVerify={handleVerifyOtp}
      />
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import { Box, Camera, RotateCw, X } from "lucide-react";

export default function ArPreviewModal({ isOpen, onClose, title, imageUrl, mode = "dish", subtitle = "" }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [scale, setScale] = useState(1);
  const [tilt, setTilt] = useState(18);
  const [spin, setSpin] = useState(0);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const dragRef = useRef(null);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      setScale(1);
      setTilt(18);
      setSpin(0);
      setPos({ x: 0, y: 0 });
    }
    return () => stopCamera();
  }, [isOpen]);

  if (!isOpen) return null;

  const enableCamera = async () => {
    setCameraError("");
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError("Camera access isn't supported in this browser — using Studio Tabletop Preview.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      streamRef.current = stream;
      if (videoRef.current) videoRef.current.srcObject = stream;
      setCameraActive(true);
    } catch {
      setCameraError("Camera permission denied or unavailable — using Studio Tabletop Preview instead.");
    }
  };

  const portionCm = mode === "print" ? (scale >= 1.25 ? "A3 (29.7 × 42 cm)" : "A4 (21 × 29.7 cm)") : `${Math.round(22 * scale)} cm plate`;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal modal-lg stack" onClick={(e) => e.stopPropagation()}>
        <div className="row-between">
          <div className="row" style={{ gap: "0.45rem" }}>
            <Box size={19} className="text-primary" />
            <div>
              <h3>{mode === "print" ? "AR Desk Size Preview" : "Virtual Try-On / AR Table Preview"}</h3>
              <p className="text-xs text-muted">{title} {subtitle ? `• ${subtitle}` : ""}</p>
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close AR preview">
            <X size={16} />
          </button>
        </div>

        {/* Interactive Stage */}
        <div
          onPointerDown={(e) => { dragRef.current = { sx: e.clientX - pos.x, sy: e.clientY - pos.y }; }}
          onPointerMove={(e) => {
            if (!dragRef.current) return;
            setPos({ x: e.clientX - dragRef.current.sx, y: e.clientY - dragRef.current.sy });
          }}
          onPointerUp={() => { dragRef.current = null; }}
          onPointerLeave={() => { dragRef.current = null; }}
          style={{
            position: "relative",
            height: 360,
            borderRadius: "var(--radius)",
            overflow: "hidden",
            cursor: "grab",
            perspective: "900px",
            background: cameraActive
              ? "#000"
              : "radial-gradient(circle at 50% 35%, #f8fafc 0%, #e7e5df 55%, #cbd5e1 100%)",
            display: "grid",
            placeItems: "center",
            touchAction: "none",
          }}
        >
          {cameraActive && (
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }}
            />
          )}

          {/* Perspective Tabletop Grid */}
          {!cameraActive && (
            <div
              style={{
                position: "absolute",
                inset: "45% -25% -30%",
                transform: "rotateX(66deg)",
                backgroundImage: "linear-gradient(rgba(15,23,42,0.12) 1px, transparent 1px), linear-gradient(90deg, rgba(15,23,42,0.12) 1px, transparent 1px)",
                backgroundSize: "38px 38px",
                pointerEvents: "none",
              }}
            />
          )}

          <div
            style={{
              position: "relative",
              zIndex: 2,
              transform: `translate(${pos.x}px, ${pos.y}px) rotateX(${tilt}deg) rotateZ(${spin}deg) scale(${scale})`,
              transition: dragRef.current ? "none" : "transform 0.12s ease-out",
              userSelect: "none",
            }}
          >
            {mode === "print" ? (
              <div
                style={{
                  width: 190,
                  height: 268,
                  background: "#fff",
                  borderRadius: 6,
                  padding: "16px",
                  boxShadow: "0 24px 48px rgba(15,23,42,0.3)",
                  border: "1px solid #e2e8f0",
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                }}
              >
                <div style={{ fontSize: 10, fontWeight: 800, color: "#ff4d15" }}>HYPERDELIV PRINT PREVIEW</div>
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <div style={{ height: 8, background: "#cbd5e1", borderRadius: 4, width: "90%" }} />
                  <div style={{ height: 8, background: "#e2e8f0", borderRadius: 4, width: "75%" }} />
                  <div style={{ height: 8, background: "#e2e8f0", borderRadius: 4, width: "85%" }} />
                  <div style={{ height: 8, background: "#e2e8f0", borderRadius: 4, width: "60%" }} />
                </div>
                <div style={{ fontSize: 11, fontWeight: 700, color: "#334155", textAlign: "center" }}>{portionCm}</div>
              </div>
            ) : (
              <div
                style={{
                  width: 210,
                  height: 210,
                  borderRadius: "50%",
                  overflow: "hidden",
                  border: "7px solid #ffffff",
                  boxShadow: "0 28px 50px rgba(15,23,42,0.36)",
                }}
              >
                <img src={imageUrl} alt={title} draggable={false} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
              </div>
            )}
          </div>

          <span className="badge badge-dark" style={{ position: "absolute", top: 12, left: 12, background: "rgba(11,18,32,0.78)", color: "#fff" }}>
            Scale Guide: {portionCm}
          </span>
          <span className="badge" style={{ position: "absolute", bottom: 12, right: 12, background: "rgba(255,255,255,0.92)", color: "#111318" }}>
            Drag item to position
          </span>
        </div>

        {cameraError && <div className="alert alert-info text-xs">{cameraError}</div>}

        <div className="grid-3" style={{ gap: "0.75rem" }}>
          <label className="field text-xs">
            <span>Portion / Scale ({Math.round(scale * 100)}%)</span>
            <input type="range" min="0.6" max="1.6" step="0.05" value={scale} onChange={(e) => setScale(Number(e.target.value))} />
          </label>
          <label className="field text-xs">
            <span>3D Angle ({tilt}°)</span>
            <input type="range" min="0" max="55" step="1" value={tilt} onChange={(e) => setTilt(Number(e.target.value))} />
          </label>
          <label className="field text-xs">
            <span>Rotate ({spin}°)</span>
            <input type="range" min="-180" max="180" step="2" value={spin} onChange={(e) => setSpin(Number(e.target.value))} />
          </label>
        </div>

        <div className="row-between" style={{ flexWrap: "wrap", gap: "0.5rem" }}>
          <div className="row-wrap" style={{ gap: "0.45rem" }}>
            {cameraActive ? (
              <button type="button" className="btn btn-outline btn-sm" onClick={stopCamera}>Switch to Studio View</button>
            ) : (
              <button type="button" className="btn btn-dark btn-sm" onClick={enableCamera}>
                <Camera size={14} /> Open Live Camera Overlay
              </button>
            )}
            <button type="button" className="btn btn-outline btn-sm" onClick={() => { setScale(1); setTilt(18); setSpin(0); setPos({ x: 0, y: 0 }); }}>
              <RotateCw size={14} /> Reset View
            </button>
          </div>
          <span className="text-xs text-muted">100% browser-native WebAR preview — no app or paid SDK needed.</span>
        </div>
      </div>
    </div>
  );
}

import { useEffect, useRef } from "react";
import { Bike, FileText, ShieldCheck, Utensils } from "lucide-react";
import realRiderPng from "../assets/hero-real-rider.png";
import realStreetJpg from "../assets/hero-real-street.jpg";
import "../styles/hero-motion.css";

function RainCanvasOverlay() {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return undefined;

    const ctx = canvas.getContext("2d");
    let width = 0;
    let height = 0;
    let rafId = 0;

    const resize = () => {
      const rect = canvas.parentElement.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(1, Math.floor(rect.width));
      height = Math.max(1, Math.floor(rect.height));
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener("resize", resize);

    const drops = Array.from({ length: 85 }, () => ({
      x: Math.random() * 1600,
      y: Math.random() * 640,
      len: 14 + Math.random() * 22,
      vx: 7 + Math.random() * 5,
      vy: 13 + Math.random() * 8,
      alpha: 0.1 + Math.random() * 0.22,
      warm: Math.random() > 0.72,
    }));

    const sparks = Array.from({ length: 14 }, () => ({
      x: Math.random() * 1600,
      y: 0.54 + Math.random() * 0.42,
      len: 60 + Math.random() * 130,
      speed: 10 + Math.random() * 14,
      color:
        Math.random() > 0.55
          ? "rgba(255, 138, 66, 0.34)"
          : Math.random() > 0.5
          ? "rgba(56, 189, 248, 0.30)"
          : "rgba(244, 63, 94, 0.26)",
    }));

    const tick = () => {
      ctx.clearRect(0, 0, width, height);

      // Slanted real-rain streaks sweeping left -> right as rider speeds left
      ctx.lineWidth = 1.15;
      for (let i = 0; i < drops.length; i += 1) {
        const d = drops[i];
        d.x += d.vx;
        d.y += d.vy;
        if (d.y > height + 30 || d.x > width + 30) {
          d.x = Math.random() * width - 160;
          d.y = -20 - Math.random() * 80;
        }
        ctx.strokeStyle = d.warm
          ? `rgba(255, 206, 150, ${d.alpha})`
          : `rgba(186, 230, 253, ${d.alpha})`;
        ctx.beginPath();
        ctx.moveTo(d.x, d.y);
        ctx.lineTo(d.x + d.len * 0.52, d.y + d.len);
        ctx.stroke();
      }

      // Passing wet-road bokeh light streaks moving left -> right
      ctx.lineCap = "round";
      for (let i = 0; i < sparks.length; i += 1) {
        const s = sparks[i];
        s.x += s.speed;
        if (s.x > width + s.len) {
          s.x = -s.len - Math.random() * 260;
          s.y = 0.54 + Math.random() * 0.42;
        }
        const py = s.y * height;
        const grad = ctx.createLinearGradient(s.x - s.len, py, s.x, py);
        grad.addColorStop(0, "rgba(255,255,255,0)");
        grad.addColorStop(0.5, s.color);
        grad.addColorStop(1, "rgba(255,255,255,0)");
        ctx.strokeStyle = grad;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(s.x - s.len, py);
        ctx.lineTo(s.x, py);
        ctx.stroke();
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return <canvas ref={canvasRef} className="hd-rain-canvas" aria-hidden="true" />;
}

export default function HeroAnimatedScene({ children }) {
  return (
    <section className="hd-hero-stage">
      {/* Real Photorealistic Rainy Neon City Street Environment (seamless parallax pan) */}
      <div className="hd-hero-sky" aria-hidden="true">
        <div className="hd-real-bg-track">
          <img src={realStreetJpg} alt="" className="hd-real-bg-tile" />
          <img src={realStreetJpg} alt="" className="hd-real-bg-tile" />
        </div>

        {/* Wet road glow & subtle horizontal speed streaks */}
        <div className="hd-real-road-sheen" />
        <div className="hd-real-road-streak" style={{ bottom: "14%", animationDuration: "1.9s" }} />
        <div className="hd-real-road-streak" style={{ bottom: "7%", animationDuration: "1.35s", animationDelay: "-0.6s" }} />

        {/* 60fps Live Rain + Bokeh Traffic Trails */}
        <RainCanvasOverlay />

        {/* Real Delivery Rider on Real Scooter gliding RIGHT -> LEFT */}
        <div className="hd-real-rider-lane">
          <div className="hd-real-rider-rig">
            {/* Soft contact shadow + wet-asphalt reflection underneath tires */}
            <div className="hd-real-contact-shadow" />
            <div className="hd-real-road-reflect" />

            {/* Warm LED headlight beam shining LEFT onto the wet street */}
            <div className="hd-real-headlight-beam" />
            <div className="hd-real-headlight-core" />

            {/* Red taillight flare + trailing light streak behind rider */}
            <div className="hd-real-taillight-trail" />

            {/* Water-spray mist kicked back off rear & front wheels */}
            <div className="hd-wheel-spray hd-wheel-spray-rear" />
            <div className="hd-wheel-spray hd-wheel-spray-front" />

            {/* Photorealistic cut-out rider & scooter */}
            <img
              src={realRiderPng}
              alt="Real delivery rider riding a scooter with a HyperDeliv thermal bag"
              className="hd-real-rider-img"
              draggable="false"
            />

            {/* Spinning translucent radial wheel-motion overlays aligned to both hubs */}
            <span className="hd-real-wheel-blur hd-wheel-front" />
            <span className="hd-real-wheel-blur hd-wheel-rear" />
          </div>
        </div>
      </div>

      {/* Left readability vignette scrim so headline & buttons stay razor-sharp */}
      <div className="hd-hero-scrim" aria-hidden="true" />

      {/* Content + Live Floating Status Pills */}
      <div className="hd-hero-content">
        <div className="stack-lg">{children}</div>

        <aside className="hd-live-cards" aria-label="Live delivery highlights">
          <div className="hd-float-pill">
            <span className="hd-float-icon" style={{ background: "rgba(255, 87, 34, 0.24)", color: "#ff9b74" }}>
              <Utensils size={18} />
            </span>
            <div>
              <div className="text-sm font-bold">Hot Meals Express</div>
              <div className="text-xs" style={{ color: "rgba(226,232,240,0.85)" }}>Avg kitchen ETA • ~24 min</div>
            </div>
          </div>

          <div className="hd-float-pill">
            <span className="hd-float-icon" style={{ background: "rgba(14, 165, 233, 0.24)", color: "#7dd3fc" }}>
              <Bike size={18} />
            </span>
            <div>
              <div className="text-sm font-bold">Live Rider GPS</div>
              <div className="text-xs" style={{ color: "rgba(226,232,240,0.85)" }}>Real-time WebSocket map</div>
            </div>
          </div>

          <div className="hd-float-pill">
            <span className="hd-float-icon" style={{ background: "rgba(16, 185, 129, 0.24)", color: "#6ee7b7" }}>
              <FileText size={18} />
            </span>
            <div>
              <div className="text-sm font-bold">Prints &amp; OTP Lock</div>
              <div className="text-xs" style={{ color: "rgba(226,232,240,0.85)" }}>
                <ShieldCheck size={11} style={{ display: "inline", marginRight: 3 }} /> Verified doorstep handover
              </div>
            </div>
          </div>
        </aside>
      </div>
    </section>
  );
}

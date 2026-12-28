import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ChevronLeft, ChevronRight, Sparkles } from "lucide-react";
import { MEDIA } from "../lib/media.js";

const IMAGE_MAP = {
  kitchenThali: MEDIA.kitchenThali,
  kitchenBiryani: MEDIA.kitchenBiryani,
  serviceCourier: MEDIA.serviceCourier,
  servicePrint: MEDIA.servicePrint,
  heroDelivery: MEDIA.heroDelivery,
};

export default function BannerCarousel({ banners = [] }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const touchStartX = useRef(null);

  useEffect(() => {
    if (paused || banners.length <= 1) return;
    const id = setInterval(() => {
      setIndex((prev) => (prev + 1) % banners.length);
    }, 5200);
    return () => clearInterval(id);
  }, [paused, banners.length]);

  if (!banners.length) return null;
  const active = banners[index % banners.length];
  const imgSrc = IMAGE_MAP[active.imageKey] || MEDIA.kitchenThali;

  const goPrev = () => setIndex((prev) => (prev - 1 + banners.length) % banners.length);
  const goNext = () => setIndex((prev) => (prev + 1) % banners.length);

  return (
    <section
      className="banner-carousel"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onTouchStart={(e) => {
        touchStartX.current = e.touches[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        if (touchStartX.current === null) return;
        const dx = (e.changedTouches[0]?.clientX ?? 0) - touchStartX.current;
        if (dx > 50) goPrev();
        else if (dx < -50) goNext();
        touchStartX.current = null;
      }}
      aria-roledescription="carousel"
      aria-label="Featured storefront deals"
    >
      <div
        className="banner-slide"
        style={{
          background: `radial-gradient(circle at 12% 18%, ${active.accentColor || "#ff4d15"}44, transparent 44%), linear-gradient(135deg, #0b1220 0%, #151f33 60%, #1e1620 100%)`,
        }}
      >
        <div className="banner-copy">
          <div className="row-wrap" style={{ gap: "0.5rem" }}>
            <span className="store-hero-eyebrow" style={{ margin: 0 }}>
              <Sparkles size={13} /> {active.badge}
            </span>
            {active.dealTag && (
              <span className="banner-deal-tag">{active.dealTag}</span>
            )}
          </div>
          <h2>{active.title}</h2>
          <p>{active.subtitle}</p>
          <div className="row-wrap" style={{ gap: "0.75rem" }}>
            <Link to={active.ctaLink} className="btn btn-primary">
              {active.ctaLabel} <ArrowRight size={15} />
            </Link>
          </div>
        </div>

        <div className="banner-media">
          <img src={imgSrc} alt={active.title} />
        </div>
      </div>

      {banners.length > 1 && (
        <>
          <button
            type="button"
            className="banner-nav prev"
            onClick={goPrev}
            aria-label="Previous slide"
          >
            <ChevronLeft size={18} />
          </button>
          <button
            type="button"
            className="banner-nav next"
            onClick={goNext}
            aria-label="Next slide"
          >
            <ChevronRight size={18} />
          </button>
          <div className="banner-dots" role="tablist" aria-label="Choose slide">
            {banners.map((b, i) => (
              <button
                key={b.id}
                type="button"
                role="tab"
                aria-selected={i === index}
                aria-label={`Slide ${i + 1}: ${b.title}`}
                className={`banner-dot ${i === index ? "active" : ""}`}
                onClick={() => setIndex(i)}
              />
            ))}
          </div>
        </>
      )}
    </section>
  );
}

import { Link } from "react-router-dom";
import { ArrowRight, Bike, Clock, Navigation, ShieldCheck, Star, Store, User, Zap } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { getHomeRouteForRole } from "../lib/format.js";
import { MEDIA } from "../lib/media.js";
import HeroAnimatedScene from "../components/HeroAnimatedScene.jsx";

const HOW_STEPS = [
  {
    num: "01",
    icon: Zap,
    tone: "kpi-icon-orange",
    title: "Order, Send, or Upload",
    desc: "Pick home-cooked dishes, pin parcel pickup & drop coordinates on the live map, or upload PDFs for instant print quotes.",
  },
  {
    num: "02",
    icon: Navigation,
    tone: "kpi-icon-indigo",
    title: "Shop Prepares & Dispatches Rider",
    desc: "Local kitchens and print shops accept your request, assign an approved delivery agent, and automatically share delivery details.",
  },
  {
    num: "03",
    icon: ShieldCheck,
    tone: "kpi-icon-green",
    title: "Live GPS & OTP-Verified Handover",
    desc: "Track real-time arrival ETA on screen and confirm delivery aloud with your private 4-digit OTP sent strictly via Email/SMS.",
  },
];

export default function HomePage() {
  const { user } = useAuth();

  return (
    <div>
      <HeroAnimatedScene>
        <span className="store-hero-eyebrow">
          <Zap size={14} /> Hyperlocal • Food • Parcels • Printing
        </span>
        <h1 className="hd-hero-title">
          Everything your neighborhood delivers, <span className="hd-hero-accent">in one storefront.</span>
        </h1>
        {user && (
          <div className="row-wrap" style={{ gap: "0.85rem" }}>
            <Link to={getHomeRouteForRole(user.role)} className="btn btn-primary btn-lg">
              Open Storefront <ArrowRight size={18} />
            </Link>
          </div>
        )}
      </HeroAnimatedScene>

      <div className="wrap stack-xl" style={{ paddingTop: "3.25rem", paddingBottom: "1rem" }}>
        <div className="trust-bar">
          <div className="row">
            <span className="kpi-icon kpi-icon-orange"><Clock size={20} /></span>
            <div><strong className="text-sm">Live ETA Tracking</strong><div className="text-xs text-muted">Dynamic arrival updates</div></div>
          </div>
          <div className="row">
            <span className="kpi-icon kpi-icon-green"><ShieldCheck size={20} /></span>
            <div><strong className="text-sm">OTP Handover</strong><div className="text-xs text-muted">Private email verification</div></div>
          </div>
          <div className="row">
            <span className="kpi-icon kpi-icon-indigo"><Star size={20} /></span>
            <div><strong className="text-sm">Verified Partners</strong><div className="text-xs text-muted">Admin-approved shops &amp; riders</div></div>
          </div>
          <div className="row">
            <span className="kpi-icon kpi-icon-teal"><Zap size={20} /></span>
            <div><strong className="text-sm">Razorpay Secured</strong><div className="text-xs text-muted">UPI, Cards, NetBanking &amp; COD</div></div>
          </div>
        </div>

        <section className="stack">
          <div className="row-between">
            <div>
              <span className="hd-eyebrow">Departments</span>
              <h2>Shop by Service</h2>
              <p className="text-sm text-muted">Pick a department to browse live kitchens, print shops, or courier pickup.</p>
            </div>
            <Link to={user ? "/search" : "/stores"} className="btn btn-outline btn-sm">
              Browse All <ArrowRight size={14} />
            </Link>
          </div>
          <div className="grid-3">
            <Link to={user ? "/food" : "/login"} className="dept-tile">
              <img src={MEDIA.kitchenThali} alt="Home-cooked Indian thali" />
              <div className="dept-tile-overlay" />
              <span className="dept-tile-badge">25–30 min</span>
              <div className="dept-tile-body">
                <h3>Home-Cooked Food</h3>
                <p>Fresh tiffins, thalis, and biryani from local kitchens.</p>
                <span className="dept-tile-link">Order meals <ArrowRight size={13} /></span>
              </div>
            </Link>

            <Link to={user ? "/courier" : "/login"} className="dept-tile">
              <img src={MEDIA.serviceCourier} alt="Local express parcel delivery" />
              <div className="dept-tile-overlay" />
              <span className="dept-tile-badge">Same Hour</span>
              <div className="dept-tile-body">
                <h3>Local Parcels</h3>
                <p>Send documents, gifts, or essentials across town.</p>
                <span className="dept-tile-link">Book pickup <ArrowRight size={13} /></span>
              </div>
            </Link>

            <Link to={user ? "/print" : "/login"} className="dept-tile">
              <img src={MEDIA.servicePrint} alt="Online document printing and spiral binding" />
              <div className="dept-tile-overlay" />
              <span className="dept-tile-badge">From ₹2.5/pg</span>
              <div className="dept-tile-body">
                <h3>Online Printing</h3>
                <p>Upload PDFs, choose binding, get prints delivered.</p>
                <span className="dept-tile-link">Upload PDF <ArrowRight size={13} /></span>
              </div>
            </Link>
          </div>
        </section>

        <section className="stack">
          <div>
            <span className="hd-eyebrow">How It Works</span>
            <h2>Built on Verified Trust</h2>
            <p className="text-sm text-muted">
              Every order follows a transparent chain from shop to rider to your doorstep.
            </p>
          </div>
          <div className="how-grid">
            {HOW_STEPS.map((step) => {
              const Icon = step.icon;
              return (
                <article key={step.num} className="how-card">
                  <div className="row-between">
                    <span className={`kpi-icon ${step.tone}`}>
                      <Icon size={21} />
                    </span>
                    <span className="how-step-num">STEP {step.num}</span>
                  </div>
                  <h3 style={{ fontSize: "1.14rem", marginTop: "0.2rem" }}>{step.title}</h3>
                  <p className="text-sm text-secondary" style={{ lineHeight: 1.6 }}>{step.desc}</p>
                </article>
              );
            })}
          </div>
        </section>

        <section className="stack">
          <div>
            <span className="hd-eyebrow">Ecosystem</span>
            <h2>Dedicated Partner Workspaces</h2>
            <p className="text-sm text-muted">Every role has a tailored multi-page portal built for speed.</p>
          </div>
          <div className="grid-4">
            {[
              { icon: User, tone: "kpi-icon-orange", title: "Customers", desc: "Browse, pin maps, schedule, pay & track orders live.", to: "/register?role=customer", cta: "Customer Sign Up" },
              { icon: Store, tone: "kpi-icon-indigo", title: "Food & Print Vendors", desc: "Manage dish photos, print rates, queues & rider dispatch.", to: "/register?role=food_vendor", cta: "Partner With Us" },
              { icon: Bike, tone: "kpi-icon-teal", title: "Delivery Agents", desc: "Navigate turn-by-turn routes with live GPS & OTP verification.", to: "/register?role=agent", cta: "Ride With Us" },
              { icon: ShieldCheck, tone: "kpi-icon-green", title: "Platform Admin", desc: "Approve shops, oversee orders & tune platform pricing.", to: "/login", cta: "Admin Sign In" },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.title} className="card card-hover stack">
                  <span className={`kpi-icon ${item.tone}`}><Icon size={21} /></span>
                  <h3 style={{ fontSize: "1.08rem" }}>{item.title}</h3>
                  <p className="text-sm text-secondary" style={{ flex: 1 }}>{item.desc}</p>
                  <Link to={item.to} className="btn btn-outline btn-sm btn-block">
                    {item.cta} <ArrowRight size={13} />
                  </Link>
                </div>
              );
            })}
          </div>
        </section>

        <section className="hd-closing-cta">
          <div className="stack-xs">
            <span className="portal-banner-eyebrow" style={{ marginBottom: 0 }}>
              <Zap size={13} /> Ready when your neighborhood is
            </span>
            <h2>One platform for meals, parcels &amp; doorstep prints.</h2>
            <p className="text-sm">
              Install HyperDeliv on your phone right from your browser, verify handovers with private Email OTP, and track every trip live.
            </p>
          </div>
          <Link to={user ? getHomeRouteForRole(user.role) : "/stores"} className="btn btn-primary btn-lg">
            {user ? "Go to Workspace" : "Explore Local Stores"} <ArrowRight size={17} />
          </Link>
        </section>
      </div>
    </div>
  );
}

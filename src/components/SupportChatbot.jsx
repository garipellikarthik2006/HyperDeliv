import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Bot, RotateCcw, Send, X } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { apiRequest } from "../lib/api.js";

const ROLE_CONFIG = {
  guest: {
    title: "HyperDeliv Guide",
    badge: "Visitor Help",
    placeholder: "Ask about services, sign up, or Google login...",
    greeting: () =>
      "Hi! Welcome to HyperDeliv — Food, Parcels & Printing in one place. Ask how to sign up, use Google Sign-In, or join as a vendor/rider.",
    prompts: [
      "What services do you offer?",
      "How to sign in with Google?",
      "How to join as a kitchen or print shop?",
      "How does OTP delivery work?",
    ],
  },
  customer: {
    title: "Customer Assistant",
    badge: "Orders • Wallet • Offers",
    placeholder: "Ask about your order, wallet, coupons, OTP...",
    greeting: (name) =>
      `Hi${name ? ` ${name}` : ""}! Ask about your live order status, Wallet balance, active coupons, delivery OTP, or refunds.`,
    prompts: [
      "Where is my order?",
      "My wallet balance",
      "Active coupons",
      "How does delivery OTP work?",
      "How do refunds work?",
    ],
  },
  food_vendor: {
    title: "Kitchen Vendor Assistant",
    badge: "Menu • Dispatch • Earnings",
    placeholder: "Ask how to add dishes, assign riders, stock...",
    greeting: (name) =>
      `Hi${name ? ` ${name}` : ""}! I can help you manage incoming meal orders, upload dish photos, assign delivery agents, check low stock, or view earnings.`,
    prompts: [
      "My pending kitchen orders",
      "How to add a menu item & photo?",
      "How to assign a delivery agent?",
      "Low-stock alerts",
      "My earnings & business tools",
    ],
  },
  print_vendor: {
    title: "Print Shop Assistant",
    badge: "PDFs • Queue • Dispatch",
    placeholder: "Ask how to download PDFs, assign agents, rates...",
    greeting: (name) =>
      `Hi${name ? ` ${name}` : ""}! I'm tailored for your print shop. Tap a guide below to download customer PDFs, assign delivery agents, update rates, or check your queue.`,
    prompts: [
      "How to download the PDF?",
      "How to assign a delivery agent?",
      "My print queue status",
      "How to update print rates?",
      "How does handover OTP work?",
      "My earnings & business tools",
    ],
  },
  agent: {
    title: "Delivery Partner Assistant",
    badge: "GPS • Pickups • OTP",
    placeholder: "Ask about routes, pickups, OTP, earnings...",
    greeting: (name) =>
      `Hi${name ? ` ${name}` : ""}! Need help navigating the live GPS map, finding available pickups, verifying customer OTP, or checking earnings & KYC?`,
    prompts: [
      "My active deliveries",
      "How to navigate with live GPS map?",
      "How to verify OTP & complete delivery?",
      "Available pickups right now",
      "My earnings & KYC status",
    ],
  },
  admin: {
    title: "Admin Assistant",
    badge: "Approvals • Tickets • Analytics",
    placeholder: "Ask for overview, approvals, tickets, settings...",
    greeting: (name) =>
      `Hi${name ? ` ${name}` : ""}! I can show live platform counts, open support tickets, pending partner approvals, and direct links to analytics & settings.`,
    prompts: [
      "Platform overview",
      "How to approve vendors & riders?",
      "Pending support tickets",
      "Analytics, exports & audit logs",
      "How to update platform settings?",
    ],
  },
};

function answerGuestQuery(raw) {
  const q = raw.toLowerCase();
  if (/(google|sign in|login|account|sign up|register|join)/i.test(q)) {
    return {
      reply:
        "You can create an account or sign in easily with email & password, or tap \"Continue with Google\" on Sign In / Sign Up!",
      quickAction: { label: "Create Account", to: "/register" },
    };
  }
  if (/(kitchen|print|vendor|partner|rider|agent|driver|sell|business)/i.test(q)) {
    return {
      reply:
        "Click \"Join Free\" and pick Food Kitchen, Print Shop, or Delivery Agent. Partner accounts start pending admin approval, then unlock dedicated dashboards.",
      quickAction: { label: "Register as Partner", to: "/register?role=food_vendor" },
    };
  }
  if (/(otp|safe|trust|verify|handover|security)/i.test(q)) {
    return {
      reply:
        "Every order is protected by a private 4-digit OTP sent to the customer's email. Vendors assign delivery agents, and riders verify the OTP aloud upon arrival.",
      quickAction: { label: "Sign In", to: "/login" },
    };
  }
  return {
    reply:
      "HyperDeliv combines 3 local services in one platform:\n1. Home-cooked Food from local kitchens\n2. Express local Parcel courier\n3. Online Document Printing with spiral binding & doorstep delivery",
    quickAction: { label: "Join Free", to: "/register" },
  };
}

export default function SupportChatbot() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const endRef = useRef(null);

  const roleKey = user?.role && ROLE_CONFIG[user.role] ? user.role : "guest";
  const cfg = ROLE_CONFIG[roleKey];
  const firstName = user?.fullName?.split(" ")[0] || "";

  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState([{ role: "bot", text: cfg.greeting(firstName) }]);

  // Reset conversation automatically when switching account or role
  useEffect(() => {
    setMessages([{ role: "bot", text: cfg.greeting(firstName) }]);
    setInput("");
  }, [user?.id, roleKey]);

  useEffect(() => {
    if (open) {
      endRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, open, busy]);

  // Keep auth pages uncluttered
  if (["/login", "/register", "/forgot-password"].includes(location.pathname)) {
    return null;
  }

  const resetChat = () => {
    setMessages([{ role: "bot", text: cfg.greeting(firstName) }]);
    setInput("");
  };

  const ask = async (raw) => {
    const q = String(raw || "").trim();
    if (!q || busy) return;
    setMessages((prev) => [...prev, { role: "user", text: q }]);
    setInput("");

    if (!user) {
      const reply = answerGuestQuery(q);
      setMessages((prev) => [...prev, { role: "bot", text: reply.reply, quickAction: reply.quickAction }]);
      return;
    }

    setBusy(true);
    try {
      const res = await apiRequest("/billing/chatbot", {
        method: "POST",
        body: JSON.stringify({ message: q }),
      });
      setMessages((prev) => [
        ...prev,
        { role: "bot", text: res.reply, quickAction: res.quickAction || null },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          role: "bot",
          text: "Sorry, I couldn't reach support right now. Please try again or visit Help & Support.",
          quickAction: { label: "Open Help & Support", to: "/support" },
        },
      ]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {open && (
        <div
          className="card"
          style={{
            position: "fixed",
            right: "1rem",
            bottom: "5.4rem",
            zIndex: 115,
            width: "min(380px, calc(100vw - 2rem))",
            maxHeight: "74dvh",
            padding: 0,
            overflow: "hidden",
            display: "flex",
            flexDirection: "column",
            boxShadow: "var(--shadow-lg)",
          }}
        >
          <div
            style={{
              padding: "0.8rem 0.95rem",
              background: "linear-gradient(135deg, #0b1220 0%, #1d1526 100%)",
              color: "#fff",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "0.5rem",
            }}
          >
            <span className="row" style={{ gap: "0.6rem", minWidth: 0 }}>
              <span
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 11,
                  background: "linear-gradient(135deg, #ff7a1a 0%, #ff3d14 100%)",
                  display: "grid",
                  placeItems: "center",
                  color: "#fff",
                  flexShrink: 0,
                  boxShadow: "0 6px 14px rgba(255, 61, 20, 0.35)",
                }}
              >
                <Bot size={18} />
              </span>
              <div style={{ minWidth: 0 }}>
                <div className="text-sm font-bold" style={{ lineHeight: 1.2 }}>{cfg.title}</div>
                <div className="text-xs" style={{ color: "rgba(226,232,240,0.75)", fontSize: "0.69rem" }}>{cfg.badge}</div>
              </div>
            </span>
            <span className="row" style={{ gap: "0.3rem" }}>
              <button
                type="button"
                className="icon-btn"
                style={{ width: 28, height: 28, background: "rgba(255,255,255,0.12)", color: "#fff", border: "none" }}
                onClick={resetChat}
                title="Reset chat"
                aria-label="Reset chat"
              >
                <RotateCcw size={13} />
              </button>
              <button
                type="button"
                className="icon-btn"
                style={{ width: 28, height: 28, background: "rgba(255,255,255,0.12)", color: "#fff", border: "none" }}
                onClick={() => setOpen(false)}
                aria-label="Close assistant"
              >
                <X size={14} />
              </button>
            </span>
          </div>

          <div
            style={{
              flex: 1,
              overflowY: "auto",
              padding: "0.85rem",
              display: "flex",
              flexDirection: "column",
              gap: "0.55rem",
              background: "var(--bg)",
              minHeight: 190,
            }}
          >
            {messages.map((m, i) => (
              <div
                key={i}
                style={{
                  alignSelf: m.role === "user" ? "flex-end" : "flex-start",
                  maxWidth: "88%",
                  padding: "0.58rem 0.8rem",
                  borderRadius: 12,
                  background: m.role === "user" ? "var(--primary)" : "#fff",
                  color: m.role === "user" ? "#fff" : "var(--text)",
                  border: m.role === "user" ? "none" : "1px solid var(--border)",
                  fontSize: "0.82rem",
                  lineHeight: 1.48,
                  whiteSpace: "pre-line",
                }}
              >
                {m.text}
                {m.quickAction && (
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    style={{ display: "inline-flex", marginTop: "0.5rem", fontSize: "0.73rem" }}
                    onClick={() => {
                      setOpen(false);
                      navigate(m.quickAction.to);
                    }}
                  >
                    {m.quickAction.label} →
                  </button>
                )}
              </div>
            ))}
            {busy && (
              <div className="hd-typing-dots" aria-label="Checking live data">
                <span />
                <span />
                <span />
              </div>
            )}
            <div ref={endRef} />
          </div>

          <div
            style={{
              padding: "0.5rem 0.65rem",
              display: "flex",
              flexDirection: "column",
              gap: "0.28rem",
              maxHeight: 138,
              overflowY: "auto",
              borderTop: "1px solid var(--border)",
              background: "#fff",
            }}
          >
            <span className="text-xs font-bold text-muted" style={{ fontSize: "0.66rem", textTransform: "uppercase", letterSpacing: "0.05em" }}>
              Suggested for you
            </span>
            <div className="row-wrap" style={{ gap: "0.3rem" }}>
              {cfg.prompts.map((qp, idx) => (
                <button
                  key={qp}
                  type="button"
                  className="pill-btn"
                  style={{ padding: "0.22rem 0.58rem", fontSize: "0.7rem", textAlign: "left" }}
                  onClick={() => ask(qp)}
                  disabled={busy}
                >
                  {idx + 1}. {qp}
                </button>
              ))}
            </div>
          </div>

          <form
            className="row"
            style={{ padding: "0.6rem", borderTop: "1px solid var(--border)", background: "#fff", gap: "0.4rem" }}
            onSubmit={(e) => {
              e.preventDefault();
              ask(input);
            }}
          >
            <input
              className="input"
              style={{ padding: "0.48rem 0.7rem", fontSize: "0.84rem" }}
              placeholder={cfg.placeholder}
              value={input}
              onChange={(e) => setInput(e.target.value)}
            />
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !input.trim()} aria-label="Send">
              <Send size={14} />
            </button>
          </form>
        </div>
      )}

      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={`Open ${cfg.title}`}
        title={cfg.title}
        style={{
          position: "fixed",
          right: "1rem",
          bottom: "5.2rem",
          zIndex: 110,
          display: open ? "none" : "inline-flex",
          alignItems: "center",
          gap: "0.45rem",
          height: 48,
          padding: "0 1rem",
          borderRadius: 999,
          background: "linear-gradient(135deg, #0b1220 0%, #ff4d15 140%)",
          color: "#fff",
          fontWeight: 700,
          fontSize: "0.84rem",
          cursor: "pointer",
          boxShadow: "0 14px 32px rgba(255, 61, 20, 0.28), 0 8px 20px rgba(11, 18, 32, 0.3)",
          border: "1px solid rgba(255, 255, 255, 0.16)",
        }}
      >
        <Bot size={18} />
        <span className="hide-mobile">Help</span>
      </button>
    </>
  );
}

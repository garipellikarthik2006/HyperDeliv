import { useCallback, useEffect, useState } from "react";
import { MessageCircle, Send } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { apiRequest } from "../lib/api.js";
import { onWsEvent, subscribeOrderWs } from "../lib/ws.js";
import { formatDateTime, formatRole } from "../lib/format.js";

export default function OrderChatWidget({ orderId, title = "Order Chat (Customer ↔ Shop ↔ Rider)" }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);

  const loadMsgs = useCallback(() => {
    if (!orderId) return;
    apiRequest(`/orders/${orderId}/messages`)
      .then((d) => setMessages(d.messages || []))
      .catch(() => {});
  }, [orderId]);

  useEffect(() => {
    loadMsgs();
    const unsubOrder = subscribeOrderWs(orderId);
    const unsubEv = onWsEvent((ev) => {
      if (ev.type === "order_message" && Number(ev.orderId) === Number(orderId) && ev.message) {
        setMessages((prev) => (prev.some((m) => m.id === ev.message.id) ? prev : [...prev, ev.message]));
      }
    });
    const t = setInterval(loadMsgs, 25000);
    return () => {
      clearInterval(t);
      unsubOrder();
      unsubEv();
    };
  }, [loadMsgs, orderId]);

  const send = async (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    setSending(true);
    try {
      await apiRequest(`/orders/${orderId}/messages`, {
        method: "POST",
        body: JSON.stringify({ message: text.trim() }),
      });
      setText("");
      loadMsgs();
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="card stack-sm">
      <div className="row" style={{ gap: "0.45rem" }}>
        <MessageCircle size={17} className="text-primary" />
        <h3 className="card-title">{title}</h3>
      </div>

      <div
        style={{
          maxHeight: 240,
          overflowY: "auto",
          display: "flex",
          flexDirection: "column",
          gap: "0.55rem",
          padding: "0.65rem",
          borderRadius: "var(--radius-sm)",
          background: "var(--surface-alt)",
          border: "1px solid var(--border)",
        }}
      >
        {messages.length === 0 ? (
          <p className="text-xs text-muted" style={{ textAlign: "center", padding: "1rem 0" }}>
            No messages yet. Send a quick note to coordinate pickup or delivery!
          </p>
        ) : (
          messages.map((m) => {
            const mine = m.senderId === user?.id;
            return (
              <div
                key={m.id}
                style={{
                  alignSelf: mine ? "flex-end" : "flex-start",
                  maxWidth: "82%",
                  padding: "0.52rem 0.78rem",
                  borderRadius: 12,
                  background: mine ? "var(--primary)" : "#ffffff",
                  color: mine ? "#fff" : "var(--text)",
                  border: mine ? "none" : "1px solid var(--border)",
                  boxShadow: "var(--shadow-xs)",
                }}
              >
                <div style={{ fontSize: "0.66rem", fontWeight: 700, opacity: mine ? 0.85 : 0.65 }}>
                  {m.senderName} • {formatRole(m.senderRole)}
                </div>
                <div className="text-sm">{m.message}</div>
                <div style={{ fontSize: "0.64rem", opacity: 0.7, marginTop: 2 }}>
                  {formatDateTime(m.createdAt)}
                </div>
              </div>
            );
          })
        )}
      </div>

      <form className="row" style={{ gap: "0.45rem" }} onSubmit={send}>
        <input
          className="input"
          placeholder="Write a message..."
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button type="submit" className="btn btn-primary" disabled={sending || !text.trim()} aria-label="Send message">
          <Send size={15} />
        </button>
      </form>
    </div>
  );
}

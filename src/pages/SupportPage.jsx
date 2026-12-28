import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, CheckCircle2, HelpCircle, LifeBuoy, Send, X } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { apiRequest } from "../lib/api.js";
import { formatCurrency, formatDateTime } from "../lib/format.js";
import { getDishImage } from "../lib/media.js";

const CATEGORIES = [
  ["damaged_item", "Damaged Item"],
  ["wrong_item", "Wrong Item Received"],
  ["missing_item", "Missing Item"],
  ["late_delivery", "Late Delivery"],
  ["payment_refund", "Payment / Refund Issue"],
  ["replacement", "Order Replacement"],
  ["other", "Other"],
];

export default function SupportPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const isAdmin = user?.role === "admin";
  const fileRef = useRef(null);

  const [faqs, setFaqs] = useState([]);
  const [tickets, setTickets] = useState([]);
  const [orders, setOrders] = useState([]);
  const [faqQuery, setFaqQuery] = useState("");
  const [form, setForm] = useState({ orderId: "", category: "damaged_item", subject: "", description: "", photoUrl: "" });
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [resolveState, setResolveState] = useState({});
  const [loading, setLoading] = useState(true);

  const loadAll = useCallback(async () => {
    try {
      const [fRes, tRes, oRes] = await Promise.all([
        apiRequest("/billing/faqs"),
        apiRequest("/billing/tickets"),
        apiRequest("/orders").catch(() => ({ orders: [] })),
      ]);
      setFaqs(fRes.faqs || []);
      setTickets(tRes.tickets || []);
      setOrders(oRes.orders || []);
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handlePhoto = async (file) => {
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await apiRequest("/uploads/proof-image", { method: "POST", body: fd });
      setForm((prev) => ({ ...prev, photoUrl: res.image?.url || "" }));
      toast("Photo proof uploaded!", "success");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.subject.trim() || !form.description.trim()) {
      toast("Enter a subject and description.", "error");
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiRequest("/billing/tickets", {
        method: "POST",
        body: JSON.stringify({
          orderId: form.orderId ? Number(form.orderId) : null,
          category: form.category,
          subject: form.subject.trim(),
          description: form.description.trim(),
          photoUrl: form.photoUrl || null,
        }),
      });
      toast(`Ticket ${res.ticket.ticketCode} submitted!`, "success");
      setForm({ orderId: "", category: "damaged_item", subject: "", description: "", photoUrl: "" });
      loadAll();
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdminUpdate = async (t, status) => {
    const draft = resolveState[t.id] || {};
    try {
      const res = await apiRequest(`/billing/tickets/${t.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          status,
          resolutionNote: draft.note || `Marked ${status} by admin`,
          refundAmount: status === "resolved" ? Number(draft.refund || 0) : 0,
        }),
      });
      toast(
        res.refund?.refunded
          ? `Ticket ${t.ticketCode} resolved & refunded ${formatCurrency(res.refund.amount)}!`
          : `Ticket ${t.ticketCode} updated to ${status}.`,
        "success"
      );
      loadAll();
    } catch (err) {
      toast(err.message, "error");
    }
  };

  if (loading) {
    return <div className="wrap spinner-center"><div className="spinner" /></div>;
  }

  const filteredFaqs = faqs.filter((f) => {
    if (!faqQuery.trim()) return true;
    const q = faqQuery.toLowerCase();
    return f.q.toLowerCase().includes(q) || f.a.toLowerCase().includes(q);
  });

  return (
    <div className="wrap stack-xl">
      <section className="portal-banner">
        <div>
          <div className="portal-banner-eyebrow">
            <LifeBuoy size={13} /> Help Center &amp; Disputes
          </div>
          <h1>Support, Replacements &amp; Tickets</h1>
          <p>Report damaged/wrong items with photo proof, track complaint tickets, or browse instant answers.</p>
        </div>
        <span className="portal-status-pill text-sm font-bold">{tickets.length} ticket(s)</span>
      </section>

      <div className="split-layout">
        <div className="stack-lg">
          <div className="stack">
            <h2>{isAdmin ? "All Customer Tickets" : "Your Tickets & Disputes"}</h2>
            {tickets.length === 0 ? (
              <div className="card empty-state">
                <CheckCircle2 size={38} />
                <p className="font-semibold">No support tickets yet</p>
              </div>
            ) : (
              tickets.map((t) => (
                <article key={t.id} className={`order-ticket status-${t.status === "resolved" ? "delivered" : t.status === "rejected" ? "cancelled" : "pending"} stack-sm`}>
                  <div className="row-between">
                    <div className="row-wrap">
                      <span className="order-code-pill">{t.ticketCode}</span>
                      {t.orderCode && <span className="badge badge-neutral mono">{t.orderCode}</span>}
                      <span className="badge badge-info">{t.category.replaceAll("_", " ")}</span>
                      <span className={`badge ${t.status === "resolved" ? "badge-success" : t.status === "rejected" ? "badge-danger" : "badge-pending"}`}>
                        {t.status.replaceAll("_", " ")}
                      </span>
                    </div>
                    <span className="text-xs text-muted">{formatDateTime(t.createdAt)}</span>
                  </div>
                  <strong>{t.subject}</strong>
                  <p className="text-sm text-secondary">{t.description}</p>
                  {isAdmin && <span className="text-xs text-muted">From: {t.userName} ({t.userEmail})</span>}
                  {t.photoUrl && (
                    <img
                      src={getDishImage({ imageUrl: t.photoUrl })}
                      alt="Submitted issue proof"
                      className="review-photo-thumb"
                    />
                  )}
                  {t.resolutionNote && (
                    <div className="alert alert-success text-xs">
                      <span><strong>Resolution:</strong> {t.resolutionNote}{t.refundIssued > 0 ? ` (Refunded ${formatCurrency(t.refundIssued)})` : ""}</span>
                    </div>
                  )}
                  {isAdmin && t.status !== "resolved" && t.status !== "rejected" && (
                    <div className="stack-xs order-ticket-footer">
                      <div className="row-wrap" style={{ gap: "0.5rem" }}>
                        <input
                          className="input"
                          style={{ flex: "1 1 180px" }}
                          placeholder="Resolution note..."
                          value={resolveState[t.id]?.note || ""}
                          onChange={(e) => setResolveState((prev) => ({ ...prev, [t.id]: { ...(prev[t.id] || {}), note: e.target.value } }))}
                        />
                        <input
                          type="number"
                          min={0}
                          className="input"
                          style={{ width: 120 }}
                          placeholder="Refund ₹"
                          value={resolveState[t.id]?.refund || ""}
                          onChange={(e) => setResolveState((prev) => ({ ...prev, [t.id]: { ...(prev[t.id] || {}), refund: e.target.value } }))}
                        />
                      </div>
                      <div className="row-wrap" style={{ gap: "0.45rem" }}>
                        <button type="button" className="btn btn-success btn-sm" onClick={() => handleAdminUpdate(t, "resolved")}>
                          Resolve &amp; Refund
                        </button>
                        <button type="button" className="btn btn-danger btn-sm" onClick={() => handleAdminUpdate(t, "rejected")}>
                          Reject
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              ))
            )}
          </div>

          <section className="stack">
            <div className="row-between">
              <h2 className="row" style={{ gap: "0.45rem" }}><HelpCircle size={20} className="text-primary" /> Help Center FAQs</h2>
              <input
                className="input"
                style={{ width: "min(100%, 240px)" }}
                placeholder="Search FAQs..."
                value={faqQuery}
                onChange={(e) => setFaqQuery(e.target.value)}
              />
            </div>
            <div className="stack-sm">
              {filteredFaqs.map((f) => (
                <div key={f.q} className="card stack-xs" style={{ padding: "1.1rem 1.25rem" }}>
                  <strong className="text-sm">{f.q}</strong>
                  <p className="text-sm text-secondary">{f.a}</p>
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* Raise Ticket Form */}
        {!isAdmin && (
          <form className="card stack sticky-aside" onSubmit={handleSubmit}>
            <h3>Raise Dispute / Replacement Ticket</h3>
            <div className="field">
              <label>Order (optional)</label>
              <select className="select" value={form.orderId} onChange={(e) => setForm({ ...form, orderId: e.target.value })}>
                <option value="">General issue (no specific order)</option>
                {orders.map((o) => (
                  <option key={o.id} value={o.id}>{o.orderCode} • {formatCurrency(o.totalAmount)}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Issue Type</label>
              <select className="select" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                {CATEGORIES.map(([v, lbl]) => (
                  <option key={v} value={v}>{lbl}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Subject</label>
              <input className="input" placeholder="Short summary of the issue" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} required />
            </div>
            <div className="field">
              <label>Description</label>
              <textarea className="textarea" placeholder="Describe what happened and whether you'd like a replacement or refund..." value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} required />
            </div>

            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" style={{ display: "none" }} onChange={(e) => handlePhoto(e.target.files?.[0])} />
            {form.photoUrl ? (
              <div style={{ position: "relative", alignSelf: "flex-start" }}>
                <img src={getDishImage({ imageUrl: form.photoUrl })} alt="Proof preview" className="review-photo-thumb" />
                <button type="button" className="icon-btn" style={{ position: "absolute", top: 6, right: 6, width: 26, height: 26 }} onClick={() => setForm({ ...form, photoUrl: "" })}>
                  <X size={12} />
                </button>
              </div>
            ) : (
              <button type="button" className="btn btn-outline btn-sm" style={{ alignSelf: "flex-start" }} disabled={uploading} onClick={() => fileRef.current?.click()}>
                <Camera size={14} /> {uploading ? "Uploading..." : "Attach Photo Proof (optional)"}
              </button>
            )}

            <button type="submit" className="btn btn-primary btn-block" disabled={submitting || uploading}>
              <Send size={15} /> {submitting ? "Submitting..." : "Submit Ticket"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

import { Router } from "express";
import crypto from "crypto";
import { query } from "../db.js";
import { asyncHandler, requireAdminSubRole, requireAuth, requireRole } from "../middleware/auth.js";
import { sanitizeUser } from "../utils/helpers.js";
import { processOrderRefund } from "../utils/refunds.js";
import { recordAuditLog } from "../utils/audit.js";

const router = Router();

const FAQS = [
  {
    q: "Where is my order right now?",
    a: "Open My Orders and tap Track Order to view live status, dynamic ETA, delivery agent details, and GPS updates.",
    tags: ["where", "track", "status", "order", "eta", "late"],
  },
  {
    q: "How do refunds work?",
    a: "Paid Razorpay orders are automatically refunded via the Razorpay Refunds API when cancelled. Wallet, demo, or fallback refunds are credited instantly to your HyperDeliv Wallet.",
    tags: ["refund", "cancel", "money", "back", "razorpay"],
  },
  {
    q: "How do I receive my delivery OTP?",
    a: "For your security, the 4-digit handover OTP is never shown inside the app. Vendors trigger it via Gmail SMTP email (and courier orders send it automatically). Read it aloud to the delivery partner on arrival.",
    tags: ["otp", "code", "email", "sms", "pin"],
  },
  {
    q: "What is HyperDeliv Wallet & Cashback?",
    a: "Add money to your wallet for 1-click payments! Top-ups of ₹500+ earn 5% instant cashback, and paying with Wallet earns 2% cashback on every order.",
    tags: ["wallet", "cashback", "balance", "topup", "money"],
  },
  {
    q: "What are the delivery radius and free delivery rules?",
    a: "Our service hub enforces an 8 km delivery radius (configurable by Admin). Orders of ₹299+ or HyperDeliv Plus members get FREE delivery automatically.",
    tags: ["radius", "zone", "free", "delivery", "distance", "plus"],
  },
  {
    q: "How do I report a damaged, wrong, or missing item?",
    a: "Go to Help & Support, select your order, pick the issue category, attach a photo proof of the item, and submit a dispute/replacement ticket.",
    tags: ["damaged", "wrong", "missing", "replace", "complaint", "ticket", "support", "photo"],
  },
];

router.get(
  "/faqs",
  asyncHandler(async (_req, res) => res.json({ faqs: FAQS }))
);

router.use(requireAuth);

// --- In-App Wallet & Cashback ---
router.get(
  "/wallet",
  asyncHandler(async (req, res) => {
    const [u] = await query("SELECT * FROM users WHERE id = ? LIMIT 1", [req.user.id]);
    const tx = await query(
      `SELECT id, order_id, tx_type, amount, category, description, created_at
       FROM wallet_transactions
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT 40`,
      [req.user.id]
    );
    return res.json({
      balance: Number(u?.wallet_balance || 0),
      user: sanitizeUser(u),
      transactions: tx.map((t) => ({
        id: t.id,
        orderId: t.order_id,
        type: t.tx_type,
        amount: Number(t.amount),
        category: t.category,
        description: t.description,
        createdAt: t.created_at,
      })),
    });
  })
);

router.post(
  "/wallet/topup",
  asyncHandler(async (req, res) => {
    const amount = Number(req.body.amount);
    if (!Number.isFinite(amount) || amount < 50 || amount > 10000) {
      return res.status(400).json({ message: "Top-up amount must be between ₹50 and ₹10,000" });
    }
    const safeAmt = Number(amount.toFixed(2));
    // 5% instant cashback on top-ups >= ₹500
    const cashback = safeAmt >= 500 ? Number((safeAmt * 0.05).toFixed(2)) : 0;

    await query("UPDATE users SET wallet_balance = wallet_balance + ? WHERE id = ?", [
      Number((safeAmt + cashback).toFixed(2)),
      req.user.id,
    ]);
    await query(
      `INSERT INTO wallet_transactions (user_id, tx_type, amount, category, description)
       VALUES (?, 'credit', ?, 'topup', ?)`,
      [req.user.id, safeAmt, `Wallet top-up (demo credit)`]
    );
    if (cashback > 0) {
      await query(
        `INSERT INTO wallet_transactions (user_id, tx_type, amount, category, description)
         VALUES (?, 'credit', ?, 'cashback', ?)`,
        [req.user.id, cashback, `5% cashback bonus on ₹${safeAmt} top-up`]
      );
    }

    const [updated] = await query("SELECT * FROM users WHERE id = ? LIMIT 1", [req.user.id]);
    return res.json({
      message: cashback > 0
        ? `Added ₹${safeAmt} + ₹${cashback} cashback to your wallet!`
        : `Added ₹${safeAmt} to your wallet!`,
      balance: Number(updated.wallet_balance),
      cashback,
      user: sanitizeUser(updated),
    });
  })
);

// --- Saved Payment Methods (masked cards / UPI handles only — zero raw card/CVV stored!) ---
router.get(
  "/payment-methods",
  asyncHandler(async (req, res) => {
    const rows = await query(
      "SELECT id, method_type, label, identifier, network, is_default, created_at FROM saved_payment_methods WHERE user_id = ? ORDER BY is_default DESC, created_at DESC",
      [req.user.id]
    );
    return res.json({
      methods: rows.map((m) => ({
        id: m.id,
        methodType: m.method_type,
        label: m.label,
        identifier: m.identifier,
        network: m.network || "",
        isDefault: Boolean(m.is_default),
        createdAt: m.created_at,
      })),
    });
  })
);

router.post(
  "/payment-methods",
  asyncHandler(async (req, res) => {
    const methodType = req.body.methodType === "card" ? "card" : "upi";
    const label = String(req.body.label || (methodType === "card" ? "Personal Card" : "Primary UPI")).trim().slice(0, 80);
    const rawId = String(req.body.identifier || "").trim();
    const isDefault = req.body.isDefault ? 1 : 0;

    let maskedIdentifier = "";
    let network = null;

    if (methodType === "upi") {
      if (!/^[\w.-]+@[\w.-]+$/.test(rawId)) {
        return res.status(400).json({ message: "Enter a valid UPI ID (e.g. name@okhdfcbank)" });
      }
      maskedIdentifier = rawId.toLowerCase();
      network = "UPI";
    } else {
      const digits = rawId.replace(/\D/g, "");
      if (digits.length < 4) {
        return res.status(400).json({ message: "Enter at least the last 4 digits of the card" });
      }
      maskedIdentifier = `•••• ${digits.slice(-4)}`;
      network = String(req.body.network || "Visa/Mastercard").trim().slice(0, 32);
    }

    if (isDefault) {
      await query("UPDATE saved_payment_methods SET is_default = 0 WHERE user_id = ?", [req.user.id]);
    }
    const ins = await query(
      "INSERT INTO saved_payment_methods (user_id, method_type, label, identifier, network, is_default) VALUES (?, ?, ?, ?, ?, ?)",
      [req.user.id, methodType, label, maskedIdentifier, network, isDefault]
    );
    return res.status(201).json({
      method: { id: ins.insertId, methodType, label, identifier: maskedIdentifier, network, isDefault: Boolean(isDefault) },
    });
  })
);

router.patch(
  "/payment-methods/:id/default",
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    await query("UPDATE saved_payment_methods SET is_default = 0 WHERE user_id = ?", [req.user.id]);
    await query("UPDATE saved_payment_methods SET is_default = 1 WHERE id = ? AND user_id = ?", [id, req.user.id]);
    return res.json({ ok: true });
  })
);

router.delete(
  "/payment-methods/:id",
  asyncHandler(async (req, res) => {
    await query("DELETE FROM saved_payment_methods WHERE id = ? AND user_id = ?", [Number(req.params.id), req.user.id]);
    return res.json({ ok: true });
  })
);

// --- Support Tickets / Disputes / Replacements ---
function sanitizeProofUrl(url) {
  if (!url) return null;
  const trimmed = String(url).trim().slice(0, 500);
  if (/^\/api\/uploads\/proofs\/proof-[0-9]+-[a-f0-9]+\.(png|jpg|jpeg|webp)$/i.test(trimmed)) return trimmed;
  return null;
}

router.get(
  "/tickets",
  asyncHandler(async (req, res) => {
    const isAdmin = req.user.role === "admin";
    const rows = await query(
      `SELECT t.*, o.order_code, u.full_name AS user_name, u.email AS user_email
       FROM support_tickets t
       LEFT JOIN orders o ON o.id = t.order_id
       JOIN users u ON u.id = t.user_id
       ${isAdmin ? "" : "WHERE t.user_id = ?"}
       ORDER BY t.created_at DESC
       LIMIT 100`,
      isAdmin ? [] : [req.user.id]
    );
    return res.json({
      tickets: rows.map((t) => ({
        id: t.id,
        ticketCode: t.ticket_code,
        orderId: t.order_id,
        orderCode: t.order_code || "",
        userName: t.user_name,
        userEmail: t.user_email,
        category: t.category,
        subject: t.subject,
        description: t.description,
        photoUrl: t.photo_url || "",
        status: t.status,
        resolutionNote: t.resolution_note || "",
        refundIssued: Number(t.refund_issued || 0),
        createdAt: t.created_at,
        updatedAt: t.updated_at,
      })),
    });
  })
);

router.post(
  "/tickets",
  asyncHandler(async (req, res) => {
    const category = [
      "damaged_item", "wrong_item", "missing_item", "late_delivery", "payment_refund", "replacement", "other",
    ].includes(req.body.category)
      ? req.body.category
      : "other";
    const subject = String(req.body.subject || "").trim().slice(0, 160);
    const description = String(req.body.description || "").trim().slice(0, 1000);
    const orderId = req.body.orderId ? Number(req.body.orderId) : null;
    const photoUrl = sanitizeProofUrl(req.body.photoUrl);

    if (!subject || !description) {
      return res.status(400).json({ message: "Subject and description are required" });
    }
    if (orderId) {
      const check = await query("SELECT id, customer_id FROM orders WHERE id = ? LIMIT 1", [orderId]);
      if (check.length === 0 || (check[0].customer_id !== req.user.id && req.user.role !== "admin")) {
        return res.status(403).json({ message: "Invalid order reference" });
      }
    }

    const ticketCode = `TKT-${crypto.randomInt(10000, 99999)}-${String(Date.now()).slice(-3)}`;
    const ins = await query(
      `INSERT INTO support_tickets (ticket_code, order_id, user_id, category, subject, description, photo_url)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [ticketCode, orderId, req.user.id, category, subject, description, photoUrl]
    );
    return res.status(201).json({
      ticket: { id: ins.insertId, ticketCode, category, subject, description, photoUrl: photoUrl || "", status: "open" },
    });
  })
);

router.patch(
  "/tickets/:id",
  requireRole("admin"),
  requireAdminSubRole("super_admin", "support", "finance"),
  asyncHandler(async (req, res) => {
    const ticketId = Number(req.params.id);
    const status = ["open", "in_review", "resolved", "rejected"].includes(req.body.status)
      ? req.body.status
      : "in_review";
    const resolutionNote = String(req.body.resolutionNote || "").trim().slice(0, 500);
    const refundAmount = Number(req.body.refundAmount || 0);
    const subRole = req.user.admin_sub_role || "super_admin";
    if (subRole === "support" && refundAmount > 500) {
      return res.status(403).json({
        message: "Support admins can issue refunds up to ₹500. Larger refunds require Finance or Super Admin.",
      });
    }

    const rows = await query("SELECT * FROM support_tickets WHERE id = ? LIMIT 1", [ticketId]);
    if (rows.length === 0) return res.status(404).json({ message: "Ticket not found" });
    const ticket = rows[0];

    let refundInfo = null;
    if (refundAmount > 0 && status === "resolved") {
      if (ticket.order_id) {
        const ordRows = await query("SELECT * FROM orders WHERE id = ? LIMIT 1", [ticket.order_id]);
        if (ordRows.length > 0) {
          refundInfo = await processOrderRefund(ordRows[0], refundAmount, `Ticket ${ticket.ticket_code}`, req.user.id);
        }
      }
      if (!refundInfo) {
        await query("UPDATE users SET wallet_balance = wallet_balance + ? WHERE id = ?", [refundAmount, ticket.user_id]);
        await query(
          "INSERT INTO wallet_transactions (user_id, tx_type, amount, category, description) VALUES (?, 'credit', ?, 'refund', ?)",
          [ticket.user_id, refundAmount, `Support refund (${ticket.ticket_code})`]
        );
        refundInfo = { refunded: true, amount: refundAmount, message: `₹${refundAmount} credited to wallet` };
      }
    }

    await query(
      "UPDATE support_tickets SET status = ?, resolution_note = ?, refund_issued = refund_issued + ? WHERE id = ?",
      [status, resolutionNote || null, refundInfo?.amount || 0, ticketId]
    );
    await recordAuditLog(req, {
      action: "ticket_reviewed",
      targetType: "support_ticket",
      targetId: ticketId,
      details: { status, refundIssued: refundInfo?.amount || 0 },
    });
    return res.json({ status, refund: refundInfo });
  })
);

// --- Live Role-Aware Help Center Chatbot (tailored to Customer, Kitchen, Print Shop, Agent & Admin) ---
router.post(
  "/chatbot",
  asyncHandler(async (req, res) => {
    const msg = String(req.body.message || "").trim().toLowerCase();
    if (!msg) return res.status(400).json({ message: "Type a question" });
    const role = req.user.role;
    const userId = req.user.id;

    // 1. PRINT SHOP VENDOR
    if (role === "print_vendor") {
      if (/(pdf|download|file|doc|document|upload|print file|attachment)/i.test(msg)) {
        return res.json({
          reply:
            "How to download a customer's PDF:\n1. Open the Print Queue tab.\n2. Find the print job and verify page count, B&W/Color, copies, and binding.\n3. Click the \"Download File\" button on that order card.\n\nSecurity note: Only the assigned print shop can download each customer document.",
          quickAction: { label: "Open Print Queue", to: "/vendor" },
        });
      }
      if (/(assign|agent|rider|delivery boy|dispatch|handover|pickup|contact|send)/i.test(msg)) {
        return res.json({
          reply:
            "How to assign a delivery agent:\n1. Click \"Accept Order\" on the incoming print job.\n2. Print & bind the document, then click \"Mark Ready for Pickup\".\n3. Click \"Contact & Assign Delivery Agent\" and choose an available rider.\n\nCustomer delivery details are automatically shared with the rider, and completion updates come back to you automatically.",
          quickAction: { label: "Open Print Queue", to: "/vendor" },
        });
      }
      if (/(rate|price|pricing|bw|b&w|color|colour|binding|per page|charge|fee)/i.test(msg)) {
        return res.json({
          reply:
            "How to update your print rates:\n1. Open the \"Print Rates\" tab in the top bar.\n2. Adjust your B&W per-page, Color per-page, and Spiral Binding fees.\n3. Click Save — new orders immediately quote using your updated rates.",
          quickAction: { label: "Open Print Rates", to: "/vendor/rates" },
        });
      }
      if (/(otp|code|pin|email|verify|confirm)/i.test(msg)) {
        return res.json({
          reply:
            "How handover OTP works for print orders:\n• Once you accept and assign a delivery agent, a private 4-digit OTP is sent straight to the customer's email (never shown on screen).\n• The delivery agent asks the customer for that OTP at the doorstep and enters it to verify delivery.\n• You receive automatic confirmation as soon as the job is delivered.",
          quickAction: { label: "Open Print Queue", to: "/vendor" },
        });
      }
      if (/(earning|revenue|payout|report|csv|excel|xlsx|business|kyc|hour|branch|promo|holiday|analytics)/i.test(msg)) {
        const [eRow] = await query(
          "SELECT COUNT(*) AS completed, COALESCE(SUM(subtotal), 0) AS earned FROM orders WHERE vendor_id = ? AND status = 'delivered'",
          [userId]
        );
        const kycRows = await query(
          "SELECT status, COUNT(*) AS cnt FROM vendor_kyc_documents WHERE user_id = ? GROUP BY status",
          [userId]
        );
        const kycSummary = kycRows.length
          ? kycRows.map((k) => `${k.cnt} ${k.status}`).join(", ")
          : "No KYC docs uploaded yet";
        return res.json({
          reply:
            `Your Print Shop Earnings: ₹${Number(eRow?.earned || 0).toFixed(2)} across ${eRow?.completed || 0} delivered print job(s).\nKYC status: ${kycSummary}.\n\nOpen Business Tools for revenue charts, CSV/Excel exports, opening hours, holiday calendar, multi-branch setup, promos, and payouts.`,
          quickAction: { label: "Open Business Tools", to: "/vendor/business" },
        });
      }
      if (/(queue|order|status|pending|job|latest|active|ready|my print)/i.test(msg)) {
        const counts = await query(
          "SELECT status, COUNT(*) AS cnt FROM orders WHERE vendor_id = ? GROUP BY status",
          [userId]
        );
        const byStatus = Object.fromEntries(counts.map((c) => [c.status, Number(c.cnt)]));
        const pending = byStatus.pending || 0;
        const active = (byStatus.accepted || 0) + (byStatus.preparing || 0) + (byStatus.ready_for_pickup || 0) + (byStatus.picked_up || 0) + (byStatus.out_for_delivery || 0);
        const done = byStatus.delivered || 0;
        const latest = await query(
          "SELECT order_code, status, drop_location FROM orders WHERE vendor_id = ? ORDER BY created_at DESC LIMIT 1",
          [userId]
        );
        const tail = latest.length
          ? `\nLatest job: ${latest[0].order_code} (${latest[0].status.replaceAll("_", " ")}) to ${latest[0].drop_location}.`
          : "";
        return res.json({
          reply: `Print Queue snapshot:\n• Pending acceptance: ${pending}\n• Active / out for delivery: ${active}\n• Delivered: ${done}${tail}`,
          quickAction: { label: "Open Print Queue", to: "/vendor" },
        });
      }
      return res.json({
        reply:
          "Print Shop Assistant can help you with:\n1. How to download the PDF\n2. How to assign a delivery agent\n3. Live print queue status\n4. How to update print rates\n5. Handover OTP & Business Tools / Earnings\n\nTap any quick button below!",
        quickAction: { label: "Open Print Queue", to: "/vendor" },
      });
    }

    // 2. KITCHEN / FOOD VENDOR
    if (role === "food_vendor") {
      if (/(add|menu|dish|item|photo|image|upload|new dish|veg|edit|delete)/i.test(msg)) {
        return res.json({
          reply:
            "How to add a menu item & upload a dish photo:\n1. Open the \"Menu Manager\" tab.\n2. Scroll to the bottom and click \"Add Items to Menu\".\n3. Upload a dish photo (PNG, JPG, or WEBP), enter name, category, price, Veg/Non-Veg, and optional stock quantity.\n4. Save — it appears immediately on the storefront.",
          quickAction: { label: "Add Items to Menu", to: "/vendor/menu/new" },
        });
      }
      if (/(assign|agent|rider|delivery boy|dispatch|handover|pickup|contact|send)/i.test(msg)) {
        return res.json({
          reply:
            "How to assign a delivery agent:\n1. Click \"Accept Order\" on the incoming meal order.\n2. Prepare the food and click \"Mark Ready for Pickup\".\n3. Click \"Contact & Assign Delivery Agent\" to select a rider.\n\nCustomer address & contact details are automatically shared with the rider — kitchens never hand over directly.",
          quickAction: { label: "Open Order Queue", to: "/vendor" },
        });
      }
      if (/(stock|inventory|low|restock|out of stock|pause)/i.test(msg)) {
        const lowRows = await query(
          "SELECT name, stock_qty, low_stock_threshold FROM menu_items WHERE vendor_id = ? AND stock_qty IS NOT NULL AND stock_qty <= low_stock_threshold ORDER BY stock_qty ASC LIMIT 5",
          [userId]
        );
        const list = lowRows.length
          ? lowRows.map((r) => `• ${r.name}: ${r.stock_qty} left`).join("\n")
          : "All tracked dishes are well stocked!";
        return res.json({
          reply: `Inventory & low-stock check:\n${list}\n\nYou can restock (+10) or toggle availability anytime in Menu Manager or Business Tools.`,
          quickAction: { label: "Open Menu Manager", to: "/vendor/menu" },
        });
      }
      if (/(otp|code|pin|email|verify|confirm)/i.test(msg)) {
        return res.json({
          reply:
            "How handover OTP works:\n• Once an order is dispatched, the 4-digit OTP is emailed privately to the customer (never displayed on screen).\n• The delivery agent collects that OTP from the customer upon delivery and verifies it.\n• You receive automatic confirmation right after handover.",
          quickAction: { label: "Open Order Queue", to: "/vendor" },
        });
      }
      if (/(earning|revenue|payout|report|csv|excel|xlsx|business|kyc|hour|branch|promo|holiday|analytics)/i.test(msg)) {
        const [eRow] = await query(
          "SELECT COUNT(*) AS completed, COALESCE(SUM(subtotal), 0) AS earned FROM orders WHERE vendor_id = ? AND status = 'delivered'",
          [userId]
        );
        const kycRows = await query(
          "SELECT status, COUNT(*) AS cnt FROM vendor_kyc_documents WHERE user_id = ? GROUP BY status",
          [userId]
        );
        const kycSummary = kycRows.length
          ? kycRows.map((k) => `${k.cnt} ${k.status}`).join(", ")
          : "No KYC docs uploaded yet";
        return res.json({
          reply:
            `Kitchen Earnings: ₹${Number(eRow?.earned || 0).toFixed(2)} across ${eRow?.completed || 0} completed order(s).\nKYC status: ${kycSummary}.\n\nOpen Business Tools for daily/weekly/monthly charts, CSV/Excel exports, store hours, holidays, multi-branch stores, promos, and payouts.`,
          quickAction: { label: "Open Business Tools", to: "/vendor/business" },
        });
      }
      if (/(queue|order|status|pending|active|latest|ready|incoming|my kitchen)/i.test(msg)) {
        const counts = await query(
          "SELECT status, COUNT(*) AS cnt FROM orders WHERE vendor_id = ? GROUP BY status",
          [userId]
        );
        const byStatus = Object.fromEntries(counts.map((c) => [c.status, Number(c.cnt)]));
        const pending = byStatus.pending || 0;
        const active = (byStatus.accepted || 0) + (byStatus.preparing || 0) + (byStatus.ready_for_pickup || 0) + (byStatus.picked_up || 0) + (byStatus.out_for_delivery || 0);
        const done = byStatus.delivered || 0;
        const latest = await query(
          "SELECT order_code, status, drop_location FROM orders WHERE vendor_id = ? ORDER BY created_at DESC LIMIT 1",
          [userId]
        );
        const tail = latest.length
          ? `\nLatest order: ${latest[0].order_code} (${latest[0].status.replaceAll("_", " ")}) to ${latest[0].drop_location}.`
          : "";
        return res.json({
          reply: `Kitchen Queue snapshot:\n• Pending acceptance: ${pending}\n• Active / in transit: ${active}\n• Delivered: ${done}${tail}`,
          quickAction: { label: "Open Order Queue", to: "/vendor" },
        });
      }
      return res.json({
        reply:
          "Kitchen Vendor Assistant can help you with:\n1. Live pending kitchen orders\n2. How to add a menu item & photo\n3. How to assign a delivery agent\n4. Low-stock inventory alerts\n5. Earnings, hours, branches & promos\n\nTap any quick button below!",
        quickAction: { label: "Open Order Queue", to: "/vendor" },
      });
    }

    // 3. DELIVERY AGENT
    if (role === "agent") {
      if (/(map|gps|route|navigate|direction|polyline|start delivery|google|location|lost)/i.test(msg)) {
        return res.json({
          reply:
            "How to navigate with the live GPS map:\n1. Open \"Active Deliveries\".\n2. Click \"Start Delivery\" on an assigned pickup.\n3. Tap Start on the route screen to track your moving GPS pin along the polyline with turn-by-turn directions (or open in Google Maps anytime).",
          quickAction: { label: "Open Active Deliveries", to: "/agent" },
        });
      }
      if (/(otp|verify|complete|proof|photo|handover|finish|code)/i.test(msg)) {
        return res.json({
          reply:
            "How to complete delivery safely:\n1. Reach the drop pin and hand over the parcel/meal.\n2. Ask the customer for the 4-digit OTP sent to their email.\n3. Capture a Proof-of-Delivery photo and click \"Verify OTP & Complete\".\n\nThe vendor is notified automatically once OTP matches!",
          quickAction: { label: "Open Active Deliveries", to: "/agent" },
        });
      }
      if (/(pickup|available|new order|accept|claim|unassigned|find)/i.test(msg)) {
        const [pRow] = await query(
          "SELECT COUNT(*) AS cnt FROM orders WHERE status = 'ready_for_pickup' AND agent_id IS NULL"
        );
        return res.json({
          reply: `There are currently ${pRow?.cnt || 0} unassigned pickup(s) ready for collection.\nOpen "Available Pickups" to accept a job and view shop/customer details.`,
          quickAction: { label: "View Available Pickups", to: "/agent/available" },
        });
      }
      if (/(active|my deliver|assigned|drop|where|current order)/i.test(msg)) {
        const activeRows = await query(
          `SELECT order_code, service_type, status, drop_location FROM orders
           WHERE agent_id = ? AND status NOT IN ('delivered', 'cancelled')
           ORDER BY created_at DESC LIMIT 3`,
          [userId]
        );
        if (activeRows.length === 0) {
          return res.json({
            reply: "You have no active deliveries right now. Check Available Pickups to claim your next order!",
            quickAction: { label: "View Available Pickups", to: "/agent/available" },
          });
        }
        const summary = activeRows
          .map((o) => `• ${o.order_code} (${o.service_type}) — ${o.status.replaceAll("_", " ")} → ${o.drop_location}`)
          .join("\n");
        return res.json({
          reply: `Your active deliveries (${activeRows.length}):\n${summary}`,
          quickAction: { label: `Navigate ${activeRows[0].order_code}`, to: `/agent/route/${activeRows[0].order_code}` },
        });
      }
      if (/(earning|income|history|completed|money|paid|salary|tip|kyc|document|shift|zone|batch|license|schedule|upload)/i.test(msg)) {
        const [eRow] = await query(
          "SELECT COUNT(*) AS done, COALESCE(SUM(delivery_fee), 0) AS earned FROM orders WHERE agent_id = ? AND status = 'delivered'",
          [userId]
        );
        const kycRows = await query(
          "SELECT status, COUNT(*) AS cnt FROM rider_kyc_documents WHERE user_id = ? GROUP BY status",
          [userId]
        );
        const kycSummary = kycRows.length
          ? kycRows.map((k) => `${k.cnt} ${k.status}`).join(", ")
          : "No KYC documents uploaded yet";
        const isKycAsk = /(kyc|document|shift|zone|batch|license|schedule|upload)/i.test(msg);
        return res.json({
          reply: isKycAsk
            ? `Rider KYC status: ${kycSummary}.\nYour Earnings: ₹${Number(eRow?.earned || 0).toFixed(2)} across ${eRow?.done || 0} completed delivery(ies).\n\nGo to \"KYC & Shifts\" to upload documents, switch active zones, set shift timings, or view optimized batches.`
            : `Your Earnings: ₹${Number(eRow?.earned || 0).toFixed(2)} across ${eRow?.done || 0} completed delivery(ies).\nRider KYC status: ${kycSummary}.`,
          quickAction: isKycAsk
            ? { label: "Open KYC & Shifts", to: "/agent/kyc" }
            : { label: "Open Earnings & History", to: "/agent/earnings" },
        });
      }
      return res.json({
        reply:
          "Delivery Partner Assistant can help you with:\n1. My active deliveries\n2. How to navigate with live GPS map\n3. How to verify OTP & complete delivery\n4. Available pickups right now\n5. Earnings, KYC documents & shifts",
        quickAction: { label: "Open Active Deliveries", to: "/agent" },
      });
    }

    // 4. ADMIN
    if (role === "admin") {
      if (/(approve|vendor|kitchen|print|rider|agent|user|block|unlock|lockout|sub-role)/i.test(msg)) {
        const [pendingRow] = await query(
          "SELECT COUNT(*) AS cnt FROM users WHERE role IN ('food_vendor','print_vendor','agent') AND is_approved = 0 AND deleted_at IS NULL"
        );
        return res.json({
          reply: `There are ${pendingRow?.cnt || 0} partner account(s) pending approval.\nGo to \"Users & Approvals\" to approve, block/unblock, or unlock accounts, and use \"Dispatch & KYC\" to verify rider documents.`,
          quickAction: { label: "Open Users & Approvals", to: "/admin/users" },
        });
      }
      if (/(ticket|support|dispute|complaint|refund|open)/i.test(msg)) {
        const [tRow] = await query(
          "SELECT COUNT(*) AS cnt FROM support_tickets WHERE status IN ('open', 'in_review')"
        );
        return res.json({
          reply: `There are currently ${tRow?.cnt || 0} open / in-review support ticket(s). Open Tickets to review photo proof, resolve disputes, or issue Wallet/Razorpay refunds.`,
          quickAction: { label: "Open Support Tickets", to: "/support" },
        });
      }
      if (/(assign|dispatch|monitor|route|track|all order)/i.test(msg)) {
        return res.json({
          reply: "Open \"All Orders\" to inspect every food, print, and courier order, or \"Dispatch & KYC\" to run auto-dispatch, batch routes, and review rider documents.",
          quickAction: { label: "Open Dispatch & KYC", to: "/admin/logistics" },
        });
      }
      if (/(analytic|chart|csv|excel|xlsx|export|campaign|promo|audit|log|payout|commission)/i.test(msg)) {
        return res.json({
          reply: "Open \"Analytics & Audit\" to view daily/weekly/monthly revenue charts, peak-hour & best-seller reports, export CSV/Excel sheets, approve vendor KYC/promos, manage payouts, and inspect admin audit logs.",
          quickAction: { label: "Open Analytics & Audit", to: "/admin/business" },
        });
      }
      if (/(setting|radius|hour|surge|fee|banner|coupon|dynamic|price)/i.test(msg)) {
        return res.json({
          reply: "Use \"Platform Settings\" to adjust delivery radius (km), operational hours, base/service fees, and dynamic surge pricing rules.",
          quickAction: { label: "Open Platform Settings", to: "/admin/settings" },
        });
      }
      const [oRow] = await query(
        "SELECT SUM(status NOT IN ('delivered','cancelled')) AS active, SUM(status = 'delivered') AS delivered, COALESCE(SUM(CASE WHEN status = 'delivered' THEN total_amount ELSE 0 END), 0) AS revenue FROM orders"
      );
      const [uRow] = await query(
        "SELECT COUNT(*) AS pending FROM users WHERE role IN ('food_vendor','print_vendor','agent') AND is_approved = 0 AND deleted_at IS NULL"
      );
      const [tRow] = await query("SELECT COUNT(*) AS cnt FROM support_tickets WHERE status IN ('open','in_review')");
      return res.json({
        reply: `Platform Overview:\n• Active orders: ${oRow?.active || 0}\n• Delivered orders: ${oRow?.delivered || 0} (₹${Number(oRow?.revenue || 0).toFixed(2)})\n• Pending partner approvals: ${uRow?.pending || 0}\n• Open support tickets: ${tRow?.cnt || 0}`,
        quickAction: { label: "Open Admin Overview", to: "/admin" },
      });
    }

    // 5. CUSTOMER (default)
    if (/(otp|code|pin|email|say|handover)/i.test(msg)) {
      return res.json({
        reply: "Your private 4-digit handover OTP is emailed directly to you (never displayed in the app for security). Simply read it aloud to the delivery agent after receiving your order!",
        quickAction: { label: "View My Orders", to: "/orders" },
      });
    }
    if (/(where|status|track|order|eta|late|arrive)/i.test(msg)) {
      const orders = await query(
        "SELECT order_code, service_type, status, estimated_minutes, drop_location FROM orders WHERE customer_id = ? ORDER BY created_at DESC LIMIT 3",
        [userId]
      );
      if (orders.length === 0) {
        return res.json({
          reply: "You haven't placed any orders yet! Browse Food, Parcels, or Printing to get started.",
          quickAction: { label: "Explore Storefront", to: "/dashboard" },
        });
      }
      const o = orders[0];
      return res.json({
        reply: `Your latest order ${o.order_code} (${o.service_type}) is currently "${o.status.replaceAll("_", " ")}" — estimated ~${o.estimated_minutes} min to ${o.drop_location}.`,
        quickAction: { label: `Track ${o.order_code}`, to: `/tracking/${o.order_code}` },
      });
    }
    if (/(wallet|balance|cashback|money|points|loyalty|reward|plus)/i.test(msg)) {
      const [u] = await query("SELECT wallet_balance, loyalty_points, membership_tier FROM users WHERE id = ? LIMIT 1", [userId]);
      return res.json({
        reply: `Your HyperDeliv Wallet balance is ₹${Number(u.wallet_balance || 0).toFixed(2)}, with ${u.loyalty_points || 0} loyalty points (= ₹${u.loyalty_points || 0}). Membership: ${u.membership_tier === "plus" ? "HyperDeliv Plus Active" : "Standard"}.`,
        quickAction: { label: "Open Wallet & Billing", to: "/wallet" },
      });
    }
    if (/(coupon|promo|offer|discount|code)/i.test(msg)) {
      const coupons = await query("SELECT code, title FROM coupons WHERE is_active = 1 LIMIT 4");
      const list = coupons.map((c) => `${c.code} (${c.title})`).join(", ");
      return res.json({
        reply: list ? `Active promo codes right now: ${list}. Apply them in your Unified Cart!` : "No promo codes active right now.",
        quickAction: { label: "View All Offers", to: "/rewards" },
      });
    }
    if (/(refund|damaged|wrong|missing|complaint|dispute|replace|return|exchange|ticket|help|support|human)/i.test(msg)) {
      return res.json({
        reply: "Paid Razorpay orders auto-refund on cancel (wallet/demo orders refund immediately to your Wallet). For damaged, wrong, or missing items, submit a complaint/replacement ticket with photo proof!",
        quickAction: { label: "Raise Support Ticket", to: "/support" },
      });
    }
    if (/(chat|message|contact|call|agent|vendor)/i.test(msg)) {
      return res.json({
        reply: "Open any active order in My Orders → Track Order to use real-time in-app Order Chat with your vendor & delivery agent, or tap masked calling for privacy.",
        quickAction: { label: "Open My Orders", to: "/orders" },
      });
    }

    const match = FAQS.find((f) => f.tags.some((t) => msg.includes(t)));
    if (match) {
      return res.json({ reply: `${match.q}\n${match.a}` });
    }

    return res.json({
      reply: "Hi! I can check your live order status, Wallet balance, Loyalty points, active coupons, delivery OTP info, or help you raise a dispute/replacement ticket. Tap a quick prompt below!",
      quickAction: { label: "Open Help Center", to: "/support" },
    });
  })
);

export default router;

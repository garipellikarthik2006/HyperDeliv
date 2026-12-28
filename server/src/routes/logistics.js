import { Router } from "express";
import multer from "multer";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { query } from "../db.js";
import { asyncHandler, requireAdminSubRole, requireAuth, requireRole } from "../middleware/auth.js";
import { SERVICE_ZONES, buildBatchSuggestions, optimizeStopSequence } from "../utils/dispatch.js";
import { createNotification, getEmailConfig, getSmsConfig, getWhatsAppConfig } from "../utils/notifications.js";
import { getPublicVapidKey } from "../utils/webPush.js";
import { emitOrderUpdate, getRealtimeStats } from "../realtime.js";
import { recordAuditLog } from "../utils/audit.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const KYC_UPLOADS_DIR = path.resolve(__dirname, "../../", process.env.UPLOAD_DIR || "uploads", "kyc");
fs.mkdirSync(KYC_UPLOADS_DIR, { recursive: true });

const ALLOWED_KYC_EXT = new Set([".png", ".jpg", ".jpeg", ".webp", ".pdf"]);

const kycStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, KYC_UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    const safeExt = ALLOWED_KYC_EXT.has(ext) ? ext : ".bin";
    cb(null, `kyc-${Date.now()}-${crypto.randomBytes(6).toString("hex")}${safeExt}`);
  },
});

const kycUpload = multer({
  storage: kycStorage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    if (!ALLOWED_KYC_EXT.has(ext)) {
      return cb(new Error("Only PNG, JPG, WEBP, or PDF files up to 5 MB are allowed for KYC"));
    }
    cb(null, true);
  },
});

const router = Router();
router.use(requireAuth);

router.get("/zones", (_req, res) => {
  res.json({ zones: SERVICE_ZONES });
});

router.get(
  "/status",
  asyncHandler(async (_req, res) => {
    const sms = getSmsConfig();
    const email = getEmailConfig();
    const wa = getWhatsAppConfig();
    const vapid = getPublicVapidKey();
    const hasExotel = Boolean(process.env.EXOTEL_SID && process.env.EXOTEL_TOKEN && process.env.EXOTEL_VIRTUAL_NUMBER);
    const hasTwilioVoice = Boolean(process.env.TWILIO_VOICE_NUMBER && process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN);

    return res.json({
      realtime: { websocket: true, path: "/ws", ...getRealtimeStats() },
      webPush: { enabled: true, ephemeralKeys: vapid.ephemeral },
      sms: { configured: sms.configured, provider: sms.provider || "none", emailFallbackConfigured: email.configured },
      whatsapp: { configured: wa.configured, provider: wa.provider || "none" },
      voiceRelay: { configured: hasExotel || hasTwilioVoice, provider: hasExotel ? "exotel" : hasTwilioVoice ? "twilio_voice" : "demo_virtual_relay" },
    });
  })
);

// --- Multi-Order Batching & Route Optimization ---
router.get(
  "/batches/suggestions",
  requireRole("admin", "food_vendor", "print_vendor", "agent"),
  asyncHandler(async (_req, res) => {
    const rows = await query(
      `SELECT id, order_code, vendor_id, service_type, status, batch_id,
              pickup_location, pickup_lat, pickup_lng, drop_location, drop_lat, drop_lng
       FROM orders
       WHERE status IN ('accepted', 'preparing', 'ready_for_pickup')
       ORDER BY created_at ASC
       LIMIT 100`
    );
    return res.json({ suggestions: buildBatchSuggestions(rows) });
  })
);

router.post(
  "/batches/create",
  requireRole("admin", "food_vendor", "print_vendor"),
  asyncHandler(async (req, res) => {
    const orderIds = Array.isArray(req.body.orderIds)
      ? [...new Set(req.body.orderIds.map(Number).filter((n) => Number.isInteger(n) && n > 0))]
      : [];
    const agentId = req.body.agentId ? Number(req.body.agentId) : null;
    if (orderIds.length < 2) {
      return res.status(400).json({ message: "Select at least 2 orders to create a delivery batch" });
    }

    const placeholders = orderIds.map(() => "?").join(",");
    const orders = await query(`SELECT * FROM orders WHERE id IN (${placeholders})`, orderIds);
    if (orders.length < 2) return res.status(400).json({ message: "Matching orders not found" });

    let startLat = 17.4325;
    let startLng = 78.4071;
    if (agentId) {
      const [ag] = await query(
        "SELECT id, full_name, current_lat, current_lng FROM users WHERE id = ? AND role = 'agent' AND is_approved = 1 AND is_active = 1 LIMIT 1",
        [agentId]
      );
      if (!ag) return res.status(400).json({ message: "Selected rider is invalid or unavailable" });
      if (ag.current_lat !== null && ag.current_lng !== null) {
        startLat = Number(ag.current_lat);
        startLng = Number(ag.current_lng);
      }
    }

    const opt = optimizeStopSequence(orders, startLat, startLng);
    const batchCode = `BCH-${crypto.randomInt(1000, 9999)}-${String(Date.now()).slice(-3)}`;

    await query(
      `INSERT INTO delivery_batches (batch_code, agent_id, status, stop_count, total_distance_km, saved_distance_km, route_order_json, created_by)
       VALUES (?, ?, 'active', ?, ?, ?, ?, ?)`,
      [
        batchCode,
        agentId,
        opt.orderedStops.length,
        opt.totalDistanceKm,
        opt.savedDistanceKm,
        JSON.stringify(opt.orderedStops),
        req.user.id,
      ]
    );

    for (const o of orders) {
      await query(
        "UPDATE orders SET batch_id = ?, agent_id = COALESCE(?, agent_id) WHERE id = ?",
        [batchCode, agentId, o.id]
      );
      await query(
        "INSERT INTO order_events (order_id, status, note, actor_id) VALUES (?, ?, ?, ?)",
        [o.id, o.status, `Grouped into optimized batch ${batchCode} (est. saved ${opt.savedDistanceKm} km)`, req.user.id]
      );
      emitOrderUpdate({ ...o, agent_id: agentId || o.agent_id }, "order_updated");
    }

    if (agentId) {
      await createNotification({
        recipientId: agentId,
        category: "batch_assigned",
        title: `Batch Assigned: ${batchCode} (${orders.length} orders)`,
        message: `Optimized ${opt.orderedStops.length}-stop route ready (${opt.totalDistanceKm} km total, saved ${opt.savedDistanceKm} km).`,
        url: "/agent",
      });
    }

    return res.status(201).json({
      batch: {
        batchCode,
        agentId,
        orderIds,
        stopCount: opt.orderedStops.length,
        totalDistanceKm: opt.totalDistanceKm,
        savedDistanceKm: opt.savedDistanceKm,
        orderedStops: opt.orderedStops,
      },
    });
  })
);

// --- Rider KYC Document Upload & Verification (PRIVATE authenticated access!) ---
router.post(
  "/kyc/upload",
  requireRole("agent"),
  (req, res, next) => {
    kycUpload.single("file")(req, res, (err) => {
      if (err) return res.status(400).json({ message: err.message || "Invalid KYC upload" });
      next();
    });
  },
  asyncHandler(async (req, res) => {
    const file = req.file;
    if (!file) return res.status(400).json({ message: "Please attach a document file" });
    const docType = ["driving_license", "aadhaar_masked", "vehicle_rc", "selfie"].includes(req.body.docType)
      ? req.body.docType
      : "driving_license";

    const ins = await query(
      `INSERT INTO rider_kyc_documents (user_id, doc_type, original_name, stored_name, mime_type, file_size, status)
       VALUES (?, ?, ?, ?, ?, ?, 'pending')`,
      [req.user.id, docType, file.originalname, file.filename, file.mimetype || "application/octet-stream", file.size]
    );

    await query("UPDATE users SET kyc_status = 'pending' WHERE id = ? AND kyc_status != 'verified'", [req.user.id]);
    return res.status(201).json({
      document: {
        id: ins.insertId,
        docType,
        originalName: file.originalname,
        status: "pending",
        createdAt: new Date().toISOString(),
      },
    });
  })
);

router.get(
  "/kyc/my",
  requireRole("agent"),
  asyncHandler(async (req, res) => {
    const rows = await query(
      "SELECT id, doc_type, original_name, mime_type, file_size, status, review_note, reviewed_at, created_at FROM rider_kyc_documents WHERE user_id = ? ORDER BY created_at DESC",
      [req.user.id]
    );
    return res.json({
      kycStatus: req.user.kyc_status || "not_submitted",
      documents: rows.map((d) => ({
        id: d.id,
        docType: d.doc_type,
        originalName: d.original_name,
        mimeType: d.mime_type,
        fileSize: Number(d.file_size),
        status: d.status,
        reviewNote: d.review_note || "",
        reviewedAt: d.reviewed_at,
        createdAt: d.created_at,
      })),
    });
  })
);

router.get(
  "/kyc/pending",
  requireRole("admin"),
  requireAdminSubRole("super_admin", "support"),
  asyncHandler(async (_req, res) => {
    const rows = await query(
      `SELECT d.*, u.full_name AS rider_name, u.email AS rider_email, u.vehicle_type, u.kyc_status AS rider_kyc_status
       FROM rider_kyc_documents d
       JOIN users u ON u.id = d.user_id
       ORDER BY FIELD(d.status, 'pending', 'rejected', 'verified'), d.created_at DESC
       LIMIT 100`
    );
    return res.json({
      documents: rows.map((d) => ({
        id: d.id,
        userId: d.user_id,
        riderName: d.rider_name,
        riderEmail: d.rider_email,
        vehicleType: d.vehicle_type || "",
        riderKycStatus: d.rider_kyc_status,
        docType: d.doc_type,
        originalName: d.original_name,
        mimeType: d.mime_type,
        fileSize: Number(d.file_size),
        status: d.status,
        reviewNote: d.review_note || "",
        createdAt: d.created_at,
      })),
    });
  })
);

router.get(
  "/kyc/file/:id",
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const rows = await query("SELECT * FROM rider_kyc_documents WHERE id = ? LIMIT 1", [id]);
    if (rows.length === 0) return res.status(404).json({ message: "KYC document not found" });
    const doc = rows[0];
    const isOwner = doc.user_id === req.user.id;
    const isAdmin = req.user.role === "admin";
    if (!isOwner && !isAdmin) {
      return res.status(403).json({ message: "Not authorized to access this private KYC document" });
    }
    const safeName = path.basename(doc.stored_name);
    const fullPath = path.resolve(KYC_UPLOADS_DIR, safeName);
    if (!fullPath.startsWith(KYC_UPLOADS_DIR) || !fs.existsSync(fullPath)) {
      return res.status(404).json({ message: "Document file missing on disk" });
    }
    res.setHeader("Content-Type", doc.mime_type || "application/octet-stream");
    res.setHeader("Content-Disposition", `inline; filename="${safeName}"`);
    return res.sendFile(fullPath);
  })
);

router.patch(
  "/kyc/:id/review",
  requireRole("admin"),
  requireAdminSubRole("super_admin", "support"),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const status = req.body.status === "verified" ? "verified" : "rejected";
    const reviewNote = String(req.body.reviewNote || "").trim().slice(0, 300);

    const rows = await query("SELECT * FROM rider_kyc_documents WHERE id = ? LIMIT 1", [id]);
    if (rows.length === 0) return res.status(404).json({ message: "KYC document not found" });
    const doc = rows[0];

    await query(
      "UPDATE rider_kyc_documents SET status = ?, review_note = ?, reviewed_by = ?, reviewed_at = NOW() WHERE id = ?",
      [status, reviewNote || null, req.user.id, id]
    );

    const userDocs = await query("SELECT status FROM rider_kyc_documents WHERE user_id = ?", [doc.user_id]);
    let overall = "pending";
    if (userDocs.some((d) => d.status === "rejected")) overall = "rejected";
    else if (userDocs.length > 0 && userDocs.every((d) => d.status === "verified")) overall = "verified";

    await query("UPDATE users SET kyc_status = ? WHERE id = ?", [overall, doc.user_id]);
    await createNotification({
      recipientId: doc.user_id,
      category: "kyc_review",
      title: `KYC Document ${status === "verified" ? "Approved" : "Rejected"}`,
      message: `Your ${doc.doc_type.replaceAll("_", " ")} was marked ${status}.${reviewNote ? ` Note: ${reviewNote}` : ""}`,
      url: "/agent/kyc",
    });

    await recordAuditLog(req, {
      action: "rider_kyc_reviewed",
      targetType: "rider_kyc",
      targetId: id,
      details: { riderId: doc.user_id, docType: doc.doc_type, status, overall },
    });

    return res.json({ status, overallKycStatus: overall });
  })
);

export default router;

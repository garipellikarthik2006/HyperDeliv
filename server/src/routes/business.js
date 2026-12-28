import { Router } from "express";
import multer from "multer";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import ExcelJS from "exceljs";
import { fileURLToPath } from "url";
import { query } from "../db.js";
import { asyncHandler, requireAdminSubRole, requireAuth, requireRole } from "../middleware/auth.js";
import { getSettingsMap, safeJsonParse } from "../utils/helpers.js";
import { createNotification } from "../utils/notifications.js";
import { recordAuditLog } from "../utils/audit.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const VENDOR_KYC_DIR = path.resolve(__dirname, "../../", process.env.UPLOAD_DIR || "uploads", "vendor_kyc");
fs.mkdirSync(VENDOR_KYC_DIR, { recursive: true });

const ALLOWED_EXT = new Set([".png", ".jpg", ".jpeg", ".webp", ".pdf"]);
const vkycStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, VENDOR_KYC_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    cb(null, `vkyc-${Date.now()}-${crypto.randomBytes(6).toString("hex")}${ALLOWED_EXT.has(ext) ? ext : ".bin"}`);
  },
});
const vkycUpload = multer({
  storage: vkycStorage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    if (!ALLOWED_EXT.has(ext)) return cb(new Error("Only PNG, JPG, WEBP, or PDF files up to 5 MB are allowed"));
    cb(null, true);
  },
});

const DEFAULT_HOURS = {
  Mon: { open: "09:00", close: "22:00", closed: false },
  Tue: { open: "09:00", close: "22:00", closed: false },
  Wed: { open: "09:00", close: "22:00", closed: false },
  Thu: { open: "09:00", close: "22:00", closed: false },
  Fri: { open: "09:00", close: "22:30", closed: false },
  Sat: { open: "09:00", close: "22:30", closed: false },
  Sun: { open: "10:00", close: "21:00", closed: false },
};

function computeStoreOpenNow(weeklyHours, holidays = []) {
  const tz = process.env.DISPLAY_TIMEZONE || "Asia/Kolkata";
  const now = new Date(new Date().toLocaleString("en-US", { timeZone: tz }));
  const isoDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const holiday = (holidays || []).find((h) => h?.date === isoDate);
  if (holiday) return { isOpenNow: false, reason: `Holiday: ${holiday.reason || "Closed today"}` };

  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const cfg = weeklyHours?.[days[now.getDay()]];
  if (!cfg || cfg.closed) return { isOpenNow: false, reason: "Closed today" };

  const mins = now.getHours() * 60 + now.getMinutes();
  const [oh, om] = String(cfg.open || "09:00").split(":").map(Number);
  const [ch, cm] = String(cfg.close || "22:00").split(":").map(Number);
  const openM = oh * 60 + om;
  const closeM = ch * 60 + cm;
  const open = mins >= openM && mins <= closeM;
  return { isOpenNow: open, reason: open ? `Open until ${cfg.close}` : `Opens at ${cfg.open}` };
}

async function computeAnalyticsData({ user, period = "daily" }) {
  const isAdmin = user.role === "admin";
  const isVendor = user.role === "food_vendor" || user.role === "print_vendor";
  const where = isAdmin ? "1=1" : isVendor ? "vendor_id = ?" : "agent_id = ?";
  const params = isAdmin ? [] : [user.id];

  const daysBack = period === "monthly" ? 180 : period === "weekly" ? 56 : 14;
  const rows = await query(
    `SELECT id, order_code, service_type, status, items_json, subtotal, delivery_fee, total_amount, created_at
     FROM orders
     WHERE ${where} AND status != 'cancelled' AND created_at >= DATE_SUB(NOW(), INTERVAL ? DAY)
     ORDER BY created_at ASC`,
    [...params, daysBack]
  );

  // Time-bucketed revenue & order series
  const buckets = new Map();
  const peakHours = Array.from({ length: 24 }, (_, hour) => ({ hour, label: `${String(hour).padStart(2, "0")}:00`, orders: 0, revenue: 0 }));
  const itemCounts = new Map();
  const byService = { food: 0, print: 0, courier: 0 };

  let totalRevenue = 0;
  let totalOrders = 0;
  let deliveredOrders = 0;

  for (const r of rows) {
    const dt = new Date(r.created_at);
    const ist = new Date(dt.toLocaleString("en-US", { timeZone: process.env.DISPLAY_TIMEZONE || "Asia/Kolkata" }));
    let key;
    if (period === "monthly") {
      key = `${ist.getFullYear()}-${String(ist.getMonth() + 1).padStart(2, "0")}`;
    } else if (period === "weekly") {
      const d = new Date(ist);
      d.setDate(d.getDate() - d.getDay());
      key = `Wk ${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}`;
    } else {
      key = `${String(ist.getMonth() + 1).padStart(2, "0")}/${String(ist.getDate()).padStart(2, "0")}`;
    }

    const amt = isAdmin ? Number(r.total_amount || 0) : Number(r.subtotal || 0);
    if (!buckets.has(key)) buckets.set(key, { label: key, orders: 0, revenue: 0 });
    const b = buckets.get(key);
    b.orders += 1;
    b.revenue = Number((b.revenue + amt).toFixed(2));

    const hr = ist.getHours();
    peakHours[hr].orders += 1;
    peakHours[hr].revenue = Number((peakHours[hr].revenue + amt).toFixed(2));

    byService[r.service_type] = (byService[r.service_type] || 0) + 1;
    totalRevenue += amt;
    totalOrders += 1;
    if (r.status === "delivered") deliveredOrders += 1;

    const items = safeJsonParse(r.items_json, null);
    if (r.service_type === "food" && Array.isArray(items)) {
      for (const line of items) {
        const name = String(line.baseName || line.name || "Dish");
        const qty = Number(line.quantity || 1);
        const rev = Number(line.price || 0) * qty;
        const cur = itemCounts.get(name) || { name, serviceType: "food", qty: 0, revenue: 0 };
        cur.qty += qty;
        cur.revenue = Number((cur.revenue + rev).toFixed(2));
        itemCounts.set(name, cur);
      }
    } else if (r.service_type === "print" && items) {
      const name = "Document Print Job";
      const cur = itemCounts.get(name) || { name, serviceType: "print", qty: 0, revenue: 0 };
      cur.qty += Number(items.copies || 1);
      cur.revenue = Number((cur.revenue + Number(r.subtotal || 0)).toFixed(2));
      itemCounts.set(name, cur);
    } else if (r.service_type === "courier" && items) {
      const name = `Courier (${items.parcelSize || "small"})`;
      const cur = itemCounts.get(name) || { name, serviceType: "courier", qty: 0, revenue: 0 };
      cur.qty += 1;
      cur.revenue = Number((cur.revenue + Number(r.subtotal || 0)).toFixed(2));
      itemCounts.set(name, cur);
    }
  }

  const bestSellers = [...itemCounts.values()].sort((a, b) => b.qty - a.qty || b.revenue - a.revenue).slice(0, 10);
  const topPeakHours = [...peakHours].sort((a, b) => b.orders - a.orders).filter((h) => h.orders > 0).slice(0, 5);

  return {
    period,
    totals: {
      orders: totalOrders,
      delivered: deliveredOrders,
      revenue: Number(totalRevenue.toFixed(2)),
      avgOrderValue: totalOrders > 0 ? Number((totalRevenue / totalOrders).toFixed(2)) : 0,
    },
    byService,
    series: [...buckets.values()],
    peakHours,
    topPeakHours,
    bestSellers,
    rawOrders: rows,
  };
}

const router = Router();

// Public routes for storefront badges & branch lookup
router.get(
  "/sponsored",
  asyncHandler(async (_req, res) => {
    const rows = await query(
      `SELECT c.id, c.vendor_id, c.title, c.campaign_type, c.discount_pct, c.banner_text,
              u.vendor_business_name, u.full_name
       FROM promo_campaigns c
       JOIN users u ON u.id = c.vendor_id
       WHERE c.status = 'active'
         AND (c.starts_at IS NULL OR c.starts_at <= NOW())
         AND (c.ends_at IS NULL OR c.ends_at >= NOW())
       ORDER BY c.campaign_type = 'sponsored' DESC, c.id DESC
       LIMIT 12`
    );
    return res.json({
      campaigns: rows.map((c) => ({
        id: c.id,
        vendorId: c.vendor_id,
        vendorName: c.vendor_business_name || c.full_name,
        title: c.title,
        campaignType: c.campaign_type,
        discountPct: Number(c.discount_pct || 0),
        bannerText: c.banner_text || "",
      })),
    });
  })
);

router.get(
  "/vendors/:vendorId/branches",
  asyncHandler(async (req, res) => {
    const rows = await query(
      "SELECT id, branch_name, address, zone, lat, lng, phone FROM store_branches WHERE vendor_id = ? AND is_active = 1 ORDER BY id ASC",
      [Number(req.params.vendorId)]
    );
    return res.json({
      branches: rows.map((b) => ({
        id: b.id,
        branchName: b.branch_name,
        address: b.address,
        zone: b.zone || "",
        lat: b.lat !== null ? Number(b.lat) : null,
        lng: b.lng !== null ? Number(b.lng) : null,
        phone: b.phone || "",
      })),
    });
  })
);

router.use(requireAuth);

// --- 1 & 2. Analytics Charts, Peak Hours & Best Sellers ---
router.get(
  "/analytics",
  requireRole("admin", "food_vendor", "print_vendor", "agent"),
  asyncHandler(async (req, res) => {
    const period = ["daily", "weekly", "monthly"].includes(req.query.period) ? req.query.period : "daily";
    const data = await computeAnalyticsData({ user: req.user, period });
    const { rawOrders, ...clean } = data;
    return res.json(clean);
  })
);

// --- 3. CSV / Real Excel (.xlsx) Report Export ---
router.get(
  "/reports/export",
  requireRole("admin", "food_vendor", "print_vendor", "agent"),
  asyncHandler(async (req, res) => {
    const format = req.query.format === "xlsx" ? "xlsx" : "csv";
    const period = ["daily", "weekly", "monthly"].includes(req.query.period) ? req.query.period : "monthly";
    const data = await computeAnalyticsData({ user: req.user, period });

    if (format === "csv") {
      const esc = (v) => `"${String(v ?? "").replaceAll('"', '""')}"`;
      const lines = [
        ["Order Code", "Service", "Status", "Subtotal (INR)", "Delivery Fee", "Total (INR)", "Created At"].map(esc).join(","),
        ...data.rawOrders.map((r) =>
          [r.order_code, r.service_type, r.status, Number(r.subtotal).toFixed(2), Number(r.delivery_fee).toFixed(2), Number(r.total_amount).toFixed(2), new Date(r.created_at).toISOString()].map(esc).join(",")
        ),
      ];
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="hyperdeliv-report-${period}.csv"`);
      return res.send("\uFEFF" + lines.join("\n"));
    }

    const wb = new ExcelJS.Workbook();
    wb.creator = "HyperDeliv";
    const sumSheet = wb.addWorksheet("Summary");
    sumSheet.addRow(["Metric", "Value"]);
    sumSheet.getRow(1).font = { bold: true };
    sumSheet.addRow(["Period", period]);
    sumSheet.addRow(["Total Orders", data.totals.orders]);
    sumSheet.addRow(["Delivered Orders", data.totals.delivered]);
    sumSheet.addRow(["Total Revenue (INR)", data.totals.revenue]);
    sumSheet.addRow(["Avg Order Value (INR)", data.totals.avgOrderValue]);

    const ordSheet = wb.addWorksheet("Orders");
    ordSheet.addRow(["Order Code", "Service", "Status", "Subtotal", "Delivery Fee", "Total", "Created At"]);
    ordSheet.getRow(1).font = { bold: true };
    for (const r of data.rawOrders) {
      ordSheet.addRow([r.order_code, r.service_type, r.status, Number(r.subtotal), Number(r.delivery_fee), Number(r.total_amount), new Date(r.created_at).toISOString()]);
    }

    const bestSheet = wb.addWorksheet("Best Sellers");
    bestSheet.addRow(["Item", "Service", "Qty Sold", "Revenue (INR)"]);
    bestSheet.getRow(1).font = { bold: true };
    for (const item of data.bestSellers) {
      bestSheet.addRow([item.name, item.serviceType, item.qty, item.revenue]);
    }

    const peakSheet = wb.addWorksheet("Peak Hours");
    peakSheet.addRow(["Hour (IST)", "Orders", "Revenue (INR)"]);
    peakSheet.getRow(1).font = { bold: true };
    for (const h of data.peakHours) {
      peakSheet.addRow([h.label, h.orders, h.revenue]);
    }

    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="hyperdeliv-report-${period}.xlsx"`);
    await wb.xlsx.write(res);
    return res.end();
  })
);

// --- 4. Commission & Automated Bank Payouts (Razorpay Route / Free Demo Ledger) ---
router.get(
  "/payout-account",
  requireRole("food_vendor", "print_vendor", "agent"),
  asyncHandler(async (req, res) => {
    const [row] = await query("SELECT * FROM payout_accounts WHERE user_id = ? LIMIT 1", [req.user.id]);
    return res.json({
      account: row
        ? {
            accountHolder: row.account_holder,
            bankName: row.bank_name,
            accountLast4: row.account_last4,
            ifsc: row.ifsc,
            upiId: row.upi_id || "",
            razorpayAccountId: row.razorpay_account_id || "",
            isVerified: Boolean(row.is_verified),
          }
        : null,
    });
  })
);

router.post(
  "/payout-account",
  requireRole("food_vendor", "print_vendor", "agent"),
  asyncHandler(async (req, res) => {
    const holder = String(req.body.accountHolder || "").trim().slice(0, 120);
    const bankName = String(req.body.bankName || "").trim().slice(0, 120);
    const rawAcct = String(req.body.accountNumber || "").replace(/\D/g, "");
    const ifsc = String(req.body.ifsc || "").trim().toUpperCase().slice(0, 20);
    const upiId = String(req.body.upiId || "").trim().slice(0, 120) || null;
    if (!holder || !bankName || rawAcct.length < 4 || !ifsc) {
      return res.status(400).json({ message: "Account holder, bank name, last 4+ digits of account number, and IFSC are required" });
    }
    const last4 = rawAcct.slice(-4);
    await query(
      `INSERT INTO payout_accounts (user_id, account_holder, bank_name, account_last4, ifsc, upi_id, is_verified)
       VALUES (?, ?, ?, ?, ?, ?, 1)
       ON DUPLICATE KEY UPDATE account_holder = VALUES(account_holder), bank_name = VALUES(bank_name), account_last4 = VALUES(account_last4), ifsc = VALUES(ifsc), upi_id = VALUES(upi_id)`,
      [req.user.id, holder, bankName, last4, ifsc, upiId]
    );
    return res.json({ account: { accountHolder: holder, bankName, accountLast4: last4, ifsc, upiId: upiId || "", isVerified: true } });
  })
);

router.get(
  "/payouts",
  requireRole("admin", "food_vendor", "print_vendor", "agent"),
  asyncHandler(async (req, res) => {
    const isAdmin = req.user.role === "admin";
    const rows = await query(
      `SELECT p.*, u.full_name, u.vendor_business_name
       FROM payouts p
       JOIN users u ON u.id = p.user_id
       ${isAdmin ? "" : "WHERE p.user_id = ?"}
       ORDER BY p.created_at DESC
       LIMIT 100`,
      isAdmin ? [] : [req.user.id]
    );

    // Compute pending settlement balances from delivered orders minus already-paid gross
    const partners = isAdmin
      ? await query("SELECT id, full_name, vendor_business_name, role FROM users WHERE role IN ('food_vendor','print_vendor','agent') AND is_approved = 1 AND deleted_at IS NULL")
      : [req.user];

    const settingsRows = await query("SELECT setting_key, setting_value FROM platform_settings WHERE setting_key LIKE '%commission_pct'");
    const commMap = Object.fromEntries(settingsRows.map((s) => [s.setting_key, Number(s.setting_value)]));

    const pendingBalances = [];
    for (const p of partners) {
      const col = p.role === "agent" ? "agent_id" : "vendor_id";
      const [ordSum] = await query(
        `SELECT COALESCE(SUM(CASE WHEN ? = 'agent' THEN delivery_fee + COALESCE(tip_amount,0) ELSE subtotal END), 0) AS gross
         FROM orders WHERE ${col} = ? AND status = 'delivered'`,
        [p.role, p.id]
      );
      const [paidSum] = await query("SELECT COALESCE(SUM(gross_amount), 0) AS paid FROM payouts WHERE user_id = ? AND status = 'processed'", [p.id]);
      const gross = Number(Math.max(0, Number(ordSum.gross || 0) - Number(paidSum.paid || 0)).toFixed(2));
      const commPct = p.role === "agent" ? 0 : p.role === "print_vendor" ? (commMap.print_commission_pct ?? 10) : (commMap.food_commission_pct ?? 15);
      const commAmt = Number((gross * (commPct / 100)).toFixed(2));
      pendingBalances.push({
        userId: p.id,
        name: p.vendor_business_name || p.full_name,
        role: p.role,
        grossPending: gross,
        commissionPct: commPct,
        commissionAmount: commAmt,
        netPayable: Number((gross - commAmt).toFixed(2)),
      });
    }

    return res.json({
      commissions: {
        foodPct: commMap.food_commission_pct ?? 15,
        printPct: commMap.print_commission_pct ?? 10,
      },
      pendingBalances,
      payouts: rows.map((r) => ({
        id: r.id,
        payoutCode: r.payout_code,
        userId: r.user_id,
        recipientName: r.vendor_business_name || r.full_name,
        role: r.role,
        periodLabel: r.period_label,
        grossAmount: Number(r.gross_amount),
        commissionPct: Number(r.commission_pct),
        commissionAmount: Number(r.commission_amount),
        netAmount: Number(r.net_amount),
        provider: r.provider,
        providerRef: r.provider_ref || "",
        status: r.status,
        createdAt: r.created_at,
      })),
    });
  })
);

router.post(
  "/payouts/run",
  requireRole("admin"),
  requireAdminSubRole("super_admin", "finance"),
  asyncHandler(async (req, res) => {
    const userId = Number(req.body.userId);
    const [target] = await query("SELECT * FROM users WHERE id = ? AND role IN ('food_vendor','print_vendor','agent') LIMIT 1", [userId]);
    if (!target) return res.status(404).json({ message: "Partner not found" });

    const col = target.role === "agent" ? "agent_id" : "vendor_id";
    const [ordSum] = await query(
      `SELECT COALESCE(SUM(CASE WHEN ? = 'agent' THEN delivery_fee + COALESCE(tip_amount,0) ELSE subtotal END), 0) AS gross
       FROM orders WHERE ${col} = ? AND status = 'delivered'`,
      [target.role, userId]
    );
    const [paidSum] = await query("SELECT COALESCE(SUM(gross_amount), 0) AS paid FROM payouts WHERE user_id = ? AND status = 'processed'", [userId]);
    const gross = Number(Math.max(0, Number(ordSum.gross || 0) - Number(paidSum.paid || 0)).toFixed(2));
    if (gross < 1) return res.status(400).json({ message: "No unsettled delivered earnings available to pay out" });

    const settingsRows = await query("SELECT setting_key, setting_value FROM platform_settings WHERE setting_key LIKE '%commission_pct'");
    const commMap = Object.fromEntries(settingsRows.map((s) => [s.setting_key, Number(s.setting_value)]));
    const commPct = target.role === "agent" ? 0 : target.role === "print_vendor" ? (commMap.print_commission_pct ?? 10) : (commMap.food_commission_pct ?? 15);
    const commAmt = Number((gross * (commPct / 100)).toFixed(2));
    const netAmt = Number((gross - commAmt).toFixed(2));

    const payoutCode = `PO-${crypto.randomInt(10000, 99999)}-${String(Date.now()).slice(-3)}`;
    const provider = process.env.RAZORPAY_ROUTE_ENABLED === "true" ? "razorpay_route" : "demo_ledger";
    const providerRef = `${provider === "razorpay_route" ? "trf" : "demo_po"}_${Date.now()}`;
    const periodLabel = new Date().toLocaleDateString("en-IN", { month: "short", year: "numeric" });

    await query(
      `INSERT INTO payouts (payout_code, user_id, role, period_label, gross_amount, commission_pct, commission_amount, net_amount, provider, provider_ref, status, processed_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'processed', ?)`,
      [payoutCode, userId, target.role, periodLabel, gross, commPct, commAmt, netAmt, provider, providerRef, req.user.id]
    );

    await createNotification({
      recipientId: userId,
      category: "payout_processed",
      title: `Payout Settled: ₹${netAmt.toFixed(2)}`,
      message: `${payoutCode} processed (${periodLabel}) — Gross ₹${gross.toFixed(2)}, Commission ${commPct}% (−₹${commAmt.toFixed(2)}). Ref: ${providerRef}.`,
      url: target.role === "agent" ? "/agent/earnings" : "/vendor/earnings",
    });

    await recordAuditLog(req, {
      action: "payout_processed",
      targetType: "user",
      targetId: userId,
      details: { payoutCode, gross, commPct, netAmt, provider },
    });

    return res.status(201).json({ payoutCode, grossAmount: gross, commissionPct: commPct, commissionAmount: commAmt, netAmount: netAmt, provider, providerRef });
  })
);

// --- 6. Store Opening Hours & Holiday Calendar ---
router.get(
  "/schedule",
  requireRole("food_vendor", "print_vendor"),
  asyncHandler(async (req, res) => {
    const [row] = await query("SELECT * FROM store_schedules WHERE user_id = ? LIMIT 1", [req.user.id]);
    const weeklyHours = row ? safeJsonParse(row.weekly_hours_json, DEFAULT_HOURS) : DEFAULT_HOURS;
    const holidays = row ? safeJsonParse(row.holidays_json, []) || [] : [];
    return res.json({ weeklyHours, holidays, ...computeStoreOpenNow(weeklyHours, holidays) });
  })
);

router.put(
  "/schedule",
  requireRole("food_vendor", "print_vendor"),
  asyncHandler(async (req, res) => {
    const weeklyHours = req.body.weeklyHours && typeof req.body.weeklyHours === "object" ? req.body.weeklyHours : DEFAULT_HOURS;
    const holidays = Array.isArray(req.body.holidays)
      ? req.body.holidays
          .filter((h) => h?.date && /^\d{4}-\d{2}-\d{2}$/.test(String(h.date)))
          .map((h) => ({ date: String(h.date), reason: String(h.reason || "Holiday").slice(0, 80) }))
          .slice(0, 50)
      : [];

    await query(
      `INSERT INTO store_schedules (user_id, weekly_hours_json, holidays_json)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE weekly_hours_json = VALUES(weekly_hours_json), holidays_json = VALUES(holidays_json)`,
      [req.user.id, JSON.stringify(weeklyHours), JSON.stringify(holidays)]
    );
    return res.json({ weeklyHours, holidays, ...computeStoreOpenNow(weeklyHours, holidays) });
  })
);

// --- 7. Multi-Branch Store Support ---
router.get(
  "/branches",
  requireRole("food_vendor", "print_vendor", "admin"),
  asyncHandler(async (req, res) => {
    const isAdmin = req.user.role === "admin";
    const rows = await query(
      `SELECT b.*, u.vendor_business_name, u.full_name
       FROM store_branches b JOIN users u ON u.id = b.vendor_id
       ${isAdmin ? "" : "WHERE b.vendor_id = ?"}
       ORDER BY b.created_at DESC`,
      isAdmin ? [] : [req.user.id]
    );
    return res.json({
      branches: rows.map((b) => ({
        id: b.id,
        vendorId: b.vendor_id,
        vendorName: b.vendor_business_name || b.full_name,
        branchName: b.branch_name,
        address: b.address,
        zone: b.zone || "",
        lat: b.lat !== null ? Number(b.lat) : null,
        lng: b.lng !== null ? Number(b.lng) : null,
        phone: b.phone || "",
        isActive: Boolean(b.is_active),
      })),
    });
  })
);

router.post(
  "/branches",
  requireRole("food_vendor", "print_vendor"),
  asyncHandler(async (req, res) => {
    const branchName = String(req.body.branchName || "").trim().slice(0, 120);
    const address = String(req.body.address || "").trim().slice(0, 255);
    const zone = String(req.body.zone || "Central Hub").trim().slice(0, 80);
    const phone = String(req.body.phone || "").trim().slice(0, 30) || null;
    if (!branchName || !address) return res.status(400).json({ message: "Branch name and address are required" });

    const ins = await query(
      "INSERT INTO store_branches (vendor_id, branch_name, address, zone, phone, is_active) VALUES (?, ?, ?, ?, ?, 1)",
      [req.user.id, branchName, address, zone, phone]
    );
    return res.status(201).json({ branch: { id: ins.insertId, branchName, address, zone, phone: phone || "", isActive: true } });
  })
);

router.patch(
  "/branches/:id",
  requireRole("food_vendor", "print_vendor", "admin"),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const isActive = req.body.isActive !== undefined ? (req.body.isActive ? 1 : 0) : 1;
    const where = req.user.role === "admin" ? "id = ?" : "id = ? AND vendor_id = ?";
    await query(`UPDATE store_branches SET is_active = ? WHERE ${where}`, req.user.role === "admin" ? [isActive, id] : [isActive, id, req.user.id]);
    return res.json({ ok: true });
  })
);

router.delete(
  "/branches/:id",
  requireRole("food_vendor", "print_vendor", "admin"),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const where = req.user.role === "admin" ? "id = ?" : "id = ? AND vendor_id = ?";
    await query(`DELETE FROM store_branches WHERE ${where}`, req.user.role === "admin" ? [id] : [id, req.user.id]);
    return res.json({ ok: true });
  })
);

// --- 8. Promotional Campaigns & Sponsored Listings ---
router.get(
  "/campaigns",
  requireRole("food_vendor", "print_vendor", "admin"),
  asyncHandler(async (req, res) => {
    const isAdmin = req.user.role === "admin";
    const rows = await query(
      `SELECT c.*, u.vendor_business_name, u.full_name
       FROM promo_campaigns c JOIN users u ON u.id = c.vendor_id
       ${isAdmin ? "" : "WHERE c.vendor_id = ?"}
       ORDER BY c.created_at DESC`,
      isAdmin ? [] : [req.user.id]
    );
    return res.json({
      campaigns: rows.map((c) => ({
        id: c.id,
        vendorId: c.vendor_id,
        vendorName: c.vendor_business_name || c.full_name,
        title: c.title,
        campaignType: c.campaign_type,
        discountPct: Number(c.discount_pct || 0),
        bannerText: c.banner_text || "",
        budget: Number(c.budget || 0),
        status: c.status,
        impressions: Number(c.impressions || 0),
        clicks: Number(c.clicks || 0),
        createdAt: c.created_at,
      })),
    });
  })
);

router.post(
  "/campaigns",
  requireRole("food_vendor", "print_vendor"),
  asyncHandler(async (req, res) => {
    const title = String(req.body.title || "").trim().slice(0, 140);
    const campaignType = ["discount", "bogo", "sponsored", "flash"].includes(req.body.campaignType) ? req.body.campaignType : "discount";
    const discountPct = Math.max(0, Math.min(80, Math.round(Number(req.body.discountPct || 0))));
    const bannerText = String(req.body.bannerText || "").trim().slice(0, 240);
    const budget = Math.max(0, Number(req.body.budget || 0));
    if (!title) return res.status(400).json({ message: "Campaign title is required" });

    const ins = await query(
      "INSERT INTO promo_campaigns (vendor_id, title, campaign_type, discount_pct, banner_text, budget, status) VALUES (?, ?, ?, ?, ?, ?, 'pending')",
      [req.user.id, title, campaignType, discountPct, bannerText || null, budget]
    );
    return res.status(201).json({ campaign: { id: ins.insertId, title, campaignType, discountPct, bannerText, budget, status: "pending" } });
  })
);

router.patch(
  "/campaigns/:id",
  requireRole("food_vendor", "print_vendor", "admin"),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const isAdmin = req.user.role === "admin";
    const allowedStatuses = isAdmin ? ["pending", "active", "paused", "ended"] : ["paused", "ended"];
    const nextStatus = String(req.body.status || "");
    if (!allowedStatuses.includes(nextStatus)) {
      return res.status(403).json({ message: isAdmin ? "Invalid campaign status" : "Only admins can approve/activate campaigns" });
    }
    const where = isAdmin ? "id = ?" : "id = ? AND vendor_id = ?";
    await query(`UPDATE promo_campaigns SET status = ? WHERE ${where}`, isAdmin ? [nextStatus, id] : [nextStatus, id, req.user.id]);
    if (isAdmin) {
      await recordAuditLog(req, { action: "campaign_status_updated", targetType: "campaign", targetId: id, details: { status: nextStatus } });
    }
    return res.json({ status: nextStatus });
  })
);

// --- 9. Vendor Onboarding KYC Upload & Verification (PRIVATE files!) ---
router.post(
  "/vendor-kyc/upload",
  requireRole("food_vendor", "print_vendor"),
  (req, res, next) => {
    vkycUpload.single("file")(req, res, (err) => {
      if (err) return res.status(400).json({ message: err.message || "Invalid vendor KYC upload" });
      next();
    });
  },
  asyncHandler(async (req, res) => {
    const file = req.file;
    if (!file) return res.status(400).json({ message: "Please attach a document file" });
    const docType = ["fssai_license", "gst_certificate", "shop_photo", "owner_id"].includes(req.body.docType) ? req.body.docType : "fssai_license";
    const ins = await query(
      "INSERT INTO vendor_kyc_documents (user_id, doc_type, original_name, stored_name, mime_type, file_size, status) VALUES (?, ?, ?, ?, ?, ?, 'pending')",
      [req.user.id, docType, file.originalname, file.filename, file.mimetype || "application/octet-stream", file.size]
    );
    await query("UPDATE users SET vendor_kyc_status = 'pending' WHERE id = ? AND vendor_kyc_status != 'verified'", [req.user.id]);
    return res.status(201).json({ document: { id: ins.insertId, docType, originalName: file.originalname, status: "pending" } });
  })
);

router.get(
  "/vendor-kyc/my",
  requireRole("food_vendor", "print_vendor"),
  asyncHandler(async (req, res) => {
    const rows = await query(
      "SELECT id, doc_type, original_name, mime_type, file_size, status, review_note, reviewed_at, created_at FROM vendor_kyc_documents WHERE user_id = ? ORDER BY created_at DESC",
      [req.user.id]
    );
    return res.json({
      vendorKycStatus: req.user.vendor_kyc_status || "not_submitted",
      documents: rows.map((d) => ({
        id: d.id, docType: d.doc_type, originalName: d.original_name, status: d.status, reviewNote: d.review_note || "", createdAt: d.created_at,
      })),
    });
  })
);

router.get(
  "/vendor-kyc/pending",
  requireRole("admin"),
  requireAdminSubRole("super_admin", "support"),
  asyncHandler(async (_req, res) => {
    const rows = await query(
      `SELECT d.*, u.full_name, u.vendor_business_name, u.email, u.role
       FROM vendor_kyc_documents d JOIN users u ON u.id = d.user_id
       ORDER BY FIELD(d.status, 'pending', 'rejected', 'verified'), d.created_at DESC LIMIT 100`
    );
    return res.json({
      documents: rows.map((d) => ({
        id: d.id, userId: d.user_id, vendorName: d.vendor_business_name || d.full_name, email: d.email,
        role: d.role, docType: d.doc_type, originalName: d.original_name, status: d.status, reviewNote: d.review_note || "", createdAt: d.created_at,
      })),
    });
  })
);

router.get(
  "/vendor-kyc/file/:id",
  asyncHandler(async (req, res) => {
    const [doc] = await query("SELECT * FROM vendor_kyc_documents WHERE id = ? LIMIT 1", [Number(req.params.id)]);
    if (!doc) return res.status(404).json({ message: "Vendor KYC document not found" });
    if (doc.user_id !== req.user.id && req.user.role !== "admin") {
      return res.status(403).json({ message: "Not authorized to access this private vendor KYC file" });
    }
    const safeName = path.basename(doc.stored_name);
    const fullPath = path.resolve(VENDOR_KYC_DIR, safeName);
    if (!fullPath.startsWith(VENDOR_KYC_DIR) || !fs.existsSync(fullPath)) return res.status(404).json({ message: "File missing" });
    res.setHeader("Content-Type", doc.mime_type || "application/octet-stream");
    res.setHeader("Content-Disposition", `inline; filename="${safeName}"`);
    return res.sendFile(fullPath);
  })
);

router.patch(
  "/vendor-kyc/:id/review",
  requireRole("admin"),
  requireAdminSubRole("super_admin", "support"),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const status = req.body.status === "verified" ? "verified" : "rejected";
    const reviewNote = String(req.body.reviewNote || "").trim().slice(0, 300);
    const [doc] = await query("SELECT * FROM vendor_kyc_documents WHERE id = ? LIMIT 1", [id]);
    if (!doc) return res.status(404).json({ message: "Vendor KYC document not found" });

    await query("UPDATE vendor_kyc_documents SET status = ?, review_note = ?, reviewed_by = ?, reviewed_at = NOW() WHERE id = ?", [status, reviewNote || null, req.user.id, id]);
    const all = await query("SELECT status FROM vendor_kyc_documents WHERE user_id = ?", [doc.user_id]);
    const overall = all.some((d) => d.status === "rejected") ? "rejected" : all.every((d) => d.status === "verified") ? "verified" : "pending";
    await query("UPDATE users SET vendor_kyc_status = ? WHERE id = ?", [overall, doc.user_id]);

    await createNotification({
      recipientId: doc.user_id,
      category: "vendor_kyc_review",
      title: `Store KYC ${status === "verified" ? "Approved" : "Rejected"}`,
      message: `Your ${doc.doc_type.replaceAll("_", " ")} was marked ${status}.${reviewNote ? ` Note: ${reviewNote}` : ""}`,
      url: "/vendor/business",
    });

    await recordAuditLog(req, {
      action: "vendor_kyc_reviewed",
      targetType: "vendor_kyc",
      targetId: id,
      details: { vendorId: doc.user_id, docType: doc.doc_type, status, overall },
    });

    return res.json({ status, overallVendorKycStatus: overall });
  })
);

// --- 10. Admin Audit Log Viewer ---
router.get(
  "/audit-logs",
  requireRole("admin"),
  asyncHandler(async (req, res) => {
    const action = req.query.action ? String(req.query.action).trim() : "";
    const limit = Math.min(200, Math.max(10, Math.floor(Number(req.query.limit || 80)) || 80));
    const rows = await query(
      `SELECT * FROM admin_audit_logs
       ${action ? "WHERE action LIKE ?" : ""}
       ORDER BY created_at DESC, id DESC
       LIMIT ${limit}`,
      action ? [`%${action}%`] : []
    );
    return res.json({
      logs: rows.map((l) => ({
        id: l.id,
        actorId: l.actor_id,
        actorName: l.actor_name,
        actorRole: l.actor_role,
        action: l.action,
        targetType: l.target_type || "",
        targetId: l.target_id || "",
        details: safeJsonParse(l.details_json, null),
        ipAddress: l.ip_address || "",
        createdAt: l.created_at,
      })),
    });
  })
);

export default router;

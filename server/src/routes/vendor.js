import { Router } from "express";
import { query } from "../db.js";
import { asyncHandler, requireAuth, requireRole } from "../middleware/auth.js";
import { safeJsonParse } from "../utils/helpers.js";

const router = Router();
router.use(requireAuth);

function sanitizeVariants(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((v) => ({
      name: String(v?.name || "").trim().slice(0, 60),
      priceDelta: Number.isFinite(Number(v?.priceDelta)) ? Math.max(0, Number(v.priceDelta)) : 0,
    }))
    .filter((v) => v.name)
    .slice(0, 10);
}

function sanitizeAddons(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((a) => ({
      name: String(a?.name || "").trim().slice(0, 60),
      price: Number.isFinite(Number(a?.price)) ? Math.max(0, Number(a.price)) : 0,
    }))
    .filter((a) => a.name)
    .slice(0, 15);
}

function mapMenuItem(item) {
  return {
    id: item.id,
    vendorId: item.vendor_id,
    name: item.name,
    description: item.description || "",
    category: item.category,
    price: Number(item.price),
    isVeg: Boolean(item.is_veg),
    isAvailable: Boolean(item.is_available),
    stockQty: item.stock_qty !== null && item.stock_qty !== undefined ? Number(item.stock_qty) : null,
    lowStockThreshold: Number(item.low_stock_threshold ?? 5),
    isLowStock: item.stock_qty !== null && item.stock_qty !== undefined && Number(item.stock_qty) <= Number(item.low_stock_threshold ?? 5),
    imageUrl: item.image_url || "",
    variants: safeJsonParse(item.variants_json, []) || [],
    addons: safeJsonParse(item.addons_json, []) || [],
    createdAt: item.created_at,
  };
}

function sanitizeImageUrl(url) {
  if (!url) return null;
  const trimmed = String(url).trim().slice(0, 500);
  if (!trimmed) return null;
  if (/^\/api\/uploads\/menu\/dish-[0-9]+-[a-f0-9]+\.(png|jpg|jpeg|webp)$/i.test(trimmed)) {
    return trimmed;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

router.get(
  "/menu",
  requireRole("food_vendor"),
  asyncHandler(async (req, res) => {
    const rows = await query(
      "SELECT * FROM menu_items WHERE vendor_id = ? ORDER BY category ASC, name ASC",
      [req.user.id]
    );
    return res.json({ items: rows.map(mapMenuItem) });
  })
);

router.post(
  "/menu",
  requireRole("food_vendor"),
  asyncHandler(async (req, res) => {
    const name = String(req.body.name || "").trim();
    const description = String(req.body.description || "").trim();
    const category = String(req.body.category || "Meals").trim();
    const price = Number(req.body.price);
    const isVeg = req.body.isVeg === false ? 0 : 1;
    const isAvailable = req.body.isAvailable === false ? 0 : 1;
    const stockQty =
      req.body.stockQty !== undefined && req.body.stockQty !== "" && req.body.stockQty !== null
        ? Math.max(0, Math.floor(Number(req.body.stockQty)))
        : null;
    const lowStockThreshold =
      req.body.lowStockThreshold !== undefined && Number.isFinite(Number(req.body.lowStockThreshold))
        ? Math.max(1, Math.floor(Number(req.body.lowStockThreshold)))
        : 5;
    const imageUrl = sanitizeImageUrl(req.body.imageUrl);
    const variants = sanitizeVariants(req.body.variants);
    const addons = sanitizeAddons(req.body.addons);

    if (!name || !Number.isFinite(price) || price <= 0) {
      return res.status(400).json({ message: "Item name and a positive price are required" });
    }

    const result = await query(
      `INSERT INTO menu_items (vendor_id, name, description, category, price, is_veg, is_available, stock_qty, low_stock_threshold, image_url, variants_json, addons_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        req.user.id,
        name,
        description || null,
        category || "Meals",
        price,
        isVeg,
        isAvailable,
        stockQty,
        lowStockThreshold,
        imageUrl,
        variants.length > 0 ? JSON.stringify(variants) : null,
        addons.length > 0 ? JSON.stringify(addons) : null,
      ]
    );

    const rows = await query("SELECT * FROM menu_items WHERE id = ? LIMIT 1", [result.insertId]);
    return res.status(201).json({ item: mapMenuItem(rows[0]) });
  })
);

router.patch(
  "/menu/:id",
  requireRole("food_vendor"),
  asyncHandler(async (req, res) => {
    const itemId = Number(req.params.id);
    const existing = await query(
      "SELECT * FROM menu_items WHERE id = ? AND vendor_id = ? LIMIT 1",
      [itemId, req.user.id]
    );
    if (existing.length === 0) {
      return res.status(404).json({ message: "Menu item not found" });
    }

    const row = existing[0];
    const name = req.body.name !== undefined ? String(req.body.name).trim() : row.name;
    const description =
      req.body.description !== undefined ? String(req.body.description).trim() : row.description;
    const category = req.body.category !== undefined ? String(req.body.category).trim() : row.category;
    const price = req.body.price !== undefined ? Number(req.body.price) : Number(row.price);
    const isVeg = req.body.isVeg !== undefined ? (req.body.isVeg ? 1 : 0) : row.is_veg;
    const isAvailable =
      req.body.isAvailable !== undefined ? (req.body.isAvailable ? 1 : 0) : row.is_available;
    const stockQty =
      req.body.stockQty !== undefined
        ? req.body.stockQty === "" || req.body.stockQty === null
          ? null
          : Math.max(0, Math.floor(Number(req.body.stockQty)))
        : row.stock_qty;
    const lowStockThreshold =
      req.body.lowStockThreshold !== undefined && Number.isFinite(Number(req.body.lowStockThreshold))
        ? Math.max(1, Math.floor(Number(req.body.lowStockThreshold)))
        : row.low_stock_threshold ?? 5;
    const imageUrl =
      req.body.imageUrl !== undefined ? sanitizeImageUrl(req.body.imageUrl) : row.image_url;
    const variantsJson =
      req.body.variants !== undefined
        ? (() => {
            const list = sanitizeVariants(req.body.variants);
            return list.length > 0 ? JSON.stringify(list) : null;
          })()
        : row.variants_json;
    const addonsJson =
      req.body.addons !== undefined
        ? (() => {
            const list = sanitizeAddons(req.body.addons);
            return list.length > 0 ? JSON.stringify(list) : null;
          })()
        : row.addons_json;

    if (!name || !Number.isFinite(price) || price <= 0) {
      return res.status(400).json({ message: "Valid name and price are required" });
    }

    const effectiveAvail = stockQty !== null && stockQty <= 0 ? 0 : isAvailable;
    await query(
      `UPDATE menu_items SET name = ?, description = ?, category = ?, price = ?, is_veg = ?, is_available = ?, stock_qty = ?, low_stock_threshold = ?, image_url = ?, variants_json = ?, addons_json = ?
       WHERE id = ? AND vendor_id = ?`,
      [name, description || null, category || "Meals", price, isVeg, effectiveAvail, stockQty, lowStockThreshold, imageUrl, variantsJson, addonsJson, itemId, req.user.id]
    );

    const updated = await query("SELECT * FROM menu_items WHERE id = ? LIMIT 1", [itemId]);
    return res.json({ item: mapMenuItem(updated[0]) });
  })
);

router.delete(
  "/menu/:id",
  requireRole("food_vendor"),
  asyncHandler(async (req, res) => {
    const itemId = Number(req.params.id);
    const result = await query("DELETE FROM menu_items WHERE id = ? AND vendor_id = ?", [
      itemId,
      req.user.id,
    ]);
    if (result.affectedRows === 0) {
      return res.status(404).json({ message: "Menu item not found" });
    }
    return res.json({ message: "Menu item removed" });
  })
);

router.get(
  "/print-rates",
  requireRole("print_vendor"),
  asyncHandler(async (req, res) => {
    await query(
      "INSERT IGNORE INTO print_rates (vendor_id, bw_per_page, color_per_page, binding_fee) VALUES (?, 3.00, 8.00, 25.00)",
      [req.user.id]
    );
    const rows = await query("SELECT * FROM print_rates WHERE vendor_id = ? LIMIT 1", [req.user.id]);
    const r = rows[0];
    return res.json({
      rates: {
        bwPerPage: Number(r.bw_per_page),
        colorPerPage: Number(r.color_per_page),
        bindingFee: Number(r.binding_fee),
      },
    });
  })
);

router.put(
  "/print-rates",
  requireRole("print_vendor"),
  asyncHandler(async (req, res) => {
    const bwPerPage = Number(req.body.bwPerPage);
    const colorPerPage = Number(req.body.colorPerPage);
    const bindingFee = Number(req.body.bindingFee);

    if (
      !Number.isFinite(bwPerPage) || bwPerPage <= 0 ||
      !Number.isFinite(colorPerPage) || colorPerPage <= 0 ||
      !Number.isFinite(bindingFee) || bindingFee < 0
    ) {
      return res.status(400).json({ message: "Rates must be valid positive numbers" });
    }

    await query(
      `INSERT INTO print_rates (vendor_id, bw_per_page, color_per_page, binding_fee)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         bw_per_page = VALUES(bw_per_page),
         color_per_page = VALUES(color_per_page),
         binding_fee = VALUES(binding_fee)`,
      [req.user.id, bwPerPage, colorPerPage, bindingFee]
    );

    return res.json({ rates: { bwPerPage, colorPerPage, bindingFee } });
  })
);

router.get(
  "/agents",
  requireRole("food_vendor", "print_vendor"),
  asyncHandler(async (_req, res) => {
    const rows = await query(
      `SELECT u.id, u.full_name, u.phone, u.vehicle_type, u.vehicle_number, u.is_online,
              COUNT(o.id) AS active_deliveries
       FROM users u
       LEFT JOIN orders o
         ON o.agent_id = u.id
         AND o.status IN ('accepted', 'preparing', 'ready_for_pickup', 'picked_up', 'out_for_delivery')
       WHERE u.role = 'agent' AND u.is_approved = 1 AND u.is_active = 1
       GROUP BY u.id
       ORDER BY u.is_online DESC, active_deliveries ASC, u.full_name ASC`
    );

    return res.json({
      agents: rows.map((r) => ({
        id: r.id,
        fullName: r.full_name,
        phone: r.phone || "",
        vehicleType: r.vehicle_type || "Two-wheeler",
        vehicleNumber: r.vehicle_number || "",
        isOnline: Boolean(r.is_online),
        activeDeliveries: Number(r.active_deliveries || 0),
      })),
    });
  })
);

router.get(
  "/earnings",
  requireRole("food_vendor", "print_vendor"),
  asyncHandler(async (req, res) => {
    const summaryRows = await query(
      `SELECT
         COUNT(*) AS total_orders,
         SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END) AS completed_orders,
         SUM(CASE WHEN status IN ('pending','accepted','preparing','ready_for_pickup','picked_up','out_for_delivery') THEN 1 ELSE 0 END) AS active_orders,
         COALESCE(SUM(CASE WHEN status = 'delivered' THEN subtotal ELSE 0 END), 0) AS earned_subtotal,
         COALESCE(SUM(CASE WHEN status = 'delivered' THEN total_amount ELSE 0 END), 0) AS gross_revenue
       FROM orders WHERE vendor_id = ?`,
      [req.user.id]
    );

    const recent = await query(
      `SELECT order_code, service_type, subtotal, total_amount, delivered_at, created_at
       FROM orders
       WHERE vendor_id = ? AND status = 'delivered'
       ORDER BY delivered_at DESC, created_at DESC
       LIMIT 20`,
      [req.user.id]
    );

    const s = summaryRows[0];
    return res.json({
      earnings: {
        totalOrders: Number(s.total_orders || 0),
        completedOrders: Number(s.completed_orders || 0),
        activeOrders: Number(s.active_orders || 0),
        totalEarned: Number(s.earned_subtotal || 0),
        grossRevenue: Number(s.gross_revenue || 0),
        history: recent.map((r) => ({
          orderCode: r.order_code,
          serviceType: r.service_type,
          amount: Number(r.subtotal),
          totalAmount: Number(r.total_amount),
          deliveredAt: r.delivered_at || r.created_at,
        })),
      },
    });
  })
);

export default router;

import { Router } from "express";
import { query } from "../db.js";
import { asyncHandler, requireAuth } from "../middleware/auth.js";
import {
  computeOrderEtaMinutes,
  generateOrderCode,
  generateOtp,
  getSettingsMap,
  parseCoord,
  safeJsonParse,
} from "../utils/helpers.js";
import { checkGeofence, isUserPlusMember } from "../utils/pricing.js";

const router = Router();
router.use(requireAuth);

function mapSub(r) {
  return {
    id: r.id,
    vendorId: r.vendor_id,
    kitchenName: r.vendor_business_name || r.vendor_full_name,
    menuItemId: r.menu_item_id,
    dishName: r.dish_name,
    dishImage: r.dish_image || "",
    variantName: r.variant_name || "",
    addonNames: safeJsonParse(r.addon_names_json, []) || [],
    qty: Number(r.qty),
    planType: r.plan_type,
    deliveryTime: r.delivery_time,
    dropLocation: r.drop_location,
    dropLat: r.drop_lat !== null && r.drop_lat !== undefined ? Number(r.drop_lat) : null,
    dropLng: r.drop_lng !== null && r.drop_lng !== undefined ? Number(r.drop_lng) : null,
    status: r.status,
    unitPrice: Number(r.unit_price),
    discountPct: Number(r.discount_pct || 10),
    nextDeliveryDate: r.next_delivery_date,
    createdAt: r.created_at,
  };
}

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const rows = await query(
      `SELECT s.*, m.name AS dish_name, m.image_url AS dish_image,
              u.full_name AS vendor_full_name, u.vendor_business_name
       FROM subscriptions s
       JOIN menu_items m ON m.id = s.menu_item_id
       JOIN users u ON u.id = s.vendor_id
       WHERE s.user_id = ?
       ORDER BY s.created_at DESC`,
      [req.user.id]
    );
    return res.json({ subscriptions: rows.map(mapSub) });
  })
);

router.post(
  "/",
  asyncHandler(async (req, res) => {
    const menuItemId = Number(req.body.menuItemId);
    const qty = Math.max(1, Math.min(20, Math.floor(Number(req.body.qty) || 1)));
    const planType = ["daily", "weekdays", "weekly"].includes(req.body.planType) ? req.body.planType : "daily";
    const deliveryTime = String(req.body.deliveryTime || "12:30").slice(0, 16);
    const dropLocation = String(req.body.dropLocation || "").trim();
    const dropLat = parseCoord(req.body.dropLat, -90, 90);
    const dropLng = parseCoord(req.body.dropLng, -180, 180);
    const variantName = String(req.body.variantName || "").trim().slice(0, 60) || null;
    const addonNames = Array.isArray(req.body.addonNames) ? req.body.addonNames.map(String) : [];

    if (!menuItemId || !dropLocation) {
      return res.status(400).json({ message: "Select a dish and delivery address for your meal plan" });
    }

    const settings = await getSettingsMap();
    const geo = checkGeofence(dropLat, dropLng, settings);
    if (!geo.allowed) {
      return res.status(400).json({
        code: "OUT_OF_DELIVERY_RADIUS",
        message: `Address is ${geo.distanceKm} km away, outside our ${geo.radiusKm} km service radius.`,
      });
    }

    const dishRows = await query(
      "SELECT * FROM menu_items WHERE id = ? AND is_available = 1 LIMIT 1",
      [menuItemId]
    );
    if (dishRows.length === 0) return res.status(404).json({ message: "Dish not found" });

    const dish = dishRows[0];
    let unitPrice = Number(dish.price);
    const variants = safeJsonParse(dish.variants_json, []) || [];
    if (variantName) {
      const mv = variants.find((v) => String(v?.name).toLowerCase() === variantName.toLowerCase());
      if (mv) unitPrice += Number(mv.priceDelta || 0);
    }
    const addons = safeJsonParse(dish.addons_json, []) || [];
    for (const an of addonNames) {
      const ma = addons.find((a) => String(a?.name).toLowerCase() === an.toLowerCase());
      if (ma) unitPrice += Number(ma.price || 0);
    }

    const discountPct = 10;
    const nextDate = new Date(Date.now() + 86400000).toISOString().slice(0, 10);

    const ins = await query(
      `INSERT INTO subscriptions
        (user_id, vendor_id, menu_item_id, variant_name, addon_names_json, qty, plan_type, delivery_time, drop_location, drop_lat, drop_lng, unit_price, discount_pct, next_delivery_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        req.user.id,
        dish.vendor_id,
        dish.id,
        variantName,
        JSON.stringify(addonNames),
        qty,
        planType,
        deliveryTime,
        dropLocation,
        dropLat,
        dropLng,
        Number(unitPrice.toFixed(2)),
        discountPct,
        nextDate,
      ]
    );

    const [created] = await query(
      `SELECT s.*, m.name AS dish_name, m.image_url AS dish_image,
              u.full_name AS vendor_full_name, u.vendor_business_name
       FROM subscriptions s
       JOIN menu_items m ON m.id = s.menu_item_id
       JOIN users u ON u.id = s.vendor_id
       WHERE s.id = ? LIMIT 1`,
      [ins.insertId]
    );
    return res.status(201).json({ subscription: mapSub(created) });
  })
);

router.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const status = String(req.body.status || "");
    if (!["active", "paused", "cancelled"].includes(status)) {
      return res.status(400).json({ message: "Invalid subscription status" });
    }
    const result = await query(
      "UPDATE subscriptions SET status = ? WHERE id = ? AND user_id = ?",
      [status, id, req.user.id]
    );
    if (result.affectedRows === 0) return res.status(404).json({ message: "Subscription not found" });
    return res.json({ status });
  })
);

router.post(
  "/:id/dispatch-now",
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const rows = await query(
      `SELECT s.*, m.name AS dish_name, u.full_name AS vendor_full_name, u.vendor_business_name
       FROM subscriptions s
       JOIN menu_items m ON m.id = s.menu_item_id
       JOIN users u ON u.id = s.vendor_id
       WHERE s.id = ? AND s.user_id = ? LIMIT 1`,
      [id, req.user.id]
    );
    if (rows.length === 0) return res.status(404).json({ message: "Subscription not found" });
    const sub = rows[0];
    if (sub.status === "cancelled") {
      return res.status(400).json({ message: "Cancelled subscriptions cannot dispatch orders" });
    }

    const settings = await getSettingsMap();
    const gross = Number(sub.unit_price) * Number(sub.qty);
    const autoDiscount = Number(((gross * Number(sub.discount_pct || 10)) / 100).toFixed(2));
    const isPlus = isUserPlusMember(req.user);
    const deliveryFee = isPlus || gross >= settings.freeDeliveryThreshold ? 0 : settings.baseDeliveryFee;
    const serviceFee = isPlus ? 0 : settings.serviceFee;
    const totalAmount = Number(Math.max(1, gross - autoDiscount + deliveryFee + serviceFee).toFixed(2));

    const orderCode = generateOrderCode("food");
    const otp = generateOtp();
    const addons = safeJsonParse(sub.addon_names_json, []) || [];
    const customTags = [sub.variant_name, ...addons].filter(Boolean);
    const itemsPayload = [
      {
        menuItemId: sub.menu_item_id,
        name: customTags.length > 0 ? `${sub.dish_name} (${customTags.join(", ")})` : sub.dish_name,
        quantity: Number(sub.qty),
        price: Number(sub.unit_price),
      },
    ];
    const eta = computeOrderEtaMinutes({
      serviceType: "food",
      itemsPayload,
      dropLat: sub.drop_lat,
      dropLng: sub.drop_lng,
    });

    const ins = await query(
      `INSERT INTO orders
        (order_code, customer_id, vendor_id, service_type, status, pickup_location, drop_location, drop_lat, drop_lng,
         recipient_name, recipient_phone, special_instructions, items_json,
         subtotal, delivery_fee, service_fee, auto_discount_amount, total_amount,
         payment_method, payment_status, delivery_otp, otp_sms_status, estimated_minutes)
       VALUES (?, ?, ?, 'food', 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'cod', 'pending', ?, 'awaiting_vendor', ?)`,
      [
        orderCode,
        req.user.id,
        sub.vendor_id,
        sub.vendor_business_name || sub.vendor_full_name,
        sub.drop_location,
        sub.drop_lat,
        sub.drop_lng,
        req.user.full_name,
        req.user.phone || null,
        `Recurring ${sub.plan_type} tiffin plan (${sub.delivery_time})`,
        JSON.stringify(itemsPayload),
        gross,
        deliveryFee,
        serviceFee,
        autoDiscount,
        totalAmount,
        otp,
        eta,
      ]
    );

    await query(
      "INSERT INTO order_events (order_id, status, note, actor_id) VALUES (?, 'pending', ?, ?)",
      [ins.insertId, `Dispatched from ${sub.plan_type} meal subscription (${sub.discount_pct}% off)`, req.user.id]
    );

    return res.status(201).json({ orderCode, orderId: ins.insertId, totalAmount, autoDiscount });
  })
);

export default router;

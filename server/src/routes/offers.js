import { Router } from "express";
import { query } from "../db.js";
import { asyncHandler, requireAuth } from "../middleware/auth.js";
import { getSettingsMap, parseCoord, safeJsonParse, sanitizeUser } from "../utils/helpers.js";
import { checkGeofence, computeOrderPricing, validateCouponRow } from "../utils/pricing.js";

const router = Router();

router.get(
  "/coupons",
  asyncHandler(async (_req, res) => {
    const rows = await query(
      `SELECT id, code, title, description, discount_type, discount_value, min_order, max_discount,
              first_order_only, applicable_service, expires_at
       FROM coupons
       WHERE is_active = 1 AND (expires_at IS NULL OR expires_at > NOW())
       ORDER BY min_order ASC, id ASC`
    );
    return res.json({
      coupons: rows.map((c) => ({
        id: c.id,
        code: c.code,
        title: c.title,
        description: c.description || "",
        discountType: c.discount_type,
        discountValue: Number(c.discount_value),
        minOrder: Number(c.min_order),
        maxDiscount: c.max_discount !== null ? Number(c.max_discount) : null,
        firstOrderOnly: Boolean(c.first_order_only),
        applicableService: c.applicable_service,
        expiresAt: c.expires_at,
      })),
    });
  })
);

router.use(requireAuth);

router.post(
  "/coupons/apply",
  asyncHandler(async (req, res) => {
    const subtotal = Number(req.body.subtotal || 0);
    const serviceType = String(req.body.serviceType || "all");
    const check = await validateCouponRow(req.body.code, {
      subtotal,
      serviceType,
      userId: req.user.id,
    });
    if (!check.valid) {
      return res.status(400).json({ message: check.message });
    }
    const c = check.coupon;
    let savings = 0;
    if (c.discount_type === "percent") {
      const raw = subtotal * (Number(c.discount_value) / 100);
      savings = Number(Math.min(raw, c.max_discount !== null ? Number(c.max_discount) : raw).toFixed(2));
    } else if (c.discount_type === "flat") {
      savings = Number(Math.min(subtotal, Number(c.discount_value)).toFixed(2));
    }
    return res.json({
      coupon: {
        code: c.code,
        title: c.title,
        discountType: c.discount_type,
        savings,
      },
    });
  })
);

router.post(
  "/preview",
  asyncHandler(async (req, res) => {
    const settings = await getSettingsMap();
    const dropLat = parseCoord(req.body.dropLat, -90, 90);
    const dropLng = parseCoord(req.body.dropLng, -180, 180);
    const geofence = checkGeofence(dropLat, dropLng, settings);
    const pricing = await computeOrderPricing({
      userRow: req.user,
      settings,
      subtotal: Number(req.body.subtotal || 0),
      serviceType: String(req.body.serviceType || "all"),
      couponCode: req.body.couponCode || "",
      redeemPoints: Number(req.body.redeemPoints || 0),
      tipAmount: Number(req.body.tipAmount || 0),
      isGift: Boolean(req.body.isGift),
      dropLat,
      dropLng,
    });
    return res.json({
      pricing: {
        subtotal: pricing.subtotal,
        baseDeliveryFee: pricing.baseDeliveryFee,
        distanceKm: pricing.distanceKm,
        distanceFee: pricing.distanceFee,
        surgeFee: pricing.surgeFee,
        surgeMultiplier: pricing.surgeMultiplier,
        surgeReason: pricing.surgeReason,
        deliveryFee: pricing.deliveryFee,
        serviceFee: pricing.serviceFee,
        freeDeliveryReason: pricing.freeDeliveryReason,
        freeDeliveryThreshold: pricing.freeDeliveryThreshold,
        remainingForFreeDelivery: pricing.remainingForFreeDelivery,
        autoDiscountAmount: pricing.autoDiscountAmount,
        autoDiscountLabel: pricing.autoDiscountLabel,
        couponCode: pricing.couponCode,
        couponDiscountAmount: pricing.couponDiscountAmount,
        couponError: pricing.couponError,
        loyaltyPointsUsed: pricing.loyaltyPointsUsed,
        loyaltyDiscountAmount: pricing.loyaltyDiscountAmount,
        loyaltyPointsEarned: pricing.loyaltyPointsEarned,
        tipAmount: pricing.tipAmount,
        giftWrapFee: pricing.giftWrapFee,
        totalAmount: pricing.totalAmount,
        isPlus: pricing.isPlus,
        isFirstOrder: pricing.isFirstOrder,
      },
      geofence,
    });
  })
);

router.get(
  "/rewards",
  asyncHandler(async (req, res) => {
    const userRows = await query("SELECT * FROM users WHERE id = ? LIMIT 1", [req.user.id]);
    const txRows = await query(
      `SELECT id, order_id, delta, reason, created_at
       FROM loyalty_transactions
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT 30`,
      [req.user.id]
    );
    const referredCount = await query(
      "SELECT COUNT(*) AS cnt FROM users WHERE referred_by = ?",
      [req.user.id]
    );
    return res.json({
      user: sanitizeUser(userRows[0]),
      referredCount: Number(referredCount[0]?.cnt || 0),
      transactions: txRows.map((t) => ({
        id: t.id,
        orderId: t.order_id,
        delta: Number(t.delta),
        reason: t.reason,
        createdAt: t.created_at,
      })),
    });
  })
);

router.post(
  "/referral/apply",
  asyncHandler(async (req, res) => {
    const code = String(req.body.code || "").trim().toUpperCase();
    if (!code) return res.status(400).json({ message: "Please enter a referral code" });

    const [me] = await query("SELECT * FROM users WHERE id = ? LIMIT 1", [req.user.id]);
    if (me.referred_by) {
      return res.status(400).json({ message: "You have already applied a referral code" });
    }
    if (String(me.referral_code || "").toUpperCase() === code) {
      return res.status(400).json({ message: "You cannot apply your own referral code" });
    }

    const refRows = await query("SELECT id, full_name FROM users WHERE UPPER(referral_code) = ? LIMIT 1", [code]);
    if (refRows.length === 0) {
      return res.status(404).json({ message: "Referral code not found" });
    }

    const referrer = refRows[0];
    await query("UPDATE users SET referred_by = ?, loyalty_points = loyalty_points + 50 WHERE id = ?", [
      referrer.id,
      req.user.id,
    ]);
    await query("UPDATE users SET loyalty_points = loyalty_points + 100 WHERE id = ?", [referrer.id]);

    await query(
      "INSERT INTO loyalty_transactions (user_id, delta, reason) VALUES (?, 50, ?), (?, 100, ?)",
      [req.user.id, `Referral bonus from ${referrer.full_name}`, referrer.id, `Friend joined using your referral code`]
    );

    const [updated] = await query("SELECT * FROM users WHERE id = ? LIMIT 1", [req.user.id]);
    return res.json({
      message: `Applied! You earned +50 loyalty points and ${referrer.full_name} earned +100 points.`,
      user: sanitizeUser(updated),
    });
  })
);

router.post(
  "/membership/activate",
  asyncHandler(async (req, res) => {
    const plan = req.body.plan === "quarterly" ? "quarterly" : "monthly";
    const days = plan === "quarterly" ? 90 : 30;
    const bonusPoints = plan === "quarterly" ? 100 : 40;

    await query(
      `UPDATE users
       SET membership_tier = 'plus',
           membership_expires_at = DATE_ADD(GREATEST(COALESCE(membership_expires_at, NOW()), NOW()), INTERVAL ? DAY),
           loyalty_points = loyalty_points + ?
       WHERE id = ?`,
      [days, bonusPoints, req.user.id]
    );
    await query(
      "INSERT INTO loyalty_transactions (user_id, delta, reason) VALUES (?, ?, ?)",
      [req.user.id, bonusPoints, `HyperDeliv Plus (${plan}) activation bonus`]
    );

    const [updated] = await query("SELECT * FROM users WHERE id = ? LIMIT 1", [req.user.id]);
    return res.json({
      message: `HyperDeliv Plus (${plan}) activated for ${days} days! (+${bonusPoints} bonus pts)`,
      user: sanitizeUser(updated),
    });
  })
);

// Save for Later (in Cart)
router.get(
  "/saved-for-later",
  asyncHandler(async (req, res) => {
    const rows = await query(
      `SELECT s.id, s.menu_item_id, s.variant_name, s.addon_names_json, s.qty, s.created_at,
              m.vendor_id, m.name, m.category, m.price, m.is_veg, m.image_url, m.is_available,
              m.variants_json, m.addons_json,
              u.full_name AS vendor_full_name, u.vendor_business_name, u.is_online
       FROM saved_cart_items s
       JOIN menu_items m ON m.id = s.menu_item_id
       JOIN users u ON u.id = m.vendor_id
       WHERE s.user_id = ?
       ORDER BY s.created_at DESC`,
      [req.user.id]
    );
    return res.json({
      items: rows.map((r) => ({
        id: r.id,
        menuItemId: r.menu_item_id,
        variantName: r.variant_name || "",
        addonNames: safeJsonParse(r.addon_names_json, []) || [],
        qty: Number(r.qty || 1),
        dish: {
          id: r.menu_item_id,
          vendorId: r.vendor_id,
          name: r.name,
          category: r.category,
          price: Number(r.price),
          isVeg: Boolean(r.is_veg),
          imageUrl: r.image_url || "",
          isAvailable: Boolean(r.is_available),
          variants: safeJsonParse(r.variants_json, []) || [],
          addons: safeJsonParse(r.addons_json, []) || [],
        },
        kitchen: {
          id: r.vendor_id,
          name: r.vendor_business_name || r.vendor_full_name,
          isOnline: Boolean(r.is_online),
        },
      })),
    });
  })
);

router.post(
  "/saved-for-later",
  asyncHandler(async (req, res) => {
    const menuItemId = Number(req.body.menuItemId);
    const variantName = String(req.body.variantName || "").trim().slice(0, 60) || null;
    const addonNames = Array.isArray(req.body.addonNames) ? req.body.addonNames.map(String).slice(0, 10) : [];
    const qty = Math.max(1, Math.min(25, Number(req.body.qty) || 1));

    if (!menuItemId) return res.status(400).json({ message: "menuItemId is required" });
    const exists = await query("SELECT id FROM menu_items WHERE id = ? LIMIT 1", [menuItemId]);
    if (exists.length === 0) return res.status(404).json({ message: "Dish not found" });

    const result = await query(
      `INSERT INTO saved_cart_items (user_id, menu_item_id, variant_name, addon_names_json, qty)
       VALUES (?, ?, ?, ?, ?)`,
      [req.user.id, menuItemId, variantName, JSON.stringify(addonNames), qty]
    );
    return res.status(201).json({ id: result.insertId, message: "Saved for later" });
  })
);

router.delete(
  "/saved-for-later/:id",
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    await query("DELETE FROM saved_cart_items WHERE id = ? AND user_id = ?", [id, req.user.id]);
    return res.json({ message: "Removed from saved items" });
  })
);

export default router;

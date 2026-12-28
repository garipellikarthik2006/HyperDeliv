import crypto from "crypto";
import { query } from "../db.js";
import { haversineKm } from "./helpers.js";

export const GIFT_WRAP_FEE = 20;

export function generateReferralCode(name, id = 0) {
  const prefix = String(name || "HD")
    .replace(/[^A-Za-z]/g, "")
    .slice(0, 3)
    .toUpperCase()
    .padEnd(2, "H");
  const tail = crypto.randomBytes(2).toString("hex").toUpperCase();
  return `HD${prefix}${id || ""}${tail}`.slice(0, 12);
}

export function isUserPlusMember(userRow) {
  if (!userRow || userRow.membership_tier !== "plus") return false;
  if (!userRow.membership_expires_at) return true;
  return new Date(userRow.membership_expires_at).getTime() > Date.now();
}

export function checkGeofence(dropLat, dropLng, settings) {
  if (!Number.isFinite(dropLat) || !Number.isFinite(dropLng)) {
    return { checked: false, allowed: true, distanceKm: null, radiusKm: settings.deliveryRadiusKm };
  }
  const radiusKm = Number(settings.deliveryRadiusKm || 8);
  const hubLat = Number(settings.hubLat ?? 17.4325);
  const hubLng = Number(settings.hubLng ?? 78.4071);
  const distanceKm = Number(haversineKm(hubLat, hubLng, dropLat, dropLng).toFixed(2));
  return {
    checked: true,
    allowed: distanceKm <= radiusKm,
    distanceKm,
    radiusKm,
  };
}

export async function validateCouponRow(rawCode, { subtotal, serviceType, userId }) {
  const code = String(rawCode || "").trim().toUpperCase();
  if (!code) return { valid: false, message: "Enter a coupon code" };

  const rows = await query("SELECT * FROM coupons WHERE UPPER(code) = ? AND is_active = 1 LIMIT 1", [code]);
  if (rows.length === 0) return { valid: false, message: `Coupon "${code}" was not found or is inactive` };

  const coupon = rows[0];
  if (coupon.expires_at && new Date(coupon.expires_at).getTime() < Date.now()) {
    return { valid: false, message: `Coupon "${code}" has expired` };
  }
  if (coupon.max_uses !== null && Number(coupon.used_count) >= Number(coupon.max_uses)) {
    return { valid: false, message: `Coupon "${code}" usage limit has been reached` };
  }
  if (coupon.applicable_service !== "all" && serviceType && serviceType !== "bundle" && coupon.applicable_service !== serviceType) {
    return { valid: false, message: `Coupon "${code}" applies only to ${coupon.applicable_service} orders` };
  }
  if (Number(subtotal) < Number(coupon.min_order)) {
    return { valid: false, message: `Minimum order ₹${Number(coupon.min_order)} required for "${code}"` };
  }
  if (coupon.first_order_only) {
    const [{ cnt }] = await query(
      "SELECT COUNT(*) AS cnt FROM orders WHERE customer_id = ? AND status != 'cancelled'",
      [userId]
    );
    if (Number(cnt) > 0) {
      return { valid: false, message: `Coupon "${code}" is valid only on your first order` };
    }
  }
  return { valid: true, coupon };
}

export async function computeOrderPricing({
  userRow,
  settings,
  subtotal,
  serviceType = "food",
  orderCount = 1,
  couponCode = "",
  redeemPoints = 0,
  tipAmount = 0,
  isGift = false,
  baseDeliveryMultiplier = 1,
  dropLat = null,
  dropLng = null,
}) {
  const safeSubtotal = Math.max(0, Number(Number(subtotal || 0).toFixed(2)));
  const isPlus = isUserPlusMember(userRow);
  const threshold = Number(settings.freeDeliveryThreshold ?? 299);
  const [{ cnt }] = await query(
    "SELECT COUNT(*) AS cnt FROM orders WHERE customer_id = ? AND status != 'cancelled'",
    [userRow.id]
  );
  const isFirstOrder = Number(cnt) === 0;

  // Dynamic distance-based pricing (first 3 km included; +₹8/km beyond 3 km, capped at +₹60)
  let distanceKm = null;
  let distanceFee = 0;
  if (Number.isFinite(dropLat) && Number.isFinite(dropLng)) {
    const hubLat = Number(settings.hubLat ?? 17.4325);
    const hubLng = Number(settings.hubLng ?? 78.4071);
    distanceKm = Number(haversineKm(hubLat, hubLng, dropLat, dropLng).toFixed(2));
    if (distanceKm > 3) {
      distanceFee = Math.min(60, Math.round((distanceKm - 3) * 8));
    }
  }

  // Surge / Peak-hour pricing (12:30-14:30 & 19:30-22:00 IST OR high order-to-rider ratio)
  let surgeFee = 0;
  let surgeReason = "";
  let surgeMultiplier = 1.0;
  const nowIst = new Date(new Date().toLocaleString("en-US", { timeZone: process.env.DISPLAY_TIMEZONE || "Asia/Kolkata" }));
  const minsIst = nowIst.getHours() * 60 + nowIst.getMinutes();
  const isLunchPeak = minsIst >= 12 * 60 + 30 && minsIst <= 14 * 60 + 30;
  const isDinnerPeak = minsIst >= 19 * 60 + 30 && minsIst <= 22 * 60;
  const baseDeliveryFee = Number(settings.baseDeliveryFee ?? 20) * Math.max(1, orderCount * (baseDeliveryMultiplier === 1 ? 1 : 0) || 1);

  if (isLunchPeak || isDinnerPeak) {
    surgeMultiplier = 1.25;
    surgeFee = Math.round(baseDeliveryFee * 0.25);
    surgeReason = isLunchPeak ? "Lunch Peak (1.25×)" : "Dinner Peak (1.25×)";
  } else {
    try {
      const [demand] = await query(
        `SELECT
           (SELECT COUNT(*) FROM orders WHERE status IN ('pending','accepted','preparing','ready_for_pickup','picked_up','out_for_delivery')) AS active_ord,
           (SELECT COUNT(*) FROM users WHERE role = 'agent' AND is_approved = 1 AND is_active = 1 AND is_online = 1) AS online_riders`
      );
      const ratio = Number(demand?.active_ord || 0) / Math.max(1, Number(demand?.online_riders || 1));
      if (ratio >= 4) {
        surgeFee = 10;
        surgeMultiplier = 1.5;
        surgeReason = "High Demand Surge (+₹10)";
      }
    } catch {
      // Ignore demand check failure cleanly
    }
  }

  let deliveryFee = Number((baseDeliveryFee + distanceFee + surgeFee).toFixed(2));
  let freeDeliveryReason = "";
  if (isPlus) {
    deliveryFee = 0;
    distanceFee = 0;
    surgeFee = 0;
    surgeReason = "";
    surgeMultiplier = 1.0;
    freeDeliveryReason = "HyperDeliv Plus";
  } else if (safeSubtotal >= threshold) {
    deliveryFee = 0;
    distanceFee = 0;
    surgeFee = 0;
    surgeReason = "";
    surgeMultiplier = 1.0;
    freeDeliveryReason = `Order above ₹${threshold}`;
  }

  let serviceFee = isPlus ? 0 : Number(settings.serviceFee ?? 10);

  // Automatic offers (First-order 15% up to ₹60, or ₹25 off orders ₹399+)
  let autoDiscountAmount = 0;
  let autoDiscountLabel = "";
  if (isFirstOrder && safeSubtotal >= 80) {
    autoDiscountAmount = Math.min(60, Number((safeSubtotal * 0.15).toFixed(2)));
    autoDiscountLabel = "First Order Offer (15% off)";
  } else if (safeSubtotal >= 399) {
    autoDiscountAmount = 25;
    autoDiscountLabel = "Big Cart Bonus (₹25 off ₹399+)";
  }

  // Coupon discount
  let appliedCoupon = null;
  let couponDiscountAmount = 0;
  let couponError = null;
  if (couponCode && String(couponCode).trim()) {
    const check = await validateCouponRow(couponCode, {
      subtotal: safeSubtotal,
      serviceType,
      userId: userRow.id,
    });
    if (check.valid) {
      appliedCoupon = check.coupon;
      if (appliedCoupon.discount_type === "free_delivery") {
        deliveryFee = 0;
        freeDeliveryReason = `Coupon ${appliedCoupon.code}`;
      } else if (appliedCoupon.discount_type === "percent") {
        const raw = safeSubtotal * (Number(appliedCoupon.discount_value) / 100);
        couponDiscountAmount = Number(
          Math.min(raw, appliedCoupon.max_discount !== null ? Number(appliedCoupon.max_discount) : raw).toFixed(2)
        );
      } else {
        couponDiscountAmount = Number(Math.min(safeSubtotal, Number(appliedCoupon.discount_value)).toFixed(2));
      }
    } else {
      couponError = check.message;
    }
  }

  // Loyalty redemption: 1 pt = ₹1, capped at 20% of subtotal & user balance
  const availablePts = Math.max(0, Number(userRow.loyalty_points || 0));
  const maxRedeem = Math.min(availablePts, Math.floor(safeSubtotal * 0.2));
  const loyaltyPointsUsed = Math.max(0, Math.min(maxRedeem, Math.floor(Number(redeemPoints) || 0)));
  const loyaltyDiscountAmount = loyaltyPointsUsed;

  const safeTip = Number.isFinite(Number(tipAmount)) ? Math.max(0, Math.min(500, Number(Number(tipAmount).toFixed(2)))) : 0;
  const giftWrapFee = isGift ? GIFT_WRAP_FEE : 0;

  const totalDiscounts = Number((autoDiscountAmount + couponDiscountAmount + loyaltyDiscountAmount).toFixed(2));
  const totalAmount = Number(
    Math.max(1, safeSubtotal + deliveryFee + serviceFee + giftWrapFee + safeTip - totalDiscounts).toFixed(2)
  );

  // Loyalty earned: 1 pt per ₹10 of total subtotal (2x for Plus members)
  const loyaltyPointsEarned = Math.max(1, Math.floor(safeSubtotal / 10) * (isPlus ? 2 : 1));

  return {
    subtotal: safeSubtotal,
    baseDeliveryFee,
    distanceKm,
    distanceFee,
    surgeFee,
    surgeMultiplier,
    surgeReason,
    deliveryFee,
    serviceFee,
    freeDeliveryReason,
    freeDeliveryThreshold: threshold,
    remainingForFreeDelivery: Math.max(0, Number((threshold - safeSubtotal).toFixed(2))),
    autoDiscountAmount,
    autoDiscountLabel,
    couponCode: appliedCoupon ? appliedCoupon.code : "",
    couponDiscountAmount,
    couponError,
    appliedCoupon,
    loyaltyPointsUsed,
    loyaltyDiscountAmount,
    loyaltyPointsEarned,
    tipAmount: safeTip,
    giftWrapFee,
    totalAmount,
    isPlus,
    isFirstOrder,
  };
}

import crypto from "crypto";
import { query } from "../db.js";
import { getEmailConfig, maskEmail, maskPhone } from "./notifications.js";

export function sanitizeVendorPhotoUrl(url) {
  if (!url) return null;
  const trimmed = String(url).trim().slice(0, 500);
  if (/^\/api\/uploads\/vendors\/vendor-[0-9]+-[a-f0-9]+\.(png|jpg|jpeg|webp)$/i.test(trimmed)) {
    return trimmed;
  }
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return null;
}

export function sanitizeUser(row) {
  if (!row) return null;
  const expiresAt = row.membership_expires_at ? new Date(row.membership_expires_at) : null;
  const isPlusMember =
    row.membership_tier === "plus" && (!expiresAt || expiresAt.getTime() > Date.now());
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone || "",
    role: row.role,
    vendorBusinessName: row.vendor_business_name || "",
    vendorPhotoUrl: row.vendor_photo_url || "",
    vehicleType: row.vehicle_type || "",
    vehicleNumber: row.vehicle_number || "",
    isApproved: Boolean(row.is_approved),
    isActive: Boolean(row.is_active),
    isOnline: Boolean(row.is_online),
    currentLat: row.current_lat !== null && row.current_lat !== undefined ? Number(row.current_lat) : null,
    currentLng: row.current_lng !== null && row.current_lng !== undefined ? Number(row.current_lng) : null,
    bio: row.bio || "",
    referralCode: row.referral_code || "",
    referredBy: row.referred_by || null,
    loyaltyPoints: Number(row.loyalty_points || 0),
    membershipTier: isPlusMember ? "plus" : "none",
    membershipExpiresAt: row.membership_expires_at || null,
    isPlusMember,
    walletBalance: Number(row.wallet_balance || 0),
    emailVerified: Boolean(row.email_verified),
    oauthProvider: row.oauth_provider || null,
    twoFactorEnabled: Boolean(row.two_factor_enabled),
    failedLoginAttempts: Number(row.failed_login_attempts || 0),
    lockedUntil: row.locked_until || null,
    adminSubRole: row.role === "admin" ? (row.admin_sub_role || "super_admin") : null,
    whatsappOptIn: Boolean(row.whatsapp_opt_in),
    kycStatus: row.kyc_status || "not_submitted",
    vendorKycStatus: row.vendor_kyc_status || "not_submitted",
    serviceZone: row.service_zone || "Central Hub",
    shiftStart: row.shift_start || "09:00",
    shiftEnd: row.shift_end || "21:00",
    shiftDays: safeJsonParse(row.shift_days_json, ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]),
    createdAt: row.created_at,
  };
}

export async function getSettingsMap() {
  const rows = await query("SELECT setting_key, setting_value FROM platform_settings");
  const map = {};
  for (const row of rows) {
    map[row.setting_key] = row.setting_value;
  }
  return {
    serviceFoodEnabled: (map.service_food_enabled ?? "true") === "true",
    servicePrintEnabled: (map.service_print_enabled ?? "true") === "true",
    serviceCourierEnabled: (map.service_courier_enabled ?? "true") === "true",
    baseDeliveryFee: Number(map.base_delivery_fee ?? 20),
    serviceFee: Number(map.service_fee ?? 10),
    courierSmallFee: Number(map.courier_small_fee ?? 35),
    courierMediumFee: Number(map.courier_medium_fee ?? 65),
    courierLargeFee: Number(map.courier_large_fee ?? 110),
    deliveryRadiusKm: Number(map.delivery_radius_km ?? 8),
    freeDeliveryThreshold: Number(map.free_delivery_threshold ?? 299),
    hubLat: Number(map.hub_lat ?? 17.4325),
    hubLng: Number(map.hub_lng ?? 78.4071),
    operationalHours: map.operational_hours ?? "07:00 - 23:00",
    announcementBanner: map.announcement_banner ?? "",
  };
}

export function generateOrderCode(serviceType) {
  const prefixMap = { food: "F", print: "P", courier: "C" };
  const prefix = prefixMap[serviceType] || "X";
  const rand = crypto.randomInt(10000, 99999);
  const stamp = String(Date.now()).slice(-4);
  return `HD-${prefix}-${stamp}${rand}`.slice(0, 20);
}

export function generateOtp() {
  return String(crypto.randomInt(1000, 10000));
}

export function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.asin(Math.sqrt(a));
}

export function computeOrderEtaBreakdown({
  serviceType,
  itemsPayload,
  pickupLat,
  pickupLng,
  dropLat,
  dropLng,
}) {
  let transitMinutes = serviceType === "courier" ? 15 : 12;
  let distanceKm = null;
  if (
    Number.isFinite(pickupLat) &&
    Number.isFinite(pickupLng) &&
    Number.isFinite(dropLat) &&
    Number.isFinite(dropLng)
  ) {
    distanceKm = Number(haversineKm(pickupLat, pickupLng, dropLat, dropLng).toFixed(2));
    transitMinutes = Math.max(6, Math.min(60, Math.round((distanceKm / 22) * 60) + 4));
  }

  let prepMinutes = 10;
  if (serviceType === "food") {
    const totalQty = Array.isArray(itemsPayload)
      ? itemsPayload.reduce((sum, item) => sum + Number(item.quantity || 1), 0)
      : 1;
    prepMinutes = Math.min(35, 14 + totalQty * 2);
  } else if (serviceType === "print") {
    const pages = Number(itemsPayload?.pages || 1);
    const copies = Number(itemsPayload?.copies || 1);
    const binding = Boolean(itemsPayload?.binding);
    prepMinutes = Math.min(45, 10 + Math.ceil((pages * copies) / 15) + (binding ? 8 : 0));
  } else {
    prepMinutes = Number(itemsPayload?.weightKg || 1) > 5 ? 14 : 10;
  }

  const totalMinutes = Math.min(serviceType === "print" ? 120 : 90, prepMinutes + transitMinutes);
  return { totalMinutes, prepMinutes, transitMinutes, distanceKm };
}

export function computeOrderEtaMinutes(args) {
  return computeOrderEtaBreakdown(args).totalMinutes;
}

export function parseCoord(value, min, max) {
  if (value === null || value === undefined || value === "") return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return Number(num.toFixed(7));
}

export function summarizeOrderItems(order) {
  const items = safeJsonParse(order.items_json, null);
  if (order.service_type === "food" && Array.isArray(items)) {
    return items.map((i) => `${i.name} × ${i.quantity}`).join(", ");
  }
  if (order.service_type === "print" && items) {
    return `${items.fileName} (${items.pages} pg × ${items.copies} copies, ${String(items.printType || "bw").toUpperCase()})`;
  }
  if (order.service_type === "courier" && items) {
    return `${items.category} (${items.parcelSize} parcel, ${items.weightKg} kg)`;
  }
  return order.service_type;
}

export function toMysqlDateTime(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 19).replace("T", " ");
}

export function safeJsonParse(value, fallback = null) {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "object") return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

export function formatOrderRow(row, viewer) {
  const isUnassignedAgent =
    viewer && viewer.role === "agent" && row.agent_id !== viewer.id;
  const otpPhoneTarget = row.recipient_phone || row.customer_phone || "";

  return {
    id: row.id,
    orderCode: row.order_code,
    serviceType: row.service_type,
    status: row.status,
    customerId: row.customer_id,
    customerName: isUnassignedAgent ? "Assigned after pickup" : row.customer_name || "",
    customerEmail: isUnassignedAgent ? "" : row.customer_email || "",
    customerPhone: isUnassignedAgent ? "" : row.customer_phone || "",
    vendorId: row.vendor_id,
    vendorName: row.vendor_business_name || row.vendor_name || "",
    vendorPhone: row.vendor_phone || "",
    agentId: row.agent_id,
    agentName: row.agent_name || "",
    agentPhone: row.agent_phone || "",
    agentVehicleType: row.agent_vehicle_type || "",
    agentVehicleNumber: row.agent_vehicle_number || "",
    agentLat:
      row.agent_lat !== null && row.agent_lat !== undefined ? Number(row.agent_lat) : null,
    agentLng:
      row.agent_lng !== null && row.agent_lng !== undefined ? Number(row.agent_lng) : null,
    pickupLocation: row.pickup_location,
    pickupLat: row.pickup_lat !== null && row.pickup_lat !== undefined ? Number(row.pickup_lat) : null,
    pickupLng: row.pickup_lng !== null && row.pickup_lng !== undefined ? Number(row.pickup_lng) : null,
    dropLocation: row.drop_location,
    dropLat: row.drop_lat !== null && row.drop_lat !== undefined ? Number(row.drop_lat) : null,
    dropLng: row.drop_lng !== null && row.drop_lng !== undefined ? Number(row.drop_lng) : null,
    recipientName: isUnassignedAgent ? "" : row.recipient_name || "",
    recipientPhone: isUnassignedAgent ? "" : row.recipient_phone || "",
    scheduledFor: row.scheduled_for,
    specialInstructions: row.special_instructions || "",
    items: safeJsonParse(row.items_json, null),
    uploadId: row.upload_id,
    uploadName: row.upload_original_name || "",
    uploadMimeType: row.upload_mime_type || "",
    uploadSize: row.upload_file_size ? Number(row.upload_file_size) : 0,
    subtotal: Number(row.subtotal),
    deliveryFee: Number(row.delivery_fee),
    distanceFee: Number(row.distance_fee || 0),
    surgeFee: Number(row.surge_fee || 0),
    surgeReason: row.surge_reason || "",
    serviceFee: Number(row.service_fee),
    bundleId: row.bundle_id || "",
    batchId: row.batch_id || "",
    couponCode: row.coupon_code || "",
    discountAmount: Number(row.discount_amount || 0),
    autoDiscountAmount: Number(row.auto_discount_amount || 0),
    loyaltyPointsUsed: Number(row.loyalty_points_used || 0),
    loyaltyDiscountAmount: Number(row.loyalty_discount_amount || 0),
    tipAmount: Number(row.tip_amount || 0),
    isGift: Boolean(row.is_gift),
    giftMessage: row.gift_message || "",
    giftWrapFee: Number(row.gift_wrap_fee || 0),
    deliveryPreferences: safeJsonParse(row.delivery_preferences_json, []) || [],
    totalAmount: Number(row.total_amount),
    paymentMethod: row.payment_method,
    paymentStatus: row.payment_status,
    paymentRef: row.payment_ref || "",
    emiPlan: row.emi_plan || "",
    payLaterDueAt: row.pay_later_due_at || null,
    refundAmount: Number(row.refund_amount || 0),
    refundRef: row.refund_ref || "",
    refundStatus: row.refund_status || "",
    cancellationReason: row.cancellation_reason || "",
    cancelledItems: safeJsonParse(row.cancelled_items_json, []) || [],
    deliveryProofUrl: row.delivery_proof_url || "",
    // Raw 4-digit OTP is NEVER returned via API; delivered strictly via Email (or SMS).
    otpChannel: getEmailConfig().configured ? "email" : "sms",
    otpSmsStatus: row.otp_sms_status || "pending",
    otpSentAt: row.otp_sent_at || null,
    otpPhoneMasked: maskPhone(otpPhoneTarget),
    otpEmailMasked: maskEmail(row.customer_email || ""),
    otpVerifiedAt: row.otp_verified_at,
    estimatedMinutes: Number(row.estimated_minutes || 30),
    prepMinutes: Number(row.prep_minutes || Math.round(Number(row.estimated_minutes || 30) * 0.55)),
    transitMinutes: Number(row.transit_minutes || Math.max(6, Number(row.estimated_minutes || 30) - Math.round(Number(row.estimated_minutes || 30) * 0.55))),
    acceptedAt: row.accepted_at,
    readyAt: row.ready_at,
    pickedUpAt: row.picked_up_at,
    deliveredAt: row.delivered_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    review: row.review_rating
      ? {
          rating: Number(row.review_rating),
          comment: row.review_comment || "",
          createdAt: row.review_created_at,
        }
      : null,
  };
}

import { Router } from "express";
import crypto from "crypto";
import PDFDocument from "pdfkit";
import { query } from "../db.js";
import { asyncHandler, requireAuth } from "../middleware/auth.js";
import {
  computeOrderEtaBreakdown,
  computeOrderEtaMinutes,
  formatOrderRow,
  generateOrderCode,
  generateOtp,
  getSettingsMap,
  parseCoord,
  safeJsonParse,
  summarizeOrderItems,
  toMysqlDateTime,
} from "../utils/helpers.js";
import { checkGeofence, computeOrderPricing } from "../utils/pricing.js";
import { processOrderRefund } from "../utils/refunds.js";
import { findBestNearestRider } from "../utils/dispatch.js";
import { emitChatMessage, emitOrderUpdate, emitRiderLocation } from "../realtime.js";
import {
  buildOtpEmailHtml,
  createNotification,
  getEmailConfig,
  getSmsConfig,
  maskEmail,
  maskPhone,
  sendEmail,
  sendSms,
} from "../utils/notifications.js";

async function dispatchCustomerOtpSms(orderRow, actorId = null, senderLabel = null) {
  const emailTarget = orderRow.customer_email || "";
  const maskedEmail = maskEmail(emailTarget);
  const phoneTarget = orderRow.recipient_phone || orderRow.customer_phone || "";
  const maskedPhone = maskPhone(phoneTarget);
  const shopName =
    senderLabel ||
    orderRow.vendor_business_name ||
    orderRow.vendor_name ||
    "";
  const agentHint = orderRow.agent_name || "the delivery partner";
  const plainText = shopName
    ? `${shopName} (via HyperDeliv): Your 4-digit handover OTP for order ${orderRow.order_code} is ${orderRow.delivery_otp}. Share this code ONLY with ${agentHint} when receiving your order.`
    : `HyperDeliv: Your 4-digit handover OTP for order ${orderRow.order_code} is ${orderRow.delivery_otp}. Share this code ONLY with ${agentHint} when receiving your order.`;

  const emailCfg = getEmailConfig();
  const smsCfg = getSmsConfig();

  let result = { status: "not_configured", channel: "email", target: maskedEmail, error: "Configure SMTP_USER and SMTP_PASS (Gmail App Password) in .env to send OTP emails." };

  // 1. Primary free channel: Gmail SMTP Email OTP
  if (emailCfg.configured && emailTarget) {
    const emailRes = await sendEmail({
      to: emailTarget,
      subject: `HyperDeliv Delivery OTP for Order ${orderRow.order_code}`,
      text: plainText,
      html: buildOtpEmailHtml({
        shopName: shopName || "HyperDeliv",
        orderCode: orderRow.order_code,
        otp: orderRow.delivery_otp,
        agentName: agentHint,
        dropLocation: orderRow.drop_location,
      }),
    });
    result = { ...emailRes, channel: "email", target: maskedEmail };
  }

  // 2. Fallback to production SMS gateway if email is not configured or failed
  if (result.status !== "sent" && smsCfg.configured && phoneTarget) {
    const smsRes = await sendSms({ to: phoneTarget, body: plainText, otpCode: orderRow.delivery_otp });
    if (smsRes.status === "sent" || !emailCfg.configured) {
      result = { ...smsRes, channel: "sms", target: maskedPhone };
    }
  }

  if (!emailCfg.configured && !smsCfg.configured) {
    result = {
      status: "not_configured",
      channel: "email",
      target: maskedEmail,
      error: "Email OTP is not configured yet. Add SMTP_USER and SMTP_PASS (Gmail App Password) in .env and restart the backend.",
    };
  }

  await query(
    "UPDATE orders SET otp_sms_status = ?, otp_sent_at = CASE WHEN ? = 'sent' THEN NOW() ELSE otp_sent_at END WHERE id = ?",
    [result.status, result.status, orderRow.id]
  );

  const viaLabel = result.channel === "email" ? "Email" : "SMS";
  const senderText = shopName ? `${shopName} (via HyperDeliv ${viaLabel})` : `HyperDeliv ${viaLabel}`;
  const note =
    result.status === "sent"
      ? `${senderText} sent handover OTP to ${result.target}`
      : result.status === "not_configured"
      ? `Handover OTP waiting for Gmail SMTP configuration in .env (SMTP_USER / SMTP_PASS)`
      : `OTP ${viaLabel} delivery failed for ${result.target}`;

  await addEvent(orderRow.id, orderRow.status, note, actorId);
  await createNotification({
    recipientId: orderRow.customer_id,
    orderId: orderRow.id,
    category: "otp_sms",
    title:
      result.status === "sent"
        ? `Handover OTP Sent via ${viaLabel} by ${shopName || "HyperDeliv"}`
        : `OTP ${viaLabel} Status`,
    message:
      result.status === "sent"
        ? `${shopName || "HyperDeliv"} sent the 4-digit handover OTP for order ${orderRow.order_code} to your ${viaLabel.toLowerCase()} (${result.target}). Tell it only to ${agentHint} upon delivery.`
        : result.status === "not_configured"
        ? `${shopName || "HyperDeliv"} triggered the handover OTP for ${orderRow.order_code}. Add SMTP_USER and SMTP_PASS (Gmail App Password) in .env to deliver real OTP emails.`
        : `Could not deliver the OTP ${viaLabel.toLowerCase()} for order ${orderRow.order_code} to ${result.target}. ${result.error || ""}`.trim(),
    channel: result.status === "sent" ? result.channel : "app",
    smsStatus: result.status,
  });

  return result;
}

const router = Router();
router.use(requireAuth);

const ORDER_SELECT = `
  SELECT o.*,
         c.full_name AS customer_name, c.email AS customer_email, c.phone AS customer_phone,
         v.full_name AS vendor_name, v.vendor_business_name, v.phone AS vendor_phone, v.email AS vendor_email,
         a.full_name AS agent_name, a.phone AS agent_phone,
         a.vehicle_type AS agent_vehicle_type, a.vehicle_number AS agent_vehicle_number,
         a.current_lat AS agent_lat, a.current_lng AS agent_lng,
         u.original_name AS upload_original_name, u.mime_type AS upload_mime_type, u.file_size AS upload_file_size,
         r.rating AS review_rating, r.comment AS review_comment, r.created_at AS review_created_at
  FROM orders o
  JOIN users c ON c.id = o.customer_id
  LEFT JOIN users v ON v.id = o.vendor_id
  LEFT JOIN users a ON a.id = o.agent_id
  LEFT JOIN uploads u ON u.id = o.upload_id
  LEFT JOIN reviews r ON r.order_id = o.id
`;

async function findOrderByIdOrCode(idOrCode) {
  const isNumeric = /^\d+$/.test(String(idOrCode));
  const rows = await query(
    `${ORDER_SELECT} WHERE ${isNumeric ? "o.id = ?" : "o.order_code = ?"} LIMIT 1`,
    [isNumeric ? Number(idOrCode) : String(idOrCode)]
  );
  return rows[0] || null;
}

async function addEvent(orderId, status, note, actorId) {
  await query(
    "INSERT INTO order_events (order_id, status, note, actor_id) VALUES (?, ?, ?, ?)",
    [orderId, status, note, actorId || null]
  );
  query("SELECT id, order_code, status, customer_id, vendor_id, agent_id FROM orders WHERE id = ? LIMIT 1", [orderId])
    .then((rows) => {
      if (rows[0]) emitOrderUpdate(rows[0], "order_updated");
    })
    .catch(() => {});
}

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const role = req.user.role;
    const serviceFilter = req.query.serviceType ? String(req.query.serviceType) : null;
    const statusFilter = req.query.status ? String(req.query.status) : null;

    let sql = `${ORDER_SELECT} WHERE 1=1`;
    const params = [];

    if (role === "customer") {
      sql += " AND o.customer_id = ?";
      params.push(req.user.id);
    } else if (role === "food_vendor" || role === "print_vendor") {
      sql += " AND o.vendor_id = ?";
      params.push(req.user.id);
    } else if (role === "agent") {
      if (!req.user.is_approved) {
        return res.json({ orders: [] });
      }
      sql += ` AND (
        o.agent_id = ?
        OR (
          o.agent_id IS NULL
          AND (
            (o.service_type = 'courier' AND o.status = 'pending')
            OR (o.service_type IN ('food', 'print') AND o.status = 'ready_for_pickup')
          )
        )
      )`;
      params.push(req.user.id);
    } else if (role !== "admin") {
      return res.status(403).json({ message: "Forbidden" });
    }

    if (serviceFilter && ["food", "print", "courier"].includes(serviceFilter)) {
      sql += " AND o.service_type = ?";
      params.push(serviceFilter);
    }
    if (statusFilter) {
      sql += " AND o.status = ?";
      params.push(statusFilter);
    }

    sql += " ORDER BY o.created_at DESC LIMIT 200";
    const rows = await query(sql, params);
    return res.json({ orders: rows.map((row) => formatOrderRow(row, req.user)) });
  })
);

router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const order = await findOrderByIdOrCode(req.params.id);
    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }

    const user = req.user;
    const isAgentAvailable =
      user.role === "agent" &&
      user.is_approved &&
      order.agent_id === null &&
      ((order.service_type === "courier" && order.status === "pending") ||
        (order.service_type !== "courier" && order.status === "ready_for_pickup"));

    const canView =
      user.role === "admin" ||
      order.customer_id === user.id ||
      order.vendor_id === user.id ||
      order.agent_id === user.id ||
      isAgentAvailable;

    if (!canView) {
      return res.status(403).json({ message: "You do not have access to this order" });
    }

    const events = await query(
      `SELECT e.id, e.status, e.note, e.created_at, u.full_name AS actor_name
       FROM order_events e
       LEFT JOIN users u ON u.id = e.actor_id
       WHERE e.order_id = ?
       ORDER BY e.created_at ASC, e.id ASC`,
      [order.id]
    );

    return res.json({
      order: {
        ...formatOrderRow(order, user),
        events: events.map((e) => ({
          id: e.id,
          status: e.status,
          note: e.note,
          actorName: e.actor_name || "System",
          createdAt: e.created_at,
        })),
      },
    });
  })
);

router.post(
  "/",
  asyncHandler(async (req, res) => {
    const serviceType = String(req.body.serviceType || "").trim();
    if (!["food", "print", "courier"].includes(serviceType)) {
      return res.status(400).json({ message: "Invalid service type" });
    }

    const settings = await getSettingsMap();
    if (serviceType === "food" && !settings.serviceFoodEnabled) {
      return res.status(400).json({ message: "Food delivery is temporarily paused by admin" });
    }
    if (serviceType === "print" && !settings.servicePrintEnabled) {
      return res.status(400).json({ message: "Document printing is temporarily paused by admin" });
    }
    if (serviceType === "courier" && !settings.serviceCourierEnabled) {
      return res.status(400).json({ message: "Courier service is temporarily paused by admin" });
    }

    const dropLocation = String(req.body.dropLocation || "").trim();
    let pickupLocation = String(req.body.pickupLocation || "").trim();
    const pickupLat = parseCoord(req.body.pickupLat, -90, 90);
    const pickupLng = parseCoord(req.body.pickupLng, -180, 180);
    const dropLat = parseCoord(req.body.dropLat, -90, 90);
    const dropLng = parseCoord(req.body.dropLng, -180, 180);

    // Strict delivery radius geofencing when coordinates are supplied
    const geo = checkGeofence(dropLat, dropLng, settings);
    if (!geo.allowed) {
      return res.status(400).json({
        code: "OUT_OF_DELIVERY_RADIUS",
        distanceKm: geo.distanceKm,
        radiusKm: geo.radiusKm,
        message: `Delivery address is ${geo.distanceKm} km away, outside our ${geo.radiusKm} km service radius.`,
      });
    }
    const recipientName = String(req.body.recipientName || req.user.full_name || "").trim();
    const recipientPhone = String(req.body.recipientPhone || req.user.phone || "").trim();
    const specialInstructions = String(req.body.specialInstructions || "").trim();
    const scheduledFor = toMysqlDateTime(req.body.scheduledFor);
    const paymentMethod = ["cod", "upi", "card", "wallet", "emi", "paylater"].includes(req.body.paymentMethod)
      ? req.body.paymentMethod
      : "cod";
    const emiPlan = paymentMethod === "emi" ? String(req.body.emiPlan || "3 months • 0% interest").slice(0, 60) : null;
    const payLaterDueAt = paymentMethod === "paylater"
      ? new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 19).replace("T", " ")
      : null;

    if (!dropLocation) {
      return res.status(400).json({ message: "Drop-off address is required" });
    }

    let vendorId = null;
    let uploadId = null;
    let itemsPayload = null;
    let subtotal = 0;
    let estimatedMinutes = 30;

    if (serviceType === "food") {
      vendorId = Number(req.body.vendorId);
      const cartItems = Array.isArray(req.body.items) ? req.body.items : [];
      if (!vendorId || cartItems.length === 0) {
        return res.status(400).json({ message: "Select a kitchen and add at least one item" });
      }

      const vendorRows = await query(
        "SELECT id, full_name, vendor_business_name FROM users WHERE id = ? AND role = 'food_vendor' AND is_approved = 1 AND is_active = 1 LIMIT 1",
        [vendorId]
      );
      if (vendorRows.length === 0) {
        return res.status(400).json({ message: "Selected kitchen is unavailable" });
      }

      const verifiedItems = [];
      const stockDecrements = [];
      for (const entry of cartItems) {
        const menuRows = await query(
          "SELECT id, name, price, stock_qty, low_stock_threshold, variants_json, addons_json FROM menu_items WHERE id = ? AND vendor_id = ? AND is_available = 1 LIMIT 1",
          [Number(entry.menuItemId || entry.id), vendorId]
        );
        if (menuRows.length === 0) {
          return res.status(400).json({ message: "One or more menu items are no longer available" });
        }
        const m = menuRows[0];
        const qty = Math.max(1, Math.min(25, Math.floor(Number(entry.quantity) || 1)));
        if (m.stock_qty !== null && m.stock_qty !== undefined && qty > Number(m.stock_qty)) {
          return res.status(409).json({
            code: "INSUFFICIENT_STOCK",
            message: `Only ${m.stock_qty} unit(s) of "${m.name}" left in stock.`,
          });
        }
        if (m.stock_qty !== null && m.stock_qty !== undefined) {
          stockDecrements.push({ id: m.id, name: m.name, qty, threshold: Number(m.low_stock_threshold ?? 5) });
        }
        let unitPrice = Number(m.price);

        const availableVariants = Array.isArray(m.variants_json)
          ? m.variants_json
          : (() => { try { return JSON.parse(m.variants_json || "[]"); } catch { return []; } })();
        let chosenVariant = null;
        if (entry.variantName) {
          const matchedV = availableVariants.find(
            (v) => String(v?.name || "").toLowerCase() === String(entry.variantName).toLowerCase()
          );
          if (matchedV) {
            chosenVariant = String(matchedV.name);
            unitPrice += Number(matchedV.priceDelta || 0);
          }
        }

        const availableAddons = Array.isArray(m.addons_json)
          ? m.addons_json
          : (() => { try { return JSON.parse(m.addons_json || "[]"); } catch { return []; } })();
        const chosenAddons = [];
        if (Array.isArray(entry.addonNames)) {
          for (const reqName of entry.addonNames) {
            const matchedA = availableAddons.find(
              (a) => String(a?.name || "").toLowerCase() === String(reqName).toLowerCase()
            );
            if (matchedA && !chosenAddons.includes(matchedA.name)) {
              chosenAddons.push(String(matchedA.name));
              unitPrice += Math.max(0, Number(matchedA.price || 0));
            }
          }
        }

        unitPrice = Number(unitPrice.toFixed(2));
        subtotal += unitPrice * qty;
        const customTags = [chosenVariant, ...chosenAddons].filter(Boolean);
        const displayName = customTags.length > 0 ? `${m.name} (${customTags.join(", ")})` : m.name;
        verifiedItems.push({
          menuItemId: m.id,
          name: displayName,
          baseName: m.name,
          variantName: chosenVariant,
          addonNames: chosenAddons,
          quantity: qty,
          price: unitPrice,
        });
      }

      itemsPayload = verifiedItems;
      pickupLocation = pickupLocation || vendorRows[0].vendor_business_name || vendorRows[0].full_name;
      estimatedMinutes = 30;
    } else if (serviceType === "print") {
      vendorId = Number(req.body.vendorId);
      uploadId = Number(req.body.uploadId);
      const pages = Math.max(1, Math.min(1000, Math.floor(Number(req.body.pages) || 1)));
      const copies = Math.max(1, Math.min(100, Math.floor(Number(req.body.copies) || 1)));
      const printType = req.body.printType === "color" ? "color" : "bw";
      const binding = Boolean(req.body.binding);
      const doubleSided = Boolean(req.body.doubleSided);

      if (!vendorId || !uploadId) {
        return res.status(400).json({ message: "Select a print shop and upload a document" });
      }

      const shopRows = await query(
        `SELECT u.id, u.full_name, u.vendor_business_name,
                COALESCE(r.bw_per_page, 3.00) AS bw_per_page,
                COALESCE(r.color_per_page, 8.00) AS color_per_page,
                COALESCE(r.binding_fee, 25.00) AS binding_fee
         FROM users u
         LEFT JOIN print_rates r ON r.vendor_id = u.id
         WHERE u.id = ? AND u.role = 'print_vendor' AND u.is_approved = 1 AND u.is_active = 1 LIMIT 1`,
        [vendorId]
      );
      if (shopRows.length === 0) {
        return res.status(400).json({ message: "Selected print shop is unavailable" });
      }

      const uploadRows = await query(
        "SELECT id, original_name FROM uploads WHERE id = ? AND user_id = ? LIMIT 1",
        [uploadId, req.user.id]
      );
      if (uploadRows.length === 0) {
        return res.status(400).json({ message: "Uploaded document was not found" });
      }

      const rate = printType === "color" ? Number(shopRows[0].color_per_page) : Number(shopRows[0].bw_per_page);
      const sheetMultiplier = doubleSided ? 0.9 : 1;
      subtotal = pages * copies * rate * sheetMultiplier + (binding ? Number(shopRows[0].binding_fee) * copies : 0);
      subtotal = Number(subtotal.toFixed(2));

      itemsPayload = {
        fileName: uploadRows[0].original_name,
        pages,
        copies,
        printType,
        doubleSided,
        binding,
        ratePerPage: rate,
      };
      pickupLocation = pickupLocation || shopRows[0].vendor_business_name || shopRows[0].full_name;
      estimatedMinutes = 40;
    } else if (serviceType === "courier") {
      if (!pickupLocation) {
        return res.status(400).json({ message: "Pickup location is required for courier delivery" });
      }
      const parcelSize = ["small", "medium", "large"].includes(req.body.parcelSize)
        ? req.body.parcelSize
        : "small";
      const category = String(req.body.category || "Documents").trim();
      const fragile = Boolean(req.body.fragile);
      const weightKg = Number(req.body.weightKg) > 0 ? Number(req.body.weightKg) : 1;

      const sizeFeeMap = {
        small: settings.courierSmallFee,
        medium: settings.courierMediumFee,
        large: settings.courierLargeFee,
      };
      subtotal = Number((sizeFeeMap[parcelSize] + (fragile ? 15 : 0)).toFixed(2));
      itemsPayload = { parcelSize, category, fragile, weightKg };
      estimatedMinutes = 35;
    }

    const isGift = Boolean(req.body.isGift);
    const giftMessage = isGift ? String(req.body.giftMessage || "").trim().slice(0, 240) : "";
    const deliveryPreferences = Array.isArray(req.body.deliveryPreferences)
      ? req.body.deliveryPreferences.map((p) => String(p).trim().slice(0, 60)).filter(Boolean).slice(0, 8)
      : [];

    const pricing = await computeOrderPricing({
      userRow: req.user,
      settings,
      subtotal,
      serviceType,
      couponCode: req.body.couponCode || "",
      redeemPoints: Number(req.body.redeemPoints || 0),
      tipAmount: Number(req.body.tipAmount || 0),
      isGift,
      dropLat,
      dropLng,
    });
    if (pricing.couponError) {
      return res.status(400).json({ message: pricing.couponError });
    }

    const deliveryFee = pricing.deliveryFee;
    const serviceFee = pricing.serviceFee;
    const totalAmount = pricing.totalAmount;

    let initialPaymentStatus = "pending";
    let initialPaymentRef = null;
    if (paymentMethod === "wallet") {
      const [balRow] = await query("SELECT wallet_balance FROM users WHERE id = ? LIMIT 1", [req.user.id]);
      const currentBal = Number(balRow?.wallet_balance || 0);
      if (currentBal < totalAmount) {
        return res.status(400).json({
          code: "INSUFFICIENT_WALLET",
          message: `Insufficient Wallet balance (₹${currentBal.toFixed(2)} available, ₹${totalAmount.toFixed(2)} required). Top up in Wallet & Billing.`,
        });
      }
      initialPaymentStatus = "paid";
      initialPaymentRef = `WLT-${String(Date.now()).slice(-7)}`;
    }

    const orderCode = generateOrderCode(serviceType);
    const deliveryOtp = generateOtp();
    const etaBreakdown = computeOrderEtaBreakdown({
      serviceType,
      itemsPayload,
      pickupLat,
      pickupLng,
      dropLat,
      dropLng,
    });
    estimatedMinutes = etaBreakdown.totalMinutes;

    const insertResult = await query(
      `INSERT INTO orders
        (order_code, customer_id, vendor_id, service_type, status, pickup_location, pickup_lat, pickup_lng,
         drop_location, drop_lat, drop_lng,
         recipient_name, recipient_phone, scheduled_for, special_instructions, items_json, upload_id,
         subtotal, delivery_fee, distance_fee, surge_fee, surge_reason, service_fee, coupon_code, discount_amount, auto_discount_amount,
         loyalty_points_used, loyalty_discount_amount, tip_amount, is_gift, gift_message, gift_wrap_fee,
         delivery_preferences_json, total_amount, payment_method, payment_status, payment_ref, emi_plan, pay_later_due_at,
         delivery_otp, estimated_minutes, prep_minutes, transit_minutes)
       VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        orderCode,
        req.user.id,
        vendorId,
        serviceType,
        pickupLocation,
        pickupLat,
        pickupLng,
        dropLocation,
        dropLat,
        dropLng,
        recipientName || null,
        recipientPhone || null,
        scheduledFor,
        specialInstructions || null,
        JSON.stringify(itemsPayload),
        uploadId,
        subtotal,
        deliveryFee,
        pricing.distanceFee || 0,
        pricing.surgeFee || 0,
        pricing.surgeReason || null,
        serviceFee,
        pricing.couponCode || null,
        pricing.couponDiscountAmount,
        pricing.autoDiscountAmount,
        pricing.loyaltyPointsUsed,
        pricing.loyaltyDiscountAmount,
        pricing.tipAmount,
        isGift ? 1 : 0,
        giftMessage || null,
        pricing.giftWrapFee,
        JSON.stringify(deliveryPreferences),
        totalAmount,
        paymentMethod,
        initialPaymentStatus,
        initialPaymentRef,
        emiPlan,
        payLaterDueAt,
        deliveryOtp,
        estimatedMinutes,
        etaBreakdown.prepMinutes,
        etaBreakdown.transitMinutes,
      ]
    );

    if (paymentMethod === "wallet") {
      await query("UPDATE users SET wallet_balance = wallet_balance - ? WHERE id = ?", [totalAmount, req.user.id]);
      await query(
        "INSERT INTO wallet_transactions (user_id, order_id, tx_type, amount, category, description) VALUES (?, ?, 'debit', ?, 'order_payment', ?)",
        [req.user.id, insertResult.insertId, totalAmount, `Paid order ${orderCode}`]
      );
      const cashback = Number((totalAmount * 0.02).toFixed(2));
      if (cashback >= 1) {
        await query("UPDATE users SET wallet_balance = wallet_balance + ? WHERE id = ?", [cashback, req.user.id]);
        await query(
          "INSERT INTO wallet_transactions (user_id, order_id, tx_type, amount, category, description) VALUES (?, ?, 'credit', ?, 'cashback', ?)",
          [req.user.id, insertResult.insertId, cashback, `2% wallet cashback on ${orderCode}`]
        );
      }
    }

    if (pricing.appliedCoupon) {
      await query("UPDATE coupons SET used_count = used_count + 1 WHERE id = ?", [pricing.appliedCoupon.id]);
    }
    if (pricing.loyaltyPointsUsed > 0) {
      await query("UPDATE users SET loyalty_points = GREATEST(0, loyalty_points - ?) WHERE id = ?", [
        pricing.loyaltyPointsUsed,
        req.user.id,
      ]);
      await query(
        "INSERT INTO loyalty_transactions (user_id, order_id, delta, reason) VALUES (?, ?, ?, ?)",
        [req.user.id, insertResult.insertId, -pricing.loyaltyPointsUsed, `Redeemed on order ${orderCode}`]
      );
    }
    if (pricing.loyaltyPointsEarned > 0) {
      await query("UPDATE users SET loyalty_points = loyalty_points + ? WHERE id = ?", [
        pricing.loyaltyPointsEarned,
        req.user.id,
      ]);
      await query(
        "INSERT INTO loyalty_transactions (user_id, order_id, delta, reason) VALUES (?, ?, ?, ?)",
        [req.user.id, insertResult.insertId, pricing.loyaltyPointsEarned, `Earned from order ${orderCode}${pricing.isPlus ? " (2x Plus)" : ""}`]
      );
    }

    const displayTz = process.env.DISPLAY_TIMEZONE || "Asia/Kolkata";
    const scheduleNote = scheduledFor
      ? `Scheduled for ${new Date(scheduledFor.replace(" ", "T") + "Z").toLocaleString("en-IN", {
          timeZone: displayTz,
          day: "numeric",
          month: "short",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        })}`
      : "Order placed for ASAP delivery";
    await addEvent(insertResult.insertId, "pending", scheduleNote, req.user.id);

    const created = await findOrderByIdOrCode(insertResult.insertId);
    if (serviceType === "courier") {
      // Courier orders have no vendor, so HyperDeliv sends the handover OTP automatically
      await dispatchCustomerOtpSms(created, req.user.id);
    } else {
      // Food & Print orders: vendor triggers OTP SMS (on agent assignment or manually)
      await query("UPDATE orders SET otp_sms_status = 'awaiting_vendor' WHERE id = ?", [created.id]);
      await addEvent(
        created.id,
        "pending",
        `Waiting for ${created.vendor_name || "vendor"} to accept and send handover OTP via SMS`,
        req.user.id
      );
    }
    const refreshed = await findOrderByIdOrCode(insertResult.insertId);
    // Decrement tracked inventory & emit low-stock alerts
    if (serviceType === "food" && Array.isArray(itemsPayload)) {
      for (const line of itemsPayload) {
        if (!line.menuItemId) continue;
        const [itemRow] = await query("SELECT id, name, stock_qty, low_stock_threshold FROM menu_items WHERE id = ? LIMIT 1", [line.menuItemId]);
        if (!itemRow || itemRow.stock_qty === null || itemRow.stock_qty === undefined) continue;
        const nextQty = Math.max(0, Number(itemRow.stock_qty) - Number(line.quantity || 1));
        await query(
          "UPDATE menu_items SET stock_qty = ?, is_available = CASE WHEN ? <= 0 THEN 0 ELSE is_available END WHERE id = ?",
          [nextQty, nextQty, itemRow.id]
        );
        if (nextQty <= Number(itemRow.low_stock_threshold ?? 5)) {
          await createNotification({
            recipientId: vendorId,
            orderId: insertResult.insertId,
            category: "low_stock",
            title: nextQty === 0 ? `Out of Stock: ${itemRow.name}` : `Low Stock Alert: ${itemRow.name}`,
            message: nextQty === 0
              ? `"${itemRow.name}" reached 0 stock and was paused automatically. Restock in Menu Manager.`
              : `Only ${nextQty} left of "${itemRow.name}" (alert threshold: ${itemRow.low_stock_threshold ?? 5}).`,
            url: "/vendor/menu",
          });
        }
      }
    }
    return res.status(201).json({ order: formatOrderRow(refreshed, req.user) });
  })
);

// Unified Multi-Vendor / Multi-Service Cart Bundle Checkout
router.post(
  "/checkout-bundle",
  asyncHandler(async (req, res) => {
    const settings = await getSettingsMap();
    const dropLocation = String(req.body.dropLocation || "").trim();
    const dropLat = parseCoord(req.body.dropLat, -90, 90);
    const dropLng = parseCoord(req.body.dropLng, -180, 180);
    const scheduledFor = toMysqlDateTime(req.body.scheduledFor);
    const specialInstructions = String(req.body.specialInstructions || "").trim();
    const paymentMethod = ["cod", "upi", "card", "wallet", "emi", "paylater"].includes(req.body.paymentMethod) ? req.body.paymentMethod : "cod";
    const emiPlan = paymentMethod === "emi" ? String(req.body.emiPlan || "3 months • 0% interest").slice(0, 60) : null;
    const payLaterDueAt = paymentMethod === "paylater"
      ? new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 19).replace("T", " ")
      : null;
    const isGift = Boolean(req.body.isGift);
    const giftMessage = isGift ? String(req.body.giftMessage || "").trim().slice(0, 240) : "";
    const deliveryPreferences = Array.isArray(req.body.deliveryPreferences)
      ? req.body.deliveryPreferences.map((p) => String(p).trim().slice(0, 60)).filter(Boolean).slice(0, 8)
      : [];

    if (!dropLocation) return res.status(400).json({ message: "Delivery address is required" });
    const geo = checkGeofence(dropLat, dropLng, settings);
    if (!geo.allowed) {
      return res.status(400).json({
        code: "OUT_OF_DELIVERY_RADIUS",
        distanceKm: geo.distanceKm,
        radiusKm: geo.radiusKm,
        message: `Delivery address is ${geo.distanceKm} km away, outside our ${geo.radiusKm} km service radius.`,
      });
    }

    const foodGroups = Array.isArray(req.body.foodGroups) ? req.body.foodGroups : [];
    const printJob = req.body.printJob || null;
    const courierJob = req.body.courierJob || null;

    const specs = [];
    for (const grp of foodGroups) {
      const vendorId = Number(grp?.vendorId);
      const rawItems = Array.isArray(grp?.items) ? grp.items : [];
      if (!vendorId || rawItems.length === 0) continue;
      const vRows = await query(
        "SELECT id, full_name, vendor_business_name FROM users WHERE id = ? AND role = 'food_vendor' AND is_approved = 1 AND is_active = 1 LIMIT 1",
        [vendorId]
      );
      if (vRows.length === 0) return res.status(400).json({ message: "One of the selected kitchens is unavailable" });
      const verified = [];
      let sub = 0;
      for (const entry of rawItems) {
        const mRows = await query(
          "SELECT id, name, price, variants_json, addons_json FROM menu_items WHERE id = ? AND vendor_id = ? AND is_available = 1 LIMIT 1",
          [Number(entry.menuItemId || entry.id), vendorId]
        );
        if (mRows.length === 0) return res.status(400).json({ message: "One or more menu items are unavailable" });
        const m = mRows[0];
        const qty = Math.max(1, Math.min(25, Math.floor(Number(entry.quantity) || 1)));
        let unitPrice = Number(m.price);
        const variants = safeJsonParse(m.variants_json, []) || [];
        let chosenV = null;
        if (entry.variantName) {
          const mv = variants.find((v) => String(v?.name).toLowerCase() === String(entry.variantName).toLowerCase());
          if (mv) { chosenV = String(mv.name); unitPrice += Number(mv.priceDelta || 0); }
        }
        const addons = safeJsonParse(m.addons_json, []) || [];
        const chosenA = [];
        if (Array.isArray(entry.addonNames)) {
          for (const an of entry.addonNames) {
            const ma = addons.find((a) => String(a?.name).toLowerCase() === String(an).toLowerCase());
            if (ma && !chosenA.includes(ma.name)) { chosenA.push(String(ma.name)); unitPrice += Number(ma.price || 0); }
          }
        }
        unitPrice = Number(unitPrice.toFixed(2));
        sub += unitPrice * qty;
        const tags = [chosenV, ...chosenA].filter(Boolean);
        verified.push({
          menuItemId: m.id,
          name: tags.length ? `${m.name} (${tags.join(", ")})` : m.name,
          baseName: m.name,
          variantName: chosenV,
          addonNames: chosenA,
          quantity: qty,
          price: unitPrice,
        });
      }
      specs.push({
        serviceType: "food",
        vendorId,
        pickupLocation: vRows[0].vendor_business_name || vRows[0].full_name,
        pickupLat: null,
        pickupLng: null,
        dropLocation,
        dropLat,
        dropLng,
        recipientName: req.user.full_name,
        recipientPhone: req.user.phone || null,
        uploadId: null,
        itemsPayload: verified,
        subtotal: Number(sub.toFixed(2)),
      });
    }

    if (printJob && printJob.vendorId && printJob.uploadId) {
      const shopRows = await query(
        `SELECT u.id, u.full_name, u.vendor_business_name,
                COALESCE(r.bw_per_page, 3.00) AS bw_per_page,
                COALESCE(r.color_per_page, 8.00) AS color_per_page,
                COALESCE(r.binding_fee, 25.00) AS binding_fee
         FROM users u LEFT JOIN print_rates r ON r.vendor_id = u.id
         WHERE u.id = ? AND u.role = 'print_vendor' AND u.is_approved = 1 AND u.is_active = 1 LIMIT 1`,
        [Number(printJob.vendorId)]
      );
      const uRows = await query("SELECT id, original_name FROM uploads WHERE id = ? AND user_id = ? LIMIT 1", [
        Number(printJob.uploadId), req.user.id,
      ]);
      if (shopRows.length && uRows.length) {
        const s = shopRows[0];
        const pages = Math.max(1, Math.min(1000, Number(printJob.pages) || 1));
        const copies = Math.max(1, Math.min(100, Number(printJob.copies) || 1));
        const isColor = printJob.printType === "color";
        const rate = isColor ? Number(s.color_per_page) : Number(s.bw_per_page);
        const sub = Number(
          (pages * copies * rate * (printJob.doubleSided ? 0.9 : 1) + (printJob.binding ? Number(s.binding_fee) * copies : 0)).toFixed(2)
        );
        specs.push({
          serviceType: "print",
          vendorId: s.id,
          pickupLocation: s.vendor_business_name || s.full_name,
          pickupLat: null,
          pickupLng: null,
          dropLocation,
          dropLat,
          dropLng,
          recipientName: req.user.full_name,
          recipientPhone: req.user.phone || null,
          uploadId: uRows[0].id,
          itemsPayload: {
            fileName: uRows[0].original_name,
            pages,
            copies,
            printType: isColor ? "color" : "bw",
            doubleSided: Boolean(printJob.doubleSided),
            binding: Boolean(printJob.binding),
          },
          subtotal: sub,
        });
      }
    }

    if (courierJob && courierJob.pickupLocation && courierJob.dropLocation) {
      const pSize = ["small", "medium", "large"].includes(courierJob.parcelSize) ? courierJob.parcelSize : "small";
      const sizeFeeMap = { small: settings.courierSmallFee, medium: settings.courierMediumFee, large: settings.courierLargeFee };
      const sub = Number((sizeFeeMap[pSize] + (courierJob.fragile ? 15 : 0)).toFixed(2));
      specs.push({
        serviceType: "courier",
        vendorId: null,
        pickupLocation: String(courierJob.pickupLocation),
        pickupLat: parseCoord(courierJob.pickupLat, -90, 90),
        pickupLng: parseCoord(courierJob.pickupLng, -180, 180),
        dropLocation: String(courierJob.dropLocation),
        dropLat: parseCoord(courierJob.dropLat, -90, 90) ?? dropLat,
        dropLng: parseCoord(courierJob.dropLng, -180, 180) ?? dropLng,
        recipientName: String(courierJob.recipientName || req.user.full_name),
        recipientPhone: String(courierJob.recipientPhone || req.user.phone || ""),
        uploadId: null,
        itemsPayload: {
          parcelSize: pSize,
          category: String(courierJob.category || "Documents"),
          fragile: Boolean(courierJob.fragile),
          weightKg: Number(courierJob.weightKg) || 1,
        },
        subtotal: sub,
      });
    }

    if (specs.length === 0) {
      return res.status(400).json({ message: "Your cart is empty" });
    }

    const combinedSubtotal = Number(specs.reduce((s, sp) => s + sp.subtotal, 0).toFixed(2));
    const pricing = await computeOrderPricing({
      userRow: req.user,
      settings,
      subtotal: combinedSubtotal,
      serviceType: specs.length === 1 ? specs[0].serviceType : "bundle",
      couponCode: req.body.couponCode || "",
      redeemPoints: Number(req.body.redeemPoints || 0),
      tipAmount: Number(req.body.tipAmount || 0),
      isGift,
    });
    if (pricing.couponError) {
      return res.status(400).json({ message: pricing.couponError });
    }

    const bundleId = `BND-${String(Date.now()).slice(-6)}`;
    let bundlePaymentStatus = "pending";
    let bundlePaymentRef = null;
    if (paymentMethod === "wallet") {
      const [balRow] = await query("SELECT wallet_balance FROM users WHERE id = ? LIMIT 1", [req.user.id]);
      const currentBal = Number(balRow?.wallet_balance || 0);
      if (currentBal < pricing.totalAmount) {
        return res.status(400).json({
          code: "INSUFFICIENT_WALLET",
          message: `Insufficient Wallet balance (₹${currentBal.toFixed(2)} available, ₹${pricing.totalAmount.toFixed(2)} required). Top up in Wallet & Billing.`,
        });
      }
      bundlePaymentStatus = "paid";
      bundlePaymentRef = `WLT-${String(Date.now()).slice(-7)}`;
    }
    const createdOrders = [];

    for (let i = 0; i < specs.length; i++) {
      const sp = specs[i];
      const isPrimary = i === 0;
      const orderCode = generateOrderCode(sp.serviceType);
      const otp = generateOtp();
      const eta = computeOrderEtaMinutes({
        serviceType: sp.serviceType,
        itemsPayload: sp.itemsPayload,
        pickupLat: sp.pickupLat,
        pickupLng: sp.pickupLng,
        dropLat: sp.dropLat,
        dropLng: sp.dropLng,
      });
      // Apply shared delivery fee, service fee, discounts, gift wrap, and tip on the primary order in the bundle
      const ordDelivery = isPrimary ? pricing.deliveryFee : 0;
      const ordService = isPrimary ? pricing.serviceFee : 0;
      const ordAuto = isPrimary ? pricing.autoDiscountAmount : 0;
      const ordCoupon = isPrimary ? pricing.couponDiscountAmount : 0;
      const ordLoyaltyUsed = isPrimary ? pricing.loyaltyPointsUsed : 0;
      const ordLoyaltyDisc = isPrimary ? pricing.loyaltyDiscountAmount : 0;
      const ordTip = isPrimary ? pricing.tipAmount : 0;
      const ordGiftFee = isPrimary ? pricing.giftWrapFee : 0;
      const ordTotal = Number(
        Math.max(1, sp.subtotal + ordDelivery + ordService + ordTip + ordGiftFee - ordAuto - ordCoupon - ordLoyaltyDisc).toFixed(2)
      );

      const ins = await query(
        `INSERT INTO orders
          (order_code, bundle_id, customer_id, vendor_id, service_type, status, pickup_location, pickup_lat, pickup_lng,
           drop_location, drop_lat, drop_lng, recipient_name, recipient_phone, scheduled_for, special_instructions,
           items_json, upload_id, subtotal, delivery_fee, service_fee, coupon_code, discount_amount,
           auto_discount_amount, loyalty_points_used, loyalty_discount_amount, tip_amount, is_gift, gift_message,
           gift_wrap_fee, delivery_preferences_json, total_amount, payment_method, payment_status, payment_ref,
           emi_plan, pay_later_due_at, delivery_otp, otp_sms_status, estimated_minutes)
         VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          orderCode, bundleId, req.user.id, sp.vendorId, sp.serviceType,
          sp.pickupLocation, sp.pickupLat, sp.pickupLng, sp.dropLocation, sp.dropLat, sp.dropLng,
          sp.recipientName || null, sp.recipientPhone || null, scheduledFor, specialInstructions || null,
          JSON.stringify(sp.itemsPayload), sp.uploadId, sp.subtotal, ordDelivery, ordService,
          isPrimary ? pricing.couponCode || null : null, ordCoupon, ordAuto, ordLoyaltyUsed, ordLoyaltyDisc,
          ordTip, isGift ? 1 : 0, giftMessage || null, ordGiftFee, JSON.stringify(deliveryPreferences),
          ordTotal, paymentMethod, bundlePaymentStatus, bundlePaymentRef, emiPlan, payLaterDueAt,
          otp, sp.serviceType === "courier" ? "pending" : "awaiting_vendor", eta,
        ]
      );

      await addEvent(ins.insertId, "pending", specs.length > 1 ? `Placed in unified cart bundle ${bundleId}` : "Order placed", req.user.id);
      const found = await findOrderByIdOrCode(ins.insertId);
      if (sp.serviceType === "courier") {
        await dispatchCustomerOtpSms(found, req.user.id);
      }
      createdOrders.push(formatOrderRow(found, req.user));
    }

    if (paymentMethod === "wallet") {
      await query("UPDATE users SET wallet_balance = GREATEST(0, wallet_balance - ?) WHERE id = ?", [
        pricing.totalAmount,
        req.user.id,
      ]);
      await query(
        "INSERT INTO wallet_transactions (user_id, order_id, tx_type, amount, category, description) VALUES (?, ?, 'debit', ?, 'order_payment', ?)",
        [req.user.id, createdOrders[0]?.id || null, pricing.totalAmount, `Paid bundle ${bundleId}`]
      );
      const cashback = Number((pricing.totalAmount * 0.02).toFixed(2));
      if (cashback >= 1) {
        await query("UPDATE users SET wallet_balance = wallet_balance + ? WHERE id = ?", [cashback, req.user.id]);
        await query(
          "INSERT INTO wallet_transactions (user_id, order_id, tx_type, amount, category, description) VALUES (?, ?, 'credit', ?, 'cashback', ?)",
          [req.user.id, createdOrders[0]?.id || null, cashback, `2% wallet cashback on bundle ${bundleId}`]
        );
      }
    }

    if (pricing.appliedCoupon) {
      await query("UPDATE coupons SET used_count = used_count + 1 WHERE id = ?", [pricing.appliedCoupon.id]);
    }
    if (pricing.loyaltyPointsUsed > 0) {
      await query("UPDATE users SET loyalty_points = GREATEST(0, loyalty_points - ?) WHERE id = ?", [
        pricing.loyaltyPointsUsed, req.user.id,
      ]);
      await query(
        "INSERT INTO loyalty_transactions (user_id, delta, reason) VALUES (?, ?, ?)",
        [req.user.id, -pricing.loyaltyPointsUsed, `Redeemed on bundle ${bundleId}`]
      );
    }
    if (pricing.loyaltyPointsEarned > 0) {
      await query("UPDATE users SET loyalty_points = loyalty_points + ? WHERE id = ?", [
        pricing.loyaltyPointsEarned, req.user.id,
      ]);
      await query(
        "INSERT INTO loyalty_transactions (user_id, delta, reason) VALUES (?, ?, ?)",
        [req.user.id, pricing.loyaltyPointsEarned, `Earned from bundle ${bundleId}${pricing.isPlus ? " (2x Plus)" : ""}`]
      );
    }

    return res.status(201).json({
      bundleId,
      orders: createdOrders,
      summary: {
        combinedSubtotal,
        totalAmount: pricing.totalAmount,
        deliveryFee: pricing.deliveryFee,
        serviceFee: pricing.serviceFee,
        autoDiscountAmount: pricing.autoDiscountAmount,
        couponDiscountAmount: pricing.couponDiscountAmount,
        loyaltyDiscountAmount: pricing.loyaltyDiscountAmount,
        loyaltyPointsEarned: pricing.loyaltyPointsEarned,
        tipAmount: pricing.tipAmount,
        giftWrapFee: pricing.giftWrapFee,
      },
    });
  })
);

// 1-Click Reorder ("Buy Again")
router.post(
  "/:id/reorder",
  asyncHandler(async (req, res) => {
    const order = await findOrderByIdOrCode(req.params.id);
    if (!order) return res.status(404).json({ message: "Order not found" });
    if (order.customer_id !== req.user.id && req.user.role !== "admin") {
      return res.status(403).json({ message: "Not authorized to reorder this order" });
    }

    const items = safeJsonParse(order.items_json, null);
    if (order.service_type === "food" && Array.isArray(items)) {
      const kRows = await query(
        "SELECT id, full_name, vendor_business_name, bio, is_online FROM users WHERE id = ? AND role = 'food_vendor' AND is_approved = 1 AND is_active = 1 LIMIT 1",
        [order.vendor_id]
      );
      if (kRows.length === 0) return res.status(400).json({ message: "That kitchen is currently unavailable" });
      const kitchen = {
        id: kRows[0].id,
        name: kRows[0].vendor_business_name || kRows[0].full_name,
        bio: kRows[0].bio || "",
        isOnline: Boolean(kRows[0].is_online),
      };
      const hydrated = [];
      for (const entry of items) {
        const lookupName = entry.baseName || String(entry.name || "").split(" (")[0];
        const mRows = entry.menuItemId
          ? await query("SELECT * FROM menu_items WHERE id = ? AND is_available = 1 LIMIT 1", [Number(entry.menuItemId)])
          : await query("SELECT * FROM menu_items WHERE vendor_id = ? AND name = ? AND is_available = 1 LIMIT 1", [order.vendor_id, lookupName]);
        if (mRows.length === 0) continue;
        const m = mRows[0];
        const variants = safeJsonParse(m.variants_json, []) || [];
        const addons = safeJsonParse(m.addons_json, []) || [];
        const chosenVariant = entry.variantName
          ? variants.find((v) => String(v?.name).toLowerCase() === String(entry.variantName).toLowerCase()) || null
          : null;
        const chosenAddons = Array.isArray(entry.addonNames)
          ? addons.filter((a) => entry.addonNames.some((n) => String(n).toLowerCase() === String(a?.name).toLowerCase()))
          : [];
        hydrated.push({
          dish: {
            id: m.id,
            vendorId: m.vendor_id,
            name: m.name,
            category: m.category,
            price: Number(m.price),
            isVeg: Boolean(m.is_veg),
            imageUrl: m.image_url || "",
          },
          variant: chosenVariant,
          addons: chosenAddons,
          qty: Number(entry.quantity || 1),
        });
      }
      if (hydrated.length === 0) {
        return res.status(400).json({ message: "None of the dishes from this order are currently available" });
      }
      return res.json({ serviceType: "food", kitchen, items: hydrated });
    }

    if (order.service_type === "courier" && items) {
      return res.json({
        serviceType: "courier",
        courier: {
          pickupLocation: order.pickup_location,
          dropLocation: order.drop_location,
          recipientName: order.recipient_name || "",
          recipientPhone: order.recipient_phone || "",
          parcelSize: items.parcelSize || "small",
          category: items.category || "Documents",
          weightKg: String(items.weightKg || 1),
          fragile: Boolean(items.fragile),
        },
      });
    }

    return res.status(400).json({ message: "Print orders require uploading a fresh document. Opening Print Studio." });
  })
);

router.post(
  "/:id/accept",
  asyncHandler(async (req, res) => {
    const order = await findOrderByIdOrCode(req.params.id);
    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }

    const user = req.user;
    if (user.role === "food_vendor" || user.role === "print_vendor") {
      if (!user.is_approved) {
        return res.status(403).json({ message: "Your vendor account is awaiting admin approval" });
      }
      if (order.vendor_id !== user.id) {
        return res.status(403).json({ message: "This order belongs to another vendor" });
      }
      if (order.status !== "pending") {
        return res.status(400).json({ message: "Only pending orders can be accepted" });
      }

      await query("UPDATE orders SET status = 'accepted', accepted_at = NOW() WHERE id = ?", [order.id]);
      const vendorLabel = user.vendor_business_name || user.full_name;
      await addEvent(
        order.id,
        "accepted",
        `${vendorLabel} accepted the order`,
        user.id
      );

      // Automatically send the 4-digit handover OTP to the customer's registered email when vendor accepts
      let otpSms = null;
      try {
        const acceptedRow = await findOrderByIdOrCode(order.id);
        if (acceptedRow && acceptedRow.otp_sms_status !== "sent") {
          otpSms = await dispatchCustomerOtpSms(acceptedRow, user.id, vendorLabel);
        }
      } catch (err) {
        console.error("Auto-OTP dispatch on accept failed:", err.message);
        otpSms = { status: "failed", channel: "email", error: err.message };
      }

      const updated = await findOrderByIdOrCode(order.id);
      return res.json({
        order: formatOrderRow(updated, user),
        otpSms: otpSms ? { status: otpSms.status, channel: otpSms.channel || "email", error: otpSms.error || null } : null,
      });
    } else if (user.role === "agent") {
      if (!user.is_approved) {
        return res.status(403).json({ message: "Your agent account is awaiting admin approval" });
      }
      if (order.agent_id && order.agent_id !== user.id) {
        return res.status(409).json({ message: "Another agent already claimed this delivery" });
      }

      const canClaimCourier = order.service_type === "courier" && order.status === "pending";
      const canClaimVendorReady = order.service_type !== "courier" && order.status === "ready_for_pickup";

      if (!canClaimCourier && !canClaimVendorReady) {
        return res.status(400).json({ message: "This delivery is not ready to claim yet" });
      }

      const nextStatus = order.service_type === "courier" ? "accepted" : "picked_up";
      const extraCol = order.service_type === "courier" ? "accepted_at = NOW()" : "picked_up_at = NOW()";
      const updateResult = await query(
        `UPDATE orders SET agent_id = ?, status = ?, ${extraCol} WHERE id = ? AND (agent_id IS NULL OR agent_id = ?)`,
        [user.id, nextStatus, order.id, user.id]
      );
      if (updateResult.affectedRows === 0) {
        return res.status(409).json({ message: "Delivery was just claimed by another agent" });
      }
      await addEvent(
        order.id,
        nextStatus,
        order.service_type === "courier"
          ? `Delivery agent ${user.full_name} accepted parcel pickup`
          : `Delivery agent ${user.full_name} picked up the order`,
        user.id
      );
    } else {
      return res.status(403).json({ message: "Only vendors or delivery agents can accept orders" });
    }

    const updated = await findOrderByIdOrCode(order.id);
    return res.json({ order: formatOrderRow(updated, user) });
  })
);

router.patch(
  "/:id/status",
  asyncHandler(async (req, res) => {
    const order = await findOrderByIdOrCode(req.params.id);
    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }

    const nextStatus = String(req.body.status || "").trim();
    const user = req.user;

    const vendorAllowed = {
      accepted: ["preparing", "ready_for_pickup"],
      preparing: ["ready_for_pickup"],
    };

    const agentAllowed = {
      accepted: ["picked_up", "out_for_delivery"],
      ready_for_pickup: ["picked_up", "out_for_delivery"],
      picked_up: ["out_for_delivery"],
    };

    let timestampSql = "";
    let note = `Status updated to ${nextStatus.replaceAll("_", " ")}`;

    if (user.role === "admin") {
      const validStatuses = [
        "pending",
        "accepted",
        "preparing",
        "ready_for_pickup",
        "picked_up",
        "out_for_delivery",
        "cancelled",
      ];
      if (!validStatuses.includes(nextStatus)) {
        return res.status(400).json({ message: "Use OTP verification to mark delivered or select a valid status" });
      }
    } else if (user.role === "food_vendor" || user.role === "print_vendor") {
      if (order.vendor_id !== user.id) {
        return res.status(403).json({ message: "Not authorized for this order" });
      }
      if (!vendorAllowed[order.status]?.includes(nextStatus)) {
        if (order.status === "ready_for_pickup" && nextStatus === "out_for_delivery") {
          return res.status(403).json({
            message: "Vendors cannot dispatch orders directly. Contact and assign a delivery agent instead.",
          });
        }
        return res.status(400).json({ message: `Cannot move order from ${order.status} to ${nextStatus}` });
      }
      if (nextStatus === "preparing") {
        note = order.service_type === "print" ? "Document printing in progress" : "Meal preparation in progress";
      } else if (nextStatus === "ready_for_pickup") {
        timestampSql = ", ready_at = NOW()";
        note =
          order.service_type === "print"
            ? "Printout ready for pickup"
            : "Meal packed and ready for pickup";
      } else if (nextStatus === "out_for_delivery") {
        timestampSql = ", picked_up_at = NOW()";
        note = "Order dispatched for delivery by vendor";
      }
    } else if (user.role === "agent") {
      if (order.agent_id !== user.id) {
        return res.status(403).json({ message: "You are not assigned to this delivery" });
      }
      if (!agentAllowed[order.status]?.includes(nextStatus)) {
        return res.status(400).json({ message: `Cannot move delivery from ${order.status} to ${nextStatus}` });
      }
      if (nextStatus === "picked_up") {
        timestampSql = ", picked_up_at = NOW()";
        note = `${user.full_name} picked up the package`;
      } else if (nextStatus === "out_for_delivery") {
        timestampSql = order.picked_up_at ? "" : ", picked_up_at = NOW()";
        note = `${user.full_name} is on the way to the drop location`;
      }
    } else {
      return res.status(403).json({ message: "Not allowed to change order status" });
    }

    await query(`UPDATE orders SET status = ? ${timestampSql} WHERE id = ?`, [nextStatus, order.id]);
    await addEvent(order.id, nextStatus, req.body.note ? String(req.body.note).slice(0, 200) : note, user.id);

    const updated = await findOrderByIdOrCode(order.id);
    if (nextStatus === "out_for_delivery" && updated.otp_sms_status !== "sent") {
      await dispatchCustomerOtpSms(updated, user.id);
    }
    const finalOrder = await findOrderByIdOrCode(order.id);
    return res.json({ order: formatOrderRow(finalOrder, user) });
  })
);

router.post(
  "/:id/verify-otp",
  asyncHandler(async (req, res) => {
    const order = await findOrderByIdOrCode(req.params.id);
    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }

    const user = req.user;
    if (user.role === "food_vendor" || user.role === "print_vendor") {
      return res.status(403).json({
        message: "Vendors cannot deliver orders directly. Assign a delivery agent to complete delivery and verify OTP.",
      });
    }

    const isAuthorized =
      user.role === "admin" ||
      (user.role === "agent" && order.agent_id === user.id);

    if (!isAuthorized) {
      return res.status(403).json({ message: "Not authorized to verify this delivery" });
    }
    if (order.status === "delivered") {
      return res.status(400).json({ message: "Order has already been delivered" });
    }
    if (order.status === "cancelled") {
      return res.status(400).json({ message: "Cancelled orders cannot be delivered" });
    }

    const otp = String(req.body.otp || "").trim();
    if (!/^\d{4}$/.test(otp) || otp !== String(order.delivery_otp)) {
      return res.status(400).json({ message: "Invalid 4-digit OTP. Please confirm with the customer." });
    }

    await query(
      `UPDATE orders
       SET status = 'delivered',
           otp_verified_at = NOW(),
           delivered_at = NOW(),
           payment_status = CASE WHEN payment_method = 'cod' THEN 'paid' ELSE payment_status END
       WHERE id = ?`,
      [order.id]
    );
    await addEvent(order.id, "delivered", "Delivered and verified with customer SMS OTP", user.id);

    const updated = await findOrderByIdOrCode(order.id);

    // Auto-share delivery completion confirmation from Delivery Agent -> Vendor
    if (updated.vendor_id) {
      const paymentSummary =
        updated.payment_method === "cod"
          ? `COD collected: ₹${Number(updated.total_amount).toFixed(2)}`
          : `Online payment: ${String(updated.payment_status).toUpperCase()}`;

      const vendorMsg = `Order ${updated.order_code} was delivered to ${updated.customer_name} (${updated.drop_location}) by ${user.full_name} and verified via customer SMS OTP. ${paymentSummary}.`;

      let vendorSmsStatus = null;
      if (updated.vendor_email && getEmailConfig().configured) {
        const emRes = await sendEmail({
          to: updated.vendor_email,
          subject: `HyperDeliv Delivery Confirmed: ${updated.order_code}`,
          text: `${vendorMsg}\n\nVerified via customer handover OTP at ${new Date(updated.delivered_at || Date.now()).toLocaleString()}.`,
        });
        vendorSmsStatus = emRes.status;
      } else if (updated.vendor_phone && getSmsConfig().configured) {
        const smsRes = await sendSms({ to: updated.vendor_phone, body: `HyperDeliv: ${vendorMsg}` });
        vendorSmsStatus = smsRes.status;
      }

      await createNotification({
        recipientId: updated.vendor_id,
        orderId: updated.id,
        category: "delivery_confirmed",
        title: `Delivered: ${updated.order_code} (OTP Verified)`,
        message: vendorMsg,
        payload: {
          orderCode: updated.order_code,
          customerName: updated.customer_name,
          dropLocation: updated.drop_location,
          agentName: user.full_name,
          agentPhone: user.phone || "",
          deliveredAt: updated.delivered_at,
          otpVerified: true,
          paymentMethod: updated.payment_method,
          paymentStatus: updated.payment_status,
          totalAmount: Number(updated.total_amount),
          itemsSummary: summarizeOrderItems(updated),
        },
        channel: vendorSmsStatus === "sent" ? "sms" : "app",
        smsStatus: vendorSmsStatus,
      });

      await addEvent(
        order.id,
        "delivered",
        `Delivery completion details automatically shared with ${updated.vendor_name || "vendor"}`,
        user.id
      );
    }

    // Notify Customer too
    await createNotification({
      recipientId: updated.customer_id,
      orderId: updated.id,
      category: "order_delivered",
      title: `Order ${updated.order_code} Delivered`,
      message: `Your order has been handed over by ${user.full_name} and confirmed with your SMS OTP. Enjoy!`,
      payload: {
        orderCode: updated.order_code,
        agentName: user.full_name,
        deliveredAt: updated.delivered_at,
      },
      channel: "app",
    });

    return res.json({ order: formatOrderRow(updated, user) });
  })
);

router.post(
  "/:id/assign-agent",
  asyncHandler(async (req, res) => {
    const order = await findOrderByIdOrCode(req.params.id);
    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }

    const user = req.user;
    const isVendorOwner =
      (user.role === "food_vendor" || user.role === "print_vendor") &&
      order.vendor_id === user.id;

    if (!isVendorOwner && user.role !== "admin") {
      return res.status(403).json({ message: "Not authorized to assign a delivery agent to this order" });
    }

    if (!["accepted", "preparing", "ready_for_pickup"].includes(order.status)) {
      return res.status(400).json({
        message: "Delivery agents can only be assigned to accepted, preparing, or ready-for-pickup orders",
      });
    }

    const agentId = Number(req.body.agentId);
    if (!agentId) {
      return res.status(400).json({ message: "Please select a delivery agent" });
    }

    const agentRows = await query(
      "SELECT id, full_name, email, phone, vehicle_type, vehicle_number FROM users WHERE id = ? AND role = 'agent' AND is_approved = 1 AND is_active = 1 LIMIT 1",
      [agentId]
    );
    if (agentRows.length === 0) {
      return res.status(404).json({ message: "Selected delivery agent is unavailable" });
    }

    const agent = agentRows[0];
    await query("UPDATE orders SET agent_id = ? WHERE id = ?", [agent.id, order.id]);
    const vendorLabel = user.vendor_business_name || user.full_name;
    const itemsSummary = summarizeOrderItems(order);

    await addEvent(
      order.id,
      order.status,
      `${vendorLabel} assigned ${agent.full_name} & automatically shared customer delivery details`,
      user.id
    );

    // Auto-share customer details from Vendor -> Delivery Agent
    const custPhone = order.recipient_phone || order.customer_phone || "Not provided";
    const agentMsg = `New delivery ${order.order_code} from ${vendorLabel}. Customer: ${order.customer_name} (${custPhone}). Drop-off: ${order.drop_location}.`;
    let agentSmsStatus = null;
    if (agent.email && getEmailConfig().configured) {
      const emRes = await sendEmail({
        to: agent.email,
        subject: `HyperDeliv New Delivery Assignment: ${order.order_code}`,
        text: `${agentMsg}\nPickup: ${order.pickup_location}\nItems: ${itemsSummary}\nPayment: ${String(order.payment_method).toUpperCase()} (${String(order.payment_status).toUpperCase()}) • ₹${Number(order.total_amount).toFixed(2)}\n${order.special_instructions ? `Instructions: ${order.special_instructions}` : ""}`,
      });
      agentSmsStatus = emRes.status;
    } else if (agent.phone && getSmsConfig().configured) {
      const smsRes = await sendSms({ to: agent.phone, body: `HyperDeliv: ${agentMsg}` });
      agentSmsStatus = smsRes.status;
    }

    await createNotification({
      recipientId: agent.id,
      orderId: order.id,
      category: "agent_assignment",
      title: `Delivery Assigned: ${order.order_code}`,
      message: `${vendorLabel} shared customer delivery details for ${order.order_code}.`,
      payload: {
        orderCode: order.order_code,
        vendorName: vendorLabel,
        vendorPhone: order.vendor_phone || user.phone || "",
        customerName: order.customer_name,
        customerPhone: custPhone,
        pickupLocation: order.pickup_location,
        dropLocation: order.drop_location,
        itemsSummary,
        specialInstructions: order.special_instructions || "",
        paymentMethod: order.payment_method,
        paymentStatus: order.payment_status,
        totalAmount: Number(order.total_amount),
      },
      channel: agentSmsStatus === "sent" ? "sms" : "app",
      smsStatus: agentSmsStatus,
    });

    // Notify Customer that agent was assigned (with agent name/vehicle/phone)
    await createNotification({
      recipientId: order.customer_id,
      orderId: order.id,
      category: "agent_assigned_customer",
      title: `Delivery Partner Assigned: ${order.order_code}`,
      message: `${agent.full_name} (${agent.vehicle_type || "Two-wheeler"}) will pick up your order from ${vendorLabel} and deliver it to you.`,
      payload: {
        orderCode: order.order_code,
        agentName: agent.full_name,
        agentPhone: agent.phone || "",
        vehicleType: agent.vehicle_type || "",
        vehicleNumber: agent.vehicle_number || "",
      },
      channel: "app",
    });

    const shouldSendOtp = Boolean(req.body.sendOtp);
    let otpSms = null;
    if (shouldSendOtp) {
      const withAgent = await findOrderByIdOrCode(order.id);
      otpSms = await dispatchCustomerOtpSms(withAgent, user.id, vendorLabel);
    }

    const updated = await findOrderByIdOrCode(order.id);
    return res.json({
      order: formatOrderRow(updated, user),
      otpSms: otpSms ? { status: otpSms.status, error: otpSms.error || null } : null,
    });
  })
);

router.post(
  "/:id/send-otp",
  asyncHandler(async (req, res) => {
    const order = await findOrderByIdOrCode(req.params.id);
    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }

    const user = req.user;
    const isVendorOwner =
      (user.role === "food_vendor" || user.role === "print_vendor") &&
      order.vendor_id === user.id;

    if (!isVendorOwner && user.role !== "admin") {
      return res.status(403).json({ message: "Only the fulfilling vendor can send the handover OTP for this order" });
    }
    if (order.status === "pending") {
      return res.status(400).json({ message: "Accept the order first before sending the handover OTP" });
    }
    if (["delivered", "cancelled"].includes(order.status)) {
      return res.status(400).json({ message: "Cannot send OTP for a completed or cancelled order" });
    }

    const vendorLabel = user.vendor_business_name || order.vendor_name || user.full_name;
    const smsResult = await dispatchCustomerOtpSms(order, user.id, vendorLabel);
    const updated = await findOrderByIdOrCode(order.id);

    if (smsResult.status === "not_configured") {
      return res.status(503).json({
        code: "OTP_NOT_CONFIGURED",
        message: "Email OTP is not configured yet. Add SMTP_USER and SMTP_PASS (Gmail App Password) in .env and restart the backend.",
        order: formatOrderRow(updated, user),
      });
    }
    if (smsResult.status === "no_phone" || smsResult.status === "no_email") {
      return res.status(400).json({
        message: "The customer does not have a valid email or phone number saved.",
        order: formatOrderRow(updated, user),
      });
    }
    if (smsResult.status === "failed") {
      return res.status(502).json({
        message: `OTP delivery failed: ${smsResult.error || "Unable to send OTP"}`,
        order: formatOrderRow(updated, user),
      });
    }

    return res.json({
      sent: true,
      message: `Handover OTP sent via ${smsResult.channel === "email" ? "Email" : "SMS"} on behalf of ${vendorLabel} to ${smsResult.target}`,
      order: formatOrderRow(updated, user),
    });
  })
);

router.post(
  "/:id/resend-otp",
  asyncHandler(async (req, res) => {
    const order = await findOrderByIdOrCode(req.params.id);
    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }
    const isVendorOwner =
      (req.user.role === "food_vendor" || req.user.role === "print_vendor") &&
      order.vendor_id === req.user.id;
    if (!isVendorOwner && req.user.role !== "admin") {
      return res.status(403).json({ message: "Only the fulfilling vendor or admin can resend the handover OTP" });
    }
    if (["delivered", "cancelled"].includes(order.status)) {
      return res.status(400).json({ message: "Cannot resend OTP for a completed or cancelled order" });
    }

    const smsResult = await dispatchCustomerOtpSms(order, req.user.id, order.vendor_name || null);
    const updated = await findOrderByIdOrCode(order.id);

    if (smsResult.status === "not_configured") {
      return res.status(503).json({
        code: "OTP_NOT_CONFIGURED",
        message: "Email OTP is not configured yet. Add SMTP_USER and SMTP_PASS (Gmail App Password) in .env and restart the backend.",
        order: formatOrderRow(updated, req.user),
      });
    }
    if (smsResult.status === "no_phone" || smsResult.status === "no_email") {
      return res.status(400).json({
        message: "No valid email or phone number found on profile.",
        order: formatOrderRow(updated, req.user),
      });
    }
    if (smsResult.status === "failed") {
      return res.status(502).json({
        message: `OTP delivery failed: ${smsResult.error || "Unable to send OTP"}`,
        order: formatOrderRow(updated, req.user),
      });
    }

    return res.json({
      sent: true,
      message: `OTP sent via ${smsResult.channel === "email" ? "Email" : "SMS"} to ${smsResult.target}`,
      order: formatOrderRow(updated, req.user),
    });
  })
);

router.patch(
  "/:id/eta",
  asyncHandler(async (req, res) => {
    const order = await findOrderByIdOrCode(req.params.id);
    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }

    const user = req.user;
    const isVendorOwner =
      (user.role === "food_vendor" || user.role === "print_vendor") &&
      order.vendor_id === user.id;
    const isAssignedAgent = user.role === "agent" && order.agent_id === user.id;

    if (!isVendorOwner && !isAssignedAgent && user.role !== "admin") {
      return res.status(403).json({ message: "Not authorized to update ETA for this order" });
    }
    if (["delivered", "cancelled"].includes(order.status)) {
      return res.status(400).json({ message: "Cannot update ETA for a completed or cancelled order" });
    }

    const minutes = Math.round(Number(req.body.estimatedMinutes));
    if (!Number.isFinite(minutes) || minutes < 5 || minutes > 240) {
      return res.status(400).json({ message: "Estimated time must be between 5 and 240 minutes" });
    }

    await query("UPDATE orders SET estimated_minutes = ? WHERE id = ?", [minutes, order.id]);
    await addEvent(
      order.id,
      order.status,
      `${user.vendor_business_name || user.full_name} updated estimated delivery time to ~${minutes} mins`,
      user.id
    );

    const updated = await findOrderByIdOrCode(order.id);
    return res.json({ order: formatOrderRow(updated, user) });
  })
);

router.post(
  "/:id/location",
  asyncHandler(async (req, res) => {
    if (req.user.role !== "agent") {
      return res.status(403).json({ message: "Only delivery agents can share live coordinates" });
    }
    const order = await findOrderByIdOrCode(req.params.id);
    if (!order || order.agent_id !== req.user.id) {
      return res.status(404).json({ message: "Assigned order not found" });
    }

    const lat = Number(req.body.lat);
    const lng = Number(req.body.lng);
    const heading = Number.isFinite(Number(req.body.heading)) ? Number(req.body.heading) : 0;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return res.status(400).json({ message: "Valid latitude and longitude are required" });
    }

    await query("UPDATE users SET current_lat = ?, current_lng = ?, is_online = 1 WHERE id = ?", [
      lat,
      lng,
      req.user.id,
    ]);

    const activeOrders = await query(
      "SELECT id, order_code, customer_id, vendor_id, agent_id FROM orders WHERE agent_id = ? AND status IN ('accepted','preparing','ready_for_pickup','picked_up','out_for_delivery')",
      [req.user.id]
    );
    emitRiderLocation({ orders: activeOrders, agentId: req.user.id, lat, lng, heading });

    return res.json({ lat, lng, heading, broadcastCount: activeOrders.length });
  })
);

// Automatic Nearest-Rider Dispatch Algorithm
router.post(
  "/:id/auto-dispatch",
  asyncHandler(async (req, res) => {
    const order = await findOrderByIdOrCode(req.params.id);
    if (!order) return res.status(404).json({ message: "Order not found" });
    const isVendorOwner = (req.user.role === "food_vendor" || req.user.role === "print_vendor") && order.vendor_id === req.user.id;
    if (!isVendorOwner && req.user.role !== "admin") {
      return res.status(403).json({ message: "Only the fulfilling vendor or admin can auto-dispatch a rider" });
    }
    if (!["pending", "accepted", "preparing", "ready_for_pickup"].includes(order.status)) {
      return res.status(400).json({ message: "Cannot dispatch a rider for this order status" });
    }

    const { selected, candidates } = await findBestNearestRider(order);
    if (!selected) {
      return res.status(404).json({ message: "No approved delivery riders available right now" });
    }

    await query("UPDATE orders SET agent_id = ? WHERE id = ?", [selected.id, order.id]);
    await addEvent(
      order.id,
      order.status,
      `Auto-dispatched nearest rider ${selected.full_name} (${selected.distanceKm} km away, zone: ${selected.service_zone || "Central"}, load: ${selected.activeCount})`,
      req.user.id
    );

    await createNotification({
      recipientId: selected.id,
      orderId: order.id,
      category: "agent_assignment",
      title: `Auto-Dispatched: ${order.order_code}`,
      message: `Nearest-rider algorithm assigned you ${order.order_code} (${selected.distanceKm} km from pickup).`,
      url: "/agent",
    });

    const refreshed = await findOrderByIdOrCode(order.id);
    return res.json({
      order: formatOrderRow(refreshed, req.user),
      assignedRider: {
        id: selected.id,
        fullName: selected.full_name,
        distanceKm: selected.distanceKm,
        score: selected.score,
        serviceZone: selected.service_zone,
        inShift: selected.inShift,
        kycVerified: selected.kycVerified,
        activeCount: selected.activeCount,
      },
      candidatesEvaluated: candidates.length,
    });
  })
);

// Masked Phone Number Calling (Privacy Relay)
router.post(
  "/:id/masked-call",
  asyncHandler(async (req, res) => {
    const order = await findOrderByIdOrCode(req.params.id);
    if (!order) return res.status(404).json({ message: "Order not found" });
    if (!canAccessOrderChat(order, req.user)) {
      return res.status(403).json({ message: "Not authorized to initiate a masked call on this order" });
    }

    const targetRole = ["agent", "customer", "vendor"].includes(req.body.target) ? req.body.target : "agent";
    let realPhone = "";
    let targetLabel = "";
    if (targetRole === "agent") {
      realPhone = order.agent_phone || "";
      targetLabel = order.agent_name || "Delivery Partner";
    } else if (targetRole === "vendor") {
      realPhone = order.vendor_phone || "";
      targetLabel = order.vendor_business_name || order.vendor_name || "Shop";
    } else {
      realPhone = order.recipient_phone || order.customer_phone || "";
      targetLabel = order.recipient_name || order.customer_name || "Customer";
    }

    if (!realPhone) {
      return res.status(400).json({ message: `No phone number is on file for ${targetLabel}` });
    }

    const exotelSid = String(process.env.EXOTEL_SID || "").trim();
    const exotelToken = String(process.env.EXOTEL_TOKEN || "").trim();
    const exotelVirtual = String(process.env.EXOTEL_VIRTUAL_NUMBER || "").trim();

    let relayNumber = exotelVirtual;
    let mode = "live_relay";
    if (!exotelSid || !exotelToken || !exotelVirtual) {
      // Deterministic privacy virtual bridge number for demo mode
      const hash = crypto.createHash("sha256").update(`${order.order_code}:${targetRole}`).digest();
      const tail = String(((hash[0] << 8) | hash[1]) % 9000 + 1000);
      relayNumber = `+91 80-4600-${tail}`;
      mode = "demo_virtual_relay";
    }

    await addEvent(
      order.id,
      order.status,
      `${req.user.full_name} initiated masked privacy call to ${targetLabel} via ${relayNumber}`,
      req.user.id
    );

    return res.json({
      mode,
      targetLabel,
      targetPhoneMasked: maskPhone(realPhone),
      relayNumber,
      telUri: `tel:${relayNumber.replace(/[^\d+]/g, "")}`,
      expiresInMinutes: 30,
      note:
        mode === "demo_virtual_relay"
          ? "Demo Virtual Relay: real phone numbers remain hidden. Connect EXOTEL_SID/EXOTEL_TOKEN/EXOTEL_VIRTUAL_NUMBER in .env for live carrier bridging."
          : "Live Exotel privacy relay active — dial the bridge number to connect without exposing personal numbers.",
    });
  })
);

router.post(
  "/:id/review",
  asyncHandler(async (req, res) => {
    const order = await findOrderByIdOrCode(req.params.id);
    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }
    if (order.customer_id !== req.user.id) {
      return res.status(403).json({ message: "Only the customer who placed the order can review it" });
    }
    if (order.status !== "delivered") {
      return res.status(400).json({ message: "You can review an order after it is delivered" });
    }

    const rating = Math.floor(Number(req.body.rating));
    const comment = String(req.body.comment || "").trim().slice(0, 500);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return res.status(400).json({ message: "Rating must be between 1 and 5" });
    }

    await query(
      `INSERT INTO reviews (order_id, customer_id, rating, comment)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE rating = VALUES(rating), comment = VALUES(comment)`,
      [order.id, req.user.id, rating, comment || null]
    );

    const updated = await findOrderByIdOrCode(order.id);
    return res.json({ order: formatOrderRow(updated, req.user) });
  })
);

router.post(
  "/:id/cancel",
  asyncHandler(async (req, res) => {
    const order = await findOrderByIdOrCode(req.params.id);
    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }

    const isCustomer = order.customer_id === req.user.id;
    const isAdmin = req.user.role === "admin";
    if (!isCustomer && !isAdmin) {
      return res.status(403).json({ message: "Not authorized to cancel this order" });
    }
    if (order.status === "delivered" || order.status === "cancelled") {
      return res.status(400).json({ message: "This order can no longer be cancelled" });
    }
    if (isCustomer && !isAdmin && order.status !== "pending") {
      return res.status(400).json({ message: "Only pending orders can be cancelled" });
    }

    const reason = String(req.body.reason || "").trim().slice(0, 200) || (isAdmin ? "Cancelled by administrator" : "Cancelled by customer");
    await query(
      "UPDATE orders SET status = 'cancelled', cancellation_reason = ? WHERE id = ?",
      [reason, order.id]
    );
    await addEvent(order.id, "cancelled", `Cancelled — ${reason}`, req.user.id);

    let refundInfo = null;
    if (order.payment_status === "paid" && Number(order.total_amount) > Number(order.refund_amount || 0)) {
      const due = Number((Number(order.total_amount) - Number(order.refund_amount || 0)).toFixed(2));
      refundInfo = await processOrderRefund(order, due, reason, req.user.id);
    }

    const updated = await findOrderByIdOrCode(order.id);
    return res.json({ order: formatOrderRow(updated, req.user), refund: refundInfo });
  })
);

// Partial Cancellation / Partial Return of specific food item lines
router.post(
  "/:id/partial-cancel",
  asyncHandler(async (req, res) => {
    const order = await findOrderByIdOrCode(req.params.id);
    if (!order) return res.status(404).json({ message: "Order not found" });
    if (order.customer_id !== req.user.id && req.user.role !== "admin") {
      return res.status(403).json({ message: "Not authorized to modify this order" });
    }
    if (order.service_type !== "food") {
      return res.status(400).json({ message: "Partial item cancellation applies to multi-item food orders" });
    }
    if (order.status === "cancelled") {
      return res.status(400).json({ message: "Order is already fully cancelled" });
    }

    const items = safeJsonParse(order.items_json, []);
    const already = safeJsonParse(order.cancelled_items_json, []) || [];
    const reqIndexes = Array.isArray(req.body.itemIndexes)
      ? [...new Set(req.body.itemIndexes.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < items.length))]
      : [];
    const reason = String(req.body.reason || "Item cancelled / returned").trim().slice(0, 180);

    const newlyCancelled = [];
    let refundDelta = 0;
    for (const idx of reqIndexes) {
      if (already.some((a) => Number(a.index) === idx)) continue;
      const line = items[idx];
      const lineAmount = Number((Number(line.price || 0) * Number(line.quantity || 1)).toFixed(2));
      newlyCancelled.push({ index: idx, name: line.name, quantity: line.quantity, amount: lineAmount, reason, at: new Date().toISOString() });
      refundDelta += lineAmount;
    }

    if (newlyCancelled.length === 0) {
      return res.status(400).json({ message: "Select at least one active item to cancel/return" });
    }

    const combined = [...already, ...newlyCancelled];
    await query("UPDATE orders SET cancelled_items_json = ? WHERE id = ?", [JSON.stringify(combined), order.id]);
    await addEvent(
      order.id,
      order.status,
      `Partial ${order.status === "delivered" ? "return" : "cancel"}: ${newlyCancelled.map((n) => n.name).join(", ")} — ${reason}`,
      req.user.id
    );

    let refundInfo = null;
    if (order.payment_status === "paid" || order.payment_method === "wallet") {
      refundInfo = await processOrderRefund(order, refundDelta, `Partial item: ${reason}`, req.user.id);
    } else {
      refundInfo = { refunded: false, amount: refundDelta, status: "adjusted", message: `Unpaid order reduced by ₹${refundDelta.toFixed(2)} on request.` };
    }

    const updated = await findOrderByIdOrCode(order.id);
    return res.json({ order: formatOrderRow(updated, req.user), refund: refundInfo });
  })
);

// Proof of Delivery Photo (captured by assigned delivery agent)
router.post(
  "/:id/delivery-proof",
  asyncHandler(async (req, res) => {
    const order = await findOrderByIdOrCode(req.params.id);
    if (!order) return res.status(404).json({ message: "Order not found" });
    const isAgent = req.user.role === "agent" && order.agent_id === req.user.id;
    if (!isAgent && req.user.role !== "admin") {
      return res.status(403).json({ message: "Only the assigned delivery agent can upload proof of delivery" });
    }
    const url = String(req.body.photoUrl || "").trim();
    if (!/^\/api\/uploads\/proofs\/proof-[0-9]+-[a-f0-9]+\.(png|jpg|jpeg|webp)$/i.test(url)) {
      return res.status(400).json({ message: "Invalid delivery proof image URL" });
    }
    await query("UPDATE orders SET delivery_proof_url = ? WHERE id = ?", [url, order.id]);
    await addEvent(order.id, order.status, `${req.user.full_name} uploaded proof-of-delivery photo`, req.user.id);
    const updated = await findOrderByIdOrCode(order.id);
    return res.json({ order: formatOrderRow(updated, req.user) });
  })
);

// In-App Order Chat (Customer <-> Vendor <-> Delivery Agent <-> Admin)
function canAccessOrderChat(order, user) {
  if (user.role === "admin") return true;
  if (order.customer_id === user.id) return true;
  if (order.vendor_id && order.vendor_id === user.id) return true;
  if (order.agent_id && order.agent_id === user.id) return true;
  return false;
}

router.get(
  "/:id/messages",
  asyncHandler(async (req, res) => {
    const order = await findOrderByIdOrCode(req.params.id);
    if (!order) return res.status(404).json({ message: "Order not found" });
    if (!canAccessOrderChat(order, req.user)) {
      return res.status(403).json({ message: "Not authorized to view chat for this order" });
    }
    const rows = await query(
      "SELECT id, sender_id, sender_role, sender_name, message, created_at FROM order_messages WHERE order_id = ? ORDER BY created_at ASC LIMIT 200",
      [order.id]
    );
    return res.json({
      messages: rows.map((m) => ({
        id: m.id,
        senderId: m.sender_id,
        senderRole: m.sender_role,
        senderName: m.sender_name,
        message: m.message,
        createdAt: m.created_at,
      })),
    });
  })
);

router.post(
  "/:id/messages",
  asyncHandler(async (req, res) => {
    const order = await findOrderByIdOrCode(req.params.id);
    if (!order) return res.status(404).json({ message: "Order not found" });
    if (!canAccessOrderChat(order, req.user)) {
      return res.status(403).json({ message: "Not authorized to chat on this order" });
    }
    const text = String(req.body.message || "").trim().slice(0, 600);
    if (!text) return res.status(400).json({ message: "Message cannot be empty" });

    const ins = await query(
      "INSERT INTO order_messages (order_id, sender_id, sender_role, sender_name, message) VALUES (?, ?, ?, ?, ?)",
      [order.id, req.user.id, req.user.role, req.user.vendor_business_name || req.user.full_name, text]
    );
    const createdMsg = {
      id: ins.insertId,
      senderId: req.user.id,
      senderRole: req.user.role,
      senderName: req.user.vendor_business_name || req.user.full_name,
      message: text,
      createdAt: new Date().toISOString(),
    };
    emitChatMessage(order, createdMsg);
    return res.status(201).json({ message: createdMsg });
  })
);

// Downloadable PDF / GST Tax Invoice
router.get(
  "/:id/invoice.pdf",
  asyncHandler(async (req, res) => {
    const order = await findOrderByIdOrCode(req.params.id);
    if (!order) return res.status(404).json({ message: "Order not found" });
    if (!canAccessOrderChat(order, req.user)) {
      return res.status(403).json({ message: "Not authorized to download this invoice" });
    }

    const items = safeJsonParse(order.items_json, null);
    const subtotal = Number(order.subtotal || 0);
    const cgst = Number((subtotal * 0.025).toFixed(2));
    const sgst = Number((subtotal * 0.025).toFixed(2));

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="HyperDeliv-Invoice-${order.order_code}.pdf"`);

    const doc = new PDFDocument({ margin: 48, size: "A4" });
    doc.pipe(res);

    doc.fontSize(22).fillColor("#ff4d15").text("HyperDeliv", { continued: true }).fillColor("#0b1220").text("  Tax Invoice (GST)");
    doc.fontSize(9.5).fillColor("#64748b").text("HyperDeliv Local Delivery Platform • Demo GSTIN: 36AAACH0000A1Z5 • Hyderabad, India");
    doc.moveDown(1);

    doc.moveTo(48, doc.y).lineTo(547, doc.y).strokeColor("#e2e8f0").stroke();
    doc.moveDown(0.8);

    doc.fontSize(10).fillColor("#0b1220");
    doc.text(`Invoice No: INV-${order.order_code}`);
    doc.text(`Order Code: ${order.order_code}`);
    doc.text(`Date: ${new Date(order.created_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST`);
    doc.text(`Service: ${order.service_type.toUpperCase()}    Status: ${order.status.toUpperCase()}`);
    doc.text(`Payment: ${String(order.payment_method).toUpperCase()} (${String(order.payment_status).toUpperCase()})${order.payment_ref ? ` • Ref: ${order.payment_ref}` : ""}`);
    doc.moveDown(0.7);

    doc.font("Helvetica-Bold").text("Billed To:").font("Helvetica");
    doc.text(`${order.customer_name} (${order.customer_email || ""})`);
    doc.text(`Drop-off: ${order.drop_location}`);
    if (order.vendor_name) doc.text(`Partner / Vendor: ${order.vendor_name}`);
    doc.moveDown(1);

    doc.font("Helvetica-Bold").fontSize(10).text("Item / Description", 48, doc.y, { continued: false });
    const headerY = doc.y - 12;
    doc.text("Qty", 390, headerY).text("Amount (INR)", 455, headerY, { width: 92, align: "right" });
    doc.moveTo(48, doc.y + 4).lineTo(547, doc.y + 4).strokeColor("#cbd5e1").stroke();
    doc.moveDown(0.6).font("Helvetica");

    if (order.service_type === "food" && Array.isArray(items)) {
      for (const line of items) {
        const y = doc.y;
        doc.text(String(line.name), 48, y, { width: 330 });
        doc.text(String(line.quantity), 390, y);
        doc.text(`Rs. ${(Number(line.price) * Number(line.quantity)).toFixed(2)}`, 455, y, { width: 92, align: "right" });
        doc.moveDown(0.45);
      }
    } else if (order.service_type === "print" && items) {
      const y = doc.y;
      doc.text(`${items.fileName} (${items.pages} pg, ${items.copies}x ${String(items.printType).toUpperCase()})`, 48, y, { width: 330 });
      doc.text(String(items.copies), 390, y);
      doc.text(`Rs. ${subtotal.toFixed(2)}`, 455, y, { width: 92, align: "right" });
      doc.moveDown(0.45);
    } else if (order.service_type === "courier" && items) {
      const y = doc.y;
      doc.text(`${items.category} (${items.parcelSize} parcel, ${items.weightKg} kg)`, 48, y, { width: 330 });
      doc.text("1", 390, y);
      doc.text(`Rs. ${subtotal.toFixed(2)}`, 455, y, { width: 92, align: "right" });
      doc.moveDown(0.45);
    }

    doc.moveDown(0.6).moveTo(48, doc.y).lineTo(547, doc.y).strokeColor("#cbd5e1").stroke();
    doc.moveDown(0.6);

    const row = (label, val, bold = false) => {
      const y = doc.y;
      doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(bold ? 12 : 10);
      doc.text(label, 280, y, { width: 170, align: "right" });
      doc.text(val, 455, y, { width: 92, align: "right" });
      doc.moveDown(0.35);
    };

    row("Subtotal", `Rs. ${subtotal.toFixed(2)}`);
    row("Incl. CGST (2.5%)", `Rs. ${cgst.toFixed(2)}`);
    row("Incl. SGST (2.5%)", `Rs. ${sgst.toFixed(2)}`);
    row("Delivery Fee", Number(order.delivery_fee) === 0 ? "FREE" : `Rs. ${Number(order.delivery_fee).toFixed(2)}`);
    row("Service Fee", `Rs. ${Number(order.service_fee).toFixed(2)}`);
    if (Number(order.gift_wrap_fee) > 0) row("Gift Wrapping", `Rs. ${Number(order.gift_wrap_fee).toFixed(2)}`);
    if (Number(order.tip_amount) > 0) row("Delivery Partner Tip", `Rs. ${Number(order.tip_amount).toFixed(2)}`);
    if (Number(order.auto_discount_amount) > 0) row("Auto Offer Discount", `-Rs. ${Number(order.auto_discount_amount).toFixed(2)}`);
    if (Number(order.discount_amount) > 0) row(`Coupon (${order.coupon_code || ""})`, `-Rs. ${Number(order.discount_amount).toFixed(2)}`);
    if (Number(order.loyalty_discount_amount) > 0) row(`Loyalty (${order.loyalty_points_used} pts)`, `-Rs. ${Number(order.loyalty_discount_amount).toFixed(2)}`);
    doc.moveDown(0.3);
    row("Grand Total", `Rs. ${Number(order.total_amount).toFixed(2)}`, true);
    if (Number(order.refund_amount) > 0) {
      row(`Refunded (${order.refund_status || ""})`, `Rs. ${Number(order.refund_amount).toFixed(2)}`);
    }

    doc.moveDown(2).font("Helvetica").fontSize(8.5).fillColor("#64748b").text(
      "This is a computer-generated GST tax invoice for your HyperDeliv order. No physical signature required.",
      48,
      doc.y,
      { align: "center" }
    );
    doc.end();
  })
);

export default router;

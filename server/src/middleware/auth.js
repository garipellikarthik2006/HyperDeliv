import jwt from "jsonwebtoken";
import { query } from "../db.js";

export function getJwtSecret() {
  return process.env.JWT_SECRET || "hyperdeliv_dev_jwt_secret_change_in_prod";
}

export function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export async function requireAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({ message: "Authentication required" });
    }

    const token = authHeader.slice(7).trim();
    const payload = jwt.verify(token, getJwtSecret());
    if (payload.typ && payload.typ !== "access") {
      return res.status(401).json({ message: "Invalid token type" });
    }

    const userId = Number(payload.sub);
    const sessionId = payload.sid ? Number(payload.sid) : null;

    if (sessionId) {
      const sessRows = await query(
        "SELECT id, user_id, revoked_at, expires_at FROM user_sessions WHERE id = ? AND user_id = ? LIMIT 1",
        [sessionId, userId]
      );
      if (sessRows.length === 0 || sessRows[0].revoked_at !== null) {
        return res.status(401).json({ code: "SESSION_REVOKED", message: "Session has been revoked. Please sign in again." });
      }
      if (new Date(sessRows[0].expires_at).getTime() <= Date.now()) {
        return res.status(401).json({ code: "SESSION_EXPIRED", message: "Session expired. Please sign in again." });
      }
      req.sessionId = sessionId;
      // Refresh last_active_at lightly without blocking request
      query("UPDATE user_sessions SET last_active_at = NOW() WHERE id = ? AND last_active_at < DATE_SUB(NOW(), INTERVAL 60 SECOND)", [sessionId]).catch(() => {});
    }

    const rows = await query(
      `SELECT id, full_name, email, phone, role, vendor_business_name, vehicle_type, vehicle_number,
              is_approved, is_active, is_online, current_lat, current_lng, bio,
              referral_code, referred_by, loyalty_points, membership_tier, membership_expires_at,
              wallet_balance, email_verified, oauth_provider, two_factor_enabled,
              failed_login_attempts, locked_until, admin_sub_role, whatsapp_opt_in,
              kyc_status, vendor_kyc_status, service_zone, shift_start, shift_end, shift_days_json, deleted_at, created_at
       FROM users WHERE id = ? LIMIT 1`,
      [userId]
    );

    if (rows.length === 0) {
      return res.status(401).json({ message: "Account no longer exists" });
    }

    const user = rows[0];
    if (!user.is_active || user.deleted_at) {
      return res.status(403).json({ message: "Your account has been suspended or deleted" });
    }

    req.user = {
      ...user,
      is_approved: Boolean(user.is_approved),
      is_active: Boolean(user.is_active),
      is_online: Boolean(user.is_online),
      email_verified: Boolean(user.email_verified),
      two_factor_enabled: Boolean(user.two_factor_enabled),
      current_lat: user.current_lat !== null ? Number(user.current_lat) : null,
      current_lng: user.current_lng !== null ? Number(user.current_lng) : null,
      admin_sub_role: user.role === "admin" ? (user.admin_sub_role || "super_admin") : null,
    };

    return next();
  } catch (err) {
    return res.status(401).json({ code: "TOKEN_EXPIRED", message: "Invalid or expired token" });
  }
}

export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: "Authentication required" });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ message: "You do not have permission to perform this action" });
    }
    return next();
  };
}

export function requireAdminSubRole(...allowedSubRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: "Authentication required" });
    }
    if (req.user.role !== "admin") {
      return res.status(403).json({ message: "Administrator access required" });
    }
    const effective = req.user.admin_sub_role || "super_admin";
    if (effective === "super_admin" || allowedSubRoles.includes(effective)) {
      return next();
    }
    return res.status(403).json({
      message: `This action requires ${allowedSubRoles.map((r) => r.replace("_", " ")).join(" or ")} privileges (your role: ${effective.replace("_", " ")}).`,
    });
  };
}

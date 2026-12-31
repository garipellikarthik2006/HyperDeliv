import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import QRCode from "qrcode";
import { query } from "../db.js";
import { asyncHandler, getJwtSecret, requireAuth } from "../middleware/auth.js";
import { authLimiter, otpLimiter } from "../middleware/rateLimit.js";
import { sanitizeUser, sanitizeVendorPhotoUrl } from "../utils/helpers.js";
import { generateReferralCode } from "../utils/pricing.js";
import { getEmailConfig, maskEmail, sendEmail } from "../utils/notifications.js";
import {
  buildAuthEmailHtml,
  generateBackupCodes,
  generateOpaqueToken,
  generateSixDigitCode,
  generateTotpSecret,
  getClientIp,
  normalizeBackupCode,
  parseDeviceLabel,
  sha256,
  verifyTotpCode,
} from "../utils/security.js";

const router = Router();
const SELF_REGISTER_ROLES = new Set(["customer", "food_vendor", "print_vendor", "agent"]);
const MAX_FAILED_LOGINS = 5;
const LOCKOUT_MINUTES = 15;
const REFRESH_TTL_DAYS = 7;

function signAccessToken(user, sessionId) {
  return jwt.sign(
    { sub: user.id, email: user.email, role: user.role, sid: sessionId, typ: "access" },
    getJwtSecret(),
    { expiresIn: process.env.JWT_EXPIRES_IN || "2h" }
  );
}

function signChallengeToken(user) {
  return jwt.sign(
    { sub: user.id, typ: "2fa_challenge" },
    getJwtSecret(),
    { expiresIn: "5m" }
  );
}

async function createSessionAndTokens(user, req) {
  const refreshToken = generateOpaqueToken(40);
  const refreshHash = sha256(refreshToken);
  const ua = String(req.headers["user-agent"] || "").slice(0, 300);
  const deviceLabel = parseDeviceLabel(ua);
  const ip = getClientIp(req);
  const expiresAt = new Date(Date.now() + REFRESH_TTL_DAYS * 86400000)
    .toISOString()
    .slice(0, 19)
    .replace("T", " ");

  const ins = await query(
    `INSERT INTO user_sessions (user_id, refresh_token_hash, device_label, user_agent, ip_address, expires_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [user.id, refreshHash, deviceLabel, ua || null, ip, expiresAt]
  );

  const token = signAccessToken(user, ins.insertId);
  return { token, refreshToken, sessionId: ins.insertId, deviceLabel };
}

async function issueAuthToken(userId, purpose, target, ttlMinutes = 15) {
  // Invalidate prior unused tokens for same user + purpose
  await query(
    "UPDATE auth_tokens SET used_at = NOW() WHERE user_id = ? AND purpose = ? AND used_at IS NULL",
    [userId, purpose]
  );
  const code = generateSixDigitCode();
  const tokenHash = sha256(code);
  const expiresAt = new Date(Date.now() + ttlMinutes * 60000)
    .toISOString()
    .slice(0, 19)
    .replace("T", " ");

  await query(
    `INSERT INTO auth_tokens (user_id, purpose, token_hash, target, expires_at)
     VALUES (?, ?, ?, ?, ?)`,
    [userId, purpose, tokenHash, target || null, expiresAt]
  );
  return code;
}

async function consumeAuthToken(userId, purpose, rawCode) {
  const cleaned = String(rawCode || "").replace(/\D/g, "");
  if (cleaned.length !== 6) return false;
  const hash = sha256(cleaned);
  const rows = await query(
    `SELECT id FROM auth_tokens
     WHERE user_id = ? AND purpose = ? AND token_hash = ? AND used_at IS NULL AND expires_at > NOW()
     ORDER BY id DESC LIMIT 1`,
    [userId, purpose, hash]
  );
  if (rows.length === 0) return false;
  await query("UPDATE auth_tokens SET used_at = NOW() WHERE id = ?", [rows[0].id]);
  return true;
}

async function sendVerificationEmail(user, code) {
  return sendEmail({
    to: user.email,
    subject: "Verify your HyperDeliv email address",
    text: `Your HyperDeliv email verification code is ${code}. It expires in 15 minutes.`,
    html: buildAuthEmailHtml({
      title: "Verify Your Email",
      subtitle: `Welcome to HyperDeliv, ${user.full_name}! Enter the 6-digit code below to verify your email address.`,
      code,
      note: "This verification code expires in 15 minutes. You can also enter it anytime under Account → Security.",
    }),
  });
}

function getOauthEnv() {
  const googleClientId = String(process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID || "").trim();
  return {
    googleClientId,
    googleConfigured: Boolean(googleClientId && !/your_|example|placeholder/i.test(googleClientId)),
  };
}

// --- Registration & Email Verification ---
router.post(
  "/register",
  authLimiter,
  asyncHandler(async (req, res) => {
    const fullName = String(req.body.fullName || "").trim();
    const email = String(req.body.email || "").trim().toLowerCase();
    const phone = String(req.body.phone || "").trim();
    const password = String(req.body.password || "");
    const requestedRole = String(req.body.role || "customer").trim();
    const vendorBusinessName = String(req.body.vendorBusinessName || "").trim();
    const vendorPhotoUrl = requestedRole.includes("vendor")
      ? sanitizeVendorPhotoUrl(req.body.vendorPhotoUrl)
      : null;
    const vehicleType = String(req.body.vehicleType || "").trim();
    const vehicleNumber = String(req.body.vehicleNumber || "").trim();

    if (!fullName || !email || !password) {
      return res.status(400).json({ message: "Full name, email, and password are required" });
    }
    if (!email.includes("@")) {
      return res.status(400).json({ message: "Please enter a valid email address" });
    }
    if (password.length < 6) {
      return res.status(400).json({ message: "Password must be at least 6 characters" });
    }
    if (!SELF_REGISTER_ROLES.has(requestedRole)) {
      return res.status(400).json({ message: "Invalid account role selected" });
    }

    const existing = await query("SELECT id FROM users WHERE email = ? LIMIT 1", [email]);
    if (existing.length > 0) {
      return res.status(409).json({ message: "An account with this email already exists" });
    }

    const isApproved = requestedRole === "customer" ? 1 : 0;
    const passwordHash = await bcrypt.hash(password, 10);
    const refInput = String(req.body.referralCode || "").trim().toUpperCase();
    let referrerRow = null;
    if (refInput) {
      const refMatches = await query(
        "SELECT id, full_name FROM users WHERE UPPER(referral_code) = ? LIMIT 1",
        [refInput]
      );
      if (refMatches.length > 0) referrerRow = refMatches[0];
    }

    const insertResult = await query(
      `INSERT INTO users
        (full_name, email, phone, password_hash, role, vendor_business_name, vendor_photo_url, vehicle_type, vehicle_number, is_approved, is_active, is_online, referred_by, loyalty_points, email_verified)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?, 0)`,
      [
        fullName,
        email,
        phone || null,
        passwordHash,
        requestedRole,
        vendorBusinessName || (requestedRole.includes("vendor") ? fullName : null),
        vendorPhotoUrl,
        vehicleType || null,
        vehicleNumber || null,
        isApproved,
        referrerRow ? referrerRow.id : null,
        referrerRow ? 50 : 0,
      ]
    );

    const newRefCode = generateReferralCode(fullName, insertResult.insertId);
    await query("UPDATE users SET referral_code = ? WHERE id = ?", [newRefCode, insertResult.insertId]);

    if (referrerRow) {
      await query("UPDATE users SET loyalty_points = loyalty_points + 100 WHERE id = ?", [referrerRow.id]);
      await query(
        "INSERT INTO loyalty_transactions (user_id, delta, reason) VALUES (?, 50, ?), (?, 100, ?)",
        [insertResult.insertId, `Signup referral bonus (${refInput})`, referrerRow.id, `${fullName} joined with your referral code`]
      );
    }

    if (requestedRole === "print_vendor") {
      await query(
        "INSERT IGNORE INTO print_rates (vendor_id, bw_per_page, color_per_page, binding_fee) VALUES (?, 3.00, 8.00, 25.00)",
        [insertResult.insertId]
      );
    }

    const rows = await query("SELECT * FROM users WHERE id = ? LIMIT 1", [insertResult.insertId]);
    const user = rows[0];

    // Issue verification token & dispatch email asynchronously so signup returns instantly
    const verifyCode = await issueAuthToken(user.id, "email_verify", user.email, 15);
    const canSendVerifyEmail =
      getEmailConfig().configured && !email.endsWith(".test") && !email.endsWith(".invalid");
    if (canSendVerifyEmail) {
      sendVerificationEmail(user, verifyCode).catch((err) => {
        console.error("Background verification email failed:", err.message);
      });
    }

    const { token, refreshToken } = await createSessionAndTokens(user, req);

    return res.status(201).json({
      token,
      refreshToken,
      message: "Account created successfully",
      emailVerificationRequired: true,
      emailSent: canSendVerifyEmail,
      user: sanitizeUser(user),
    });
  })
);

router.post(
  "/verify-email",
  requireAuth,
  asyncHandler(async (req, res) => {
    const code = String(req.body.code || "").trim();
    const ok = await consumeAuthToken(req.user.id, "email_verify", code);
    if (!ok) {
      return res.status(400).json({ message: "Invalid or expired 6-digit verification code" });
    }
    await query("UPDATE users SET email_verified = 1 WHERE id = ?", [req.user.id]);
    const [updated] = await query("SELECT * FROM users WHERE id = ? LIMIT 1", [req.user.id]);
    return res.json({ message: "Email address verified!", user: sanitizeUser(updated) });
  })
);

router.post(
  "/resend-verification",
  requireAuth,
  otpLimiter,
  asyncHandler(async (req, res) => {
    if (req.user.email_verified) {
      return res.json({ message: "Your email is already verified.", alreadyVerified: true });
    }
    const code = await issueAuthToken(req.user.id, "email_verify", req.user.email, 15);
    const mailRes = await sendVerificationEmail(req.user, code);
    if (mailRes.status === "not_configured") {
      return res.status(503).json({
        code: "EMAIL_NOT_CONFIGURED",
        message: "Email gateway is not configured. Add SMTP_USER and SMTP_PASS in .env.",
      });
    }
    if (mailRes.status !== "sent") {
      return res.status(502).json({ message: `Could not send verification email: ${mailRes.error}` });
    }
    return res.json({ message: `Verification OTP sent to ${maskEmail(req.user.email)}` });
  })
);

// --- Standard Login (with Lockout + 2FA Challenge + Refresh Session) ---
router.post(
  "/login",
  authLimiter,
  asyncHandler(async (req, res) => {
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");

    if (!email || !password) {
      return res.status(400).json({ message: "Email and password are required" });
    }

    const rows = await query("SELECT * FROM users WHERE email = ? LIMIT 1", [email]);
    if (rows.length === 0) {
      return res.status(401).json({ message: "Invalid email or password" });
    }

    const user = rows[0];
    if (!user.is_active || user.deleted_at) {
      return res.status(403).json({ message: "This account has been blocked or deleted. Contact support." });
    }

    if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
      const minsLeft = Math.max(1, Math.ceil((new Date(user.locked_until).getTime() - Date.now()) / 60000));
      return res.status(423).json({
        code: "ACCOUNT_LOCKED",
        message: `Account temporarily locked due to repeated failed attempts. Try again in ${minsLeft} minute(s) or reset your password.`,
      });
    }

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      const nextAttempts = Number(user.failed_login_attempts || 0) + 1;
      if (nextAttempts >= MAX_FAILED_LOGINS) {
        const lockUntil = new Date(Date.now() + LOCKOUT_MINUTES * 60000)
          .toISOString()
          .slice(0, 19)
          .replace("T", " ");
        await query("UPDATE users SET failed_login_attempts = ?, locked_until = ? WHERE id = ?", [
          nextAttempts,
          lockUntil,
          user.id,
        ]);
        return res.status(423).json({
          code: "ACCOUNT_LOCKED",
          message: `Account locked for ${LOCKOUT_MINUTES} minutes after ${MAX_FAILED_LOGINS} failed login attempts.`,
        });
      }
      await query("UPDATE users SET failed_login_attempts = ? WHERE id = ?", [nextAttempts, user.id]);
      const left = MAX_FAILED_LOGINS - nextAttempts;
      return res.status(401).json({
        message: `Invalid email or password (${left} attempt${left === 1 ? "" : "s"} left before temporary lockout)`,
      });
    }

    await query("UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE id = ?", [user.id]);

    if (user.two_factor_enabled && user.two_factor_secret) {
      return res.json({
        requires2fa: true,
        challengeToken: signChallengeToken(user),
        emailMasked: maskEmail(user.email),
      });
    }

    const { token, refreshToken } = await createSessionAndTokens(user, req);
    return res.json({
      token,
      refreshToken,
      user: sanitizeUser(user),
    });
  })
);

// --- Forgot / Reset Password via Email ---
router.post(
  "/forgot-password",
  authLimiter,
  otpLimiter,
  asyncHandler(async (req, res) => {
    const email = String(req.body.email || "").trim().toLowerCase();
    if (!email || !email.includes("@")) {
      return res.status(400).json({ message: "Please enter a valid email address" });
    }

    const genericMsg = "If an active account matches that email, a 6-digit password reset code has been sent.";
    const rows = await query("SELECT * FROM users WHERE email = ? AND is_active = 1 AND deleted_at IS NULL LIMIT 1", [email]);
    if (rows.length === 0) {
      return res.json({ message: genericMsg });
    }

    const user = rows[0];
    const code = await issueAuthToken(user.id, "password_reset", user.email, 15);
    const mailRes = await sendEmail({
      to: user.email,
      subject: "HyperDeliv Password Reset Code",
      text: `Your HyperDeliv password reset code is ${code}. It expires in 15 minutes.`,
      html: buildAuthEmailHtml({
        title: "Reset Your Password",
        subtitle: `Hi ${user.full_name}, use the 6-digit code below to set a new password for your HyperDeliv account.`,
        code,
        note: "This code expires in 15 minutes. After resetting, all other active devices will be signed out automatically.",
      }),
    });

    if (mailRes.status === "not_configured") {
      return res.status(503).json({ message: mailRes.error });
    }
    return res.json({ message: genericMsg, emailSent: mailRes.status === "sent" });
  })
);

router.post(
  "/reset-password",
  authLimiter,
  asyncHandler(async (req, res) => {
    const email = String(req.body.email || "").trim().toLowerCase();
    const code = String(req.body.code || "").trim();
    const newPassword = String(req.body.newPassword || "");

    if (!email || !code || newPassword.length < 6) {
      return res.status(400).json({ message: "Email, 6-digit reset code, and a 6+ character password are required" });
    }

    const rows = await query("SELECT * FROM users WHERE email = ? AND is_active = 1 AND deleted_at IS NULL LIMIT 1", [email]);
    if (rows.length === 0) {
      return res.status(400).json({ message: "Invalid email or reset code" });
    }
    const user = rows[0];
    const ok = await consumeAuthToken(user.id, "password_reset", code);
    if (!ok) {
      return res.status(400).json({ message: "Invalid or expired 6-digit reset code" });
    }

    const hash = await bcrypt.hash(newPassword, 10);
    await query(
      "UPDATE users SET password_hash = ?, failed_login_attempts = 0, locked_until = NULL WHERE id = ?",
      [hash, user.id]
    );
    // Revoke all existing sessions for security
    await query("UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = ? AND revoked_at IS NULL", [user.id]);

    return res.json({ message: "Password reset successful. Please sign in with your new password." });
  })
);

// --- Social Login (Google OAuth — verified ID tokens only) ---
router.get("/oauth/config", (_req, res) => {
  const cfg = getOauthEnv();
  res.json({
    googleConfigured: cfg.googleConfigured,
    googleClientId: cfg.googleConfigured ? cfg.googleClientId : null,
  });
});

router.post(
  "/oauth/google",
  authLimiter,
  asyncHandler(async (req, res) => {
    const cfg = getOauthEnv();
    const idToken = String(req.body.idToken || "").trim();
    if (!idToken || !cfg.googleConfigured) {
      return res.status(401).json({
        code: "GOOGLE_TOKEN_REQUIRED",
        message: "A verified Google sign-in token is required.",
      });
    }

    const verifyRes = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`);
    if (!verifyRes.ok) {
      return res.status(401).json({ message: "Invalid Google ID token. Please try signing in again." });
    }
    const claims = await verifyRes.json();
    const emailVerified = claims.email_verified === true || claims.email_verified === "true";
    if (claims.aud !== cfg.googleClientId || !emailVerified) {
      return res.status(401).json({ message: "Google token audience or email verification check failed." });
    }
    const email = String(claims.email || "").trim().toLowerCase();
    const fullName = String(claims.name || email.split("@")[0]).trim().slice(0, 80);
    const subject = String(claims.sub || "");

    const existing = await query("SELECT * FROM users WHERE email = ? LIMIT 1", [email]);
    let user;
    if (existing.length > 0) {
      user = existing[0];
      if (!user.is_active || user.deleted_at) {
        return res.status(403).json({ message: "This account is blocked or deleted. Contact support." });
      }
      await query(
        `UPDATE users
         SET failed_login_attempts = 0, locked_until = NULL, email_verified = 1,
             oauth_provider = COALESCE(oauth_provider, 'google'),
             oauth_subject = COALESCE(oauth_subject, ?)
         WHERE id = ?`,
        [subject, user.id]
      );
      const [refreshed] = await query("SELECT * FROM users WHERE id = ? LIMIT 1", [user.id]);
      user = refreshed;
    } else {
      const requestedRole = SELF_REGISTER_ROLES.has(String(req.body.role || "").trim())
        ? String(req.body.role).trim()
        : "customer";
      const isApproved = requestedRole === "customer" ? 1 : 0;
      const phone = String(req.body.phone || "").trim();
      const vendorBusinessName = String(req.body.vendorBusinessName || "").trim();
      const vendorPhotoUrl = requestedRole.includes("vendor")
        ? sanitizeVendorPhotoUrl(req.body.vendorPhotoUrl)
        : null;
      const vehicleType = String(req.body.vehicleType || "").trim();
      const vehicleNumber = String(req.body.vehicleNumber || "").trim();
      const refInput = String(req.body.referralCode || "").trim().toUpperCase();
      let referrerRow = null;
      if (refInput && requestedRole === "customer") {
        const refMatches = await query(
          "SELECT id FROM users WHERE UPPER(referral_code) = ? LIMIT 1",
          [refInput]
        );
        if (refMatches.length > 0) referrerRow = refMatches[0];
      }

      const randomPw = await bcrypt.hash(generateOpaqueToken(24), 10);
      const ins = await query(
        `INSERT INTO users
          (full_name, email, phone, password_hash, role, vendor_business_name, vendor_photo_url, vehicle_type, vehicle_number, is_approved, is_active, is_online, referred_by, loyalty_points, email_verified, oauth_provider, oauth_subject)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?, 1, 'google', ?)`,
        [
          fullName,
          email,
          phone || null,
          randomPw,
          requestedRole,
          vendorBusinessName || (requestedRole.includes("vendor") ? fullName : null),
          vendorPhotoUrl,
          vehicleType || null,
          vehicleNumber || null,
          isApproved,
          referrerRow ? referrerRow.id : null,
          referrerRow ? 50 : 0,
          subject,
        ]
      );
      await query("UPDATE users SET referral_code = ? WHERE id = ?", [
        generateReferralCode(fullName, ins.insertId),
        ins.insertId,
      ]);
      if (referrerRow) {
        await query("UPDATE users SET loyalty_points = loyalty_points + 100 WHERE id = ?", [referrerRow.id]);
        await query(
          "INSERT INTO loyalty_transactions (user_id, delta, reason) VALUES (?, 50, ?), (?, 100, ?)",
          [ins.insertId, `Signup referral bonus (${refInput})`, referrerRow.id, `${fullName} joined with your referral code`]
        );
      }
      if (requestedRole === "print_vendor") {
        await query(
          "INSERT IGNORE INTO print_rates (vendor_id, bw_per_page, color_per_page, binding_fee) VALUES (?, 3.00, 8.00, 25.00)",
          [ins.insertId]
        );
      }
      const [created] = await query("SELECT * FROM users WHERE id = ? LIMIT 1", [ins.insertId]);
      user = created;
      req._isNewGoogleUser = true;
    }

    if (user.two_factor_enabled && user.two_factor_secret) {
      return res.json({
        requires2fa: true,
        challengeToken: signChallengeToken(user),
        emailMasked: maskEmail(user.email),
      });
    }

    const { token, refreshToken } = await createSessionAndTokens(user, req);
    return res.json({
      token,
      refreshToken,
      isNewUser: Boolean(req._isNewGoogleUser),
      user: sanitizeUser(user),
    });
  })
);

// --- Two-Factor Authentication (TOTP + Single-Use Backup Codes) ---
router.post(
  "/2fa/setup",
  requireAuth,
  asyncHandler(async (req, res) => {
    const secret = generateTotpSecret();
    const { plainCodes, hashedCodes } = generateBackupCodes(8);
    const issuer = "HyperDeliv";
    const otpauthUrl = `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(req.user.email)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}`;
    const qrDataUrl = await QRCode.toDataURL(otpauthUrl, { width: 220, margin: 1 });

    await query(
      "UPDATE users SET two_factor_secret = ?, two_factor_backup_codes_json = ?, two_factor_enabled = 0 WHERE id = ?",
      [secret, JSON.stringify(hashedCodes), req.user.id]
    );

    return res.json({
      secret,
      otpauthUrl,
      qrDataUrl,
      backupCodes: plainCodes,
    });
  })
);

router.post(
  "/2fa/enable",
  requireAuth,
  asyncHandler(async (req, res) => {
    const [row] = await query("SELECT two_factor_secret FROM users WHERE id = ? LIMIT 1", [req.user.id]);
    if (!row?.two_factor_secret) {
      return res.status(400).json({ message: "Start 2FA setup first" });
    }
    if (!verifyTotpCode(row.two_factor_secret, req.body.code)) {
      return res.status(400).json({ message: "Invalid 6-digit authenticator code. Check your clock and try again." });
    }
    await query("UPDATE users SET two_factor_enabled = 1 WHERE id = ?", [req.user.id]);
    const [updated] = await query("SELECT * FROM users WHERE id = ? LIMIT 1", [req.user.id]);
    return res.json({ message: "Two-factor authentication enabled!", user: sanitizeUser(updated) });
  })
);

router.post(
  "/2fa/disable",
  requireAuth,
  asyncHandler(async (req, res) => {
    const password = String(req.body.password || "");
    const code = String(req.body.code || "");
    const [row] = await query(
      "SELECT password_hash, two_factor_secret, two_factor_backup_codes_json FROM users WHERE id = ? LIMIT 1",
      [req.user.id]
    );
    const pwOk = await bcrypt.compare(password, row.password_hash);
    if (!pwOk) return res.status(401).json({ message: "Current password is incorrect" });

    let codeOk = verifyTotpCode(row.two_factor_secret, code);
    if (!codeOk) {
      const normalized = normalizeBackupCode(code);
      const list = Array.isArray(row.two_factor_backup_codes_json)
        ? row.two_factor_backup_codes_json
        : JSON.parse(row.two_factor_backup_codes_json || "[]");
      codeOk = Boolean(normalized && list.includes(sha256(normalized)));
    }
    if (!codeOk) {
      return res.status(400).json({ message: "Provide a valid 6-digit authenticator code or backup code" });
    }

    await query(
      "UPDATE users SET two_factor_enabled = 0, two_factor_secret = NULL, two_factor_backup_codes_json = NULL WHERE id = ?",
      [req.user.id]
    );
    const [updated] = await query("SELECT * FROM users WHERE id = ? LIMIT 1", [req.user.id]);
    return res.json({ message: "Two-factor authentication disabled.", user: sanitizeUser(updated) });
  })
);

router.post(
  "/2fa/verify-login",
  authLimiter,
  asyncHandler(async (req, res) => {
    const challengeToken = String(req.body.challengeToken || "");
    const code = String(req.body.code || "").trim();
    if (!challengeToken || !code) {
      return res.status(400).json({ message: "Challenge token and verification code are required" });
    }
    let payload;
    try {
      payload = jwt.verify(challengeToken, getJwtSecret());
      if (payload.typ !== "2fa_challenge") throw new Error("bad type");
    } catch {
      return res.status(401).json({ message: "2FA challenge expired. Please sign in again." });
    }

    const [user] = await query("SELECT * FROM users WHERE id = ? AND is_active = 1 AND deleted_at IS NULL LIMIT 1", [
      Number(payload.sub),
    ]);
    if (!user || !user.two_factor_enabled || !user.two_factor_secret) {
      return res.status(401).json({ message: "2FA session invalid" });
    }

    let ok = verifyTotpCode(user.two_factor_secret, code);
    let usedBackup = false;
    if (!ok) {
      const normalized = normalizeBackupCode(code);
      const list = Array.isArray(user.two_factor_backup_codes_json)
        ? user.two_factor_backup_codes_json
        : JSON.parse(user.two_factor_backup_codes_json || "[]");
      const hashed = normalized ? sha256(normalized) : "";
      if (hashed && list.includes(hashed)) {
        ok = true;
        usedBackup = true;
        const remaining = list.filter((h) => h !== hashed);
        await query("UPDATE users SET two_factor_backup_codes_json = ? WHERE id = ?", [
          JSON.stringify(remaining),
          user.id,
        ]);
      }
    }
    if (!ok) {
      return res.status(401).json({ message: "Invalid 6-digit authenticator code or backup code" });
    }

    const { token, refreshToken } = await createSessionAndTokens(user, req);
    return res.json({ token, refreshToken, usedBackup, user: sanitizeUser(user) });
  })
);

// --- Refresh Token Rotation & Session / Device Management ---
router.post(
  "/refresh",
  authLimiter,
  asyncHandler(async (req, res) => {
    const rawRefresh = String(req.body.refreshToken || "").trim();
    if (!rawRefresh) {
      return res.status(400).json({ message: "Refresh token required" });
    }

    const hash = sha256(rawRefresh);
    const rows = await query(
      "SELECT * FROM user_sessions WHERE refresh_token_hash = ? LIMIT 1",
      [hash]
    );
    if (rows.length === 0 || rows[0].revoked_at !== null || new Date(rows[0].expires_at).getTime() <= Date.now()) {
      return res.status(401).json({ code: "REFRESH_INVALID", message: "Refresh token expired or revoked" });
    }

    const session = rows[0];
    const [user] = await query("SELECT * FROM users WHERE id = ? AND is_active = 1 AND deleted_at IS NULL LIMIT 1", [
      session.user_id,
    ]);
    if (!user) {
      return res.status(401).json({ message: "Account unavailable" });
    }

    // Rotate refresh token atomically
    const newRefresh = generateOpaqueToken(40);
    const newExpiresAt = new Date(Date.now() + REFRESH_TTL_DAYS * 86400000)
      .toISOString()
      .slice(0, 19)
      .replace("T", " ");
    await query(
      "UPDATE user_sessions SET refresh_token_hash = ?, expires_at = ?, last_active_at = NOW() WHERE id = ?",
      [sha256(newRefresh), newExpiresAt, session.id]
    );

    const token = signAccessToken(user, session.id);
    return res.json({ token, refreshToken: newRefresh, user: sanitizeUser(user) });
  })
);

router.post(
  "/logout",
  requireAuth,
  asyncHandler(async (req, res) => {
    if (req.sessionId) {
      await query("UPDATE user_sessions SET revoked_at = NOW() WHERE id = ? AND user_id = ?", [
        req.sessionId,
        req.user.id,
      ]);
    }
    return res.json({ message: "Signed out" });
  })
);

router.get(
  "/sessions",
  requireAuth,
  asyncHandler(async (req, res) => {
    const rows = await query(
      `SELECT id, device_label, ip_address, last_active_at, expires_at, created_at
       FROM user_sessions
       WHERE user_id = ? AND revoked_at IS NULL AND expires_at > NOW()
       ORDER BY last_active_at DESC`,
      [req.user.id]
    );
    return res.json({
      sessions: rows.map((s) => ({
        id: s.id,
        deviceLabel: s.device_label,
        ipAddress: s.ip_address || "unknown",
        lastActiveAt: s.last_active_at,
        expiresAt: s.expires_at,
        createdAt: s.created_at,
        isCurrent: req.sessionId === s.id,
      })),
    });
  })
);

router.delete(
  "/sessions/:id",
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const upd = await query(
      "UPDATE user_sessions SET revoked_at = NOW() WHERE id = ? AND user_id = ? AND revoked_at IS NULL",
      [id, req.user.id]
    );
    if (upd.affectedRows === 0) return res.status(404).json({ message: "Active session not found" });
    return res.json({ ok: true, revokedCurrent: req.sessionId === id });
  })
);

router.post(
  "/sessions/revoke-others",
  requireAuth,
  asyncHandler(async (req, res) => {
    if (req.sessionId) {
      await query(
        "UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = ? AND id != ? AND revoked_at IS NULL",
        [req.user.id, req.sessionId]
      );
    } else {
      await query("UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = ? AND revoked_at IS NULL", [
        req.user.id,
      ]);
    }
    return res.json({ message: "Signed out of all other devices." });
  })
);

// --- Profile & Password ---
router.get(
  "/me",
  requireAuth,
  asyncHandler(async (req, res) => {
    return res.json({ user: sanitizeUser(req.user) });
  })
);

router.patch(
  "/me",
  requireAuth,
  asyncHandler(async (req, res) => {
    const role = req.user.role;
    const isVendor = role === "food_vendor" || role === "print_vendor";
    const isAgent = role === "agent";

    const fullName = req.body.fullName !== undefined ? String(req.body.fullName).trim() : req.user.full_name;
    const phone = req.body.phone !== undefined ? String(req.body.phone).trim() : req.user.phone;
    const bio = req.body.bio !== undefined ? String(req.body.bio).trim() : req.user.bio;
    const vendorBusinessName =
      isVendor && req.body.vendorBusinessName !== undefined
        ? String(req.body.vendorBusinessName).trim()
        : req.user.vendor_business_name;
    const vendorPhotoUrl =
      isVendor && req.body.vendorPhotoUrl !== undefined
        ? sanitizeVendorPhotoUrl(req.body.vendorPhotoUrl)
        : req.user.vendor_photo_url;
    const vehicleType =
      isAgent && req.body.vehicleType !== undefined
        ? String(req.body.vehicleType).trim()
        : req.user.vehicle_type;
    const vehicleNumber =
      isAgent && req.body.vehicleNumber !== undefined
        ? String(req.body.vehicleNumber).trim()
        : req.user.vehicle_number;
    const isOnline =
      (isVendor || isAgent) && req.body.isOnline !== undefined
        ? req.body.isOnline
          ? 1
          : 0
        : req.user.is_online
        ? 1
        : 0;
    const whatsappOptIn =
      req.body.whatsappOptIn !== undefined ? (req.body.whatsappOptIn ? 1 : 0) : req.user.whatsapp_opt_in ? 1 : 0;

    if (!fullName) {
      return res.status(400).json({ message: "Full name cannot be empty" });
    }

    await query(
      `UPDATE users
       SET full_name = ?, phone = ?, bio = ?, vendor_business_name = ?, vendor_photo_url = ?, vehicle_type = ?, vehicle_number = ?, is_online = ?, whatsapp_opt_in = ?
       WHERE id = ?`,
      [
        fullName,
        phone || null,
        bio || null,
        vendorBusinessName || null,
        vendorPhotoUrl || null,
        vehicleType || null,
        vehicleNumber || null,
        isOnline,
        whatsappOptIn,
        req.user.id,
      ]
    );

    const rows = await query("SELECT * FROM users WHERE id = ? LIMIT 1", [req.user.id]);
    return res.json({ user: sanitizeUser(rows[0]) });
  })
);

router.post(
  "/change-password",
  requireAuth,
  asyncHandler(async (req, res) => {
    const currentPassword = String(req.body.currentPassword || "");
    const newPassword = String(req.body.newPassword || "");

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ message: "Current and new passwords are required" });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ message: "New password must be at least 6 characters" });
    }

    const rows = await query("SELECT password_hash FROM users WHERE id = ? LIMIT 1", [req.user.id]);
    const valid = await bcrypt.compare(currentPassword, rows[0].password_hash);
    if (!valid) {
      return res.status(401).json({ message: "Current password is incorrect" });
    }

    const newHash = await bcrypt.hash(newPassword, 10);
    await query("UPDATE users SET password_hash = ? WHERE id = ?", [newHash, req.user.id]);

    // Revoke other active sessions after password change
    if (req.sessionId) {
      await query(
        "UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = ? AND id != ? AND revoked_at IS NULL",
        [req.user.id, req.sessionId]
      );
    }

    return res.json({ message: "Password updated successfully. Other devices were signed out." });
  })
);

// --- Privacy: Data Export (GDPR / DPDP style JSON Archive) ---
router.get(
  "/export-data",
  requireAuth,
  asyncHandler(async (req, res) => {
    const uid = req.user.id;
    const [addresses, orders, reviews, favorites, walletTx, loyaltyTx, paymentMethods, tickets, messages, subs, sessions] =
      await Promise.all([
        query("SELECT id, label, address_line, landmark, lat, lng, is_default, created_at FROM addresses WHERE user_id = ?", [uid]),
        query("SELECT order_code, service_type, status, pickup_location, drop_location, subtotal, delivery_fee, service_fee, total_amount, payment_method, payment_status, refund_amount, cancellation_reason, created_at FROM orders WHERE customer_id = ?", [uid]),
        query("SELECT order_id, rating, comment, created_at FROM reviews WHERE customer_id = ?", [uid]),
        query("SELECT entity_type, entity_id, created_at FROM favorites WHERE user_id = ?", [uid]),
        query("SELECT order_id, tx_type, amount, category, description, created_at FROM wallet_transactions WHERE user_id = ?", [uid]),
        query("SELECT order_id, delta, reason, created_at FROM loyalty_transactions WHERE user_id = ?", [uid]),
        query("SELECT method_type, label, identifier, network, is_default, created_at FROM saved_payment_methods WHERE user_id = ?", [uid]),
        query("SELECT ticket_code, category, subject, description, status, resolution_note, refund_issued, created_at FROM support_tickets WHERE user_id = ?", [uid]),
        query("SELECT order_id, message, created_at FROM order_messages WHERE sender_id = ?", [uid]),
        query("SELECT plan_type, delivery_time, drop_location, status, unit_price, next_delivery_date, created_at FROM subscriptions WHERE user_id = ?", [uid]),
        query("SELECT device_label, ip_address, last_active_at, created_at, revoked_at FROM user_sessions WHERE user_id = ?", [uid]),
      ]);

    const archive = {
      exportedAt: new Date().toISOString(),
      platform: "HyperDeliv",
      account: sanitizeUser(req.user),
      addresses,
      orders,
      reviews,
      favorites,
      walletTransactions: walletTx,
      loyaltyTransactions: loyaltyTx,
      savedPaymentMethods: paymentMethods,
      supportTickets: tickets,
      orderMessagesSent: messages,
      subscriptions: subs,
      sessions,
    };

    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="hyperdeliv-my-data-${uid}.json"`);
    return res.send(JSON.stringify(archive, null, 2));
  })
);

// --- Privacy: Account Deletion (PII Anonymization + Deactivation) ---
router.delete(
  "/me",
  requireAuth,
  asyncHandler(async (req, res) => {
    const confirmText = String(req.body.confirmText || "").trim();
    const password = String(req.body.password || "");
    if (confirmText !== "DELETE") {
      return res.status(400).json({ message: 'Type "DELETE" exactly to confirm permanent account deletion.' });
    }

    const [row] = await query("SELECT * FROM users WHERE id = ? LIMIT 1", [req.user.id]);
    if (!row) return res.status(404).json({ message: "Account not found" });

    // Prevent deleting the last active super_admin
    if (row.role === "admin" && (row.admin_sub_role || "super_admin") === "super_admin") {
      const [cnt] = await query(
        "SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND (admin_sub_role = 'super_admin' OR admin_sub_role IS NULL) AND is_active = 1 AND deleted_at IS NULL"
      );
      if (Number(cnt?.c || 0) <= 1) {
        return res.status(400).json({ message: "Cannot delete the last remaining Super Admin account." });
      }
    }

    if (!row.oauth_provider) {
      const valid = await bcrypt.compare(password, row.password_hash);
      if (!valid) {
        return res.status(401).json({ message: "Current password is incorrect" });
      }
    }

    const anonEmail = `deleted-${row.id}-${Date.now()}@anon.invalid`;
    const randomPw = await bcrypt.hash(generateOpaqueToken(24), 10);

    await query("DELETE FROM addresses WHERE user_id = ?", [row.id]);
    await query("DELETE FROM favorites WHERE user_id = ?", [row.id]);
    await query("DELETE FROM saved_payment_methods WHERE user_id = ?", [row.id]);
    await query("DELETE FROM saved_cart_items WHERE user_id = ?", [row.id]);
    await query("DELETE FROM recently_viewed WHERE user_id = ?", [row.id]);
    await query("UPDATE subscriptions SET status = 'cancelled' WHERE user_id = ?", [row.id]);
    await query("UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = ?", [row.id]);
    await query("UPDATE auth_tokens SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL", [row.id]);

    await query(
      `UPDATE users
       SET full_name = 'Deleted User',
           email = ?,
           phone = NULL,
           bio = NULL,
           password_hash = ?,
           is_active = 0,
           is_online = 0,
           email_verified = 0,
           two_factor_enabled = 0,
           two_factor_secret = NULL,
           two_factor_backup_codes_json = NULL,
           referral_code = NULL,
           deleted_at = NOW()
       WHERE id = ?`,
      [anonEmail, randomPw, row.id]
    );

    return res.json({ message: "Your account has been permanently deactivated and personal data anonymized." });
  })
);

export default router;

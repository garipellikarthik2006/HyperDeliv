import crypto from "crypto";
import { escapeHtml } from "./notifications.js";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function sha256(value) {
  return crypto.createHash("sha256").update(String(value)).digest("hex");
}

export function generateSixDigitCode() {
  return String(crypto.randomInt(100000, 1000000));
}

export function generateOpaqueToken(bytes = 40) {
  return crypto.randomBytes(bytes).toString("base64url");
}

export function base32Encode(buffer) {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(str) {
  const cleaned = String(str || "").toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret() {
  return base32Encode(crypto.randomBytes(20));
}

export function totpAt(secret, step) {
  const key = base32Decode(secret);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step), 0);
  const hmac = crypto.createHmac("sha1", key).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(code % 1000000).padStart(6, "0");
}

export function verifyTotpCode(secret, inputCode, windowSteps = 1) {
  if (!secret) return false;
  const cleaned = String(inputCode || "").replace(/\D/g, "");
  if (cleaned.length !== 6) return false;
  const currentStep = Math.floor(Date.now() / 30000);
  for (let delta = -windowSteps; delta <= windowSteps; delta++) {
    const expected = totpAt(secret, currentStep + delta);
    const a = Buffer.from(expected, "utf8");
    const b = Buffer.from(cleaned, "utf8");
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      return true;
    }
  }
  return false;
}

export function generateBackupCodes(count = 8) {
  const plainCodes = [];
  const hashedCodes = [];
  for (let i = 0; i < count; i++) {
    const raw = crypto.randomBytes(4).toString("hex").toUpperCase();
    const formatted = `${raw.slice(0, 4)}-${raw.slice(4)}`;
    plainCodes.push(formatted);
    hashedCodes.push(sha256(formatted));
  }
  return { plainCodes, hashedCodes };
}

export function normalizeBackupCode(input) {
  const cleaned = String(input || "").toUpperCase().replace(/[^A-F0-9]/g, "");
  if (cleaned.length !== 8) return "";
  return `${cleaned.slice(0, 4)}-${cleaned.slice(4)}`;
}

export function parseDeviceLabel(userAgent = "") {
  const ua = String(userAgent || "");
  if (!ua) return "API / Unknown Device";
  let browser = "Browser";
  if (/Edg\//i.test(ua)) browser = "Edge";
  else if (/OPR\/|Opera/i.test(ua)) browser = "Opera";
  else if (/Chrome\//i.test(ua)) browser = "Chrome";
  else if (/Firefox\//i.test(ua)) browser = "Firefox";
  else if (/Safari\//i.test(ua)) browser = "Safari";
  else if (/curl|node|fetch|undici/i.test(ua)) browser = "API Client";

  let os = "Device";
  if (/iPhone|iPad/i.test(ua)) os = "iOS";
  else if (/Android/i.test(ua)) os = "Android";
  else if (/Windows/i.test(ua)) os = "Windows";
  else if (/Macintosh|Mac OS X/i.test(ua)) os = "macOS";
  else if (/Linux/i.test(ua)) os = "Linux";
  return `${browser} on ${os}`;
}

export function getClientIp(req) {
  const xff = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  return (xff || req.ip || req.socket?.remoteAddress || "unknown").slice(0, 64);
}

export function normalizePhoneDigits(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  if (digits.length > 10 && digits.startsWith("91")) return digits.slice(2);
  return digits;
}

export function buildAuthEmailHtml({ title, subtitle, code, note, footer }) {
  return `
    <div style="font-family:Inter,Segoe UI,Arial,sans-serif;background:#f4f3ef;padding:32px 16px;color:#111318;">
      <div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:18px;overflow:hidden;border:1px solid #e5e3db;box-shadow:0 12px 30px rgba(17,19,24,0.08);">
        <div style="background:linear-gradient(135deg,#0b1220 0%,#ff4d15 150%);padding:24px 28px;color:#ffffff;">
          <div style="font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;opacity:0.9;">HyperDeliv Account Security</div>
          <h1 style="margin:6px 0 0;font-size:22px;font-weight:800;">${escapeHtml(title)}</h1>
        </div>
        <div style="padding:28px;">
          <p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#334155;">${escapeHtml(subtitle)}</p>
          <div style="margin:22px 0;padding:20px;background:#fff4ee;border:2px dashed #ff4d15;border-radius:14px;text-align:center;">
            <div style="font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#dc480f;margin-bottom:6px;">One-Time Security Code</div>
            <div style="font-family:ui-monospace,Menlo,Consolas,monospace;font-size:36px;font-weight:800;letter-spacing:8px;padding-left:8px;color:#111318;">${escapeHtml(code)}</div>
          </div>
          <p style="margin:0 0 10px;font-size:14px;color:#334155;line-height:1.55;">${escapeHtml(note)}</p>
          <p style="margin:18px 0 0;font-size:12px;color:#64748b;border-top:1px solid #e5e3db;padding-top:14px;">${escapeHtml(footer || "If you did not request this email, you can safely ignore it.")}</p>
        </div>
      </div>
    </div>
  `;
}

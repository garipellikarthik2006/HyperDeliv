import { getClientIp } from "../utils/security.js";

const buckets = new Map();

const gcTimer = setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of buckets.entries()) {
    if (entry.resetAt <= now) buckets.delete(key);
  }
}, 60000);
if (typeof gcTimer.unref === "function") gcTimer.unref();

export function createRateLimiter({ windowMs = 60000, max = 60, name = "api", message = "Too many requests. Please slow down and try again shortly." }) {
  return (req, res, next) => {
    const ip = getClientIp(req);
    const key = `${name}:${ip}`;
    const now = Date.now();

    let entry = buckets.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      buckets.set(key, entry);
    }

    entry.count += 1;
    const remaining = Math.max(0, max - entry.count);
    const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));

    res.setHeader("RateLimit-Limit", String(max));
    res.setHeader("RateLimit-Remaining", String(remaining));
    res.setHeader("RateLimit-Reset", String(Math.ceil(entry.resetAt / 1000)));

    if (entry.count > max) {
      res.setHeader("Retry-After", String(retryAfterSec));
      return res.status(429).json({
        code: "RATE_LIMITED",
        retryAfterSec,
        message,
      });
    }
    return next();
  };
}

export const apiLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: Number(process.env.RATE_LIMIT_API_PER_MIN || 400),
  name: "global-api",
});

export const authLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: Number(process.env.RATE_LIMIT_AUTH_PER_MIN || 30),
  name: "auth",
  message: "Too many authentication attempts from this device. Please wait a minute and try again.",
});

export const otpLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: Number(process.env.RATE_LIMIT_OTP_PER_MIN || 10),
  name: "otp",
  message: "OTP request limit reached. Please wait a minute before requesting another code.",
});

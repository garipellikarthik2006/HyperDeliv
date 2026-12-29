import nodemailer from "nodemailer";
import { query } from "../db.js";
import { emitNotification } from "../realtime.js";
import { sendPushToUser } from "./webPush.js";

function isPlaceholder(value) {
  return !value || /your_|change_me|replace_with|example|ACxxx/i.test(value);
}

export function getSmsConfig() {
  const providerPref = String(process.env.SMS_PROVIDER || "auto").toLowerCase();
  const msg91Key = String(process.env.MSG91_AUTH_KEY || "").trim();
  const msg91TemplateId = String(process.env.MSG91_TEMPLATE_ID || "").trim();
  const msg91SenderId = String(process.env.MSG91_SENDER_ID || "HYPRDL").trim();
  const fast2smsKey = String(process.env.FAST2SMS_API_KEY || "").trim();

  const sid = String(process.env.TWILIO_ACCOUNT_SID || "").trim();
  const token = String(process.env.TWILIO_AUTH_TOKEN || "").trim();
  const from = String(process.env.TWILIO_FROM_NUMBER || "").trim();

  const hasMsg91 = Boolean(msg91Key && msg91TemplateId && !isPlaceholder(msg91Key));
  const hasFast2sms = Boolean(fast2smsKey && !isPlaceholder(fast2smsKey));
  const hasTwilio =
    /^AC[A-Za-z0-9]{16,}$/.test(sid) &&
    !isPlaceholder(sid) &&
    !isPlaceholder(token) &&
    !isPlaceholder(from);

  let activeProvider = null;
  if (providerPref === "msg91" && hasMsg91) activeProvider = "msg91";
  else if (providerPref === "fast2sms" && hasFast2sms) activeProvider = "fast2sms";
  else if (providerPref === "twilio" && hasTwilio) activeProvider = "twilio";
  else if (hasMsg91) activeProvider = "msg91";
  else if (hasFast2sms) activeProvider = "fast2sms";
  else if (hasTwilio) activeProvider = "twilio";

  return {
    configured: Boolean(activeProvider),
    provider: activeProvider,
    msg91Key,
    msg91TemplateId,
    msg91SenderId,
    fast2smsKey,
    sid,
    token,
    from,
  };
}

export function getWhatsAppConfig() {
  const waPhoneId = String(process.env.WHATSAPP_PHONE_NUMBER_ID || "").trim();
  const waToken = String(process.env.WHATSAPP_ACCESS_TOKEN || "").trim();
  const twilioWaFrom = String(process.env.TWILIO_WHATSAPP_FROM || "").trim();
  const sid = String(process.env.TWILIO_ACCOUNT_SID || "").trim();
  const token = String(process.env.TWILIO_AUTH_TOKEN || "").trim();

  const hasMeta = Boolean(waPhoneId && waToken && !isPlaceholder(waToken));
  const hasTwilioWa = Boolean(twilioWaFrom && /^AC[A-Za-z0-9]{16,}$/.test(sid) && !isPlaceholder(token));

  return {
    configured: hasMeta || hasTwilioWa,
    provider: hasMeta ? "meta_cloud" : hasTwilioWa ? "twilio_whatsapp" : null,
    waPhoneId,
    waToken,
    twilioWaFrom,
    sid,
    token,
  };
}

export function getEmailConfig() {
  const brevoKey = String(process.env.BREVO_API_KEY || "").trim();
  const smtpUser = String(process.env.SMTP_USER || "").trim();
  const brevoSender = String(process.env.BREVO_SENDER_EMAIL || smtpUser).trim();
  const brevoSenderName = String(process.env.BREVO_SENDER_NAME || "HyperDeliv").trim();
  const resendKey = String(process.env.RESEND_API_KEY || "").trim();
  const resendFrom = String(process.env.RESEND_FROM || "").trim();

  const host = String(process.env.SMTP_HOST || "smtp.gmail.com").trim();
  const port = Number(process.env.SMTP_PORT || 465);
  // Gmail App Passwords are often pasted with spaces: strip whitespace cleanly
  const pass = String(process.env.SMTP_PASS || "").replace(/\s+/g, "").trim();
  const from = String(process.env.SMTP_FROM || "").trim() || (smtpUser ? `HyperDeliv <${smtpUser}>` : "");

  const hasBrevo = Boolean(brevoKey && !isPlaceholder(brevoKey) && brevoSender.includes("@") && !isPlaceholder(brevoSender));
  const hasResend = Boolean(resendKey && !isPlaceholder(resendKey) && resendFrom && !isPlaceholder(resendFrom));
  const hasSmtp =
    Boolean(host) &&
    Number.isFinite(port) &&
    smtpUser.includes("@") &&
    !isPlaceholder(smtpUser) &&
    pass.length >= 8 &&
    !isPlaceholder(pass);

  const provider = hasBrevo ? "brevo" : hasResend ? "resend" : hasSmtp ? "smtp" : null;
  return {
    configured: Boolean(provider),
    provider,
    hasBrevo,
    hasResend,
    hasSmtp,
    brevoKey,
    brevoSender,
    brevoSenderName,
    resendKey,
    resendFrom,
    host,
    port,
    secure: port === 465,
    user: smtpUser,
    pass,
    from,
  };
}

let cachedTransporter = null;
let cachedTransporterKey = "";

function getTransporter(cfg) {
  const key = `${cfg.host}:${cfg.port}:${cfg.user}:${cfg.pass.slice(0, 4)}`;
  if (cachedTransporter && cachedTransporterKey === key) return cachedTransporter;
  cachedTransporter = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 10000,
    auth: {
      user: cfg.user,
      pass: cfg.pass,
    },
  });
  cachedTransporterKey = key;
  return cachedTransporter;
}

export function maskPhone(phone) {
  const cleaned = String(phone || "").replace(/\s+/g, "").trim();
  if (!cleaned) return "registered phone";
  const digits = cleaned.replace(/[^\d+]/g, "");
  if (digits.length <= 4) return "••••";
  const tail = digits.slice(-4);
  const prefix = digits.startsWith("+91") ? "+91 " : digits.startsWith("+") ? "+" : "";
  return `${prefix}••••••${tail}`;
}

export function maskEmail(email) {
  const cleaned = String(email || "").trim();
  const at = cleaned.indexOf("@");
  if (at <= 0) return "registered email";
  const local = cleaned.slice(0, at);
  const domain = cleaned.slice(at);
  const visible = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${visible}••••${domain}`;
}

function normalizeE164(phone) {
  const digits = String(phone || "").replace(/[^\d+]/g, "");
  if (!digits) return "";
  if (digits.startsWith("+")) return digits;
  if (digits.length === 10) return `+91${digits}`;
  return `+${digits}`;
}

export function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function buildOtpEmailHtml({ shopName, orderCode, otp, agentName, dropLocation }) {
  const safeShop = escapeHtml(shopName || "HyperDeliv");
  const safeCode = escapeHtml(orderCode);
  const safeOtp = escapeHtml(otp);
  const safeAgent = escapeHtml(agentName || "your delivery partner");
  const safeDrop = escapeHtml(dropLocation || "your delivery address");

  return `
    <div style="font-family:Inter,Segoe UI,Arial,sans-serif;background:#f4f3ef;padding:32px 16px;color:#111318;">
      <div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:18px;overflow:hidden;border:1px solid #e5e3db;box-shadow:0 12px 30px rgba(17,19,24,0.08);">
        <div style="background:linear-gradient(135deg,#fc5d1e 0%,#e11d48 100%);padding:24px 28px;color:#ffffff;">
          <div style="font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;opacity:0.9;">HyperDeliv Handover Security</div>
          <h1 style="margin:6px 0 0;font-size:22px;font-weight:800;">Your 4-Digit Delivery OTP</h1>
        </div>
        <div style="padding:28px;">
          <p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#334155;">
            <strong>${safeShop}</strong> (via HyperDeliv) has generated your handover OTP for order
            <strong style="font-family:monospace;">${safeCode}</strong>.
          </p>
          <div style="margin:22px 0;padding:22px;background:#fff4ee;border:2px dashed #fc5d1e;border-radius:14px;text-align:center;">
            <div style="font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#dc480f;margin-bottom:6px;">Share Only Upon Arrival</div>
            <div style="font-family:ui-monospace,Menlo,Consolas,monospace;font-size:38px;font-weight:800;letter-spacing:10px;padding-left:10px;color:#111318;">${safeOtp}</div>
          </div>
          <p style="margin:0 0 10px;font-size:14px;color:#334155;line-height:1.55;">
            Tell this code <strong>only to ${safeAgent}</strong> after receiving your order at <strong>${safeDrop}</strong>.
          </p>
          <p style="margin:18px 0 0;font-size:12px;color:#64748b;border-top:1px solid #e5e3db;padding-top:14px;">
            Never share this OTP over phone before your delivery arrives. This message was sent automatically by HyperDeliv on behalf of ${safeShop}.
          </p>
        </div>
      </div>
    </div>
  `;
}

export async function sendEmail({ to, subject, text, html }) {
  const cfg = getEmailConfig();
  const recipient = String(to || "").trim();

  if (!recipient || !recipient.includes("@")) {
    return { status: "no_email", error: "No valid recipient email address on file." };
  }

  if (!cfg.configured) {
    console.warn(`[EMAIL NOT CONFIGURED] Configure BREVO_API_KEY (recommended for Render Free HTTPS) or SMTP_USER/SMTP_PASS to email ${maskEmail(recipient)}.`);
    return {
      status: "not_configured",
      error: "Email gateway is not configured yet. Add BREVO_API_KEY + BREVO_SENDER_EMAIL (recommended on Render) or SMTP_USER + SMTP_PASS.",
    };
  }

  let lastError = "";

  // 1. Primary HTTPS API: Brevo (port 443 — never blocked on Render Free; 300 free emails/day)
  if (cfg.hasBrevo) {
    try {
      const res = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: {
          "api-key": cfg.brevoKey,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          sender: { name: cfg.brevoSenderName, email: cfg.brevoSender },
          to: [{ email: recipient }],
          subject,
          textContent: text || undefined,
          htmlContent: html || undefined,
        }),
        signal: AbortSignal.timeout(10000),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        return { status: "sent", provider: "brevo", messageId: json.messageId || "brevo" };
      }
      lastError = json.message || `Brevo API error (${res.status})`;
      console.error("Brevo email send failed:", lastError);
    } catch (err) {
      lastError = err.message || "Brevo request timed out";
      console.error("Brevo email request failed:", lastError);
    }
  }

  // 2. Optional HTTPS API: Resend (port 443)
  if (cfg.hasResend) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cfg.resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: cfg.resendFrom,
          to: [recipient],
          subject,
          text: text || undefined,
          html: html || undefined,
        }),
        signal: AbortSignal.timeout(10000),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        return { status: "sent", provider: "resend", messageId: json.id || "resend" };
      }
      lastError = json.message || `Resend API error (${res.status})`;
      console.error("Resend email send failed:", lastError);
    } catch (err) {
      lastError = err.message || "Resend request timed out";
      console.error("Resend email request failed:", lastError);
    }
  }

  // 3. Fallback: Direct SMTP (fast timeouts so blocked ports on Render Free never hang)
  if (cfg.hasSmtp) {
    try {
      const transporter = getTransporter(cfg);
      const info = await transporter.sendMail({
        from: cfg.from,
        to: recipient,
        subject,
        text,
        html: html || undefined,
      });
      return { status: "sent", provider: "smtp", messageId: info.messageId };
    } catch (err) {
      lastError = err.message || "SMTP connection failed";
      console.error("SMTP email send failed:", lastError);
    }
  }

  return { status: "failed", error: lastError || "Email send failed" };
}

export async function sendSms({ to, body, otpCode = null }) {
  const cfg = getSmsConfig();
  const normalizedTo = normalizeE164(to);

  if (!normalizedTo) {
    return { status: "no_phone", error: "No recipient phone number on file." };
  }

  if (!cfg.configured) {
    return {
      status: "not_configured",
      provider: null,
      error: "No production SMS gateway configured. Add MSG91_AUTH_KEY+MSG91_TEMPLATE_ID, FAST2SMS_API_KEY, or upgraded Twilio keys in .env.",
    };
  }

  try {
    if (cfg.provider === "msg91") {
      const mobile = normalizedTo.replace(/\D/g, "");
      const res = await fetch("https://control.msg91.com/api/v5/otp", {
        method: "POST",
        headers: { authkey: cfg.msg91Key, "Content-Type": "application/json" },
        body: JSON.stringify({
          template_id: cfg.msg91TemplateId,
          mobile,
          otp: otpCode || undefined,
          sender: cfg.msg91SenderId,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json.type === "error") {
        return { status: "failed", provider: "msg91", error: json.message || `MSG91 error (${res.status})` };
      }
      return { status: "sent", provider: "msg91", sid: json.request_id || "msg91" };
    }

    if (cfg.provider === "fast2sms") {
      const mobile = normalizedTo.replace(/^\+91/, "").replace(/\D/g, "").slice(-10);
      const payload = otpCode
        ? { route: "otp", variables_values: String(otpCode), numbers: mobile }
        : { route: "q", message: body, numbers: mobile };
      const res = await fetch("https://www.fast2sms.com/dev/bulkV2", {
        method: "POST",
        headers: { authorization: cfg.fast2smsKey, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json.return === false) {
        return { status: "failed", provider: "fast2sms", error: Array.isArray(json.message) ? json.message.join(", ") : json.message || `Fast2SMS error (${res.status})` };
      }
      return { status: "sent", provider: "fast2sms", sid: json.request_id || "fast2sms" };
    }

    const auth = Buffer.from(`${cfg.sid}:${cfg.token}`).toString("base64");
    const params = new URLSearchParams({
      To: normalizedTo,
      From: cfg.from,
      Body: body,
    });

    const response = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(cfg.sid)}/Messages.json`,
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: params.toString(),
      }
    );

    if (!response.ok) {
      const errBody = await response.json().catch(() => ({}));
      const errMsg = errBody?.message || `Twilio error (${response.status})`;
      console.error("Twilio SMS send failed:", errMsg);
      return { status: "failed", provider: "twilio", error: errMsg };
    }

    const result = await response.json();
    return { status: "sent", provider: "twilio", sid: result.sid };
  } catch (err) {
    console.error("SMS gateway error:", err.message);
    return { status: "failed", provider: cfg.provider, error: err.message };
  }
}

export async function sendWhatsApp({ to, body }) {
  const cfg = getWhatsAppConfig();
  const normalizedTo = normalizeE164(to);
  if (!normalizedTo) return { status: "no_phone", error: "No phone number on file." };
  if (!cfg.configured) {
    return {
      status: "not_configured",
      provider: null,
      error: "WhatsApp API not configured. Set WHATSAPP_PHONE_NUMBER_ID+WHATSAPP_ACCESS_TOKEN or TWILIO_WHATSAPP_FROM in .env.",
    };
  }
  try {
    if (cfg.provider === "meta_cloud") {
      const phoneDigits = normalizedTo.replace(/\D/g, "");
      const res = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(cfg.waPhoneId)}/messages`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cfg.waToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: phoneDigits,
          type: "text",
          text: { body },
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) return { status: "failed", provider: "meta_cloud", error: json?.error?.message || `Meta WA error (${res.status})` };
      return { status: "sent", provider: "meta_cloud", sid: json?.messages?.[0]?.id || "wa" };
    }

    const auth = Buffer.from(`${cfg.sid}:${cfg.token}`).toString("base64");
    const params = new URLSearchParams({
      To: `whatsapp:${normalizedTo}`,
      From: cfg.twilioWaFrom.startsWith("whatsapp:") ? cfg.twilioWaFrom : `whatsapp:${cfg.twilioWaFrom}`,
      Body: body,
    });
    const res = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(cfg.sid)}/Messages.json`,
      {
        method: "POST",
        headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" },
        body: params.toString(),
      }
    );
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return { status: "failed", provider: "twilio_whatsapp", error: json?.message || `Twilio WA error (${res.status})` };
    return { status: "sent", provider: "twilio_whatsapp", sid: json?.sid || "wa" };
  } catch (err) {
    return { status: "failed", provider: cfg.provider, error: err.message };
  }
}

export async function createNotification({
  recipientId,
  orderId = null,
  category,
  title,
  message,
  payload = null,
  channel = "app",
  smsStatus = null,
  url = "/notifications",
}) {
  if (!recipientId) return;
  const ins = await query(
    `INSERT INTO dispatch_notifications
      (recipient_id, order_id, category, title, message, payload_json, channel, sms_status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      recipientId,
      orderId,
      category,
      String(title).slice(0, 160),
      String(message).slice(0, 600),
      payload ? JSON.stringify(payload) : null,
      channel,
      smsStatus,
    ]
  );

  // Real-time WebSocket push to connected browser tabs
  emitNotification(recipientId, {
    id: ins.insertId,
    orderId,
    category,
    title: String(title).slice(0, 160),
    message: String(message).slice(0, 600),
    channel,
    isRead: false,
    createdAt: new Date().toISOString(),
  });

  // Best-effort Browser/Mobile Web Push notification (non-blocking)
  sendPushToUser(recipientId, {
    title: String(title).slice(0, 120),
    body: String(message).slice(0, 220),
    url,
    tag: `hd-${category}-${orderId || ins.insertId}`,
  }).catch(() => {});

  // Optional WhatsApp update when recipient opted in & WhatsApp API is configured
  if (getWhatsAppConfig().configured && category !== "otp_sms") {
    query("SELECT phone, whatsapp_opt_in FROM users WHERE id = ? LIMIT 1", [recipientId])
      .then((rows) => {
        if (rows.length > 0 && rows[0].whatsapp_opt_in && rows[0].phone) {
          sendWhatsApp({ to: rows[0].phone, body: `HyperDeliv • ${title}\n${message}` }).catch(() => {});
        }
      })
      .catch(() => {});
  }
}

import * as webpush from "web-push";
import { query } from "../db.js";

let vapidKeys = null;
let ephemeral = false;

export function initWebPush() {
  if (vapidKeys) return { ...vapidKeys, ephemeral };
  const pub = String(process.env.VAPID_PUBLIC_KEY || "").trim();
  const priv = String(process.env.VAPID_PRIVATE_KEY || "").trim();
  const subject = String(process.env.VAPID_SUBJECT || "mailto:support@hyperdeliv.local").trim();

  if (pub && priv) {
    vapidKeys = { publicKey: pub, privateKey: priv, subject };
    ephemeral = false;
  } else {
    const generated = webpush.generateVAPIDKeys();
    vapidKeys = { ...generated, subject };
    ephemeral = true;
    console.log("[WebPush] Generated runtime VAPID keys (set VAPID_PUBLIC_KEY & VAPID_PRIVATE_KEY in .env for persistence across restarts).");
  }
  webpush.setVapidDetails(vapidKeys.subject, vapidKeys.publicKey, vapidKeys.privateKey);
  return { ...vapidKeys, ephemeral };
}

export function getPublicVapidKey() {
  const cfg = initWebPush();
  return { publicKey: cfg.publicKey, ephemeral: cfg.ephemeral };
}

export async function sendPushToUser(userId, payload) {
  if (!userId) return { sent: 0, failed: 0 };
  initWebPush();
  const subs = await query(
    "SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?",
    [Number(userId)]
  );
  if (subs.length === 0) return { sent: 0, failed: 0 };

  let sent = 0;
  let failed = 0;
  const body = JSON.stringify({
    title: payload.title || "HyperDeliv Update",
    body: payload.body || payload.message || "",
    url: payload.url || "/notifications",
    tag: payload.tag || "hyperdeliv",
  });

  for (const s of subs) {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        body
      );
      sent += 1;
    } catch (err) {
      failed += 1;
      if (err?.statusCode === 404 || err?.statusCode === 410) {
        await query("DELETE FROM push_subscriptions WHERE id = ?", [s.id]).catch(() => {});
      }
    }
  }
  return { sent, failed };
}

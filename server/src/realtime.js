import { WebSocketServer } from "ws";
import jwt from "jsonwebtoken";
import { query } from "./db.js";
import { getJwtSecret } from "./middleware/auth.js";

let wss = null;
const clients = new Set();

function safeSend(ws, payload) {
  if (ws.readyState !== 1) return;
  try {
    ws.send(JSON.stringify(payload));
  } catch {
    // Ignore dead socket write errors
  }
}

export function attachWebSocketServer(httpServer) {
  if (wss) return wss;

  wss = new WebSocketServer({ server: httpServer, path: "/ws" });

  wss.on("connection", async (ws, req) => {
    try {
      const url = new URL(req.url || "/ws", "http://localhost");
      const token = String(url.searchParams.get("token") || "").trim();
      if (!token) {
        ws.close(4401, "Authentication required");
        return;
      }

      const payload = jwt.verify(token, getJwtSecret());
      if (payload.typ && payload.typ !== "access") {
        ws.close(4401, "Invalid token type");
        return;
      }
      const userId = Number(payload.sub);
      if (payload.sid) {
        const sess = await query(
          "SELECT id FROM user_sessions WHERE id = ? AND user_id = ? AND revoked_at IS NULL AND expires_at > NOW() LIMIT 1",
          [Number(payload.sid), userId]
        );
        if (sess.length === 0) {
          ws.close(4401, "Session revoked");
          return;
        }
      }

      const client = {
        ws,
        userId,
        role: String(payload.role || "customer"),
        orderSubs: new Set(),
        alive: true,
      };
      clients.add(client);
      safeSend(ws, { type: "connected", userId, role: client.role, ts: Date.now() });

      ws.on("pong", () => {
        client.alive = true;
      });

      ws.on("message", async (raw) => {
        let msg;
        try {
          msg = JSON.parse(String(raw || "{}"));
        } catch {
          return;
        }
        if (msg.type === "ping") {
          safeSend(ws, { type: "pong", ts: Date.now() });
          return;
        }
        if (msg.type === "subscribe_order" && msg.orderId) {
          const id = Number(msg.orderId);
          if (!Number.isFinite(id)) return;
          if (client.role === "admin") {
            client.orderSubs.add(id);
            safeSend(ws, { type: "subscribed", orderId: id });
            return;
          }
          const rows = await query(
            "SELECT customer_id, vendor_id, agent_id FROM orders WHERE id = ? LIMIT 1",
            [id]
          );
          if (
            rows.length > 0 &&
            (rows[0].customer_id === userId || rows[0].vendor_id === userId || rows[0].agent_id === userId)
          ) {
            client.orderSubs.add(id);
            safeSend(ws, { type: "subscribed", orderId: id });
          }
        }
        if (msg.type === "unsubscribe_order" && msg.orderId) {
          client.orderSubs.delete(Number(msg.orderId));
        }
      });

      ws.on("close", () => clients.delete(client));
      ws.on("error", () => clients.delete(client));
    } catch {
      ws.close(4401, "Invalid or expired token");
    }
  });

  const heartbeat = setInterval(() => {
    for (const c of clients) {
      if (!c.alive) {
        clients.delete(c);
        try { c.ws.terminate(); } catch {}
        continue;
      }
      c.alive = false;
      try { c.ws.ping(); } catch {}
    }
  }, 30000);
  if (typeof heartbeat.unref === "function") heartbeat.unref();

  return wss;
}

export function getRealtimeStats() {
  return { connectedClients: clients.size };
}

function sendToOrderAudience(orderMeta, message) {
  const orderId = Number(orderMeta?.id || orderMeta?.orderId || 0);
  const participantIds = new Set(
    [orderMeta?.customerId ?? orderMeta?.customer_id, orderMeta?.vendorId ?? orderMeta?.vendor_id, orderMeta?.agentId ?? orderMeta?.agent_id]
      .filter(Boolean)
      .map(Number)
  );
  for (const c of clients) {
    if (c.role === "admin" || participantIds.has(c.userId) || (orderId && c.orderSubs.has(orderId))) {
      safeSend(c.ws, message);
    }
  }
}

export function emitOrderUpdate(orderRow, eventType = "order_updated") {
  if (!orderRow) return;
  sendToOrderAudience(orderRow, {
    type: eventType,
    orderId: orderRow.id,
    orderCode: orderRow.order_code || orderRow.orderCode,
    status: orderRow.status,
    agentId: orderRow.agent_id ?? orderRow.agentId ?? null,
    ts: Date.now(),
  });
}

export function emitRiderLocation({ orderIds = [], orders = [], agentId, lat, lng, heading = 0 }) {
  const msg = { type: "rider_location", agentId, lat, lng, heading, ts: Date.now() };
  for (const o of orders) {
    sendToOrderAudience(o, { ...msg, orderId: o.id, orderCode: o.order_code || o.orderCode });
  }
  if (orders.length === 0 && orderIds.length > 0) {
    for (const c of clients) {
      if (c.role === "admin" || c.userId === Number(agentId) || orderIds.some((id) => c.orderSubs.has(Number(id)))) {
        safeSend(c.ws, msg);
      }
    }
  }
}

export function emitChatMessage(orderRow, chatMessage) {
  sendToOrderAudience(orderRow, {
    type: "order_message",
    orderId: orderRow.id,
    orderCode: orderRow.order_code || orderRow.orderCode,
    message: chatMessage,
    ts: Date.now(),
  });
}

export function emitNotification(recipientId, notification) {
  const uid = Number(recipientId);
  for (const c of clients) {
    if (c.userId === uid) {
      safeSend(c.ws, { type: "notification", notification, ts: Date.now() });
    }
  }
}

export function emitRoleBroadcast(role, payload) {
  for (const c of clients) {
    if (c.role === role || c.role === "admin") {
      safeSend(c.ws, { ...payload, ts: Date.now() });
    }
  }
}

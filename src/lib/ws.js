import { getToken } from "./api.js";

let ws = null;
let reconnectTimer = null;
let attempts = 0;
let manualClose = false;
let connected = false;

const listeners = new Set();
const statusListeners = new Set();
const subscribedOrders = new Set();

function notifyStatus(state) {
  connected = state;
  for (const fn of statusListeners) {
    try { fn(state); } catch {}
  }
}

function getWsUrl(token) {
  const configured = String(import.meta.env.VITE_WEBSOCKET_URL || "")
    .trim()
    .replace(/\/$/, "");
  if (/^wss?:\/\//i.test(configured)) {
    const base = configured.endsWith("/ws") ? configured : `${configured}/ws`;
    return `${base}?token=${encodeURIComponent(token)}`;
  }
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}/ws?token=${encodeURIComponent(token)}`;
}

export function isWsConnected() {
  return connected;
}

export function connectWs() {
  const token = getToken();
  if (!token) return;
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;

  manualClose = false;
  try {
    ws = new WebSocket(getWsUrl(token));
  } catch {
    scheduleReconnect();
    return;
  }

  ws.onopen = () => {
    attempts = 0;
    notifyStatus(true);
    for (const orderId of subscribedOrders) {
      ws.send(JSON.stringify({ type: "subscribe_order", orderId }));
    }
  };

  ws.onmessage = (ev) => {
    let data;
    try {
      data = JSON.parse(ev.data);
    } catch {
      return;
    }
    for (const fn of listeners) {
      try { fn(data); } catch {}
    }
  };

  ws.onclose = () => {
    notifyStatus(false);
    ws = null;
    if (!manualClose && getToken()) scheduleReconnect();
  };

  ws.onerror = () => {
    try { ws?.close(); } catch {}
  };
}

function scheduleReconnect() {
  if (reconnectTimer) return;
  const delay = Math.min(15000, 1000 * Math.pow(1.6, attempts++));
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectWs();
  }, delay);
}

export function disconnectWs() {
  manualClose = true;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  subscribedOrders.clear();
  if (ws) {
    try { ws.close(); } catch {}
    ws = null;
  }
  notifyStatus(false);
}

export function subscribeOrderWs(orderId) {
  const id = Number(orderId);
  if (!id) return () => {};
  subscribedOrders.add(id);
  connectWs();
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: "subscribe_order", orderId: id }));
  }
  return () => {
    subscribedOrders.delete(id);
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "unsubscribe_order", orderId: id }));
    }
  };
}

export function onWsEvent(handler) {
  listeners.add(handler);
  connectWs();
  return () => listeners.delete(handler);
}

export function onWsStatus(handler) {
  statusListeners.add(handler);
  handler(connected);
  return () => statusListeners.delete(handler);
}

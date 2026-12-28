import "./env.js";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import http from "http";
import express from "express";
import cors from "cors";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
import { initDatabase, query } from "./db.js";
import { runSeed } from "./seed.js";
import { attachWebSocketServer } from "./realtime.js";
import { initWebPush } from "./utils/webPush.js";
import authRoutes from "./routes/auth.js";
import { apiLimiter } from "./middleware/rateLimit.js";
import catalogRoutes from "./routes/catalog.js";
import addressRoutes from "./routes/addresses.js";
import vendorRoutes from "./routes/vendor.js";
import agentRoutes from "./routes/agent.js";
import uploadRoutes from "./routes/uploads.js";
import orderRoutes from "./routes/orders.js";
import paymentRoutes from "./routes/payments.js";
import adminRoutes from "./routes/admin.js";
import notificationRoutes from "./routes/notifications.js";
import discoveryRoutes from "./routes/discovery.js";
import offersRoutes from "./routes/offers.js";
import subscriptionsRoutes from "./routes/subscriptions.js";
import billingRoutes from "./routes/billing.js";
import logisticsRoutes from "./routes/logistics.js";
import businessRoutes from "./routes/business.js";
import extrasRoutes from "./routes/extras.js";

const PORT = Number(process.env.PORT || 4000);
const API_BASE_PATH = process.env.API_BASE_PATH || "/api";

const app = express();

const corsOrigins = (process.env.CORS_ORIGIN || "http://localhost:8080,http://localhost:5173")
  .split(",")
  .map((entry) => entry.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: corsOrigins,
    credentials: true,
  })
);

app.use(
  express.json({
    limit: "2mb",
    verify: (req, _res, buf) => {
      if (req.originalUrl && req.originalUrl.includes("/payments/webhook")) {
        req.rawBody = buf.toString("utf8");
      }
    },
  })
);
app.use(express.urlencoded({ extended: true }));

app.get("/health", async (_req, res) => {
  try {
    await query("SELECT 1");
    return res.json({ ok: true, database: "connected" });
  } catch (err) {
    return res.status(503).json({ ok: false, database: "disconnected", error: err.message });
  }
});

app.use(API_BASE_PATH, apiLimiter);
app.use(`${API_BASE_PATH}/auth`, authRoutes);
app.use(`${API_BASE_PATH}/catalog`, catalogRoutes);
app.use(`${API_BASE_PATH}/addresses`, addressRoutes);
app.use(`${API_BASE_PATH}/vendor`, vendorRoutes);
app.use(`${API_BASE_PATH}/agent`, agentRoutes);
app.use(`${API_BASE_PATH}/uploads`, uploadRoutes);
app.use(`${API_BASE_PATH}/orders`, orderRoutes);
app.use(`${API_BASE_PATH}/payments`, paymentRoutes);
app.use(`${API_BASE_PATH}/admin`, adminRoutes);
app.use(`${API_BASE_PATH}/notifications`, notificationRoutes);
app.use(`${API_BASE_PATH}/discovery`, discoveryRoutes);
app.use(`${API_BASE_PATH}/offers`, offersRoutes);
app.use(`${API_BASE_PATH}/subscriptions`, subscriptionsRoutes);
app.use(`${API_BASE_PATH}/billing`, billingRoutes);
app.use(`${API_BASE_PATH}/logistics`, logisticsRoutes);
app.use(`${API_BASE_PATH}/business`, businessRoutes);
app.use(`${API_BASE_PATH}/extras`, extrasRoutes);

// Optional single-service deployment (e.g. Render Web Service serving built React frontend + API on one URL)
const distDir = path.resolve(__dirname, "../../dist");
if (fs.existsSync(path.join(distDir, "index.html"))) {
  app.use(express.static(distDir));
  app.get(/^\/(?!api(\/|$)|ws(\/|$)|health$).*/, (_req, res) => {
    res.sendFile(path.join(distDir, "index.html"));
  });
}

app.use((_req, res) => {
  res.status(404).json({ message: "API endpoint not found" });
});

// Central error handler
app.use((err, _req, res, _next) => {
  console.error("Server error:", err);
  const status = err.status || 500;
  res.status(status).json({
    message: status >= 500 ? "An unexpected server error occurred" : err.message,
  });
});

async function start() {
  await initDatabase();
  await runSeed();
  initWebPush();

  const server = http.createServer(app);
  attachWebSocketServer(server);

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`HyperDeliv backend running at http://localhost:${PORT}${API_BASE_PATH} (WS /ws active)`);
  });
}

start().catch((err) => {
  console.error("Failed to start HyperDeliv backend:", err);
  process.exit(1);
});

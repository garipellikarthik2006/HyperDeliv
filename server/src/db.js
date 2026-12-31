import "./env.js";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import mysql from "mysql2/promise";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const useDbSsl = ["true", "1", "yes", "require"].includes(
  String(process.env.DB_SSL || "").trim().toLowerCase()
);

const DB_CONFIG = {
  host: process.env.DB_HOST || "localhost",
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "",
  database: process.env.DB_NAME || "hyperdeliv",
  ...(useDbSsl ? { ssl: { minVersion: "TLSv1.2", rejectUnauthorized: true } } : {}),
};

let pool = null;

export function getPool() {
  if (!pool) {
    pool = mysql.createPool({
      ...DB_CONFIG,
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
      multipleStatements: false,
      timezone: "Z",
    });
  }
  return pool;
}

export async function query(sql, params = []) {
  const [rows] = await getPool().execute(sql, params);
  return rows;
}

export async function waitForDatabase(maxRetries = 20, delayMs = 2000) {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    let conn;
    try {
      conn = await mysql.createConnection({
        host: DB_CONFIG.host,
        port: DB_CONFIG.port,
        user: DB_CONFIG.user,
        password: DB_CONFIG.password,
        ...(DB_CONFIG.ssl ? { ssl: DB_CONFIG.ssl } : {}),
        multipleStatements: true,
      });
      await conn.query("SELECT 1");
      await conn.end();
      return;
    } catch (err) {
      if (conn) await conn.end().catch(() => {});
      console.log(`Waiting for MySQL (${attempt}/${maxRetries}): ${err.message}`);
      if (attempt === maxRetries) throw err;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

export async function initDatabase() {
  await waitForDatabase();

  const schemaPath = path.resolve(__dirname, "../db/schema.sql");
  const schemaSql = fs.readFileSync(schemaPath, "utf8");

  const bootstrapConn = await mysql.createConnection({
    host: DB_CONFIG.host,
    port: DB_CONFIG.port,
    user: DB_CONFIG.user,
    password: DB_CONFIG.password,
    ...(DB_CONFIG.ssl ? { ssl: DB_CONFIG.ssl } : {}),
    multipleStatements: true,
  });

  try {
    const dbNameSafe = DB_CONFIG.database.replace(/[^a-zA-Z0-9_]/g, "");
    const adjustedSql = schemaSql
      .replace(/CREATE DATABASE IF NOT EXISTS\s+hyperdeliv/i, `CREATE DATABASE IF NOT EXISTS \`${dbNameSafe}\``)
      .replace(/USE\s+hyperdeliv;/i, `USE \`${dbNameSafe}\`;`);
    await bootstrapConn.query(adjustedSql);
  } finally {
    await bootstrapConn.end();
  }

  await query("SELECT 1");

  // Idempotent additive migrations for existing MySQL volumes
  const imgCols = await query(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'menu_items' AND COLUMN_NAME = 'image_url'`,
    []
  );
  if (imgCols.length === 0) {
    await query("ALTER TABLE menu_items ADD COLUMN image_url VARCHAR(500) NULL AFTER is_available");
  }

  const otpStatusCols = await query(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'otp_sms_status'`,
    []
  );
  if (otpStatusCols.length === 0) {
    await query("ALTER TABLE orders ADD COLUMN otp_sms_status VARCHAR(24) NOT NULL DEFAULT 'pending' AFTER otp_verified_at");
  }

  const otpSentCols = await query(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'otp_sent_at'`,
    []
  );
  if (otpSentCols.length === 0) {
    await query("ALTER TABLE orders ADD COLUMN otp_sent_at DATETIME NULL AFTER otp_sms_status");
  }

  for (const [col, def] of [
    ["pickup_lat", "DECIMAL(10, 7) NULL AFTER pickup_location"],
    ["pickup_lng", "DECIMAL(10, 7) NULL AFTER pickup_lat"],
    ["drop_lat", "DECIMAL(10, 7) NULL AFTER drop_location"],
    ["drop_lng", "DECIMAL(10, 7) NULL AFTER drop_lat"],
  ]) {
    const exists = await query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = ?`,
      [col]
    );
    if (exists.length === 0) {
      await query(`ALTER TABLE orders ADD COLUMN ${col} ${def}`);
    }
  }

  for (const [col, def] of [
    ["lat", "DECIMAL(10, 7) NULL AFTER landmark"],
    ["lng", "DECIMAL(10, 7) NULL AFTER lat"],
  ]) {
    const exists = await query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'addresses' AND COLUMN_NAME = ?`,
      [col]
    );
    if (exists.length === 0) {
      await query(`ALTER TABLE addresses ADD COLUMN ${col} ${def}`);
    }
  }

  for (const [col, def] of [
    ["variants_json", "JSON NULL AFTER image_url"],
    ["addons_json", "JSON NULL AFTER variants_json"],
  ]) {
    const exists = await query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'menu_items' AND COLUMN_NAME = ?`,
      [col]
    );
    if (exists.length === 0) {
      await query(`ALTER TABLE menu_items ADD COLUMN ${col} ${def}`);
    }
  }

  for (const [col, def] of [
    ["referral_code", "VARCHAR(24) NULL UNIQUE AFTER bio"],
    ["referred_by", "INT NULL AFTER referral_code"],
    ["loyalty_points", "INT NOT NULL DEFAULT 0 AFTER referred_by"],
    ["membership_tier", "ENUM('none', 'plus') NOT NULL DEFAULT 'none' AFTER loyalty_points"],
    ["membership_expires_at", "DATETIME NULL AFTER membership_tier"],
  ]) {
    const exists = await query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = ?`,
      [col]
    );
    if (exists.length === 0) {
      await query(`ALTER TABLE users ADD COLUMN ${col} ${def}`);
    }
  }

  for (const [col, def] of [
    ["bundle_id", "VARCHAR(40) NULL AFTER service_fee"],
    ["coupon_code", "VARCHAR(40) NULL AFTER bundle_id"],
    ["discount_amount", "DECIMAL(10, 2) NOT NULL DEFAULT 0.00 AFTER coupon_code"],
    ["auto_discount_amount", "DECIMAL(10, 2) NOT NULL DEFAULT 0.00 AFTER discount_amount"],
    ["loyalty_points_used", "INT NOT NULL DEFAULT 0 AFTER auto_discount_amount"],
    ["loyalty_discount_amount", "DECIMAL(10, 2) NOT NULL DEFAULT 0.00 AFTER loyalty_points_used"],
    ["tip_amount", "DECIMAL(10, 2) NOT NULL DEFAULT 0.00 AFTER loyalty_discount_amount"],
    ["is_gift", "TINYINT(1) NOT NULL DEFAULT 0 AFTER tip_amount"],
    ["gift_message", "VARCHAR(240) NULL AFTER is_gift"],
    ["gift_wrap_fee", "DECIMAL(10, 2) NOT NULL DEFAULT 0.00 AFTER gift_message"],
    ["delivery_preferences_json", "JSON NULL AFTER gift_wrap_fee"],
    ["emi_plan", "VARCHAR(60) NULL AFTER payment_ref"],
    ["pay_later_due_at", "DATETIME NULL AFTER emi_plan"],
    ["refund_amount", "DECIMAL(10, 2) NOT NULL DEFAULT 0.00 AFTER pay_later_due_at"],
    ["refund_ref", "VARCHAR(120) NULL AFTER refund_amount"],
    ["refund_status", "VARCHAR(32) NULL AFTER refund_ref"],
    ["cancellation_reason", "VARCHAR(200) NULL AFTER refund_status"],
    ["cancelled_items_json", "JSON NULL AFTER cancellation_reason"],
    ["delivery_proof_url", "VARCHAR(500) NULL AFTER cancelled_items_json"],
  ]) {
    const exists = await query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = ?`,
      [col]
    );
    if (exists.length === 0) {
      await query(`ALTER TABLE orders ADD COLUMN ${col} ${def}`);
    }
  }

  // Widen orders.payment_method ENUM safely for wallet / emi / paylater
  await query(
    "ALTER TABLE orders MODIFY COLUMN payment_method ENUM('cod','upi','card','wallet','emi','paylater') NOT NULL DEFAULT 'cod'"
  ).catch(() => {});

  const wbCols = await query(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'wallet_balance'`
  );
  if (wbCols.length === 0) {
    await query("ALTER TABLE users ADD COLUMN wallet_balance DECIMAL(10, 2) NOT NULL DEFAULT 0.00 AFTER membership_expires_at");
  }

  for (const [col, def] of [
    ["email_verified", "TINYINT(1) NOT NULL DEFAULT 0 AFTER wallet_balance"],
    ["oauth_provider", "VARCHAR(24) NULL AFTER email_verified"],
    ["oauth_subject", "VARCHAR(190) NULL AFTER oauth_provider"],
    ["two_factor_enabled", "TINYINT(1) NOT NULL DEFAULT 0 AFTER oauth_subject"],
    ["two_factor_secret", "VARCHAR(120) NULL AFTER two_factor_enabled"],
    ["two_factor_backup_codes_json", "JSON NULL AFTER two_factor_secret"],
    ["failed_login_attempts", "INT NOT NULL DEFAULT 0 AFTER two_factor_backup_codes_json"],
    ["locked_until", "DATETIME NULL AFTER failed_login_attempts"],
    ["admin_sub_role", "ENUM('super_admin', 'support', 'finance') NULL AFTER locked_until"],
    ["deleted_at", "DATETIME NULL AFTER admin_sub_role"],
  ]) {
    const exists = await query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = ?`,
      [col]
    );
    if (exists.length === 0) {
      await query(`ALTER TABLE users ADD COLUMN ${col} ${def}`);
    }
  }

  // Ensure seeded demo accounts are marked verified and admin has super_admin sub-role
  await query("UPDATE users SET email_verified = 1 WHERE email LIKE '%@demo.com' AND email_verified = 0");
  await query("UPDATE users SET admin_sub_role = 'super_admin' WHERE role = 'admin' AND admin_sub_role IS NULL");

  // Section 5: Live Tracking & Logistics additive migrations
  for (const [col, def] of [
    ["whatsapp_opt_in", "TINYINT(1) NOT NULL DEFAULT 0 AFTER admin_sub_role"],
    ["kyc_status", "ENUM('not_submitted', 'pending', 'verified', 'rejected') NOT NULL DEFAULT 'not_submitted' AFTER whatsapp_opt_in"],
    ["service_zone", "VARCHAR(80) NULL DEFAULT 'Central Hub' AFTER kyc_status"],
    ["shift_start", "VARCHAR(8) NULL DEFAULT '09:00' AFTER service_zone"],
    ["shift_end", "VARCHAR(8) NULL DEFAULT '21:00' AFTER shift_start"],
    ["shift_days_json", "JSON NULL AFTER shift_end"],
  ]) {
    const exists = await query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = ?`,
      [col]
    );
    if (exists.length === 0) {
      await query(`ALTER TABLE users ADD COLUMN ${col} ${def}`);
    }
  }

  for (const [col, def] of [
    ["batch_id", "VARCHAR(40) NULL AFTER bundle_id"],
    ["distance_fee", "DECIMAL(10, 2) NOT NULL DEFAULT 0.00 AFTER delivery_fee"],
    ["surge_fee", "DECIMAL(10, 2) NOT NULL DEFAULT 0.00 AFTER distance_fee"],
    ["surge_reason", "VARCHAR(120) NULL AFTER surge_fee"],
    ["prep_minutes", "INT NOT NULL DEFAULT 16 AFTER estimated_minutes"],
    ["transit_minutes", "INT NOT NULL DEFAULT 14 AFTER prep_minutes"],
  ]) {
    const exists = await query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = ?`,
      [col]
    );
    if (exists.length === 0) {
      await query(`ALTER TABLE orders ADD COLUMN ${col} ${def}`);
    }
  }

  // Mark seeded demo rider as verified in Madhapur zone for out-of-the-box dispatch demos
  await query(
    "UPDATE users SET kyc_status = 'verified', service_zone = COALESCE(service_zone, 'Madhapur'), current_lat = COALESCE(current_lat, 17.4412), current_lng = COALESCE(current_lng, 78.3965) WHERE email = 'agent@demo.com' AND kyc_status = 'not_submitted'"
  );

  // Section 6: Vendor & Admin Business Tools additive migrations
  const vKycCols = await query(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'vendor_kyc_status'`
  );
  if (vKycCols.length === 0) {
    await query("ALTER TABLE users ADD COLUMN vendor_kyc_status ENUM('not_submitted', 'pending', 'verified', 'rejected') NOT NULL DEFAULT 'not_submitted' AFTER kyc_status");
  }

  for (const [col, def] of [
    ["stock_qty", "INT NULL AFTER is_available"],
    ["low_stock_threshold", "INT NOT NULL DEFAULT 5 AFTER stock_qty"],
  ]) {
    const exists = await query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'menu_items' AND COLUMN_NAME = ?`,
      [col]
    );
    if (exists.length === 0) {
      await query(`ALTER TABLE menu_items ADD COLUMN ${col} ${def}`);
    }
  }

  // Default commission rates in platform_settings
  await query(
    `INSERT IGNORE INTO platform_settings (setting_key, setting_value) VALUES
     ('food_commission_pct', '15'),
     ('print_commission_pct', '10'),
     ('courier_commission_pct', '15')`
  );
  await query(
    "UPDATE users SET vendor_kyc_status = 'verified' WHERE email IN ('foodvendor@demo.com','printvendor@demo.com') AND vendor_kyc_status = 'not_submitted'"
  );

  // Vendor shop/signature photo URL migration
  const vendorPhotoCols = await query(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'vendor_photo_url'`
  );
  if (vendorPhotoCols.length === 0) {
    await query("ALTER TABLE users ADD COLUMN vendor_photo_url VARCHAR(500) NULL AFTER vendor_business_name");
  }
}

export async function closeDatabase() {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

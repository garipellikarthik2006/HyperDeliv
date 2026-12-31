CREATE DATABASE IF NOT EXISTS hyperdeliv
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE hyperdeliv;

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(190) NOT NULL UNIQUE,
  phone VARCHAR(30) NULL,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('customer', 'food_vendor', 'print_vendor', 'agent', 'admin') NOT NULL DEFAULT 'customer',
  vendor_business_name VARCHAR(150) NULL,
  vendor_photo_url VARCHAR(500) NULL,
  vehicle_type VARCHAR(80) NULL,
  vehicle_number VARCHAR(40) NULL,
  is_approved TINYINT(1) NOT NULL DEFAULT 1,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  is_online TINYINT(1) NOT NULL DEFAULT 0,
  current_lat DECIMAL(10, 7) NULL,
  current_lng DECIMAL(10, 7) NULL,
  bio VARCHAR(300) NULL,
  referral_code VARCHAR(24) NULL UNIQUE,
  referred_by INT NULL,
  loyalty_points INT NOT NULL DEFAULT 0,
  membership_tier ENUM('none', 'plus') NOT NULL DEFAULT 'none',
  membership_expires_at DATETIME NULL,
  wallet_balance DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  email_verified TINYINT(1) NOT NULL DEFAULT 0,
  oauth_provider VARCHAR(24) NULL,
  oauth_subject VARCHAR(190) NULL,
  two_factor_enabled TINYINT(1) NOT NULL DEFAULT 0,
  two_factor_secret VARCHAR(120) NULL,
  two_factor_backup_codes_json JSON NULL,
  failed_login_attempts INT NOT NULL DEFAULT 0,
  locked_until DATETIME NULL,
  admin_sub_role ENUM('super_admin', 'support', 'finance') NULL,
  whatsapp_opt_in TINYINT(1) NOT NULL DEFAULT 0,
  kyc_status ENUM('not_submitted', 'pending', 'verified', 'rejected') NOT NULL DEFAULT 'not_submitted',
  vendor_kyc_status ENUM('not_submitted', 'pending', 'verified', 'rejected') NOT NULL DEFAULT 'not_submitted',
  service_zone VARCHAR(80) NULL DEFAULT 'Central Hub',
  shift_start VARCHAR(8) NULL DEFAULT '09:00',
  shift_end VARCHAR(8) NULL DEFAULT '21:00',
  shift_days_json JSON NULL,
  deleted_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_users_role (role),
  INDEX idx_users_approved (is_approved, is_active)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS addresses (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  label VARCHAR(60) NOT NULL,
  address_line VARCHAR(255) NOT NULL,
  landmark VARCHAR(120) NULL,
  lat DECIMAL(10, 7) NULL,
  lng DECIMAL(10, 7) NULL,
  is_default TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_addresses_user (user_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS menu_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  vendor_id INT NOT NULL,
  name VARCHAR(120) NOT NULL,
  description VARCHAR(300) NULL,
  category VARCHAR(60) NOT NULL DEFAULT 'Meals',
  price DECIMAL(10, 2) NOT NULL,
  is_veg TINYINT(1) NOT NULL DEFAULT 1,
  is_available TINYINT(1) NOT NULL DEFAULT 1,
  stock_qty INT NULL,
  low_stock_threshold INT NOT NULL DEFAULT 5,
  image_url VARCHAR(500) NULL,
  variants_json JSON NULL,
  addons_json JSON NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (vendor_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_menu_vendor (vendor_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS print_rates (
  id INT AUTO_INCREMENT PRIMARY KEY,
  vendor_id INT NOT NULL UNIQUE,
  bw_per_page DECIMAL(10, 2) NOT NULL DEFAULT 3.00,
  color_per_page DECIMAL(10, 2) NOT NULL DEFAULT 8.00,
  binding_fee DECIMAL(10, 2) NOT NULL DEFAULT 25.00,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (vendor_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS uploads (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  original_name VARCHAR(255) NOT NULL,
  stored_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(120) NOT NULL,
  file_size INT NOT NULL,
  url VARCHAR(500) NOT NULL,
  provider ENUM('local', 'cloudinary') NOT NULL DEFAULT 'local',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_uploads_user (user_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS orders (
  id INT AUTO_INCREMENT PRIMARY KEY,
  order_code VARCHAR(32) NOT NULL UNIQUE,
  customer_id INT NOT NULL,
  vendor_id INT NULL,
  agent_id INT NULL,
  service_type ENUM('food', 'print', 'courier') NOT NULL,
  status ENUM(
    'pending',
    'accepted',
    'preparing',
    'ready_for_pickup',
    'picked_up',
    'out_for_delivery',
    'delivered',
    'cancelled'
  ) NOT NULL DEFAULT 'pending',
  pickup_location VARCHAR(255) NOT NULL,
  pickup_lat DECIMAL(10, 7) NULL,
  pickup_lng DECIMAL(10, 7) NULL,
  drop_location VARCHAR(255) NOT NULL,
  drop_lat DECIMAL(10, 7) NULL,
  drop_lng DECIMAL(10, 7) NULL,
  recipient_name VARCHAR(120) NULL,
  recipient_phone VARCHAR(30) NULL,
  scheduled_for DATETIME NULL,
  special_instructions VARCHAR(500) NULL,
  items_json JSON NULL,
  upload_id INT NULL,
  subtotal DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  delivery_fee DECIMAL(10, 2) NOT NULL DEFAULT 20.00,
  distance_fee DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  surge_fee DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  surge_reason VARCHAR(120) NULL,
  service_fee DECIMAL(10, 2) NOT NULL DEFAULT 10.00,
  bundle_id VARCHAR(40) NULL,
  batch_id VARCHAR(40) NULL,
  coupon_code VARCHAR(40) NULL,
  discount_amount DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  auto_discount_amount DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  loyalty_points_used INT NOT NULL DEFAULT 0,
  loyalty_discount_amount DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  tip_amount DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  is_gift TINYINT(1) NOT NULL DEFAULT 0,
  gift_message VARCHAR(240) NULL,
  gift_wrap_fee DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  delivery_preferences_json JSON NULL,
  total_amount DECIMAL(10, 2) NOT NULL,
  payment_method ENUM('cod', 'upi', 'card', 'wallet', 'emi', 'paylater') NOT NULL DEFAULT 'cod',
  payment_status ENUM('pending', 'paid', 'refunded') NOT NULL DEFAULT 'pending',
  payment_ref VARCHAR(120) NULL,
  emi_plan VARCHAR(60) NULL,
  pay_later_due_at DATETIME NULL,
  refund_amount DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  refund_ref VARCHAR(120) NULL,
  refund_status VARCHAR(32) NULL,
  cancellation_reason VARCHAR(200) NULL,
  cancelled_items_json JSON NULL,
  delivery_proof_url VARCHAR(500) NULL,
  delivery_otp CHAR(4) NOT NULL,
  otp_verified_at DATETIME NULL,
  otp_sms_status VARCHAR(24) NOT NULL DEFAULT 'pending',
  otp_sent_at DATETIME NULL,
  estimated_minutes INT NOT NULL DEFAULT 30,
  prep_minutes INT NOT NULL DEFAULT 16,
  transit_minutes INT NOT NULL DEFAULT 14,
  accepted_at DATETIME NULL,
  ready_at DATETIME NULL,
  picked_up_at DATETIME NULL,
  delivered_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (customer_id) REFERENCES users(id),
  FOREIGN KEY (vendor_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (agent_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (upload_id) REFERENCES uploads(id) ON DELETE SET NULL,
  INDEX idx_orders_customer (customer_id),
  INDEX idx_orders_vendor (vendor_id),
  INDEX idx_orders_agent (agent_id),
  INDEX idx_orders_status (status),
  INDEX idx_orders_service (service_type),
  INDEX idx_orders_created (created_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS order_events (
  id INT AUTO_INCREMENT PRIMARY KEY,
  order_id INT NOT NULL,
  status VARCHAR(40) NOT NULL,
  note VARCHAR(255) NOT NULL,
  actor_id INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_events_order (order_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS reviews (
  id INT AUTO_INCREMENT PRIMARY KEY,
  order_id INT NOT NULL UNIQUE,
  customer_id INT NOT NULL,
  rating TINYINT NOT NULL,
  comment VARCHAR(500) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  FOREIGN KEY (customer_id) REFERENCES users(id),
  CHECK (rating BETWEEN 1 AND 5)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS platform_settings (
  setting_key VARCHAR(64) PRIMARY KEY,
  setting_value VARCHAR(500) NOT NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS payments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  order_id INT NOT NULL,
  user_id INT NOT NULL,
  provider VARCHAR(32) NOT NULL DEFAULT 'razorpay',
  razorpay_order_id VARCHAR(80) NOT NULL UNIQUE,
  razorpay_payment_id VARCHAR(80) NULL UNIQUE,
  razorpay_signature VARCHAR(255) NULL,
  amount_paise INT NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'INR',
  method VARCHAR(32) NULL,
  status ENUM('created', 'paid', 'failed') NOT NULL DEFAULT 'created',
  failure_reason VARCHAR(300) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id),
  INDEX idx_payments_order (order_id),
  INDEX idx_payments_user (user_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS dispatch_notifications (
  id INT AUTO_INCREMENT PRIMARY KEY,
  recipient_id INT NOT NULL,
  order_id INT NULL,
  category VARCHAR(40) NOT NULL,
  title VARCHAR(160) NOT NULL,
  message VARCHAR(600) NOT NULL,
  payload_json JSON NULL,
  channel VARCHAR(32) NOT NULL DEFAULT 'app',
  sms_status VARCHAR(24) NULL,
  is_read TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (recipient_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  INDEX idx_notif_recipient (recipient_id, is_read),
  INDEX idx_notif_order (order_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS item_reviews (
  id INT AUTO_INCREMENT PRIMARY KEY,
  menu_item_id INT NOT NULL,
  user_id INT NOT NULL,
  rating TINYINT NOT NULL,
  comment VARCHAR(600) NULL,
  photo_url VARCHAR(500) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (menu_item_id) REFERENCES menu_items(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_item_reviews_item (menu_item_id),
  INDEX idx_item_reviews_user (user_id),
  CHECK (rating BETWEEN 1 AND 5)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS favorites (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  entity_type ENUM('dish', 'kitchen', 'print_shop') NOT NULL,
  entity_id INT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  UNIQUE KEY uq_favorites_user_entity (user_id, entity_type, entity_id),
  INDEX idx_favorites_user (user_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS recently_viewed (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  menu_item_id INT NOT NULL,
  viewed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (menu_item_id) REFERENCES menu_items(id) ON DELETE CASCADE,
  UNIQUE KEY uq_recent_user_item (user_id, menu_item_id),
  INDEX idx_recent_user_viewed (user_id, viewed_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS storefront_banners (
  id INT AUTO_INCREMENT PRIMARY KEY,
  badge VARCHAR(60) NOT NULL,
  title VARCHAR(140) NOT NULL,
  subtitle VARCHAR(260) NOT NULL,
  cta_label VARCHAR(50) NOT NULL,
  cta_link VARCHAR(120) NOT NULL,
  image_key VARCHAR(40) NOT NULL,
  accent_color VARCHAR(24) NOT NULL DEFAULT '#ff4d15',
  deal_tag VARCHAR(40) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS coupons (
  id INT AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(40) NOT NULL UNIQUE,
  title VARCHAR(120) NOT NULL,
  description VARCHAR(260) NULL,
  discount_type ENUM('percent', 'flat', 'free_delivery') NOT NULL DEFAULT 'flat',
  discount_value DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  min_order DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  max_discount DECIMAL(10, 2) NULL,
  first_order_only TINYINT(1) NOT NULL DEFAULT 0,
  applicable_service ENUM('all', 'food', 'print', 'courier') NOT NULL DEFAULT 'all',
  max_uses INT NULL,
  used_count INT NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  expires_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS loyalty_transactions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  order_id INT NULL,
  delta INT NOT NULL,
  reason VARCHAR(160) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL,
  INDEX idx_loyalty_user (user_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS saved_cart_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  menu_item_id INT NOT NULL,
  variant_name VARCHAR(60) NULL,
  addon_names_json JSON NULL,
  qty INT NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (menu_item_id) REFERENCES menu_items(id) ON DELETE CASCADE,
  INDEX idx_saved_cart_user (user_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS subscriptions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  vendor_id INT NOT NULL,
  menu_item_id INT NOT NULL,
  variant_name VARCHAR(60) NULL,
  addon_names_json JSON NULL,
  qty INT NOT NULL DEFAULT 1,
  plan_type ENUM('daily', 'weekdays', 'weekly') NOT NULL DEFAULT 'daily',
  delivery_time VARCHAR(16) NOT NULL DEFAULT '12:30',
  drop_location VARCHAR(255) NOT NULL,
  drop_lat DECIMAL(10, 7) NULL,
  drop_lng DECIMAL(10, 7) NULL,
  status ENUM('active', 'paused', 'cancelled') NOT NULL DEFAULT 'active',
  unit_price DECIMAL(10, 2) NOT NULL,
  discount_pct TINYINT NOT NULL DEFAULT 10,
  next_delivery_date DATE NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (vendor_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (menu_item_id) REFERENCES menu_items(id) ON DELETE CASCADE,
  INDEX idx_subs_user (user_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS wallet_transactions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  order_id INT NULL,
  tx_type ENUM('credit', 'debit') NOT NULL,
  amount DECIMAL(10, 2) NOT NULL,
  category VARCHAR(40) NOT NULL DEFAULT 'general',
  description VARCHAR(200) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL,
  INDEX idx_wallet_tx_user (user_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS saved_payment_methods (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  method_type ENUM('upi', 'card') NOT NULL,
  label VARCHAR(80) NOT NULL,
  identifier VARCHAR(120) NOT NULL,
  network VARCHAR(32) NULL,
  is_default TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_saved_pm_user (user_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS support_tickets (
  id INT AUTO_INCREMENT PRIMARY KEY,
  ticket_code VARCHAR(32) NOT NULL UNIQUE,
  order_id INT NULL,
  user_id INT NOT NULL,
  category ENUM('damaged_item', 'wrong_item', 'missing_item', 'late_delivery', 'payment_refund', 'replacement', 'other') NOT NULL DEFAULT 'other',
  subject VARCHAR(160) NOT NULL,
  description VARCHAR(1000) NOT NULL,
  photo_url VARCHAR(500) NULL,
  status ENUM('open', 'in_review', 'resolved', 'rejected') NOT NULL DEFAULT 'open',
  resolution_note VARCHAR(500) NULL,
  refund_issued DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_tickets_user (user_id),
  INDEX idx_tickets_status (status)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS order_messages (
  id INT AUTO_INCREMENT PRIMARY KEY,
  order_id INT NOT NULL,
  sender_id INT NOT NULL,
  sender_role VARCHAR(32) NOT NULL,
  sender_name VARCHAR(120) NOT NULL,
  message VARCHAR(600) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_order_msg_order (order_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS auth_tokens (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  purpose ENUM('email_verify', 'password_reset', 'phone_login') NOT NULL,
  token_hash CHAR(64) NOT NULL,
  target VARCHAR(190) NULL,
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_auth_tokens_lookup (user_id, purpose, expires_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS user_sessions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  refresh_token_hash CHAR(64) NOT NULL UNIQUE,
  device_label VARCHAR(120) NOT NULL DEFAULT 'Web Browser',
  user_agent VARCHAR(300) NULL,
  ip_address VARCHAR(64) NULL,
  last_active_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at DATETIME NOT NULL,
  revoked_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_sessions_user (user_id, revoked_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  endpoint VARCHAR(500) NOT NULL UNIQUE,
  p256dh VARCHAR(255) NOT NULL,
  auth VARCHAR(255) NOT NULL,
  user_agent VARCHAR(300) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_push_user (user_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS rider_kyc_documents (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  doc_type ENUM('driving_license', 'aadhaar_masked', 'vehicle_rc', 'selfie') NOT NULL,
  original_name VARCHAR(255) NOT NULL,
  stored_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(120) NOT NULL,
  file_size INT NOT NULL,
  status ENUM('pending', 'verified', 'rejected') NOT NULL DEFAULT 'pending',
  review_note VARCHAR(300) NULL,
  reviewed_by INT NULL,
  reviewed_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_kyc_user (user_id),
  INDEX idx_kyc_status (status)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS delivery_batches (
  id INT AUTO_INCREMENT PRIMARY KEY,
  batch_code VARCHAR(32) NOT NULL UNIQUE,
  agent_id INT NULL,
  status ENUM('planned', 'active', 'completed') NOT NULL DEFAULT 'active',
  stop_count INT NOT NULL DEFAULT 0,
  total_distance_km DECIMAL(8, 2) NOT NULL DEFAULT 0.00,
  saved_distance_km DECIMAL(8, 2) NOT NULL DEFAULT 0.00,
  route_order_json JSON NULL,
  created_by INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (agent_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS payout_accounts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL UNIQUE,
  account_holder VARCHAR(120) NOT NULL,
  bank_name VARCHAR(120) NOT NULL,
  account_last4 CHAR(4) NOT NULL,
  ifsc VARCHAR(20) NOT NULL,
  upi_id VARCHAR(120) NULL,
  razorpay_account_id VARCHAR(80) NULL,
  is_verified TINYINT(1) NOT NULL DEFAULT 0,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS payouts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  payout_code VARCHAR(32) NOT NULL UNIQUE,
  user_id INT NOT NULL,
  role VARCHAR(32) NOT NULL,
  period_label VARCHAR(60) NOT NULL,
  gross_amount DECIMAL(10, 2) NOT NULL,
  commission_pct DECIMAL(5, 2) NOT NULL DEFAULT 15.00,
  commission_amount DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  net_amount DECIMAL(10, 2) NOT NULL,
  provider VARCHAR(40) NOT NULL DEFAULT 'demo_ledger',
  provider_ref VARCHAR(120) NULL,
  status ENUM('pending', 'processed', 'failed') NOT NULL DEFAULT 'processed',
  processed_by INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (processed_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_payouts_user (user_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS store_schedules (
  user_id INT PRIMARY KEY,
  weekly_hours_json JSON NOT NULL,
  holidays_json JSON NULL,
  timezone VARCHAR(40) NOT NULL DEFAULT 'Asia/Kolkata',
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS store_branches (
  id INT AUTO_INCREMENT PRIMARY KEY,
  vendor_id INT NOT NULL,
  branch_name VARCHAR(120) NOT NULL,
  address VARCHAR(255) NOT NULL,
  zone VARCHAR(80) NULL DEFAULT 'Central Hub',
  lat DECIMAL(10, 7) NULL,
  lng DECIMAL(10, 7) NULL,
  phone VARCHAR(30) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (vendor_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_branches_vendor (vendor_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS promo_campaigns (
  id INT AUTO_INCREMENT PRIMARY KEY,
  vendor_id INT NOT NULL,
  title VARCHAR(140) NOT NULL,
  campaign_type ENUM('discount', 'bogo', 'sponsored', 'flash') NOT NULL DEFAULT 'discount',
  discount_pct TINYINT NOT NULL DEFAULT 0,
  banner_text VARCHAR(240) NULL,
  starts_at DATETIME NULL,
  ends_at DATETIME NULL,
  budget DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  status ENUM('pending', 'active', 'paused', 'ended') NOT NULL DEFAULT 'pending',
  impressions INT NOT NULL DEFAULT 0,
  clicks INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (vendor_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_campaigns_vendor (vendor_id),
  INDEX idx_campaigns_status (status)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS vendor_kyc_documents (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  doc_type ENUM('fssai_license', 'gst_certificate', 'shop_photo', 'owner_id') NOT NULL,
  original_name VARCHAR(255) NOT NULL,
  stored_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(120) NOT NULL,
  file_size INT NOT NULL,
  status ENUM('pending', 'verified', 'rejected') NOT NULL DEFAULT 'pending',
  review_note VARCHAR(300) NULL,
  reviewed_by INT NULL,
  reviewed_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_vkyc_user (user_id),
  INDEX idx_vkyc_status (status)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  actor_id INT NULL,
  actor_name VARCHAR(120) NOT NULL,
  actor_role VARCHAR(40) NOT NULL,
  action VARCHAR(80) NOT NULL,
  target_type VARCHAR(40) NULL,
  target_id VARCHAR(60) NULL,
  details_json JSON NULL,
  ip_address VARCHAR(64) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_audit_action (action),
  INDEX idx_audit_created (created_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS seller_reviews (
  id INT AUTO_INCREMENT PRIMARY KEY,
  vendor_id INT NOT NULL,
  user_id INT NOT NULL,
  rating TINYINT NOT NULL,
  comment VARCHAR(500) NULL,
  tags_json JSON NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (vendor_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_seller_rev_vendor (vendor_id),
  CHECK (rating BETWEEN 1 AND 5)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS return_requests (
  id INT AUTO_INCREMENT PRIMARY KEY,
  return_code VARCHAR(32) NOT NULL UNIQUE,
  order_id INT NOT NULL,
  user_id INT NOT NULL,
  request_type ENUM('return_pickup', 'exchange', 'refund_only') NOT NULL DEFAULT 'return_pickup',
  reason VARCHAR(240) NOT NULL,
  pickup_address VARCHAR(255) NOT NULL,
  scheduled_slot VARCHAR(80) NULL,
  status ENUM('requested', 'approved', 'pickup_scheduled', 'picked_up', 'completed', 'rejected') NOT NULL DEFAULT 'requested',
  agent_id INT NULL,
  refund_amount DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  admin_note VARCHAR(300) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (agent_id) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_returns_user (user_id),
  INDEX idx_returns_status (status)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS product_questions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  menu_item_id INT NOT NULL,
  user_id INT NOT NULL,
  question VARCHAR(400) NOT NULL,
  answer VARCHAR(600) NULL,
  answered_by INT NULL,
  answered_role VARCHAR(32) NULL,
  answered_at DATETIME NULL,
  helpful_count INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (menu_item_id) REFERENCES menu_items(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (answered_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_qa_item (menu_item_id)
) ENGINE=InnoDB;

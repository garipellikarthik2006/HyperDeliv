import "./env.js";
import bcrypt from "bcryptjs";
import { query, initDatabase, closeDatabase } from "./db.js";

const DEFAULT_SETTINGS = [
  ["service_food_enabled", "true"],
  ["service_print_enabled", "true"],
  ["service_courier_enabled", "true"],
  ["base_delivery_fee", "20"],
  ["service_fee", "10"],
  ["courier_small_fee", "35"],
  ["courier_medium_fee", "65"],
  ["courier_large_fee", "110"],
  ["delivery_radius_km", "8"],
  ["free_delivery_threshold", "299"],
  ["hub_lat", "17.4325"],
  ["hub_lng", "78.4071"],
  ["operational_hours", "07:00 - 23:00"],
  ["announcement_banner", "Fast local delivery for home-cooked food, parcels, and printouts."],
];

const DEMO_USERS = [
  {
    full_name: "Priya Sharma",
    email: "user@demo.com",
    phone: "+91 90001 11223",
    password: "user123",
    role: "customer",
    bio: "Hostel Block A resident who loves fresh homemade meals.",
  },
  {
    full_name: "Lakshmi Devi",
    email: "foodvendor@demo.com",
    phone: "+91 98480 22334",
    password: "vendor123",
    role: "food_vendor",
    vendor_business_name: "Amma's Home Kitchen",
    is_online: 1,
    bio: "Fresh South & North Indian homemade tiffins prepared daily.",
  },
  {
    full_name: "Vikram Reddy",
    email: "kitchen2@demo.com",
    phone: "+91 98480 33445",
    password: "vendor123",
    role: "food_vendor",
    vendor_business_name: "Spice Box Tiffins",
    is_online: 1,
    bio: "Healthy meal bowls, homestyle curries, and snacks.",
  },
  {
    full_name: "Anand Verma",
    email: "printvendor@demo.com",
    phone: "+91 98480 44556",
    password: "print123",
    role: "print_vendor",
    vendor_business_name: "Campus Quick Print",
    is_online: 1,
    bio: "Same-hour B&W, color printing, spiral binding, and lamination.",
  },
  {
    full_name: "Suresh Rao",
    email: "print2@demo.com",
    phone: "+91 98480 55667",
    password: "print123",
    role: "print_vendor",
    vendor_business_name: "Metro Copy Hub",
    is_online: 1,
    bio: "Affordable bulk academic printing and document delivery.",
  },
  {
    full_name: "Ramesh Kumar",
    email: "agent@demo.com",
    phone: "+91 98765 43210",
    password: "agent123",
    role: "agent",
    vehicle_type: "Honda Activa",
    vehicle_number: "TS 08 EN 1234",
    is_online: 1,
    current_lat: 17.4239,
    current_lng: 78.4738,
    bio: "3+ years hyperlocal delivery experience.",
  },
  {
    full_name: "Kiran Patel",
    email: "admin@demo.com",
    phone: "+91 99999 00001",
    password: "admin123",
    role: "admin",
    bio: "Platform Operations Administrator.",
  },
  {
    full_name: "Meena's Cloud Kitchen",
    email: "pendingvendor@demo.com",
    phone: "+91 97000 12345",
    password: "vendor123",
    role: "food_vendor",
    vendor_business_name: "Meena's Cloud Kitchen",
    is_approved: 0,
    is_online: 0,
    bio: "Awaiting admin verification.",
  },
];

async function upsertUser(user) {
  const existing = await query("SELECT id FROM users WHERE email = ?", [user.email]);
  if (existing.length > 0) return existing[0].id;

  const passwordHash = await bcrypt.hash(user.password, 10);
  const result = await query(
    `INSERT INTO users
      (full_name, email, phone, password_hash, role, vendor_business_name, vehicle_type, vehicle_number, is_approved, is_active, is_online, current_lat, current_lng, bio)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
    [
      user.full_name,
      user.email,
      user.phone || null,
      passwordHash,
      user.role,
      user.vendor_business_name || null,
      user.vehicle_type || null,
      user.vehicle_number || null,
      user.is_approved ?? 1,
      user.is_online ?? 0,
      user.current_lat ?? null,
      user.current_lng ?? null,
      user.bio || null,
    ]
  );
  return result.insertId;
}

export async function runSeed() {
  for (const [key, value] of DEFAULT_SETTINGS) {
    await query(
      "INSERT IGNORE INTO platform_settings (setting_key, setting_value) VALUES (?, ?)",
      [key, value]
    );
  }

  const userIds = {};
  for (const user of DEMO_USERS) {
    userIds[user.email] = await upsertUser(user);
  }

  const customerId = userIds["user@demo.com"];
  const foodVendor1 = userIds["foodvendor@demo.com"];
  const foodVendor2 = userIds["kitchen2@demo.com"];
  const printVendor1 = userIds["printvendor@demo.com"];
  const printVendor2 = userIds["print2@demo.com"];
  const agentId = userIds["agent@demo.com"];

  const existingAddresses = await query("SELECT COUNT(*) AS cnt FROM addresses WHERE user_id = ?", [customerId]);
  if (existingAddresses[0].cnt === 0) {
    await query(
      `INSERT INTO addresses (user_id, label, address_line, landmark, is_default) VALUES
        (?, 'Hostel', 'Block A, Room 204, Campus Hostel Complex, Gachibowli', 'Near Central Canteen', 1),
        (?, 'Department', 'CSE Block, 2nd Floor, Main Academic Building', 'Opposite Library', 0)`,
      [customerId, customerId]
    );
  }

  const existingMenu1 = await query("SELECT COUNT(*) AS cnt FROM menu_items WHERE vendor_id = ?", [foodVendor1]);
  if (existingMenu1[0].cnt === 0) {
    await query(
      `INSERT INTO menu_items (vendor_id, name, description, category, price, is_veg, is_available) VALUES
        (?, 'Homestyle Veg Thali', 'Steamed rice, dal tadka, seasonal sabzi, 2 rotis, curd & pickle', 'Thali', 120.00, 1, 1),
        (?, 'Hyderabadi Chicken Curry Bowl', 'Slow-cooked homestyle chicken curry with jeera rice', 'Meals', 160.00, 0, 1),
        (?, 'Paneer Butter Masala Combo', 'Rich tomato-butter gravy with 3 soft phulkas and salad', 'Combo', 150.00, 1, 1),
        (?, 'Masala Poha & Chai', 'Light flattened rice breakfast with peanuts and ginger tea', 'Breakfast', 75.00, 1, 1)`,
      [foodVendor1, foodVendor1, foodVendor1, foodVendor1]
    );
  }

  const existingMenu2 = await query("SELECT COUNT(*) AS cnt FROM menu_items WHERE vendor_id = ?", [foodVendor2]);
  if (existingMenu2[0].cnt === 0) {
    await query(
      `INSERT INTO menu_items (vendor_id, name, description, category, price, is_veg, is_available) VALUES
        (?, 'Dal Khichdi Comfort Bowl', 'Ghee-topped moong dal khichdi with papad and raita', 'Meals', 110.00, 1, 1),
        (?, 'Egg Biryani Box', 'Fragrant basmati rice layered with spiced eggs and mirchi ka salan', 'Biryani', 145.00, 0, 1),
        (?, 'Rajma Chawal Tiffin', 'Slow-simmered Punjabi rajma with steamed basmati rice', 'Thali', 125.00, 1, 1),
        (?, 'Fresh Fruit & Sprouts Salad', 'Protein-rich sprouts with seasonal fruits and lime dressing', 'Healthy', 90.00, 1, 1)`,
      [foodVendor2, foodVendor2, foodVendor2, foodVendor2]
    );
  }

  await query(
    `INSERT IGNORE INTO print_rates (vendor_id, bw_per_page, color_per_page, binding_fee) VALUES
      (?, 3.00, 8.00, 25.00),
      (?, 2.50, 7.00, 20.00)`,
    [printVendor1, printVendor2]
  );

  // Backfill realistic variants & add-ons for dishes that don't have them yet
  const uncustomized = await query(
    "SELECT id, category, is_veg, name FROM menu_items WHERE variants_json IS NULL"
  );
  for (const dish of uncustomized) {
    let variants;
    let addons;
    if (/breakfast|poha/i.test(`${dish.category} ${dish.name}`)) {
      variants = [
        { name: "Regular Plate", priceDelta: 0 },
        { name: "Large Plate", priceDelta: 30 },
        { name: "Combo (2x Chai)", priceDelta: 45 },
      ];
      addons = [
        { name: "Extra Ginger Chai", price: 20 },
        { name: "Roasted Peanuts Topping", price: 10 },
        { name: "Sev & Lemon Cup", price: 15 },
      ];
    } else if (/healthy|salad/i.test(`${dish.category} ${dish.name}`)) {
      variants = [
        { name: "Regular Bowl", priceDelta: 0 },
        { name: "Protein Boost Bowl", priceDelta: 35 },
      ];
      addons = [
        { name: "Boiled Egg Topping", price: 20 },
        { name: "Mint Lime Dressing", price: 15 },
        { name: "Roasted Almonds", price: 30 },
      ];
    } else {
      variants = [
        { name: "Regular", priceDelta: 0 },
        { name: "Large (+50% portion)", priceDelta: 45 },
        { name: "Family Pack (Serves 3)", priceDelta: 120 },
      ];
      addons = [
        { name: "Extra Soft Roti (2 pcs)", price: 25 },
        { name: "Fresh Curd / Raita", price: 20 },
        { name: "Gulab Jamun (2 pcs)", price: 35 },
        { name: "Masala Papad", price: 15 },
      ];
    }
    await query(
      "UPDATE menu_items SET variants_json = ?, addons_json = ? WHERE id = ?",
      [JSON.stringify(variants), JSON.stringify(addons), dish.id]
    );
  }

  // Seed storefront carousel banners
  const bannerCnt = await query("SELECT COUNT(*) AS cnt FROM storefront_banners");
  if (bannerCnt[0].cnt === 0) {
    await query(
      `INSERT INTO storefront_banners (badge, title, subtitle, cta_label, cta_link, image_key, accent_color, deal_tag, is_active, sort_order) VALUES
        ('Fresh Today • Home Kitchens', 'Homemade Thalis & Biryani, delivered hot in 25 min.', 'Explore verified neighborhood kitchens with customizable portions, add-ons, and OTP-secured handover.', 'Order Food Now', '/food', 'kitchenThali', '#ff4d15', 'From ₹75', 1, 1),
        ('Same-Hour Studio Printing', 'Upload PDFs & get spiral-bound prints at your door.', 'Compare B&W and color rates across local shops with instant live quote preview and secure downloads.', 'Print Documents', '/print', 'servicePrint', '#4338ca', 'From ₹2.5/pg', 1, 2),
        ('Express Local Parcels', 'Keys, laptops & documents delivered across town.', 'Pin pickup & drop on the interactive map with turn-by-turn rider navigation and email OTP protection.', 'Send a Parcel', '/courier', 'serviceCourier', '#0f766e', 'From ₹35', 1, 3)`
    );
  }

  // Seed starter item reviews so ratings, sorting & detail pages shine on day one
  const revCnt = await query("SELECT COUNT(*) AS cnt FROM item_reviews");
  if (revCnt[0].cnt === 0) {
    const allDishes = await query("SELECT id, name FROM menu_items ORDER BY id ASC LIMIT 8");
    const sampleComments = [
      { rating: 5, comment: "Tastes just like home! Fresh rotis, generous sabzi portion, and still piping hot on arrival." },
      { rating: 5, comment: "Super comforting and not overly oily. My go-to lunch order during busy college weeks." },
      { rating: 4, comment: "Really good flavor and clean packaging. Slightly spicy just the way I like it." },
      { rating: 5, comment: "Great value for the price — added extra raita and Gulab Jamun and loved every bite." },
    ];
    for (let i = 0; i < allDishes.length; i++) {
      const s = sampleComments[i % sampleComments.length];
      await query(
        "INSERT INTO item_reviews (menu_item_id, user_id, rating, comment) VALUES (?, ?, ?, ?)",
        [allDishes[i].id, i % 2 === 0 ? customerId : agentId, s.rating, s.comment]
      );
    }
  }

  // Backfill unique referral codes for existing users
  const noRef = await query("SELECT id, full_name FROM users WHERE referral_code IS NULL");
  for (const u of noRef) {
    const code = `HD${String(u.full_name || "USR").replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase().padEnd(2, "X")}${u.id}9`;
    await query("UPDATE IGNORE users SET referral_code = ? WHERE id = ?", [code.slice(0, 16), u.id]);
  }

  // Seed default coupons & promo codes
  const couponCnt = await query("SELECT COUNT(*) AS cnt FROM coupons");
  if (couponCnt[0].cnt === 0) {
    await query(
      `INSERT INTO coupons (code, title, description, discount_type, discount_value, min_order, max_discount, first_order_only, applicable_service, is_active) VALUES
        ('FIRST50', '50% Off First Order', 'Save 50% up to ₹100 on your very first HyperDeliv order.', 'percent', 50.00, 100.00, 100.00, 1, 'all', 1),
        ('SAVE30', 'Flat ₹30 Off', 'Instant ₹30 discount on orders of ₹199 or more.', 'flat', 30.00, 199.00, 30.00, 0, 'all', 1),
        ('FREEDEL', 'Free Delivery', 'Waive the delivery fee on orders ₹149 or above.', 'free_delivery', 0.00, 149.00, NULL, 0, 'all', 1),
        ('PRINT20', '₹20 Off Printing', 'Flat ₹20 off document printing orders ₹120+.', 'flat', 20.00, 120.00, 20.00, 0, 'print', 1)`
    );
  }

  const existingOrders = await query("SELECT COUNT(*) AS cnt FROM orders");
  if (existingOrders[0].cnt === 0) {
    const sample1 = await query(
      `INSERT INTO orders
        (order_code, customer_id, vendor_id, agent_id, service_type, status, pickup_location, drop_location, recipient_name, recipient_phone, special_instructions, items_json, subtotal, delivery_fee, service_fee, total_amount, payment_method, payment_status, payment_ref, delivery_otp, estimated_minutes, accepted_at, ready_at, picked_up_at)
       VALUES (?, ?, ?, ?, 'food', 'out_for_delivery', ?, ?, 'Priya Sharma', '+91 90001 11223', 'Call at main gate', ?, 240.00, 20.00, 10.00, 270.00, 'upi', 'paid', 'TXN-DEMO-1001', '4821', 15, NOW(), NOW(), NOW())`,
      [
        "HD-F-10001",
        customerId,
        foodVendor1,
        agentId,
        "Amma's Home Kitchen, Madhapur",
        "Block A, Room 204, Campus Hostel Complex",
        JSON.stringify([
          { name: "Homestyle Veg Thali", quantity: 2, price: 120 },
        ]),
      ]
    );

    await query(
      `INSERT INTO order_events (order_id, status, note, actor_id) VALUES
        (?, 'pending', 'Order placed by customer', ?),
        (?, 'accepted', 'Kitchen accepted the order', ?),
        (?, 'preparing', 'Meal preparation started', ?),
        (?, 'ready_for_pickup', 'Packed and ready for pickup', ?),
        (?, 'picked_up', 'Delivery agent Ramesh picked up the meal', ?),
        (?, 'out_for_delivery', 'Agent is on the way to your location', ?)`,
      [
        sample1.insertId, customerId,
        sample1.insertId, foodVendor1,
        sample1.insertId, foodVendor1,
        sample1.insertId, foodVendor1,
        sample1.insertId, agentId,
        sample1.insertId, agentId,
      ]
    );

    const sample2 = await query(
      `INSERT INTO orders
        (order_code, customer_id, vendor_id, agent_id, service_type, status, pickup_location, drop_location, recipient_name, recipient_phone, special_instructions, items_json, subtotal, delivery_fee, service_fee, total_amount, payment_method, payment_status, delivery_otp, estimated_minutes)
       VALUES (?, ?, NULL, NULL, 'courier', 'pending', ?, ?, 'Arjun Mehta', '+91 91111 22334', 'Handle laptop charger carefully', ?, 35.00, 20.00, 10.00, 65.00, 'cod', 'pending', '7394', 35)`,
      [
        "HD-C-10002",
        customerId,
        "Block A, Room 204, Campus Hostel Complex",
        "Tech Park Tower 2, Hitec City",
        JSON.stringify({
          parcelSize: "small",
          category: "Electronics",
          fragile: true,
          weightKg: 0.6,
        }),
      ]
    );

    await query(
      `INSERT INTO order_events (order_id, status, note, actor_id) VALUES
        (?, 'pending', 'Courier pickup requested', ?)`,
      [sample2.insertId, customerId]
    );

    const sample3 = await query(
      `INSERT INTO orders
        (order_code, customer_id, vendor_id, agent_id, service_type, status, pickup_location, drop_location, recipient_name, recipient_phone, items_json, subtotal, delivery_fee, service_fee, total_amount, payment_method, payment_status, payment_ref, delivery_otp, otp_verified_at, estimated_minutes, accepted_at, ready_at, picked_up_at, delivered_at)
       VALUES (?, ?, ?, ?, 'food', 'delivered', ?, ?, 'Priya Sharma', '+91 90001 11223', ?, 145.00, 20.00, 10.00, 175.00, 'card', 'paid', 'TXN-DEMO-0999', '1205', NOW(), 25, NOW(), NOW(), NOW(), NOW())`,
      [
        "HD-F-10000",
        customerId,
        foodVendor2,
        agentId,
        "Spice Box Tiffins, Kondapur",
        "CSE Block, 2nd Floor, Main Academic Building",
        JSON.stringify([
          { name: "Egg Biryani Box", quantity: 1, price: 145 },
        ]),
      ]
    );

    await query(
      `INSERT INTO order_events (order_id, status, note, actor_id) VALUES
        (?, 'pending', 'Order placed by customer', ?),
        (?, 'delivered', 'Delivered and verified with OTP', ?)`,
      [sample3.insertId, customerId, sample3.insertId, agentId]
    );
  }
}

const isDirectRun = process.argv[1] && process.argv[1].endsWith("seed.js");
if (isDirectRun) {
  initDatabase()
    .then(() => runSeed())
    .then(() => {
      console.log("MySQL database seeded successfully.");
      return closeDatabase();
    })
    .then(() => process.exit(0))
    .catch((err) => {
      console.error("Seeding failed:", err);
      process.exit(1);
    });
}

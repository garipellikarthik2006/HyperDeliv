import { Router } from "express";
import { query } from "../db.js";
import { asyncHandler, requireAuth } from "../middleware/auth.js";
import { safeJsonParse } from "../utils/helpers.js";

const router = Router();
router.use(requireAuth);

const VALID_ENTITY_TYPES = new Set(["dish", "kitchen", "print_shop"]);

router.get(
  "/favorites",
  asyncHandler(async (req, res) => {
    const rows = await query(
      "SELECT entity_type, entity_id, created_at FROM favorites WHERE user_id = ? ORDER BY created_at DESC",
      [req.user.id]
    );

    const dishIds = rows.filter((r) => r.entity_type === "dish").map((r) => r.entity_id);
    const kitchenIds = rows.filter((r) => r.entity_type === "kitchen").map((r) => r.entity_id);
    const shopIds = rows.filter((r) => r.entity_type === "print_shop").map((r) => r.entity_id);

    let dishes = [];
    if (dishIds.length > 0) {
      const ph = dishIds.map(() => "?").join(",");
      const dRows = await query(
        `SELECT m.id, m.vendor_id, m.name, m.description, m.category, m.price, m.is_veg, m.image_url,
                u.full_name AS vendor_full_name, u.vendor_business_name, u.is_online,
                COALESCE(AVG(r.rating), 0) AS avg_rating, COUNT(r.id) AS review_count
         FROM menu_items m
         JOIN users u ON u.id = m.vendor_id
         LEFT JOIN item_reviews r ON r.menu_item_id = m.id
         WHERE m.id IN (${ph})
         GROUP BY m.id`,
        dishIds
      );
      dishes = dRows.map((d) => ({
        id: d.id,
        vendorId: d.vendor_id,
        name: d.name,
        description: d.description || "",
        category: d.category,
        price: Number(d.price),
        isVeg: Boolean(d.is_veg),
        imageUrl: d.image_url || "",
        avgRating: Number(Number(d.avg_rating || 0).toFixed(1)),
        reviewCount: Number(d.review_count || 0),
        kitchen: {
          id: d.vendor_id,
          name: d.vendor_business_name || d.vendor_full_name,
          isOnline: Boolean(d.is_online),
        },
      }));
    }

    let kitchens = [];
    if (kitchenIds.length > 0) {
      const ph = kitchenIds.map(() => "?").join(",");
      const kRows = await query(
        `SELECT id, full_name, vendor_business_name, vendor_photo_url, bio, is_online
         FROM users WHERE id IN (${ph}) AND role = 'food_vendor'`,
        kitchenIds
      );
      kitchens = kRows.map((k) => ({
        id: k.id,
        name: k.vendor_business_name || k.full_name,
        photoUrl: k.vendor_photo_url || "",
        bio: k.bio || "",
        isOnline: Boolean(k.is_online),
      }));
    }

    let printShops = [];
    if (shopIds.length > 0) {
      const ph = shopIds.map(() => "?").join(",");
      const sRows = await query(
        `SELECT u.id, u.full_name, u.vendor_business_name, u.vendor_photo_url, u.bio, u.is_online,
                COALESCE(r.bw_per_page, 3.00) AS bw_per_page,
                COALESCE(r.color_per_page, 8.00) AS color_per_page,
                COALESCE(r.binding_fee, 25.00) AS binding_fee
         FROM users u
         LEFT JOIN print_rates r ON r.vendor_id = u.id
         WHERE u.id IN (${ph}) AND u.role = 'print_vendor'`,
        shopIds
      );
      printShops = sRows.map((s) => ({
        id: s.id,
        name: s.vendor_business_name || s.full_name,
        photoUrl: s.vendor_photo_url || "",
        bio: s.bio || "",
        isOnline: Boolean(s.is_online),
        rates: {
          bwPerPage: Number(s.bw_per_page),
          colorPerPage: Number(s.color_per_page),
          bindingFee: Number(s.binding_fee),
        },
      }));
    }

    return res.json({
      ids: { dish: dishIds, kitchen: kitchenIds, print_shop: shopIds },
      dishes,
      kitchens,
      printShops,
    });
  })
);

router.post(
  "/favorites/toggle",
  asyncHandler(async (req, res) => {
    const entityType = String(req.body.entityType || "").trim();
    const entityId = Number(req.body.entityId);

    if (!VALID_ENTITY_TYPES.has(entityType) || !entityId) {
      return res.status(400).json({ message: "Valid entityType and entityId are required" });
    }

    const existing = await query(
      "SELECT id FROM favorites WHERE user_id = ? AND entity_type = ? AND entity_id = ? LIMIT 1",
      [req.user.id, entityType, entityId]
    );

    if (existing.length > 0) {
      await query("DELETE FROM favorites WHERE id = ?", [existing[0].id]);
      return res.json({ favorited: false, entityType, entityId });
    }

    await query(
      "INSERT INTO favorites (user_id, entity_type, entity_id) VALUES (?, ?, ?)",
      [req.user.id, entityType, entityId]
    );
    return res.status(201).json({ favorited: true, entityType, entityId });
  })
);

router.get(
  "/recently-viewed",
  asyncHandler(async (req, res) => {
    const rows = await query(
      `SELECT m.id, m.vendor_id, m.name, m.description, m.category, m.price, m.is_veg, m.image_url,
              u.full_name AS vendor_full_name, u.vendor_business_name, u.is_online,
              rv.viewed_at,
              COALESCE(AVG(r.rating), 0) AS avg_rating, COUNT(r.id) AS review_count
       FROM recently_viewed rv
       JOIN menu_items m ON m.id = rv.menu_item_id AND m.is_available = 1
       JOIN users u ON u.id = m.vendor_id
       LEFT JOIN item_reviews r ON r.menu_item_id = m.id
       WHERE rv.user_id = ?
       GROUP BY m.id, rv.viewed_at
       ORDER BY rv.viewed_at DESC
       LIMIT 10`,
      [req.user.id]
    );

    return res.json({
      items: rows.map((d) => ({
        id: d.id,
        vendorId: d.vendor_id,
        name: d.name,
        description: d.description || "",
        category: d.category,
        price: Number(d.price),
        isVeg: Boolean(d.is_veg),
        imageUrl: d.image_url || "",
        avgRating: Number(Number(d.avg_rating || 0).toFixed(1)),
        reviewCount: Number(d.review_count || 0),
        viewedAt: d.viewed_at,
        kitchen: {
          id: d.vendor_id,
          name: d.vendor_business_name || d.vendor_full_name,
          isOnline: Boolean(d.is_online),
        },
      })),
    });
  })
);

router.post(
  "/recently-viewed",
  asyncHandler(async (req, res) => {
    const menuItemId = Number(req.body.menuItemId);
    if (!menuItemId) return res.status(400).json({ message: "menuItemId is required" });

    const exists = await query("SELECT id FROM menu_items WHERE id = ? LIMIT 1", [menuItemId]);
    if (exists.length === 0) return res.status(404).json({ message: "Dish not found" });

    await query(
      `INSERT INTO recently_viewed (user_id, menu_item_id, viewed_at)
       VALUES (?, ?, NOW())
       ON DUPLICATE KEY UPDATE viewed_at = NOW()`,
      [req.user.id, menuItemId]
    );
    return res.json({ ok: true });
  })
);

router.get(
  "/recommendations",
  asyncHandler(async (req, res) => {
    const [pastOrders, favRows, recentRows, dishRows] = await Promise.all([
      query(
        "SELECT vendor_id, items_json FROM orders WHERE customer_id = ? AND service_type = 'food' ORDER BY created_at DESC LIMIT 20",
        [req.user.id]
      ),
      query("SELECT entity_type, entity_id FROM favorites WHERE user_id = ?", [req.user.id]),
      query("SELECT menu_item_id FROM recently_viewed WHERE user_id = ? ORDER BY viewed_at DESC LIMIT 10", [req.user.id]),
      query(
        `SELECT m.id, m.vendor_id, m.name, m.description, m.category, m.price, m.is_veg, m.image_url,
                u.full_name AS vendor_full_name, u.vendor_business_name, u.is_online,
                COALESCE(AVG(r.rating), 0) AS avg_rating, COUNT(r.id) AS review_count
         FROM menu_items m
         JOIN users u ON u.id = m.vendor_id AND u.role = 'food_vendor' AND u.is_approved = 1 AND u.is_active = 1
         LEFT JOIN item_reviews r ON r.menu_item_id = m.id
         WHERE m.is_available = 1
         GROUP BY m.id`
      ),
    ]);

    const orderedDishNames = new Set();
    const orderedVendorIds = new Set();
    for (const o of pastOrders) {
      if (o.vendor_id) orderedVendorIds.add(o.vendor_id);
      const items = safeJsonParse(o.items_json, []);
      if (Array.isArray(items)) {
        for (const it of items) {
          if (it?.name) orderedDishNames.add(String(it.name).toLowerCase());
        }
      }
    }

    const favDishIds = new Set(favRows.filter((f) => f.entity_type === "dish").map((f) => f.entity_id));
    const favKitchenIds = new Set(favRows.filter((f) => f.entity_type === "kitchen").map((f) => f.entity_id));
    const recentIds = new Set(recentRows.map((r) => r.menu_item_id));

    const preferredCategories = new Set();
    let vegCount = 0;
    let nonVegCount = 0;
    for (const d of dishRows) {
      if (orderedDishNames.has(String(d.name).toLowerCase()) || favDishIds.has(d.id)) {
        preferredCategories.add(d.category);
        if (d.is_veg) vegCount++;
        else nonVegCount++;
      }
    }
    const prefersVeg = vegCount > 0 && nonVegCount === 0;

    const ranked = dishRows
      .map((d) => {
        let score = Number(d.avg_rating || 0) * 10 + Math.min(20, Number(d.review_count || 0) * 4);
        let reason = Number(d.avg_rating || 0) >= 4.5 ? "Top rated near you" : "Popular today";

        if (d.is_online) score += 12;
        if (favDishIds.has(d.id)) {
          score += 28;
          reason = "In your Favorites";
        } else if (favKitchenIds.has(d.vendor_id)) {
          score += 22;
          reason = "From a favorite kitchen";
        } else if (orderedVendorIds.has(d.vendor_id)) {
          score += 18;
          reason = "Based on your orders";
        } else if (preferredCategories.has(d.category)) {
          score += 16;
          reason = `Similar to ${d.category} you liked`;
        } else if (prefersVeg && d.is_veg) {
          score += 12;
          reason = "Matches your Veg preference";
        } else if (recentIds.has(d.id)) {
          score += 10;
          reason = "Inspired by your recent views";
        }

        return {
          score,
          item: {
            id: d.id,
            vendorId: d.vendor_id,
            name: d.name,
            description: d.description || "",
            category: d.category,
            price: Number(d.price),
            isVeg: Boolean(d.is_veg),
            imageUrl: d.image_url || "",
            avgRating: Number(Number(d.avg_rating || 0).toFixed(1)),
            reviewCount: Number(d.review_count || 0),
            reason,
            kitchen: {
              id: d.vendor_id,
              name: d.vendor_business_name || d.vendor_full_name,
              isOnline: Boolean(d.is_online),
            },
          },
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 6)
      .map((x) => x.item);

    return res.json({ items: ranked });
  })
);

export default router;

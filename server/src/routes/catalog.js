import { Router } from "express";
import { query } from "../db.js";
import { asyncHandler, requireAuth } from "../middleware/auth.js";
import { getSettingsMap, safeJsonParse } from "../utils/helpers.js";
import { fuzzyScoreText } from "../utils/fuzzy.js";

const router = Router();

function parseVariants(raw) {
  const list = safeJsonParse(raw, []);
  if (!Array.isArray(list)) return [];
  return list
    .filter((v) => v && String(v.name || "").trim())
    .map((v) => ({
      name: String(v.name).trim(),
      priceDelta: Number.isFinite(Number(v.priceDelta)) ? Number(v.priceDelta) : 0,
    }));
}

function parseAddons(raw) {
  const list = safeJsonParse(raw, []);
  if (!Array.isArray(list)) return [];
  return list
    .filter((a) => a && String(a.name || "").trim())
    .map((a) => ({
      name: String(a.name).trim(),
      price: Number.isFinite(Number(a.price)) ? Math.max(0, Number(a.price)) : 0,
    }));
}

function sanitizeReviewPhotoUrl(url) {
  if (!url) return null;
  const trimmed = String(url).trim().slice(0, 500);
  if (/^\/api\/uploads\/reviews\/review-[0-9]+-[a-f0-9]+\.(png|jpg|jpeg|webp)$/i.test(trimmed)) {
    return trimmed;
  }
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return null;
}

function estimateKitchenEta(vendorId, idx = 0) {
  return 22 + ((vendorId * 7 + idx * 5) % 14);
}

function estimatePrintEta(shopId) {
  return 30 + ((shopId * 5) % 18);
}

async function fetchEnrichedCatalog() {
  const vendors = await query(
    `SELECT id, full_name, vendor_business_name, vendor_photo_url, phone, bio, is_online
     FROM users
     WHERE role = 'food_vendor' AND is_approved = 1 AND is_active = 1
     ORDER BY is_online DESC, vendor_business_name ASC`
  );

  const items = await query(
    `SELECT m.id, m.vendor_id, m.name, m.description, m.category, m.price, m.is_veg,
            m.is_available, m.image_url, m.variants_json, m.addons_json,
            COALESCE(AVG(r.rating), 0) AS avg_rating,
            COUNT(r.id) AS review_count
     FROM menu_items m
     LEFT JOIN item_reviews r ON r.menu_item_id = m.id
     WHERE m.is_available = 1
     GROUP BY m.id
     ORDER BY m.category ASC, m.name ASC`
  );

  const itemsByVendor = new Map();
  const ratingsByVendor = new Map();

  for (const item of items) {
    const mapped = {
      id: item.id,
      vendorId: item.vendor_id,
      name: item.name,
      description: item.description || "",
      category: item.category,
      price: Number(item.price),
      isVeg: Boolean(item.is_veg),
      isAvailable: Boolean(item.is_available),
      imageUrl: item.image_url || "",
      variants: parseVariants(item.variants_json),
      addons: parseAddons(item.addons_json),
      avgRating: Number(Number(item.avg_rating || 0).toFixed(1)),
      reviewCount: Number(item.review_count || 0),
    };
    if (!itemsByVendor.has(item.vendor_id)) itemsByVendor.set(item.vendor_id, []);
    itemsByVendor.get(item.vendor_id).push(mapped);

    if (mapped.reviewCount > 0) {
      const prev = ratingsByVendor.get(item.vendor_id) || { sum: 0, count: 0 };
      prev.sum += mapped.avgRating * mapped.reviewCount;
      prev.count += mapped.reviewCount;
      ratingsByVendor.set(item.vendor_id, prev);
    }
  }

  const kitchens = vendors.map((v, idx) => {
    const r = ratingsByVendor.get(v.id);
    const avgRating = r && r.count > 0 ? Number((r.sum / r.count).toFixed(1)) : 4.7;
    const etaMinutes = estimateKitchenEta(v.id, idx);
    const menu = (itemsByVendor.get(v.id) || []).map((m) => ({
      ...m,
      etaMinutes,
      kitchenName: v.vendor_business_name || v.full_name,
      kitchenOnline: Boolean(v.is_online),
    }));
    return {
      id: v.id,
      name: v.vendor_business_name || v.full_name,
      ownerName: v.full_name,
      photoUrl: v.vendor_photo_url || "",
      phone: v.phone || "",
      bio: v.bio || "",
      isOnline: Boolean(v.is_online),
      avgRating,
      reviewCount: r ? r.count : 0,
      etaMinutes,
      menu,
    };
  });

  const shopRows = await query(
    `SELECT u.id, u.full_name, u.vendor_business_name, u.vendor_photo_url, u.phone, u.bio, u.is_online,
            COALESCE(r.bw_per_page, 3.00) AS bw_per_page,
            COALESCE(r.color_per_page, 8.00) AS color_per_page,
            COALESCE(r.binding_fee, 25.00) AS binding_fee
     FROM users u
     LEFT JOIN print_rates r ON r.vendor_id = u.id
     WHERE u.role = 'print_vendor' AND u.is_approved = 1 AND u.is_active = 1
     ORDER BY u.is_online DESC, u.vendor_business_name ASC`
  );

  const printShops = shopRows.map((s) => ({
    id: s.id,
    name: s.vendor_business_name || s.full_name,
    ownerName: s.full_name,
    photoUrl: s.vendor_photo_url || "",
    phone: s.phone || "",
    bio: s.bio || "",
    isOnline: Boolean(s.is_online),
    avgRating: s.id % 2 === 0 ? 4.8 : 4.7,
    etaMinutes: estimatePrintEta(s.id),
    rates: {
      bwPerPage: Number(s.bw_per_page),
      colorPerPage: Number(s.color_per_page),
      bindingFee: Number(s.binding_fee),
    },
  }));

  return { kitchens, printShops };
}

router.get(
  "/settings",
  asyncHandler(async (_req, res) => {
    const settings = await getSettingsMap();
    return res.json({ settings });
  })
);

router.get(
  "/banners",
  asyncHandler(async (_req, res) => {
    const rows = await query(
      `SELECT id, badge, title, subtitle, cta_label, cta_link, image_key, accent_color, deal_tag
       FROM storefront_banners
       WHERE is_active = 1
       ORDER BY sort_order ASC, id ASC`
    );
    return res.json({
      banners: rows.map((b) => ({
        id: b.id,
        badge: b.badge,
        title: b.title,
        subtitle: b.subtitle,
        ctaLabel: b.cta_label,
        ctaLink: b.cta_link,
        imageKey: b.image_key,
        accentColor: b.accent_color,
        dealTag: b.deal_tag || "",
      })),
    });
  })
);

router.get(
  "/kitchens",
  asyncHandler(async (_req, res) => {
    const { kitchens } = await fetchEnrichedCatalog();
    return res.json({ kitchens });
  })
);

router.get(
  "/print-shops",
  asyncHandler(async (_req, res) => {
    const { printShops } = await fetchEnrichedCatalog();
    return res.json({ printShops });
  })
);

router.get(
  "/items/:itemId",
  asyncHandler(async (req, res) => {
    const itemId = Number(req.params.itemId);
    if (!itemId) return res.status(400).json({ message: "Invalid item id" });

    const rows = await query(
      `SELECT m.*,
              u.id AS vendor_user_id, u.full_name AS vendor_full_name, u.vendor_business_name, u.vendor_photo_url,
              u.bio AS vendor_bio, u.phone AS vendor_phone, u.is_online AS vendor_online,
              COALESCE(AVG(r.rating), 0) AS avg_rating,
              COUNT(r.id) AS review_count
       FROM menu_items m
       JOIN users u ON u.id = m.vendor_id
       LEFT JOIN item_reviews r ON r.menu_item_id = m.id
       WHERE m.id = ? AND u.role = 'food_vendor' AND u.is_approved = 1 AND u.is_active = 1
       GROUP BY m.id
       LIMIT 1`,
      [itemId]
    );
    if (rows.length === 0) {
      return res.status(404).json({ message: "Dish not found" });
    }

    const row = rows[0];
    const reviews = await query(
      `SELECT r.id, r.rating, r.comment, r.photo_url, r.created_at, u.full_name AS user_name
       FROM item_reviews r
       JOIN users u ON u.id = r.user_id
       WHERE r.menu_item_id = ?
       ORDER BY r.created_at DESC
       LIMIT 50`,
      [itemId]
    );

    const distribution = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    for (const rv of reviews) {
      const k = Number(rv.rating);
      if (distribution[k] !== undefined) distribution[k] += 1;
    }

    const etaMinutes = estimateKitchenEta(row.vendor_user_id);

    return res.json({
      item: {
        id: row.id,
        vendorId: row.vendor_user_id,
        name: row.name,
        description: row.description || "",
        category: row.category,
        price: Number(row.price),
        isVeg: Boolean(row.is_veg),
        isAvailable: Boolean(row.is_available),
        imageUrl: row.image_url || "",
        variants: parseVariants(row.variants_json),
        addons: parseAddons(row.addons_json),
        avgRating: Number(Number(row.avg_rating || 0).toFixed(1)),
        reviewCount: Number(row.review_count || 0),
        etaMinutes,
        distribution,
      },
      kitchen: {
        id: row.vendor_user_id,
        name: row.vendor_business_name || row.vendor_full_name,
        photoUrl: row.vendor_photo_url || "",
        bio: row.vendor_bio || "",
        phone: row.vendor_phone || "",
        isOnline: Boolean(row.vendor_online),
        etaMinutes,
      },
      reviews: reviews.map((rv) => ({
        id: rv.id,
        rating: Number(rv.rating),
        comment: rv.comment || "",
        photoUrl: rv.photo_url || "",
        userName: rv.user_name,
        createdAt: rv.created_at,
      })),
    });
  })
);

router.post(
  "/items/:itemId/reviews",
  requireAuth,
  asyncHandler(async (req, res) => {
    const itemId = Number(req.params.itemId);
    const rating = Math.round(Number(req.body.rating));
    const comment = String(req.body.comment || "").trim().slice(0, 600);
    const photoUrl = sanitizeReviewPhotoUrl(req.body.photoUrl);

    if (!itemId) return res.status(400).json({ message: "Invalid dish id" });
    if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
      return res.status(400).json({ message: "Rating must be between 1 and 5 stars" });
    }

    const exists = await query("SELECT id FROM menu_items WHERE id = ? LIMIT 1", [itemId]);
    if (exists.length === 0) {
      return res.status(404).json({ message: "Dish not found" });
    }

    const inserted = await query(
      "INSERT INTO item_reviews (menu_item_id, user_id, rating, comment, photo_url) VALUES (?, ?, ?, ?, ?)",
      [itemId, req.user.id, rating, comment || null, photoUrl]
    );

    const [stats] = await query(
      "SELECT COALESCE(AVG(rating), 0) AS avg_rating, COUNT(*) AS review_count FROM item_reviews WHERE menu_item_id = ?",
      [itemId]
    );

    return res.status(201).json({
      review: {
        id: inserted.insertId,
        rating,
        comment,
        photoUrl: photoUrl || "",
        userName: req.user.full_name,
        createdAt: new Date().toISOString(),
      },
      avgRating: Number(Number(stats.avg_rating || 0).toFixed(1)),
      reviewCount: Number(stats.review_count || 0),
    });
  })
);

router.get(
  "/suggest",
  asyncHandler(async (req, res) => {
    const q = String(req.query.q || "").trim();
    const { kitchens, printShops } = await fetchEnrichedCatalog();

    if (!q) {
      const categories = Array.from(
        new Set(kitchens.flatMap((k) => k.menu.map((m) => m.category)))
      ).slice(0, 6);
      return res.json({ dishes: [], kitchens: [], printShops: [], categories });
    }

    const allDishes = kitchens.flatMap((k) =>
      k.menu.map((m) => ({
        ...m,
        kitchen: { id: k.id, name: k.name, isOnline: k.isOnline, etaMinutes: k.etaMinutes },
      }))
    );

    const dishes = allDishes
      .map((d) => ({ item: d, match: fuzzyScoreText(q, d.name, d.category, d.description, d.kitchen.name) }))
      .filter((x) => x.match.matched)
      .sort((a, b) => b.match.score - a.match.score)
      .slice(0, 5)
      .map((x) => ({
        id: x.item.id,
        name: x.item.name,
        category: x.item.category,
        price: x.item.price,
        isVeg: x.item.isVeg,
        imageUrl: x.item.imageUrl,
        avgRating: x.item.avgRating,
        kitchenId: x.item.kitchen.id,
        kitchenName: x.item.kitchen.name,
        fuzzy: !x.match.exact,
      }));

    const matchedKitchens = kitchens
      .map((k) => ({ item: k, match: fuzzyScoreText(q, k.name, k.bio) }))
      .filter((x) => x.match.matched)
      .sort((a, b) => b.match.score - a.match.score)
      .slice(0, 3)
      .map((x) => ({ id: x.item.id, name: x.item.name, isOnline: x.item.isOnline, etaMinutes: x.item.etaMinutes }));

    const matchedShops = printShops
      .map((s) => ({ item: s, match: fuzzyScoreText(q, s.name, s.bio, "print printing xerox binding pdf") }))
      .filter((x) => x.match.matched)
      .sort((a, b) => b.match.score - a.match.score)
      .slice(0, 2)
      .map((x) => ({ id: x.item.id, name: x.item.name, bwPerPage: x.item.rates.bwPerPage, isOnline: x.item.isOnline }));

    const categories = Array.from(
      new Set(allDishes.map((d) => d.category))
    )
      .filter((cat) => fuzzyScoreText(q, cat).matched)
      .slice(0, 4);

    return res.json({ dishes, kitchens: matchedKitchens, printShops: matchedShops, categories });
  })
);

router.get(
  "/search",
  asyncHandler(async (req, res) => {
    const q = String(req.query.q || "").trim();
    const type = String(req.query.type || "all");
    const vegOnly = req.query.vegOnly === "true";
    const openNow = req.query.openNow === "true";
    const category = String(req.query.category || "All").trim();
    const minPrice = req.query.minPrice !== undefined && req.query.minPrice !== "" ? Number(req.query.minPrice) : null;
    const maxPrice = req.query.maxPrice !== undefined && req.query.maxPrice !== "" ? Number(req.query.maxPrice) : null;
    const minRating = req.query.minRating !== undefined && req.query.minRating !== "" ? Number(req.query.minRating) : 0;
    const sort = String(req.query.sort || "relevance");

    const { kitchens, printShops } = await fetchEnrichedCatalog();
    const allCategories = Array.from(
      new Set(kitchens.flatMap((k) => k.menu.map((m) => m.category)))
    ).sort();

    let usedFuzzy = false;

    const dishCandidates = kitchens
      .flatMap((k) =>
        k.menu.map((m) => ({
          ...m,
          kitchen: {
            id: k.id,
            name: k.name,
            bio: k.bio,
            isOnline: k.isOnline,
            avgRating: k.avgRating,
            etaMinutes: k.etaMinutes,
          },
        }))
      )
      .map((d) => ({ item: d, match: fuzzyScoreText(q, d.name, d.category, d.description, d.kitchen.name) }))
      .filter((x) => {
        if (!x.match.matched) return false;
        if (q && !x.match.exact) usedFuzzy = true;
        if (vegOnly && !x.item.isVeg) return false;
        if (openNow && !x.item.kitchen.isOnline) return false;
        if (category && category !== "All" && x.item.category !== category) return false;
        if (minPrice !== null && Number.isFinite(minPrice) && x.item.price < minPrice) return false;
        if (maxPrice !== null && Number.isFinite(maxPrice) && x.item.price > maxPrice) return false;
        if (minRating > 0 && (x.item.avgRating || 0) < minRating) return false;
        return true;
      });

    const dishSort = (a, b) => {
      switch (sort) {
        case "price_asc":
          return a.item.price - b.item.price;
        case "price_desc":
          return b.item.price - a.item.price;
        case "rating_desc":
          return (b.item.avgRating || 0) - (a.item.avgRating || 0) || b.item.reviewCount - a.item.reviewCount;
        case "eta_asc":
          return (a.item.etaMinutes || 30) - (b.item.etaMinutes || 30);
        default:
          return b.match.score - a.match.score || (b.item.avgRating || 0) - (a.item.avgRating || 0);
      }
    };

    const dishes = type === "kitchens" || type === "print_shops"
      ? []
      : dishCandidates.sort(dishSort).map((x) => x.item);

    const matchedKitchens = type === "dishes" || type === "print_shops"
      ? []
      : kitchens
          .map((k) => ({ item: k, match: fuzzyScoreText(q, k.name, k.bio, k.menu.map((m) => m.name).join(" ")) }))
          .filter((x) => {
            if (!x.match.matched) return false;
            if (q && !x.match.exact) usedFuzzy = true;
            if (openNow && !x.item.isOnline) return false;
            if (minRating > 0 && x.item.avgRating < minRating) return false;
            if (vegOnly && !x.item.menu.some((m) => m.isVeg)) return false;
            return true;
          })
          .sort((a, b) => {
            if (sort === "rating_desc") return b.item.avgRating - a.item.avgRating;
            if (sort === "eta_asc") return a.item.etaMinutes - b.item.etaMinutes;
            return b.match.score - a.match.score || b.item.avgRating - a.item.avgRating;
          })
          .map((x) => x.item);

    const matchedShops = type === "dishes" || type === "kitchens"
      ? []
      : printShops
          .map((s) => ({ item: s, match: fuzzyScoreText(q, s.name, s.bio, "print printing xerox binding pdf documents") }))
          .filter((x) => {
            if (!x.match.matched) return false;
            if (q && !x.match.exact) usedFuzzy = true;
            if (openNow && !x.item.isOnline) return false;
            if (minRating > 0 && x.item.avgRating < minRating) return false;
            return true;
          })
          .sort((a, b) => {
            if (sort === "price_asc") return a.item.rates.bwPerPage - b.item.rates.bwPerPage;
            if (sort === "price_desc") return b.item.rates.bwPerPage - a.item.rates.bwPerPage;
            if (sort === "rating_desc") return b.item.avgRating - a.item.avgRating;
            if (sort === "eta_asc") return a.item.etaMinutes - b.item.etaMinutes;
            return b.match.score - a.match.score;
          })
          .map((x) => x.item);

    return res.json({
      query: q,
      usedFuzzy,
      categories: allCategories,
      dishes,
      kitchens: matchedKitchens,
      printShops: matchedShops,
    });
  })
);

export default router;

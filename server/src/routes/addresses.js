import { Router } from "express";
import { query } from "../db.js";
import { asyncHandler, requireAuth } from "../middleware/auth.js";
import { parseCoord } from "../utils/helpers.js";

const router = Router();
router.use(requireAuth);

function mapAddress(row) {
  return {
    id: row.id,
    label: row.label,
    addressLine: row.address_line,
    landmark: row.landmark || "",
    lat: row.lat !== null && row.lat !== undefined ? Number(row.lat) : null,
    lng: row.lng !== null && row.lng !== undefined ? Number(row.lng) : null,
    isDefault: Boolean(row.is_default),
    createdAt: row.created_at,
  };
}

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const rows = await query(
      "SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, created_at DESC",
      [req.user.id]
    );
    return res.json({ addresses: rows.map(mapAddress) });
  })
);

router.post(
  "/",
  asyncHandler(async (req, res) => {
    const label = String(req.body.label || "").trim();
    const addressLine = String(req.body.addressLine || "").trim();
    const landmark = String(req.body.landmark || "").trim();
    const lat = parseCoord(req.body.lat, -90, 90);
    const lng = parseCoord(req.body.lng, -180, 180);
    const isDefault = req.body.isDefault ? 1 : 0;

    if (!label || !addressLine) {
      return res.status(400).json({ message: "Label and address are required" });
    }

    if (isDefault) {
      await query("UPDATE addresses SET is_default = 0 WHERE user_id = ?", [req.user.id]);
    }

    const result = await query(
      "INSERT INTO addresses (user_id, label, address_line, landmark, lat, lng, is_default) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [req.user.id, label, addressLine, landmark || null, lat, lng, isDefault]
    );

    const rows = await query("SELECT * FROM addresses WHERE id = ? LIMIT 1", [result.insertId]);
    return res.status(201).json({ address: mapAddress(rows[0]) });
  })
);

router.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const addressId = Number(req.params.id);
    const existing = await query("SELECT * FROM addresses WHERE id = ? AND user_id = ? LIMIT 1", [
      addressId,
      req.user.id,
    ]);
    if (existing.length === 0) {
      return res.status(404).json({ message: "Address not found" });
    }

    const row = existing[0];
    const label = req.body.label !== undefined ? String(req.body.label).trim() : row.label;
    const addressLine =
      req.body.addressLine !== undefined ? String(req.body.addressLine).trim() : row.address_line;
    const landmark = req.body.landmark !== undefined ? String(req.body.landmark).trim() : row.landmark;
    const lat = req.body.lat !== undefined ? parseCoord(req.body.lat, -90, 90) : row.lat;
    const lng = req.body.lng !== undefined ? parseCoord(req.body.lng, -180, 180) : row.lng;
    const isDefault = req.body.isDefault !== undefined ? (req.body.isDefault ? 1 : 0) : row.is_default;

    if (!label || !addressLine) {
      return res.status(400).json({ message: "Label and address cannot be empty" });
    }

    if (isDefault) {
      await query("UPDATE addresses SET is_default = 0 WHERE user_id = ?", [req.user.id]);
    }

    await query(
      "UPDATE addresses SET label = ?, address_line = ?, landmark = ?, lat = ?, lng = ?, is_default = ? WHERE id = ? AND user_id = ?",
      [label, addressLine, landmark || null, lat, lng, isDefault, addressId, req.user.id]
    );

    const updated = await query("SELECT * FROM addresses WHERE id = ? LIMIT 1", [addressId]);
    return res.json({ address: mapAddress(updated[0]) });
  })
);

router.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const addressId = Number(req.params.id);
    const result = await query("DELETE FROM addresses WHERE id = ? AND user_id = ?", [
      addressId,
      req.user.id,
    ]);
    if (result.affectedRows === 0) {
      return res.status(404).json({ message: "Address not found" });
    }
    return res.json({ message: "Address deleted" });
  })
);

export default router;

import { query } from "../db.js";
import { getClientIp } from "./security.js";

export async function recordAuditLog(req, { action, targetType = null, targetId = null, details = null }) {
  try {
    const actor = req?.user || null;
    await query(
      `INSERT INTO admin_audit_logs (actor_id, actor_name, actor_role, action, target_type, target_id, details_json, ip_address)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        actor?.id || null,
        actor?.full_name || "System",
        actor?.admin_sub_role ? `${actor.role}:${actor.admin_sub_role}` : (actor?.role || "system"),
        String(action || "unknown").slice(0, 80),
        targetType ? String(targetType).slice(0, 40) : null,
        targetId !== null && targetId !== undefined ? String(targetId).slice(0, 60) : null,
        details ? JSON.stringify(details) : null,
        req ? getClientIp(req) : null,
      ]
    );
  } catch (err) {
    console.warn("Audit log write skipped:", err.message);
  }
}

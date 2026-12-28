import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarClock, CheckCircle2, FileCheck2, MapPin, Save, ShieldCheck, Upload } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { apiRequest, apiUrl, getToken } from "../lib/api.js";
import { formatDateTime } from "../lib/format.js";

const DOC_TYPES = [
  ["driving_license", "Driving License"],
  ["aadhaar_masked", "Masked Aadhaar / Govt ID"],
  ["vehicle_rc", "Vehicle Registration (RC)"],
  ["selfie", "Rider Verification Selfie"],
];

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export default function AgentKycPage() {
  const { user, refreshUser } = useAuth();
  const { toast } = useToast();
  const fileRef = useRef(null);

  const [docs, setDocs] = useState([]);
  const [kycStatus, setKycStatus] = useState(user?.kycStatus || "not_submitted");
  const [docType, setDocType] = useState("driving_license");
  const [uploading, setUploading] = useState(false);

  const [zones, setZones] = useState([]);
  const [shift, setShift] = useState({
    serviceZone: user?.serviceZone || "Central Hub",
    shiftStart: user?.shiftStart || "09:00",
    shiftEnd: user?.shiftEnd || "21:00",
    shiftDays: user?.shiftDays || DAYS,
  });
  const [savingShift, setSavingShift] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [kRes, zRes] = await Promise.all([
        apiRequest("/logistics/kyc/my"),
        apiRequest("/logistics/zones"),
      ]);
      setDocs(kRes.documents || []);
      setKycStatus(kRes.kycStatus || "not_submitted");
      setZones(zRes.zones || []);
    } catch (err) {
      toast(err.message, "error");
    }
  }, [toast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleUpload = async (file) => {
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("docType", docType);
      fd.append("file", file);
      await apiRequest("/logistics/kyc/upload", { method: "POST", body: fd });
      toast("KYC document uploaded for admin verification!", "success");
      await refreshUser();
      loadAll();
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const viewPrivateDoc = async (docId, name) => {
    try {
      const res = await fetch(apiUrl(`/logistics/kyc/file/${docId}`), {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      if (!res.ok) throw new Error("Unable to open document");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      window.open(url, "_blank", "noopener");
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (err) {
      toast(err.message || `Could not open ${name}`, "error");
    }
  };

  const handleSaveShift = async (e) => {
    e.preventDefault();
    setSavingShift(true);
    try {
      await apiRequest("/agent/shift", {
        method: "PATCH",
        body: JSON.stringify(shift),
      });
      await refreshUser();
      toast("Shift schedule & service zone updated!", "success");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setSavingShift(false);
    }
  };

  const toggleDay = (d) => {
    setShift((prev) => ({
      ...prev,
      shiftDays: prev.shiftDays.includes(d)
        ? prev.shiftDays.filter((x) => x !== d)
        : [...prev.shiftDays, d],
    }));
  };

  return (
    <div className="wrap stack-xl">
      <section className="portal-banner">
        <div>
          <div className="portal-banner-eyebrow">
            <ShieldCheck size={13} /> Rider Compliance &amp; Scheduling
          </div>
          <h1>KYC Verification, Shifts &amp; Zone</h1>
          <p>Verified riders in their active shift &amp; zone receive priority in automatic nearest-rider dispatch.</p>
        </div>
        <span className={`badge ${kycStatus === "verified" ? "badge-success" : kycStatus === "rejected" ? "badge-danger" : "badge-pending"}`}>
          KYC: {kycStatus.replaceAll("_", " ").toUpperCase()}
        </span>
      </section>

      <div className="grid-2">
        {/* KYC Document Upload */}
        <div className="card stack-lg">
          <div className="row" style={{ gap: "0.5rem" }}>
            <FileCheck2 size={20} className="text-primary" />
            <h2>Upload KYC Documents</h2>
          </div>
          <p className="text-xs text-muted">
            Stored privately (authenticated owner/admin access only). Accepted formats: PNG, JPG, WEBP, PDF (max 5 MB).
          </p>

          <div className="row-wrap" style={{ gap: "0.6rem" }}>
            <select className="select" style={{ flex: "1 1 200px" }} value={docType} onChange={(e) => setDocType(e.target.value)}>
              {DOC_TYPES.map(([val, lbl]) => <option key={val} value={val}>{lbl}</option>)}
            </select>
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,application/pdf" style={{ display: "none" }} onChange={(e) => handleUpload(e.target.files?.[0])} />
            <button type="button" className="btn btn-primary" disabled={uploading} onClick={() => fileRef.current?.click()}>
              <Upload size={15} /> {uploading ? "Uploading..." : "Upload Document"}
            </button>
          </div>

          <div className="stack-xs">
            {docs.length === 0 ? (
              <p className="text-sm text-muted">No documents uploaded yet.</p>
            ) : (
              docs.map((d) => (
                <div key={d.id} className="row-between" style={{ padding: "0.7rem 0.9rem", borderRadius: "var(--radius-sm)", background: "var(--surface-alt)", border: "1px solid var(--border)", flexWrap: "wrap", gap: "0.5rem" }}>
                  <div>
                    <div className="row-wrap" style={{ gap: "0.35rem" }}>
                      <strong className="text-sm" style={{ textTransform: "capitalize" }}>{d.docType.replaceAll("_", " ")}</strong>
                      <span className={`badge ${d.status === "verified" ? "badge-success" : d.status === "rejected" ? "badge-danger" : "badge-pending"}`}>
                        {d.status}
                      </span>
                    </div>
                    <div className="text-xs text-muted">{d.originalName} • {formatDateTime(d.createdAt)}</div>
                    {d.reviewNote && <div className="text-xs text-secondary">Note: {d.reviewNote}</div>}
                  </div>
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => viewPrivateDoc(d.id, d.originalName)}>
                    View
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Shift & Zone Management */}
        <form className="card stack-lg" onSubmit={handleSaveShift}>
          <div className="row" style={{ gap: "0.5rem" }}>
            <CalendarClock size={20} className="text-primary" />
            <h2>Shift &amp; Zone Management</h2>
          </div>

          <div className="field">
            <label><MapPin size={13} style={{ display: "inline", marginRight: 4 }} />Preferred Service Zone</label>
            <select className="select" value={shift.serviceZone} onChange={(e) => setShift({ ...shift, serviceZone: e.target.value })}>
              {(zones.length > 0 ? zones : ["Central Hub", "Madhapur", "Jubilee Hills", "Hitec City"]).map((z) => (
                <option key={z} value={z}>{z}</option>
              ))}
            </select>
          </div>

          <div className="grid-2" style={{ gap: "0.6rem" }}>
            <div className="field">
              <label>Shift Start (IST)</label>
              <input type="time" className="input" value={shift.shiftStart} onChange={(e) => setShift({ ...shift, shiftStart: e.target.value })} required />
            </div>
            <div className="field">
              <label>Shift End (IST)</label>
              <input type="time" className="input" value={shift.shiftEnd} onChange={(e) => setShift({ ...shift, shiftEnd: e.target.value })} required />
            </div>
          </div>

          <div className="field">
            <label>Active Shift Days</label>
            <div className="row-wrap" style={{ gap: "0.4rem" }}>
              {DAYS.map((d) => (
                <button
                  key={d}
                  type="button"
                  className={`pill-btn ${shift.shiftDays.includes(d) ? "active" : ""}`}
                  style={{ padding: "0.3rem 0.7rem", fontSize: "0.78rem" }}
                  onClick={() => toggleDay(d)}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>

          <button type="submit" className="btn btn-primary btn-block" disabled={savingShift}>
            <Save size={15} /> {savingShift ? "Saving..." : "Save Shift & Zone"}
          </button>

          {kycStatus === "verified" && (
            <div className="alert alert-success text-xs">
              <CheckCircle2 size={15} /> Your rider KYC is verified — you receive priority dispatch matching!
            </div>
          )}
        </form>
      </div>
    </div>
  );
}

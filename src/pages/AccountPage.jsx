import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  KeyRound,
  Laptop,
  LogOut,
  MailCheck,
  MapPin,
  Plus,
  Save,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { apiRequest, clearToken, exportMyData } from "../lib/api.js";
import { getExistingPushSubscription, isPushSupported, subscribeToWebPush, unsubscribeFromWebPush } from "../lib/push.js";
import { formatDateTime, formatRole } from "../lib/format.js";
import LocationMapPicker from "../components/LocationMapPicker.jsx";
import VendorPhotoUploadField from "../components/VendorPhotoUploadField.jsx";

export default function AccountPage({ section = "profile" }) {
  const { user, refreshUser, logout } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [profile, setProfile] = useState({
    fullName: user?.fullName || "",
    phone: user?.phone || "",
    bio: user?.bio || "",
    vendorBusinessName: user?.vendorBusinessName || "",
    vendorPhotoUrl: user?.vendorPhotoUrl || "",
    vehicleType: user?.vehicleType || "",
    vehicleNumber: user?.vehicleNumber || "",
    whatsappOptIn: Boolean(user?.whatsappOptIn),
  });
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pwForm, setPwForm] = useState({ currentPassword: "", newPassword: "", confirmPassword: "" });
  const [verifyCode, setVerifyCode] = useState("");
  const [sessions, setSessions] = useState([]);
  const [twoFaSetup, setTwoFaSetup] = useState(null); // { secret, qrDataUrl, backupCodes }
  const [twoFaCode, setTwoFaCode] = useState("");
  const [disableForm, setDisableForm] = useState({ password: "", code: "" });
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteForm, setDeleteForm] = useState({ password: "", confirmText: "" });

  const [addresses, setAddresses] = useState([]);
  const [newAddr, setNewAddr] = useState({
    label: "Home",
    addressLine: "",
    landmark: "",
    lat: null,
    lng: null,
    isDefault: false,
  });
  const [saving, setSaving] = useState(false);

  const loadAddresses = () => {
    apiRequest("/addresses")
      .then((d) => setAddresses(d.addresses || []))
      .catch(() => {});
  };

  const loadSessions = useCallback(() => {
    apiRequest("/auth/sessions")
      .then((d) => setSessions(d.sessions || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (user?.role === "customer") loadAddresses();
    if (section === "security") loadSessions();
    if (isPushSupported()) {
      getExistingPushSubscription().then((s) => setPushSubscribed(Boolean(s))).catch(() => {});
    }
  }, [user?.role, section, loadSessions]);

  const handleTogglePush = async () => {
    try {
      if (pushSubscribed) {
        await unsubscribeFromWebPush();
        setPushSubscribed(false);
        toast("Browser push notifications disabled.", "info");
      } else {
        await subscribeToWebPush();
        setPushSubscribed(true);
        toast("Browser push notifications enabled!", "success");
      }
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiRequest("/auth/me", { method: "PATCH", body: JSON.stringify(profile) });
      await refreshUser();
      toast("Profile updated.", "success");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const handleVerifyEmail = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiRequest("/auth/verify-email", {
        method: "POST",
        body: JSON.stringify({ code: verifyCode.trim() }),
      });
      await refreshUser();
      setVerifyCode("");
      toast(res.message, "success");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const handleResendVerification = async () => {
    try {
      const res = await apiRequest("/auth/resend-verification", { method: "POST" });
      toast(res.message, "info");
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    if (pwForm.newPassword !== pwForm.confirmPassword) {
      toast("New passwords do not match.", "error");
      return;
    }
    setSaving(true);
    try {
      const res = await apiRequest("/auth/change-password", {
        method: "POST",
        body: JSON.stringify({
          currentPassword: pwForm.currentPassword,
          newPassword: pwForm.newPassword,
        }),
      });
      toast(res.message || "Password changed successfully.", "success");
      setPwForm({ currentPassword: "", newPassword: "", confirmPassword: "" });
      loadSessions();
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const handleStart2fa = async () => {
    setSaving(true);
    try {
      const res = await apiRequest("/auth/2fa/setup", { method: "POST" });
      setTwoFaSetup(res);
      setTwoFaCode("");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const handleEnable2fa = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiRequest("/auth/2fa/enable", {
        method: "POST",
        body: JSON.stringify({ code: twoFaCode.trim() }),
      });
      await refreshUser();
      setTwoFaSetup(null);
      setTwoFaCode("");
      toast(res.message, "success");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const handleDisable2fa = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiRequest("/auth/2fa/disable", {
        method: "POST",
        body: JSON.stringify(disableForm),
      });
      await refreshUser();
      setDisableForm({ password: "", code: "" });
      toast(res.message, "info");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const handleRevokeSession = async (id) => {
    try {
      const res = await apiRequest(`/auth/sessions/${id}`, { method: "DELETE" });
      if (res.revokedCurrent) {
        logout();
        navigate("/login");
        return;
      }
      toast("Device session revoked.", "info");
      loadSessions();
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const handleRevokeOthers = async () => {
    try {
      const res = await apiRequest("/auth/sessions/revoke-others", { method: "POST" });
      toast(res.message, "success");
      loadSessions();
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const handleExport = async () => {
    try {
      await exportMyData();
      toast("Account data archive downloaded (JSON).", "success");
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const handleDeleteAccount = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiRequest("/auth/me", {
        method: "DELETE",
        body: JSON.stringify(deleteForm),
      });
      clearToken();
      toast(res.message, "info", 6000);
      window.location.href = "/";
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const handleAddAddress = async (e) => {
    e.preventDefault();
    try {
      await apiRequest("/addresses", { method: "POST", body: JSON.stringify(newAddr) });
      toast("Address saved.", "success");
      setNewAddr({ label: "Home", addressLine: "", landmark: "", lat: null, lng: null, isDefault: false });
      loadAddresses();
      navigate("/account/addresses");
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const handleSetDefault = async (id) => {
    await apiRequest(`/addresses/${id}`, { method: "PATCH", body: JSON.stringify({ isDefault: true }) });
    loadAddresses();
  };

  const handleDeleteAddress = async (id) => {
    await apiRequest(`/addresses/${id}`, { method: "DELETE" });
    toast("Address removed.", "info");
    loadAddresses();
  };

  return (
    <div className="wrap stack-lg">
      <div className="page-header">
        <div>
          <h1 className="page-title">Account Settings</h1>
          <p className="page-subtitle">Manage your profile, 2FA security, active devices, privacy exports, and addresses.</p>
        </div>
        <div className="row-wrap" style={{ gap: "0.4rem" }}>
          <span className={`badge ${user?.emailVerified ? "badge-success" : "badge-pending"}`}>
            {user?.emailVerified ? "✓ Email Verified" : "Email Unverified"}
          </span>
          <span className="badge badge-neutral">
            {formatRole(user?.role)}{user?.adminSubRole ? ` • ${user.adminSubRole.replace("_", " ")}` : ""}
          </span>
        </div>
      </div>

      {/* Persistent Email Verification Banner */}
      {user && !user.emailVerified && (
        <form className="card row-between" style={{ flexWrap: "wrap", gap: "1rem", background: "var(--amber-soft)", border: "1px solid rgba(217,119,6,0.28)" }} onSubmit={handleVerifyEmail}>
          <div className="row" style={{ gap: "0.6rem" }}>
            <MailCheck size={20} style={{ color: "#b45309", flexShrink: 0 }} />
            <div>
              <strong className="text-sm">Verify your email address ({user.email})</strong>
              <p className="text-xs text-secondary">Enter the 6-digit OTP emailed on signup, or resend a fresh code.</p>
            </div>
          </div>
          <div className="row-wrap" style={{ gap: "0.45rem" }}>
            <input className="input mono" style={{ width: 130, padding: "0.42rem 0.65rem" }} maxLength={6} placeholder="6-digit OTP" value={verifyCode} onChange={(e) => setVerifyCode(e.target.value.replace(/\D/g, ""))} />
            <button type="submit" className="btn btn-primary btn-sm" disabled={saving || verifyCode.length !== 6}>Verify</button>
            <button type="button" className="btn btn-outline btn-sm" onClick={handleResendVerification}>Resend OTP</button>
          </div>
        </form>
      )}

      {section === "profile" && (
        <div className="split-layout">
          <form className="card stack" onSubmit={handleSaveProfile}>
            <div className="row">
              <div className="avatar avatar-lg">{(user?.fullName || "U").charAt(0).toUpperCase()}</div>
              <div>
                <h3>{user?.fullName}</h3>
                <p className="text-sm text-muted">{user?.email}</p>
              </div>
            </div>

            <div className="grid-2">
              <div className="field">
                <label>Full Name</label>
                <input className="input" value={profile.fullName} onChange={(e) => setProfile({ ...profile, fullName: e.target.value })} required />
              </div>
              <div className="field">
                <label>Phone</label>
                <input className="input" value={profile.phone} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} />
              </div>
            </div>

            {(user?.role === "food_vendor" || user?.role === "print_vendor") && (
              <>
                <div className="field">
                  <label>Business / Shop Name</label>
                  <input className="input" value={profile.vendorBusinessName} onChange={(e) => setProfile({ ...profile, vendorBusinessName: e.target.value })} />
                </div>
                <VendorPhotoUploadField
                  role={user.role}
                  value={profile.vendorPhotoUrl}
                  onChange={(url) => setProfile((prev) => ({ ...prev, vendorPhotoUrl: url }))}
                />
              </>
            )}

            {user?.role === "agent" && (
              <div className="grid-2">
                <div className="field">
                  <label>Vehicle Type</label>
                  <input className="input" value={profile.vehicleType} onChange={(e) => setProfile({ ...profile, vehicleType: e.target.value })} />
                </div>
                <div className="field">
                  <label>Vehicle Number</label>
                  <input className="input" value={profile.vehicleNumber} onChange={(e) => setProfile({ ...profile, vehicleNumber: e.target.value })} />
                </div>
              </div>
            )}

            <div className="field">
              <label>Bio / Description</label>
              <textarea className="textarea" value={profile.bio} onChange={(e) => setProfile({ ...profile, bio: e.target.value })} />
            </div>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={Boolean(profile.whatsappOptIn)}
                onChange={(e) => setProfile({ ...profile, whatsappOptIn: e.target.checked })}
              />
              <span className="text-sm font-semibold">Receive order status alerts via WhatsApp (when gateway is configured)</span>
            </label>

            <div className="row-wrap" style={{ gap: "0.6rem" }}>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                <Save size={15} /> {saving ? "Saving..." : "Save Profile"}
              </button>
              {isPushSupported() && (
                <button type="button" className="btn btn-outline" onClick={handleTogglePush}>
                  {pushSubscribed ? "Disable Browser Push Alerts" : "Enable Browser Push Alerts"}
                </button>
              )}
            </div>
          </form>
          <aside className="card stack sticky-aside">
            <h3>Account Overview</h3>
            <div className="summary-row"><span>Role</span><strong>{formatRole(user?.role)}</strong></div>
            <div className="summary-row"><span>Status</span><span className="badge badge-success">{user?.isApproved ? "Approved" : "Pending Review"}</span></div>
            <div className="summary-row"><span>2FA</span><span className={`badge ${user?.twoFactorEnabled ? "badge-success" : "badge-neutral"}`}>{user?.twoFactorEnabled ? "Enabled" : "Off"}</span></div>
            {user?.oauthProvider && (
              <div className="summary-row"><span>Linked Login</span><span className="badge badge-info" style={{ textTransform: "capitalize" }}>{user.oauthProvider}</span></div>
            )}
            <Link to="/account/security" className="btn btn-outline btn-sm btn-block">
              <ShieldCheck size={14} /> Open Security &amp; Privacy
            </Link>
          </aside>
        </div>
      )}

      {section === "security" && (
        <div className="stack-lg">
          <div className="grid-2">
            {/* Password Card */}
            <form className="card stack" onSubmit={handleChangePassword}>
              <h3>Change Password</h3>
              <div className="field">
                <label>Current Password</label>
                <input type="password" className="input" value={pwForm.currentPassword} onChange={(e) => setPwForm({ ...pwForm, currentPassword: e.target.value })} required />
              </div>
              <div className="field">
                <label>New Password</label>
                <input type="password" minLength={6} className="input" value={pwForm.newPassword} onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })} required />
              </div>
              <div className="field">
                <label>Confirm New Password</label>
                <input type="password" minLength={6} className="input" value={pwForm.confirmPassword} onChange={(e) => setPwForm({ ...pwForm, confirmPassword: e.target.value })} required />
              </div>
              <button type="submit" className="btn btn-primary" disabled={saving} style={{ alignSelf: "flex-start" }}>
                Update Password
              </button>
              <span className="text-xs text-muted">Changing your password automatically signs out other active devices.</span>
            </form>

            {/* Two-Factor Authentication Card */}
            <div className="card stack">
              <div className="row-between">
                <div className="row" style={{ gap: "0.45rem" }}>
                  <ShieldCheck size={19} className="text-primary" />
                  <h3>Two-Factor Authentication (2FA)</h3>
                </div>
                <span className={`badge ${user?.twoFactorEnabled ? "badge-success" : "badge-neutral"}`}>
                  {user?.twoFactorEnabled ? "Active" : "Disabled"}
                </span>
              </div>
              <p className="text-xs text-muted">
                Protect sign-ins with a real RFC 6238 authenticator app (Google Authenticator, Authy, 1Password) plus 8 single-use backup recovery codes.
              </p>

              {!user?.twoFactorEnabled && !twoFaSetup && (
                <button type="button" className="btn btn-dark" style={{ alignSelf: "flex-start" }} disabled={saving} onClick={handleStart2fa}>
                  <KeyRound size={15} /> Set Up Authenticator App
                </button>
              )}

              {twoFaSetup && (
                <form className="stack-sm" onSubmit={handleEnable2fa}>
                  <div className="row" style={{ gap: "1rem", flexWrap: "wrap", alignItems: "flex-start" }}>
                    <img src={twoFaSetup.qrDataUrl} alt="2FA QR Code" style={{ width: 140, height: 140, borderRadius: 12, border: "1px solid var(--border)" }} />
                    <div className="stack-xs" style={{ flex: 1, minWidth: 160 }}>
                      <span className="text-xs font-bold text-muted">Manual Entry Secret</span>
                      <code className="mono text-xs" style={{ padding: "0.35rem 0.5rem", background: "var(--surface-alt)", borderRadius: 6, wordBreak: "break-all" }}>
                        {twoFaSetup.secret}
                      </code>
                      <span className="text-xs font-bold text-muted" style={{ marginTop: "0.3rem" }}>Save These 8 Backup Codes</span>
                      <div className="row-wrap" style={{ gap: "0.3rem" }}>
                        {twoFaSetup.backupCodes.map((bc) => (
                          <span key={bc} className="badge badge-neutral mono">{bc}</span>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="row" style={{ gap: "0.5rem" }}>
                    <input className="input mono" style={{ maxWidth: 160 }} maxLength={6} placeholder="6-digit code" value={twoFaCode} onChange={(e) => setTwoFaCode(e.target.value.replace(/\D/g, ""))} required />
                    <button type="submit" className="btn btn-success btn-sm" disabled={saving}>Verify &amp; Enable 2FA</button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setTwoFaSetup(null)}>Cancel</button>
                  </div>
                </form>
              )}

              {user?.twoFactorEnabled && (
                <form className="stack-xs" style={{ paddingTop: "0.5rem", borderTop: "1px dashed var(--border)" }} onSubmit={handleDisable2fa}>
                  <span className="text-xs font-bold text-muted">Disable 2FA</span>
                  <div className="grid-2" style={{ gap: "0.5rem" }}>
                    <input type="password" className="input" placeholder="Current password" value={disableForm.password} onChange={(e) => setDisableForm({ ...disableForm, password: e.target.value })} required />
                    <input className="input mono" placeholder="6-digit or backup code" value={disableForm.code} onChange={(e) => setDisableForm({ ...disableForm, code: e.target.value })} required />
                  </div>
                  <button type="submit" className="btn btn-danger btn-sm" style={{ alignSelf: "flex-start" }} disabled={saving}>
                    Disable 2FA
                  </button>
                </form>
              )}
            </div>
          </div>

          {/* Active Sessions & Devices */}
          <div className="card stack">
            <div className="row-between" style={{ flexWrap: "wrap", gap: "0.5rem" }}>
              <div className="row" style={{ gap: "0.45rem" }}>
                <Laptop size={19} className="text-primary" />
                <h3>Active Devices &amp; Sessions ({sessions.length})</h3>
              </div>
              {sessions.length > 1 && (
                <button type="button" className="btn btn-outline btn-sm" onClick={handleRevokeOthers}>
                  <LogOut size={14} /> Sign Out All Other Devices
                </button>
              )}
            </div>
            {sessions.length === 0 ? (
              <p className="text-sm text-muted">No tracked sessions found.</p>
            ) : (
              <div className="stack-xs">
                {sessions.map((s) => (
                  <div key={s.id} className="row-between" style={{ padding: "0.7rem 0.9rem", borderRadius: "var(--radius-sm)", background: "var(--surface-alt)", border: s.isCurrent ? "1.5px solid var(--emerald)" : "1px solid var(--border)", flexWrap: "wrap", gap: "0.5rem" }}>
                    <div>
                      <div className="row-wrap" style={{ gap: "0.4rem" }}>
                        <strong className="text-sm">{s.deviceLabel}</strong>
                        {s.isCurrent && <span className="badge badge-success">This device</span>}
                      </div>
                      <div className="text-xs text-muted">IP: {s.ipAddress} • Last active: {formatDateTime(s.lastActiveAt)}</div>
                    </div>
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => handleRevokeSession(s.id)}>
                      {s.isCurrent ? "Sign Out" : "Revoke"}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Privacy, Data Export & Delete Account */}
          <div className="card row-between" style={{ flexWrap: "wrap", gap: "1rem" }}>
            <div className="stack-xs" style={{ maxWidth: 520 }}>
              <h3>Privacy, Data Export &amp; Account Deletion</h3>
              <p className="text-xs text-muted">
                Download a complete JSON archive of your account, orders, addresses, and ledger. Or permanently deactivate and anonymize your account.
              </p>
              <div className="row-wrap text-xs" style={{ gap: "0.7rem" }}>
                <Link to="/terms" className="text-primary font-semibold">Terms of Service</Link>
                <Link to="/privacy" className="text-primary font-semibold">Privacy Policy</Link>
                <Link to="/refund-policy" className="text-primary font-semibold">Refund Policy</Link>
              </div>
            </div>
            <div className="row-wrap" style={{ gap: "0.5rem" }}>
              <button type="button" className="btn btn-outline" onClick={handleExport}>
                <Download size={15} /> Export My Data (JSON)
              </button>
              <button type="button" className="btn btn-danger" onClick={() => { setDeleteForm({ password: "", confirmText: "" }); setDeleteOpen(true); }}>
                <Trash2 size={15} /> Delete Account
              </button>
            </div>
          </div>
        </div>
      )}

      {section === "addresses" && user?.role === "customer" && (
        <div className="stack-lg">
          {addresses.length === 0 ? (
            <div className="card empty-state">
              <MapPin size={40} />
              <h3>No saved addresses yet</h3>
              <p className="text-sm">Pin your Home, Hostel, or Office on the map for instant checkout.</p>
              <Link to="/account/addresses/new" className="btn btn-primary btn-lg">
                <Plus size={17} /> Add New Address
              </Link>
            </div>
          ) : (
            <>
              <div className="grid-auto-cards">
                {addresses.map((addr) => (
                  <div key={addr.id} className="card stack-sm">
                    <div className="row-between">
                      <div className="row-wrap">
                        <MapPin size={16} className="text-primary" />
                        <strong>{addr.label}</strong>
                        {addr.isDefault && <span className="badge badge-success">Default</span>}
                      </div>
                      <button type="button" className="icon-btn" style={{ width: 34, height: 34 }} onClick={() => handleDeleteAddress(addr.id)} aria-label="Delete address">
                        <Trash2 size={14} />
                      </button>
                    </div>
                    <p className="text-sm text-secondary" style={{ flex: 1 }}>{addr.addressLine}</p>
                    {addr.landmark && <p className="text-xs text-muted">Landmark: {addr.landmark}</p>}
                    {addr.lat !== null && addr.lng !== null && (
                      <span className="badge badge-info" style={{ alignSelf: "flex-start" }}>
                        <MapPin size={11} /> Map pin saved
                      </span>
                    )}
                    {!addr.isDefault && (
                      <button type="button" className="btn btn-outline btn-sm" style={{ alignSelf: "flex-start" }} onClick={() => handleSetDefault(addr.id)}>
                        Make Default
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div className="card row-between" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: "1rem" }}>
                <div className="stack-xs" style={{ gap: "0.15rem" }}>
                  <h3>Add another delivery spot?</h3>
                  <p className="text-sm text-muted">Pin it on the interactive map on the next page and save it permanently.</p>
                </div>
                <Link to="/account/addresses/new" className="btn btn-primary btn-lg">
                  <Plus size={18} /> Add New Address
                </Link>
              </div>
            </>
          )}
        </div>
      )}

      {section === "addresses-new" && user?.role === "customer" && (
        <form className="flow-grid" onSubmit={handleAddAddress}>
          <div className="card stack-lg">
            <div className="row-between">
              <h3>1. Pick Location on Map</h3>
              <Link to="/account/addresses" className="btn btn-outline btn-sm">
                <ArrowLeft size={14} /> Back to Addresses
              </Link>
            </div>
            <LocationMapPicker
              coords={newAddr.lat !== null && newAddr.lng !== null ? { lat: newAddr.lat, lng: newAddr.lng } : null}
              address={newAddr.addressLine}
              height={340}
              hint="Click map or search to auto-fill address"
              onChange={(loc) => {
                setNewAddr((prev) => ({
                  ...prev,
                  addressLine: loc.address,
                  landmark: prev.landmark || loc.landmark || "",
                  lat: loc.lat,
                  lng: loc.lng,
                }));
              }}
            />
          </div>

          <aside className="card stack sticky-aside">
            <h3>2. Address Details</h3>
            <div className="field">
              <label>Label</label>
              <input className="input" placeholder="Hostel, Home, Office..." value={newAddr.label} onChange={(e) => setNewAddr({ ...newAddr, label: e.target.value })} required />
            </div>
            <div className="field">
              <label>Full Address</label>
              <textarea className="textarea" placeholder="Building, room/flat, street, area" value={newAddr.addressLine} onChange={(e) => setNewAddr({ ...newAddr, addressLine: e.target.value })} required />
            </div>
            <div className="field">
              <label>Landmark (optional)</label>
              <input className="input" placeholder="Near central canteen" value={newAddr.landmark} onChange={(e) => setNewAddr({ ...newAddr, landmark: e.target.value })} />
            </div>
            <label className="checkbox-row">
              <input type="checkbox" checked={newAddr.isDefault} onChange={(e) => setNewAddr({ ...newAddr, isDefault: e.target.checked })} />
              <span>Set as default delivery address</span>
            </label>
            <button type="submit" className="btn btn-primary btn-lg btn-block">
              <Save size={16} /> Save Address
            </button>
          </aside>
        </form>
      )}

      {deleteOpen && (
        <div className="modal-backdrop" onClick={() => setDeleteOpen(false)}>
          <form className="modal stack" onClick={(e) => e.stopPropagation()} onSubmit={handleDeleteAccount}>
            <div className="row-between">
              <div className="row" style={{ gap: "0.5rem" }}>
                <AlertTriangle size={20} className="text-danger" />
                <h3>Delete Account Permanently?</h3>
              </div>
              <button type="button" className="icon-btn" onClick={() => setDeleteOpen(false)} aria-label="Close"><X size={16} /></button>
            </div>
            <div className="alert alert-error text-xs">
              This removes your saved addresses, favorites, payment methods, and active sessions, and anonymizes your personal profile. Financial order history is kept anonymized for audit compliance.
            </div>
            {!user?.oauthProvider && (
              <div className="field">
                <label>Confirm Password</label>
                <input type="password" className="input" value={deleteForm.password} onChange={(e) => setDeleteForm({ ...deleteForm, password: e.target.value })} required />
              </div>
            )}
            <div className="field">
              <label>Type <strong>DELETE</strong> to confirm</label>
              <input className="input mono" placeholder="DELETE" value={deleteForm.confirmText} onChange={(e) => setDeleteForm({ ...deleteForm, confirmText: e.target.value })} required />
            </div>
            <div className="row" style={{ justifyContent: "flex-end", gap: "0.5rem" }}>
              <button type="button" className="btn btn-outline" onClick={() => setDeleteOpen(false)}>Cancel</button>
              <button type="submit" className="btn btn-danger" disabled={saving || deleteForm.confirmText !== "DELETE"}>
                {saving ? "Deleting..." : "Permanently Delete"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

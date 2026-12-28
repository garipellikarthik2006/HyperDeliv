import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, ArrowRight, CheckCircle2, KeyRound, Mail, Zap } from "lucide-react";
import { apiRequest } from "../lib/api.js";
import { useToast } from "../context/ToastContext.jsx";
import { MEDIA } from "../lib/media.js";

export default function ForgotPasswordPage() {
  const { toast } = useToast();
  const navigate = useNavigate();

  const [step, setStep] = useState(1);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const handleRequest = async (e) => {
    e.preventDefault();
    setError("");
    setMsg("");
    if (!email.trim().includes("@")) {
      setError("Enter a valid email address.");
      return;
    }
    setBusy(true);
    try {
      const res = await apiRequest("/auth/forgot-password", {
        method: "POST",
        body: JSON.stringify({ email: email.trim() }),
      });
      setMsg(res.message);
      setStep(2);
      toast("Reset code requested — check your email inbox.", "info");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async (e) => {
    e.preventDefault();
    setError("");
    if (code.replace(/\D/g, "").length !== 6) {
      setError("Enter the 6-digit code from your email.");
      return;
    }
    if (newPassword.length < 6) {
      setError("New password must be at least 6 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      const res = await apiRequest("/auth/reset-password", {
        method: "POST",
        body: JSON.stringify({ email: email.trim(), code: code.trim(), newPassword }),
      });
      toast(res.message, "success");
      setStep(3);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-split">
      <div className="auth-visual">
        <img src={MEDIA.servicePrint} alt="HyperDeliv account recovery" />
        <div className="auth-visual-copy stack-sm">
          <span className="store-hero-eyebrow"><Zap size={14} /> Secure Recovery</span>
          <h2 style={{ fontSize: "2.1rem", lineHeight: 1.12, color: "#fff" }}>
            Get back into your account safely.
          </h2>
          <p className="text-sm" style={{ color: "rgba(241,245,249,0.82)", lineHeight: 1.6 }}>
            We send a time-limited 6-digit code via Email and automatically sign out other active devices once your password is reset.
          </p>
        </div>
      </div>

      <div className="auth-panel">
        <div className="auth-card stack">
          <Link to="/login" className="row text-sm font-semibold text-muted" style={{ gap: "0.35rem", width: "fit-content" }}>
            <ArrowLeft size={15} /> Back to Sign In
          </Link>

          <div className="stack-xs">
            <h1 style={{ fontSize: "1.75rem" }}>
              {step === 1 ? "Forgot password?" : step === 2 ? "Enter reset code" : "Password updated!"}
            </h1>
            <p className="text-sm text-muted">
              {step === 1
                ? "Enter your account email and we'll send you a 6-digit reset OTP."
                : step === 2
                ? `Enter the code emailed to ${email} and pick a new password.`
                : "Your password has been changed and other sessions were signed out."}
            </p>
          </div>

          {error && <div className="alert alert-error">{error}</div>}
          {msg && step === 2 && <div className="alert alert-info text-xs">{msg}</div>}

          {step === 1 && (
            <form className="stack" onSubmit={handleRequest}>
              <div className="field">
                <label htmlFor="fp-email">Registered Email</label>
                <div className="input-icon-wrap">
                  <Mail size={16} className="input-icon" />
                  <input id="fp-email" type="email" className="input" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
                </div>
              </div>
              <button type="submit" className="btn btn-primary btn-block btn-lg" disabled={busy}>
                {busy ? "Sending code..." : <>Send Reset Code <ArrowRight size={16} /></>}
              </button>
            </form>
          )}

          {step === 2 && (
            <form className="stack" onSubmit={handleReset}>
              <div className="field">
                <label htmlFor="fp-code">6-Digit Reset Code</label>
                <div className="input-icon-wrap">
                  <KeyRound size={16} className="input-icon" />
                  <input
                    id="fp-code"
                    className="input mono"
                    maxLength={6}
                    placeholder="123456"
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                    required
                  />
                </div>
              </div>
              <div className="field">
                <label htmlFor="fp-pass">New Password (6+ chars)</label>
                <input id="fp-pass" type="password" className="input" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required />
              </div>
              <div className="field">
                <label htmlFor="fp-confirm">Confirm New Password</label>
                <input id="fp-confirm" type="password" className="input" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required />
              </div>
              <button type="submit" className="btn btn-primary btn-block btn-lg" disabled={busy}>
                {busy ? "Updating..." : "Reset Password"}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setStep(1)}>
                Resend or change email
              </button>
            </form>
          )}

          {step === 3 && (
            <div className="stack" style={{ alignItems: "center", textAlign: "center" }}>
              <CheckCircle2 size={46} className="text-success" />
              <button type="button" className="btn btn-primary btn-block btn-lg" onClick={() => navigate("/login")}>
                Sign In with New Password
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

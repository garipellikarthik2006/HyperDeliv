import { useCallback, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, Lock, Mail, ShieldCheck, Zap } from "lucide-react";
import HyperDelivLogo from "../components/HyperDelivLogo.jsx";
import GoogleSignInButton from "../components/GoogleSignInButton.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { apiRequest } from "../lib/api.js";
import { getHomeRouteForRole } from "../lib/format.js";
import { MEDIA } from "../lib/media.js";

export default function LoginPage() {
  const { login, completeAuthSession } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [mode, setMode] = useState("password"); // "password" | "2fa"
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [challengeToken, setChallengeToken] = useState("");
  const [twoFaEmail, setTwoFaEmail] = useState("");
  const [twoFaCode, setTwoFaCode] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const finishLogin = useCallback(
    (user) => {
      toast(`Welcome back, ${user.fullName}!`, "success");
      navigate(getHomeRouteForRole(user.role), { replace: true });
    },
    [navigate, toast]
  );

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      setError("Please enter both your email address and password.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const result = await login(email.trim(), password);
      if (result?.requires2fa) {
        setChallengeToken(result.challengeToken);
        setTwoFaEmail(result.emailMasked || "");
        setTwoFaCode("");
        setMode("2fa");
        return;
      }
      finishLogin(result);
    } catch (err) {
      setError(err.message || "Unable to sign in");
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerify2fa = async (e) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const res = await apiRequest("/auth/2fa/verify-login", {
        method: "POST",
        body: JSON.stringify({ challengeToken, code: twoFaCode.trim() }),
      });
      if (res.usedBackup) toast("Signed in using a single-use backup code.", "info");
      finishLogin(completeAuthSession(res));
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-split">
      <div className="auth-visual">
        <img src={MEDIA.kitchenBiryani} alt="Fresh local food delivered fast" />
        <div className="auth-visual-copy stack-sm">
          <span className="store-hero-eyebrow"><Zap size={14} /> One login for everything local</span>
          <h2 style={{ fontSize: "2.25rem", lineHeight: 1.12, color: "#fff" }}>
            From hot home-cooked meals to bound project reports.
          </h2>
          <p className="text-sm" style={{ color: "rgba(241,245,249,0.82)", lineHeight: 1.6 }}>
            Protected with 2FA (TOTP + backup codes), refresh-token device sessions, brute-force lockout, and private Email OTP handovers.
          </p>
        </div>
      </div>

      <div className="auth-panel">
        <div className="auth-card stack">
          <div className="stack-xs">
            <div style={{ marginBottom: "0.45rem" }}>
              <HyperDelivLogo size={44} fontSize="1.35rem" />
            </div>
            <h1 style={{ fontSize: "1.75rem" }}>
              {mode === "2fa" ? "Two-Factor Check" : "Welcome back"}
            </h1>
            <p className="text-sm text-muted">
              {mode === "2fa"
                ? `Enter the 6-digit code from your authenticator app${twoFaEmail ? ` for ${twoFaEmail}` : ""}, or a backup code.`
                : "Sign in to continue to HyperDeliv."}
            </p>
          </div>

          {error && <div className="alert alert-error">{error}</div>}

          {mode === "password" && (
            <form className="stack" noValidate onSubmit={handlePasswordSubmit}>
              <div className="field">
                <label htmlFor="login-email">Email Address</label>
                <div className="input-icon-wrap">
                  <Mail size={16} className="input-icon" />
                  <input id="login-email" type="email" className="input" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
                </div>
              </div>

              <div className="field">
                <div className="row-between">
                  <label htmlFor="login-password">Password</label>
                  <Link to="/forgot-password" className="text-xs font-semibold text-primary">
                    Forgot password?
                  </Link>
                </div>
                <div className="input-icon-wrap">
                  <Lock size={16} className="input-icon" />
                  <input id="login-password" type="password" className="input" placeholder="Enter your password" value={password} onChange={(e) => setPassword(e.target.value)} />
                </div>
              </div>

              <button type="submit" className="btn btn-primary btn-block btn-lg" disabled={submitting}>
                {submitting ? "Signing in..." : <>Sign In <ArrowRight size={16} /></>}
              </button>
            </form>
          )}

          {mode === "2fa" && (
            <form className="stack" onSubmit={handleVerify2fa}>
              <div className="field">
                <label htmlFor="login-2fa">Authenticator Code or Backup Code</label>
                <div className="input-icon-wrap">
                  <ShieldCheck size={16} className="input-icon" />
                  <input
                    id="login-2fa"
                    className="input mono"
                    placeholder="123456 or ABCD-EF12"
                    value={twoFaCode}
                    onChange={(e) => setTwoFaCode(e.target.value)}
                    autoFocus
                    required
                  />
                </div>
              </div>
              <button type="submit" className="btn btn-primary btn-block btn-lg" disabled={submitting}>
                {submitting ? "Verifying..." : "Verify & Sign In"}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setMode("password"); setChallengeToken(""); setError(""); }}>
                Cancel and go back
              </button>
            </form>
          )}

          {mode !== "2fa" && (
            <>
              <div className="row" style={{ gap: "0.75rem", alignItems: "center" }}>
                <div className="divider" style={{ flex: 1 }} />
                <span className="text-xs text-muted font-semibold">OR</span>
                <div className="divider" style={{ flex: 1 }} />
              </div>

              <GoogleSignInButton
                text="continue_with"
                disabled={submitting}
                onLoadingChange={setSubmitting}
                onError={setError}
                onRequires2fa={(res) => {
                  setChallengeToken(res.challengeToken);
                  setTwoFaEmail(res.emailMasked || "");
                  setTwoFaCode("");
                  setMode("2fa");
                }}
                onSuccess={(res) => {
                  finishLogin(completeAuthSession(res));
                }}
              />

              <p className="text-sm text-muted" style={{ textAlign: "center" }}>
                New to HyperDeliv?{" "}
                <Link to="/register" className="text-primary font-bold">
                  Create your account
                </Link>
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

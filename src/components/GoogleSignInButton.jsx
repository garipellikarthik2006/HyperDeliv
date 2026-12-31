import { useCallback, useEffect, useRef, useState } from "react";
import { apiRequest } from "../lib/api.js";

export default function GoogleSignInButton({
  text = "continue_with",
  role = "customer",
  referralCode = "",
  vendorBusinessName = "",
  vendorPhotoUrl = "",
  vehicleType = "",
  vehicleNumber = "",
  phone = "",
  disabled = false,
  onSuccess,
  onRequires2fa,
  onError,
  onLoadingChange,
}) {
  const containerRef = useRef(null);
  const [oauthCfg, setOauthCfg] = useState({
    googleConfigured: false,
    googleClientId: import.meta.env.VITE_GOOGLE_CLIENT_ID || null,
  });
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState("");
  const latestPayloadRef = useRef({});
  const callbacksRef = useRef({});

  callbacksRef.current = { onSuccess, onRequires2fa, onError, onLoadingChange };
  latestPayloadRef.current = {
    role,
    referralCode,
    vendorBusinessName,
    vendorPhotoUrl,
    vehicleType,
    vehicleNumber,
    phone,
  };

  useEffect(() => {
    let active = true;
    apiRequest("/auth/oauth/config")
      .then((cfg) => {
        if (!active) return;
        setOauthCfg((prev) => ({
          googleConfigured: Boolean(cfg.googleConfigured),
          googleClientId: cfg.googleClientId || prev.googleClientId || null,
        }));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleCredential = useCallback(async (response) => {
    const cbs = callbacksRef.current;
    if (!response?.credential) {
      cbs.onError?.("Google sign-in did not return a credential. Please try again.");
      return;
    }
    cbs.onLoadingChange?.(true);
    cbs.onError?.("");
    try {
      const res = await apiRequest("/auth/oauth/google", {
        method: "POST",
        body: JSON.stringify({
          idToken: response.credential,
          ...latestPayloadRef.current,
        }),
      });
      if (res.requires2fa) {
        cbs.onRequires2fa?.(res);
        return;
      }
      cbs.onSuccess?.(res);
    } catch (err) {
      cbs.onError?.(err.message || "Google sign-in failed.");
    } finally {
      cbs.onLoadingChange?.(false);
    }
  }, []);

  useEffect(() => {
    const clientId = oauthCfg.googleClientId;
    if (!clientId || !oauthCfg.googleConfigured || !containerRef.current) {
      setReady(false);
      return undefined;
    }

    let cancelled = false;
    let pollTimer = null;

    const mountGsi = () => {
      if (cancelled || !containerRef.current || !window.google?.accounts?.id) return false;
      try {
        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: handleCredential,
          auto_select: false,
          cancel_on_tap_outside: true,
        });
        containerRef.current.innerHTML = "";
        const width = Math.min(360, Math.max(240, containerRef.current.offsetWidth || 320));
        window.google.accounts.id.renderButton(containerRef.current, {
          type: "standard",
          theme: "outline",
          size: "large",
          text,
          shape: "rectangular",
          logo_alignment: "center",
          width,
        });
        setReady(true);
        setLoadError("");
        return true;
      } catch {
        setLoadError("Could not initialize Google Sign-In. Check Authorized JavaScript origins in Google Cloud Console.");
        return false;
      }
    };

    if (!mountGsi()) {
      if (!document.querySelector('script[src*="accounts.google.com/gsi/client"]')) {
        const script = document.createElement("script");
        script.src = "https://accounts.google.com/gsi/client";
        script.async = true;
        script.defer = true;
        document.head.appendChild(script);
      }
      let tries = 0;
      pollTimer = window.setInterval(() => {
        tries += 1;
        if (mountGsi() || tries >= 25) {
          window.clearInterval(pollTimer);
          if (tries >= 25 && !cancelled && !window.google?.accounts?.id) {
            setLoadError("Google Sign-In script could not load (check internet or ad-blocker).");
          }
        }
      }, 200);
    }

    return () => {
      cancelled = true;
      if (pollTimer) window.clearInterval(pollTimer);
    };
  }, [oauthCfg.googleClientId, oauthCfg.googleConfigured, text, handleCredential]);

  return (
    <div className="stack-xs" style={{ alignItems: "center", width: "100%" }}>
      {oauthCfg.googleConfigured ? (
        <>
          <div
            ref={containerRef}
            style={{
              width: "100%",
              display: "flex",
              justifyContent: "center",
              minHeight: 42,
              pointerEvents: disabled ? "none" : "auto",
              opacity: disabled ? 0.65 : 1,
            }}
          />
          {!ready && !loadError && (
            <span className="text-xs text-muted">Loading Google Sign-In...</span>
          )}
          {loadError && (
            <span className="text-xs text-danger" style={{ textAlign: "center" }}>
              {loadError}
            </span>
          )}
        </>
      ) : (
        <span className="text-xs text-muted" style={{ textAlign: "center" }}>
          Google Sign-In is currently unavailable (OAuth client ID not configured).
        </span>
      )}
    </div>
  );
}

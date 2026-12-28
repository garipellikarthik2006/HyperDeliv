import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { apiRequest, clearToken, getToken, setToken } from "../lib/api.js";
import { connectWs, disconnectWs } from "../lib/ws.js";

const AuthContext = createContext({
  user: null,
  settings: null,
  isLoading: true,
  login: async () => {},
  register: async () => {},
  completeAuthSession: () => {},
  refreshUser: async () => {},
  refreshSettings: async () => {},
  logout: () => {},
});

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [settings, setSettings] = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  const refreshSettings = useCallback(async () => {
    try {
      const data = await apiRequest("/catalog/settings");
      setSettings(data.settings);
    } catch {
      // Keep previous settings if backend is momentarily unavailable
    }
  }, []);

  const refreshUser = useCallback(async () => {
    const token = getToken();
    if (!token) {
      setUser(null);
      return null;
    }
    try {
      const data = await apiRequest("/auth/me");
      setUser(data.user);
      connectWs();
      return data.user;
    } catch {
      disconnectWs();
      clearToken();
      setUser(null);
      return null;
    }
  }, []);

  useEffect(() => {
    Promise.all([refreshUser(), refreshSettings()]).finally(() => setIsLoading(false));
  }, [refreshUser, refreshSettings]);

  const completeAuthSession = useCallback((data) => {
    setToken(data.token, data.refreshToken);
    setUser(data.user);
    connectWs();
    return data.user;
  }, []);

  const login = useCallback(async (email, password) => {
    const data = await apiRequest("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    if (data.requires2fa) {
      return { requires2fa: true, challengeToken: data.challengeToken, emailMasked: data.emailMasked };
    }
    setToken(data.token, data.refreshToken);
    setUser(data.user);
    connectWs();
    return data.user;
  }, []);

  const register = useCallback(async (payload) => {
    const data = await apiRequest("/auth/register", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    setToken(data.token, data.refreshToken);
    setUser(data.user);
    connectWs();
    return { ...data.user, emailSent: data.emailSent, emailVerificationRequired: data.emailVerificationRequired };
  }, []);

  const logout = useCallback(() => {
    const token = getToken();
    if (token) {
      apiRequest("/auth/logout", { method: "POST" }).catch(() => {});
    }
    disconnectWs();
    clearToken();
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        settings,
        isLoading,
        login,
        register,
        completeAuthSession,
        refreshUser,
        refreshSettings,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}

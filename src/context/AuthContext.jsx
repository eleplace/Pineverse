import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { logoutApi } from "../services/authApi";

const AuthContext = createContext();

const CRM_API_ORIGIN = "https://pineapplebyele.com";
const CRM_API_PATH = "/pineverse-api/";
const SESSION_CHECK_URL =
  CRM_API_ORIGIN + CRM_API_PATH + "pineverse_vendor.php?action=options";
const SESSION_CHECK_INTERVAL = 30_000;
const SESSION_REQUEST_TIMEOUT = 15_000;

// Only monitor requests to our CRM API carrying the current CRM token.
// A failed public login or unrelated API request must not log out the user.
const isAuthenticatedCrmRequest = (input, init, token) => {
  if (!token) return false;

  try {
    const request = input instanceof Request ? input : null;
    const url = new URL(
      request ? request.url : String(input),
      window.location.href,
    );

    if (
      url.origin !== CRM_API_ORIGIN ||
      !url.pathname.startsWith(CRM_API_PATH)
    ) {
      return false;
    }

    const headers = new Headers(init?.headers ?? request?.headers);
    const authorization = headers.get("Authorization");
    return authorization?.match(/^Bearer\s+(.+)$/i)?.[1] === token;
  } catch {
    return false;
  }
};

// Support explicit expiry responses from older API versions, too.
const isExpiredSession = (response, result) => {
  if (response.status === 401) return true;
  if (result?.success !== false) return false;

  const code = String(result.code ?? "").toUpperCase();
  const message = String(result.message ?? "").trim();

  return (
    [
      "SESSION_EXPIRED",
      "SESSION_TIMEOUT",
      "INVALID_SESSION",
      "TOKEN_EXPIRED",
    ].includes(code) ||
    /^(?:Session (?:is invalid or inactive|has expired|expired|timed out|timeout)|Login token (?:required|expired)|Please sign in again\. Login token required)/i.test(
      message,
    )
  );
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(null);
  const [loading, setLoading] = useState(true);

  // Keep the current token available to async requests without stale closures.
  const tokenRef = useRef(null);

  // Shared local cleanup for manual logout, expired sessions and other tabs.
  const clearSession = useCallback((expectedToken) => {
    if (tokenRef.current !== expectedToken) return false;

    // Another tab may have logged in as a different user. Never delete that
    // newer session because an older request finished late.
    const savedToken = localStorage.getItem("token");
    if (savedToken && savedToken !== expectedToken) {
      window.location.reload();
      return false;
    }

    tokenRef.current = null;

    localStorage.removeItem("token");
    localStorage.removeItem("user");

    setToken(null);
    setUser(null);

    return true;
  }, []);

  // Expired sessions are already invalid on the server. Clear local access
  // immediately without calling logoutApi again (avoids a 401/logout loop).
  const expireSession = useCallback(
    (expectedToken) => {
      if (!expectedToken || !clearSession(expectedToken)) return;

      if (window.location.pathname !== "/login") {
        window.location.replace("/login");
      }
    },
    [clearSession],
  );

  // Check saved login when app starts (existing storage keys preserved).
  useEffect(() => {
    try {
      const savedToken = localStorage.getItem("token");
      const savedUser = localStorage.getItem("user");

      if (savedToken && savedUser) {
        const parsedUser = JSON.parse(savedUser);

        tokenRef.current = savedToken;
        setToken(savedToken);
        setUser(parsedUser);
      }
    } catch {
      // Ignore corrupted saved login data rather than crashing the provider.
      localStorage.removeItem("token");
      localStorage.removeItem("user");
      tokenRef.current = null;
      setToken(null);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  // Login Function (existing interface and persistence retained).
  const login = (data) => {
    localStorage.setItem("token", data.token);
    localStorage.setItem("user", JSON.stringify(data.user));

    tokenRef.current = data.token;

    setToken(data.token);
    setUser(data.user);
  };

  // Logout Function (existing logoutApi call retained).
  const logout = async () => {
    const currentToken = tokenRef.current;

    try {
      if (currentToken) {
        await logoutApi(currentToken);
      }
    } finally {
      // Also clear local access if the logout API fails.
      clearSession(currentToken);
    }
  };

  // Global fetch session monitor: works on all screens under AuthProvider.
  // It never alters headers, bodies, return values or ordinary API errors.
  useEffect(() => {
    const originalFetch = window.fetch;
    let active = true;

    const monitoredFetch = async (input, init) => {
      const requestToken = tokenRef.current;
      const monitor = isAuthenticatedCrmRequest(input, init, requestToken);

      const response = await originalFetch.call(window, input, init);

      if (active && monitor && response.status === 401) {
        expireSession(requestToken);
      }

      return response;
    };

    window.fetch = monitoredFetch;

    return () => {
      active = false;
      if (window.fetch === monitoredFetch) {
        window.fetch = originalFetch;
      }
    };
  }, [expireSession]);

  // Centralized heartbeat for every logged-in CRM screen, including screens
  // that use Axios, public data APIs, or make no requests while open.
  useEffect(() => {
    if (!token || loading) return;

    let disposed = false;
    let pending = null;

    const checkSession = async () => {
      if (disposed || pending || tokenRef.current !== token) return;

      const controller = new AbortController();
      pending = controller;

      const timeout = window.setTimeout(
        () => controller.abort(),
        SESSION_REQUEST_TIMEOUT,
      );

      try {
        // Existing lightweight endpoint authenticates before checking roles.
        // A valid non-Admin/Manager may get 403: do NOT treat that as expiry.
        const response = await window.fetch(SESSION_CHECK_URL, {
          method: "GET",
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
          signal: controller.signal,
        });

        if (
          disposed ||
          controller.signal.aborted ||
          tokenRef.current !== token
        ) {
          return;
        }

        if (response.status === 401) {
          expireSession(token);
          return;
        }

        // Some older APIs return an explicit expiry message inside JSON.
        const result = await response.json().catch(() => null);
        if (
          !disposed &&
          !controller.signal.aborted &&
          tokenRef.current === token &&
          isExpiredSession(response, result)
        ) {
          expireSession(token);
        }
      } catch {
        // Offline, timeout, CORS or temporary backend failures do not prove
        // that the session has expired. Retry on the next check.
      } finally {
        window.clearTimeout(timeout);
        if (pending === controller) pending = null;
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        checkSession();
      }
    };

    // Validate saved sessions immediately, then every 30 seconds and on return.
    checkSession();

    const interval = window.setInterval(checkSession, SESSION_CHECK_INTERVAL);
    window.addEventListener("focus", checkSession);
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      disposed = true;
      window.clearInterval(interval);
      pending?.abort();
      window.removeEventListener("focus", checkSession);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [token, loading, expireSession]);

  // Keep logout synchronized in every open tab of the CRM.
  useEffect(() => {
    const onStorage = (event) => {
      if (event.storageArea !== localStorage) return;
      if (event.key !== null && event.key !== "token" && event.key !== "user") {
        return;
      }

      const currentToken = tokenRef.current;
      if (!currentToken) return;

      const savedToken = localStorage.getItem("token");
      const savedUser = localStorage.getItem("user");

      if (!savedToken || !savedUser) {
        expireSession(currentToken);
      } else if (savedToken !== currentToken) {
        // Reload all user-specific screen state after a login in another tab.
        window.location.reload();
      }
    };

    window.addEventListener("storage", onStorage);

    return () => window.removeEventListener("storage", onStorage);
  }, [expireSession]);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        login,
        logout,
        isAuthenticated: !!token,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

// Custom Hook
export const useAuth = () => {
  return useContext(AuthContext);
};

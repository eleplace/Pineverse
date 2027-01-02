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

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(null);
  const [loading, setLoading] = useState(true);

  // Keep the current token available to async requests without stale closures.
  const tokenRef = useRef(null);

  // Shared local cleanup for manual logout and confirmed single-tab expiry.
  const clearSession = useCallback((expectedToken) => {
    if (tokenRef.current !== expectedToken) return false;

    // Another tab may have logged in with a newer session token.
    // Adopt that token locally instead of deleting it or logging out this tab.
    try {
      const savedToken = localStorage.getItem("token");
      if (savedToken && savedToken !== expectedToken) {
        const savedUser = localStorage.getItem("user");
        tokenRef.current = savedToken;
        setToken(savedToken);
        if (savedUser) {
          try {
            setUser(JSON.parse(savedUser));
          } catch {
            // Keep current user if saved user JSON cannot be parsed.
          }
        }
        return false;
      }
    } catch {
      // Ignore storage access errors and clear local React state.
    }

    tokenRef.current = null;

    try {
      localStorage.removeItem("token");
      localStorage.removeItem("user");
    } catch {
      // Ignore storage access errors.
    }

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

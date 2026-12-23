import { useState } from "react";
import {
  Eye,
  EyeOff,
  Lock,
  Phone,
  Sun,
  Moon,
  Loader2,
  AlertCircle,
  ArrowRight,
  X,
  ShieldCheck,
} from "lucide-react";

import { useNavigate } from "react-router-dom";
import { loginApi } from "../services/authApi";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";

import Logo from "../assets/images/pineLogo.png";

// Choose a readable label for either a bright or dark primary accent.
function getPrimaryTextColor(accent, isDark) {
  const value = typeof accent === "string" ? accent.trim() : "";
  let hex = value.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)?.[1];
  if (!hex) return isDark ? "#102018" : "#FFFFFF";
  if (hex.length === 3) hex = [...hex].map((ch) => ch + ch).join("");
  const rgb = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const linear = rgb.map((v) =>
    v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4,
  );
  const luminance =
    0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
  return luminance > 0.179 ? "#000000" : "#FFFFFF";
}

export default function LoginScreen() {
  const navigate = useNavigate();

  const { login } = useAuth();

  const {
    theme,
    toggleTheme,
    colors: themeColors = {},
    isDark: contextIsDark,
  } = useTheme();

  const isDark =
    typeof contextIsDark === "boolean" ? contextIsDark : theme === "dark";

  const [number, setNumber] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [showForgot, setShowForgot] = useState(false);

  // THEME COLORS - use the same shared tokens as the CRM screens.
  // Fallbacks are used only if an older ThemeContext lacks a token.
  const colors = {
    background:
      themeColors.pageBg ??
      themeColors.background ??
      (isDark ? "#031A17" : "#F3F7F4"),
    card:
      themeColors.cardBg ??
      themeColors.userCardBg ??
      themeColors.sidebarBg ??
      (isDark ? "#192522" : "#FFFFFF"),
    input: themeColors.inputBg ?? (isDark ? "#101D19" : "#F5F8F6"),
    border:
      themeColors.borderMid ??
      themeColors.borderSubtle ??
      (isDark ? "#30463B" : "#DDE7DF"),
    inputBorder:
      themeColors.borderInput ??
      themeColors.borderMid ??
      themeColors.borderSubtle ??
      (isDark ? "#30463B" : "#DDE7DF"),
    text: themeColors.textPrimary ?? (isDark ? "#F1F8F4" : "#142B20"),
    secondary:
      themeColors.textMuted ??
      themeColors.textSecondary ??
      (isDark ? "#9BAFA3" : "#596D61"),
    primary: themeColors.accentPrimary ?? (isDark ? "#4ADE80" : "#15803D"),
    accentBg: themeColors.accentIconBg ?? (isDark ? "#153B27" : "#E6F5EA"),
  };

  const primaryText = getPrimaryTextColor(colors.primary, isDark);

  // LOGIN

  const handleLogin = async (e) => {
    e?.preventDefault();

    if (loading) return;

    setError("");

    if (!number || !password) {
      setError("Mobile number and password are required.");
      return;
    }

    if (!/^[0-9]{10}$/.test(number)) {
      setError("Please enter a valid 10-digit mobile number.");
      return;
    }

    try {
      setLoading(true);

      const response = await loginApi(number, password);

      if (response.status) {
        login(response);

        navigate("/", {
          replace: true,
        });
      } else {
        setError(response.message || "Invalid login credentials.");
      }
    } catch (err) {
      setError("Unable to connect to the server. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  // COMMON INPUT STYLE

  const inputStyle = {
    backgroundColor: colors.input,
    borderColor: colors.inputBorder,
    color: colors.text,
  };

  return (
    <div
      className="min-h-screen flex items-center justify-center
      relative overflow-hidden px-4 py-10 transition-colors duration-300"
      style={{
        backgroundColor: colors.background,
        color: colors.text,
        "--login-accent": colors.primary,
      }}
    >
      {/* BACKGROUND DECORATION */}

      <div
        className="absolute top-0 left-0 w-72 h-72
        rounded-full blur-[120px] pointer-events-none"
        style={{
          backgroundColor: colors.primary,
          opacity: 0.08,
        }}
      />

      <div
        className="absolute bottom-0 right-0 w-80 h-80
        rounded-full blur-[120px] pointer-events-none"
        style={{
          backgroundColor: colors.primary,
          opacity: 0.08,
        }}
      />

      {/* THEME TOGGLE */}

      <button
        type="button"
        onClick={toggleTheme}
        title={isDark ? "Light mode" : "Dark mode"}
        aria-label="Toggle theme"
        className="absolute top-6 right-6 w-11 h-11
        flex items-center justify-center rounded-xl
        border cursor-pointer transition-all hover:scale-105
        focus-visible:outline focus-visible:outline-2
        focus-visible:outline-offset-2"
        style={{
          backgroundColor: colors.card,
          borderColor: colors.border,
          color: colors.primary,
        }}
      >
        {isDark ? <Sun size={20} /> : <Moon size={20} />}
      </button>

      {/* LOGIN CONTAINER */}

      <div className="w-full max-w-[420px] relative z-10">
        <div
          className="rounded-3xl border p-7 sm:p-9
          shadow-xl transition-colors duration-300"
          style={{
            backgroundColor: colors.card,
            borderColor: colors.border,
          }}
        >
          {/* LOGO */}
          {/* 
          <div className="flex justify-center mb-6">
            <img
              src={Logo}
              alt="PineVerse"
              className="w-44 h-auto object-contain"
            />
          </div> */}

          {/* HEADING */}

          <div className="text-center mb-8">
            <h1
              className="text-2xl font-bold mb-2"
              style={{ color: colors.text }}
            >
              Welcome Back
            </h1>

            <p className="text-sm" style={{ color: colors.secondary }}>
              Sign in to your PineVerse CRM account
            </p>
          </div>

          {/* ERROR MESSAGE */}

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 mb-5
              p-3 rounded-xl bg-red-500/10
              border border-red-500/20 text-red-500 text-sm"
            >
              <AlertCircle size={18} className="shrink-0 mt-0.5" />

              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleLogin}>
            {/* MOBILE NUMBER */}

            <div className="mb-5">
              <label
                htmlFor="mobile"
                className="block text-sm font-medium mb-2"
                style={{ color: colors.text }}
              >
                Mobile Number
              </label>

              <div
                className="flex items-center rounded-xl
                border px-3 focus-within:ring-1
                focus-within:ring-[var(--login-accent)] transition-all"
                style={inputStyle}
              >
                <Phone
                  size={18}
                  className="shrink-0"
                  style={{ color: colors.primary }}
                />

                <input
                  id="mobile"
                  type="tel"
                  inputMode="numeric"
                  autoComplete="username"
                  maxLength={10}
                  value={number}
                  onChange={(e) =>
                    setNumber(e.target.value.replace(/\D/g, "").slice(0, 10))
                  }
                  placeholder="Enter mobile number"
                  className="w-full min-w-0 bg-transparent
                  outline-none px-3 py-3.5 text-sm"
                  style={{ color: colors.text }}
                />
              </div>
            </div>

            {/* PASSWORD */}

            <div className="mb-3">
              <label
                htmlFor="password"
                className="block text-sm font-medium mb-2"
                style={{ color: colors.text }}
              >
                Password
              </label>

              <div
                className="flex items-center rounded-xl
                border px-3 focus-within:ring-1
                focus-within:ring-[var(--login-accent)] transition-all"
                style={inputStyle}
              >
                <Lock
                  size={18}
                  className="shrink-0"
                  style={{ color: colors.primary }}
                />

                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className="w-full min-w-0 bg-transparent
                  outline-none px-3 py-3.5 text-sm"
                  style={{ color: colors.text }}
                />

                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="cursor-pointer transition-opacity hover:opacity-80
                  focus-visible:outline focus-visible:outline-2 rounded"
                  style={{ color: colors.secondary }}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            {/* FORGOT PASSWORD */}

            <div className="flex justify-end mb-6">
              <button
                type="button"
                onClick={() => setShowForgot(true)}
                className="text-sm font-medium cursor-pointer hover:underline"
                style={{ color: colors.primary }}
              >
                Forgot Password?
              </button>
            </div>

            {/* LOGIN BUTTON */}

            <button
              type="submit"
              disabled={loading}
              className="w-full flex items-center justify-center
              gap-2 py-3.5 rounded-xl font-semibold
              cursor-pointer transition-all hover:brightness-110
              focus-visible:outline focus-visible:outline-2
              focus-visible:outline-offset-2 active:scale-[0.98]
              disabled:opacity-60 disabled:cursor-not-allowed"
              style={{
                backgroundColor: colors.primary,
                color: primaryText,
              }}
            >
              {loading ? (
                <>
                  <Loader2 size={19} className="animate-spin" />
                  Signing in...
                </>
              ) : (
                <>
                  Sign In
                  <ArrowRight size={18} />
                </>
              )}
            </button>
          </form>

          {/* SECURITY FOOTER */}

          <div
            className="mt-7 pt-5 border-t flex items-center
            justify-center gap-2 text-xs"
            style={{
              borderColor: colors.border,
              color: colors.secondary,
            }}
          >
            <ShieldCheck size={16} style={{ color: colors.primary }} />
            Authorized personnel only
          </div>
        </div>

        {/* COPYRIGHT */}

        <p
          className="text-center text-xs mt-6"
          style={{ color: colors.secondary }}
        >
          © {new Date().getFullYear()} PineVerse. All rights reserved.
        </p>
      </div>

      {/* FORGOT PASSWORD MODAL */}

      {showForgot && (
        <div
          className="fixed inset-0 z-50 bg-black/60
          backdrop-blur-sm flex items-center
          justify-center p-4"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="reset-title"
            className="w-full max-w-[380px] rounded-2xl
            border p-6 shadow-2xl"
            style={{
              backgroundColor: colors.card,
              borderColor: colors.border,
            }}
          >
            <div className="flex items-center justify-between mb-5">
              <h2
                id="reset-title"
                className="text-xl font-bold"
                style={{ color: colors.text }}
              >
                Reset Password
              </h2>

              <button
                type="button"
                onClick={() => setShowForgot(false)}
                aria-label="Close"
                className="cursor-pointer hover:opacity-80"
                style={{ color: colors.secondary }}
              >
                <X size={21} />
              </button>
            </div>

            <div
              className="w-12 h-12 rounded-xl
              flex items-center justify-center mb-4"
              style={{ backgroundColor: colors.accentBg }}
            >
              <Lock size={23} style={{ color: colors.primary }} />
            </div>

            <p
              className="text-sm leading-relaxed mb-6"
              style={{ color: colors.secondary }}
            >
              Please contact your administrator to verify your identity and
              reset your account password.
            </p>

            <button
              type="button"
              onClick={() => setShowForgot(false)}
              className="w-full py-3 rounded-xl font-semibold cursor-pointer
              transition-all hover:brightness-110 active:scale-[0.98]"
              style={{
                backgroundColor: colors.primary,
                color: primaryText,
              }}
            >
              Back to Login
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

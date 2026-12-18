import { useState } from "react";
import { Eye, EyeOff, Lock, Phone, KeyRound } from "lucide-react";
import { useNavigate } from "react-router-dom";

import { loginApi, forgotPasswordApi } from "../services/authApi";
import { useAuth } from "../context/AuthContext";

export default function LoginScreen() {
  const navigate = useNavigate();

  const { login } = useAuth();

  const [number, setNumber] = useState("");

  const [password, setPassword] = useState("");

  const [showPassword, setShowPassword] = useState(false);

  const [loading, setLoading] = useState(false);

  const [error, setError] = useState("");

  // Forgot Password States

  const [showForgot, setShowForgot] = useState(false);

  const [forgotNumber, setForgotNumber] = useState("");

  const [newPassword, setNewPassword] = useState("");

  const [forgotMessage, setForgotMessage] = useState("");

  // LOGIN

  const handleLogin = async () => {
    setError("");

    if (!number || !password) {
      setError("Mobile number and password required");

      return;
    }

    setLoading(true);

    const response = await loginApi(number, password);

    setLoading(false);

    if (response.status) {
      login(response);

      navigate("/");
    } else {
      setError(response.message);
    }
  };

  // FORGOT PASSWORD

  const handleForgotPassword = async () => {
    setForgotMessage("");

    const response = await forgotPasswordApi(forgotNumber, newPassword);

    if (response.status) {
      setForgotMessage("Password updated successfully");
    } else {
      setForgotMessage(response.message);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#021616]">
      <div className="w-[380px] rounded-2xl p-8 bg-[#052727] border border-[#124747]">
        <h1 className="text-3xl font-bold text-center mb-2">
          <span className="text-white">Pine</span>

          <span className="text-[#1DA3A3]">Verse</span>
        </h1>

        <p className="text-center text-gray-400 mb-8">Admin Panel Login</p>

        {error && (
          <div className="mb-4 text-sm text-red-400 bg-red-400/10 p-3 rounded-lg">
            {error}
          </div>
        )}

        <div className="mb-4">
          <label className="text-sm text-gray-300">Mobile Number</label>

          <div className="flex items-center bg-[#021616] mt-2 rounded-xl px-3 border border-[#164747]">
            <Phone size={18} className="text-[#1DA3A3]" />

            <input
              type="number"
              value={number}
              onChange={(e) => setNumber(e.target.value)}
              placeholder="Enter mobile number"
              className="w-full bg-transparent outline-none px-3 py-3 text-white"
            />
          </div>
        </div>

        <div className="mb-5">
          <label className="text-sm text-gray-300">Password</label>

          <div className="flex items-center bg-[#021616] mt-2 rounded-xl px-3 border border-[#164747]">
            <Lock size={18} className="text-[#1DA3A3]" />

            <input
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password"
              className="w-full bg-transparent outline-none px-3 py-3 text-white"
            />

            <button onClick={() => setShowPassword(!showPassword)}>
              {showPassword ? (
                <EyeOff size={18} className="text-gray-400" />
              ) : (
                <Eye size={18} className="text-gray-400" />
              )}
            </button>
          </div>
        </div>

        <button
          onClick={handleLogin}
          disabled={loading}
          className="w-full py-3 rounded-xl bg-[#1DA3A3] text-[#021616] font-bold"
        >
          {loading ? "Logging in..." : "Login"}
        </button>

        <button
          onClick={() => setShowForgot(true)}
          className="w-full text-sm mt-5 text-[#1DA3A3]"
        >
          Forgot Password?
        </button>
      </div>

      {showForgot && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center">
          <div className="w-[350px] bg-[#052727] rounded-2xl p-6 border border-[#164747]">
            <h2 className="text-xl text-white font-bold mb-5">
              Reset Password
            </h2>

            <input
              placeholder="Mobile Number"
              value={forgotNumber}
              onChange={(e) => setForgotNumber(e.target.value)}
              className="w-full mb-3 p-3 rounded-xl bg-[#021616] text-white outline-none"
            />

            <input
              placeholder="New Password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full mb-4 p-3 rounded-xl bg-[#021616] text-white outline-none"
            />

            {forgotMessage && (
              <p className="text-sm text-green-400 mb-3">{forgotMessage}</p>
            )}

            <button
              onClick={handleForgotPassword}
              className="w-full bg-[#1DA3A3] py-3 rounded-xl font-bold"
            >
              Update Password
            </button>

            <button
              onClick={() => setShowForgot(false)}
              className="w-full mt-3 text-gray-400"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

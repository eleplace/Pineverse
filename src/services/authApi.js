const API_URL = "YOUR_API_URL/auth.php";
import { BASE_URL } from "../api/config";
// ==========================
// SIGNUP API
// ==========================

export const signupApi = async (userData) => {
  try {
    const response = await fetch(BASE_URL + "loginpinversecrm.php", {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
      },

      body: JSON.stringify({
        action: "signup",

        name: userData.name,

        email: userData.email,

        number: userData.number,

        password: userData.password,
      }),
    });

    return await response.json();
  } catch (error) {
    return {
      status: false,
      message: "Server Error",
    };
  }
};

// ==========================
// LOGIN API
// ==========================

export const loginApi = async (number, password) => {
  try {
    const response = await fetch(BASE_URL + "loginpinversecrm.php", {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
      },

      body: JSON.stringify({
        action: "login",

        number,

        password,
      }),
    });

    return await response.json();
  } catch (error) {
    return {
      status: false,
      message: "Server Error",
    };
  }
};

// ==========================
// FORGOT PASSWORD API
// ==========================

export const forgotPasswordApi = async (number, newPassword) => {
  try {
    const response = await fetch(BASE_URL + "loginpinversecrm.php", {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
      },

      body: JSON.stringify({
        action: "forgot_password",

        number,

        new_password: newPassword,
      }),
    });

    return await response.json();
  } catch (error) {
    return {
      status: false,
      message: "Server Error",
    };
  }
};

// ==========================
// LOGOUT API
// ==========================

export const logoutApi = async (token) => {
  try {
    const response = await fetch(BASE_URL + "loginpinversecrm.php", {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
      },

      body: JSON.stringify({
        action: "logout",

        token,
      }),
    });

    return await response.json();
  } catch (error) {
    return {
      status: false,
      message: "Server Error",
    };
  }
};

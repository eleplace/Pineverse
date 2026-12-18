import {
  LayoutDashboard,
  Users,
  FileText,
  Receipt,
  CreditCard,
  BarChart3,
  Sun,
  Moon,
  UserPlus,
} from "lucide-react";

import { Link, useLocation, useNavigate } from "react-router-dom";

import Logo from "../../assets/images/pineLogo.png";

import { useTheme } from "../../context/ThemeContext";
import { useAuth } from "../../context/AuthContext";

const menuItems = [
  {
    title: "MAIN",

    items: [
      {
        name: "Dashboard",
        icon: LayoutDashboard,
        path: "/",
      },

      {
        name: "Customers",
        icon: Users,
        path: "/customersScreen",
      },

      {
        name: "All Jobs",
        icon: FileText,
        path: "/AllJobs",
      },

      {
        name: "All Bids",
        icon: Receipt,
        path: "/AllBidsScreen",
      },

      // ADMIN AND MANAGER ONLY
      {
        name: "Add Vendor",
        icon: UserPlus,
        path: "/pineverseVendor",
        role: ["Admin", "Manager"],
      },

      // ADMIN ONLY
      {
        name: "Add Subscription",
        icon: CreditCard,
        path: "/add-subscription",
        role: ["Admin"],
      },

      // {
      //   name: "Add Employee",
      //   icon: Users,
      //   path: "/add-employee",
      //   role: ["Admin"],
      // },
    ],
  },

  {
    title: "INSIGHTS",

    items: [
      {
        name: "Analytics",
        icon: BarChart3,
        path: "/analytics",
        role: ["Admin"],
      },

      {
        name: "AppEnquiries",
        icon: BarChart3,
        path: "/app-enquiries",
      },
    ],
  },
];

export default function Sidebar() {
  const { pathname } = useLocation();

  const navigate = useNavigate();

  const { colors, toggle, isDark } = useTheme();

  const { user, logout } = useAuth();

  const userRole = user?.role || "Employee";

  // ==========================================
  // LOGOUT
  // ==========================================

  const handleLogout = () => {
    logout();

    navigate("/login");
  };

  // ==========================================
  // USER DETAILS
  // ==========================================

  const userName = user?.name || "Admin User";

  const displayRole = user?.role || "Employee";

  const initials = userName
    .trim()
    .split(/\s+/)
    .map((word) => word[0])
    .join("")
    .substring(0, 2)
    .toUpperCase();

  return (
    <aside
      className="w-[260px] min-h-screen flex flex-col"
      style={{
        background: colors.sidebarBg,
        borderRight: `1px solid ${colors.borderSubtle}`,
      }}
    >
      {/* ====================================== */}
      {/* LOGO */}
      {/* ====================================== */}

      <div
        className="h-[72px] flex items-center px-6"
        style={{
          borderBottom: `1px solid ${colors.borderMid}`,
        }}
      >
        <img
          src={Logo}
          alt="PineVerse"
          style={{
            width: 35,
            height: 38,
          }}
        />

        <h1 className="ml-3 text-xl font-bold">
          <span style={{ color: colors.textPrimary }}>Pine</span>

          <span style={{ color: colors.accentPrimary }}>Verse</span>
        </h1>
      </div>

      {/* ====================================== */}
      {/* MENU */}
      {/* ====================================== */}

      <div className="flex-1 px-3 pt-3 overflow-y-auto">
        {menuItems.map((section) => {
          // Filter menu items according to user role
          const filteredItems = section.items.filter((item) => {
            if (!item.role) {
              return true;
            }

            return item.role.some(
              (role) => role.toLowerCase() === userRole.trim().toLowerCase(),
            );
          });

          // Hide empty menu sections
          if (filteredItems.length === 0) {
            return null;
          }

          return (
            <div key={section.title} className="mb-2">
              <p
                className="px-3 mb-3 text-[10px] font-semibold tracking-widest uppercase"
                style={{
                  color: colors.textFaint,
                  fontFamily: "monospace",
                }}
              >
                {section.title}
              </p>

              <div className="space-y-[2px]">
                {filteredItems.map((item) => {
                  const Icon = item.icon;

                  const isActive =
                    item.path === "/"
                      ? pathname === "/"
                      : pathname === item.path ||
                        pathname.startsWith(`${item.path}/`);

                  return (
                    <Link
                      to={item.path}
                      key={item.name}
                      className="w-full flex items-center rounded-xl px-3 py-[10px] transition-all"
                      style={
                        isActive
                          ? {
                              background: colors.accentNavActive,
                              border: colors.borderActive,
                              color: colors.accentPrimary,
                            }
                          : {
                              color: colors.textMuted,
                              border: "1px solid transparent",
                            }
                      }
                    >
                      <Icon size={17} />

                      <span className="ml-3 text-[13.5px] font-medium">
                        {item.name}
                      </span>
                    </Link>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* ====================================== */}
      {/* THEME TOGGLE */}
      {/* ====================================== */}

      <div
        className="px-3 pb-3"
        style={{
          borderTop: `1px solid ${colors.borderMid}`,
        }}
      >
        <button
          onClick={toggle}
          className="w-full flex items-center justify-between rounded-xl px-4 py-3 mt-3"
          style={{
            background: colors.accentIconBg,
            color: colors.textPrimary,
          }}
        >
          <div className="flex items-center gap-3">
            {isDark ? <Sun size={16} /> : <Moon size={16} />}

            <span className="text-[13px]">
              {isDark ? "Light Mode" : "Dark Mode"}
            </span>
          </div>
        </button>
      </div>

      {/* ====================================== */}
      {/* USER PROFILE */}
      {/* ====================================== */}

      <div
        className="p-3"
        style={{
          borderTop: `1px solid ${colors.borderMid}`,
        }}
      >
        <div
          className="rounded-xl p-3"
          style={{
            background: colors.userCardBg,
          }}
        >
          <div className="flex items-center gap-3">
            <div
              className="w-10 h-10 rounded-full flex items-center justify-center font-bold"
              style={{
                background: colors.avatarBg,
                color: colors.avatarColor,
              }}
            >
              {initials}
            </div>

            <div>
              <p
                className="text-sm font-semibold"
                style={{
                  color: colors.textPrimary,
                }}
              >
                {userName}
              </p>

              <p
                className="text-xs"
                style={{
                  color: colors.textMuted,
                }}
              >
                {displayRole}
              </p>
            </div>
          </div>

          <button
            onClick={handleLogout}
            className="w-full mt-4 py-2 rounded-lg text-sm"
            style={{
              background: colors.accentIconBg,
              color: colors.accentPrimary,
            }}
          >
            Logout
          </button>
        </div>
      </div>
    </aside>
  );
}

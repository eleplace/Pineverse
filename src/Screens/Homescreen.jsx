import { useEffect, useState, useMemo } from "react";
import {
  Users,
  ShieldCheck,
  ShieldOff,
  CreditCard,
  XCircle,
  Briefcase,
  Gavel,
  TrendingUp,
  Search,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useTheme } from "../context/ThemeContext";
import { BASE_URL as API_BASE_URL, BASE_URL2 } from "../api/config";

const BASE_URL = "https://pineapplebyele.com/";

// New cache key to avoid using old cached vendor data.
const CACHE_KEY = "dashboard_vendors_v2";
const CACHE_TTL = 2 * 60 * 1000;

// ─── Date helpers: DATE ONLY, ignore time ─────────────────────────────────────

function kycValue(value) {
  if (value == null || String(value).trim() === "") return -1;
  return Number(value);
}

function getLocalDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

// Extract YYYY-MM-DD directly from the API value.
// Example: "2026-12-14 16:00:00" becomes "2026-12-14".
function getVendorCreatedDate(item) {
  const value = item?.partner?.create_date ?? item?.create_date;

  if (!value) return null;

  const match = String(value)
    .trim()
    .match(/^(\d{4}-\d{2}-\d{2})/);

  if (match) return match[1];

  const parsed = new Date(value);

  if (Number.isNaN(parsed.getTime())) return null;

  return getLocalDateString(parsed);
}

// Used only for displaying the Created At column.
function getVendorCreatedAt(item) {
  const value = item?.partner?.create_date ?? item?.create_date;

  if (!value) return null;

  const date = new Date(String(value).trim().replace(" ", "T"));

  return Number.isNaN(date.getTime()) ? null : date;
}

// ─── Cache helpers ────────────────────────────────────────────────────────────

function readCache() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);

    if (!raw) return null;

    const { ts, data } = JSON.parse(raw);

    if (Date.now() - ts > CACHE_TTL) return null;

    return data;
  } catch {
    return null;
  }
}

function writeCache(data) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ ts: Date.now(), data }));
  } catch {
    // Ignore storage errors.
  }
}

// ─── Concurrency limiter ──────────────────────────────────────────────────────

async function limitConcurrency(tasks, limit = 8) {
  const results = new Array(tasks.length);
  let index = 0;

  async function worker() {
    while (index < tasks.length) {
      const i = index++;

      try {
        results[i] = await tasks[i]();
      } catch {
        results[i] = null;
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(limit, tasks.length) }, worker),
  );

  return results;
}

// ─── Stat Card ────────────────────────────────────────────────────────────────

function StatCard({
  title,
  count,
  growth,
  icon: Icon,
  accentColor,
  loading,
  onClick,
}) {
  const { colors } = useTheme();

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Open ${title} results`}
      className="relative rounded-2xl p-5 overflow-hidden transition-all duration-200 text-left w-full"
      style={{
        background: colors.cardBg,
        border: `1px solid ${colors.borderSubtle}`,
        cursor: onClick ? "pointer" : "default",
        color: "inherit",
        fontFamily: "inherit",
        transition: "background 0.25s ease, border-color 0.25s ease",
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.borderColor = colors.borderHover;
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.borderColor = colors.borderSubtle;
      }}
    >
      <div
        className="absolute top-0 left-0 right-0 h-[2px] rounded-t-2xl"
        style={{ background: accentColor, opacity: 0.7 }}
      />

      <div
        className="w-9 h-9 rounded-xl flex items-center justify-center mb-4"
        style={{
          background: colors.accentIconBg,
          color: accentColor,
        }}
      >
        <Icon size={17} />
      </div>

      {loading ? (
        <div
          className="h-10 w-14 rounded-lg mb-1"
          style={{
            background: colors.accentSkeletonBg2,
            animation: "pulse 1.2s ease-in-out infinite",
          }}
        />
      ) : (
        <p
          className="text-4xl font-bold tracking-tight leading-none"
          style={{ color: colors.textPrimary }}
        >
          {count ?? "—"}
        </p>
      )}

      <p
        className="mt-1 text-[11px] font-semibold uppercase tracking-wider"
        style={{
          color: colors.textMono,
          fontFamily: "monospace",
        }}
      >
        {title}
      </p>

      <div
        className="mt-4 flex items-center gap-1 text-[11px]"
        style={{
          color: accentColor,
          fontFamily: "monospace",
        }}
      >
        <TrendingUp size={12} />
        {growth}
      </div>

      <style>{`
        @keyframes pulse {
          0%,100% { opacity: .4 }
          50% { opacity: .85 }
        }
      `}</style>
    </button>
  );
}

// ─── Status Chip ──────────────────────────────────────────────────────────────

function Chip({ type }) {
  const { colors } = useTheme();

  const styles = {
    verified: {
      background: colors.chipVerifiedBg,
      color: colors.chipVerifiedColor,
      border: colors.chipVerifiedBorder,
      label: "Verified",
    },
    pending: {
      background: colors.chipPendingBg,
      color: colors.chipPendingColor,
      border: colors.chipPendingBorder,
      label: "Pending",
    },
    rejected: {
      background: colors.chipRejectedBg,
      color: colors.chipRejectedColor,
      border: colors.chipRejectedBorder,
      label: "Rejected",
    },
    paid: {
      background: colors.chipPaidBg,
      color: colors.chipPaidColor,
      border: colors.chipPaidBorder,
      label: "Paid",
    },
    unpaid: {
      background: colors.chipUnpaidBg,
      color: colors.chipUnpaidColor,
      border: colors.chipUnpaidBorder,
      label: "Unpaid",
    },
  };

  const s = styles[type] || { ...styles.unpaid, label: "Unknown" };

  return (
    <span
      className="inline-flex items-center px-3 py-1 rounded-full text-[10px] font-semibold"
      style={{ fontFamily: "monospace", ...s }}
    >
      {s.label}
    </span>
  );
}

// ─── Avatar ───────────────────────────────────────────────────────────────────

function Avatar({ name, pic }) {
  const { colors } = useTheme();
  const [imgError, setImgError] = useState(false);

  const initials = name
    ? name
        .split(" ")
        .map((w) => w[0])
        .join("")
        .slice(0, 2)
        .toUpperCase()
    : "??";

  if (pic && !imgError) {
    return (
      <img
        src={BASE_URL + pic}
        alt={name}
        onError={() => setImgError(true)}
        className="w-9 h-9 rounded-full flex-shrink-0 object-cover"
        style={{ border: colors.borderAvatar }}
      />
    );
  }

  return (
    <div
      className="w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0"
      style={{
        background: colors.avatarBg,
        color: colors.avatarColor,
        border: colors.borderAvatar,
      }}
    >
      {initials}
    </div>
  );
}

// ─── Dashboard ────────────────────────────────────────────────────────────────

export default function Dashboard() {
  const { colors } = useTheme();
  const navigate = useNavigate();

  const [vendors, setVendors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [subsDone, setSubsDone] = useState(false);

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");

  const [dateFilter, setDateFilter] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const [totalJobs, setTotalJobs] = useState(null);
  const [totalBids, setTotalBids] = useState(null);
  const [jobsLoading, setJobsLoading] = useState(true);
  const [bidsLoading, setBidsLoading] = useState(true);
  const [vendorError, setVendorError] = useState(false);

  // ─── Stat card navigation ─────────────────────────────────────────────────

  const handleStatClick = (action) => {
    if (action === "jobs") {
      navigate("/AllJobs");
      return;
    }

    if (action === "bids") {
      navigate("/AllBidsScreen");
      return;
    }

    setSearch("");
    setDateFilter("all");
    setFilter(action || "all");

    requestAnimationFrame(() => {
      document.getElementById("vendor-directory")?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    });
  };

  // ─── Fetch vendors + subscription status ─────────────────────────────────

  useEffect(() => {
    let cancelled = false;

    async function fetchVendors() {
      let vendorsOnly = [];

      try {
        const res = await fetch(`${API_BASE_URL}getuser.php`);

        if (!res.ok) {
          throw new Error(`API error: ${res.status}`);
        }

        const data = await res.json();

        // Support both API response formats:
        // 1. { data: [...] }
        // 2. [...]
        const all = Array.isArray(data)
          ? data
          : Array.isArray(data?.data)
            ? data.data
            : null;
        if (!all) throw new Error("Invalid vendor response");

        // Support both nested and flat database records.
        vendorsOnly = all
          .filter((item) => {
            const partner = item?.partner ?? item;

            return (
              String(partner?.user_role || "")
                .trim()
                .toLowerCase() === "vendor"
            );
          })
          .map((item) => {
            const partner = item?.partner ?? item;

            return {
              ...item,
              partner,
            };
          });
      } catch (err) {
        console.error("Vendor fetch failed:", err);
        if (!cancelled) {
          setVendorError(true);
          setLoading(false);
          setSubsDone(true);
        }
        return;
      }

      if (cancelled) return;

      // Show vendor data immediately.
      setVendors(
        vendorsOnly.map((vendor) => ({
          ...vendor,
          subscription_status: "loading",
        })),
      );

      setLoading(false);

      // ─── Subscription checks ─────────────────────────────────────────────

      const tasks = vendorsOnly.map((item) => async () => {
        const userId = item.partner?.user_id;

        if (!userId) {
          return {
            ...item,
            subscription_status: "unknown",
          };
        }

        try {
          const subRes = await fetch(
            `${BASE_URL2.replace(/\/$/, "")}/checkActiveSubscription/${userId}`,
          );

          if (!subRes.ok) throw new Error(`Subscription API: ${subRes.status}`);
          const subData = await subRes.json();
          if (typeof subData?.hasActiveSubscription !== "boolean")
            throw new Error("Invalid subscription response");

          return {
            ...item,
            subscription_status: subData?.hasActiveSubscription
              ? "paid"
              : "unpaid",
            subscription_data: subData,
          };
        } catch {
          return {
            ...item,
            subscription_status: "unknown",
          };
        }
      });

      const withSubs = await limitConcurrency(tasks, 8);

      if (!cancelled) {
        const validVendors = withSubs.filter(Boolean);

        setVendors(validVendors);
        setSubsDone(true);
      }
    }

    fetchVendors();

    return () => {
      cancelled = true;
    };
  }, []);

  // Independent job and bid counts.
  useEffect(() => {
    const controller = new AbortController();
    const base = BASE_URL2.replace(/\/$/, "");
    async function loadCount(path, field, setter, setBusy) {
      try {
        const res = await fetch(`${base}/${path}`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        const raw = data[field];
        if (
          data.success === false ||
          raw == null ||
          raw === "" ||
          !Number.isSafeInteger(Number(raw)) ||
          Number(raw) < 0
        )
          throw new Error("Invalid count");
        if (!controller.signal.aborted) setter(Number(raw));
      } catch (error) {
        if (!controller.signal.aborted) {
          console.error(path, error);
          setter(null);
        }
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    }
    loadCount(
      "getLocations?page=1&limit=1",
      "total",
      setTotalJobs,
      setJobsLoading,
    );
    loadCount("getAllBidsForCRM", "count", setTotalBids, setBidsLoading);
    return () => controller.abort();
  }, []);

  // ─── Computed stats ───────────────────────────────────────────────────────

  const stats = useMemo(() => {
    const kycVerified = vendors.filter(
      (v) => kycValue(v.partner?.kycstatus) === 1,
    ).length;

    const kycPending = vendors.filter(
      (v) => kycValue(v.partner?.kycstatus) === 0,
    ).length;

    const kycRejected = vendors.filter(
      (v) => kycValue(v.partner?.kycstatus) === 2,
    ).length;

    const paid = vendors.filter((v) => v.subscription_status === "paid").length;

    const unpaid = vendors.filter(
      (v) => v.subscription_status === "unpaid",
    ).length;

    return [
      {
        title: "Total Vendors",
        action: "all",
        count: vendorError ? null : vendors.length,
        growth: vendorError
          ? "Unable to load"
          : `+${vendors.filter((v) => getVendorCreatedDate(v)?.slice(0, 7) === getLocalDateString().slice(0, 7)).length} joined this month`,
        icon: Users,
        accentColor: colors.accentPrimary,
      },
      {
        title: "KYC Verified",
        action: "kyc",
        count: vendorError ? null : kycVerified,
        growth: "Current status",
        icon: ShieldCheck,
        accentColor: colors.accentPrimary,
      },
      {
        title: "Pending KYC",
        action: "pending",
        count: vendorError ? null : kycPending,
        growth: "Current status",
        icon: ShieldOff,
        accentColor: colors.accentSecondary,
      },
      {
        title: "KYC Rejected",
        action: "rejected",
        count: vendorError ? null : kycRejected,
        growth: "—",
        icon: ShieldOff,
        accentColor: colors.chipRejectedColor,
      },
      {
        title: "Paid Subscriptions",
        action: "paid",
        count: vendorError ? null : paid,
        growth: `${vendors.filter((v) => v.subscription_status === "unknown").length} unknown`,
        icon: CreditCard,
        accentColor: colors.accentTertiary,
        subsLoading: !subsDone,
      },
      {
        title: "Unpaid Subscriptions",
        action: "unpaid",
        count: vendorError ? null : unpaid,
        growth: `${vendors.filter((v) => v.subscription_status === "unknown").length} unknown`,
        icon: XCircle,
        accentColor: colors.textMuted,
        subsLoading: !subsDone,
      },
      {
        title: "All Jobs",
        action: "jobs",
        count: totalJobs,
        growth: jobsLoading
          ? "Loading…"
          : totalJobs === null
            ? "Unable to load"
            : "All jobs",
        ownLoading: jobsLoading,
        icon: Briefcase,
        accentColor: colors.accentQuaternary,
      },
      {
        title: "All Bids",
        action: "bids",
        count: totalBids,
        growth: bidsLoading
          ? "Loading…"
          : totalBids === null
            ? "Unable to load"
            : "Including expired",
        ownLoading: bidsLoading,
        icon: Gavel,
        accentColor: colors.accentQuaternary,
      },
    ];
  }, [
    vendors,
    subsDone,
    totalJobs,
    totalBids,
    jobsLoading,
    bidsLoading,
    vendorError,
    colors,
  ]);

  // ─── Filtered + sorted vendors ────────────────────────────────────────────

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();

    const todayDate = getLocalDateString(new Date());
    const currentMonth = todayDate.slice(0, 7);

    // Monday is the start of the week.
    const weekStart = new Date();
    weekStart.setHours(0, 0, 0, 0);
    weekStart.setDate(weekStart.getDate() - ((weekStart.getDay() + 6) % 7));

    const weekStartDate = getLocalDateString(weekStart);

    return vendors
      .filter((item) => {
        const p = item.partner || {};

        // Search filter.
        const matchSearch =
          !q ||
          String(p.fullname || "")
            .toLowerCase()
            .includes(q) ||
          String(p.email || "")
            .toLowerCase()
            .includes(q) ||
          String(p.city || "")
            .toLowerCase()
            .includes(q) ||
          String(p.phone_number || "")
            .toLowerCase()
            .includes(q);

        // KYC / subscription filter.
        let matchFilter = true;

        switch (filter) {
          case "kyc":
            matchFilter = kycValue(p.kycstatus) === 1;
            break;

          case "pending":
            matchFilter = kycValue(p.kycstatus) === 0;
            break;

          case "rejected":
            matchFilter = kycValue(p.kycstatus) === 2;
            break;

          case "paid":
            matchFilter = item.subscription_status === "paid";
            break;

          case "unpaid":
            matchFilter = item.subscription_status === "unpaid";
            break;

          default:
            matchFilter = true;
        }

        // DATE-ONLY FILTER.
        // Time is completely ignored.
        const createdDate = getVendorCreatedDate(item);

        let matchDate = true;

        if (dateFilter !== "all") {
          if (!createdDate) {
            matchDate = false;
          } else {
            switch (dateFilter) {
              case "today":
                matchDate = createdDate === todayDate;
                break;

              case "week":
                matchDate =
                  createdDate >= weekStartDate && createdDate <= todayDate;
                break;

              case "month":
                matchDate = createdDate.slice(0, 7) === currentMonth;
                break;

              case "custom":
                matchDate =
                  (!dateFrom || createdDate >= dateFrom) &&
                  (!dateTo || createdDate <= dateTo);
                break;

              default:
                matchDate = true;
            }
          }
        }

        return matchSearch && matchFilter && matchDate;
      })
      .sort((a, b) =>
        String(a.partner?.fullname || "")
          .toLowerCase()
          .localeCompare(String(b.partner?.fullname || "").toLowerCase()),
      );
  }, [vendors, search, filter, dateFilter, dateFrom, dateTo]);

  // ─── Filter buttons ───────────────────────────────────────────────────────

  const filterButtons = [
    { key: "all", label: "All" },
    { key: "kyc", label: "KYC Done" },
    { key: "pending", label: "Pending KYC" },
    { key: "rejected", label: "KYC Rejected" },
    { key: "paid", label: "Paid" },
    { key: "unpaid", label: "Unpaid" },
  ];

  const dateOptions = [
    { key: "all", label: "Any time" },
    { key: "today", label: "Today" },
    { key: "week", label: "This week" },
    { key: "month", label: "This month" },
    { key: "custom", label: "From / to" },
  ];

  // ─── Render ───────────────────────────────────────────────────────────────

  return (
    <div
      className="flex min-h-screen"
      style={{
        background: colors.pageBg,
        transition: "background 0.25s ease",
      }}
    >
      <main className="flex-1 overflow-y-auto px-8 py-7">
        {/* Page Header */}
        <div className="mb-8">
          <h1
            className="text-3xl font-bold tracking-tight"
            style={{
              color: colors.textPrimary,
              letterSpacing: "-1px",
            }}
          >
            Dashboard
          </h1>

          <p
            className="mt-1 text-sm"
            style={{
              color: colors.textMuted,
              fontFamily: "monospace",
            }}
          >
            {new Date().toLocaleDateString("en-IN", {
              weekday: "long",
              year: "numeric",
              month: "long",
              day: "numeric",
            })}
          </p>
        </div>

        {/* Stat Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-4 mb-10">
          {stats.map((s) => (
            <StatCard
              key={s.title}
              {...s}
              loading={s.ownLoading ?? (loading || s.subsLoading)}
              onClick={() => handleStatClick(s.action)}
            />
          ))}
        </div>

        {/* Vendor Table */}
        <div
          id="vendor-directory"
          className="rounded-2xl overflow-hidden"
          style={{
            background: colors.cardBg,
            border: `1px solid ${colors.borderSubtle}`,
            transition: "background 0.25s ease",
          }}
        >
          {/* Table Header */}
          <div
            className="flex items-center justify-between px-6 py-4"
            style={{
              borderBottom: `1px solid ${colors.borderMid}`,
            }}
          >
            <div>
              <h2
                className="text-base font-bold"
                style={{
                  color: colors.textPrimary,
                  letterSpacing: "-0.3px",
                }}
              >
                Vendor Directory
              </h2>

              <p
                className="text-xs mt-0.5"
                style={{
                  color: colors.textFaint,
                  fontFamily: "monospace",
                }}
              >
                {loading
                  ? "Loading…"
                  : `${filtered.length} vendor${filtered.length !== 1 ? "s" : ""}${!subsDone ? " · checking subscriptions…" : ""}`}
              </p>
            </div>

            {/* Search */}
            <div
              className="flex items-center gap-2 rounded-xl px-3 py-2"
              style={{
                background: colors.inputBg,
                border: `1px solid ${colors.borderInput}`,
              }}
            >
              <Search size={13} style={{ color: colors.textMuted }} />

              <input
                type="text"
                placeholder="Search vendors…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="bg-transparent border-none outline-none text-xs w-44"
                style={{
                  color: colors.textPrimary,
                  fontFamily: "monospace",
                }}
              />
            </div>
          </div>

          {/* KYC / Subscription Filters */}
          <div
            className="flex flex-wrap items-center gap-2 px-6 py-3"
            style={{
              borderBottom: `1px solid ${colors.borderFaint}`,
            }}
          >
            {filterButtons.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setFilter(f.key)}
                className="px-3 py-1 rounded-full text-[11px] font-semibold transition-all duration-150"
                style={
                  filter === f.key
                    ? {
                        background: colors.accentNavActive,
                        color: colors.accentPrimary,
                        border: `1px solid ${colors.borderHover}`,
                        fontFamily: "monospace",
                      }
                    : {
                        background: "transparent",
                        color: colors.textMuted,
                        border: `1px solid ${colors.borderSubtle}`,
                        fontFamily: "monospace",
                        cursor: "pointer",
                      }
                }
              >
                {f.label}
              </button>
            ))}
          </div>

          {/* Registration Date Filters */}
          <div
            className="flex flex-wrap items-center gap-2 px-6 py-3"
            style={{
              borderBottom: `1px solid ${colors.borderFaint}`,
            }}
          >
            <span
              className="mr-1 text-[10px] font-semibold uppercase tracking-wider"
              style={{
                color: colors.textFaint,
                fontFamily: "monospace",
              }}
            >
              Joined
            </span>

            {dateOptions.map((option) => (
              <button
                key={option.key}
                type="button"
                onClick={() => setDateFilter(option.key)}
                className="rounded-full px-3 py-1 text-[11px] font-semibold"
                style={{
                  background:
                    dateFilter === option.key
                      ? colors.accentNavActive
                      : "transparent",
                  color:
                    dateFilter === option.key
                      ? colors.accentPrimary
                      : colors.textMuted,
                  border: `1px solid ${
                    dateFilter === option.key
                      ? colors.borderHover
                      : colors.borderSubtle
                  }`,
                  fontFamily: "monospace",
                  cursor: "pointer",
                }}
              >
                {option.label}
              </button>
            ))}

            {dateFilter === "custom" && (
              <div className="flex flex-wrap items-center gap-2">
                <label
                  className="text-[10px]"
                  style={{ color: colors.textMuted }}
                >
                  From{" "}
                  <input
                    type="date"
                    value={dateFrom}
                    onChange={(e) => setDateFrom(e.target.value)}
                    className="rounded-lg px-2 py-1 text-xs"
                    style={{
                      background: colors.inputBg,
                      color: colors.textPrimary,
                      border: `1px solid ${colors.borderInput}`,
                    }}
                  />
                </label>

                <label
                  className="text-[10px]"
                  style={{ color: colors.textMuted }}
                >
                  To{" "}
                  <input
                    type="date"
                    value={dateTo}
                    onChange={(e) => setDateTo(e.target.value)}
                    className="rounded-lg px-2 py-1 text-xs"
                    style={{
                      background: colors.inputBg,
                      color: colors.textPrimary,
                      border: `1px solid ${colors.borderInput}`,
                    }}
                  />
                </label>
              </div>
            )}
          </div>

          {/* Table */}
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  {[
                    "Vendor",
                    "Created At",
                    "Business name",
                    "Location",
                    "Phone",
                    "KYC Status",
                    "Subscription",
                  ].map((h) => (
                    <th
                      key={h}
                      className="text-left px-6 py-3 text-[10px] font-semibold uppercase tracking-widest"
                      style={{
                        color: colors.textFaint,
                        fontFamily: "monospace",
                        borderBottom: `1px solid ${colors.borderRow}`,
                      }}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody>
                {loading ? (
                  Array.from({ length: 6 }).map((_, i) => (
                    <tr key={i}>
                      {Array.from({ length: 7 }).map((_, j) => (
                        <td key={j} className="px-6 py-4">
                          <div
                            className="h-6 rounded-lg"
                            style={{
                              background: colors.accentSkeletonBg,
                              width:
                                j === 0 ? "140px" : j === 5 ? "60px" : "80px",
                              animation: `pulse 1.2s ease-in-out ${i * 0.08}s infinite`,
                            }}
                          />
                        </td>
                      ))}
                    </tr>
                  ))
                ) : filtered.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-16 text-center">
                      <p
                        style={{
                          color: colors.textVeryFaint,
                          fontFamily: "monospace",
                          fontSize: 13,
                        }}
                      >
                        {vendorError
                          ? "Unable to load vendors"
                          : "No vendors found"}
                      </p>
                    </td>
                  </tr>
                ) : (
                  filtered.map((item, index) => {
                    const p = item.partner || {};
                    const createdAt = getVendorCreatedAt(item);
                    const createdDate = getVendorCreatedDate(item);

                    // New badge: compare dates only.
                    const todayDate = getLocalDateString();
                    const cutoffDate = new Date();
                    cutoffDate.setDate(cutoffDate.getDate() - 6);

                    const cutoffDateString = getLocalDateString(cutoffDate);

                    const isNewVendor =
                      !!createdDate &&
                      createdDate >= cutoffDateString &&
                      createdDate <= todayDate;

                    const kycStatus = kycValue(p.kycstatus);

                    const kycType =
                      kycStatus === 1
                        ? "verified"
                        : kycStatus === 2
                          ? "rejected"
                          : kycStatus === 0
                            ? "pending"
                            : "unknown";

                    return (
                      <tr
                        key={p.user_id || index}
                        onClick={() => navigate(`/Vendor/${p.user_id}`)}
                        className="transition-colors duration-100"
                        style={{
                          borderBottom: `1px solid ${colors.borderRow}`,
                          cursor: "pointer",
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.background = colors.rowHoverBg;
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.background = "transparent";
                        }}
                      >
                        {/* Vendor */}
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-3">
                            <Avatar name={p.fullname} pic={p.profilepic} />

                            <div>
                              <p
                                className="text-sm font-semibold"
                                style={{ color: colors.textPrimary }}
                              >
                                {p.fullname || "—"}
                              </p>

                              <div className="flex flex-wrap items-center gap-2 mt-0.5">
                                <p
                                  className="text-xs"
                                  style={{
                                    color: colors.textMono,
                                    fontFamily: "monospace",
                                  }}
                                >
                                  {p.email || "—"}
                                </p>

                                {isNewVendor && (
                                  <span
                                    className="rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide"
                                    style={{
                                      background: colors.accentBadgeBg,
                                      color: colors.accentPrimary,
                                      border: `1px solid ${colors.borderHover}`,
                                      fontFamily: "monospace",
                                    }}
                                  >
                                    New
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* Created At */}
                        <td className="px-6 py-4 whitespace-nowrap">
                          <span
                            className="text-xs"
                            style={{
                              color: colors.textMono,
                              fontFamily: "monospace",
                            }}
                          >
                            {createdAt
                              ? createdAt.toLocaleString("en-IN", {
                                  dateStyle: "medium",
                                  timeStyle: "short",
                                })
                              : "—"}
                          </span>
                        </td>

                        {/* Business Name */}
                        <td className="px-6 py-4">
                          <span
                            className="text-sm"
                            style={{ color: colors.textSecondary }}
                          >
                            {p.businessname || "—"}
                          </span>
                        </td>

                        {/* Location */}
                        <td className="px-6 py-4">
                          <span
                            className="text-sm"
                            style={{ color: colors.textSecondary }}
                          >
                            {[p.city, p.state].filter(Boolean).join(", ") ||
                              "—"}
                          </span>
                        </td>

                        {/* Phone */}
                        <td className="px-6 py-4">
                          <span
                            className="text-xs"
                            style={{
                              color: colors.textPhone,
                              fontFamily: "monospace",
                            }}
                          >
                            {p.phone_number || "—"}
                          </span>
                        </td>

                        {/* KYC */}
                        <td className="px-6 py-4">
                          <Chip type={kycType} />
                        </td>

                        {/* Subscription */}
                        <td className="px-6 py-4">
                          {item.subscription_status === "loading" ? (
                            <div
                              className="h-6 w-14 rounded-full"
                              style={{
                                background: colors.accentSkeletonBg,
                                animation: "pulse 1.2s ease-in-out infinite",
                              }}
                            />
                          ) : (
                            <Chip type={item.subscription_status} />
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </main>
    </div>
  );
}

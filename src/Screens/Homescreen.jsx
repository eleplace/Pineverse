import {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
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
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  X,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useTheme } from "../context/ThemeContext";
import { BASE_URL as API_BASE_URL, BASE_URL2 } from "../api/config";

const BASE_URL = "https://pineapplebyele.com/";

const CACHE_KEY = "dashboard_state_v3";
const CACHE_TTL = 2 * 60 * 1000;
const STALE_REVALIDATE_MS = 30 * 1000;
const SUBSCRIPTION_CONCURRENCY = 16;
const VENDORS_PER_PAGE = 20;

const HEADER_DATE_FORMATTER = new Intl.DateTimeFormat("en-IN", {
  weekday: "long",
  year: "numeric",
  month: "long",
  day: "numeric",
});
const CREATED_AT_FORMATTER = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
});

let dashboardMemoryCache = null;

function getAuthTokenKey() {
  try {
    return localStorage.getItem("token") || "";
  } catch {
    return "";
  }
}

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

function prepareVendorRecord(item, fallbackIndex = 0, todayDate, cutoffDate) {
  const p = item?.partner ?? item ?? {};
  const createdAt = getVendorCreatedAt(item);
  const createdDate = getVendorCreatedDate(item);
  const kycStatus = kycValue(p.kycstatus);
  const kycType =
    kycStatus === 1
      ? "verified"
      : kycStatus === 2
        ? "rejected"
        : kycStatus === 0
          ? "pending"
          : "unknown";
  const fullname = String(p.fullname || "").trim();
  const email = String(p.email || "").trim();
  const city = String(p.city || "").trim();
  const state = String(p.state || "").trim();
  const phone = String(p.phone_number || "").trim();

  return {
    ...item,
    partner: p,
    _key: p.user_id ? String(p.user_id) : `vendor-${fallbackIndex}`,
    _fullname: fullname,
    _sortName: fullname.toLowerCase(),
    _email: email,
    _businessName: String(p.businessname || "").trim(),
    _locationText: [city, state].filter(Boolean).join(", "),
    _phone: phone,
    _createdDate: createdDate,
    _createdAtText: createdAt ? CREATED_AT_FORMATTER.format(createdAt) : "—",
    _kycStatus: kycStatus,
    _kycType: kycType,
    _isNewVendor:
      Boolean(createdDate) &&
      createdDate >= cutoffDate &&
      createdDate <= todayDate,
    _searchText: [fullname, email, city, phone]
      .filter(Boolean)
      .join(" ")
      .toLowerCase(),
  };
}

function buildPreparedVendors(list) {
  const todayDate = getLocalDateString(new Date());
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 6);
  const cutoffDate = getLocalDateString(cutoff);
  return list.map((item, index) =>
    prepareVendorRecord(item, index, todayDate, cutoffDate),
  );
}

// ─── Cache helpers ────────────────────────────────────────────────────────────

function readDashboardCache() {
  const tokenKey = getAuthTokenKey();
  const now = Date.now();
  if (
    dashboardMemoryCache &&
    dashboardMemoryCache.tokenKey === tokenKey &&
    now - dashboardMemoryCache.ts <= CACHE_TTL
  ) {
    return {
      vendors: dashboardMemoryCache.vendors,
      totalJobs: dashboardMemoryCache.totalJobs,
      totalBids: dashboardMemoryCache.totalBids,
      subsDone: dashboardMemoryCache.subsDone,
      shouldRevalidate: now - dashboardMemoryCache.ts > STALE_REVALIDATE_MS,
    };
  }
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      parsed.tokenKey !== tokenKey ||
      !Array.isArray(parsed.vendors) ||
      typeof parsed.ts !== "number" ||
      !Number.isFinite(parsed.ts) ||
      now < parsed.ts ||
      now - parsed.ts > CACHE_TTL
    ) {
      return null;
    }
    const vendors = buildPreparedVendors(parsed.vendors);
    const subsDone = Boolean(parsed.subsDone);
    const totalJobs =
      typeof parsed.totalJobs === "number" ? parsed.totalJobs : null;
    const totalBids =
      typeof parsed.totalBids === "number" ? parsed.totalBids : null;
    dashboardMemoryCache = {
      tokenKey,
      ts: parsed.ts,
      vendors,
      totalJobs,
      totalBids,
      subsDone,
    };
    return {
      vendors,
      totalJobs,
      totalBids,
      subsDone,
      shouldRevalidate: true,
    };
  } catch {
    return null;
  }
}

function writeDashboardCache({ vendors, totalJobs, totalBids, subsDone }) {
  const tokenKey = getAuthTokenKey();
  const ts = Date.now();
  dashboardMemoryCache = {
    tokenKey,
    ts,
    vendors,
    totalJobs,
    totalBids,
    subsDone,
  };
  try {
    const minimalVendors = vendors.map((item) => ({
      partner: item.partner,
      create_date: item.create_date,
      subscription_status: item.subscription_status,
    }));
    localStorage.setItem(
      CACHE_KEY,
      JSON.stringify({
        tokenKey,
        ts,
        vendors: minimalVendors,
        totalJobs,
        totalBids,
        subsDone,
      }),
    );
  } catch {
    // Ignore storage quota or serialization errors.
  }
}

function getPaginationItems(currentPage, totalPages) {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }
  if (currentPage <= 3) {
    return [1, 2, 3, 4, "ellipsis-right", totalPages];
  }
  if (currentPage >= totalPages - 2) {
    return [
      1,
      "ellipsis-left",
      totalPages - 3,
      totalPages - 2,
      totalPages - 1,
      totalPages,
    ];
  }
  return [
    1,
    "ellipsis-left",
    currentPage - 1,
    currentPage,
    currentPage + 1,
    "ellipsis-right",
    totalPages,
  ];
}

// ─── Concurrency limiter ──────────────────────────────────────────────────────

async function limitConcurrency(tasks, limit = SUBSCRIPTION_CONCURRENCY) {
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

const StatCard = memo(function StatCard({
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
          style={{ color: colors.textPrimary, fontVariantNumeric: "tabular-nums" }}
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
    </button>
  );
});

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
        loading="lazy"
        decoding="async"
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

const VendorRow = memo(function VendorRow({ item, colors, onOpen }) {
  const p = item.partner || {};
  return (
    <tr
      onClick={() => onOpen(p.user_id)}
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
          <Avatar name={item._fullname} pic={p.profilepic} />

          <div>
            <p
              className="text-sm font-semibold"
              style={{ color: colors.textPrimary }}
            >
              {item._fullname || "—"}
            </p>

            <div className="flex flex-wrap items-center gap-2 mt-0.5">
              <p
                className="text-xs"
                style={{
                  color: colors.textMono,
                  fontFamily: "monospace",
                }}
              >
                {item._email || "—"}
              </p>

              {item._isNewVendor && (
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
          {item._createdAtText}
        </span>
      </td>

      {/* Business Name */}
      <td className="px-6 py-4">
        <span className="text-sm" style={{ color: colors.textSecondary }}>
          {item._businessName || "—"}
        </span>
      </td>

      {/* Location */}
      <td className="px-6 py-4">
        <span className="text-sm" style={{ color: colors.textSecondary }}>
          {item._locationText || "—"}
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
          {item._phone || "—"}
        </span>
      </td>

      {/* KYC */}
      <td className="px-6 py-4">
        <Chip type={item._kycType} />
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
});

async function fetchCountEndpoint(base, path, field, signal) {
  const res = await fetch(`${base}/${path}`, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  const raw = data?.[field];
  if (
    data?.success === false ||
    raw == null ||
    raw === "" ||
    !Number.isSafeInteger(Number(raw)) ||
    Number(raw) < 0
  ) {
    throw new Error("Invalid count");
  }
  return Number(raw);
}

async function loadDashboardData({
  signal,
  silent = false,
  isCurrent,
  onState,
}) {
  const base2 = BASE_URL2.replace(/\/$/, "");
  let resolvedJobs = null;
  let resolvedBids = null;
  let resolvedVendors = [];
  let resolvedSubsDone = false;

  const syncCache = () => {
    if (resolvedVendors.length > 0 && resolvedSubsDone) {
      writeDashboardCache({
        vendors: resolvedVendors,
        totalJobs: resolvedJobs,
        totalBids: resolvedBids,
        subsDone: true,
      });
    }
  };

  // Start independent counts in parallel with vendor list.
  const jobsPromise = fetchCountEndpoint(
    base2,
    "getLocations?page=1&limit=1",
    "total",
    signal,
  )
    .then((count) => {
      if (!isCurrent()) return;
      resolvedJobs = count;
      onState({ totalJobs: count, jobsLoading: false });
    })
    .catch((err) => {
      if (isCurrent() && err?.name !== "AbortError") {
        onState({ totalJobs: null, jobsLoading: false });
      }
    });

  const bidsPromise = fetchCountEndpoint(base2, "getAllBidsForCRM", "count", signal)
    .then((count) => {
      if (!isCurrent()) return;
      resolvedBids = count;
      onState({ totalBids: count, bidsLoading: false });
    })
    .catch((err) => {
      if (isCurrent() && err?.name !== "AbortError") {
        onState({ totalBids: null, bidsLoading: false });
      }
    });

  const vendorsPromise = (async () => {
    let vendorsOnly;
    try {
      const res = await fetch(`${API_BASE_URL}getuser.php`, { signal });
      if (!res.ok) throw new Error(`API error: ${res.status}`);
      const data = await res.json();
      const all = Array.isArray(data)
        ? data
        : Array.isArray(data?.data)
          ? data.data
          : null;
      if (!all) throw new Error("Invalid vendor response");

      vendorsOnly = buildPreparedVendors(
        all
          .filter((item) => {
            const partner = item?.partner ?? item;
            return (
              String(partner?.user_role || "")
                .trim()
                .toLowerCase() === "vendor"
            );
          })
          .map((item) => ({ ...item, partner: item?.partner ?? item })),
      );
    } catch (err) {
      if (isCurrent() && err?.name !== "AbortError") {
        console.error("Vendor fetch failed:", err);
        onState({
          ...(!silent ? { vendorError: true } : {}),
          loading: false,
          subsDone: true,
        });
      }
      return;
    }

    if (!isCurrent()) return;

    if (!silent) {
      onState({
        vendors: vendorsOnly.map((vendor) => ({
          ...vendor,
          subscription_status: "loading",
        })),
        vendorError: false,
        loading: false,
      });
    }

    const tasks = vendorsOnly.map((item) => async () => {
      const userId = item.partner?.user_id;
      if (!userId) {
        return { ...item, subscription_status: "unknown" };
      }
      try {
        const subRes = await fetch(
          `${base2}/checkActiveSubscription/${userId}`,
          { signal },
        );
        if (!subRes.ok) throw new Error(`Subscription API: ${subRes.status}`);
        const subData = await subRes.json();
        if (typeof subData?.hasActiveSubscription !== "boolean") {
          throw new Error("Invalid subscription response");
        }
        return {
          ...item,
          subscription_status: subData.hasActiveSubscription
            ? "paid"
            : "unpaid",
          subscription_data: subData,
        };
      } catch {
        return { ...item, subscription_status: "unknown" };
      }
    });

    const withSubs = await limitConcurrency(tasks, SUBSCRIPTION_CONCURRENCY);
    if (!isCurrent()) return;

    resolvedVendors = withSubs.filter(Boolean);
    resolvedSubsDone = true;
    onState({
      vendors: resolvedVendors,
      vendorError: false,
      loading: false,
      subsDone: true,
    });
  })();

  await Promise.allSettled([jobsPromise, bidsPromise, vendorsPromise]);
  if (isCurrent()) {
    syncCache();
    onState({ refreshing: false });
  }
}

// ─── Dashboard ────────────────────────────────────────────────────────────────

export default function Dashboard() {
  const { colors } = useTheme();
  const navigate = useNavigate();

  const [initialCache] = useState(() => readDashboardCache());
  const [vendors, setVendors] = useState(() => initialCache?.vendors ?? []);
  const [loading, setLoading] = useState(() => !initialCache);
  const [refreshing, setRefreshing] = useState(() =>
    Boolean(initialCache?.shouldRevalidate),
  );
  const [subsDone, setSubsDone] = useState(() =>
    Boolean(initialCache?.subsDone),
  );

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");

  const [dateFilter, setDateFilter] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [page, setPage] = useState(1);

  const [totalJobs, setTotalJobs] = useState(
    () => initialCache?.totalJobs ?? null,
  );
  const [totalBids, setTotalBids] = useState(
    () => initialCache?.totalBids ?? null,
  );
  const [jobsLoading, setJobsLoading] = useState(
    () => initialCache?.totalJobs == null,
  );
  const [bidsLoading, setBidsLoading] = useState(
    () => initialCache?.totalBids == null,
  );
  const [vendorError, setVendorError] = useState(false);

  const abortRef = useRef(null);
  const deferredSearch = useDeferredValue(search);

  const applyDashboardPatch = useCallback((patch) => {
    if ("vendors" in patch) setVendors(patch.vendors);
    if ("loading" in patch) setLoading(patch.loading);
    if ("refreshing" in patch) setRefreshing(patch.refreshing);
    if ("subsDone" in patch) setSubsDone(patch.subsDone);
    if ("totalJobs" in patch) setTotalJobs(patch.totalJobs);
    if ("totalBids" in patch) setTotalBids(patch.totalBids);
    if ("jobsLoading" in patch) setJobsLoading(patch.jobsLoading);
    if ("bidsLoading" in patch) setBidsLoading(patch.bidsLoading);
    if ("vendorError" in patch) setVendorError(patch.vendorError);
  }, []);

  const startDashboardFetch = useCallback(
    (silent = false) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const { signal } = controller;
      loadDashboardData({
        signal,
        silent,
        isCurrent: () => !signal.aborted && abortRef.current === controller,
        onState: applyDashboardPatch,
      });
    },
    [applyDashboardPatch],
  );

  const handleRefresh = useCallback(() => {
    const hasVendors = vendors.length > 0;
    setRefreshing(true);
    setVendorError(false);
    if (!hasVendors) {
      setLoading(true);
      setSubsDone(false);
      setJobsLoading(true);
      setBidsLoading(true);
    }
    startDashboardFetch(hasVendors);
  }, [vendors.length, startDashboardFetch]);

  useEffect(() => {
    if (initialCache && !initialCache.shouldRevalidate) {
      return () => abortRef.current?.abort();
    }
    startDashboardFetch(Boolean(initialCache));
    return () => abortRef.current?.abort();
  }, [initialCache, startDashboardFetch]);

  // ─── Stat card navigation ─────────────────────────────────────────────────

  const handleStatClick = useCallback(
    (action) => {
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
      setPage(1);

      requestAnimationFrame(() => {
        document.getElementById("vendor-directory")?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      });
    },
    [navigate],
  );

  // ─── Computed stats ───────────────────────────────────────────────────────

  const stats = useMemo(() => {
    let kycVerified = 0;
    let kycPending = 0;
    let kycRejected = 0;
    let paid = 0;
    let unpaid = 0;
    let unknownSubs = 0;
    let joinedThisMonth = 0;
    const currentMonth = getLocalDateString().slice(0, 7);

    for (const v of vendors) {
      if (v._kycStatus === 1) kycVerified++;
      else if (v._kycStatus === 0) kycPending++;
      else if (v._kycStatus === 2) kycRejected++;

      if (v.subscription_status === "paid") paid++;
      else if (v.subscription_status === "unpaid") unpaid++;
      else if (v.subscription_status === "unknown") unknownSubs++;

      if (v._createdDate?.slice(0, 7) === currentMonth) joinedThisMonth++;
    }

    return [
      {
        title: "Total Vendors",
        action: "all",
        count: vendorError ? null : vendors.length,
        growth: vendorError
          ? "Unable to load"
          : `+${joinedThisMonth} joined this month`,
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
        growth: `${unknownSubs} unknown`,
        icon: CreditCard,
        accentColor: colors.accentTertiary,
        subsLoading: !subsDone,
      },
      {
        title: "Unpaid Subscriptions",
        action: "unpaid",
        count: vendorError ? null : unpaid,
        growth: `${unknownSubs} unknown`,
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
    const q = deferredSearch.trim().toLowerCase();

    const todayDate = getLocalDateString(new Date());
    const currentMonth = todayDate.slice(0, 7);

    // Monday is the start of the week.
    const weekStart = new Date();
    weekStart.setHours(0, 0, 0, 0);
    weekStart.setDate(weekStart.getDate() - ((weekStart.getDay() + 6) % 7));

    const weekStartDate = getLocalDateString(weekStart);

    return vendors
      .filter((item) => {
        if (q && !item._searchText.includes(q)) return false;

        if (filter === "kyc" && item._kycStatus !== 1) return false;
        if (filter === "pending" && item._kycStatus !== 0) return false;
        if (filter === "rejected" && item._kycStatus !== 2) return false;
        if (filter === "paid" && item.subscription_status !== "paid")
          return false;
        if (filter === "unpaid" && item.subscription_status !== "unpaid")
          return false;

        if (dateFilter !== "all") {
          const createdDate = item._createdDate;
          if (!createdDate) return false;
          if (dateFilter === "today" && createdDate !== todayDate) return false;
          if (
            dateFilter === "week" &&
            (createdDate < weekStartDate || createdDate > todayDate)
          )
            return false;
          if (
            dateFilter === "month" &&
            createdDate.slice(0, 7) !== currentMonth
          )
            return false;
          if (
            dateFilter === "custom" &&
            ((dateFrom && createdDate < dateFrom) ||
              (dateTo && createdDate > dateTo))
          )
            return false;
        }

        return true;
      })
      .sort((a, b) => a._sortName.localeCompare(b._sortName));
  }, [vendors, deferredSearch, filter, dateFilter, dateFrom, dateTo]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / VENDORS_PER_PAGE));
  const currentPage = Math.min(page, totalPages);
  const startIndex = (currentPage - 1) * VENDORS_PER_PAGE;
  const visibleVendors = useMemo(
    () => filtered.slice(startIndex, startIndex + VENDORS_PER_PAGE),
    [filtered, startIndex],
  );
  const paginationItems = useMemo(
    () => getPaginationItems(currentPage, totalPages),
    [currentPage, totalPages],
  );

  const handleOpenVendor = useCallback(
    (userId) => navigate(`/Vendor/${userId}`),
    [navigate],
  );

  const changePage = useCallback(
    (nextPage) => {
      setPage(Math.max(1, Math.min(nextPage, totalPages)));
    },
    [totalPages],
  );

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
      <style>{`
        @keyframes pulse { 0%,100% { opacity: .4 } 50% { opacity: .85 } }
        @keyframes dashSpin { to { transform: rotate(360deg) } }
      `}</style>
      <main className="flex-1 overflow-y-auto px-8 py-7">
        {/* Page Header */}
        <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
          <div>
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
              {HEADER_DATE_FORMATTER.format(new Date())}
            </p>
          </div>

          <button
            type="button"
            onClick={handleRefresh}
            disabled={loading || refreshing}
            className="inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold cursor-pointer"
            style={{
              background: colors.accentIconBg,
              color: colors.accentPrimary,
              border: `1px solid ${colors.borderInput}`,
              opacity: loading || refreshing ? 0.55 : 1,
            }}
          >
            <RefreshCw
              size={13}
              style={{
                animation: refreshing
                  ? "dashSpin 0.8s linear infinite"
                  : "none",
              }}
            />
            {refreshing ? "Refreshing…" : "Refresh"}
          </button>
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
            className="flex flex-wrap items-center justify-between gap-3 px-6 py-4"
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
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                className="bg-transparent border-none outline-none text-xs w-44"
                style={{
                  color: colors.textPrimary,
                  fontFamily: "monospace",
                }}
              />

              {search && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch("");
                    setPage(1);
                  }}
                  aria-label="Clear search"
                  style={{
                    background: "transparent",
                    border: "none",
                    color: colors.textMuted,
                    cursor: "pointer",
                    display: "flex",
                    padding: 0,
                  }}
                >
                  <X size={13} />
                </button>
              )}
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
                onClick={() => {
                  setFilter(f.key);
                  setPage(1);
                }}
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
                onClick={() => {
                  setDateFilter(option.key);
                  setPage(1);
                }}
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
                    onChange={(e) => {
                      setDateFrom(e.target.value);
                      setPage(1);
                    }}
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
                    onChange={(e) => {
                      setDateTo(e.target.value);
                      setPage(1);
                    }}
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
                  visibleVendors.map((item) => (
                    <VendorRow
                      key={item._key}
                      item={item}
                      colors={colors}
                      onOpen={handleOpenVendor}
                    />
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          {!loading && filtered.length > 0 && (
            <nav
              aria-label="Vendor directory pagination"
              className="flex flex-wrap items-center justify-between gap-3 px-6 py-3"
              style={{
                borderTop: `1px solid ${colors.borderMid}`,
              }}
            >
              <span
                className="text-xs"
                style={{
                  color: colors.textMuted,
                  fontFamily: "monospace",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                Showing {startIndex + 1}–
                {Math.min(startIndex + VENDORS_PER_PAGE, filtered.length)} of{" "}
                {filtered.length} vendors · Page {currentPage} of {totalPages}
              </span>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => changePage(currentPage - 1)}
                  disabled={currentPage <= 1}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold"
                  style={{
                    background: colors.accentIconBg,
                    color: colors.accentPrimary,
                    border: `1px solid ${colors.borderInput}`,
                    opacity: currentPage <= 1 ? 0.45 : 1,
                    cursor: currentPage <= 1 ? "not-allowed" : "pointer",
                  }}
                >
                  <ChevronLeft size={14} /> Previous
                </button>

                {paginationItems.map((item) =>
                  typeof item === "number" ? (
                    <button
                      key={item}
                      type="button"
                      onClick={() => changePage(item)}
                      aria-label={`Page ${item}`}
                      aria-current={item === currentPage ? "page" : undefined}
                      className="min-w-8 h-8 px-2 rounded-lg text-xs font-semibold"
                      style={{
                        background:
                          item === currentPage
                            ? colors.accentPrimary
                            : colors.accentIconBg,
                        color:
                          item === currentPage
                            ? colors.pageBg
                            : colors.accentPrimary,
                        border: `1px solid ${
                          item === currentPage
                            ? colors.accentPrimary
                            : colors.borderInput
                        }`,
                        cursor: "pointer",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {item}
                    </button>
                  ) : (
                    <span
                      key={item}
                      aria-hidden="true"
                      className="px-1 text-xs"
                      style={{ color: colors.textMuted }}
                    >
                      …
                    </span>
                  ),
                )}

                <button
                  type="button"
                  onClick={() => changePage(currentPage + 1)}
                  disabled={currentPage >= totalPages}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold"
                  style={{
                    background: colors.accentIconBg,
                    color: colors.accentPrimary,
                    border: `1px solid ${colors.borderInput}`,
                    opacity: currentPage >= totalPages ? 0.45 : 1,
                    cursor:
                      currentPage >= totalPages ? "not-allowed" : "pointer",
                  }}
                >
                  Next <ChevronRight size={14} />
                </button>
              </div>
            </nav>
          )}
        </div>
      </main>
    </div>
  );
}

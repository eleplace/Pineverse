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
  Search,
  RefreshCw,
  Phone,
  Mail,
  MessageSquare,
  AlertCircle,
  CheckCircle2,
  X,
  ChevronLeft,
  ChevronRight,
  Clock,
  CheckCircle,
  XCircle,
  Inbox,
  Loader2,
} from "lucide-react";
import { BASE_URL } from "../api/config";
import { useTheme } from "../context/ThemeContext";

const API_BASE = BASE_URL.replace(/\/$/, "");
const GET_ENQUIRIES_API = `${API_BASE}/get_app_enquiries.php`;
const UPDATE_ENQUIRY_STATUS_API = `${API_BASE}/update_enquiry_status.php`;
const ENQUIRIES_PER_PAGE = 20;

const LOCAL_DATETIME_FORMATTER = new Intl.DateTimeFormat("en-IN", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
const IST_DATETIME_FORMATTER = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

function formatUpdatedAt(value) {
  const raw = String(value ?? "").trim();
  if (!raw || /^0{4}-0{2}-0{2}/.test(raw)) return "—";
  const hasOffset = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw);
  const normalized = raw.includes("T") ? raw : raw.replace(" ", "T");
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return raw;
  return (hasOffset ? IST_DATETIME_FORMATTER : LOCAL_DATETIME_FORMATTER).format(
    date,
  );
}

const STATUS_OPTIONS = [
  { key: "open", label: "Open" },
  { key: "in_progress", label: "On Progress" },
  { key: "closed", label: "Closed" },
];

function normalizeStatusKey(value) {
  const s = String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ");
  if (!s || s === "open" || s === "new" || s === "pending") return "open";
  if (s.includes("progress")) return "in_progress";
  if (s === "close" || s === "closed" || s === "resolved" || s === "done")
    return "closed";
  return "open";
}

function getStatusMeta(statusKey, colors) {
  if (statusKey === "in_progress") {
    return {
      key: "in_progress",
      label: "On Progress",
      color: colors.chipPendingColor,
      bg: colors.chipPendingBg,
      border: colors.chipPendingBorder,
      Icon: Clock,
    };
  }
  if (statusKey === "closed") {
    return {
      key: "closed",
      label: "Closed",
      color: colors.chipRejectedColor,
      bg: colors.chipRejectedBg,
      border: colors.chipRejectedBorder,
      Icon: XCircle,
    };
  }
  return {
    key: "open",
    label: "Open",
    color: colors.chipVerifiedColor,
    bg: colors.chipVerifiedBg,
    border: colors.chipVerifiedBorder,
    Icon: CheckCircle,
  };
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

function prepareEnquiry(item, index) {
  const statusKey = normalizeStatusKey(item.status);
  const fullname = String(item.fullname || "").trim();
  const updatedAtRaw = item.updated_at ?? item.updatedAt ?? item.updated_date;
  const updatedAtText = formatUpdatedAt(updatedAtRaw);
  const initials = fullname
    ? fullname
        .split(/\s+/)
        .map((w) => w[0])
        .join("")
        .slice(0, 2)
        .toUpperCase()
    : "?";

  return {
    ...item,
    _rowKey: item.id != null ? String(item.id) : `enquiry-${index}`,
    _statusKey: statusKey,
    _fullname: fullname || "—",
    _initials: initials,
    _updatedAtText: updatedAtText,
    _searchText: [
      item.id,
      fullname,
      item.email,
      item.phone_number,
      item.query_category_name,
      item.city_name,
      item.status,
      updatedAtText,
      statusKey === "in_progress"
        ? "on progress in progress"
        : statusKey === "closed"
          ? "close closed"
          : "open",
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase(),
  };
}

async function fetchEnquiriesList(signal) {
  const response = await fetch(GET_ENQUIRIES_API, {
    signal,
    cache: "no-store",
  });
  const result = await response.json();
  if (!response.ok || result?.success === false) {
    throw new Error(result?.message || "Failed to fetch enquiries");
  }
  const rows = Array.isArray(result)
    ? result
    : Array.isArray(result?.data)
      ? result.data
      : null;
  if (!rows) throw new Error("Invalid enquiries response");
  return rows
    .filter((item) => item && typeof item === "object")
    .map(prepareEnquiry);
}

async function postEnquiryStatusUpdate(id, statusValue) {
  const numericId = Number(id);
  const payloadId = Number.isFinite(numericId) && String(id).trim() !== "" ? numericId : id;

  const response = await fetch(UPDATE_ENQUIRY_STATUS_API, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: payloadId,
      enquiry_id: payloadId,
      status: statusValue,
    }),
  });

  const rawText = await response.text();
  let result;
  try {
    result = rawText ? JSON.parse(rawText) : null;
  } catch {
    result = null;
  }

  const statusStr = String(result?.status ?? "").toLowerCase();
  const failed =
    !response.ok ||
    result?.success === false ||
    result?.status === false ||
    ["error", "failed", "failure"].includes(statusStr);

  if (failed) {
    throw new Error(
      result?.message ||
        result?.error ||
        result?.msg ||
        rawText ||
        `Unable to update enquiry status (HTTP ${response.status})`,
    );
  }

  return result;
}

const EnquiryRow = memo(function EnquiryRow({
  item,
  serialNumber,
  colors,
  isDark,
  updating,
  onStatusChange,
}) {
  const meta = getStatusMeta(item._statusKey, colors);

  return (
    <tr
      className="pine-enquiry-row transition-colors duration-100"
      style={{
        borderBottom: `1px solid ${colors.borderRow}`,
      }}
    >
      <td
        className="px-5 py-4 text-center text-xs font-semibold tabular-nums"
        style={{ color: colors.textMuted }}
      >
        {serialNumber}
      </td>

      <td className="px-5 py-4">
        <div className="flex items-center gap-3">
          <div
            className="w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0"
            style={{
              background: colors.avatarBg,
              color: colors.avatarColor,
              border: `1px solid ${colors.borderAvatar}`,
            }}
          >
            {item._initials}
          </div>
          <div className="min-w-0">
            <p
              className="text-sm font-semibold truncate"
              style={{ color: colors.textPrimary, maxWidth: 220 }}
            >
              {item._fullname}
            </p>
            {item.email && (
              <p
                className="flex items-center gap-1.5 text-xs mt-0.5 truncate"
                style={{ color: colors.textMuted, maxWidth: 220 }}
              >
                <Mail size={11} style={{ flexShrink: 0 }} />
                <span className="truncate">{item.email}</span>
              </p>
            )}
          </div>
        </div>
      </td>

      <td className="px-5 py-4 whitespace-nowrap">
        <div
          className="inline-flex items-center gap-2 text-xs font-medium"
          style={{ color: colors.textPhone, fontFamily: "monospace" }}
        >
          <Phone size={13} style={{ color: colors.accentPrimary }} />
          {item.phone_number || "—"}
        </div>
      </td>

      <td className="px-5 py-4">
        <span
          className="inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-medium"
          style={{
            background: colors.inputBg,
            color: colors.textSecondary,
            border: `1px solid ${colors.borderSubtle}`,
          }}
        >
          {item.query_category_name || "—"}
        </span>
      </td>

      <td
        className="px-5 py-4 text-sm whitespace-nowrap"
        style={{ color: colors.textSecondary }}
      >
        {item.city_name || "—"}
      </td>

      <td className="px-5 py-4 whitespace-nowrap">
        <div className="inline-flex items-center gap-2">
          <div
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full"
            style={{
              background: meta.bg,
              border: meta.border,
              color: meta.color,
              opacity: updating ? 0.7 : 1,
            }}
          >
            {updating ? (
              <Loader2
                size={12}
                className="animate-spin"
                style={{ color: meta.color, flexShrink: 0 }}
              />
            ) : (
              <span
                aria-hidden="true"
                className="w-2 h-2 rounded-full flex-shrink-0"
                style={{
                  background: meta.color,
                  boxShadow: `0 0 6px ${meta.color}`,
                }}
              />
            )}
            <select
              value={item._statusKey}
              disabled={updating}
              aria-label={`Change status for enquiry #${item.id}`}
              onChange={(event) => onStatusChange(item, event.target.value)}
              style={{
                background: "transparent",
                border: "none",
                outline: "none",
                color: meta.color,
                colorScheme: isDark ? "dark" : "light",
                fontSize: 12,
                fontWeight: 700,
                cursor: updating ? "wait" : "pointer",
                paddingRight: 4,
              }}
            >
              {STATUS_OPTIONS.map((option) => (
                <option
                  key={option.key}
                  value={option.key}
                  style={{
                    background: colors.cardBg,
                    color: colors.textPrimary,
                  }}
                >
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </td>

      <td
        className="px-5 py-4 text-xs whitespace-nowrap tabular-nums"
        style={{ color: colors.textMono, fontFamily: "monospace" }}
      >
        {item._updatedAtText}
      </td>
    </tr>
  );
});

export default function AppEnquiries() {
  const { colors, isDark } = useTheme();

  const [enquiries, setEnquiries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState(null);
  const [updatingIds, setUpdatingIds] = useState(() => new Set());

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [page, setPage] = useState(1);

  const abortRef = useRef(null);
  const tableRef = useRef(null);
  const toastTimerRef = useRef(null);
  const deferredSearch = useDeferredValue(search);

  const dismissFeedback = useCallback(() => {
    window.clearTimeout(toastTimerRef.current);
    setFeedback(null);
  }, []);

  const showToast = useCallback((type, message) => {
    window.clearTimeout(toastTimerRef.current);
    setFeedback({ id: Date.now(), type, message });
    toastTimerRef.current = window.setTimeout(() => {
      setFeedback(null);
    }, 5000);
  }, []);

  useEffect(() => {
    return () => window.clearTimeout(toastTimerRef.current);
  }, []);

  const loadEnquiries = useCallback(async (silent = false) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const { signal } = controller;

    if (!silent) setLoading(true);
    else setRefreshing(true);
    setError("");

    try {
      const rows = await fetchEnquiriesList(signal);
      if (!signal.aborted && abortRef.current === controller) {
        setEnquiries(rows);
      }
    } catch (err) {
      if (!signal.aborted && err?.name !== "AbortError") {
        setError(err?.message || "Failed to fetch enquiries");
      }
    } finally {
      if (!signal.aborted && abortRef.current === controller) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    abortRef.current = controller;
    const { signal } = controller;

    fetchEnquiriesList(signal)
      .then((rows) => {
        if (!signal.aborted && abortRef.current === controller) {
          setEnquiries(rows);
        }
      })
      .catch((err) => {
        if (!signal.aborted && err?.name !== "AbortError") {
          setError(err?.message || "Failed to fetch enquiries");
        }
      })
      .finally(() => {
        if (!signal.aborted && abortRef.current === controller) {
          setLoading(false);
          setRefreshing(false);
        }
      });

    return () => controller.abort();
  }, []);

  const handleStatusChange = useCallback(
    async (item, nextKey) => {
      if (nextKey === item._statusKey) return;
      const rowId = item.id;

      setFeedback(null);
      setUpdatingIds((prev) => {
        const next = new Set(prev);
        next.add(rowId);
        return next;
      });

      try {
        await postEnquiryStatusUpdate(rowId, nextKey);
        await loadEnquiries(true);
        const label =
          STATUS_OPTIONS.find((o) => o.key === nextKey)?.label || nextKey;
        showToast("success", `Status updated to ${label}`);
      } catch (err) {
        showToast("error", err?.message || "Failed to update status");
      } finally {
        setUpdatingIds((prev) => {
          const next = new Set(prev);
          next.delete(rowId);
          return next;
        });
      }
    },
    [loadEnquiries, showToast],
  );

  const counts = useMemo(() => {
    const next = { total: enquiries.length, open: 0, in_progress: 0, closed: 0 };
    for (const item of enquiries) {
      if (item._statusKey === "open") next.open++;
      else if (item._statusKey === "in_progress") next.in_progress++;
      else if (item._statusKey === "closed") next.closed++;
    }
    return next;
  }, [enquiries]);

  const filteredData = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return enquiries.filter((item) => {
      const matchesStatus =
        statusFilter === "all" || item._statusKey === statusFilter;
      return matchesStatus && (!q || item._searchText.includes(q));
    });
  }, [enquiries, statusFilter, deferredSearch]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredData.length / ENQUIRIES_PER_PAGE),
  );
  const currentPage = Math.min(page, totalPages);
  const startIndex = (currentPage - 1) * ENQUIRIES_PER_PAGE;
  const visibleRows = useMemo(
    () => filteredData.slice(startIndex, startIndex + ENQUIRIES_PER_PAGE),
    [filteredData, startIndex],
  );
  const paginationItems = useMemo(
    () => getPaginationItems(currentPage, totalPages),
    [currentPage, totalPages],
  );

  const changePage = useCallback(
    (nextPage) => {
      setPage(Math.max(1, Math.min(nextPage, totalPages)));
      const top = tableRef.current?.getBoundingClientRect().top ?? 0;
      if (top < 0) {
        tableRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    },
    [totalPages],
  );

  const summaryCards = [
    {
      key: "all",
      label: "Total Enquiries",
      value: counts.total,
      color: colors.accentPrimary,
      Icon: Inbox,
    },
    {
      key: "open",
      label: "Open",
      value: counts.open,
      color: colors.chipVerifiedColor,
      Icon: CheckCircle,
      dot: true,
    },
    {
      key: "in_progress",
      label: "On Progress",
      value: counts.in_progress,
      color: colors.chipPendingColor,
      Icon: Clock,
      dot: true,
    },
    {
      key: "closed",
      label: "Closed",
      value: counts.closed,
      color: colors.chipRejectedColor,
      Icon: XCircle,
      dot: true,
    },
  ];

  const filterPills = [
    { key: "all", label: `All (${counts.total})`, color: colors.accentPrimary },
    {
      key: "open",
      label: `Open (${counts.open})`,
      color: colors.chipVerifiedColor,
      dot: true,
    },
    {
      key: "in_progress",
      label: `On Progress (${counts.in_progress})`,
      color: colors.chipPendingColor,
      dot: true,
    },
    {
      key: "closed",
      label: `Closed (${counts.closed})`,
      color: colors.chipRejectedColor,
      dot: true,
    },
  ];

  return (
    <div
      className="pine-app-enquiries min-h-screen"
      style={{
        background: colors.pageBg,
        color: colors.textPrimary,
        padding: "clamp(16px, 2.5vw, 32px)",
        transition: "background 0.25s ease",
      }}
    >
      <style>{`
        @keyframes skPulse { 0%,100%{opacity:.4} 50%{opacity:.8} }
        @keyframes eqSpin { to{transform:rotate(360deg)} }
        @keyframes eqToastIn { from{opacity:0;transform:translateX(16px)} to{opacity:1;transform:none} }
        @keyframes eqToastTimer { from{transform:scaleX(1)} to{transform:scaleX(0)} }
        .pine-enquiry-row:hover { background: ${colors.rowHoverBg}; }
        .pine-app-enquiries button:focus-visible, .pine-app-enquiries select:focus-visible {
          outline: 2px solid ${colors.accentPrimary};
          outline-offset: 2px;
        }
      `}</style>

      {/* Page Header */}
      <header
        className="rounded-2xl p-5 mb-4 flex flex-wrap items-center justify-between gap-4"
        style={{
          background: colors.cardBg,
          border: `1px solid ${colors.borderMid}`,
        }}
      >
        <div className="flex items-center gap-3.5">
          <div
            className="w-12 h-12 rounded-xl flex items-center justify-center flex-shrink-0"
            style={{
              background: colors.accentIconBg,
              border: `1px solid ${colors.borderInput}`,
            }}
          >
            <MessageSquare size={22} color={colors.accentPrimary} />
          </div>
          <div>
            <h1
              className="text-2xl font-extrabold tracking-tight m-0"
              style={{ color: colors.textPrimary }}
            >
              App Enquiries
            </h1>
            <p className="text-xs mt-1" style={{ color: colors.textMuted }}>
              {loading
                ? "Loading enquiries…"
                : `${filteredData.length} of ${enquiries.length} enquiries · Manage customer enquiries from mobile app`}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => loadEnquiries(enquiries.length > 0)}
          disabled={loading || refreshing}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
          style={{
            background: colors.accentIconBg,
            color: colors.accentPrimary,
            border: `1px solid ${colors.borderInput}`,
            opacity: loading || refreshing ? 0.55 : 1,
          }}
        >
          <RefreshCw
            size={14}
            style={{
              animation: refreshing ? "eqSpin 0.8s linear infinite" : "none",
            }}
          />
          {refreshing ? "Refreshing…" : "Refresh"}
        </button>
      </header>

      {/* Summary Cards */}
      {!loading && (
        <div
          className="grid gap-3 mb-4"
          style={{
            gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
          }}
        >
          {summaryCards.map(({ key, label, value, color, Icon, dot }) => {
            const selected = statusFilter === key;
            return (
              <button
                key={key}
                type="button"
                aria-pressed={selected}
                onClick={() => {
                  setStatusFilter(key);
                  setPage(1);
                }}
                className="rounded-2xl p-4 text-left transition-all cursor-pointer"
                style={{
                  background: selected ? colors.accentIconBg : colors.cardBg,
                  border: `1px solid ${selected ? color : colors.borderMid}`,
                  boxShadow: selected ? `0 0 0 2px ${color}20` : "none",
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="text-2xl font-extrabold tabular-nums"
                    style={{ color }}
                  >
                    {value}
                  </span>
                  <Icon size={16} color={color} />
                </div>
                <div
                  className="flex items-center gap-1.5 mt-2 text-[11px] font-semibold uppercase tracking-wider"
                  style={{ color: colors.textMuted, fontFamily: "monospace" }}
                >
                  {dot && (
                    <span
                      aria-hidden="true"
                      className="w-2 h-2 rounded-full flex-shrink-0"
                      style={{ background: color }}
                    />
                  )}
                  {label}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Search & Status Filter Toolbar */}
      <section
        aria-label="Enquiry filters"
        className="rounded-2xl p-3.5 mb-4 flex flex-wrap items-center justify-between gap-3"
        style={{
          background: colors.cardBg,
          border: `1px solid ${colors.borderMid}`,
        }}
      >
        <div
          className="flex items-center gap-2 px-3 py-2 rounded-xl flex-1 min-w-[240px]"
          style={{
            background: colors.inputBg,
            border: `1px solid ${search ? colors.accentPrimary : colors.borderInput}`,
          }}
        >
          <Search
            size={15}
            color={search ? colors.accentPrimary : colors.textMuted}
          />
          <input
            type="text"
            placeholder="Search customer, email, phone, category, city, ID…"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            aria-label="Search enquiries"
            className="bg-transparent outline-none w-full text-xs"
            style={{ color: colors.textPrimary }}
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
              <X size={14} />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {filterPills.map((pill) => {
            const active = statusFilter === pill.key;
            return (
              <button
                key={pill.key}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setStatusFilter(pill.key);
                  setPage(1);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-semibold cursor-pointer transition-all"
                style={{
                  border: `1px solid ${active ? pill.color : colors.borderSubtle}`,
                  background: active ? colors.accentIconBg : "transparent",
                  color: active ? pill.color : colors.textMuted,
                }}
              >
                {pill.dot && (
                  <span
                    aria-hidden="true"
                    className="w-2 h-2 rounded-full flex-shrink-0"
                    style={{ background: pill.color }}
                  />
                )}
                {pill.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* Top-Right 5s Floating Toast with Slide Timer */}
      {feedback && (
        <div
          key={feedback.id}
          role={feedback.type === "error" ? "alert" : "status"}
          className="fixed top-5 right-5 z-50 rounded-2xl px-4 py-3.5 flex items-center gap-3 shadow-xl overflow-hidden"
          style={{
            minWidth: 300,
            maxWidth: 420,
            background: colors.cardBg,
            border:
              feedback.type === "error"
                ? colors.chipRejectedBorder
                : colors.chipVerifiedBorder,
            color:
              feedback.type === "error"
                ? colors.chipRejectedColor
                : colors.chipVerifiedColor,
            boxShadow: "0 16px 40px rgba(0,0,0,0.32)",
            animation: "eqToastIn 0.22s ease both",
          }}
        >
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0"
            style={{
              background:
                feedback.type === "error"
                  ? colors.chipRejectedBg
                  : colors.chipVerifiedBg,
            }}
          >
            {feedback.type === "error" ? (
              <AlertCircle size={18} />
            ) : (
              <CheckCircle2 size={18} />
            )}
          </div>
          <div className="flex-1 min-w-0">
            <p
              className="text-xs font-bold uppercase tracking-wider m-0"
              style={{ opacity: 0.85, fontFamily: "monospace" }}
            >
              {feedback.type === "error" ? "Update failed" : "Updated"}
            </p>
            <p
              className="text-sm font-semibold mt-0.5 m-0"
              style={{ color: colors.textPrimary, lineHeight: 1.35 }}
            >
              {feedback.message}
            </p>
          </div>
          <button
            type="button"
            onClick={dismissFeedback}
            aria-label="Dismiss notification"
            className="p-1 rounded-lg flex-shrink-0"
            style={{
              background: "transparent",
              border: "none",
              color: colors.textMuted,
              cursor: "pointer",
              display: "flex",
            }}
          >
            <X size={16} />
          </button>
          <div
            aria-hidden="true"
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              bottom: 0,
              height: 3,
              background:
                feedback.type === "error"
                  ? colors.chipRejectedColor
                  : colors.chipVerifiedColor,
              transformOrigin: "left center",
              animation: "eqToastTimer 5s linear forwards",
            }}
          />
        </div>
      )}

      {/* Fetch Error Banner */}
      {error && !loading && (
        <div
          role="alert"
          className="rounded-xl px-4 py-3 mb-4 flex items-center gap-3"
          style={{
            background: colors.chipRejectedBg,
            border: colors.chipRejectedBorder,
            color: colors.chipRejectedColor,
          }}
        >
          <AlertCircle size={18} style={{ flexShrink: 0 }} />
          <div className="flex-1 text-xs">
            <strong>Failed to load enquiries:</strong> {error}
          </div>
          <button
            type="button"
            onClick={() => loadEnquiries()}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
            style={{
              background: colors.accentIconBg,
              color: colors.accentPrimary,
              border: `1px solid ${colors.borderInput}`,
            }}
          >
            Retry
          </button>
        </div>
      )}

      {/* Table Card */}
      <section
        ref={tableRef}
        className="rounded-2xl overflow-hidden"
        style={{
          background: colors.cardBg,
          border: `1px solid ${colors.borderMid}`,
        }}
      >
        <div className="overflow-x-auto">
          <table
            aria-label="App enquiries"
            className="w-full text-left border-collapse"
            style={{ minWidth: 960 }}
          >
            <thead style={{ background: colors.accentIconBg }}>
              <tr>
                {[
                  { label: "Sr. No.", center: true },
                  { label: "Customer" },
                  { label: "Contact" },
                  { label: "Category" },
                  { label: "City" },
                  { label: "Status" },
                  { label: "Updated At" },
                ].map(({ label, center }) => (
                  <th
                    key={label}
                    scope="col"
                    className={`px-5 py-3.5 text-[11px] font-bold uppercase tracking-wider whitespace-nowrap ${
                      center ? "text-center" : "text-left"
                    }`}
                    style={{
                      color: colors.textMuted,
                      fontFamily: "monospace",
                      borderBottom: `1px solid ${colors.borderSubtle}`,
                    }}
                  >
                    {label}
                  </th>
                ))}
              </tr>
            </thead>

            <tbody>
              {loading ? (
                Array.from({ length: 6 }, (_, index) => (
                  <tr
                    key={index}
                    style={{ borderBottom: `1px solid ${colors.borderRow}` }}
                  >
                    {Array.from({ length: 7 }, (_, col) => (
                      <td key={col} className="px-5 py-4">
                        <div
                          className="h-4 rounded"
                          style={{
                            width: col === 0 ? 24 : "80%",
                            background:
                              colors.accentSkeletonBg ?? colors.accentIconBg,
                            animation: "skPulse 1.4s ease-in-out infinite",
                          }}
                        />
                      </td>
                    ))}
                  </tr>
                ))
              ) : visibleRows.length > 0 ? (
                visibleRows.map((item, index) => (
                  <EnquiryRow
                    key={item._rowKey}
                    item={item}
                    serialNumber={startIndex + index + 1}
                    colors={colors}
                    isDark={isDark}
                    updating={updatingIds.has(item.id)}
                    onStatusChange={handleStatusChange}
                  />
                ))
              ) : (
                <tr>
                  <td
                    colSpan={7}
                    className="text-center py-12"
                    style={{ color: colors.textMuted }}
                  >
                    <MessageSquare
                      size={28}
                      color={colors.accentPrimary}
                      className="mx-auto mb-2 opacity-50"
                    />
                    <p className="text-sm font-semibold">No enquiries found</p>
                    <p className="text-xs opacity-70 mt-1">
                      {search || statusFilter !== "all"
                        ? "Try clearing your search or status filter"
                        : "Customer enquiries from the mobile app will appear here"}
                    </p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {!loading && filteredData.length > 0 && (
          <nav
            aria-label="Enquiries pagination"
            className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"
            style={{ borderTop: `1px solid ${colors.borderSubtle}` }}
          >
            <span
              className="text-xs tabular-nums"
              style={{ color: colors.textMuted }}
            >
              Showing {startIndex + 1}–
              {Math.min(startIndex + ENQUIRIES_PER_PAGE, filteredData.length)}{" "}
              of {filteredData.length}{" "}
              {filteredData.length === 1 ? "enquiry" : "enquiries"} · Page{" "}
              {currentPage} of {totalPages}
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
                    className="min-w-8 h-8 px-2 rounded-lg text-xs font-semibold tabular-nums"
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
                  cursor: currentPage >= totalPages ? "not-allowed" : "pointer",
                }}
              >
                Next <ChevronRight size={14} />
              </button>
            </div>
          </nav>
        )}
      </section>
    </div>
  );
}

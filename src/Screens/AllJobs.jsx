import { BASE_URL2 } from "../api/config";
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
  MapPin,
  Calendar,
  Truck,
  CircleDot,
  Gavel,
  ChevronLeft,
  ChevronRight,
  X,
  ArrowRight,
  Eye,
  Briefcase,
  Clock,
  CheckCircle2,
  Building2,
  RotateCcw,
} from "lucide-react";
import { useTheme } from "../context/ThemeContext";

const IN_DATE_FORMATTER = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
});
const IST_DATETIME_FORMATTER = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
const INR_NUMBER_FORMATTER = new Intl.NumberFormat("en-IN");

function fmt(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? String(value)
    : IN_DATE_FORMATTER.format(date);
}

function currentMonthInputValue() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function getDateFilterReference() {
  const now = new Date();
  const yesterday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - 1,
  );
  return {
    nowYear: now.getFullYear(),
    nowMonth: now.getMonth(),
    nowDay: now.getDate(),
    yYear: yesterday.getFullYear(),
    yMonth: yesterday.getMonth(),
    yDay: yesterday.getDate(),
  };
}

function matchesDateRecord(record, filter, customMonth, ref) {
  if (filter === "all") return true;
  if (!record.hasValidDate) return false;

  if (filter === "today") {
    return (
      record.createdYear === ref.nowYear &&
      record.createdMonth === ref.nowMonth &&
      record.createdDay === ref.nowDay
    );
  }
  if (filter === "yesterday") {
    return (
      record.createdYear === ref.yYear &&
      record.createdMonth === ref.yMonth &&
      record.createdDay === ref.yDay
    );
  }
  if (filter === "thisMonth") {
    return (
      record.createdYear === ref.nowYear && record.createdMonth === ref.nowMonth
    );
  }
  if (filter === "thisYear") return record.createdYear === ref.nowYear;
  if (filter === "customMonth") {
    const [year, month] = (customMonth || "").split("-").map(Number);
    return (
      Boolean(year && month) &&
      record.createdYear === year &&
      record.createdMonth === month - 1
    );
  }
  return true;
}

function getMoveType(job) {
  const raw = String(
    job.moveType ||
      job.jobDetails?.goodsType ||
      job.jobDetails?.transportDescription ||
      "",
  ).trim();
  const normalized = raw.toLowerCase().replace(/[_-]+/g, " ");
  if (normalized.includes("intercity") || normalized.includes("inter city"))
    return "Intercity";
  if (normalized.includes("complex")) return "Within Complex";
  if (
    normalized.includes("within") ||
    normalized.includes("with in") ||
    normalized.includes("city")
  )
    return "Within City";
  return raw || "Not specified";
}

function getServiceLabels(job) {
  const labels = [];
  const serviceDetails = job.serviceDetails || {};
  const jobDetails = job.jobDetails || {};
  const additional =
    serviceDetails.additionalServices || jobDetails.additionalServices || [];
  if (Array.isArray(additional)) {
    additional.forEach((item) => {
      const label =
        typeof item === "string"
          ? item
          : item?.label || item?.name || item?.title;
      if (label) labels.push(label);
    });
  }
  const flags = [
    ["Packing", serviceDetails.packingRequired || jobDetails.packingRequired],
    [
      "Insurance",
      serviceDetails.insuranceRequired || jobDetails.insuranceRequired,
    ],
    ["Storage", serviceDetails.storageRequired || jobDetails.storageRequired],
    [
      "Dismantling",
      serviceDetails.dismantlingRequired || jobDetails.dismantlingRequired,
    ],
  ];
  flags.forEach(([label, value]) => {
    if (String(value || "").toLowerCase() === "yes" && !labels.includes(label))
      labels.push(label);
  });
  const custom =
    serviceDetails.customServiceDescription ||
    jobDetails.customServiceDescription;
  if (custom && !labels.includes(custom)) labels.push(custom);
  return labels;
}

function displayValue(value) {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) {
    if (!value.length) return "None";
    return value
      .map((item) =>
        typeof item === "object"
          ? item?.label || item?.name || item?.title || JSON.stringify(item)
          : String(item),
      )
      .join(", ");
  }
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function prettyLabel(value) {
  return String(value)
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/^./, (letter) => letter.toUpperCase());
}

const JOBS_PER_PAGE = 10;
const BACKGROUND_PAGE_SIZE = 100;
const BACKGROUND_CONCURRENCY = 3;
const MEMORY_CACHE_TTL = 2 * 60 * 1000;
const STALE_REVALIDATE_MS = 30 * 1000;
const SESSION_CACHE_KEY = "pineverse_all_jobs_v1";
const SESSION_CACHE_MAX_ITEMS = 1200;
const SESSION_CACHE_MAX_CHARS = 1_500_000;
const BIDS_MODAL_CACHE_TTL = 60 * 1000;

let jobsMemoryCache = null;
let modalBidsCache = null;

function getAuthTokenKey() {
  try {
    return localStorage.getItem("token") || "";
  } catch {
    return "";
  }
}

function getBidCount(job) {
  const raw = job.bidCount ?? job.bid_count;
  if (raw !== undefined && raw !== null && raw !== "") {
    const count = Number(raw);
    if (Number.isFinite(count) && count >= 0) return Math.floor(count);
  }
  if (Array.isArray(job.bids)) return job.bids.length;
  if (Array.isArray(job.quotationList)) return job.quotationList.length;
  return 0;
}

const norm = (value) =>
  String(value ?? "")
    .trim()
    .toLowerCase();

function prepareJobRecord(job, fallbackIndex = 0) {
  const rawId = job._id ?? job.id ?? job.jobId ?? job.jobName;
  const dedupKey =
    rawId == null || rawId === ""
      ? `unknown:${fallbackIndex}`
      : `job:${String(rawId)}`;

  const createdRaw = job.createdAt || job.created_at;
  const createdDate = createdRaw ? new Date(createdRaw) : null;
  const hasValidDate = Boolean(
    createdDate && !Number.isNaN(createdDate.getTime()),
  );
  const createdAtMs = hasValidDate ? createdDate.getTime() : 0;

  const customerName = String(job.name || job.customerName || "Customer").trim();
  const initials = customerName
    .split(/\s+/)
    .map((word) => word[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const pickupCityNorm = norm(job.pickup?.city);
  const pickupLocNorm = norm(job.pickup?.location);
  const dropCityNorm = norm(job.drop?.city);
  const dropLocNorm = norm(job.drop?.location);
  const cityNames = [job.pickup?.city, job.drop?.city]
    .map((city) => String(city ?? "").trim())
    .filter(Boolean);

  const searchText = [
    job.name,
    job.customerName,
    job.jobName,
    job._id,
    job.pickup?.city,
    job.drop?.city,
    job.pickup?.state,
    job.drop?.state,
    job.pickup?.location,
    job.drop?.location,
  ]
    .map(norm)
    .filter(Boolean)
    .join(" ");

  return {
    job,
    dedupKey,
    rowKey: String(
      job._id ?? job.id ?? job.jobId ?? job.jobName ?? dedupKey,
    ),
    createdAtMs,
    hasValidDate,
    createdYear: hasValidDate ? createdDate.getFullYear() : 0,
    createdMonth: hasValidDate ? createdDate.getMonth() : 0,
    createdDay: hasValidDate ? createdDate.getDate() : 0,
    createdDateText: fmt(createdRaw),
    packingDateText: job.jobDetails?.dateOfPacking
      ? fmt(job.jobDetails.dateOfPacking)
      : null,
    customerName,
    jobName: job.jobName ? String(job.jobName).trim() : "",
    initials: initials || "C",
    moveType: getMoveType(job),
    services: getServiceLabels(job),
    bidCount: getBidCount(job),
    rawStatus: job.jobDetails?.status,
    statusLabel: job.jobDetails?.status || "Job Posted",
    pickupLabel:
      job.pickup?.city ||
      job.pickup?.location ||
      job.pickup?.addressLine1 ||
      "Pickup not provided",
    dropLabel:
      job.drop?.city ||
      job.drop?.location ||
      job.drop?.addressLine1 ||
      "Drop location not provided",
    pickupCityNorm,
    pickupLocNorm,
    dropCityNorm,
    dropLocNorm,
    cityNames,
    searchText,
  };
}

function matchesCityRecord(record, cityNorm) {
  if (!cityNorm) return true;
  const matchPickup = record.pickupCityNorm
    ? record.pickupCityNorm.includes(cityNorm)
    : record.pickupLocNorm.includes(cityNorm);
  const matchDrop = record.dropCityNorm
    ? record.dropCityNorm.includes(cityNorm)
    : record.dropLocNorm.includes(cityNorm);
  return matchPickup || matchDrop;
}

function cityOptionsFromRecords(records) {
  const cities = new Map();
  for (const record of records) {
    for (const name of record.cityNames) {
      const key = norm(name);
      if (key && !cities.has(key)) cities.set(key, name);
    }
  }
  return [...cities.values()].sort((a, b) => a.localeCompare(b, "en-IN"));
}

function mergeJobRecords(previous, next) {
  const map = new Map();
  for (const record of previous) {
    map.set(record.dedupKey, record);
  }
  for (const record of next) {
    map.set(record.dedupKey, record);
  }
  return [...map.values()].sort((a, b) => b.createdAtMs - a.createdAtMs);
}

function readJobsCache() {
  const tokenKey = getAuthTokenKey();
  const now = Date.now();
  if (
    jobsMemoryCache &&
    jobsMemoryCache.tokenKey === tokenKey &&
    now - jobsMemoryCache.ts <= MEMORY_CACHE_TTL
  ) {
    return {
      records: jobsMemoryCache.records,
      serverTotal: jobsMemoryCache.serverTotal,
      shouldRevalidate: now - jobsMemoryCache.ts > STALE_REVALIDATE_MS,
    };
  }
  try {
    const raw = sessionStorage.getItem(SESSION_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      parsed.tokenKey !== tokenKey ||
      !Array.isArray(parsed.rawJobs) ||
      typeof parsed.ts !== "number" ||
      !Number.isFinite(parsed.ts) ||
      now < parsed.ts ||
      now - parsed.ts > MEMORY_CACHE_TTL
    ) {
      return null;
    }
    const records = mergeJobRecords(
      [],
      parsed.rawJobs
        .filter((job) => job && typeof job === "object" && !Array.isArray(job))
        .map((job, index) => prepareJobRecord(job, index)),
    );
    jobsMemoryCache = {
      tokenKey,
      ts: parsed.ts,
      records,
      serverTotal: parsed.serverTotal ?? null,
    };
    return {
      records,
      serverTotal: parsed.serverTotal ?? null,
      shouldRevalidate: true,
    };
  } catch {
    return null;
  }
}

function writeJobsCache(records, serverTotal = null) {
  const tokenKey = getAuthTokenKey();
  const ts = Date.now();
  jobsMemoryCache = {
    tokenKey,
    ts,
    records,
    serverTotal,
  };
  if (records.length === 0 || records.length > SESSION_CACHE_MAX_ITEMS) return;
  try {
    const payload = JSON.stringify({
      tokenKey,
      ts,
      serverTotal,
      rawJobs: records.map((record) => record.job),
    });
    if (payload.length <= SESSION_CACHE_MAX_CHARS) {
      sessionStorage.setItem(SESSION_CACHE_KEY, payload);
    }
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

function pageCountFrom(result, limit) {
  const pageCount = Number(result.totalPages);
  if (
    Number.isFinite(pageCount) &&
    pageCount >= 0 &&
    result.totalPages != null
  ) {
    return Math.max(1, Math.ceil(pageCount));
  }
  const total = Number(result.total ?? result.totalJobs ?? result.totalCount);
  return Number.isFinite(total) && total >= 0 && limit > 0
    ? Math.max(1, Math.ceil(total / limit))
    : 1;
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

function matchesJobRecordFilters(
  record,
  searchNorm,
  cityNorm,
  bidFilter,
  activeFilter,
) {
  if (searchNorm && !record.searchText.includes(searchNorm)) return false;
  if (!matchesCityRecord(record, cityNorm)) return false;
  if (bidFilter === "withBids" && record.bidCount === 0) return false;
  if (bidFilter === "withoutBids" && record.bidCount > 0) return false;
  if (activeFilter === "all") return true;
  if (["Intercity", "Within City", "Within Complex"].includes(activeFilter)) {
    return record.moveType === activeFilter;
  }
  return record.rawStatus === activeFilter;
}

function matchesStatRecord(record, activeStat) {
  if (activeStat === "all") return true;
  if (activeStat === "withBids") return record.bidCount > 0;
  if (activeStat === "inProgress") return record.rawStatus === "In Progress";
  if (activeStat === "posted") return record.rawStatus === "Job Posted";
  return (
    (activeStat === "intercity" && record.moveType === "Intercity") ||
    (activeStat === "withinCity" && record.moveType === "Within City") ||
    (activeStat === "withinComplex" && record.moveType === "Within Complex")
  );
}

function StatusBadge({ status }) {
  const { colors } = useTheme();
  const isProgress = status === "In Progress";
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 4,
        padding: "4px 10px",
        borderRadius: 20,
        background: isProgress ? colors.chipVerifiedBg : colors.chipPendingBg,
        color: isProgress ? colors.chipVerifiedColor : colors.chipPendingColor,
        border: `1px solid ${isProgress ? colors.chipVerifiedBorder : colors.chipPendingBorder}`,
        fontSize: 10,
        fontWeight: 700,
        fontFamily: "monospace",
      }}
    >
      <CircleDot size={9} />
      {status || "Job Posted"}
    </span>
  );
}

function MoveBadge({ moveType }) {
  const { colors } = useTheme();
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 5,
        padding: "4px 10px",
        borderRadius: 20,
        background: colors.accentIconBg,
        color: colors.textSecondary,
        border: `1px solid ${colors.borderSubtle}`,
        fontSize: 10,
        fontWeight: 700,
        fontFamily: "monospace",
      }}
    >
      <Truck size={10} />
      {moveType}
    </span>
  );
}

function Skeleton({ width = "100%", height = 16, radius = 6 }) {
  const { colors } = useTheme();
  return (
    <div
      style={{
        width,
        height,
        borderRadius: radius,
        background: colors.accentSkeletonBg,
        animation: "skPulse 1.4s ease-in-out infinite",
      }}
    />
  );
}

function JobCardSkeleton() {
  const { colors } = useTheme();
  return (
    <div
      style={{
        background: colors.cardBg,
        border: `1px solid ${colors.borderMid}`,
        borderRadius: 16,
        padding: "20px 22px",
        display: "flex",
        flexDirection: "column",
        gap: 14,
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <Skeleton width={40} height={40} radius={40} />
          <div style={{ display: "grid", gap: 6 }}>
            <Skeleton width={140} height={14} />
            <Skeleton width={90} height={11} />
          </div>
        </div>
        <Skeleton width={90} height={30} radius={10} />
      </div>
      <Skeleton width="100%" height={52} radius={10} />
    </div>
  );
}

function ModalField({ label, value, colors }) {
  return (
    <div
      style={{
        minWidth: 0,
        padding: "11px 12px",
        borderRadius: 11,
        background: colors.inputBg,
        border: `1px solid ${colors.borderSubtle}`,
      }}
    >
      <div
        style={{
          marginBottom: 5,
          color: colors.textFaint,
          fontSize: 10,
          fontFamily: "monospace",
          letterSpacing: ".06em",
          textTransform: "uppercase",
        }}
      >
        {label}
      </div>
      <div
        style={{
          color: colors.textPrimary,
          fontSize: 13,
          lineHeight: 1.5,
          overflowWrap: "anywhere",
          whiteSpace: "pre-wrap",
        }}
      >
        {displayValue(value)}
      </div>
    </div>
  );
}

function firstAvailable(...values) {
  return (
    values.find(
      (value) => value !== undefined && value !== null && value !== "",
    ) ?? "Not available"
  );
}

function placeAddress(place = {}) {
  const street = [place.addressLine1, place.addressLine2].filter(
    (value) => value !== undefined && value !== null && String(value).trim(),
  );
  const location = String(place.location || "").trim();
  const area =
    location ||
    [place.city, place.state, place.pincode]
      .filter(
        (value) =>
          value !== undefined && value !== null && String(value).trim(),
      )
      .join(", ");
  return [...street, area].filter(Boolean).join(", ") || "Not available";
}

function formatQuote(value) {
  if (value === undefined || value === null || value === "") return null;
  const amount = Number(value);
  return Number.isFinite(amount)
    ? `₹${INR_NUMBER_FORMATTER.format(amount)}`
    : String(value);
}

// Match by MongoDB job ID, never by customer name or location.
function idText(value) {
  if (value && typeof value === "object") {
    return idText(value._id ?? value.$oid ?? value.id);
  }
  return typeof value === "string" || typeof value === "number"
    ? String(value).trim()
    : "";
}

function bidJobId(bid) {
  return idText(bid?.jobId ?? bid?.job_id ?? bid?.job?._id ?? bid?.locationId);
}

function selectJobBids(records, jobId) {
  if (!jobId || !Array.isArray(records)) return [];
  const unique = new Map();
  records.forEach((bid, index) => {
    if (
      !bid ||
      typeof bid !== "object" ||
      Array.isArray(bid) ||
      bidJobId(bid) !== jobId
    )
      return;
    const key = idText(bid._id ?? bid.bidId ?? bid.id);
    unique.set(key ? `bid:${key}` : `row:${index}`, bid);
  });
  return [...unique.values()];
}

function embeddedJobBids(job, jobId) {
  const records =
    Array.isArray(job.bids) && job.bids.length
      ? job.bids
      : Array.isArray(job.quotationList)
        ? job.quotationList
        : [];
  return records.filter(
    (bid) =>
      bid &&
      typeof bid === "object" &&
      !Array.isArray(bid) &&
      (!bidJobId(bid) || bidJobId(bid) === jobId),
  );
}

function bidVendor(bid, isRemote) {
  const firstText = (...values) =>
    values.find((value) => typeof value === "string" && value.trim())?.trim();
  // In getAllBids, top-level name/phone belong to the bidder, NOT recipientDetails.
  const bidderId = idText(bid.bidderId ?? bid.vendor_id ?? bid.vendor?.user_id);
  const hasBidder = isRemote || Boolean(bidderId || bid.recipientDetails);
  return {
    name:
      firstText(
        bid.vendor_name,
        bid.vendorName,
        bid.bidder_name,
        bid.bidderName,
        bid.vendor?.fullname,
        bid.vendor?.name,
        bid.bidderDetails?.name,
        hasBidder ? bid.name : undefined,
      ) || "Vendor name not available",
    phone:
      firstText(
        bid.vendor_phone,
        bid.vendorPhone,
        bid.bidderPhone,
        bid.vendor?.phone_number,
        bid.vendor?.phone,
        bid.bidderDetails?.phone,
        hasBidder ? bid.phone : undefined,
      ) || "Not available",
    id: bidderId,
  };
}

function bidAmount(bid) {
  return bid.quotation ?? bid.amount ?? bid.costBreakdown?.totalAmount;
}

function JobBidsSection({ bids, loading, error, fallback, colors }) {
  return (
    <section aria-label="Bids received" style={{ marginBottom: 18 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          marginBottom: 10,
        }}
      >
        <h3
          style={{
            margin: 0,
            display: "flex",
            alignItems: "center",
            gap: 7,
            color: colors.textPrimary,
            fontSize: 14,
          }}
        >
          <Gavel size={16} color={colors.accentPrimary} /> Bids received
        </h3>
        <span
          style={{ fontSize: 12, fontWeight: 700, color: colors.accentPrimary }}
        >
          {bids.length} {bids.length === 1 ? "bid" : "bids"} shown
        </span>
      </div>
      {loading && (
        <p
          role="status"
          style={{ margin: "0 0 10px", color: colors.textMuted, fontSize: 12 }}
        >
          Loading vendor bids…
        </p>
      )}
      {error && (
        <p
          role="alert"
          style={{
            margin: "0 0 10px",
            padding: 10,
            borderRadius: 9,
            background: colors.chipRejectedBg,
            color: colors.chipRejectedColor,
            fontSize: 12,
          }}
        >
          Unable to refresh bids.{" "}
          {fallback && bids.length > 0
            ? "Showing available job quotations."
            : "Please reopen this job to retry."}
        </p>
      )}
      {!loading && !error && fallback && bids.length > 0 && (
        <p
          style={{ margin: "0 0 10px", color: colors.textMuted, fontSize: 12 }}
        >
          Showing available quotations from job details.
        </p>
      )}
      {!loading && !error && !bids.length && (
        <p
          style={{
            margin: 0,
            padding: 12,
            borderRadius: 10,
            background: colors.inputBg,
            color: colors.textMuted,
            fontSize: 12,
          }}
        >
          No matching bids returned for this job.
        </p>
      )}
      <div style={{ display: "grid", gap: 8 }}>
        {bids.map((bid, index) => {
          const vendor = bidVendor(bid, !fallback);
          const initials =
            vendor.name === "Vendor name not available"
              ? "V"
              : vendor.name
                  .split(/\s+/)
                  .map((word) => word[0])
                  .join("")
                  .slice(0, 2)
                  .toUpperCase();
          const activity = firstAvailable(
            bid.ActiveUserStatus,
            bid.activeStatus,
            bid.status,
          );
          const normalized = norm(activity);
          const positive = ["accepted", "in progress", "completed"].includes(
            normalized,
          );
          const negative = ["rejected", "cancelled", "expired"].includes(
            normalized,
          );
          const statusColor = positive
            ? colors.chipVerifiedColor
            : negative
              ? colors.chipRejectedColor
              : colors.chipPendingColor;
          const statusBg = positive
            ? colors.chipVerifiedBg
            : negative
              ? colors.chipRejectedBg
              : colors.chipPendingBg;
          const timestamp = bid.submittedAt || bid.createdAt;
          const date = timestamp ? new Date(timestamp) : null;
          const submitted =
            date && !Number.isNaN(date.getTime())
              ? IST_DATETIME_FORMATTER.format(date)
              : null;
          return (
            <div
              key={idText(bid._id ?? bid.bidId ?? bid.id) || `bid-${index}`}
              style={{
                display: "flex",
                alignItems: "center",
                flexWrap: "wrap",
                gap: 12,
                padding: 12,
                borderRadius: 12,
                border: `1px solid ${colors.borderSubtle}`,
                background: colors.inputBg,
              }}
            >
              <span
                aria-hidden="true"
                style={{
                  width: 36,
                  height: 36,
                  flexShrink: 0,
                  borderRadius: "50%",
                  display: "grid",
                  placeItems: "center",
                  background: colors.avatarBg,
                  color: colors.avatarColor,
                  fontSize: 12,
                  fontWeight: 800,
                }}
              >
                {initials}
              </span>
              <div style={{ flex: "1 1 180px", minWidth: 0 }}>
                <div
                  style={{
                    fontSize: 13,
                    fontWeight: 750,
                    color: colors.textPrimary,
                    overflowWrap: "anywhere",
                  }}
                >
                  {vendor.name}
                </div>
                <div
                  style={{
                    marginTop: 3,
                    fontSize: 11,
                    color: colors.textMuted,
                    overflowWrap: "anywhere",
                  }}
                >
                  Mobile: {vendor.phone}
                </div>
                {vendor.name === "Vendor name not available" && vendor.id && (
                  <div
                    style={{
                      marginTop: 3,
                      fontSize: 10,
                      color: colors.textMuted,
                      overflowWrap: "anywhere",
                    }}
                  >
                    Bidder ID: {vendor.id}
                  </div>
                )}
                {submitted && (
                  <div
                    style={{
                      marginTop: 3,
                      fontSize: 11,
                      color: colors.textMuted,
                    }}
                  >
                    {submitted} IST
                  </div>
                )}
              </div>
              <div
                style={{ flex: "0 1 auto", minWidth: 0, textAlign: "right" }}
              >
                <div
                  style={{
                    fontSize: 16,
                    fontWeight: 800,
                    color: colors.accentPrimary,
                  }}
                >
                  {formatQuote(bidAmount(bid)) || "—"}
                </div>
                {bid.status && bid.status !== activity && (
                  <div
                    style={{
                      fontSize: 11,
                      marginTop: 3,
                      color: colors.textMuted,
                    }}
                  >
                    {bid.status}
                  </div>
                )}
                <span
                  style={{
                    display: "inline-block",
                    marginTop: 5,
                    borderRadius: 20,
                    padding: "4px 8px",
                    background: statusBg,
                    color: statusColor,
                    fontSize: 10,
                    fontWeight: 700,
                  }}
                >
                  {prettyLabel(activity)}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function InventoryItem({ item, index, colors }) {
  const title = item.title || `Item ${index + 1}`;
  const quantity = item.qty ?? 1;
  const subtitle =
    item.subtitle && item.subtitle !== "0" ? item.subtitle : null;

  return (
    <div
      style={{
        minWidth: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        padding: "12px 14px",
        borderRadius: 12,
        background: colors.inputBg,
        border: `1px solid ${colors.borderSubtle}`,
      }}
    >
      <div style={{ minWidth: 0 }}>
        <div
          style={{
            color: colors.textPrimary,
            fontSize: 13,
            fontWeight: 650,
            lineHeight: 1.4,
            overflowWrap: "anywhere",
          }}
        >
          {title}
        </div>
        {subtitle && (
          <div
            style={{
              marginTop: 3,
              color: colors.textMuted,
              fontSize: 11,
              lineHeight: 1.4,
            }}
          >
            {subtitle}
          </div>
        )}
      </div>
      <span
        style={{
          flexShrink: 0,
          minWidth: 48,
          padding: "5px 9px",
          textAlign: "center",
          borderRadius: 999,
          background: colors.accentIconBg,
          border: `1px solid ${colors.borderSubtle}`,
          color: colors.accentPrimary,
          fontSize: 11,
          fontWeight: 750,
        }}
      >
        × {quantity}
      </span>
    </div>
  );
}

function JobDetailsModal({ job, onClose }) {
  const { colors } = useTheme();
  const [detailJob, setDetailJob] = useState(job);
  const [detailLoading, setDetailLoading] = useState(() => Boolean(job._id));
  const [detailError, setDetailError] = useState("");
  const selectedJobId = idText(job._id ?? job.jobId ?? job.id);
  const [cachedModalBids] = useState(() => {
    if (
      modalBidsCache &&
      Date.now() - modalBidsCache.ts <= BIDS_MODAL_CACHE_TTL &&
      selectedJobId
    ) {
      return selectJobBids(modalBidsCache.records, selectedJobId);
    }
    return null;
  });
  const [remoteBids, setRemoteBids] = useState(cachedModalBids);
  const [bidsLoading, setBidsLoading] = useState(() => !cachedModalBids);
  const [bidsError, setBidsError] = useState("");
  const activeJob = detailJob;
  const details = activeJob.jobDetails || {};
  const service = activeJob.serviceDetails || {};
  const contact = activeJob.customer || activeJob.user || {};
  const name = firstAvailable(
    activeJob.name,
    activeJob.customerName,
    contact.name,
    activeJob.userName,
  );
  const phone = firstAvailable(
    activeJob.customerPhone,
    activeJob.phone,
    activeJob.phoneNumber,
    activeJob.mobile,
    activeJob.mobileNumber,
    activeJob.contactNumber,
    contact.phone,
    contact.mobile,
    activeJob.userPhone,
  );
  const email = firstAvailable(
    activeJob.customerEmail,
    activeJob.email,
    activeJob.emailAddress,
    contact.email,
    activeJob.userEmail,
  );
  const directQuote =
    activeJob.quotation ??
    activeJob.quotationPrice ??
    activeJob.quotedPrice ??
    activeJob.finalQuotation;
  const useEmbeddedBids = !remoteBids?.length;
  const quoteRecords = useEmbeddedBids
    ? embeddedJobBids(activeJob, selectedJobId)
    : remoteBids;
  const bidQuotes = quoteRecords
    .map((bid, index) => {
      const amount = formatQuote(bidAmount(bid));
      return amount
        ? `Quote ${index + 1}: ${amount}${bid?.status ? ` (${bid.status})` : ""}`
        : null;
    })
    .filter(Boolean);
  const quotation =
    formatQuote(directQuote) ||
    (bidQuotes.length ? bidQuotes.join(" · ") : "No quotation yet");
  const packingFields = [
    ["Packing required", service.packingRequired ?? details.packingRequired],
    ["Packing days", details.packingDays],
    [
      "Packing layers",
      service.packingLayers?.length
        ? service.packingLayers
        : details.selectedPackingLayers,
    ],
    ["Packing packages", details.selectedPackingPackages],
    ["Returnable packing", details.selectedReturnable],
  ].filter(
    ([, value]) =>
      value !== undefined &&
      value !== null &&
      value !== "" &&
      (!Array.isArray(value) || value.length),
  );
  const serviceFields = [
    ["Additional services", service.additionalServices],
    ["Insurance", service.insuranceRequired],
    ["Storage", service.storageRequired],
    ["Dismantling", service.dismantlingRequired],
    ["Estimated value", service.estimatedValue],
    [
      "Custom service",
      service.customServiceDescription || details.customServiceDescription,
    ],
    ["Additional notes", details.additionalCustomNotes],
  ].filter(
    ([, value]) =>
      value !== undefined &&
      value !== null &&
      value !== "" &&
      (!Array.isArray(value) || value.length),
  );

  useEffect(() => {
    if (!job._id) return undefined;
    const controller = new AbortController();
    const loadJobDetails = async () => {
      try {
        const url = `${BASE_URL2.replace(/\/$/, "")}/getLocation/${encodeURIComponent(job._id)}`;
        const response = await fetch(url, { signal: controller.signal });
        const result = await response.json();
        if (!response.ok || !result.success || !result.data) {
          throw new Error(
            result.message ||
              `Could not load this job (HTTP ${response.status}).`,
          );
        }
        setDetailJob((current) => ({
          ...current,
          ...result.data,
          customerPhone:
            result.data.customerPhone ||
            result.data.phone ||
            current.customerPhone ||
            "",
          customerEmail:
            result.data.customerEmail ||
            result.data.email ||
            current.customerEmail ||
            "",
        }));
      } catch (error) {
        if (error.name !== "AbortError")
          setDetailError(
            error.message || "Could not load the latest job details.",
          );
      } finally {
        if (!controller.signal.aborted) setDetailLoading(false);
      }
    };
    loadJobDetails();
    return () => controller.abort();
  }, [job._id]);

  // Load bidder identities only when this modal opens. Match the exact selected job ID.
  useEffect(() => {
    if (cachedModalBids) return undefined;
    const controller = new AbortController();
    const { signal } = controller;

    const loadVendorBids = async () => {
      try {
        if (!selectedJobId) throw new Error("Missing job ID");
        const url = `${BASE_URL2.replace(/\/$/, "")}/getAllBids?includeExpired=true`;
        const response = await fetch(url, { signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const result = await response.json();
        if (result?.success === false)
          throw new Error(result.message || "Could not load bids");
        const records = Array.isArray(result)
          ? result
          : (result?.bids ?? result?.data);
        if (!Array.isArray(records)) throw new Error("Invalid bids response");
        modalBidsCache = { ts: Date.now(), records };
        if (!signal.aborted)
          setRemoteBids(selectJobBids(records, selectedJobId));
      } catch (error) {
        if (!signal.aborted)
          setBidsError(error.message || "Could not load bids");
      } finally {
        if (!signal.aborted) setBidsLoading(false);
      }
    };

    loadVendorBids();
    return () => controller.abort();
  }, [selectedJobId, cachedModalBids]);

  useEffect(() => {
    const previousFocus = document.activeElement;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus();
      }
    };
  }, [onClose]);

  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1000,
        display: "flex",
        justifyContent: "center",
        alignItems: "center",
        padding: 18,
        background: "rgba(0,0,0,.58)",
        backdropFilter: "blur(5px)",
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Job details"
        onClick={(event) => event.stopPropagation()}
        style={{
          width: "min(850px, 100%)",
          maxHeight: "90vh",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          background: colors.cardBg,
          color: colors.textPrimary,
          border: `1px solid ${colors.borderMid}`,
          borderRadius: 20,
          boxShadow: "0 24px 80px rgba(0,0,0,.28)",
        }}
      >
        <style>{`.job-details-scroll { scrollbar-width: thin; scrollbar-color: ${colors.accentPrimary} ${colors.inputBg}; } .job-details-scroll::-webkit-scrollbar { width: 6px; } .job-details-scroll::-webkit-scrollbar-track { background: ${colors.inputBg}; border-radius: 999px; } .job-details-scroll::-webkit-scrollbar-thumb { background: ${colors.accentPrimary}; border-radius: 999px; border: 1px solid ${colors.inputBg}; } .job-details-scroll::-webkit-scrollbar-thumb:hover { background: ${colors.accentQuaternary}; }`}</style>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 14,
            padding: "18px 22px",
            borderBottom: `1px solid ${colors.borderRow}`,
          }}
        >
          <div style={{ flex: 1, minWidth: 0 }}>
            <div
              style={{
                color: colors.textFaint,
                fontSize: 10,
                fontFamily: "monospace",
                letterSpacing: ".08em",
                textTransform: "uppercase",
              }}
            >
              Customer & job details
            </div>
            <h2
              style={{
                margin: "4px 0 0",
                fontSize: 19,
                color: colors.textPrimary,
              }}
            >
              {name}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close job details"
            style={{
              width: 36,
              height: 36,
              display: "grid",
              placeItems: "center",
              borderRadius: 10,
              border: `1px solid ${colors.borderInput}`,
              background: colors.inputBg,
              color: colors.textSecondary,
              cursor: "pointer",
            }}
          >
            <X size={17} />
          </button>
        </div>
        <div
          className="job-details-scroll"
          style={{ padding: "18px 22px", overflowY: "auto" }}
        >
          {detailLoading && (
            <p
              role="status"
              style={{
                margin: "0 0 12px",
                color: colors.textMuted,
                fontSize: 12,
              }}
            >
              Loading latest customer and job details…
            </p>
          )}
          {detailError && (
            <p
              role="alert"
              style={{
                margin: "0 0 12px",
                padding: 10,
                borderRadius: 9,
                background: colors.chipRejectedBg,
                color: colors.chipRejectedColor,
                fontSize: 12,
              }}
            >
              Could not refresh from getLocation: {detailError}. Showing
              available list data.
            </p>
          )}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
              gap: 8,
              marginBottom: 18,
            }}
          >
            <ModalField label="Customer name" value={name} colors={colors} />
            <ModalField label="Number" value={phone} colors={colors} />
            <ModalField label="Email" value={email} colors={colors} />
            <ModalField
              label="Quotation price"
              value={quotation}
              colors={colors}
            />
            <ModalField
              label="Publish type"
              value={activeJob.publishType}
              colors={colors}
            />
            <ModalField
              label="Good type"
              value={
                details.goodsType ||
                details.transportDescription ||
                activeJob.moveType
              }
              colors={colors}
            />
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
              gap: 10,
              marginBottom: 18,
            }}
          >
            <section
              style={{
                padding: 14,
                borderRadius: 13,
                background: colors.inputBg,
                border: `1px solid ${colors.borderSubtle}`,
              }}
            >
              <h3
                style={{
                  margin: "0 0 8px",
                  color: colors.textPrimary,
                  fontSize: 13,
                }}
              >
                Pickup address
              </h3>
              <p
                style={{
                  margin: 0,
                  color: colors.textSecondary,
                  fontSize: 12,
                  lineHeight: 1.6,
                }}
              >
                {placeAddress(activeJob.pickup)}
              </p>
            </section>
            <section
              style={{
                padding: 14,
                borderRadius: 13,
                background: colors.inputBg,
                border: `1px solid ${colors.borderSubtle}`,
              }}
            >
              <h3
                style={{
                  margin: "0 0 8px",
                  color: colors.textPrimary,
                  fontSize: 13,
                }}
              >
                Drop address
              </h3>
              <p
                style={{
                  margin: 0,
                  color: colors.textSecondary,
                  fontSize: 12,
                  lineHeight: 1.6,
                }}
              >
                {placeAddress(activeJob.drop)}
              </p>
            </section>
          </div>

          <JobBidsSection
            bids={quoteRecords}
            loading={bidsLoading}
            error={bidsError}
            fallback={useEmbeddedBids}
            colors={colors}
          />

          {packingFields.length > 0 && (
            <section style={{ marginBottom: 18 }}>
              <h3
                style={{
                  margin: "0 0 10px",
                  color: colors.textPrimary,
                  fontSize: 13,
                }}
              >
                Packing details
              </h3>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
                  gap: 8,
                }}
              >
                {packingFields.map(([label, value]) => (
                  <ModalField
                    key={label}
                    label={label}
                    value={value}
                    colors={colors}
                  />
                ))}
              </div>
            </section>
          )}
          {serviceFields.length > 0 && (
            <section style={{ marginBottom: 18 }}>
              <h3
                style={{
                  margin: "0 0 10px",
                  color: colors.textPrimary,
                  fontSize: 13,
                }}
              >
                Service details
              </h3>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
                  gap: 8,
                }}
              >
                {serviceFields.map(([label, value]) => (
                  <ModalField
                    key={label}
                    label={label}
                    value={value}
                    colors={colors}
                  />
                ))}
              </div>
            </section>
          )}

          <section>
            <h3
              style={{
                margin: "0 0 10px",
                color: colors.textPrimary,
                fontSize: 13,
              }}
            >
              Inventory ({(activeJob.inventory || []).length})
            </h3>
            {(activeJob.inventory || []).length ? (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
                  gap: 8,
                }}
              >
                {activeJob.inventory.map((item, index) => (
                  <InventoryItem
                    key={item._id || `${item.title}-${index}`}
                    item={item}
                    index={index}
                    colors={colors}
                  />
                ))}
              </div>
            ) : (
              <p style={{ margin: 0, color: colors.textMuted, fontSize: 12 }}>
                No inventory listed.
              </p>
            )}
          </section>
        </div>
        <div
          style={{
            padding: "12px 22px",
            textAlign: "right",
            borderTop: `1px solid ${colors.borderRow}`,
          }}
        >
          <button
            type="button"
            onClick={onClose}
            style={{
              padding: "9px 16px",
              borderRadius: 10,
              border: 0,
              background: colors.accentPrimary,
              color: colors.pageBg,
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

const JobCard = memo(function JobCard({ record, index, onOpen }) {
  const { colors } = useTheme();
  const [imgFailed, setImgFailed] = useState(false);
  const { job } = record;
  const hasBids = record.bidCount > 0;

  return (
    <article
      role="button"
      tabIndex={0}
      onClick={() => onOpen(job)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onOpen(job);
        }
      }}
      style={{
        background: colors.cardBg,
        border: `1px solid ${colors.borderMid}`,
        borderRadius: 16,
        overflow: "hidden",
        cursor: "pointer",
        transition: "border-color .2s, box-shadow .2s, transform .2s",
        boxShadow: "0 4px 18px rgba(0,0,0,.05)",
        animation: "fadeUp .28s ease both",
        animationDelay: `${Math.min(index, 9) * 28}ms`,
      }}
      onMouseEnter={(event) => {
        event.currentTarget.style.borderColor = colors.borderHover;
        event.currentTarget.style.transform = "translateY(-1px)";
      }}
      onMouseLeave={(event) => {
        event.currentTarget.style.borderColor = colors.borderMid;
        event.currentTarget.style.transform = "none";
      }}
    >
      <div
        style={{
          height: 3,
          background: `linear-gradient(90deg, ${colors.accentPrimary}, ${colors.accentQuaternary}, transparent)`,
        }}
      />
      <div
        style={{
          display: "flex",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 14,
          padding: "16px 18px",
        }}
      >
        {job.image && !imgFailed ? (
          <img
            src={job.image}
            alt=""
            loading="lazy"
            decoding="async"
            style={{
              width: 46,
              height: 46,
              flexShrink: 0,
              borderRadius: "50%",
              objectFit: "cover",
              border: `1.5px solid ${colors.borderAvatar}`,
            }}
            onError={() => setImgFailed(true)}
          />
        ) : (
          <div
            style={{
              width: 46,
              height: 46,
              flexShrink: 0,
              display: "grid",
              placeItems: "center",
              borderRadius: "50%",
              background: colors.avatarBg,
              border: `1.5px solid ${colors.borderAvatar}`,
              color: colors.avatarColor,
              fontSize: 13,
              fontWeight: 800,
            }}
          >
            {record.initials}
          </div>
        )}

        <div style={{ flex: "1 1 280px", minWidth: 0 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              flexWrap: "wrap",
            }}
          >
            <span
              style={{
                color: colors.textPrimary,
                fontSize: 15,
                fontWeight: 750,
              }}
            >
              {record.customerName}
            </span>
            {record.jobName && (
              <span
                style={{
                  padding: "3px 8px",
                  borderRadius: 8,
                  background: colors.inputBg,
                  border: `1px solid ${colors.borderSubtle}`,
                  color: colors.textMuted,
                  fontSize: 10,
                  fontFamily: "monospace",
                  fontWeight: 600,
                }}
              >
                {record.jobName}
              </span>
            )}
            <StatusBadge status={record.rawStatus} />
            <MoveBadge moveType={record.moveType} />
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 8,
              marginTop: 10,
              padding: "8px 11px",
              borderRadius: 10,
              background: colors.inputBg,
              border: `1px solid ${colors.borderSubtle}`,
              fontSize: 12,
            }}
          >
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                color: colors.textPrimary,
                fontWeight: 600,
                minWidth: 0,
              }}
            >
              <MapPin
                size={13}
                color={colors.accentPrimary}
                style={{ flexShrink: 0 }}
              />
              <span>{record.pickupLabel}</span>
            </span>
            <ArrowRight
              size={13}
              color={colors.textMuted}
              style={{ flexShrink: 0 }}
            />
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                color: colors.textSecondary,
                fontWeight: 600,
                minWidth: 0,
              }}
            >
              <span>{record.dropLabel}</span>
            </span>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "6px 12px",
              marginTop: 10,
            }}
          >
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                color: colors.textMuted,
                fontSize: 11,
              }}
            >
              <Calendar size={12} />
              Posted: {record.createdDateText}
            </span>
            {record.packingDateText && (
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  color: colors.textMuted,
                  fontSize: 11,
                }}
              >
                <Truck size={12} />
                Packing: {record.packingDateText}
              </span>
            )}
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {(record.services.length
                ? record.services
                : ["Moving service"]
              ).map((service) => (
                <span
                  key={service}
                  style={{
                    padding: "3px 9px",
                    borderRadius: 20,
                    background: colors.accentIconBg,
                    border: `1px solid ${colors.borderSubtle}`,
                    color: colors.textSecondary,
                    fontSize: 10,
                    fontWeight: 600,
                  }}
                >
                  {service}
                </span>
              ))}
            </div>
          </div>
        </div>

        <div
          style={{
            flexShrink: 0,
            display: "flex",
            flexDirection: "column",
            alignItems: "flex-end",
            gap: 8,
            marginLeft: "auto",
          }}
        >
          <div
            style={{
              padding: "6px 12px",
              borderRadius: 10,
              background: hasBids ? colors.accentIconBg : colors.inputBg,
              border: `1px solid ${hasBids ? colors.borderInput : colors.borderSubtle}`,
              textAlign: "center",
              minWidth: 68,
            }}
          >
            <div
              style={{
                fontSize: 17,
                fontWeight: 800,
                color: hasBids ? colors.accentPrimary : colors.textMuted,
                lineHeight: 1.1,
              }}
            >
              {record.bidCount}
            </div>
            <div style={{ color: colors.textFaint, fontSize: 10, marginTop: 2 }}>
              {record.bidCount === 1 ? "bid" : "bids"}
            </div>
          </div>
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              padding: "6px 10px",
              borderRadius: 8,
              background: colors.accentIconBg,
              border: `1px solid ${colors.borderInput}`,
              color: colors.accentPrimary,
              fontSize: 11,
              fontWeight: 700,
            }}
          >
            <Eye size={12} /> View details
          </span>
        </div>
      </div>
    </article>
  );
});

// ── Summary Bar ───────────────────────────────────────────────────────────────
const SummaryBar = memo(function SummaryBar({
  records,
  activeStat,
  onSelect,
}) {
  const { colors } = useTheme();
  const {
    total,
    inProgress,
    posted,
    totalBids,
    intercity,
    withinCity,
    withinComplex,
  } = useMemo(() => {
    const stats = {
      total: records.length,
      inProgress: 0,
      posted: 0,
      totalBids: 0,
      intercity: 0,
      withinCity: 0,
      withinComplex: 0,
    };
    for (const record of records) {
      if (record.rawStatus === "In Progress") stats.inProgress++;
      if (record.rawStatus === "Job Posted") stats.posted++;
      stats.totalBids += record.bidCount;
      if (record.moveType === "Intercity") stats.intercity++;
      if (record.moveType === "Within City") stats.withinCity++;
      if (record.moveType === "Within Complex") stats.withinComplex++;
    }
    return stats;
  }, [records]);

  const cells = [
    {
      key: "all",
      label: "Total Jobs",
      value: total,
      color: colors.accentPrimary,
      Icon: Briefcase,
    },
    {
      key: "inProgress",
      label: "In Progress",
      value: inProgress,
      color: colors.accentQuaternary,
      Icon: Clock,
    },
    {
      key: "posted",
      label: "Job Posted",
      value: posted,
      color: colors.accentSecondary,
      Icon: CheckCircle2,
    },
    {
      key: "withBids",
      label: "Total Bids",
      value: totalBids,
      color: colors.chipPaidColor,
      Icon: Gavel,
    },
    {
      key: "intercity",
      label: "Intercity",
      value: intercity,
      color: colors.accentSecondary,
      Icon: Truck,
    },
    {
      key: "withinCity",
      label: "Within City",
      value: withinCity,
      color: colors.accentPrimary,
      Icon: MapPin,
    },
    {
      key: "withinComplex",
      label: "Within Complex",
      value: withinComplex,
      color: colors.accentQuaternary,
      Icon: Building2,
    },
  ];

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit,minmax(130px,1fr))",
        gap: 10,
        marginBottom: 16,
      }}
    >
      {cells.map(({ key, label, value, color, Icon }) => {
        const selected = activeStat === key;
        return (
          <button
            type="button"
            key={key}
            aria-pressed={selected}
            title={`Filter by ${label}`}
            onClick={() => onSelect(key)}
            style={{
              appearance: "none",
              textAlign: "left",
              cursor: "pointer",
              background: selected ? colors.accentIconBg : colors.cardBg,
              border: `1px solid ${selected ? color : colors.borderMid}`,
              borderRadius: 14,
              padding: "13px 15px",
              transition:
                "background 0.2s ease, border-color 0.2s ease, transform 0.2s ease",
              boxShadow: selected ? `0 0 0 2px ${color}20` : "none",
            }}
            onMouseEnter={(event) => {
              event.currentTarget.style.transform = "translateY(-2px)";
            }}
            onMouseLeave={(event) => {
              event.currentTarget.style.transform = "none";
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 6,
              }}
            >
              <p
                style={{
                  fontSize: 22,
                  fontWeight: 800,
                  color,
                  letterSpacing: "-0.5px",
                  margin: 0,
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {value}
              </p>
              <Icon size={15} color={color} style={{ opacity: 0.85 }} />
            </div>
            <p
              style={{
                fontSize: 10,
                fontWeight: 600,
                fontFamily: "monospace",
                color: colors.textFaint,
                textTransform: "uppercase",
                letterSpacing: "0.06em",
                margin: "6px 0 0",
              }}
            >
              {label}
            </p>
          </button>
        );
      })}
    </div>
  );
});

async function fetchJobsPage(pageNumber, limit, signal) {
  const endpoint = `${BASE_URL2.replace(/\/$/, "")}/getLocations`;
  const response = await fetch(
    `${endpoint}?page=${pageNumber}&limit=${limit}`,
    { signal },
  );
  const result = await response.json();
  if (!response.ok || result?.success === false) {
    throw new Error(
      result?.message || `Could not load jobs (HTTP ${response.status}).`,
    );
  }
  if (!Array.isArray(result?.data)) {
    throw new Error("The jobs API returned an invalid data list.");
  }
  return result;
}

async function loadAllJobsProgressive({
  signal,
  silent = false,
  isCurrent,
  onState,
}) {
  let initialLoaded = false;
  try {
    // Show the first 10 jobs immediately instead of waiting for every page.
    const firstPage = await fetchJobsPage(1, JOBS_PER_PAGE, signal);
    if (!isCurrent()) return;

    let loadedRecords = mergeJobRecords(
      [],
      firstPage.data
        .filter((job) => job && typeof job === "object" && !Array.isArray(job))
        .map((job, index) => prepareJobRecord(job, index)),
    );
    const knownTotal = Number(
      firstPage.total ?? firstPage.totalJobs ?? firstPage.totalCount,
    );
    const initialTotal = Number.isFinite(knownTotal) ? knownTotal : null;
    const hasMore =
      firstPage.data.length <= JOBS_PER_PAGE &&
      pageCountFrom(firstPage, JOBS_PER_PAGE) > 1;

    if (!hasMore) {
      const finalTotal = initialTotal ?? loadedRecords.length;
      writeJobsCache(loadedRecords, finalTotal);
      onState({
        jobs: loadedRecords,
        serverTotal: finalTotal,
        loading: false,
        refreshing: false,
        loadingMore: false,
        error: null,
      });
      return;
    }

    initialLoaded = true;
    onState({
      ...(initialTotal !== null ? { serverTotal: initialTotal } : {}),
      ...(!silent
        ? {
            jobs: loadedRecords,
            page: 1,
            loading: false,
            refreshing: false,
          }
        : {}),
      loadingMore: true,
      error: null,
    });

    // Start at page 1 with the larger page size to avoid skipping jobs 11-100.
    const bulkFirst = await fetchJobsPage(1, BACKGROUND_PAGE_SIZE, signal);
    if (!isCurrent()) return;

    const bulkFirstRecords = mergeJobRecords(
      [],
      bulkFirst.data
        .filter((job) => job && typeof job === "object" && !Array.isArray(job))
        .map((job, index) => prepareJobRecord(job, index)),
    );
    loadedRecords =
      bulkFirstRecords.length >= loadedRecords.length
        ? bulkFirstRecords
        : mergeJobRecords(loadedRecords, bulkFirstRecords);

    const bulkTotalRaw = Number(
      bulkFirst.total ?? bulkFirst.totalJobs ?? bulkFirst.totalCount,
    );
    const bulkKnownTotal = Number.isFinite(bulkTotalRaw)
      ? bulkTotalRaw
      : initialTotal;
    onState({
      ...(!silent ? { jobs: loadedRecords } : {}),
      ...(bulkKnownTotal !== null ? { serverTotal: bulkKnownTotal } : {}),
    });

    const effectiveLimit = Math.max(
      1,
      Number(bulkFirst.limit) || bulkFirst.data.length || BACKGROUND_PAGE_SIZE,
    );
    const bulkPageCount = pageCountFrom(bulkFirst, effectiveLimit);

    for (
      let start = 2;
      start <= bulkPageCount;
      start += BACKGROUND_CONCURRENCY
    ) {
      const end = Math.min(start + BACKGROUND_CONCURRENCY - 1, bulkPageCount);
      const pages = await Promise.all(
        Array.from({ length: end - start + 1 }, (_, index) =>
          fetchJobsPage(start + index, BACKGROUND_PAGE_SIZE, signal),
        ),
      );
      if (!isCurrent()) return;

      const batchRecords = [];
      let runningOffset = loadedRecords.length;
      for (const pageResult of pages) {
        for (const job of pageResult.data) {
          if (job && typeof job === "object" && !Array.isArray(job)) {
            batchRecords.push(prepareJobRecord(job, runningOffset++));
          }
        }
      }
      if (batchRecords.length === 0) break;
      loadedRecords = mergeJobRecords(loadedRecords, batchRecords);
      if (!silent) onState({ jobs: loadedRecords });
    }

    if (!isCurrent()) return;
    const finalTotal =
      bulkKnownTotal !== null
        ? Math.max(bulkKnownTotal, loadedRecords.length)
        : loadedRecords.length;
    writeJobsCache(loadedRecords, finalTotal);
    onState({
      ...(silent ? { jobs: loadedRecords } : {}),
      serverTotal: finalTotal,
    });
  } catch (e) {
    if (isCurrent() && e?.name !== "AbortError") {
      onState({
        error:
          initialLoaded && !silent
            ? `Some additional jobs could not be loaded. Showing available jobs. ${e.message || ""}`
            : e.message || "Could not load jobs.",
      });
    }
  } finally {
    if (isCurrent()) {
      onState({
        loading: false,
        refreshing: false,
        loadingMore: false,
      });
    }
  }
}

// ── Main ──────────────────────────────────────────────────────────────────────
export default function JobsScreen() {
  const { colors, isDark } = useTheme();
  const [initialSnapshot] = useState(() => readJobsCache());
  const [jobs, setJobs] = useState(() => initialSnapshot?.records ?? []);
  const [loading, setLoading] = useState(() => !initialSnapshot);
  const [refreshing, setRefreshing] = useState(() =>
    Boolean(initialSnapshot?.shouldRevalidate),
  );
  const [error, setError] = useState(null);
  const [search, setSearch] = useState("");
  const [activeFilter, setActiveFilter] = useState("all");
  const [activeStat, setActiveStat] = useState("all");
  const [dateFilter, setDateFilter] = useState("all");
  const [customMonth, setCustomMonth] = useState(currentMonthInputValue);
  const [cityFilter, setCityFilter] = useState("");
  const [bidFilter, setBidFilter] = useState("withBids");
  const [page, setPage] = useState(1);
  const [loadingMore, setLoadingMore] = useState(false);
  const [serverTotal, setServerTotal] = useState(
    () => initialSnapshot?.serverTotal ?? null,
  );
  const [selectedJob, setSelectedJob] = useState(null);
  const requestRef = useRef(null);
  const listTopRef = useRef(null);
  const deferredSearch = useDeferredValue(search);
  const deferredCity = useDeferredValue(cityFilter);

  const applyFetchState = useCallback((patch) => {
    if ("jobs" in patch) setJobs(patch.jobs);
    if ("serverTotal" in patch) setServerTotal(patch.serverTotal);
    if ("page" in patch) setPage(patch.page);
    if ("loading" in patch) setLoading(patch.loading);
    if ("refreshing" in patch) setRefreshing(patch.refreshing);
    if ("loadingMore" in patch) setLoadingMore(patch.loadingMore);
    if ("error" in patch) setError(patch.error);
  }, []);

  const startFetch = useCallback(
    (silent = false) => {
      requestRef.current?.abort();
      const controller = new AbortController();
      requestRef.current = controller;
      const { signal } = controller;
      loadAllJobsProgressive({
        signal,
        silent,
        isCurrent: () => !signal.aborted && requestRef.current === controller,
        onState: applyFetchState,
      });
    },
    [applyFetchState],
  );

  const loadJobs = useCallback(
    (silent = false) => {
      modalBidsCache = null;
      setLoading(!silent);
      setRefreshing(silent);
      setLoadingMore(false);
      setError(null);
      if (!silent) setPage(1);
      startFetch(silent);
    },
    [startFetch],
  );

  useEffect(() => {
    if (initialSnapshot && !initialSnapshot.shouldRevalidate) {
      return () => requestRef.current?.abort();
    }
    startFetch(Boolean(initialSnapshot));
    return () => requestRef.current?.abort();
  }, [initialSnapshot, startFetch]);

  const cityOptions = useMemo(() => cityOptionsFromRecords(jobs), [jobs]);

  // Apply city, bid, date and search filters before paging.
  const baseFilteredJobs = useMemo(() => {
    const searchNorm = norm(deferredSearch);
    const cityNorm = norm(deferredCity);
    const dateRef = getDateFilterReference();
    return jobs.filter(
      (record) =>
        matchesDateRecord(record, dateFilter, customMonth, dateRef) &&
        matchesJobRecordFilters(
          record,
          searchNorm,
          cityNorm,
          bidFilter,
          activeFilter,
        ),
    );
  }, [
    jobs,
    dateFilter,
    customMonth,
    deferredSearch,
    deferredCity,
    bidFilter,
    activeFilter,
  ]);

  const filtered = useMemo(() => {
    if (activeStat === "all") return baseFilteredJobs;
    return baseFilteredJobs.filter((record) =>
      matchesStatRecord(record, activeStat),
    );
  }, [baseFilteredJobs, activeStat]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / JOBS_PER_PAGE));
  const currentPage = Math.min(page, totalPages);
  const startIndex = (currentPage - 1) * JOBS_PER_PAGE;
  const visibleJobs = useMemo(
    () => filtered.slice(startIndex, startIndex + JOBS_PER_PAGE),
    [filtered, startIndex],
  );
  const paginationItems = useMemo(
    () => getPaginationItems(currentPage, totalPages),
    [currentPage, totalPages],
  );

  const hasCustomFilters =
    Boolean(search.trim()) ||
    Boolean(cityFilter.trim()) ||
    bidFilter !== "withBids" ||
    dateFilter !== "all" ||
    activeFilter !== "all" ||
    activeStat !== "all";

  const changePage = useCallback(
    (nextPage) => {
      setPage(Math.max(1, Math.min(nextPage, totalPages)));
      const top = listTopRef.current?.getBoundingClientRect().top ?? 0;
      if (top < 0) {
        listTopRef.current.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      }
    },
    [totalPages],
  );

  const resetFilters = () => {
    setSearch("");
    setCityFilter("");
    setBidFilter("withBids");
    setDateFilter("all");
    setCustomMonth(currentMonthInputValue());
    setActiveFilter("all");
    setActiveStat("all");
    setPage(1);
  };

  const handleStatSelect = useCallback(
    (key) => {
      if (key === "withBids" && bidFilter === "withoutBids") {
        setBidFilter("withBids");
      }
      setActiveStat((current) =>
        current === key && key !== "all" ? "all" : key,
      );
      setPage(1);
    },
    [bidFilter],
  );

  const handleOpenJob = useCallback((job) => setSelectedJob(job), []);
  const handleCloseJob = useCallback(() => setSelectedJob(null), []);

  const filters = [
    { key: "all", label: "All", color: colors.accentPrimary },
    {
      key: "In Progress",
      label: "In Progress",
      color: colors.accentQuaternary,
    },
    { key: "Job Posted", label: "Job Posted", color: colors.accentSecondary },
    { key: "Intercity", label: "Intercity", color: colors.accentSecondary },
    { key: "Within City", label: "Within City", color: colors.accentPrimary },
    {
      key: "Within Complex",
      label: "Within Complex",
      color: colors.accentQuaternary,
    },
  ];

  const pageButtonBase = {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    minWidth: 32,
    height: 32,
    padding: "0 10px",
    borderRadius: 8,
    border: `1px solid ${colors.borderInput}`,
    background: colors.accentIconBg,
    color: colors.accentPrimary,
    fontSize: 12,
    fontWeight: 650,
    cursor: "pointer",
  };

  return (
    <div
      className="pine-all-jobs"
      style={{
        background: colors.pageBg,
        minHeight: "100vh",
        padding: "clamp(16px, 2.5vw, 32px)",
        transition: "background 0.25s ease",
      }}
    >
      <style>{`
        @keyframes skPulse { 0%,100%{opacity:.4} 50%{opacity:.8} }
        @keyframes fadeUp  { from{opacity:0;transform:translateY(8px)} to{opacity:1;transform:none} }
        @keyframes spin    { to{transform:rotate(360deg)} }
        .pine-all-jobs button:focus-visible, .pine-all-jobs article:focus-visible { outline: 2px solid ${colors.accentPrimary}; outline-offset: 2px; }
        .pine-all-jobs button:disabled { cursor: not-allowed !important; }
      `}</style>

      {/* Page Header Card */}
      <header
        style={{
          background: colors.cardBg,
          border: `1px solid ${colors.borderMid}`,
          borderRadius: 16,
          padding: "18px 20px",
          marginBottom: 16,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 14,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <div
            style={{
              width: 48,
              height: 48,
              borderRadius: 14,
              background: colors.accentIconBg,
              border: `1px solid ${colors.borderInput}`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}
          >
            <Briefcase size={22} color={colors.accentPrimary} />
          </div>
          <div>
            <h1
              style={{
                fontSize: 23,
                fontWeight: 800,
                color: colors.textPrimary,
                letterSpacing: "-0.4px",
                margin: 0,
              }}
            >
              All Jobs
            </h1>
            <p
              style={{
                fontSize: 12,
                color: colors.textMuted,
                margin: "4px 0 0",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              Showing {filtered.length ? startIndex + 1 : 0}–
              {Math.min(startIndex + JOBS_PER_PAGE, filtered.length)} of{" "}
              {filtered.length} matching{" "}
              {filtered.length === 1 ? "job" : "jobs"}
              {loadingMore &&
                (serverTotal !== null && serverTotal > jobs.length
                  ? ` · Loading (${jobs.length}/${serverTotal})…`
                  : " · Loading more…")}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => loadJobs(jobs.length > 0)}
          disabled={loading || refreshing}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 7,
            background: colors.accentIconBg,
            color: colors.accentPrimary,
            border: `1px solid ${colors.borderInput}`,
            borderRadius: 10,
            padding: "9px 14px",
            cursor: "pointer",
            fontSize: 12,
            fontWeight: 650,
            opacity: loading || refreshing ? 0.55 : 1,
          }}
        >
          <RefreshCw
            size={14}
            style={{
              animation: refreshing ? "spin 0.8s linear infinite" : "none",
            }}
          />
          {refreshing ? "Refreshing…" : "Refresh"}
        </button>
      </header>

      {/* Stats */}
      {!loading && (
        <SummaryBar
          records={baseFilteredJobs}
          activeStat={activeStat}
          onSelect={handleStatSelect}
        />
      )}

      {/* Dedicated Filter Toolbar */}
      <section
        aria-label="Job filters"
        style={{
          background: colors.cardBg,
          border: `1px solid ${colors.borderMid}`,
          borderRadius: 14,
          padding: 14,
          marginBottom: 16,
          display: "grid",
          gap: 12,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 10,
          }}
        >
          {/* Search */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              background: colors.inputBg,
              border: `1px solid ${search ? colors.accentPrimary : colors.borderInput}`,
              borderRadius: 10,
              padding: "8px 12px",
              flex: "1 1 250px",
              minWidth: 0,
            }}
          >
            <Search
              size={14}
              color={search ? colors.accentPrimary : colors.textMuted}
              style={{ flexShrink: 0 }}
            />
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              aria-label="Search jobs"
              placeholder="Search customer, job ID, city, or location…"
              style={{
                background: "transparent",
                border: "none",
                outline: "none",
                color: colors.textPrimary,
                fontSize: 12,
                flex: 1,
                minWidth: 0,
                fontFamily: "inherit",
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
                title="Clear search"
                style={{
                  border: 0,
                  background: "transparent",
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

          {/* City filter */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              minHeight: 38,
              padding: "5px 10px",
              border: `1px solid ${cityFilter ? colors.accentPrimary : colors.borderInput}`,
              borderRadius: 10,
              background: colors.inputBg,
              flex: "0 1 185px",
            }}
          >
            <MapPin
              size={14}
              color={cityFilter ? colors.accentPrimary : colors.textMuted}
              style={{ flexShrink: 0 }}
            />
            <input
              value={cityFilter}
              onChange={(event) => {
                setCityFilter(event.target.value);
                setPage(1);
              }}
              list="jobs-city-options"
              placeholder="All cities"
              aria-label="Filter by pickup or drop city"
              style={{
                background: "transparent",
                border: 0,
                outline: "none",
                color: colors.textPrimary,
                width: "100%",
                minWidth: 90,
                fontSize: 12,
                fontFamily: "inherit",
              }}
            />
            <datalist id="jobs-city-options">
              {cityOptions.map((city) => (
                <option key={city} value={city} />
              ))}
            </datalist>
            {cityFilter && (
              <button
                type="button"
                onClick={() => {
                  setCityFilter("");
                  setPage(1);
                }}
                aria-label="Clear city filter"
                title="Clear city"
                style={{
                  border: 0,
                  background: "transparent",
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

          {/* Bid filter */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              minHeight: 38,
              padding: "5px 10px",
              border: `1px solid ${bidFilter !== "all" ? colors.accentPrimary : colors.borderInput}`,
              borderRadius: 10,
              background: colors.inputBg,
            }}
          >
            <Gavel
              size={14}
              color={
                bidFilter !== "all" ? colors.accentPrimary : colors.textMuted
              }
            />
            <select
              value={bidFilter}
              onChange={(event) => {
                setBidFilter(event.target.value);
                if (activeStat === "withBids") setActiveStat("all");
                setPage(1);
              }}
              aria-label="Filter jobs by bids"
              style={{
                minWidth: 100,
                border: 0,
                outline: "none",
                background: "transparent",
                color: colors.textPrimary,
                colorScheme: isDark ? "dark" : "light",
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              <option
                value="withBids"
                style={{ background: colors.cardBg, color: colors.textPrimary }}
              >
                With bids
              </option>
              <option
                value="all"
                style={{ background: colors.cardBg, color: colors.textPrimary }}
              >
                All jobs
              </option>
              <option
                value="withoutBids"
                style={{ background: colors.cardBg, color: colors.textPrimary }}
              >
                Without bids
              </option>
            </select>
          </div>

          {/* Posted date filter */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              minHeight: 38,
              padding: "5px 10px",
              border: `1px solid ${dateFilter !== "all" ? colors.accentPrimary : colors.borderInput}`,
              borderRadius: 10,
              background: colors.inputBg,
              boxShadow:
                dateFilter !== "all"
                  ? `0 0 0 2px ${colors.accentPrimary}18`
                  : "none",
            }}
          >
            <Calendar
              size={14}
              color={
                dateFilter !== "all" ? colors.accentPrimary : colors.textMuted
              }
            />
            <span
              style={{ color: colors.textMuted, fontSize: 11, fontWeight: 650 }}
            >
              Posted
            </span>
            <select
              value={dateFilter}
              onChange={(event) => {
                setDateFilter(event.target.value);
                setPage(1);
              }}
              aria-label="Filter jobs by posted date"
              style={{
                minWidth: 105,
                border: 0,
                outline: "none",
                background: "transparent",
                color: colors.textPrimary,
                colorScheme: isDark ? "dark" : "light",
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              <option
                value="all"
                style={{ background: colors.cardBg, color: colors.textPrimary }}
              >
                All dates
              </option>
              <option
                value="today"
                style={{ background: colors.cardBg, color: colors.textPrimary }}
              >
                Today
              </option>
              <option
                value="yesterday"
                style={{ background: colors.cardBg, color: colors.textPrimary }}
              >
                Yesterday
              </option>
              <option
                value="thisMonth"
                style={{ background: colors.cardBg, color: colors.textPrimary }}
              >
                This month
              </option>
              <option
                value="thisYear"
                style={{ background: colors.cardBg, color: colors.textPrimary }}
              >
                This year
              </option>
              <option
                value="customMonth"
                style={{ background: colors.cardBg, color: colors.textPrimary }}
              >
                Choose month…
              </option>
            </select>
            {dateFilter === "customMonth" && (
              <input
                type="month"
                value={customMonth}
                onChange={(event) => {
                  setCustomMonth(event.target.value);
                  setPage(1);
                }}
                aria-label="Choose a month"
                style={{
                  width: 142,
                  border: `1px solid ${colors.borderInput}`,
                  borderRadius: 8,
                  padding: "6px 8px",
                  background: colors.cardBg,
                  color: colors.textPrimary,
                  colorScheme: isDark ? "dark" : "light",
                  fontSize: 12,
                  cursor: "pointer",
                }}
              />
            )}
          </div>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 8,
            paddingTop: 10,
            borderTop: `1px solid ${colors.borderSubtle}`,
          }}
        >
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {filters.map(({ key, label, color }) => (
              <button
                type="button"
                key={key}
                onClick={() => {
                  setActiveFilter(key);
                  setActiveStat("all");
                  setPage(1);
                }}
                aria-pressed={activeFilter === key}
                style={{
                  padding: "7px 14px",
                  borderRadius: 20,
                  cursor: "pointer",
                  fontSize: 11,
                  fontWeight: 700,
                  fontFamily: "monospace",
                  border:
                    activeFilter === key
                      ? `1px solid ${color}`
                      : `1px solid ${colors.borderSubtle}`,
                  background:
                    activeFilter === key ? `${color}18` : colors.accentIconBg,
                  color: activeFilter === key ? color : colors.textMuted,
                  transition: "all 0.15s",
                }}
              >
                {key === "all" ? `All (${filtered.length})` : label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={resetFilters}
            disabled={!hasCustomFilters}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              border: `1px solid ${hasCustomFilters ? colors.borderInput : colors.borderSubtle}`,
              borderRadius: 10,
              padding: "7px 12px",
              background: hasCustomFilters
                ? colors.accentIconBg
                : colors.inputBg,
              color: hasCustomFilters ? colors.accentPrimary : colors.textMuted,
              opacity: hasCustomFilters ? 1 : 0.55,
              cursor: "pointer",
              fontSize: 12,
              fontWeight: 600,
            }}
          >
            <RotateCcw size={13} /> Reset filters
          </button>
        </div>
      </section>

      {loadingMore && !loading && (
        <div
          role="status"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            marginBottom: 12,
            padding: "9px 12px",
            color: colors.textMuted,
            background: colors.cardBg,
            border: `1px solid ${colors.borderSubtle}`,
            borderRadius: 10,
            fontSize: 12,
          }}
        >
          <RefreshCw
            size={13}
            style={{
              animation: "spin 0.8s linear infinite",
              color: colors.accentPrimary,
            }}
          />
          Loading remaining jobs in background · {jobs.length}
          {serverTotal !== null ? ` / ${serverTotal}` : ""} loaded
          <span style={{ marginLeft: "auto", fontSize: 11 }}>
            Filters update as jobs arrive.
          </span>
        </div>
      )}

      {/* Error */}
      {error && !loading && (
        <div
          role="alert"
          style={{
            background: colors.chipRejectedBg,
            border: `1px solid ${colors.chipRejectedBorder}`,
            borderRadius: 12,
            padding: "16px 20px",
            marginBottom: 16,
            display: "flex",
            alignItems: "center",
            gap: 12,
          }}
        >
          <span
            style={{
              fontSize: 13,
              color: colors.chipRejectedColor,
              fontWeight: 600,
            }}
          >
            {jobs.length ? "Job load warning" : "Failed to load jobs"} — {error}
          </span>
          <button
            type="button"
            onClick={() => loadJobs()}
            style={{
              marginLeft: "auto",
              background: colors.chipRejectedBg,
              color: colors.chipRejectedColor,
              border: `1px solid ${colors.chipRejectedBorder}`,
              borderRadius: 8,
              padding: "6px 14px",
              cursor: "pointer",
              fontSize: 12,
              fontWeight: 600,
            }}
          >
            Retry
          </button>
        </div>
      )}

      {/* Cards */}
      <div
        ref={listTopRef}
        style={{ display: "flex", flexDirection: "column", gap: 12 }}
      >
        {loading ? (
          Array.from({ length: 5 }).map((_, i) => <JobCardSkeleton key={i} />)
        ) : filtered.length === 0 ? (
          <div
            style={{
              background: colors.cardBg,
              border: `1px solid ${colors.borderMid}`,
              borderRadius: 16,
              padding: "56px 32px",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 12,
              textAlign: "center",
            }}
          >
            <div
              style={{
                width: 58,
                height: 58,
                borderRadius: 16,
                background: colors.accentIconBg,
                border: `1px solid ${colors.borderInput}`,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Briefcase
                size={24}
                color={colors.accentPrimary}
                style={{ opacity: 0.6 }}
              />
            </div>
            <p
              style={{
                fontSize: 15,
                fontWeight: 700,
                color: colors.textPrimary,
                margin: 0,
              }}
            >
              {loadingMore ? "Finding matching jobs…" : "No matching jobs found"}
            </p>
            <p
              style={{
                fontSize: 12,
                color: colors.textMuted,
                margin: 0,
              }}
            >
              {loadingMore
                ? "More jobs are loading in the background."
                : "Try adjusting your search, city, or status filters."}
            </p>
            {hasCustomFilters && !loadingMore && (
              <button
                type="button"
                onClick={resetFilters}
                style={{
                  marginTop: 4,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "8px 14px",
                  borderRadius: 10,
                  border: `1px solid ${colors.borderInput}`,
                  background: colors.accentIconBg,
                  color: colors.accentPrimary,
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                <RotateCcw size={13} /> Reset filters
              </button>
            )}
          </div>
        ) : (
          visibleJobs.map((record, i) => (
            <JobCard
              key={record.rowKey}
              record={record}
              index={i}
              onOpen={handleOpenJob}
            />
          ))
        )}
      </div>

      {!loading && filtered.length > 0 && (
        <nav
          aria-label="Jobs pagination"
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 12,
            marginTop: 18,
            padding: "12px 15px",
            background: colors.cardBg,
            border: `1px solid ${colors.borderMid}`,
            borderRadius: 12,
          }}
        >
          <span
            style={{
              color: colors.textMuted,
              fontSize: 12,
              fontVariantNumeric: "tabular-nums",
            }}
          >
            Showing {startIndex + 1}–
            {Math.min(startIndex + JOBS_PER_PAGE, filtered.length)} of{" "}
            {filtered.length} {filtered.length === 1 ? "job" : "jobs"} · Page{" "}
            {currentPage} of {totalPages}
            {loadingMore ? " (loading more…)" : ""}
          </span>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 6,
            }}
          >
            <button
              type="button"
              onClick={() => changePage(currentPage - 1)}
              disabled={currentPage <= 1}
              aria-label="Previous page"
              style={{
                ...pageButtonBase,
                opacity: currentPage <= 1 ? 0.45 : 1,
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
                  style={{
                    ...pageButtonBase,
                    padding: "0 8px",
                    fontVariantNumeric: "tabular-nums",
                    background:
                      item === currentPage
                        ? colors.accentPrimary
                        : colors.accentIconBg,
                    color:
                      item === currentPage
                        ? colors.pageBg
                        : colors.accentPrimary,
                    borderColor:
                      item === currentPage
                        ? colors.accentPrimary
                        : colors.borderInput,
                  }}
                >
                  {item}
                </button>
              ) : (
                <span
                  key={item}
                  aria-hidden="true"
                  style={{
                    padding: "0 4px",
                    color: colors.textMuted,
                    fontSize: 12,
                    userSelect: "none",
                  }}
                >
                  …
                </span>
              ),
            )}

            <button
              type="button"
              onClick={() => changePage(currentPage + 1)}
              disabled={currentPage >= totalPages}
              aria-label="Next page"
              style={{
                ...pageButtonBase,
                opacity: currentPage >= totalPages ? 0.45 : 1,
              }}
            >
              Next <ChevronRight size={14} />
            </button>
          </div>
        </nav>
      )}

      {selectedJob && (
        <JobDetailsModal job={selectedJob} onClose={handleCloseJob} />
      )}
    </div>
  );
}

import { useEffect, useState, useRef } from "react";
import {
  Users,
  UserCheck,
  UserX,
  Clock,
  CalendarDays,
  CalendarRange,
  Calendar,
  Upload,
  Plus,
  Search,
  X,
  FileSpreadsheet,
  RefreshCw,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Download,
  Pencil,
} from "lucide-react";

import { useTheme } from "../context/ThemeContext";
import { useAuth } from "../context/AuthContext";

const API_URL = "https://pineapplebyele.com/pineverse-api/pineverse_vendor.php";

// The server remains the source of truth for the opaque login token.
// Check the protected, lightweight options endpoint while this screen is open.
const SESSION_CHECK_INTERVAL_MS = 30_000;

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

// Dropdown values are still loaded from MySQL through the API.
// Normalize only for comparison/display; always submit a real ENUM value.
const normalizeOption = (value) =>
  String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ");

const getStatusKey = (value) => {
  const key = normalizeOption(value);
  if (!key || key === "pending") return "pending";
  if (key === "accept" || key === "accepted") return "accept";
  if (key === "reject" || key === "rejected") return "reject";
  if (key === "onboard") return "on board";
  return key;
};

const getReasonKey = (value) => {
  const key = normalizeOption(value).replace(/\s*\/\s*/g, " / ");
  if (key === "ready for vrification") return "ready for verification";
  if (key === "onboard") return "on board";
  if (["reject / loss", "reject / lose"].includes(key)) return "reject / lost";
  if (["call not answer", "call not anser", "call not answered"].includes(key))
    return "call not answered";
  if (["call reject", "call rejected"].includes(key)) return "call rejected";
  if (["call back later", "call later"].includes(key)) return "call later";
  if (["call busy", "busy"].includes(key)) return "busy";
  return key;
};

const acceptedStatuses = ["accept", "on board"];
const rejectedStatuses = [
  "reject",
  "reject / lost",
  "reject for criminal appearance",
];

const isAcceptedStatus = (status) =>
  acceptedStatuses.includes(getStatusKey(status));
const isRejectedStatus = (status) =>
  rejectedStatuses.includes(getStatusKey(status));

// Prefer the canonical DB spelling when multiple aliases represent one choice.
const uniqueOptionsBy = (values, getKey) => {
  const unique = new Map();
  for (const raw of values) {
    const key = getKey(raw);
    if (!normalizeOption(raw) && key !== "pending") continue;
    if (!unique.has(key) || raw === key) unique.set(key, raw);
  }
  return [...unique.values()];
};

const getStatusOptions = (options) =>
  uniqueOptionsBy(
    options.filter((value) => normalizeOption(value)),
    getStatusKey,
  );

const getReasonOptions = (options) =>
  uniqueOptionsBy(
    options.filter((value) => normalizeOption(value)),
    getReasonKey,
  );

// Pending is shown once. If the DB has a pending ENUM, use it; otherwise
// preserve the existing NULL convention (the original schema allows NULL).
const resolveStatusValue = (status, options) => {
  const key = getStatusKey(status);
  return (
    options.find((value) => getStatusKey(value) === key) ??
    (key === "pending" ? null : status)
  );
};

const formatOptionLabel = (value) => {
  if (!normalizeOption(value)) return "";
  const key = getReasonKey(value);
  if (key === "accept" || key === "accepted") return "Accepted";
  if (key === "reject" || key === "rejected") return "Rejected";
  if (key === "pending") return "Pending";
  // Retain the legacy database value, but describe verified findings.
  if (key === "reject for criminal appearance") {
    return "Reject - Verified Criminal Background";
  }
  return key.replace(/(^|\s)\p{L}/gu, (letter) => letter.toUpperCase());
};

const getReasonLabel = (reason) =>
  reason === null || reason === undefined
    ? "—"
    : formatOptionLabel(reason) || "(Empty value)";

const isOptionList = (values) =>
  Array.isArray(values) &&
  values.length > 0 &&
  values.every((value) => typeof value === "string");

// These are business-rule identifiers, not a static dropdown list.
// Actual displayed choices and submitted values always come from the API.
const isRejectionReason = (value) =>
  ["reject / lost", "reject for criminal appearance"].includes(
    getReasonKey(value),
  );

const isAcceptanceReason = (value) =>
  ["site verification", "ready for verification", "on board"].includes(
    getReasonKey(value),
  );

// Call follow-up reasons belong to Pending only. This rule filters API
// values; it does NOT inject static options or submit unrecognized ENUMs.
const isCallFollowUpReason = (value) =>
  ["call not answered", "call later", "call rejected", "busy"].includes(
    getReasonKey(value),
  );

const getReasonOptionsForStatus = (status, options) => {
  const key = getStatusKey(status);
  return options.filter((value) => {
    if (key === "reject") return isRejectionReason(value);
    if (key === "accept") return isAcceptanceReason(value);
    if (key === "pending")
      return !isRejectionReason(value) && !isAcceptanceReason(value);
    // Preserve other legacy non-rejection reasons, but keep calls Pending-only.
    return !isRejectionReason(value) && !isCallFollowUpReason(value);
  });
};

const resolveReasonValue = (reason, options) => {
  if (reason === null || reason === undefined || !normalizeOption(reason))
    return null;
  return (
    options.find((value) => getReasonKey(value) === getReasonKey(reason)) ??
    reason
  );
};

const updateStatusAndReason = (previous, status, options) => {
  const allowedReasons = getReasonOptionsForStatus(status, options);
  const reason = resolveReasonValue(previous.reason, allowedReasons);
  return {
    ...previous,
    status,
    reason: reason !== null && allowedReasons.includes(reason) ? reason : null,
  };
};

const initialForm = {
  name: "",
  number: "",
  city: "",
  status: null,
  reason: null,
  remark: "",
};

export default function PineverseVendor() {
  const { colors, isDark } = useTheme();
  const auth = useAuth();
  const { user } = auth;
  const authReady = ![auth.loading, auth.isLoading, auth.initializing].some(
    (value) => value === true,
  );
  // The login API returns a 64-character opaque token.
  // If AuthContext uses another storage key, update this mapping only.
  const token =
    [
      auth.token,
      user?.token,
      user?.jwt_token,
      localStorage.getItem("token"),
      localStorage.getItem("jwt_token"),
      sessionStorage.getItem("token"),
      sessionStorage.getItem("jwt_token"),
    ].find(
      (value) => typeof value === "string" && /^[a-f0-9]{64}$/i.test(value),
    ) || "";
  const apiHeaders = (json = false) => ({
    ...(json ? { "Content-Type": "application/json" } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  });
  const canEdit = ["admin", "manager"].includes(
    String(user?.role || "")
      .trim()
      .toLowerCase(),
  );

  const [vendors, setVendors] = useState([]);
  const [statusOptions, setStatusOptions] = useState([]);
  const [reasonOptions, setReasonOptions] = useState([]);
  const [optionsReady, setOptionsReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [dateFilter, setDateFilter] = useState("all");
  const [cityFilter, setCityFilter] = useState("");

  const [showAddModal, setShowAddModal] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [showUploadModal, setShowUploadModal] = useState(false);

  const [selectedFile, setSelectedFile] = useState(null);
  const [form, setForm] = useState(initialForm);

  const filteredReasonOptions = getReasonOptionsForStatus(
    form.status,
    reasonOptions,
  );
  const existingReasonInvalid =
    optionsReady &&
    form.reason !== null &&
    !filteredReasonOptions.includes(form.reason);

  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [uploadPopup, setUploadPopup] = useState(null);

  const fileInputRef = useRef(null);
  const logoutStartedRef = useRef(false);
  const activeTokenRef = useRef(token);
  activeTokenRef.current = token;

  const [page, setPage] = useState(1);
  const pageSize = 10;

  // ==========================================
  // SESSION EXPIRY / AUTOMATIC LOGOUT
  // ==========================================

  const handleSessionExpired = () => {
    // Multiple requests may fail together. Logout only once, and never let
    // a late response for an older token sign out a newer authenticated user.
    if (logoutStartedRef.current || activeTokenRef.current !== token) return;
    logoutStartedRef.current = true;

    setVendors([]);
    setStatusOptions([]);
    setReasonOptions([]);
    setOptionsReady(false);
    setShowAddModal(false);
    setShowUploadModal(false);
    setSelectedFile(null);
    setForm(initialForm);
    setEditingId(null);
    setMessage("");
    setError("");
    setUploadPopup(null);

    try {
      // Reuse the existing AuthContext logout routine used by the sidebar.
      // The server already considers this session invalid, so do not wait
      // for a network logout to succeed before removing local access.
      const logoutResult = auth.logout?.();
      Promise.resolve(logoutResult).catch(() => {});
    } catch {
      // Continue with the local cleanup even if logout throws.
    } finally {
      for (const getStorage of [
        () => window.localStorage,
        () => window.sessionStorage,
      ]) {
        try {
          const storage = getStorage();
          ["token", "jwt_token", "user", "authUser"].forEach((key) =>
            storage.removeItem(key),
          );
        } catch {
          // A storage error must not prevent redirecting to login.
        }
      }

      // Replace history and reload auth state. Preserve unrelated settings
      // (for example theme) instead of clearing all browser storage.
      window.location.replace("/login");
    }
  };

  const requestVendorApi = async (url, options = {}) => {
    const requestIsStale = () =>
      logoutStartedRef.current ||
      activeTokenRef.current !== token ||
      options.signal?.aborted;

    if (requestIsStale()) return null;
    if (!token) {
      handleSessionExpired();
      return null;
    }

    const response = await fetch(url, { ...options, cache: "no-store" });
    if (requestIsStale()) return null;

    // Handle 401 even if a proxy returns an empty body or non-JSON response.
    if (response.status === 401) {
      handleSessionExpired();
      return null;
    }

    const result = await response.json();
    if (requestIsStale()) return null;

    // Also accept an explicit expiry response from older API versions.
    // An ordinary 403 role/permission rejection is NOT a session expiry.
    if (isExpiredSession(response, result)) {
      handleSessionExpired();
      return null;
    }

    return { response, result };
  };

  // ==========================================
  // FETCH ALL VENDORS
  // ==========================================

  const fetchVendors = async () => {
    if (logoutStartedRef.current) return;
    setLoading(true);
    setOptionsReady(false);
    setError("");

    try {
      const apiResult = await requestVendorApi(API_URL, {
        headers: apiHeaders(),
      });
      if (!apiResult) return;
      const { response, result } = apiResult;

      if (!response.ok || !result.success) {
        throw new Error(result.message || "Failed to fetch vendors");
      }

      if (!Array.isArray(result.data)) {
        throw new Error("Invalid vendor data received from API");
      }
      setVendors(result.data);

      const status = result.options?.status;
      const reason = result.options?.reason;
      if (!isOptionList(status) || !isOptionList(reason)) {
        throw new Error(
          "Unable to load status and reason options. Update the PHP API or refresh the list.",
        );
      }

      const nextStatusOptions = getStatusOptions(status);
      setStatusOptions(nextStatusOptions);
      setReasonOptions(getReasonOptions(reason));
      setStatusFilter((previous) =>
        previous === "all" ||
        previous === "pending" ||
        nextStatusOptions.some(
          (value) => `enum:${getStatusKey(value)}` === previous,
        )
          ? previous
          : "all",
      );
      setOptionsReady(true);
    } catch (err) {
      setError(err.message);
      setOptionsReady(false);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (authReady) fetchVendors();
  }, [token, authReady]);

  // Detect backend expiry even when the vendor screen is idle.
  // Recheck on focus/visibility because browsers may throttle background timers.
  useEffect(() => {
    if (!authReady || !token || logoutStartedRef.current) return;

    let controller = null;
    let disposed = false;

    const checkSession = async () => {
      if (disposed || controller || logoutStartedRef.current) return;
      const checkController = new AbortController();
      controller = checkController;

      try {
        await requestVendorApi(`${API_URL}?action=options`, {
          headers: apiHeaders(),
          signal: checkController.signal,
        });
      } catch {
        // Offline, aborted or temporary server failures are not proof of expiry.
        // Only a confirmed auth failure may automatically log out the user.
      } finally {
        if (controller === checkController) controller = null;
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") checkSession();
    };

    const timer = window.setInterval(checkSession, SESSION_CHECK_INTERVAL_MS);
    window.addEventListener("focus", checkSession);
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      disposed = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", checkSession);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      controller?.abort();
    };
  }, [token, authReady]);

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, dateFilter, cityFilter]);

  useEffect(() => {
    if (!message) return;

    const timer = setTimeout(() => {
      setMessage("");
    }, 5000);

    return () => clearTimeout(timer);
  }, [message]);

  // Only a completely successful import closes automatically.
  useEffect(() => {
    if (uploadPopup?.type !== "success") return;
    const timer = setTimeout(() => setUploadPopup(null), 4000);
    return () => clearTimeout(timer);
  }, [uploadPopup]);

  // ==========================================
  // MANUAL VENDOR ADD
  // ==========================================

  const openEdit = (vendor) => {
    setError("");
    setMessage("");
    setEditingId(vendor.id);
    setForm({
      name: vendor.name ?? "",
      number: String(vendor.number ?? ""),
      city: vendor.city ?? "",
      status: resolveStatusValue(vendor.status, statusOptions),
      reason: resolveReasonValue(vendor.reason, reasonOptions),
      remark: vendor.remark ?? "",
    });
    setShowAddModal(true);
  };

  const closeVendorForm = () => {
    setShowAddModal(false);
    setEditingId(null);
    setForm(initialForm);
    setError("");
  };

  const handleAddVendor = async (e) => {
    e.preventDefault();

    setError("");
    setMessage("");

    if (!/^[0-9]{10}$/.test(form.number)) {
      setError("Please enter a valid 10-digit mobile number");
      return;
    }

    if (saving) return;
    if (!optionsReady) {
      setError(
        "Status and reason options are unavailable. Please refresh and try again.",
      );
      return;
    }
    const statusToSave = resolveStatusValue(form.status, statusOptions);
    if (
      (statusToSave !== null && !statusOptions.includes(statusToSave)) ||
      (form.reason !== null && !filteredReasonOptions.includes(form.reason))
    ) {
      setError(
        "Please choose a reason allowed for the selected status, or clear the reason.",
      );
      return;
    }
    const isEditing = editingId !== null;
    if (!token) {
      handleSessionExpired();
      return;
    }
    if (!canEdit || !user?.id) {
      setError("Please sign in again with an Admin or Manager account.");
      return;
    }
    setSaving(true);

    try {
      const apiResult = await requestVendorApi(
        `${API_URL}?action=${isEditing ? "edit" : "add"}`,
        {
          method: "POST",
          headers: apiHeaders(true),
          body: JSON.stringify({
            ...form,
            status: statusToSave,
            reason: form.reason,
            ...(isEditing ? { id: editingId, edited_by: user.id } : {}),
          }),
        },
      );

      if (!apiResult) return;
      const { response, result } = apiResult;

      if (!response.ok || !result.success) {
        throw new Error(
          result.message ||
            (isEditing ? "Failed to update vendor" : "Failed to add vendor"),
        );
      }

      closeVendorForm();
      setMessage(
        isEditing ? "Vendor updated successfully" : "Vendor added successfully",
      );
      if (!isEditing) setPage(1);

      await fetchVendors();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  // ==========================================
  // EXCEL FILE SELECTION
  // ==========================================

  const selectFile = (file) => {
    if (!file) return;

    setError("");
    setUploadPopup(null);
    setSelectedFile(null);

    const extension = file.name.split(".").pop().toLowerCase();

    if (!["xlsx", "xls"].includes(extension)) {
      setUploadPopup({
        type: "error",
        title: "Upload rejected",
        message: "Only XLSX and XLS files are allowed.",
      });
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setUploadPopup({
        type: "error",
        title: "Upload rejected",
        message: "Maximum file size is 5 MB.",
      });
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    setSelectedFile(file);
  };

  // ==========================================
  // UPLOAD EXCEL FILE
  // ==========================================

  const handleUploadExcel = async () => {
    if (uploading) return;

    if (!selectedFile) {
      setUploadPopup({
        type: "error",
        title: "Upload rejected",
        message: "Please select an Excel file.",
      });
      return;
    }

    setUploading(true);
    setError("");
    setMessage("");
    setUploadPopup(null);

    try {
      const formData = new FormData();
      formData.append("file", selectedFile);

      const apiResult = await requestVendorApi(`${API_URL}?action=upload`, {
        method: "POST",
        headers: apiHeaders(),
        body: formData,
      });

      if (!apiResult) return;
      const { response, result } = apiResult;
      const hasCounts =
        Number.isInteger(result?.inserted) && Number.isInteger(result?.failed);
      const inserted = hasCounts ? result.inserted : 0;
      const failed = hasCounts ? result.failed : 0;
      const errors = Array.isArray(result?.errors) ? result.errors : [];
      const summary = hasCounts
        ? {
            total: result.total ?? inserted + failed,
            inserted,
            failed,
            errors,
          }
        : null;

      // Failed import: keep the upload dialog open for corrections.
      if (!response.ok || !result?.success || inserted === 0) {
        setUploadPopup({
          type: "error",
          title: "Upload rejected",
          message: result?.message || "No vendors were imported.",
          summary,
        });
        // If the server reports any saved rows, do not retry the whole file.
        if (inserted > 0) {
          setSelectedFile(null);
          if (fileInputRef.current) fileInputRef.current.value = "";
          setShowUploadModal(false);
          await fetchVendors();
        }
        return;
      }

      // Full or partial success: return to the vendor list immediately.
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      setShowUploadModal(false);
      setSearch("");
      setCityFilter("");
      setDateFilter("all");
      setStatusFilter("all");
      setPage(1);

      await fetchVendors();
      if (logoutStartedRef.current) return;

      setUploadPopup({
        type: failed > 0 ? "partial" : "success",
        title:
          failed > 0 ? "Upload partially successful" : "Upload successful!",
        message:
          failed > 0
            ? `${inserted} vendors added. ${failed} rows rejected. Correct and re-upload only the rejected rows.`
            : `${inserted} vendors imported successfully.`,
        summary,
      });
    } catch (err) {
      if (logoutStartedRef.current) return;
      // A lost response does not guarantee that the server rolled back.
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      setShowUploadModal(false);
      await fetchVendors();
      if (logoutStartedRef.current) return;
      setUploadPopup({
        type: "error",
        title: "Upload could not be confirmed",
        message:
          "Check the vendor list before trying again to avoid duplicate entries. " +
          (err?.message || "Unable to complete the request."),
      });
    } finally {
      setUploading(false);
    }
  };

  // ==========================================
  // DOWNLOAD EXCEL TEMPLATE
  // ==========================================

  const downloadTemplate = async () => {
    try {
      const XLSX = await import("xlsx");

      const data = [
        ["name", "number", "city", "status", "remark"],
        ["Rahul Sharma", "9876543210", "Mumbai", "", ""],
        ["Amit Kumar", "9876543211", "Delhi", "", ""],
      ];

      const worksheet = XLSX.utils.aoa_to_sheet(data);

      worksheet["!cols"] = [
        { wch: 25 },
        { wch: 18 },
        { wch: 20 },
        { wch: 15 },
        { wch: 30 },
      ];

      const workbook = XLSX.utils.book_new();

      XLSX.utils.book_append_sheet(workbook, worksheet, "Vendors");

      XLSX.writeFile(workbook, "vendor_template.xlsx");
    } catch {
      setError("Unable to download Excel template");
    }
  };

  // ==========================================
  // FILTER AND SEARCH
  // ==========================================

  // MySQL timezone-less timestamps are IST; offset timestamps are converted to IST.
  const dateFormatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const indiaDate = (date) => {
    const parts = Object.fromEntries(
      dateFormatter.formatToParts(date).map(({ type, value }) => [type, value]),
    );
    return `${parts.year}-${parts.month}-${parts.day}`;
  };
  const today = indiaDate(new Date());
  const shiftDate = (days) => {
    const date = new Date(`${today}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  };
  const yesterday = shiftDate(-1);
  const tomorrow = shiftDate(1);
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
  const weekStart = shiftDate(-((weekday + 6) % 7));
  const monthStart = `${today.slice(0, 7)}-01`;
  const matchesPeriod = (vendor, period) => {
    if (period === "all") return true;
    const raw = String(vendor.created_at ?? "").trim();
    let date = raw.slice(0, 10);
    if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw) && raw.length > 10) {
      const parsed = new Date(raw.replace(" ", "T"));
      if (Number.isNaN(parsed.getTime())) return false;
      date = indiaDate(parsed);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    if (period === "today") return date === today;
    if (period === "yesterday") return date === yesterday;
    if (period === "tomorrow") return date === tomorrow;
    if (period === "week") return date >= weekStart && date <= today;
    if (period === "month") return date >= monthStart && date <= today;
    return false;
  };
  const periodCards = [
    {
      key: "all",
      title: "All Time",
      icon: Users,
      detail: "All vendor records",
    },
    { key: "today", title: "Today", icon: CalendarDays, detail: today },
    {
      key: "week",
      title: "This Week",
      icon: CalendarRange,
      detail: `${weekStart} to ${today}`,
    },
    {
      key: "month",
      title: "This Month",
      icon: Calendar,
      detail: `${monthStart} to ${today}`,
    },
  ];
  const cities = [
    ...new Set(vendors.map((v) => String(v.city || "").trim()).filter(Boolean)),
  ].sort((a, b) => a.localeCompare(b));
  const filteredVendors = vendors.filter((vendor) => {
    const query = search.trim().toLowerCase();

    const matchesSearch = [
      vendor.name,
      vendor.number,
      vendor.city,
      vendor.status,
      vendor.reason,
      getReasonLabel(vendor.reason),
      vendor.remark,
      vendor.edited_by_name,
      vendor.edited_by,
    ].some((value) =>
      String(value || "")
        .toLowerCase()
        .includes(query),
    );

    const currentStatus = `enum:${getStatusKey(vendor.status)}`;

    const matchesStatus =
      statusFilter === "all" ||
      (statusFilter === "pending"
        ? !isAcceptedStatus(vendor.status) && !isRejectedStatus(vendor.status)
        : currentStatus === statusFilter);

    const matchesDate = matchesPeriod(vendor, dateFilter);
    const matchesCity =
      !cityFilter ||
      String(vendor.city || "")
        .trim()
        .toLowerCase()
        .includes(cityFilter.trim().toLowerCase());
    return matchesSearch && matchesStatus && matchesDate && matchesCity;
  });

  const totalPages = Math.max(1, Math.ceil(filteredVendors.length / pageSize));

  const currentPage = Math.min(page, totalPages);

  const paginatedVendors = filteredVendors.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize,
  );

  // ==========================================
  // STATISTICS
  // ==========================================

  const stats = [
    {
      title: "Total Vendors",
      value: filteredVendors.length,
      icon: Users,
      color: "#3b82f6",
    },
    {
      title: "Accepted",
      value: filteredVendors.filter((v) => isAcceptedStatus(v.status)).length,
      icon: UserCheck,
      color: "#16a34a",
    },
    {
      title: "Rejected",
      value: filteredVendors.filter((v) => isRejectedStatus(v.status)).length,
      icon: UserX,
      color: "#dc2626",
    },
    {
      title: "Pending / In Progress",
      value: filteredVendors.filter(
        (v) => !isAcceptedStatus(v.status) && !isRejectedStatus(v.status),
      ).length,
      icon: Clock,
      color: "#d97706",
    },
  ];

  const getStatus = (status) => {
    const color = isAcceptedStatus(status)
      ? "#16a34a"
      : isRejectedStatus(status)
        ? "#dc2626"
        : getStatusKey(status) !== "pending"
          ? "#2563eb"
          : "#d97706";
    return {
      label:
        getStatusKey(status) === "pending"
          ? "Pending"
          : formatOptionLabel(status) || "(Empty value)",
      color,
      background: `${color}15`,
    };
  };

  // ==========================================
  // THEME
  // ==========================================

  const cardStyle = {
    background: colors.cardBg ?? colors.userCardBg ?? colors.sidebarBg,
    borderColor: colors.borderSubtle,
    color: colors.textPrimary,
  };

  const inputStyle = {
    background: colors.inputBg ?? colors.accentIconBg,
    borderColor: colors.borderMid ?? colors.borderSubtle,
    color: colors.textPrimary,
    colorScheme: isDark ? "dark" : "light",
  };

  const primaryButtonStyle = {
    background: colors.accentIconBg,
    color: colors.accentPrimary,
    border: `1px solid ${colors.borderSubtle}`,
  };

  const inputClass =
    "w-full border rounded-lg px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-current/20";

  const renderError = () =>
    error && (
      <div className="flex items-start gap-2 p-3 rounded-lg bg-red-500/10 text-red-500 text-sm">
        <AlertCircle size={18} className="shrink-0" />
        <span>{error}</span>
        <button type="button" className="ml-auto" onClick={() => setError("")}>
          <X size={16} />
        </button>
      </div>
    );

  return (
    <div
      className="p-4 md:p-6 min-h-screen space-y-6"
      style={{
        background: colors.pageBg ?? colors.background ?? "transparent",
        color: colors.textPrimary,
      }}
    >
      {/* PAGE HEADER */}

      <div className="flex flex-wrap justify-between items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold">Vendor Management</h1>

          <p style={{ color: colors.textMuted }} className="text-sm mt-1">
            Upload, manage and track Pineverse vendors
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            onClick={downloadTemplate}
            style={cardStyle}
            className="flex items-center gap-2 px-4 py-2.5 border rounded-lg text-sm font-medium"
          >
            <Download size={17} />
            Template
          </button>

          <button
            onClick={() => {
              setError("");
              setUploadPopup(null);
              setSelectedFile(null);
              setShowUploadModal(true);
            }}
            style={primaryButtonStyle}
            className="flex items-center gap-2 px-4 py-2.5 hover:opacity-80 rounded-lg text-sm font-medium"
          >
            <Upload size={17} />
            Upload Excel
          </button>

          <button
            disabled={!optionsReady || !canEdit}
            onClick={() => {
              setError("");
              setEditingId(null);
              setForm({
                ...initialForm,
                status: resolveStatusValue(null, statusOptions),
              });
              setShowAddModal(true);
            }}
            style={primaryButtonStyle}
            className="flex items-center gap-2 px-4 py-2.5 hover:opacity-80 rounded-lg text-sm font-medium"
          >
            <Plus size={18} />
            Add Vendor
          </button>
        </div>
      </div>

      {/* SUCCESS MESSAGE */}

      {message && (
        <div className="flex items-center gap-3 p-4 rounded-lg bg-green-500/10 text-green-600">
          <CheckCircle2 size={20} />
          <span className="text-sm font-medium">{message}</span>
          <button onClick={() => setMessage("")} className="ml-auto">
            <X size={18} />
          </button>
        </div>
      )}

      {!showAddModal && !showUploadModal && renderError()}

      {/* CLICKABLE DATE SUMMARY CARDS */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        {periodCards.map((item) => {
          const Icon = item.icon;
          const selected = dateFilter === item.key;
          const count = vendors.filter((vendor) =>
            matchesPeriod(vendor, item.key),
          ).length;
          return (
            <button
              key={item.key}
              type="button"
              aria-pressed={selected}
              onClick={() => {
                setDateFilter(item.key);
                setPage(1);
              }}
              style={{
                ...cardStyle,
                borderColor: selected
                  ? colors.accentPrimary
                  : cardStyle.borderColor,
                background: selected
                  ? colors.accentIconBg
                  : cardStyle.background,
                boxShadow: selected
                  ? `inset 0 3px 0 ${colors.accentPrimary}`
                  : undefined,
              }}
              className="border rounded-xl p-4 text-left shadow-sm transition-all hover:opacity-80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium">{item.title}</span>
                <Icon size={20} style={{ color: colors.accentPrimary }} />
              </div>
              {loading ? (
                <div className="h-8 w-16 mt-2 rounded bg-gray-400/20 animate-pulse" />
              ) : (
                <div className="text-3xl font-bold mt-2 tabular-nums">
                  {count}
                </div>
              )}
              <p className="text-xs mt-2" style={{ color: colors.textMuted }}>
                {item.detail}
              </p>
            </button>
          );
        })}
      </div>
      {/* <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">
          Vendor summary ·{" "}
          {periodCards.find((item) => item.key === dateFilter)?.title ||
            (dateFilter === "yesterday" ? "Yesterday" : "Tomorrow")}
        </h2>
        <span className="text-xs" style={{ color: colors.textMuted }}>
          Summary follows all active filters
        </span>
      </div> */}

      {/* STATISTICS CARDS */}

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        {stats.map((item) => {
          const Icon = item.icon;

          return (
            <div
              key={item.title}
              style={cardStyle}
              className="border rounded-xl p-5 shadow-sm"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm opacity-60">{item.title}</p>

                  {loading ? (
                    <div className="h-8 w-16 mt-2 rounded bg-gray-400/20 animate-pulse" />
                  ) : (
                    <h2 className="text-3xl font-bold mt-2">{item.value}</h2>
                  )}
                </div>

                <div
                  className="p-3 rounded-xl"
                  style={{
                    color: item.color,
                    background: `${item.color}15`,
                  }}
                >
                  <Icon size={24} />
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* TABLE CARD */}

      <div
        style={cardStyle}
        className="border rounded-xl shadow-sm overflow-hidden"
      >
        {/* SEARCH AND FILTER */}

        <div
          className="p-4 flex flex-wrap items-center justify-between gap-3 border-b"
          style={{ borderColor: cardStyle.borderColor }}
        >
          <div className="relative w-full sm:w-80">
            <Search size={18} className="absolute left-3 top-3 opacity-50" />

            <input
              type="text"
              placeholder="Search vendor, city, status, reason..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={inputStyle}
              className={`${inputClass} pl-10`}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              list="vendor-cities"
              aria-label="Filter by city"
              placeholder="Search city..."
              value={cityFilter}
              onChange={(e) => setCityFilter(e.target.value)}
              style={inputStyle}
              className="border rounded-lg px-3 py-2.5 text-sm outline-none"
            />
            <datalist id="vendor-cities">
              {cities.map((city) => (
                <option key={city} value={city} />
              ))}
            </datalist>
            <select
              aria-label="Filter by creation date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              style={inputStyle}
              className="border rounded-lg px-3 py-2.5 text-sm outline-none"
            >
              <option value="all">All Dates</option>
              <option value="today">Today</option>
              <option value="yesterday">Yesterday</option>
              <option value="tomorrow">Tomorrow</option>
              <option value="week">This Week</option>
              <option value="month">This Month</option>
            </select>
            <button
              type="button"
              style={cardStyle}
              className="border rounded-lg px-3 py-2.5 text-sm"
              onClick={() => {
                setSearch("");
                setCityFilter("");
                setDateFilter("all");
                setStatusFilter("all");
                setPage(1);
              }}
            >
              Clear Filters
            </button>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              style={inputStyle}
              className="border rounded-lg px-3 py-2.5 text-sm outline-none"
            >
              <option value="all">All Status</option>
              <option value="pending">Pending / In Progress</option>
              {statusOptions
                .filter((value) => getStatusKey(value) !== "pending")
                .map((value) => (
                  <option
                    key={getStatusKey(value)}
                    value={`enum:${getStatusKey(value)}`}
                  >
                    {formatOptionLabel(value) || "(Empty value)"}
                  </option>
                ))}
            </select>

            <button
              onClick={fetchVendors}
              disabled={loading}
              style={cardStyle}
              className="border p-2.5 rounded-lg disabled:opacity-50"
              title="Refresh vendors"
            >
              <RefreshCw size={18} className={loading ? "animate-spin" : ""} />
            </button>
          </div>
        </div>

        {/* VENDOR TABLE */}

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left whitespace-nowrap">
            <thead
              style={{
                background: colors.accentIconBg,
              }}
            >
              <tr>
                {[
                  "Sr. No.",
                  "Vendor Name",
                  "Mobile Number",
                  "City",
                  "Status",
                  "Reason",
                  "Remark",
                  "Created At",
                  "Edited By",
                  "Actions",
                ].map((heading) => (
                  <th
                    key={heading}
                    className={`px-5 py-4 font-semibold opacity-70 ${
                      heading === "Sr. No." || heading === "Actions"
                        ? "text-center"
                        : ""
                    }`}
                  >
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>

            <tbody>
              {/* SKELETON LOADER */}

              {loading ? (
                Array.from({ length: 8 }).map((_, index) => (
                  <tr
                    key={index}
                    className="border-b animate-pulse"
                    style={{
                      borderColor: cardStyle.borderColor,
                    }}
                  >
                    {Array.from({ length: 10 }).map((_, cell) => (
                      <td key={cell} className="px-5 py-5">
                        <div className="h-4 rounded bg-gray-400/20 w-full min-w-12" />
                      </td>
                    ))}
                  </tr>
                ))
              ) : paginatedVendors.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-20 text-center">
                    <Users size={44} className="mx-auto opacity-25 mb-3" />

                    <p className="font-semibold">No vendors found</p>

                    <p className="text-sm opacity-50 mt-1">
                      Try changing the filters or add a new vendor
                    </p>
                  </td>
                </tr>
              ) : (
                paginatedVendors.map((vendor, index) => {
                  const status = getStatus(vendor.status);

                  return (
                    <tr
                      key={vendor.id}
                      className="border-b hover:bg-gray-500/5 transition-colors"
                      style={{
                        borderColor: cardStyle.borderColor,
                      }}
                    >
                      <td
                        className="px-5 py-4 text-center font-semibold tabular-nums"
                        style={{ color: colors.textMuted }}
                      >
                        {(currentPage - 1) * pageSize + index + 1}
                      </td>

                      <td className="px-5 py-4">
                        <div className="flex items-center gap-3">
                          {/* <div
                            style={{
                              background: colors.avatarBg,
                              color: colors.avatarColor,
                            }}
                            className="w-9 h-9 rounded-full flex items-center justify-center font-bold"
                          >
                            {vendor.name?.charAt(0).toUpperCase()}
                          </div> */}

                          <span className="font-medium">{vendor.name}</span>
                        </div>
                      </td>

                      <td className="px-5 py-4">{vendor.number}</td>

                      <td className="px-5 py-4">{vendor.city}</td>

                      <td className="px-5 py-4">
                        <span
                          style={{
                            color: status.color,
                            background: status.background,
                          }}
                          className="px-3 py-1.5 rounded-full text-xs font-semibold"
                        >
                          {status.label}
                        </span>
                      </td>

                      <td className="px-5 py-4 max-w-[220px] whitespace-normal">
                        {getReasonLabel(vendor.reason)}
                      </td>
                      <td className="px-5 py-4 max-w-[240px] whitespace-normal">
                        {vendor.remark || "—"}
                      </td>
                      <td className="px-5 py-4">{vendor.created_at || "—"}</td>
                      <td className="px-5 py-4">
                        {vendor.edited_by ? (
                          <div>
                            <p className="font-medium">
                              {vendor.edited_by_name || "Unknown user"}
                            </p>
                            <p
                              className="text-xs mt-1"
                              style={{ color: colors.textMuted }}
                            >
                              ID: {vendor.edited_by}
                            </p>
                          </div>
                        ) : (
                          <span style={{ color: colors.textMuted }}>—</span>
                        )}
                      </td>
                      <td className="px-5 py-4 text-center">
                        {canEdit && (
                          <button
                            type="button"
                            disabled={!optionsReady}
                            onClick={() => openEdit(vendor)}
                            style={primaryButtonStyle}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-full cursor-pointer transition-opacity hover:opacity-80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-40"
                            title={`Edit ${vendor.name}`}
                            aria-label={`Edit ${vendor.name}`}
                          >
                            <Pencil size={16} aria-hidden="true" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* PAGINATION */}

        {!loading && (
          <div className="flex flex-wrap justify-between items-center gap-3 p-4">
            <p className="text-sm opacity-60">
              Showing{" "}
              {filteredVendors.length === 0
                ? 0
                : (currentPage - 1) * pageSize + 1}{" "}
              to {Math.min(currentPage * pageSize, filteredVendors.length)} of{" "}
              {filteredVendors.length} vendors
            </p>

            <div className="flex items-center gap-2">
              <button
                disabled={currentPage === 1}
                onClick={() => setPage(currentPage - 1)}
                style={cardStyle}
                className="px-3 py-2 border rounded-lg text-sm disabled:opacity-30"
              >
                Previous
              </button>

              <span className="text-sm px-2">
                {currentPage} / {totalPages}
              </span>

              <button
                disabled={currentPage === totalPages}
                onClick={() => setPage(currentPage + 1)}
                style={cardStyle}
                className="px-3 py-2 border rounded-lg text-sm disabled:opacity-30"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ADD VENDOR MODAL */}

      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-label={editingId !== null ? "Edit vendor" : "Add vendor"}
            style={cardStyle}
            className="w-full max-w-lg rounded-2xl border shadow-xl p-6 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex justify-between items-center mb-5">
              <div>
                <h2 className="text-xl font-bold">
                  {editingId !== null ? "Edit Vendor" : "Add New Vendor"}
                </h2>

                <p style={{ color: colors.textMuted }} className="text-sm mt-1">
                  {editingId !== null
                    ? `Update vendor #${editingId} · Editing as ${user?.name || "User"}`
                    : "Enter vendor information manually"}
                </p>
              </div>

              <button disabled={saving} onClick={closeVendorForm}>
                <X size={22} />
              </button>
            </div>

            <form onSubmit={handleAddVendor} className="space-y-4">
              {renderError()}

              <div>
                <label className="text-sm font-medium block mb-2">
                  Vendor Name *
                </label>

                <input
                  required
                  maxLength={150}
                  style={inputStyle}
                  className={inputClass}
                  placeholder="Enter vendor name"
                  value={form.name}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      name: e.target.value,
                    })
                  }
                />
              </div>

              <div>
                <label className="text-sm font-medium block mb-2">
                  Mobile Number *
                </label>

                <input
                  required
                  type="tel"
                  maxLength={10}
                  style={inputStyle}
                  className={inputClass}
                  placeholder="Enter 10-digit mobile number"
                  value={form.number}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      number: e.target.value.replace(/\D/g, ""),
                    })
                  }
                />
              </div>

              <div>
                <label className="text-sm font-medium block mb-2">City *</label>

                <input
                  required
                  maxLength={100}
                  style={inputStyle}
                  className={inputClass}
                  placeholder="Enter city"
                  value={form.city}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      city: e.target.value,
                    })
                  }
                />
              </div>

              <div>
                <label className="text-sm font-medium block mb-2">Status</label>

                <select
                  style={inputStyle}
                  className={inputClass}
                  disabled={!optionsReady || saving}
                  value={
                    getStatusKey(form.status) === "pending"
                      ? ""
                      : `enum:${form.status}`
                  }
                  onChange={(e) => {
                    const nextStatus =
                      e.target.value === ""
                        ? resolveStatusValue(null, statusOptions)
                        : e.target.value.slice(5);

                    setForm((previous) =>
                      updateStatusAndReason(
                        previous,
                        nextStatus,
                        reasonOptions,
                      ),
                    );
                  }}
                >
                  <option value="">Pending</option>
                  {statusOptions
                    .filter((value) => getStatusKey(value) !== "pending")
                    .map((value) => (
                      <option key={getStatusKey(value)} value={`enum:${value}`}>
                        {formatOptionLabel(value) || "(Empty value)"}
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="vendor-reason"
                  className="text-sm font-medium block mb-2"
                >
                  Reason
                </label>
                <select
                  id="vendor-reason"
                  style={inputStyle}
                  className={`${inputClass} cursor-pointer`}
                  disabled={!optionsReady || saving}
                  value={
                    form.reason === null || existingReasonInvalid
                      ? ""
                      : `enum:${form.reason}`
                  }
                  onChange={(e) =>
                    setForm((previous) => ({
                      ...previous,
                      reason:
                        e.target.value === "" ? null : e.target.value.slice(5),
                    }))
                  }
                >
                  <option value="">Select reason</option>
                  {filteredReasonOptions.map((value) => (
                    <option key={value} value={`enum:${value}`}>
                      {formatOptionLabel(value) || "(Empty value)"}
                    </option>
                  ))}
                </select>
                {existingReasonInvalid && (
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-amber-600">
                    <span>
                      Existing reason ({getReasonLabel(form.reason)}) is not
                      allowed for this status. Choose a new reason or clear it.
                    </span>
                    <button
                      type="button"
                      disabled={saving}
                      className="underline cursor-pointer"
                      onClick={() =>
                        setForm((previous) => ({ ...previous, reason: null }))
                      }
                    >
                      Clear reason
                    </button>
                  </div>
                )}
                {optionsReady && filteredReasonOptions.length === 0 && (
                  <p
                    className="mt-2 text-xs"
                    style={{ color: colors.textMuted }}
                  >
                    No reason options are configured for this status.
                  </p>
                )}
              </div>

              <div>
                <label className="text-sm font-medium block mb-2">Remark</label>

                <textarea
                  rows={3}
                  style={inputStyle}
                  className={inputClass}
                  placeholder="Enter remark"
                  value={form.remark}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      remark: e.target.value,
                    })
                  }
                />
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={closeVendorForm}
                  style={cardStyle}
                  className="flex-1 border py-3 rounded-lg text-sm font-medium"
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={saving || !optionsReady}
                  style={primaryButtonStyle}
                  className="flex-1 flex justify-center items-center gap-2 hover:opacity-80 py-3 rounded-lg text-sm font-medium disabled:opacity-50"
                >
                  {saving && <Loader2 size={18} className="animate-spin" />}

                  {saving
                    ? "Saving..."
                    : editingId !== null
                      ? "Update Vendor"
                      : "Save Vendor"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EXCEL UPLOAD MODAL */}

      {showUploadModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Upload Excel"
            style={cardStyle}
            className="w-full max-w-xl rounded-2xl border shadow-xl p-6 space-y-5 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex justify-between items-center">
              <div>
                <h2 className="text-xl font-bold">Upload Vendor Excel</h2>

                <p style={{ color: colors.textMuted }} className="text-sm mt-1">
                  Import multiple vendors at once
                </p>
              </div>

              <button
                disabled={uploading}
                onClick={() => {
                  setShowUploadModal(false);
                  setError("");
                }}
              >
                <X size={22} />
              </button>
            </div>

            {renderError()}

            {/* DROPZONE */}

            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls"
              className="hidden"
              onChange={(e) => selectFile(e.target.files?.[0])}
            />

            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();

                if (!uploading) {
                  selectFile(e.dataTransfer.files?.[0]);
                }
              }}
              className="w-full border-2 border-dashed border-green-500/40 rounded-xl p-8 text-center hover:bg-green-500/5 transition-all"
            >
              <FileSpreadsheet
                size={48}
                className="mx-auto text-green-600 mb-4"
              />

              <p className="font-semibold">Click to upload or drag and drop</p>

              <p className="text-sm opacity-50 mt-2">
                XLSX or XLS files (Maximum 5 MB)
              </p>
            </button>

            {/* SELECTED FILE */}

            {selectedFile && (
              <div className="flex items-center gap-3 border border-green-500/20 bg-green-500/5 rounded-lg p-3">
                <FileSpreadsheet
                  size={30}
                  className="text-green-600 shrink-0"
                />

                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold truncate">
                    {selectedFile.name}
                  </p>

                  <p className="text-xs opacity-60 mt-1">
                    {(selectedFile.size / 1024).toFixed(2)} KB
                  </p>
                </div>

                <button
                  disabled={uploading}
                  onClick={() => {
                    setSelectedFile(null);

                    if (fileInputRef.current) {
                      fileInputRef.current.value = "";
                    }
                  }}
                >
                  <X size={18} />
                </button>
              </div>
            )}

            {/* TEMPLATE INFO */}

            <div
              style={{
                background: colors.accentIconBg,
                color: colors.textPrimary,
              }}
              className="p-4 rounded-lg"
            >
              <p
                style={{ color: colors.accentPrimary }}
                className="text-sm font-semibold"
              >
                Required Excel format
              </p>

              <p className="text-xs mt-2 opacity-80">
                name, number, city, status, remark
              </p>

              <p className="text-xs opacity-60 mt-1">
                Status and remark are optional.
              </p>

              <button
                onClick={downloadTemplate}
                style={{ color: colors.accentPrimary }}
                className="flex items-center gap-2 text-sm font-medium mt-3"
              >
                <Download size={16} />
                Download Sample Excel
              </button>
            </div>

            {/* MODAL BUTTONS */}

            <div className="flex gap-3">
              <button
                disabled={uploading}
                onClick={() => {
                  setShowUploadModal(false);
                  setError("");
                }}
                style={cardStyle}
                className="flex-1 border rounded-lg py-3 text-sm font-medium"
              >
                Cancel
              </button>

              <button
                disabled={uploading || !selectedFile}
                onClick={handleUploadExcel}
                style={primaryButtonStyle}
                className="flex-1 flex items-center justify-center gap-2 hover:opacity-80 rounded-lg py-3 text-sm font-medium disabled:opacity-50"
              >
                {uploading ? (
                  <Loader2 size={18} className="animate-spin" />
                ) : (
                  <Upload size={18} />
                )}

                {uploading ? "Uploading..." : "Upload Vendors"}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* EXCEL UPLOAD STATUS POPUP */}
      {uploadPopup && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="upload-status-title"
            aria-describedby="upload-status-message"
            style={cardStyle}
            className="w-full max-w-md rounded-2xl border shadow-2xl p-6 max-h-[90vh] overflow-y-auto"
            onKeyDown={(e) => {
              if (e.key === "Escape") setUploadPopup(null);
            }}
          >
            <div className="flex flex-col items-center text-center gap-3">
              <div
                className={`w-20 h-20 rounded-full flex items-center justify-center ${
                  uploadPopup.type === "success"
                    ? "bg-green-500/15 text-green-500"
                    : uploadPopup.type === "partial"
                      ? "bg-amber-500/15 text-amber-500"
                      : "bg-red-500/15 text-red-500"
                }`}
              >
                {uploadPopup.type === "success" ? (
                  <CheckCircle2 size={44} strokeWidth={1.8} />
                ) : uploadPopup.type === "partial" ? (
                  <AlertCircle size={44} strokeWidth={1.8} />
                ) : (
                  <UserX size={42} strokeWidth={1.8} />
                )}
              </div>
              <h2 id="upload-status-title" className="text-xl font-bold">
                {uploadPopup.title}
              </h2>
              <p
                id="upload-status-message"
                className="text-sm leading-relaxed"
                style={{ color: colors.textMuted }}
              >
                {uploadPopup.message}
              </p>
            </div>

            {uploadPopup.summary && (
              <div className="mt-5 space-y-4">
                <div className="grid grid-cols-3 gap-2 text-center">
                  {[
                    [
                      "Total",
                      uploadPopup.summary.total,
                      "bg-blue-500/10 text-blue-500",
                    ],
                    [
                      "Inserted",
                      uploadPopup.summary.inserted,
                      "bg-green-500/10 text-green-500",
                    ],
                    [
                      "Failed",
                      uploadPopup.summary.failed,
                      "bg-red-500/10 text-red-500",
                    ],
                  ].map(([label, count, styleClass]) => (
                    <div key={label} className={`rounded-xl p-3 ${styleClass}`}>
                      <p className="text-xs font-medium">{label}</p>
                      <p className="text-2xl font-bold mt-1">{count}</p>
                    </div>
                  ))}
                </div>
                {uploadPopup.summary.errors.length > 0 && (
                  <div className="rounded-xl bg-red-500/10 p-3 max-h-40 overflow-y-auto">
                    <p className="text-sm font-semibold text-red-500 mb-2">
                      Rejected rows
                    </p>
                    {uploadPopup.summary.errors.map((item, index) => (
                      <p key={index} className="text-xs text-red-500 py-1">
                        Row {item.row}: {item.message}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              autoFocus
              onClick={() => setUploadPopup(null)}
              style={primaryButtonStyle}
              className="mt-6 w-full rounded-xl py-3 font-semibold text-sm hover:opacity-80"
            >
              {showUploadModal ? "Try Again" : "Back to Vendors"}
            </button>
            {uploadPopup.type === "success" && (
              <p
                className="text-xs text-center mt-3"
                style={{ color: colors.textMuted }}
              >
                Automatically returning to the vendor list...
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

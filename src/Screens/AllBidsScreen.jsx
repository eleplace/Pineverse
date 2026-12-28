import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  RefreshCw,
  AlertCircle,
  Gavel,
  Eye,
  X,
  Search,
  MapPin,
  TrendingDown,
  TrendingUp,
  Activity,
  CheckCircle2,
  XCircle,
  Timer,
  Users,
  Package,
  Truck,
  IndianRupee,
  ArrowRight,
  Wallet,
} from "lucide-react";
import { BASE_URL2 } from "../api/config";
import { useTheme } from "../context/ThemeContext";

// CRM history includes expired and non-expired bids.
const isAcceptedBid = (bid) => decisionOf(bid).key === "accepted";
const isExpiredBid = (bid) => !isAcceptedBid(bid) && bid.isExpired === true;
const isNotExpiredBid = (bid) => isAcceptedBid(bid) || bid.isExpired === false;
const expiryLabel = (bid) => isAcceptedBid(bid) ? "Confirmed" : isExpiredBid(bid) ? "Expired" : isNotExpiredBid(bid) ? "Not expired" : "Unknown";
const present = (value) =>
  value !== null &&
  value !== undefined &&
  !(typeof value === "string" && !value.trim()) &&
  !(Array.isArray(value) && value.length === 0);

const first = (...values) => values.find(present);
const asText = (value) => {
  if (!present(value)) return "—";
  if (Array.isArray(value)) return value.map(asText).join(", ");
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "object") return "—";
  return String(value).trim();
};
const normalized = (value) =>
  String(value ?? "")
    .trim()
    .toLowerCase();
const humanize = (value) =>
  present(value)
    ? String(value)
        .replace(/_/g, " ")
        .replace(/^./, (c) => c.toUpperCase())
    : "—";
const numeric = (value) => {
  if (!present(value)) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};
const amountOf = (bid) =>
  first(
    bid.quotation,
    bid.amount,
    bid.bid_amount,
    bid.price,
    bid.quote,
    bid.costBreakdown?.totalAmount,
  );
const amountNumber = (bid) => numeric(amountOf(bid));
const currency = (value) => {
  const n = numeric(value);
  return n === null
    ? "—"
    : new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
      }).format(n);
};
const dateText = (value, dateOnly = false) => {
  if (!present(value)) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return asText(value);
  return date.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    ...(dateOnly ? {} : { hour: "2-digit", minute: "2-digit" }),
  });
};
const timestamp = (bid) => {
  const t = new Date(
    first(bid.submittedAt, bid.createdAt, bid.created_at, bid.date, 0),
  ).getTime();
  return Number.isFinite(t) ? t : 0;
};
const bidIdOf = (bid) => first(bid._id, bid.id, bid.bid_id);
const jobIdOf = (bid) =>
  first(bid.jobId, bid.job_id, bid.location_id, bid.locationId, bid.job?._id);
const jobNameOf = (bid) =>
  first(bid.jobName, bid.job?.jobName, bid.job_name, jobIdOf(bid));
const jobDetailsOf = (bid) => bid.jobDetails ?? bid.job?.jobDetails ?? {};
const serviceDetailsOf = (bid) =>
  bid.serviceDetails ?? bid.job?.serviceDetails ?? {};
const inventoryOf = (bid) => {
  const items = bid.inventory ?? bid.job?.inventory;
  return Array.isArray(items) ? items : [];
};
const noteOf = (bid) =>
  first(
    bid.noteToCustomer,
    bid.note,
    bid.message,
    bid.description,
    bid.remarks,
    bid.comment,
  );

// API convention: bidder creates the quote; recipient is the job/customer.
const vendorOf = (bid) => ({
  name: first(
    bid.vendor_name,
    bid.vendorName,
    bid.bidder_name,
    bid.bidderName,
    bid.vendor?.fullname,
    bid.vendor?.name,
    bid.name,
  ),
  phone: first(
    bid.vendor_phone,
    bid.vendorPhone,
    bid.vendor?.phone_number,
    bid.phone,
  ),
  email: first(bid.vendor_email, bid.vendorEmail, bid.vendor?.email, bid.email),
  id: first(bid.bidderId, bid.vendor_id, bid.vendor?.user_id),
});
const customerOf = (bid) => ({
  name: first(
    bid.recipientDetails?.name,
    bid.customer_name,
    bid.customerName,
    bid.customer?.fullname,
    bid.customer?.name,
    bid.recipientName,
  ),
  phone: first(
    bid.recipientDetails?.phone,
    bid.customer_phone,
    bid.customer?.phone_number,
  ),
  email: first(
    bid.recipientDetails?.email,
    bid.customer_email,
    bid.customer?.email,
  ),
  id: first(bid.recipientId, bid.customer_id, bid.customer?.user_id),
});
const addressOf = (bid, type) => {
  const direct = bid[type] && typeof bid[type] === "object" ? bid[type] : {};
  const nested =
    bid.job?.[type] && typeof bid.job[type] === "object" ? bid.job[type] : {};
  return {
    location: first(
      direct.location,
      nested.location,
      bid[`${type}_location`],
      typeof bid[type] === "string" ? bid[type] : undefined,
    ),
    city: first(
      direct.city,
      nested.city,
      bid[`${type}_city`],
      type === "pickup" ? bid.jobCity : bid.jobDropCity,
    ),
    state: first(direct.state, nested.state, bid[`${type}_state`]),
    pincode: first(direct.pincode, nested.pincode, bid[`${type}_pincode`]),
    addressLine1: first(direct.addressLine1, nested.addressLine1),
    addressLine2: first(direct.addressLine2, nested.addressLine2),
  };
};
const routeText = (address) =>
  asText(
    first(
      address.location,
      [
        address.addressLine1,
        address.addressLine2,
        address.city,
        address.state,
        address.pincode,
      ]
        .filter(present)
        .map(asText)
        .join(", "),
      address.city,
    ),
  );

// status is "Negotiable"/"Non-Negotiable" in the supplied API.
// activeStatus is the bid decision; ActiveUserStatus is the job lifecycle.
function decisionOf(bid) {
  const active = normalized(bid.activeStatus ?? bid.active_status);
  const legacy = normalized(bid.bid_status ?? bid.bidStatus ?? bid.status);
  const lifecycle = normalized(bid.ActiveUserStatus);
  const status = active || legacy;
  if (["accepted", "approved", "accept"].includes(status)) {
    return { key: "accepted", label: "Accepted" };
  }
  if (["rejected", "declined", "reject"].includes(status)) {
    return { key: "rejected", label: "Rejected" };
  }
  if (["cancelled", "canceled", "withdrawn"].includes(status)) {
    return { key: "cancelled", label: humanize(status) };
  }
  if (["negotiate", "negotiating", "negotiation"].includes(status)) {
    return { key: "pending", label: "Negotiating" };
  }
  // Use lifecycle as fallback only when a real bid decision is absent.
  if (!active) {
    if (["completed", "in progress", "accepted"].includes(lifecycle))
      return { key: "accepted", label: "Accepted" };
    if (["rejected", "declined"].includes(lifecycle))
      return { key: "rejected", label: "Rejected" };
    if (["cancelled", "canceled", "withdrawn"].includes(lifecycle))
      return { key: "cancelled", label: humanize(lifecycle) };
  }
  if (
    ["sent", "quote sent", "submitted"].includes(status) ||
    lifecycle === "quote sent"
  )
    return { key: "pending", label: "Quote Sent" };
  return { key: "pending", label: "Pending" };
}
function decisionMeta(bid, colors) {
  const decision = decisionOf(bid);
  if (decision.key === "accepted")
    return {
      ...decision,
      color: colors.chipVerifiedColor,
      bg: colors.chipVerifiedBg,
      border: colors.chipVerifiedBorder,
      Icon: CheckCircle2,
    };
  if (decision.key === "rejected")
    return {
      ...decision,
      color: colors.chipRejectedColor,
      bg: colors.chipRejectedBg,
      border: colors.chipRejectedBorder,
      Icon: XCircle,
    };
  if (decision.key === "cancelled")
    return {
      ...decision,
      color: colors.textMuted,
      bg: colors.userCardBg ?? colors.accentIconBg,
      border: colors.borderSubtle,
      Icon: XCircle,
    };
  return {
    ...decision,
    color: colors.chipPendingColor,
    bg: colors.chipPendingBg,
    border: colors.chipPendingBorder,
    Icon: Timer,
  };
}
function searchableText(bid) {
  const vendor = vendorOf(bid),
    customer = customerOf(bid);
  const pickup = addressOf(bid, "pickup"),
    drop = addressOf(bid, "drop");
  return [
    ...Object.values(vendor),
    ...Object.values(customer),
    ...Object.values(pickup),
    ...Object.values(drop),
    bidIdOf(bid),
    jobIdOf(bid),
    jobNameOf(bid),
    amountOf(bid),
    noteOf(bid),
    bid.status,
    bid.activeStatus,
    bid.ActiveUserStatus,
    jobDetailsOf(bid).status,
    jobDetailsOf(bid).transportDescription,
    jobDetailsOf(bid).goodsType,
    decisionOf(bid).label,
    expiryLabel(bid),
    bid.servicesProvided,
    bid.locationProvided,
    inventoryOf(bid).map((item) => item?.title),
  ]
    .flat(2)
    .filter(present)
    .map(String)
    .join(" ")
    .toLowerCase();
}
function sortBids(bids, sortBy) {
  return [...bids].sort((a, b) => {
    if (sortBy === "lowest" || sortBy === "highest") {
      const av = amountNumber(a),
        bv = amountNumber(b);
      if (av === null && bv === null) return timestamp(b) - timestamp(a);
      if (av === null) return 1;
      if (bv === null) return -1;
      return (
        (sortBy === "lowest" ? av - bv : bv - av) || timestamp(b) - timestamp(a)
      );
    }
    return timestamp(b) - timestamp(a);
  });
}

const gridStyle = (min = 165) => ({
  display: "grid",
  gridTemplateColumns: `repeat(auto-fit,minmax(min(100%,${min}px),1fr))`,
  gap: 12,
});
const wrapText = { overflowWrap: "anywhere", wordBreak: "normal", minWidth: 0 };

function SummaryBar({ bids }) {
  const { colors } = useTheme();
  const amounts = bids.map(amountNumber).filter((n) => n !== null);
  const counts = { accepted: 0, pending: 0, rejected: 0, cancelled: 0 };
  bids.forEach((b) => counts[decisionOf(b).key]++);
  const rows = [
    ["Total bids", bids.length, colors.accentPrimary, Activity],
    [
      "Lowest quote",
      currency(amounts.length ? Math.min(...amounts) : null),
      colors.accentPrimary,
      TrendingDown,
    ],
    [
      "Highest quote",
      currency(amounts.length ? Math.max(...amounts) : null),
      colors.chipPaidColor,
      TrendingUp,
    ],
    [
      "Average quote",
      currency(
        amounts.length
          ? amounts.reduce((a, b) => a + b, 0) / amounts.length
          : null,
      ),
      colors.accentSecondary,
      IndianRupee,
    ],
    [
      "Expired",
      bids.filter(isExpiredBid).length,
      colors.chipRejectedColor ?? "#dc2626",
      Timer,
    ],
    ["Accepted", counts.accepted, colors.chipVerifiedColor, CheckCircle2],
    ["Pending", counts.pending, colors.chipPendingColor, Timer],
    ["Rejected", counts.rejected, colors.chipRejectedColor, XCircle],
  ];
  if (counts.cancelled)
    rows.push(["Cancelled", counts.cancelled, colors.textMuted, XCircle]);

  return (
    <div style={{ ...gridStyle(135), marginBottom: 16, gap: 10 }}>
      {rows.map(([label, value, color, Icon]) => (
        <div
          key={label}
          style={{
            background: colors.cardBg,
            border: `1px solid ${colors.borderMid}`,
            borderRadius: 14,
            padding: "14px 16px",
            minWidth: 0,
          }}
        >
          <Icon size={16} color={color ?? colors.accentPrimary} />
          <div
            style={{
              color: color ?? colors.textPrimary,
              fontWeight: 800,
              fontSize: 20,
              marginTop: 8,
              ...wrapText,
            }}
          >
            {value}
          </div>
          <div
            style={{
              fontSize: 11,
              fontWeight: 600,
              color: colors.textMuted,
              marginTop: 4,
            }}
          >
            {label}
          </div>
        </div>
      ))}
    </div>
  );
}

function DetailField({ label, value }) {
  const { colors } = useTheme();
  return (
    <div style={{ minWidth: 0 }}>
      <div
        style={{
          fontSize: 11,
          color: colors.textMuted,
          fontWeight: 600,
          marginBottom: 4,
        }}
      >
        {label}
      </div>
      <div
        style={{
          fontSize: 13,
          color: colors.textPrimary,
          fontWeight: 500,
          lineHeight: 1.5,
          ...wrapText,
        }}
      >
        {asText(value)}
      </div>
    </div>
  );
}
function DetailSection({ title, Icon, children }) {
  const { colors } = useTheme();
  return (
    <section
      style={{
        border: `1px solid ${colors.borderSubtle}`,
        borderRadius: 12,
        padding: 15,
        background: colors.inputBg ?? colors.cardBg,
        minWidth: 0,
      }}
    >
      <h4
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          fontSize: 13,
          fontWeight: 700,
          color: colors.textPrimary,
          margin: "0 0 14px",
        }}
      >
        {Icon && <Icon size={15} color={colors.accentPrimary} />} {title}
      </h4>
      {children}
    </section>
  );
}
function FieldGrid({ fields, min = 165 }) {
  return (
    <div style={gridStyle(min)}>
      {fields.map(([label, value]) => (
        <DetailField key={label} label={label} value={value} />
      ))}
    </div>
  );
}
function StatusChip({ bid }) {
  const { colors } = useTheme();
  const meta = decisionMeta(bid, colors);
  const Icon = meta.Icon;
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 5,
        background: meta.bg,
        color: meta.color,
        border: `1px solid ${meta.border}`,
        padding: "5px 10px",
        borderRadius: 20,
        fontWeight: 700,
        fontSize: 11,
        whiteSpace: "nowrap",
      }}
    >
      <Icon size={12} /> {meta.label}
    </span>
  );
}
function ExpiryChip({ bid }) {
  const { colors } = useTheme();
  const accepted = isAcceptedBid(bid);
  if (!accepted && !isExpiredBid(bid)) return null;
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 5,
        background: accepted ? (colors.chipVerifiedBg ?? "rgba(22,163,74,.12)") : (colors.chipRejectedBg ?? "rgba(220,38,38,.12)"),
        color: accepted ? (colors.chipVerifiedColor ?? "#16a34a") : (colors.chipRejectedColor ?? "#dc2626"),
        border: `1px solid ${accepted ? (colors.chipVerifiedBorder ?? "#16a34a") : (colors.chipRejectedBorder ?? "#dc2626")}`,
        padding: "5px 10px",
        borderRadius: 20,
        fontSize: 11,
        fontWeight: 700,
        whiteSpace: "nowrap",
      }}
    >
      {accepted ? <CheckCircle2 size={12} /> : <Timer size={12} />} {accepted ? "Confirmed" : "Expired"}
    </span>
  );
}

function PersonCard({ label, person }) {
  const { colors } = useTheme();
  const initials = present(person.name)
    ? asText(person.name)
        .split(/\s+/)
        .slice(0, 2)
        .map((word) => word[0])
        .join("")
        .toUpperCase()
    : "?";
  return (
    <div
      style={{
        display: "flex",
        gap: 10,
        alignItems: "flex-start",
        minWidth: 0,
      }}
    >
      <div
        style={{
          flexShrink: 0,
          width: 38,
          height: 38,
          borderRadius: "50%",
          background: colors.avatarBg ?? colors.accentIconBg,
          color: colors.avatarColor ?? colors.accentPrimary,
          border: `1px solid ${colors.borderAvatar ?? colors.borderSubtle}`,
          display: "grid",
          placeItems: "center",
          fontSize: 12,
          fontWeight: 800,
        }}
      >
        {initials}
      </div>
      <div style={wrapText}>
        <div style={{ color: colors.textMuted, fontSize: 11, marginBottom: 3 }}>
          {label}
        </div>
        <div
          style={{ color: colors.textPrimary, fontSize: 14, fontWeight: 700 }}
        >
          {asText(person.name)}
        </div>
        <div
          style={{ color: colors.textSecondary, fontSize: 12, marginTop: 3 }}
        >
          {asText(person.phone)}
        </div>
        {present(person.email) && (
          <div style={{ color: colors.textMuted, fontSize: 11, marginTop: 3 }}>
            {asText(person.email)}
          </div>
        )}
      </div>
    </div>
  );
}
function Route({ pickup, drop }) {
  const { colors } = useTheme();
  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 10,
        padding: "12px 14px",
        border: `1px solid ${colors.borderSubtle}`,
        borderRadius: 10,
        background: colors.inputBg ?? colors.accentIconBg,
      }}
    >
      <div style={{ flex: "1 1 210px", minWidth: 0 }}>
        <div
          style={{
            color: colors.accentPrimary,
            display: "flex",
            alignItems: "center",
            gap: 5,
            fontSize: 11,
            fontWeight: 700,
            marginBottom: 5,
          }}
        >
          <MapPin size={12} /> Moving from
        </div>
        <div
          style={{
            color: colors.textPrimary,
            fontSize: 13,
            fontWeight: 600,
            ...wrapText,
          }}
        >
          {routeText(pickup)}
        </div>
      </div>
      <ArrowRight
        size={17}
        color={colors.textMuted}
        style={{ flexShrink: 0 }}
      />
      <div style={{ flex: "1 1 210px", minWidth: 0 }}>
        <div
          style={{
            color: colors.accentPrimary,
            display: "flex",
            alignItems: "center",
            gap: 5,
            fontSize: 11,
            fontWeight: 700,
            marginBottom: 5,
          }}
        >
          <MapPin size={12} /> Moving to
        </div>
        <div
          style={{
            color: colors.textPrimary,
            fontSize: 13,
            fontWeight: 600,
            ...wrapText,
          }}
        >
          {routeText(drop)}
        </div>
      </div>
    </div>
  );
}
function AddressDetails({ title, address }) {
  return (
    <DetailSection title={title} Icon={MapPin}>
      <FieldGrid
        fields={[
          ["Location", address.location],
          ["City", address.city],
          ["State", address.state],
          ["PIN code", address.pincode],
          ["Address line 1", address.addressLine1],
          ["Address line 2", address.addressLine2],
        ]}
      />
    </DetailSection>
  );
}
function CostBreakdown({ bid }) {
  const { colors } = useTheme();
  const breakdown = bid.costBreakdown ?? {};
  const rows = [
    ["Base transport", breakdown.baseTransport],
    ["Packing charges", breakdown.packingCharges],
    ["Loading / unloading", breakdown.loadingUnloadingCharges],
    ["Insurance", breakdown.insuranceCharges],
    ["Storage", breakdown.storageCharges],
    ["Dismantling", breakdown.dismantlingCharges],
    ["Other charges", breakdown.otherCharges],
  ];
  const componentAmounts = rows.map(([, value]) => numeric(value));
  const sum = componentAmounts.reduce((a, b) => a + (b ?? 0), 0);
  const total = numeric(breakdown.totalAmount);
  const mismatch =
    total !== null &&
    componentAmounts.some((n) => n !== null) &&
    Math.abs(total - sum) > 0.01;
  return (
    <DetailSection title="Cost breakdown" Icon={IndianRupee}>
      <div style={{ display: "grid", gap: 8 }}>
        {rows.map(([label, value]) => (
          <div
            key={label}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              fontSize: 12,
              color: colors.textSecondary,
            }}
          >
            <span>{label}</span>
            <strong style={{ color: colors.textPrimary, whiteSpace: "nowrap" }}>
              {currency(value)}
            </strong>
          </div>
        ))}
        <div
          style={{
            borderTop: `1px solid ${colors.borderSubtle}`,
            paddingTop: 10,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            fontWeight: 800,
            color: colors.accentPrimary,
          }}
        >
          <span style={{ fontSize: 12 }}>Total (API)</span>
          <span>{currency(breakdown.totalAmount)}</span>
        </div>
        {mismatch && (
          <span
            style={{ color: colors.textMuted, fontSize: 11, lineHeight: 1.5 }}
          >
            Itemized charges total {currency(sum)}; the API total is{" "}
            {currency(total)}. Check the quotation breakdown.
          </span>
        )}
      </div>
    </DetailSection>
  );
}
function PaymentDetails({ bid }) {
  const quote = amountNumber(bid);
  const percent = numeric(bid.advancePayment);
  const expected =
    quote !== null && percent !== null ? (quote * percent) / 100 : null;
  return (
    <DetailSection title="Payment details" Icon={Wallet}>
      <FieldGrid
        fields={[
          ["Quotation", currency(amountOf(bid))],
          ["Advance requested", percent === null ? "—" : `${percent}%`],
          ["Requested advance (calculated)", currency(expected)],
          ["Advance paid (API)", currency(bid.AdvancePaidPayment)],
          ["Pending payment (API)", currency(bid.PendingPayment)],
          ["Full payment status", humanize(bid.fullPaymentStatus)],
          ["Quote validity", bid.validityOfQuote],
          [
            "Expiry status",
            expiryLabel(bid),
          ],
          ["Quote type", bid.status],
        ]}
        min={145}
      />
    </DetailSection>
  );
}
function Inventory({ bid }) {
  const { colors } = useTheme();
  const inventory = inventoryOf(bid);
  const quantity = inventory.reduce(
    (sum, item) => sum + (numeric(item?.qty) ?? 0),
    0,
  );
  return (
    <DetailSection
      title={`Inventory (${inventory.length} item types)`}
      Icon={Package}
    >
      {inventory.length ? (
        <>
          <p
            style={{
              color: colors.textMuted,
              fontSize: 12,
              margin: "0 0 10px",
            }}
          >
            Total quantity: {quantity}
          </p>
          <div style={{ overflowX: "auto" }}>
            <table
              style={{
                width: "100%",
                borderCollapse: "collapse",
                fontSize: 12,
                color: colors.textPrimary,
              }}
            >
              <thead style={{ background: colors.accentIconBg }}>
                <tr>
                  {["Sr. No.", "Item", "Details", "Qty"].map((name) => (
                    <th
                      key={name}
                      style={{
                        padding: "9px 10px",
                        textAlign: name === "Qty" ? "right" : "left",
                        color: colors.textMuted,
                        fontWeight: 700,
                        whiteSpace: "nowrap",
                      }}
                    >
                      {name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {inventory.map((item, index) => (
                  <tr
                    key={`${item?._id ?? "item"}-${index}`}
                    style={{ borderBottom: `1px solid ${colors.borderSubtle}` }}
                  >
                    <td style={{ padding: 10, color: colors.textMuted }}>
                      {index + 1}
                    </td>
                    <td style={{ padding: 10, fontWeight: 600, ...wrapText }}>
                      {asText(first(item?.title, item?.name))}
                    </td>
                    <td style={{ padding: 10, ...wrapText }}>
                      {asText(item?.subtitle)}
                    </td>
                    <td
                      style={{
                        padding: 10,
                        textAlign: "right",
                        fontWeight: 700,
                      }}
                    >
                      {asText(item?.qty)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <div style={{ color: colors.textMuted, fontSize: 12 }}>
          No inventory submitted.
        </div>
      )}
    </DetailSection>
  );
}
function FullBidDetails({ bid }) {
  const detail = jobDetailsOf(bid),
    services = serviceDetailsOf(bid);
  const vendor = vendorOf(bid),
    customer = customerOf(bid);
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div style={gridStyle(305)}>
        <CostBreakdown bid={bid} />
        <PaymentDetails bid={bid} />
      </div>
      <DetailSection title="Job details" Icon={Truck}>
        <FieldGrid
          fields={[
            ["Job name / reference", jobNameOf(bid)],
            ["Job status", detail.status],
            ["Progress step", detail.progressStep],
            ["Packing date (IST)", dateText(detail.dateOfPacking, true)],
            ["Transport type", detail.transportDescription],
            ["Goods type", detail.goodsType],
            [
              "Distance",
              present(detail.distance) ? `${asText(detail.distance)} km` : "—",
            ],
            ["Property size", detail.propertySize],
            ["Truck size", detail.truckSize],
            ["Warehouse location required", detail.warehouseLocationRequired],
            ["Storage duration", detail.storageDuration],
            ["Storage notes", detail.storageNotes],
            ["Handover date (IST)", dateText(detail.handoverDate, true)],
            ["Vacate date (IST)", dateText(detail.vacateDate, true)],
            ["Packing required", detail.packingRequired],
            ["Packing days", detail.packingDays],
            ["Packing layers", detail.selectedPackingLayers],
            ["Packing packages", detail.selectedPackingPackages],
            ["Returnable packing", detail.selectedReturnable],
            ["Box count", detail.boxCount],
            ["Labour count", detail.labourCount],
            ["Custom service description", detail.customServiceDescription],
            ["Additional notes", detail.additionalCustomNotes],
            ["Preferred contact time", detail.preferredContactTime],
          ]}
        />
      </DetailSection>
      <div style={gridStyle(280)}>
        <AddressDetails
          title="Pickup address"
          address={addressOf(bid, "pickup")}
        />
        <AddressDetails title="Drop address" address={addressOf(bid, "drop")} />
      </div>
      <DetailSection title="Services" Icon={Truck}>
        <FieldGrid
          fields={[
            ["Services provided", bid.servicesProvided],
            ["Service locations", bid.locationProvided],
            ["Packing required", services.packingRequired],
            ["Insurance required", services.insuranceRequired],
            ["Storage required", services.storageRequired],
            ["Dismantling required", services.dismantlingRequired],
          ]}
        />
      </DetailSection>
      <Inventory bid={bid} />
      <DetailSection title="Bid and contact references" Icon={Users}>
        <FieldGrid
          fields={[
            ["Vendor name", vendor.name],
            ["Vendor phone", vendor.phone],
            ["Vendor email", vendor.email],
            ["Bidder ID", vendor.id],
            ["Customer name", customer.name],
            ["Customer phone", customer.phone],
            ["Customer email", customer.email],
            ["Recipient ID", customer.id],
            ["Bid ID", bidIdOf(bid)],
            ["Job ID", jobIdOf(bid)],
            [
              "Bid decision (API)",
              humanize(first(bid.activeStatus, bid.active_status)),
            ],
            ["Active job status (API)", bid.ActiveUserStatus],
            ["Submitted at (IST)", dateText(bid.submittedAt)],
            [
              "Created at (IST)",
              dateText(first(bid.createdAt, bid.created_at)),
            ],
            [
              "Updated at (IST)",
              dateText(first(bid.updatedAt, bid.updated_at)),
            ],
            ["Note to customer", noteOf(bid)],
          ]}
        />
      </DetailSection>
    </div>
  );
}
// Native dialog keeps focus inside the popup and supports Escape to close.
function BidModal({ title, subtitle, wide = false, onClose, children }) {
  const { colors } = useTheme();
  const dialogRef = useRef(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const previousFocus = document.activeElement;
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
      document.body.style.overflow = oldOverflow;
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus();
      }
    };
  }, []);

  const handleBackdrop = (event) => {
    if (event.target !== event.currentTarget) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    )
      onClose();
  };
  const closeStyle = {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    border: `1px solid ${colors.borderInput}`,
    color: colors.accentPrimary,
    background: colors.accentIconBg,
    cursor: "pointer",
  };
  return (
    <dialog
      ref={dialogRef}
      className="pine-bid-dialog"
      aria-labelledby="pine-bid-modal-title"
      aria-modal="true"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={handleBackdrop}
      style={{
        padding: 0,
        margin: "auto",
        width: wide
          ? "min(960px, calc(100vw - 28px))"
          : "min(480px, calc(100vw - 28px))",
        maxWidth: "none",
        maxHeight: "min(86vh, 780px)",
        borderRadius: 16,
        border: `1px solid ${colors.borderMid}`,
        background: colors.cardBg,
        color: colors.textPrimary,
        boxShadow: "0 24px 80px rgba(0,0,0,.4)",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          maxHeight: "min(86vh, 780px)",
        }}
      >
        <header
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 14,
            padding: "16px 18px",
            borderBottom: `1px solid ${colors.borderSubtle}`,
          }}
        >
          <div style={wrapText}>
            <h2
              id="pine-bid-modal-title"
              style={{ margin: 0, fontSize: 18, fontWeight: 800 }}
            >
              {title}
            </h2>
            {subtitle && (
              <p
                style={{
                  margin: "4px 0 0",
                  color: colors.textMuted,
                  fontSize: 12,
                  ...wrapText,
                }}
              >
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            aria-label="Close popup"
            title="Close"
            onClick={onClose}
            style={{
              ...closeStyle,
              width: 34,
              height: 34,
              borderRadius: "50%",
              flexShrink: 0,
            }}
          >
            <X size={18} />
          </button>
        </header>
        <div
          style={{
            padding: 18,
            overflowY: "auto",
            minHeight: 0,
            flex: "1 1 auto",
          }}
        >
          {children}
        </div>
        <footer
          style={{
            display: "flex",
            justifyContent: "flex-end",
            padding: "12px 18px",
            borderTop: `1px solid ${colors.borderSubtle}`,
          }}
        >
          <button
            type="button"
            onClick={onClose}
            style={{
              ...closeStyle,
              padding: "8px 18px",
              borderRadius: 9,
              fontSize: 13,
              fontWeight: 700,
            }}
          >
            Close
          </button>
        </footer>
      </div>
    </dialog>
  );
}

function CustomerPopup({ bid, onClose }) {
  const customer = customerOf(bid);
  return (
    <BidModal
      title="Customer details"
      subtitle={asText(jobNameOf(bid))}
      onClose={onClose}
    >
      <div style={{ display: "grid", gap: 16 }}>
        <PersonCard label="Customer / recipient" person={customer} />
        <DetailSection title="Contact information" Icon={Users}>
          <FieldGrid
            fields={[
              ["Customer name", customer.name],
              ["Mobile number", customer.phone],
              ["Email", customer.email],
              ["Customer ID / recipient ID", customer.id],
              ["Job reference", jobNameOf(bid)],
            ]}
            min={150}
          />
        </DetailSection>
      </div>
    </BidModal>
  );
}

function FullDetailsPopup({ bid, onClose }) {
  const { colors } = useTheme();
  return (
    <BidModal
      title="Bid and job details"
      subtitle={asText(jobNameOf(bid))}
      wide
      onClose={onClose}
    >
      <div style={{ display: "grid", gap: 12 }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 12,
            padding: "12px 14px",
            borderRadius: 11,
            background: colors.accentIconBg,
            border: `1px solid ${colors.borderSubtle}`,
          }}
        >
          <div>
            <div
              style={{ color: colors.textMuted, fontSize: 11, marginBottom: 4 }}
            >
              Quotation
            </div>
            <strong style={{ color: colors.accentPrimary, fontSize: 25 }}>
              {currency(amountOf(bid))}
            </strong>
          </div>
          <div style={{ display: "flex", alignItems: "center", flexWrap: "nowrap", gap: 6 }}>
            <StatusChip bid={bid} />
            <ExpiryChip bid={bid} />
          </div>
        </div>
        <div style={{ ...gridStyle(190), padding: "4px 0" }}>
          <PersonCard label="Vendor / bidder" person={vendorOf(bid)} />
          <PersonCard label="Customer / recipient" person={customerOf(bid)} />
        </div>
        <Route
          pickup={addressOf(bid, "pickup")}
          drop={addressOf(bid, "drop")}
        />
        <FullBidDetails bid={bid} />
      </div>
    </BidModal>
  );
}

function CompactBidTable({
  bids,
  loading,
  onCustomer,
  onDetails,
  emptyMessage,
}) {
  const { colors } = useTheme();
  const columns = [
    "Sr. No.",
    "Job reference",
    "Vendor name",
    "Customer",
    "Moving from / to",
    "Quotation",
    "Status",
    "Details",
  ];
  const cellStyle = {
    padding: "12px 13px",
    verticalAlign: "middle",
    borderBottom: `1px solid ${colors.borderSubtle}`,
  };
  const actionStyle = {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    padding: "7px 10px",
    border: `1px solid ${colors.borderInput}`,
    borderRadius: 8,
    background: colors.accentIconBg,
    color: colors.accentPrimary,
    fontWeight: 700,
    fontSize: 11,
    cursor: "pointer",
    whiteSpace: "nowrap",
  };
  const secondaryStyle = {
    fontSize: 11,
    color: colors.textMuted,
    marginTop: 4,
    lineHeight: 1.35,
  };
  const ellipsis = {
    display: "block",
    maxWidth: 190,
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  };
  return (
    <section
      style={{
        border: `1px solid ${colors.borderMid}`,
        borderRadius: 14,
        background: colors.cardBg,
        overflow: "hidden",
        minWidth: 0,
      }}
    >
      <div style={{ overflowX: "auto" }}>
        <table
          aria-label="All bids"
          style={{
            width: "100%",
            minWidth: 1100,
            borderCollapse: "collapse",
            fontSize: 12,
            textAlign: "left",
          }}
        >
          <thead style={{ background: colors.accentIconBg }}>
            <tr>
              {columns.map((label) => (
                <th
                  key={label}
                  scope="col"
                  style={{
                    padding: "13px",
                    fontWeight: 700,
                    color: colors.textMuted,
                    whiteSpace: "nowrap",
                    textAlign:
                      label === "Sr. No." || label === "Details"
                        ? "center"
                        : "left",
                  }}
                >
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              Array.from({ length: 5 }, (_, index) => (
                <tr key={index}>
                  {columns.map((_, col) => (
                    <td key={col} style={cellStyle}>
                      <div
                        style={{
                          height: 13,
                          width: col === 0 ? 23 : "85%",
                          minWidth: 20,
                          borderRadius: 5,
                          background:
                            colors.accentSkeletonBg ?? colors.accentIconBg,
                          animation: "skPulse 1.4s ease-in-out infinite",
                        }}
                      />
                    </td>
                  ))}
                </tr>
              ))
            ) : bids.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length}
                  style={{
                    padding: "45px 20px",
                    textAlign: "center",
                    color: colors.textMuted,
                  }}
                >
                  <Gavel size={27} color={colors.accentPrimary} />
                  <div style={{ marginTop: 8, fontWeight: 700 }}>
                    {emptyMessage}
                  </div>
                </td>
              </tr>
            ) : (
              bids.map((bid, index) => {
                const vendor = vendorOf(bid),
                  customer = customerOf(bid);
                const pickup = addressOf(bid, "pickup"),
                  drop = addressOf(bid, "drop");
                const pickupLabel = asText(
                  first(pickup.city, routeText(pickup)),
                );
                const dropLabel = asText(first(drop.city, routeText(drop)));
                return (
                  <tr
                    key={`${bidIdOf(bid) ?? "bid"}-${index}`}
                    className={`pine-bid-row${isAcceptedBid(bid) ? " pine-bid-accepted" : isExpiredBid(bid) ? " pine-bid-expired" : ""}`}
                    style={
                      isAcceptedBid(bid)
                        ? { background: "rgba(22,163,74,.09)" }
                        : isExpiredBid(bid)
                          ? { background: "rgba(220,38,38,.07)" }
                          : undefined
                    }
                  >
                    <td
                      style={{
                        ...cellStyle,
                        textAlign: "center",
                        color: colors.textMuted,
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {index + 1}
                    </td>
                    <td style={cellStyle}>
                      <strong
                        title={asText(jobNameOf(bid))}
                        style={{ ...ellipsis, color: colors.textPrimary }}
                      >
                        {asText(jobNameOf(bid))}
                      </strong>
                      <div style={secondaryStyle}>
                        {dateText(jobDetailsOf(bid).dateOfPacking, true)}
                      </div>
                    </td>
                    <td style={cellStyle}>
                      <strong
                        style={{ ...ellipsis, color: colors.textPrimary }}
                        title={asText(vendor.name)}
                      >
                        {asText(vendor.name)}
                      </strong>
                    </td>
                    <td style={cellStyle}>
                      <button
                        type="button"
                        onClick={() => onCustomer(bid)}
                        title="Open customer details"
                        aria-label={`View customer details for ${asText(customer.name)}`}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 6,
                          padding: 0,
                          border: 0,
                          background: "none",
                          color: colors.accentPrimary,
                          fontSize: 12,
                          fontWeight: 700,
                          cursor: "pointer",
                          textAlign: "left",
                          maxWidth: 180,
                        }}
                      >
                        <Users size={14} style={{ flexShrink: 0 }} />
                        <span
                          style={{
                            ...ellipsis,
                            maxWidth: 145,
                            textDecoration: "underline",
                            textUnderlineOffset: 3,
                          }}
                        >
                          {present(customer.name)
                            ? asText(customer.name)
                            : "Customer details"}
                        </span>
                      </button>
                    </td>
                    <td style={cellStyle}>
                      <div
                        title={routeText(pickup)}
                        style={{
                          ...ellipsis,
                          color: colors.textPrimary,
                          fontWeight: 600,
                        }}
                      >
                        <span
                          style={{
                            color: colors.textMuted,
                            fontSize: 10,
                            marginRight: 5,
                          }}
                        >
                          From
                        </span>
                        {pickupLabel}
                      </div>
                      <div
                        title={routeText(drop)}
                        style={{
                          ...ellipsis,
                          marginTop: 5,
                          color: colors.textSecondary,
                        }}
                      >
                        <span
                          style={{
                            color: colors.textMuted,
                            fontSize: 10,
                            marginRight: 5,
                          }}
                        >
                          To
                        </span>
                        {dropLabel}
                      </div>
                    </td>
                    <td style={cellStyle}>
                      <strong
                        style={{
                          color: colors.accentPrimary,
                          fontSize: 15,
                          whiteSpace: "nowrap",
                        }}
                      >
                        {currency(amountOf(bid))}
                      </strong>
                      <div style={secondaryStyle}>{asText(bid.status)}</div>
                    </td>
                    <td style={cellStyle}>
                      <div
                        style={{ display: "flex", alignItems: "center", flexWrap: "nowrap", gap: 6 }}
                      >
                        <StatusChip bid={bid} />
                        <ExpiryChip bid={bid} />
                      </div>
                    </td>
                    <td style={{ ...cellStyle, textAlign: "center" }}>
                      <button
                        type="button"
                        onClick={() => onDetails(bid)}
                        style={actionStyle}
                        aria-label={`View bid details for ${asText(jobNameOf(bid))}`}
                      >
                        <Eye size={14} /> View
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      {!loading && bids.length > 0 && (
        <div
          style={{
            padding: "10px 14px",
            color: colors.textMuted,
            fontSize: 11,
          }}
        >
          Showing {bids.length} {bids.length === 1 ? "bid" : "bids"}
        </div>
      )}
    </section>
  );
}

export default function AllBidsScreen() {
  const { colors } = useTheme();
  const navigate = useNavigate();
  const [bids, setBids] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [sortBy, setSortBy] = useState("newest");
  const [popup, setPopup] = useState(null);
  const abortRef = useRef(null);

  // Dedicated CRM history endpoint; preserve refresh and cancellation behavior.
  const loadBids = useCallback(async (silent = false) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(!silent);
    setRefreshing(silent);
    setError(null);
    try {
      const res = await fetch(
        `${BASE_URL2.replace(/\/$/, "")}/getAllBidsForCRM`,
        {
          signal: controller.signal,
        },
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data?.success === false)
        throw new Error(data.message || "Unable to fetch bids");
      const list = Array.isArray(data) ? data : (data?.bids ?? data?.data);
      if (!Array.isArray(list)) throw new Error("Invalid bid response");
      if (!controller.signal.aborted)
        setBids(
          list.filter(
            (bid) => bid && typeof bid === "object" && !Array.isArray(bid),
          ),
        );
    } catch (err) {
      if (!controller.signal.aborted && err?.name !== "AbortError")
        setError(err?.message || "Unable to fetch bids");
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    loadBids();
    return () => abortRef.current?.abort();
  }, [loadBids]);

  const sorted = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sortBids(
      bids.filter((bid) => {
        const matchesStatus =
          statusFilter === "all" ||
          (statusFilter === "expired"
            ? isExpiredBid(bid)
            : statusFilter === "active"
              ? isNotExpiredBid(bid)
              : decisionOf(bid).key === statusFilter);
        return matchesStatus && (!q || searchableText(bid).includes(q));
      }),
      sortBy,
    );
  }, [bids, sortBy, statusFilter, search]);

  const jobCount = useMemo(
    () =>
      new Set(
        sorted.map((bid, index) =>
          String(
            first(
              jobIdOf(bid),
              jobNameOf(bid),
              bidIdOf(bid),
              `ungrouped-${index}`,
            ),
          ),
        ),
      ).size,
    [sorted],
  );

  const statusFilters = [
    ["all", "All", colors.accentPrimary],
    ["expired", "Expired", colors.chipRejectedColor ?? "#dc2626"],
    ["active", "Not expired", colors.chipVerifiedColor],
    ["accepted", "Accepted", colors.chipVerifiedColor],
    ["pending", "Pending / sent", colors.chipPendingColor],
    ["rejected", "Rejected", colors.chipRejectedColor],
    ["cancelled", "Cancelled", colors.textMuted],
  ];
  const controlStyle = {
    border: `1px solid ${colors.borderInput}`,
    borderRadius: 10,
    background: colors.accentIconBg,
    color: colors.accentPrimary,
    padding: "9px 13px",
    display: "inline-flex",
    alignItems: "center",
    gap: 7,
    cursor: "pointer",
    fontSize: 12,
    fontWeight: 650,
  };

  return (
    <div
      className="pine-all-bids"
      style={{
        background: colors.pageBg,
        color: colors.textPrimary,
        minHeight: "100vh",
        padding: "clamp(14px, 2.5vw, 32px)",
        boxSizing: "border-box",
      }}
    >
      <style>{`
        @keyframes skPulse { 0%,100% { opacity: .4 } 50% { opacity: .8 } }
        @keyframes pineBidSpin { to { transform: rotate(360deg) } }
        .pine-all-bids button:focus-visible { outline: 2px solid currentColor; outline-offset: 3px; }
        .pine-all-bids button:disabled { cursor: not-allowed !important; }
        .pine-bid-dialog::backdrop { background: rgba(0, 0, 0, .64); backdrop-filter: blur(3px); }
        .pine-bid-dialog button:focus-visible { outline: 2px solid currentColor; outline-offset: 3px; }
        .pine-bid-row:hover { background: rgba(128, 128, 128, .045); }
        .pine-bid-accepted:hover { background: rgba(22,163,74,.14) !important; }
        .pine-bid-expired:hover { background: rgba(220,38,38,.11) !important; }
      `}</style>

      <button
        type="button"
        onClick={() => navigate(-1)}
        style={{ ...controlStyle, marginBottom: 18 }}
      >
        <ArrowLeft size={15} /> Back
      </button>

      <header
        style={{
          border: `1px solid ${colors.borderMid}`,
          borderRadius: 16,
          background: colors.cardBg,
          padding: "18px 20px",
          marginBottom: 16,
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 14,
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div
              style={{
                display: "grid",
                placeItems: "center",
                width: 46,
                height: 46,
                borderRadius: 12,
                background: colors.accentIconBg,
                border: `1px solid ${colors.borderInput}`,
              }}
            >
              <Gavel size={22} color={colors.accentPrimary} />
            </div>
            <div>
              <h1
                style={{
                  margin: 0,
                  fontSize: 23,
                  color: colors.textPrimary,
                  fontWeight: 800,
                }}
              >
                All Bids
              </h1>
              <p
                style={{
                  margin: "5px 0 0",
                  color: colors.textMuted,
                  fontSize: 12,
                }}
              >
                {sorted.length} of {bids.length} bids · {jobCount}{" "}
                {jobCount === 1 ? "job" : "jobs"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => loadBids(true)}
            disabled={loading || refreshing}
            style={{
              ...controlStyle,
              opacity: loading || refreshing ? 0.55 : 1,
            }}
          >
            <RefreshCw
              size={14}
              style={{
                animation: refreshing
                  ? "pineBidSpin .8s linear infinite"
                  : "none",
              }}
            />
            {refreshing ? "Refreshing…" : "Refresh"}
          </button>
        </div>
      </header>

      {!loading && bids.length > 0 && <SummaryBar bids={bids} />}

      <div
        style={{
          display: "flex",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 10,
          padding: 14,
          background: colors.cardBg,
          border: `1px solid ${colors.borderMid}`,
          borderRadius: 12,
          marginBottom: 16,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            background: colors.inputBg,
            border: `1px solid ${colors.borderInput}`,
            borderRadius: 9,
            padding: "9px 10px",
            flex: "1 1 250px",
            minWidth: 0,
          }}
        >
          <Search size={15} color={colors.textMuted} />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            aria-label="Search bids"
            placeholder="Search vendor, customer, location, job ID…"
            style={{
              background: "transparent",
              border: "none",
              outline: "none",
              fontFamily: "inherit",
              color: colors.textPrimary,
              fontSize: 12,
              flex: 1,
              minWidth: 0,
            }}
          />
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {statusFilters.map(([key, label, color]) => (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter(key)}
              aria-pressed={statusFilter === key}
              style={{
                padding: "7px 11px",
                borderRadius: 20,
                cursor: "pointer",
                fontSize: 11,
                fontWeight: 650,
                border: `1px solid ${statusFilter === key ? color : colors.borderSubtle}`,
                background: colors.accentIconBg,
                color: statusFilter === key ? color : colors.textMuted,
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <select
          value={sortBy}
          onChange={(event) => setSortBy(event.target.value)}
          aria-label="Sort bids"
          style={{
            background: colors.inputBg,
            color: colors.textSecondary,
            border: `1px solid ${colors.borderInput}`,
            padding: "8px 10px",
            borderRadius: 9,
            fontSize: 12,
            cursor: "pointer",
          }}
        >
          <option value="newest">Newest first</option>
          <option value="lowest">Lowest quote</option>
          <option value="highest">Highest quote</option>
        </select>
      </div>

      {error && !loading && (
        <div
          role="alert"
          style={{
            background: colors.chipRejectedBg,
            border: `1px solid ${colors.chipRejectedBorder}`,
            color: colors.chipRejectedColor,
            borderRadius: 12,
            padding: 14,
            display: "flex",
            alignItems: "center",
            gap: 10,
            marginBottom: 14,
          }}
        >
          <AlertCircle size={19} style={{ flexShrink: 0 }} />
          <div style={{ flex: 1, ...wrapText }}>
            <strong>Failed to load bids</strong>
            <p style={{ fontSize: 12, margin: "3px 0 0" }}>{error}</p>
          </div>
          <button type="button" onClick={() => loadBids()} style={controlStyle}>
            Retry
          </button>
        </div>
      )}

      <CompactBidTable
        bids={sorted}
        loading={loading}
        onCustomer={(bid) => setPopup({ type: "customer", bid })}
        onDetails={(bid) => setPopup({ type: "details", bid })}
        emptyMessage={
          statusFilter !== "all" || search.trim()
            ? "No bids match your filters"
            : "No bids found"
        }
      />

      {popup?.type === "customer" && (
        <CustomerPopup bid={popup.bid} onClose={() => setPopup(null)} />
      )}
      {popup?.type === "details" && (
        <FullDetailsPopup bid={popup.bid} onClose={() => setPopup(null)} />
      )}
    </div>
  );
}

import {
  INVENTORY_QUEUE_STATUSES,
  STATUS_LABELS,
  procurementBadgeStyles,
} from "../../constants/saleOrderStatus.js";

export const soRequestQueueFilters = {
  customerId: null,
  lensProductId: null,
  customerRefNo: "",
  orderNo: "",
  poNumber: "",
  startDate: "",
  endDate: "",
};

/** Whether any filter inside the SO Request Queue drawer is set. */
export function hasActiveSoQueueDrawerFilters(filters = {}) {
  return Boolean(
    filters.customerId != null ||
      filters.lensProductId != null ||
      filters.customerRefNo?.trim() ||
      filters.orderNo?.trim() ||
      filters.poNumber?.trim() ||
      filters.startDate ||
      filters.endDate
  );
}

/** Count active SO Request Queue filters across top bar and drawer. */
export function countActiveSoQueueFilters({
  search = "",
  groupBy = null,
  selectedStatuses = INVENTORY_QUEUE_STATUSES,
  filters = soRequestQueueFilters,
} = {}) {
  return [
    Boolean(search.trim()),
    Boolean(groupBy),
    !areAllSoQueueStatusesSelected(selectedStatuses),
    filters.customerId != null,
    filters.lensProductId != null,
    Boolean(filters.customerRefNo?.trim()),
    Boolean(filters.orderNo?.trim()),
    Boolean(filters.poNumber?.trim()),
    Boolean(filters.startDate),
    Boolean(filters.endDate),
  ].filter(Boolean).length;
}

export const INVENTORY_QUEUE_STATUS_OPTIONS = INVENTORY_QUEUE_STATUSES.map((status) => ({
  value: status,
  label: STATUS_LABELS[status] || status,
}));

export function getSoQueueStatusStorageKey(godownType) {
  return godownType === "RX"
    ? "inventorySoQueueStatuses_RX"
    : "inventorySoQueueStatuses_STOCK";
}

export function normalizeSoQueueStatuses(statuses) {
  if (!Array.isArray(statuses)) return [];
  const selectedSet = new Set(statuses);
  return INVENTORY_QUEUE_STATUSES.filter((status) => selectedSet.has(status));
}

export function loadSavedSoQueueStatuses(
  godownType,
  storage = typeof window !== "undefined" ? window.localStorage : undefined
) {
  if (!storage) return [...INVENTORY_QUEUE_STATUSES];
  try {
    const raw = storage.getItem(getSoQueueStatusStorageKey(godownType));
    if (raw == null) return [...INVENTORY_QUEUE_STATUSES];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...INVENTORY_QUEUE_STATUSES];
    if (parsed.length === 0) return [];
    const valid = normalizeSoQueueStatuses(parsed);
    return valid.length > 0 ? valid : [...INVENTORY_QUEUE_STATUSES];
  } catch {
    return [...INVENTORY_QUEUE_STATUSES];
  }
}

export function saveSoQueueStatuses(
  godownType,
  statuses,
  storage = typeof window !== "undefined" ? window.localStorage : undefined
) {
  const normalized = normalizeSoQueueStatuses(statuses);
  if (storage) {
    try {
      storage.setItem(getSoQueueStatusStorageKey(godownType), JSON.stringify(normalized));
    } catch {
      /* ignore quota / storage access errors */
    }
  }
  return normalized;
}

export function areAllSoQueueStatusesSelected(statuses) {
  return normalizeSoQueueStatuses(statuses).length === INVENTORY_QUEUE_STATUSES.length;
}

export function formatSoQueueStatusLabel(statuses) {
  const normalized = normalizeSoQueueStatuses(statuses);
  if (normalized.length === 0) return "Status: None";
  if (normalized.length === INVENTORY_QUEUE_STATUSES.length) return "Status: All";
  if (normalized.length === 1) {
    return `Status: ${STATUS_LABELS[normalized[0]] || normalized[0]}`;
  }
  return `Status: ${normalized.length} selected`;
}

export const soRequestQueueGroupingOptions = [
  { id: null, name: "No Grouping" },
  { id: "customer", name: "Customer" },
  { id: "product", name: "Product" },
];

export { INVENTORY_QUEUE_STATUSES, procurementBadgeStyles };

/** @typedef {'available' | 'partial' | 'no_stock'} SoQueueStockStatus */

/**
 * Queue card stock label from API shortage flags + issue readiness.
 * Partial = both eyes still need issue and exactly one eye is short.
 * @param {object} order
 * @returns {SoQueueStockStatus}
 */
export function getSoQueueStockStatus(order) {
  if (order?.isStockAvailable) return "available";

  const needsRight =
    Boolean(order?.rightEye) && !order?.issueReadiness?.right?.alreadyHasLens;
  const needsLeft =
    Boolean(order?.leftEye) && !order?.issueReadiness?.left?.alreadyHasLens;

  if (needsRight && needsLeft) {
    const rightOk = !order.shortageRight;
    const leftOk = !order.shortageLeft;
    if (rightOk !== leftOk) return "partial";
  }

  return "no_stock";
}

export const soQueueStockStatusStyles = {
  available: "bg-emerald-100 text-emerald-800 border-emerald-200",
  partial: "bg-amber-100 text-amber-800 border-amber-200",
  no_stock: "bg-red-100 text-red-800 border-red-200",
};

export const soQueueStockStatusLabels = {
  available: "Available",
  partial: "Partial Stock",
  no_stock: "No Stock",
};

/**
 * Per-eye badge label & Tailwind classes for an SO Request Queue card.
 * @param {'right' | 'left'} side
 * @param {object} order
 */
export function getQueueEyeBadgeInfo(side, order) {
  const prefix = side === "right" ? "R" : "L";
  const readiness = order?.issueReadiness?.[side];
  if (readiness?.alreadyHasLens) {
    return {
      label: `${prefix}: Has lens`,
      className: "bg-emerald-50 text-emerald-800 border-emerald-200",
    };
  }

  const isShort = side === "right" ? Boolean(order?.shortageRight) : Boolean(order?.shortageLeft);
  if (!isShort) {
    return {
      label: `${prefix}: Ready to issue`,
      className: "bg-emerald-50 text-emerald-800 border-emerald-200",
    };
  }

  const physicalQty =
    side === "right" ? Number(order?.physicalRightQty) || 0 : Number(order?.physicalLeftQty) || 0;
  const rawQty =
    side === "right" ? Number(order?.rawRightQty) || 0 : Number(order?.rawLeftQty) || 0;

  if (physicalQty > 0) {
    return {
      label: `${prefix}: Claimed (${physicalQty} in bin)`,
      className: "bg-amber-50 text-amber-800 border-amber-200",
    };
  }

  if (rawQty > 0) {
    return {
      label: `${prefix}: Claimed (inward)`,
      className: "bg-amber-50 text-amber-800 border-amber-200",
    };
  }

  return {
    label: `${prefix}: No stock`,
    className: "bg-red-50 text-red-700 border-red-200",
  };
}

/**
 * Returns a concise note when physical bin stock exists for a short/no-stock eye
 * (`shortageRight` / `shortageLeft`) and earlier queue SOs hold the FIFO claims.
 * Ignores physical bin stock belonging to eyes that are already Ready to issue.
 * @param {object} order
 * @param {SoQueueStockStatus} stockStatus
 */
export function getQueueSoftClaimNote(order, stockStatus) {
  if (stockStatus === "available") return null;
  const rightShortHasBin =
    Boolean(order?.shortageRight) && (Number(order?.physicalRightQty) || 0) > 0;
  const leftShortHasBin =
    Boolean(order?.shortageLeft) && (Number(order?.physicalLeftQty) || 0) > 0;
  if (!rightShortHasBin && !leftShortHasBin) return null;

  const physicalUniqueQty = Number(order?.physicalUniqueQty) || 0;
  if (physicalUniqueQty <= 0) return null;
  const unitLabel = physicalUniqueQty === 1 ? "pc" : "pcs";
  return `${physicalUniqueQty} ${unitLabel} in bin — reserved FIFO by earlier SOs`;
}

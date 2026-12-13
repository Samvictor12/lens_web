/** URL slug ↔ ProcurementType / GodownType enum values */

export const GODOWN_SLUGS = {
  stock: "STOCK",
  rx: "RX",
};

export function slugToGodownType(slug) {
  if (slug === "rx") return "RX";
  return "STOCK";
}

export function godownTypeToSlug(godownType) {
  return godownType === "RX" ? "rx" : "stock";
}

/** Strict Stock/RX resolver for Inventory Dashboard (no ALL option; defaults to STOCK). */
export function resolveInventoryDashboardGodown(value) {
  return String(value || "").trim().toUpperCase() === "RX" ? "RX" : "STOCK";
}

export const DASHBOARD_GODOWN_OPTIONS = [
  { value: "STOCK", slug: "stock", label: "Stock" },
  { value: "RX", slug: "rx", label: "RX" },
];

export function parseInventoryPath(pathname) {
  const parts = (pathname || "").split("/").filter(Boolean);
  // inventory / stock|rx / tab
  const slug = parts[1] === "rx" || parts[1] === "stock" ? parts[1] : "stock";
  const tabSegment = parts[1] === "rx" || parts[1] === "stock" ? parts[2] : parts[1];
  const tabMap = {
    dashboard: "requestQueue",
    inward: "inward",
    "request-queue": "requestQueue",
    transactions: "transactions",
    stock: "stock",
    audit: "audit",
    reports: "requestQueue",
    items: "requestQueue",
  };
  return {
    slug,
    godownType: slugToGodownType(slug),
    activeTab: tabMap[tabSegment] || "requestQueue",
  };
}

export function inventoryTabPath(slug, tabKey) {
  const segment = {
    inward: "inward",
    requestQueue: "request-queue",
    transactions: "transactions",
    stock: "stock",
    audit: "audit",
  }[tabKey] || "request-queue";
  return `/inventory/${slug}/${segment}`;
}

/** New transaction page under a godown */
export function inventoryTransactionAddPath(slug) {
  return `/inventory/${slug || "stock"}/transactions/add`;
}

/** PO inward page under a godown */
export function inventoryInwardDetailPath(slug, poId, receiptId) {
  return `/inventory/${slug || "stock"}/inward/${poId}/${receiptId}`;
}

export function godownDisplayLabel(godownType) {
  return godownType === "RX" ? "Rx Godown" : "Stock Godown";
}

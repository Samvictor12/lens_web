export const soRequestQueueFilters = {
  customerId: null,
  lensProductId: null,
  customerRefNo: "",
  orderNo: "",
};

export const soRequestQueueGroupingOptions = [
  { id: null, name: "No Grouping" },
  { id: "customer", name: "Customer" },
  { id: "product", name: "Product" },
];

export { procurementBadgeStyles } from "@/constants/saleOrderStatus";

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

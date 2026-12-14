import { apiClient } from "./apiClient";

const BASE = "/dashboard";

/** Operations home for an inclusive from/to range. Omit both to use the current calendar month.
 *  perfMode, perfYear, and perfMonth fill sales performance only.
 *  customerId and productId narrow the header-range sections. Blank means all.
 *  exportLists asks for the same range with every filtered list row. */
export const getDashboardSummary = (
  { from, to, perfMode, perfYear, perfMonth, customerId, productId } = {},
  { exportLists = false } = {},
) => {
  const params = {};
  if (from) params.from = from;
  if (to) params.to = to;
  if (perfMode) params.perfMode = perfMode;
  if (perfYear != null && perfYear !== "") params.perfYear = perfYear;
  if (perfMonth != null && perfMonth !== "") params.perfMonth = perfMonth;
  if (customerId != null && String(customerId).trim() !== "") params.customerId = customerId;
  if (productId != null && String(productId).trim() !== "") params.productId = productId;
  if (exportLists) params.export = "lists";
  return apiClient("get", `${BASE}/summary`, {
    params: Object.keys(params).length ? params : undefined,
  });
};

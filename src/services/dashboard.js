import { apiClient } from "./apiClient";

const BASE = "/dashboard";

/** Operations home for an inclusive from/to range. Omit both to use the current financial year.
 *  exportLists asks for the same range with every filtered list row. */
export const getDashboardSummary = ({ from, to } = {}, { exportLists = false } = {}) => {
  const params = {};
  if (from) params.from = from;
  if (to) params.to = to;
  if (exportLists) params.export = "lists";
  return apiClient("get", `${BASE}/summary`, {
    params: Object.keys(params).length ? params : undefined,
  });
};

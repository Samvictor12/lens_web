import { apiClient } from "./apiClient";

const BASE = "/dashboard";

/** Operations home for YYYY-MM-DD. Omit asOf to use the server's today.
 *  exportLists asks for the same as-of with every filtered list row. */
export const getDashboardSummary = (asOf, { exportLists = false } = {}) => {
  const params = {};
  if (asOf) params.asOf = asOf;
  if (exportLists) params.export = "lists";
  return apiClient("get", `${BASE}/summary`, {
    params: Object.keys(params).length ? params : undefined,
  });
};

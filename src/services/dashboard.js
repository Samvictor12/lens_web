import { apiClient } from "./apiClient";

const BASE = "/dashboard";

/** Operations home for YYYY-MM-DD. Omit asOf to use the server's today. */
export const getDashboardSummary = (asOf) =>
  apiClient("get", `${BASE}/summary`, {
    params: asOf ? { asOf } : undefined,
  });

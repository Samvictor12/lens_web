import { apiClient } from "./apiClient";

const BASE = "/vendor-indirect-expenses";

export const getVendorIndirectExpenses = (params = {}) =>
  apiClient("get", BASE, { params });

export const createVendorIndirectExpense = (payload) =>
  apiClient("post", BASE, { data: payload });

export const payVendorIndirectExpenses = (payload) =>
  apiClient("post", `${BASE}/pay`, { data: payload });

export const getVendorIndirectExpense = (id) =>
  apiClient("get", `${BASE}/${id}`);

export const updateVendorIndirectExpense = (id, payload) =>
  apiClient("put", `${BASE}/${id}`, { data: payload });

export const listVendorIndirectExpensePayments = (params = {}) =>
  apiClient("get", `${BASE}/payments`, { params });

export const getVendorIndirectExpensePayment = (id) =>
  apiClient("get", `${BASE}/payments/${id}`);

export const updateVendorIndirectExpensePayment = (id, payload) =>
  apiClient("put", `${BASE}/payments/${id}`, { data: payload });

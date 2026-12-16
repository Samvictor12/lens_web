import api from "./api";
import { apiClient } from "./apiClient";

const BASE = "/spot-expenses";

export const listSpotExpenses = (params = {}) => apiClient("get", BASE, { params });

export const getSpotExpense = (id) => apiClient("get", `${BASE}/${id}`);

export async function createSpotExpense({ amount, categoryId, expenseForLedgerId, paidThroughLedgerId, notes, files }) {
  const formData = new FormData();
  formData.append("amount", String(amount));
  formData.append("categoryId", String(categoryId));
  formData.append("expenseForLedgerId", String(expenseForLedgerId));
  formData.append("paidThroughLedgerId", String(paidThroughLedgerId));
  formData.append("notes", notes ?? "");
  for (const file of files || []) {
    formData.append("attachments", file);
  }
  const response = await api.post(BASE, formData, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return response.data;
}

export function spotExpenseFileUrl(fileUrl) {
  if (!fileUrl) return null;
  if (/^https?:\/\//i.test(fileUrl)) return fileUrl;
  const base = (import.meta.env.VITE_WEB_API_URL || "http://localhost:5001/api").replace(/\/api\/?$/, "");
  return `${base}${fileUrl.startsWith("/") ? fileUrl : `/${fileUrl}`}`;
}

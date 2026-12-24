import api from "./api";
import { apiClient } from "./apiClient";

const BASE = "/spot-expenses";

export const listSpotExpenses = (params = {}) => apiClient("get", BASE, { params });

export const getSpotExpense = (id) => apiClient("get", `${BASE}/${id}`);

function appendPairFields(formData, payload) {
  formData.append("amount", String(payload.amount));
  formData.append("categoryId", String(payload.categoryId));
  formData.append("expenseForLedgerId", String(payload.expenseForLedgerId));
  formData.append("liabilityLedgerId", String(payload.expenseForLedgerId));
  formData.append("paidThroughLedgerId", String(payload.paidThroughLedgerId));
  formData.append("bankLedgerId", String(payload.paidThroughLedgerId));
  formData.append("description", payload.description ?? "");
  formData.append("expenseDate", payload.expenseDate ?? "");
  formData.append("billDate", payload.expenseDate ?? "");
  formData.append("dueDate", payload.dueDate ?? "");
  formData.append("referenceNo", payload.referenceNo ?? "");
  formData.append("notes", payload.notes ?? "");
  formData.append("paymentDate", payload.paymentDate ?? "");
  formData.append("paymentMethod", payload.paymentMethod ?? "");
  formData.append("paymentAmount", String(payload.amount));
  formData.append("totalAmount", String(payload.amount));
  formData.append("paymentReferenceNo", payload.paymentReferenceNo ?? payload.referenceNo ?? "");
  formData.append("paymentNotes", payload.paymentNotes ?? payload.notes ?? "");
  for (const file of payload.files || []) {
    formData.append("attachments", file);
  }
}

export async function createSpotExpense(payload) {
  const formData = new FormData();
  appendPairFields(formData, payload);
  const response = await api.post(BASE, formData, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return response.data;
}

export async function updateSpotExpense(id, payload) {
  const formData = new FormData();
  appendPairFields(formData, payload);
  const response = await api.put(`${BASE}/${id}`, formData, {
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

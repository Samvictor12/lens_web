import api from "./api";

/**
 * Extracts a clear, user-facing error message from Axios/API/validation errors.
 */
export function extractApiErrorMessage(error, fallback = "Request failed") {
  if (!error) return fallback;
  if (typeof error === "string") return error.trim() || fallback;

  const payload = error?.response?.data ?? error;
  if (typeof payload === "string") return payload.trim() || fallback;

  const baseMessage =
    typeof payload?.message === "string" && payload.message.trim()
      ? payload.message.trim()
      : typeof payload?.error === "string" && payload.error.trim()
        ? payload.error.trim()
        : null;

  const fieldItems = Array.isArray(payload?.errors)
    ? payload.errors
    : Array.isArray(payload?.details)
      ? payload.details
      : null;

  if (fieldItems && fieldItems.length > 0) {
    const formatted = fieldItems
      .map((item) => {
        if (typeof item === "string") return item.trim();
        const msg = typeof item?.message === "string" ? item.message.trim() : "";
        if (!msg) return null;
        if (!item.field) return msg;
        const fieldWords = String(item.field)
          .replace(/([a-z])([A-Z])/g, "$1 $2")
          .replace(/_/g, " ")
          .toLowerCase();
        const lowerMsg = msg.toLowerCase();
        return lowerMsg.includes(item.field.toLowerCase()) ||
          lowerMsg.includes(fieldWords)
          ? msg
          : `${item.field}: ${msg}`;
      })
      .filter(Boolean);

    if (formatted.length > 0) {
      const joined = [...new Set(formatted)].join("; ");
      if (!baseMessage || /^(validation failed|invalid request data\.?)$/i.test(baseMessage)) {
        return baseMessage ? `${baseMessage}: ${joined}` : joined;
      }
      return baseMessage;
    }
  }

  return (
    baseMessage ||
    (typeof error?.message === "string" && error.message.trim()) ||
    fallback
  );
}

export async function apiClient(method, url, options = {}) {
  try {
    const { data, params, headers, ...rest } = options;
    const response = await api.request({
      method,
      url,
      data,
      params,
      headers,
      ...rest,
    });

    return response.data;
  } catch (err) {
    const data = err?.response?.data;
    const message = extractApiErrorMessage(err, "Request failed");
    const apiError = new Error(message);

    if (data && typeof data === "object") {
      Object.assign(apiError, data);
    }
    apiError.message = message;
    apiError.status =
      err?.response?.status ??
      (typeof data?.status === "number" ? data.status : undefined);
    apiError.response = err?.response;

    throw apiError;
  }
}

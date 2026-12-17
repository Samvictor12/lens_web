import { toast } from "sonner";
import { downloadHtmlAsPdf } from "./downloadHtmlAsPdf.js";

export function getCustomerPhone(record) {
  const customer = record?.customer || {};
  return customer.phone || customer.alternatephone || "";
}

export function formatWhatsAppNumber(phone) {
  let cleaned = String(phone || "").replace(/\D/g, "");
  if (!cleaned) return "";
  if (cleaned.length === 11 && cleaned.startsWith("0")) {
    cleaned = cleaned.slice(1);
  }
  if (cleaned.length === 10) {
    return `91${cleaned}`;
  }
  return cleaned.startsWith("91") ? cleaned : `91${cleaned}`;
}

/** Open wa.me in a safe new tab; returns false if blocked by browser popup blocker. */
export function openWhatsAppTab(phone, message) {
  const number = formatWhatsAppNumber(phone);
  if (!number) return false;
  const url = `https://wa.me/${number}?text=${encodeURIComponent(message || "")}`;
  // Avoid `noopener` in feature string because spec mandates returning `null` even on success
  const win = window.open(url, "_blank");
  if (!win) return false;
  try {
    win.opener = null;
  } catch {
    /* ignore cross-origin restrictions */
  }
  return true;
}

/** Same pattern as Customer Portal — wa.me with 91 prefix. */
export function openWhatsApp(phone, message) {
  const number = formatWhatsAppNumber(phone);
  if (!number) {
    toast.error("No customer phone number available");
    return false;
  }
  const opened = openWhatsAppTab(phone, message);
  if (!opened) {
    toast.info("Popup blocked by browser", {
      description: "Click Open WhatsApp to continue.",
      action: {
        label: "Open WhatsApp",
        onClick: () => openWhatsAppTab(phone, message),
      },
    });
  }
  return opened;
}

/**
 * Download rendered HTML as a real .pdf file (no Chrome Print dialog),
 * then open the customer's WhatsApp chat for quick manual attachment.
 */
export async function shareHtmlPdfViaWhatsApp({
  html,
  filename,
  phone,
  message,
}) {
  if (!html) return false;
  try {
    const savedName = await downloadHtmlAsPdf(html, { filename });
    const number = formatWhatsAppNumber(phone);
    if (!number) {
      toast.info(`${savedName} downloaded`, {
        description: "No customer phone number available for WhatsApp.",
      });
      return true;
    }

    const opened = openWhatsAppTab(phone, message);
    if (opened) {
      toast.success(`${savedName} downloaded`, {
        description: "Attach the downloaded PDF in the WhatsApp chat.",
      });
    } else {
      toast.success(`${savedName} downloaded`, {
        description: "Popup blocked — click Open WhatsApp to attach the PDF.",
        action: {
          label: "Open WhatsApp",
          onClick: () => openWhatsAppTab(phone, message),
        },
      });
    }
    return true;
  } catch (err) {
    toast.error(err?.message || "Failed to generate PDF");
    return false;
  }
}

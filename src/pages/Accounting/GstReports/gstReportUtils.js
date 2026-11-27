export const fmt = (v) =>
  `₹${parseFloat(v || 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`;

export function todayInputDate() {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
}

export function firstDayOfMonth() {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), "01"].join("-");
}

export function lastDayOfMonth() {
  const d = new Date();
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0);
  return [last.getFullYear(), String(last.getMonth() + 1).padStart(2, "0"), String(last.getDate()).padStart(2, "0")].join("-");
}

function escapeHtmlText(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const PRINT_REPORT_STYLES = `
  @page { size: A4; margin: 16mm; }
  body { font-family: Arial, Helvetica, sans-serif; color: #111; font-size: 13px; }
  h1 { font-size: 18px; }
  table { width: 100%; border-collapse: collapse; margin-top: 10px; }
  th, td { border: 1px solid #999; padding: 6px 8px; text-align: left; font-size: 12px; }
  th { background: #f1f1f1; }
  .text-right { text-align: right; }
`;

/** Print HTML via hidden iframe (avoids blank popup tabs from noopener + document.write). */
export function printReport(title, html) {
  const safeTitle = escapeHtmlText(title);
  const docHtml = `<!DOCTYPE html><html><head><meta charset="utf-8" /><title>${safeTitle}</title>
    <style>${PRINT_REPORT_STYLES}</style></head><body>${html}</body></html>`;

  const iframe = document.createElement("iframe");
  iframe.setAttribute("title", safeTitle);
  iframe.style.cssText = "position:fixed;width:0;height:0;border:0;opacity:0;pointer-events:none;left:-9999px;";
  document.body.appendChild(iframe);

  const win = iframe.contentWindow;
  if (!win) {
    iframe.remove();
    return;
  }

  const doc = win.document;
  doc.open();
  doc.write(docHtml);
  doc.close();

  const cleanup = () => {
    setTimeout(() => iframe.remove(), 500);
  };

  const doPrint = () => {
    try {
      win.focus();
      win.print();
    } catch (_) {
      /* ignore */
    } finally {
      cleanup();
    }
  };

  if (doc.readyState === "complete") {
    setTimeout(doPrint, 150);
  } else {
    win.addEventListener("load", () => setTimeout(doPrint, 100), { once: true });
  }
}

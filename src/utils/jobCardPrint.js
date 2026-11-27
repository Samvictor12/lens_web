import QRCode from "qrcode";
import { formatJobCardDate } from "@/components/LensPrint/previews/JobCardPreview";
import {
  checkPrintServiceHealth,
  getPrinterConfigs,
  printRawToPrinter,
} from "@/services/printerConfig";

function parseExtraConfig(raw) {
  if (!raw) return {};
  if (typeof raw === "object") return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

export function getPrintModeFromConfig(cfg, chromeOnly = false, defaultMode = "exe") {
  if (chromeOnly) return "chrome";
  const extra = parseExtraConfig(cfg?.extra_config);
  return extra.printMode === "chrome" ? "chrome" : defaultMode;
}

export async function loadPrinterConfigMap() {
  const res = await getPrinterConfigs();
  const map = {};
  if (res?.success && Array.isArray(res.data)) {
    res.data.forEach((c) => {
      map[c.config_type] = c;
    });
  }
  return map;
}

export function resolveJobCardLensType(order) {
  if (!order) return "-";
  const raw =
    order.procurementType ||
    order.lensType?.name ||
    order.lensType?.label ||
    (typeof order.lensType === "string" ? order.lensType : null) ||
    order.Type?.name ||
    order.type_name ||
    order.orderType ||
    order.type;

  if (raw && typeof raw === "string") {
    const upper = raw.trim().toUpperCase();
    if (upper === "STOCK" || upper === "RX") return upper;
    return upper;
  }
  if (order.procurementType) return String(order.procurementType).trim().toUpperCase();
  if (order.lensType?.name) return String(order.lensType.name).trim().toUpperCase();
  return "STOCK";
}

function buildJobCardHtml({ orderNo, customerRefNo, orderDate, qrDataUrl, lensType }) {
  const ref = customerRefNo && String(customerRefNo).trim() ? customerRefNo : "-";
  const dateStr = formatJobCardDate(orderDate);
  const typeText = lensType && String(lensType).trim() ? String(lensType).trim() : "-";

  return `<!DOCTYPE html><html><head><meta charset="UTF-8"/>
<title>Job Card ${orderNo}</title>
<style>
  /* Physical label size when printing — 50 mm x 20 mm */
  @page { size: 50mm 20mm; margin: 0; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }

  .card {
    width: 50mm; height: 20mm;
    display: flex; flex-direction: row; align-items: stretch;
    font-family: Arial, Helvetica, sans-serif; overflow: hidden;
    background: #fff; color: #000;
  }
  .qr { width: 18mm; display: flex; align-items: center; justify-content: center; padding: 1mm; flex-shrink: 0; }
  .qr img { width: 16mm; height: 16mm; display: block; image-rendering: pixelated; }
  .sep { width: 0.4mm; background: #333; margin: 1mm 0; flex-shrink: 0; }
  .info {
    flex: 1; display: flex; flex-direction: column; justify-content: space-evenly;
    padding: 0.8mm 2mm; line-height: 1.15; min-width: 0;
  }
  .so { font-size: 7.5pt; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .type { font-size: 5.5pt; font-weight: 600; color: #111; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .ref, .dt { font-size: 5pt; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: #333; }

  /* Screen / Chrome dialog: scale up so 50×20 mm is comfortable to read */
  @media screen {
    html, body {
      width: 100%; height: 100%;
      background: #e8e8e8;
      display: flex; flex-direction: column; align-items: center; justify-content: center;
    }
    .hint {
      font-family: system-ui, sans-serif;
      font-size: 13px; color: #444; margin-bottom: 16px; text-align: center; max-width: 380px;
    }
    .stage {
      background: #fff;
      padding: 24px;
      border-radius: 8px;
      box-shadow: 0 4px 24px rgba(0,0,0,.12);
    }
    .card {
      width: 320px; height: 128px;
      border: 1px solid #ccc;
    }
    .qr { width: 115px; padding: 6px; }
    .qr img { width: 102px; height: 102px; }
    .sep { width: 2px; margin: 6px 0; }
    .info { padding: 6px 12px; }
    .so { font-size: 16px; }
    .type { font-size: 12px; }
    .ref, .dt { font-size: 11px; }
  }

  @media print {
    .hint, .stage { display: contents; }
    .hint { display: none !important; }
    html, body { width: 50mm; height: 20mm; background: #fff; }
    .card { width: 50mm; height: 20mm; border: none; }
  }
</style></head><body>
<p class="hint">Job Card preview (actual print size <strong>50 × 20 mm</strong>).<br/>
In the print dialog, choose your <strong>thermal printer</strong> or set paper to 50×20 mm.</p>
<div class="stage">
<div class="card">
  <div class="qr">${qrDataUrl ? `<img src="${qrDataUrl}" alt="QR"/>` : ""}</div>
  <div class="sep"></div>
  <div class="info">
    <div class="so">${escapeHtml(orderNo)}</div>
    <div class="type">Type: ${escapeHtml(typeText)}</div>
    <div class="ref">Ref: ${escapeHtml(ref)}</div>
    <div class="dt">Date: ${escapeHtml(dateStr)}</div>
  </div>
</div>
</div>
</body></html>`;
}

function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function chromePrintHtml(html) {
  // Hidden iframe — avoids a leftover about:blank window after the print dialog closes
  const iframe = document.createElement("iframe");
  iframe.setAttribute("title", "Job Card Print");
  iframe.style.cssText =
    "position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0;pointer-events:none;";
  document.body.appendChild(iframe);

  const cleanup = () => {
    try {
      iframe.remove();
    } catch {
      /* ignore */
    }
  };

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc) {
    cleanup();
    throw new Error("Could not open print frame for Job Card.");
  }

  doc.open();
  doc.write(html);
  doc.close();

  const win = iframe.contentWindow;
  setTimeout(() => {
    try {
      if (win) {
        win.onafterprint = cleanup;
        win.focus();
        win.print();
      }
      // Safety cleanup if onafterprint never fires (Cancel on some browsers)
      setTimeout(cleanup, 2000);
    } catch {
      cleanup();
    }
  }, 400);
}

/**
 * Print Job Card for a sale order.
 * @param {object} order — needs orderNo, customerRefNo, orderDate
 * @param {object} [opts]
 */
export async function printJobCard(order, opts = {}) {
  const orderNo = order?.orderNo || order?.order_number;
  if (!orderNo) throw new Error("Sale order number missing for Job Card.");

  const configs = opts.configs || (await loadPrinterConfigMap());
  const cfg = configs.JOB_CARD || {};
  const mode = getPrintModeFromConfig(cfg, false, "exe");
  const lensType = resolveJobCardLensType(order);
  const qrDataUrl = await QRCode.toDataURL(orderNo, {
    width: 200,
    margin: 0,
    errorCorrectionLevel: "M",
  });
  const html = buildJobCardHtml({
    orderNo,
    customerRefNo: order?.customerRefNo,
    orderDate: order?.orderDate,
    qrDataUrl,
    lensType,
  });

  if (mode === "chrome") {
    chromePrintHtml(html);
    return { mode: "chrome" };
  }

  const health = await checkPrintServiceHealth();
  if (!health) {
    throw new Error("Print service not running. Start LensPrintService.exe or switch Job Card to Chrome print.");
  }
  const printerName = cfg.printer_name;
  if (!printerName) {
    throw new Error("No Job Card printer configured. Go to Settings → Print Service.");
  }

  try {
    await printRawToPrinter({
      printerName,
      printType: "JOB_CARD",
      payload: {
        orderNo,
        customerRefNo: order?.customerRefNo || "-",
        orderDate: formatJobCardDate(order?.orderDate),
        qrValue: orderNo,
        lensType,
        widthMm: 50,
        heightMm: 20,
      },
    });
    return { mode: "exe", printerName };
  } catch {
    // Fallback: Chrome-sized print so user can pick the label printer
    chromePrintHtml(html);
    return { mode: "chrome-fallback", printerName };
  }
}

export { buildJobCardHtml, formatJobCardDate };

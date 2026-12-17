import QRCode from "qrcode";
import {
  formatJobCardDate,
  jobCardLayout,
  resolveJobCardCustomerName,
} from "@/components/LensPrint/previews/JobCardPreview";
import { resolveJobCardDimensions } from "@/constants/printPreviewFixtures";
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

function dash(value) {
  const text = String(value ?? "").trim();
  return text || "-";
}

export function resolveJobCardLensName(order) {
  return dash(order?.lensProduct?.lens_name || order?.lensProductName || order?.lensName);
}

export function resolveJobCardCategory(order) {
  return dash(order?.category?.name || order?.lensProduct?.category?.name || order?.categoryName);
}

function buildJobCardHtml({
  orderNo,
  customerName,
  customerRefNo,
  orderDate,
  qrDataUrl,
  lensType,
  lensName,
  categoryName,
  widthMm,
  heightMm,
}) {
  const ref = customerRefNo && String(customerRefNo).trim() ? customerRefNo : "-";
  const dateStr = formatJobCardDate(orderDate);
  const typeText = lensType && String(lensType).trim() ? String(lensType).trim() : "-";
  const layout = jobCardLayout(widthMm, heightMm);
  const w = layout.widthMm;
  const h = layout.heightMm;

  return `<!DOCTYPE html><html><head><meta charset="UTF-8"/>
<title>Job Card ${orderNo}</title>
<style>
  @page { size: ${w}mm ${h}mm; margin: 0; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  .card {
    width: ${w}mm; height: ${h}mm;
    display: flex; flex-direction: row; align-items: stretch;
    font-family: Arial, Helvetica, sans-serif; overflow: hidden;
    background: #fff; color: #000;
  }
  .staple { width: ${layout.stapleMm}mm; flex-shrink: 0; }
  .qr { width: ${layout.qrMm}mm; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
  .qr img { width: ${layout.qrMm}mm; height: ${layout.qrMm}mm; display: block; image-rendering: pixelated; }
  .sep { width: 0.35mm; background: #000; margin: ${layout.padY}mm 0.8mm; flex-shrink: 0; }
  .info {
    flex: 1; display: flex; flex-direction: column; justify-content: space-evenly;
    padding: ${layout.padY}mm 1.2mm ${layout.padY}mm 0; min-width: 0; line-height: 1.05;
  }
  .line { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: #000; font-weight: 600; font-size: ${layout.bodyMm}mm; }
  .so { font-weight: 700; font-size: ${layout.orderMm}mm; }
  @media screen {
    html, body {
      width: 100%; height: 100%;
      background: #e8e8e8;
      display: flex; flex-direction: column; align-items: center; justify-content: center;
    }
    .hint {
      font-family: system-ui, sans-serif;
      font-size: 13px; color: #444; margin-bottom: 16px; text-align: center; max-width: 420px;
    }
    .stage { background: #fff; padding: 16px; border-radius: 8px; box-shadow: 0 4px 24px rgba(0,0,0,.12); }
    .card { border: 1px solid #ccc; }
  }
  @media print {
    .hint { display: none !important; }
    .stage { display: contents; }
    html, body { width: ${w}mm; height: ${h}mm; background: #fff; }
    .card { border: none; }
  }
</style></head><body>
<p class="hint">Job Card print size <strong>${w} × ${h} mm</strong>. Left 15 mm is blank for the stapler.<br/>
In the print dialog set paper to ${w}×${h} mm, margins none, scale 100%.</p>
<div class="stage">
<div class="card">
  <div class="staple"></div>
  <div class="qr">${qrDataUrl ? `<img src="${qrDataUrl}" alt="QR"/>` : ""}</div>
  <div class="sep"></div>
  <div class="info">
    <div class="line so">${escapeHtml(orderNo)}</div>
    <div class="line">Cust: ${escapeHtml(dash(customerName))}</div>
    <div class="line">Lens: ${escapeHtml(dash(lensName))}</div>
    <div class="line">Category: ${escapeHtml(dash(categoryName))}</div>
    <div class="line">Type: ${escapeHtml(typeText)}</div>
    <div class="line">Ref: ${escapeHtml(ref)}</div>
    <div class="line">Date: ${escapeHtml(dateStr)}</div>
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
  const customerName = resolveJobCardCustomerName(order);
  const lensType = resolveJobCardLensType(order);
  const lensName = resolveJobCardLensName(order);
  const categoryName = resolveJobCardCategory(order);
  const dim = resolveJobCardDimensions(cfg);
  const qrDataUrl = await QRCode.toDataURL(orderNo, {
    width: 200,
    margin: 0,
    errorCorrectionLevel: "M",
  });
  const html = buildJobCardHtml({
    orderNo,
    customerName,
    customerRefNo: order?.customerRefNo,
    orderDate: order?.orderDate,
    qrDataUrl,
    lensType,
    lensName,
    categoryName,
    widthMm: dim.widthMm,
    heightMm: dim.heightMm,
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
        customerName,
        customerRefNo: order?.customerRefNo || "-",
        orderDate: formatJobCardDate(order?.orderDate),
        qrValue: orderNo,
        lensType,
        lensName,
        categoryName,
        widthMm: dim.widthMm,
        heightMm: dim.heightMm,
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

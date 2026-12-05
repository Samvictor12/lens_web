import {
  checkPrintServiceHealth,
  getPrinterConfigs,
  printRawToPrinter,
} from "@/services/printerConfig";
import { getPrintModeFromConfig, loadPrinterConfigMap } from "@/utils/jobCardPrint";
import {
  printCustomerCard,
  chromePrintCustomerCards,
  buildCustomerCardPayload,
  makeOrderQrDataUrl,
} from "@/utils/customerCardPrint";
import { printHtmlDocument } from "@/utils/printHtmlDocument";
import { BARCODE_LABEL_DIMENSIONS } from "@/constants/printPreviewFixtures";

/**
 * Resolves width/height in mm and dots from printer config or paper_size key.
 * Defaults to 50x30 mm if not set.
 */
export function resolveBarcodeLabelDimensions(configOrSize) {
  const key =
    typeof configOrSize === "string"
      ? configOrSize
      : configOrSize?.paper_size;

  if (key && BARCODE_LABEL_DIMENSIONS[key]) {
    return BARCODE_LABEL_DIMENSIONS[key];
  }

  if (
    typeof configOrSize === "object" &&
    configOrSize?.label_width &&
    configOrSize?.label_height
  ) {
    const wMm = Math.round(configOrSize.label_width / 8);
    const hMm = Math.round(configOrSize.label_height / 8);
    return {
      widthMm: wMm,
      heightMm: hMm,
      widthDots: configOrSize.label_width,
      heightDots: configOrSize.label_height,
      label: `${wMm} × ${hMm} mm`,
    };
  }

  return BARCODE_LABEL_DIMENSIONS.Label_50x30;
}

/**
 * Eyes to print for one SO — Right first, then Left (only selected eyes).
 * @returns {('R'|'L')[]}
 */
export function listBarcodeEyes(order) {
  const eyes = [];
  if (order?.rightEye) eyes.push("R");
  if (order?.leftEye) eyes.push("L");
  return eyes;
}

/**
 * Single-eye barcode payload — same field design as DC Customer Card.
 * One label = one eye row in a large Rx table + QR (orderNo).
 */
export function buildSingleEyeBarcodePayload(order, eye) {
  const card = buildCustomerCardPayload(order);
  const isR = eye === "R";
  const rx = isR ? card.right : card.left;
  const row = {
    eye,
    sph: rx.sph,
    cyl: rx.cyl,
    axis: rx.axis,
    add: rx.add,
    fh: rx.fh,
  };

  return {
    orderNo: card.orderNo,
    eye,
    lensLine: card.lensLine,
    productLine: card.lensLine,
    coating: card.coating,
    category: card.category,
    categoryName: card.categoryName,
    customerName: card.customerName,
    customerRefNo: card.customerRefNo,
    orderDate: card.orderDate,
    showAdd: card.showAdd,
    row,
    /** legacy / preview helpers */
    activeRx: {
      sph: rx.sph,
      cyl: rx.cyl,
      axis: rx.axis,
      add: rx.add,
      dia: rx.fh,
      fh: rx.fh,
    },
    right: card.right,
    left: card.left,
    rightEye: isR,
    leftEye: !isR,
  };
}

/** @deprecated use buildSingleEyeBarcodePayload — kept for Settings fixtures */
export function buildBarcodePayload(order) {
  const card = buildCustomerCardPayload(order);
  return {
    orderNo: card.orderNo,
    lensLine: card.lensLine,
    productLine: card.lensLine,
    coating: card.coating,
    category: card.category,
    ptName: card.ptName,
    customerName: card.customerName,
    customerRefNo: card.customerRefNo,
    orderDate: card.orderDate,
    showAdd: card.showAdd,
    leftEye: card.leftEye,
    rightEye: card.rightEye,
    left: { ...card.left, dia: card.left.fh },
    right: { ...card.right, dia: card.right.fh },
  };
}

const PX_PER_MM = 8;
const FONT = "Arial, Helvetica, sans-serif";

export const BARCODE_CHROME_PRINT_HINT =
  "Chrome: Headers & footers OFF · Margins None · Scale 100% · Layout Portrait · Paper matching your printer";

export function getBarcodeChromePrintHint(dim) {
  const w = dim?.widthMm || 50;
  const h = dim?.heightMm || 30;
  return `Chrome: Headers & footers OFF · Margins None · Scale 100% · Layout Portrait · Paper ${w}×${h} mm`;
}

function resolveBarcodeRow(p) {
  if (p?.row?.eye) return p.row;
  const rx = p?.activeRx || {};
  return {
    eye: p?.eye || "R",
    sph: rx.sph ?? "-",
    cyl: rx.cyl ?? "-",
    axis: rx.axis ?? "-",
    add: rx.add ?? "-",
    fh: rx.fh ?? rx.dia ?? "-",
  };
}

/**
 * Dispatch QR in pixels. Same rule as the print service: grow with the
 * content box, and leave room for two prescription rows plus the footer.
 */
function dispatchQrSizePx(width, height) {
  const wMm = width / PX_PER_MM;
  const hMm = height / PX_PER_MM;
  const scaleH = Math.max(0.65, Math.min(1.1, 0.42 + 0.58 * (hMm / 50)));
  const scaleW = Math.max(0.65, Math.min(1.1, 0.42 + 0.58 * (wMm / 75)));
  const topPad = Math.max(0.4, 0.6 * scaleH);
  const footReserve = Math.max(2.0, 3.2 * scaleH);
  const rowReserve = 2 * Math.max(2.2, 3.4 * scaleH);
  const maxByHeight = hMm - topPad - footReserve - rowReserve - 0.6;
  const marginL = Math.max(1.8, 3.5 * scaleW);
  const maxByWidth = (wMm - marginL - 1.5) * 0.5;
  const target = Math.max(hMm * 0.42, wMm * 0.24);
  const qrMm = Math.max(5, Math.min(target, maxByHeight, maxByWidth));
  return Math.max(28, Math.round(qrMm * PX_PER_MM));
}

/**
 * Shared label paint — scalable to 50x30, 60x20, 60x30, 75x50 mm (preview + print).
 */
async function paintBarcodeLabel(ctx, width, height, payload, qrDataUrl) {
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "#000";
  ctx.textBaseline = "top";
  ctx.imageSmoothingEnabled = false;

  const p = payload || {};
  const row = resolveBarcodeRow(p);
  const showAdd = !!p.showAdd;

  // Baseline 75x50 mm = 600x400 px @ 8 px/mm
  const scaleH = height / 400;
  const scaleW = width / 600;
  const scale = Math.min(scaleW, scaleH);

  // Typography scale with a higher floor so text stays readable on smaller labels
  const typoScale = Math.max(0.65, Math.min(1.15, 0.42 + 0.58 * scaleH));

  const pad = Math.max(8, Math.round(18 * scaleW));
  const qrSize = dispatchQrSizePx(width, height);
  const metaMaxW = width - pad * 2 - qrSize - Math.max(6, Math.round(10 * scale));

  const lensSize = Math.max(13, Math.round(25 * typoScale));
  const metaSize = Math.max(11, Math.round(19 * typoScale));
  const metaLine = Math.max(13, Math.round(24 * typoScale));
  const footSize = Math.max(10, Math.round(17 * typoScale));

  if (qrDataUrl) {
    await drawImage(ctx, qrDataUrl, width - pad - qrSize, pad, qrSize, qrSize);
  }

  ctx.font = `bold ${lensSize}px ${FONT}`;
  const maxLensLines = height <= 180 ? 1 : 2;
  const lensValue =
    String(p.lensLine || p.productLine || "")
      .replace(/^Lens name:\s*/i, "")
      .trim() || "-";
  let y = wrapText(
    ctx,
    lensValue,
    pad,
    pad,
    metaMaxW,
    Math.max(14, Math.round(26 * typoScale)),
    maxLensLines
  );

  ctx.font = `bold ${metaSize}px ${FONT}`;
  const metaLines = [
    `${p.coating || "-"}`,
    `${p.category || p.categoryName || "-"}`,
    `${p.customerName || "-"}`,
  ];
  for (const line of metaLines) {
    ctx.fillText(fitText(ctx, line, metaMaxW), pad, y);
    y += metaLine;
  }

  const tableTop = Math.max(y + Math.round(3 * scale), pad + qrSize + Math.round(3 * scale));
  const footY = height - pad - footSize;
  const availableH = Math.max(16, footY - tableTop - Math.round(4 * scale));
  const rowH = Math.max(10, Math.min(Math.round(availableH / 2), Math.round(38 * typoScale)));

  const headers = ["", "sph", "cyl", "Ax", ...(showAdd ? ["Add"] : []), "FH"];
  const vals = [
    String(row.eye || p.eye || ""),
    String(row.sph || "-"),
    String(row.cyl || "-"),
    String(row.axis || "-"),
    ...(showAdd ? [String(row.add && row.add !== "-" ? row.add : "-")] : []),
    String(row.fh || row.dia || "-"),
  ];
  const colW = (width - pad * 2) / headers.length;
  const headSize = Math.max(11, Math.round(20 * typoScale));
  const valSize = Math.max(12, Math.round(24 * typoScale));
  const eyeSize = Math.max(13, Math.round(26 * typoScale));

  headers.forEach((h, c) => {
    drawCellText(ctx, h, pad + c * colW, tableTop, colW, rowH, headSize, true);
  });
  vals.forEach((v, c) => {
    drawCellText(
      ctx,
      v,
      pad + c * colW,
      tableTop + rowH,
      colW,
      rowH,
      c === 0 ? eyeSize : valSize,
      c === 0
    );
  });

  ctx.font = `bold ${footSize}px ${FONT}`;
  ctx.fillText(fitText(ctx, `Ref: ${p.customerRefNo || "-"}`, (width - pad * 2) * 0.55), pad, footY);
  const dateStr = `Date: ${p.orderDate || "-"}`;
  ctx.fillText(dateStr, width - pad - ctx.measureText(dateStr).width, footY);
}

/** Render barcode artwork onto canvas with target label dimensions. */
export async function renderBarcodeArtworkCanvas(payload, qrDataUrl, dimensions = null) {
  const dim = resolveBarcodeLabelDimensions(dimensions || payload?.dimensions);
  const w = dim.widthDots || dim.widthMm * PX_PER_MM;
  const h = dim.heightDots || dim.heightMm * PX_PER_MM;

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas not available for barcode print.");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  // Physical label stays the selected size. Artwork is 5 mm smaller and centered.
  const inset = 2.5 * PX_PER_MM;
  const contentW = Math.max(40, w - inset * 2);
  const contentH = Math.max(32, h - inset * 2);
  ctx.save();
  ctx.translate(inset, inset);
  await paintBarcodeLabel(ctx, contentW, contentH, payload, qrDataUrl);
  ctx.restore();
  return canvas;
}

/** @deprecated alias — same as renderBarcodeArtworkCanvas */
export async function renderBarcodePrintCanvas(payload, qrDataUrl, dimensions = null) {
  return renderBarcodeArtworkCanvas(payload, qrDataUrl, dimensions);
}

/** Upright artwork as a PNG data URL (for on-screen preview). */
export async function buildBarcodeArtworkDataUrl(payload, dimensions = null) {
  const dim = resolveBarcodeLabelDimensions(dimensions || payload?.dimensions);
  const qr = await makeOrderQrDataUrl(payload?.orderNo);
  const canvas = await renderBarcodeArtworkCanvas(payload, qr, dim);
  return canvas.toDataURL("image/png");
}

function fitText(ctx, text, maxW) {
  let s = String(text);
  if (ctx.measureText(s).width <= maxW) return s;
  while (s.length > 1 && ctx.measureText(`${s}…`).width > maxW) s = s.slice(0, -1);
  return `${s}…`;
}

/** Word-wrap up to maxLines; returns the y below the last line. */
function wrapText(ctx, text, x, y, maxW, lineH, maxLines) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (line && ctx.measureText(test).width > maxW) {
      lines.push(line);
      line = w;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  const shown = lines.slice(0, maxLines);
  if (lines.length > maxLines) shown[maxLines - 1] = lines.slice(maxLines - 1).join(" ");
  shown.forEach((l, i) => ctx.fillText(fitText(ctx, l, maxW), x, y + i * lineH));
  return y + shown.length * lineH;
}

function drawCellText(ctx, text, x, y, w, h, size) {
  ctx.fillStyle = "#000";
  ctx.font = `bold ${size}px ${FONT}`;
  const label = fitText(ctx, text, w - 6);
  ctx.fillText(label, x + (w - ctx.measureText(label).width) / 2, y + (h - size) / 2);
}

function drawImage(ctx, src, x, y, w, h) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      ctx.drawImage(img, x, y, w, h);
      resolve();
    };
    img.onerror = () => resolve();
    img.src = src;
  });
}

/**
 * Chrome print — one PNG page per eye matching configured label dimensions (same canvas as preview).
 */
export async function chromePrintBarcodeLabels(payloads, dimensions = null) {
  if (!payloads.length) return;
  const dim = resolveBarcodeLabelDimensions(dimensions || payloads[0]?.dimensions);
  const wMm = dim.widthMm || 50;
  const hMm = dim.heightMm || 30;

  const qrMap = {};
  for (const p of payloads) {
    if (p.orderNo && !qrMap[p.orderNo]) {
      qrMap[p.orderNo] = await makeOrderQrDataUrl(p.orderNo);
    }
  }

  const imgs = [];
  for (const p of payloads) {
    const canvas = await renderBarcodeArtworkCanvas(p, qrMap[p.orderNo] || null, dim);
    imgs.push(canvas.toDataURL("image/png"));
  }

  const pageW = `${(wMm - 0.5).toFixed(1)}mm`;
  const pageH = `${(hMm - 0.5).toFixed(1)}mm`;

  const pages = imgs
    .map(
      (src) =>
        `<div class="page"><img src="${src}" width="${wMm}mm" height="${hMm}mm" alt=""/></div>`
    )
    .join("");

  const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"/><title></title>
<style>
@page {
  size: ${wMm}mm ${hMm}mm;
  margin: 0;
}
* {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
}
html, body {
  margin: 0 !important;
  padding: 0 !important;
  width: 100%;
  height: auto;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
  background: #fff;
  overflow: hidden;
}
.stage {
  display: block;
  margin: 0 !important;
  padding: 0 !important;
  font-size: 0;
  line-height: 0;
}
.page {
  width: ${pageW};
  height: ${pageH};
  max-width: ${pageW};
  max-height: ${pageH};
  overflow: hidden;
  margin: 0 !important;
  padding: 0 !important;
  font-size: 0;
  line-height: 0;
  page-break-inside: avoid;
  break-inside: avoid;
}
.page:not(:last-child) {
  page-break-after: always;
  break-after: page;
}
.page:last-child {
  page-break-after: avoid;
  break-after: avoid;
}
.page img {
  width: ${pageW};
  height: ${pageH};
  max-width: ${pageW};
  max-height: ${pageH};
  display: block;
  object-fit: fill;
  margin: 0 !important;
  padding: 0 !important;
}
</style></head><body>
<div class="stage">${pages}</div>
</body></html>`;

  printHtmlDocument(html, { title: " ", delayMs: 500, waitForImages: true });
}

/** Print DC Customer Barcode for one SO — separate physical labels, R then L. */
export async function printCustomerBarcode(order, opts = {}) {
  const eyes = listBarcodeEyes(order);
  if (!order?.orderNo && !order?.order_number) {
    throw new Error("Order number missing for barcode print.");
  }
  if (!eyes.length) {
    throw new Error("No eye selected — nothing to print on barcode label.");
  }

  const configs = opts.configs || (await loadPrinterConfigMap());
  const cfg = configs.BARCODE_LABEL || {};
  const mode = getPrintModeFromConfig(cfg, false, "exe");
  const barcodeDimensions = resolveBarcodeLabelDimensions(cfg);

  const payloads = eyes.map((eye) => ({
    ...buildSingleEyeBarcodePayload(order, eye),
    widthMm: barcodeDimensions.widthMm,
    heightMm: barcodeDimensions.heightMm,
    dimensions: barcodeDimensions,
  }));

  if (mode === "chrome") {
    await chromePrintBarcodeLabels(payloads, barcodeDimensions);
    return { mode: "chrome", labels: payloads.length };
  }

  const health = await checkPrintServiceHealth();
  if (!health) throw new Error("Print service not running. Start LensPrintService.exe.");
  if (!cfg.printer_name) {
    throw new Error("No barcode printer configured. Go to Settings → Print Service.");
  }
  for (const payload of payloads) {
    await printRawToPrinter({
      printerName: cfg.printer_name,
      printType: "BARCODE_LABEL",
      payload,
    });
  }
  return { mode: "exe", printerName: cfg.printer_name, labels: payloads.length };
}

export { printCustomerCard, buildCustomerCardPayload };

/**
 * Build print plan: modes, preview items, Cards-then-Barcodes order.
 */
export async function buildDispatchPrintPlan(orders, flags = {}) {
  const { printCard = false, printBarcode = false } = flags;
  const list = Array.isArray(orders) ? orders.filter(Boolean) : [];
  const configs = await loadPrinterConfigMap();
  const cardCfg = configs.AUTHENTICITY_CARD || {};
  const barcodeCfg = configs.BARCODE_LABEL || {};
  const cardMode = printCard ? getPrintModeFromConfig(cardCfg, false, "exe") : null;
  const barcodeMode = printBarcode ? getPrintModeFromConfig(barcodeCfg, false, "exe") : null;
  const barcodeDimensions = resolveBarcodeLabelDimensions(barcodeCfg);

  const cardOrders = printCard ? list : [];
  const cardPayloads = cardOrders.map((o) => ({
    order: o,
    payload: buildCustomerCardPayload(o),
  }));
  const barcodeItems = [];
  if (printBarcode) {
    for (const order of list) {
      for (const eye of listBarcodeEyes(order)) {
        barcodeItems.push({
          order,
          eye,
          payload: {
            ...buildSingleEyeBarcodePayload(order, eye),
            widthMm: barcodeDimensions.widthMm,
            heightMm: barcodeDimensions.heightMm,
            dimensions: barcodeDimensions,
          },
        });
      }
    }
  }

  const needsExePreview =
    (cardMode === "exe" && cardOrders.length > 0) ||
    (barcodeMode === "exe" && barcodeItems.length > 0);

  return {
    orders: list,
    printCard,
    printBarcode,
    configs,
    cardMode,
    barcodeMode,
    barcodeDimensions,
    cardOrders,
    cardPayloads,
    barcodeItems,
    needsExePreview,
    previewCards: cardMode === "exe" ? cardOrders : [],
    previewCardPayloads: cardMode === "exe" ? cardPayloads : [],
    previewBarcodes: barcodeMode === "exe" ? barcodeItems : [],
  };
}

/**
 * Execute plan: all Cards first, then all Barcodes (R→L).
 */
export async function executeDispatchPrintPlan(plan) {
  if (!plan) return { printed: 0, errors: [] };
  const {
    cardOrders = [],
    barcodeItems = [],
    cardMode,
    barcodeMode,
    configs,
    printCard,
    printBarcode,
    barcodeDimensions,
  } = plan;

  let printed = 0;
  const errors = [];

  if (printCard && cardOrders.length) {
    if (cardMode === "exe") {
      for (const order of cardOrders) {
        try {
          await printCustomerCard(order, { configs });
          printed += 1;
        } catch (e) {
          errors.push(`${order.orderNo || order.id} card: ${e.message}`);
        }
      }
    } else if (cardMode === "chrome") {
      try {
        await chromePrintCustomerCards(cardOrders);
        printed += cardOrders.length;
      } catch (e) {
        errors.push(`card chrome: ${e.message}`);
      }
    }
  }

  if (printBarcode && barcodeItems.length) {
    if (barcodeMode === "exe") {
      const cfg = configs?.BARCODE_LABEL || {};
      try {
        const health = await checkPrintServiceHealth();
        if (!health) throw new Error("Print service not running. Start LensPrintService.exe.");
        if (!cfg.printer_name) {
          throw new Error("No barcode printer configured. Go to Settings → Print Service.");
        }
        for (const item of barcodeItems) {
          try {
            await printRawToPrinter({
              printerName: cfg.printer_name,
              printType: "BARCODE_LABEL",
              payload: item.payload,
            });
            printed += 1;
          } catch (e) {
            errors.push(
              `${item.order?.orderNo || item.order?.id} barcode ${item.eye}: ${e.message}`
            );
          }
        }
      } catch (e) {
        errors.push(`barcode batch: ${e.message}`);
      }
    } else if (barcodeMode === "chrome") {
      try {
        const dim = barcodeDimensions || resolveBarcodeLabelDimensions(configs?.BARCODE_LABEL);
        await chromePrintBarcodeLabels(barcodeItems.map((i) => i.payload), dim);
        printed += barcodeItems.length;
      } catch (e) {
        errors.push(`barcode chrome: ${e.message}`);
      }
    }
  }

  if (errors.length && printed === 0) {
    throw new Error(errors[0]);
  }
  return { printed, errors };
}

export async function printDispatchLabelsForOrders(orders, flags = {}) {
  const plan = await buildDispatchPrintPlan(orders, flags);
  if (!plan.printCard && !plan.printBarcode) return { printed: 0 };
  return executeDispatchPrintPlan(plan);
}

export { getPrinterConfigs };

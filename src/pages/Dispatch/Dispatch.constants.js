import { toast } from "sonner";
import {
  chunkArray,
  formatGoodsDescriptionPlain,
  formatInvoiceGoodsDescription,
  INVOICE_ROWS_PER_PAGE,
} from "../Billing/Billing.constants.js";
import { printHtmlDocument } from "@/utils/printHtmlDocument";
import {
  getCustomerPhone,
  openWhatsApp,
  shareHtmlPdfViaWhatsApp,
} from "../../utils/whatsappShare.js";

export const DISPATCH_ROWS_PER_PAGE = INVOICE_ROWS_PER_PAGE;

function dash(v) {
  if (v === null || v === undefined || v === "") return "—";
  return String(v);
}

function escapeHtml(v) {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function lineQty(o) {
  const r = o.rightEye ? 1 : 0;
  const l = o.leftEye ? 1 : 0;
  const eyes = r + l;
  return eyes > 0 ? eyes : 1;
}

/**
 * Format a dispatch date without time (e.g., "7 Dec 2026" or "7 Dec 26").
 * @param {string|Date|null|undefined} value
 * @param {{ shortYear?: boolean }} [options]
 * @returns {string|null}
 */
export function formatDispatchDate(value, { shortYear = false } = {}) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: shortYear ? "2-digit" : "numeric",
  });
}

/**
 * Format a dispatch timestamp with date and 12-hour time (e.g., "7 Dec 2026, 11:07 am").
 * @param {string|Date|null|undefined} value
 * @param {{ shortYear?: boolean }} [options]
 * @returns {string|null}
 */
export function formatDispatchDateTime(value, { shortYear = false } = {}) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: shortYear ? "2-digit" : "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

/**
 * Build A4 Dispatch Challan HTML (multi-SO DC).
 * Mirrors invoice preview pattern: compact A4 sheets (max 15 rows per sheet) + print popup.
 */
export function buildDispatchHtml(dispatch, companyOverride) {
  const company = companyOverride || dispatch?.company || {};
  const customer = dispatch?.customer || {};
  const orders = dispatch?.saleOrders || [];
  const deliveryPerson = dispatch?.deliveryPerson || {};

  const companyName = escapeHtml(company.companyName || company.name || "—");
  const sellerAddress = escapeHtml(
    [company.address, company.city, company.state, company.pincode].filter(Boolean).join(", ")
  );
  const buyerName = escapeHtml(customer.shopname || customer.name || "—");
  const buyerAddress = escapeHtml(
    [customer.address, customer.city, customer.state, customer.pincode].filter(Boolean).join(", ")
  );
  const buyerPhone = escapeHtml(dash(customer.phone));

  const expectedDate = formatDispatchDate(dispatch?.expectedDeliveryDate) || "—";
  const createdDate = formatDispatchDate(dispatch?.createdAt) || "—";
  const actualDateTime = formatDispatchDateTime(dispatch?.actualDeliveryDate);
  const printNow = new Date().toLocaleString("en-IN");
  const statusLabel = escapeHtml(dash(dispatch?.status));

  const customerSignature =
    dispatch?.deliverySignature ||
    orders.find((o) => o?.deliverySignature)?.deliverySignature ||
    "";
  const receivedSignHtml = customerSignature
    ? `<img src="${customerSignature}" alt="Customer Signature" class="sign-img"/>`
    : "";
  const isDelivered = dispatch?.status === "DELIVERED" || Boolean(actualDateTime);
  const deliveryPersonName = isDelivered ? (deliveryPerson.name || dispatch?.driverName || "") : "";

  const orderRows = orders.map((o, idx) => {
    const qty = lineQty(o);
    const refs = [o.customerRefNo, o.itemRefNo].filter(Boolean).join(" / ") || "—";
    return `<tr>
      <td class="c num">${idx + 1}</td>
      <td>${escapeHtml(dash(o.orderNo))}</td>
      <td>${escapeHtml(refs)}</td>
      <td class="desc">${formatInvoiceGoodsDescription(o)}</td>
      <td class="c num">${qty}</td>
    </tr>`;
  });

  const logoHtml = company.logo
    ? `<img class="logo" src="${escapeHtml(company.logo)}" alt=""/>`
    : "";

  const deliveryMeta = [
    deliveryPerson.name ? `Agent: ${escapeHtml(deliveryPerson.name)}` : null,
    dispatch?.vehicleNumber ? `Vehicle: ${escapeHtml(dispatch.vehicleNumber)}` : null,
    dispatch?.driverContact || deliveryPerson.phonenumber
      ? `Contact: ${escapeHtml(dispatch?.driverContact || deliveryPerson.phonenumber)}`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const rowPages = chunkArray(orderRows, DISPATCH_ROWS_PER_PAGE);
  const totalPages = rowPages.length;

  const renderItemsTable = (rowsHtml) => `
    <table class="items">
      <thead>
        <tr>
          <th class="c" style="width:4%">#</th>
          <th style="width:14%">Order No</th>
          <th style="width:14%">Ref</th>
          <th style="width:61%">Description</th>
          <th class="c" style="width:7%">Qty</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml || `<tr><td colspan="5" class="c muted">No sale orders on this dispatch</td></tr>`}
      </tbody>
    </table>`;

  const fullHeaderHtml = (pageNum) => `
    <header class="header">
      <div class="brand">
        ${logoHtml}
        <div>
          <div class="company-name">${companyName}</div>
          ${company.tagline ? `<div class="tagline">${escapeHtml(company.tagline)}</div>` : ""}
          <div class="muted">${sellerAddress || "—"}</div>
          <div class="muted">
            ${company.phone ? `Ph: ${escapeHtml(company.phone)}` : ""}
            ${company.phone && company.email ? " · " : ""}
            ${company.email ? `Email: ${escapeHtml(company.email)}` : ""}
          </div>
        </div>
      </div>
      <div class="inv-head">
        <div class="doc-title">DISPATCH CHALLAN</div>
        <div class="inv-meta">
          <div><span class="lbl">DC No</span><strong>${escapeHtml(dash(dispatch?.dcNumber))}</strong></div>
          <div><span class="lbl">Created</span><strong>${createdDate}</strong></div>
          <div><span class="lbl">Expected</span><strong>${expectedDate}</strong></div>
          ${actualDateTime ? `<div><span class="lbl">Delivered</span><strong>${escapeHtml(actualDateTime)}</strong></div>` : ""}
          <div><span class="lbl">Status</span><strong>${statusLabel}</strong></div>
          ${totalPages > 1 ? `<div><span class="lbl">Page</span><strong>${pageNum} of ${totalPages}</strong></div>` : ""}
        </div>
      </div>
    </header>

    <section class="parties">
      <div class="party">
        <div class="party-title">Deliver To</div>
        <div class="party-name">${buyerName}</div>
        <div class="muted">${buyerAddress || "—"}</div>
        <div class="muted">Phone: ${buyerPhone}</div>
      </div>
      <div class="party">
        <div class="party-title">Dispatch Details</div>
        <div class="muted">Orders: <strong>${orders.length}</strong></div>
        ${deliveryMeta ? `<div class="muted">${deliveryMeta}</div>` : ""}
        ${dispatch?.deliveryNotes ? `<div class="muted">Notes: ${escapeHtml(dispatch.deliveryNotes)}</div>` : ""}
      </div>
    </section>`;

  const continuationHeaderHtml = (pageNum) => `
    <header class="cont-header">
      <div>
        <span class="cont-company">${companyName}</span>
        <span class="cont-badge">DISPATCH CHALLAN (Continued)</span>
      </div>
      <div class="cont-meta">
        <span><span class="lbl">DC No</span><strong>${escapeHtml(dash(dispatch?.dcNumber))}</strong></span>
        <span><span class="lbl">Deliver To</span><strong>${buyerName}</strong></span>
        <span><span class="lbl">Orders</span><strong>${orders.length}</strong></span>
        <span><span class="lbl">Page</span><strong>${pageNum} of ${totalPages}</strong></span>
      </div>
    </header>`;

  const footerHtml = (pageNum) => `
    <footer class="footer">
      <div class="sign-row">
        <div class="sign">
          <div class="sign-box ${deliveryPersonName ? "has-sign" : ""}">
            ${deliveryPersonName ? `<div class="sign-name">${escapeHtml(deliveryPersonName)}</div>` : ""}
          </div>
          <div class="sign-caption">Delivered By</div>
        </div>
        <div class="sign">
          <div class="sign-box ${receivedSignHtml ? "has-sign" : ""}">
            ${receivedSignHtml}
          </div>
          <div class="sign-caption">
            Received By
            ${actualDateTime ? ` &middot; ${escapeHtml(actualDateTime)}` : ""}
          </div>
        </div>
      </div>
      <div class="print-meta">Printed ${escapeHtml(printNow)}${totalPages > 1 ? ` · Page ${pageNum} of ${totalPages}` : ""}</div>
    </footer>`;

  // Paginated A4 dispatch sheets (max 15 rows per sheet, signatures on final sheet)
  const sheetsHtml = rowPages
    .map((pageRows, pageIdx) => {
      const pageNum = pageIdx + 1;
      const isFirst = pageIdx === 0;
      const isLast = pageIdx === totalPages - 1;
      const bodyTop = isFirst ? fullHeaderHtml(pageNum) : continuationHeaderHtml(pageNum);
      const bodyBottom = isLast
        ? footerHtml(pageNum)
        : `<div class="cont-footer">
            <div class="print-meta">Printed ${escapeHtml(printNow)} · Page ${pageNum} of ${totalPages}</div>
            <div class="cont-next">Continued on next page…</div>
          </div>`;
      return `
        <div class="sheet">
          <div class="sheet-body">
            ${bodyTop}
            ${renderItemsTable(pageRows.join(""))}
            ${bodyBottom}
          </div>
        </div>`;
    })
    .join("");

  return `<!DOCTYPE html>
<html lang="en"><head>
  <meta charset="utf-8"/>
  <title>Dispatch Challan ${escapeHtml(dash(dispatch?.dcNumber))}</title>
  <style>
    @page { size: A4; margin: 0; }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; }
    html { height: 100%; }
    body {
      font-family: "Segoe UI", Arial, sans-serif;
      font-size: 9.5px;
      color: #0f172a;
      line-height: 1.25;
      background: #cbd5e1;
      padding: 12px;
      min-height: 100%;
      overflow: auto;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .sheet {
      width: 210mm;
      height: 297mm;
      max-height: 297mm;
      margin: 0 auto 16px;
      background: #fff;
      border: 1px solid #94a3b8;
      box-shadow: 0 2px 8px rgba(15,23,42,.12);
      overflow: hidden;
      display: flex;
      flex-direction: column;
    }
    .sheet-body {
      flex: 1;
      min-height: 0;
      display: flex;
      flex-direction: column;
      padding: 8mm 10mm;
    }
    .header {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      border-bottom: 2px solid #0f172a;
      padding-bottom: 6px;
      margin-bottom: 7px;
      flex-shrink: 0;
    }
    .cont-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      border-bottom: 1px solid #94a3b8;
      padding-bottom: 5px;
      margin-bottom: 7px;
      flex-shrink: 0;
    }
    .cont-company { font-size: 12px; font-weight: 700; margin-right: 8px; }
    .cont-badge {
      font-size: 9px; font-weight: 700; letter-spacing: .06em;
      color: #0f766e; text-transform: uppercase;
    }
    .cont-meta { display: flex; gap: 10px; font-size: 9px; }
    .brand { display: flex; gap: 8px; align-items: flex-start; max-width: 60%; }
    .logo { max-height: 40px; max-width: 64px; object-fit: contain; }
    .company-name { font-size: 14px; font-weight: 700; letter-spacing: .02em; }
    .tagline { font-size: 8.5px; color: #64748b; margin-top: 1px; }
    .muted { color: #475569; font-size: 9px; line-height: 1.25; margin-top: 1px; }
    .inv-head {
      display: flex;
      flex-direction: column;
      align-items: stretch;
      text-align: right;
      min-width: 155px;
      flex-shrink: 0;
    }
    .doc-title {
      font-size: 13px; font-weight: 800; letter-spacing: .08em;
      color: #0f766e; margin-bottom: 4px;
    }
    .inv-meta {
      display: flex;
      flex-direction: column;
      gap: 2px;
      width: 100%;
      font-size: 9.5px;
    }
    .inv-meta > div {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 14px;
      white-space: nowrap;
    }
    .inv-meta .lbl {
      text-align: left;
      font-size: 7.5px; text-transform: uppercase; letter-spacing: .04em;
      color: #64748b; margin-right: 0;
    }
    .lbl {
      color: #64748b; font-size: 7.5px; text-transform: uppercase;
      letter-spacing: .04em; margin-right: 4px;
    }
    .parties {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
      margin-bottom: 7px;
      flex-shrink: 0;
    }
    .party {
      border: 1px solid #e2e8f0;
      border-radius: 4px;
      padding: 5px 8px;
      background: #f8fafc;
      line-height: 1.3;
    }
    .party-title {
      font-size: 7.5px; font-weight: 700; text-transform: uppercase;
      letter-spacing: .06em; color: #64748b; margin-bottom: 2px;
    }
    .party-name { font-size: 11px; font-weight: 700; margin-bottom: 1px; }
    table.items {
      width: 100%;
      table-layout: fixed;
      border-collapse: collapse;
      margin-bottom: 8px;
    }
    table.items th, table.items td {
      border: 1px solid #cbd5e1;
      padding: 2.5px 4px;
      vertical-align: top;
      font-size: 8.5px;
      line-height: 1.2;
      overflow-wrap: break-word;
    }
    table.items th {
      background: #f1f5f9;
      font-size: 7.5px;
      line-height: 1.15;
      padding: 3.5px 4px;
      text-transform: uppercase;
      letter-spacing: .03em;
      text-align: left;
      font-weight: 700;
    }
    table.items th.c, table.items td.c { text-align: center; }
    table.items td.num { white-space: nowrap; font-variant-numeric: tabular-nums; }
    table.items td.desc { font-size: 8px; line-height: 1.2; }
    table.items td.desc .desc-main { font-weight: 600; }
    table.items td.desc .desc-coat { color: #334155; }
    table.items td.desc .desc-specs { color: #475569; }
    .c { text-align: center; }
    .r { text-align: right; }
    .footer { margin-top: auto; padding-top: 8px; flex-shrink: 0; }
    .sign-row {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 36px;
      margin-top: 8px;
    }
    .sign-box {
      border-bottom: 1px solid #0f172a;
      height: 36px;
      margin-bottom: 2px;
      display: flex;
      align-items: flex-end;
      justify-content: center;
    }
    .sign-box.has-sign {
      padding-bottom: 2px;
    }
    .sign-img {
      max-height: 34px;
      max-width: 130px;
      object-fit: contain;
      display: block;
    }
    .sign-name {
      font-size: 10px;
      font-weight: 700;
      color: #0f172a;
      letter-spacing: .02em;
      padding-bottom: 2px;
    }
    .sign-caption {
      font-size: 7.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: .04em;
    }
    .cont-footer {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-top: auto;
      padding-top: 6px;
      border-top: 1px dashed #cbd5e1;
      flex-shrink: 0;
    }
    .cont-next { font-size: 8.5px; font-weight: 600; color: #475569; }
    .print-meta {
      margin-top: 6px;
      font-size: 7.5px;
      color: #94a3b8;
      text-align: right;
    }
    .cont-footer .print-meta { margin-top: 0; text-align: left; }
    @media print {
      html, body { height: auto; overflow: visible; }
      body { background: #fff; padding: 0; }
      .sheet {
        margin: 0; border: none; box-shadow: none;
        width: 210mm; height: 296.5mm; max-height: 296.5mm;
        break-inside: avoid;
        page-break-inside: avoid;
      }
      .sheet:not(:last-child) {
        break-after: page;
        page-break-after: always;
      }
    }
  </style>
</head><body>
  ${sheetsHtml}
</body></html>`;
}

export function printDispatch(dispatch, company) {
  if (!dispatch) return;
  const html = buildDispatchHtml(dispatch, company);
  try {
    printHtmlDocument(html, { title: `DC ${dispatch.dcNumber || ""}`, delayMs: 400 });
  } catch (err) {
    toast.error(err?.message || "Please allow printing to continue");
  }
}

function buildDispatchMessageText(dispatch) {
  const orders = dispatch?.saleOrders || [];
  const orderNos = orders.map((o) => o.orderNo).filter(Boolean).join(", ") || "—";
  const products = orders
    .map((o) => formatGoodsDescriptionPlain(o))
    .filter(Boolean)
    .slice(0, 5);
  const productLines =
    products.length > 0
      ? products.map((p, i) => `${i + 1}. ${p}`).join("\n")
      : "—";
  const deliveryPerson = dispatch?.deliveryPerson?.name || "";
  const deliveredAt = formatDispatchDateTime(dispatch?.actualDeliveryDate);
  const expectedAt = formatDispatchDate(dispatch?.expectedDeliveryDate);

  return [
    `*Dispatch Challan: ${dispatch?.dcNumber || "—"}*`,
    `Customer: ${dispatch?.customer?.shopname || dispatch?.customer?.name || "—"}`,
    `Status: ${dispatch?.status || "—"}`,
    `Orders (${orders.length}): ${orderNos}`,
    ...(deliveredAt
      ? [`Delivered: ${deliveredAt}`]
      : expectedAt
        ? [`Expected: ${expectedAt}`]
        : []),
    ...(deliveryPerson ? [`Delivery Person: ${deliveryPerson}`] : []),
    "",
    "*Items:*",
    productLines,
  ].join("\n");
}

function buildDispatchPdfNote(dispatch) {
  const orders = dispatch?.saleOrders || [];
  const deliveredAt = formatDispatchDateTime(dispatch?.actualDeliveryDate);
  const expectedAt = formatDispatchDate(dispatch?.expectedDeliveryDate);
  return [
    `Dispatch Challan *${dispatch?.dcNumber || "—"}*`,
    `Orders: ${orders.length}`,
    ...(deliveredAt
      ? [`Delivered: ${deliveredAt}`]
      : expectedAt
        ? [`Expected: ${expectedAt}`]
        : []),
    "",
    "Dispatch Challan PDF ready; please find attached.",
  ].join("\n");
}

/** WhatsApp text summary for a Dispatch Challan (no print). */
export function whatsappShareDispatchMessage(dispatch) {
  if (!dispatch) return false;
  return openWhatsApp(getCustomerPhone(dispatch), buildDispatchMessageText(dispatch));
}

/** Download DC PDF automatically (no Chrome Print), then open WhatsApp note. */
export async function whatsappShareDispatchPdf(dispatch, company) {
  if (!dispatch) return false;
  const html = buildDispatchHtml(dispatch, company);
  return shareHtmlPdfViaWhatsApp({
    html,
    filename: dispatch.dcNumber || "Dispatch-Challan",
    phone: getCustomerPhone(dispatch),
    message: buildDispatchPdfNote(dispatch),
  });
}

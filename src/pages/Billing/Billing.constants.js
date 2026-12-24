import { toast } from "sonner";
import { formatCustomerRefMrd } from "@/utils/formatCustomerRefMrd";
import { printHtmlDocument } from "@/utils/printHtmlDocument";
import {
  getCustomerPhone,
  openWhatsApp,
  shareHtmlPdfViaWhatsApp,
} from "../../utils/whatsappShare.js";

export { getCustomerPhone, openWhatsApp };

// ─── Formatters ───────────────────────────────────────────────────────────────
export const fmt = (n) => {
  const amount = Number.isFinite(Number(n)) ? Number(n) : 0;
  return `₹${amount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}`;
};

/** Sum additional charges — sale orders store `{ name, value }`; tolerate legacy `amount`. */
export function sumAdditionalPrice(additionalPrice) {
  if (!Array.isArray(additionalPrice)) return 0;
  return Math.round(
    additionalPrice.reduce(
      (s, x) => s + (parseFloat(x?.value ?? x?.amount) || 0),
      0
    ) * 100
  ) / 100;
}

export const orderTotal = (o) => {
  const lensPrice = o.lensPrice || 0;
  const extras =
    (o.fittingPrice || 0) +
    (o.tintingPrice || 0) +
    (o.rightEyeExtra || 0) +
    (o.leftEyeExtra || 0);
  // Discount applies to lens price only — matches SaleOrderForm & invoiceService
  const disc = lensPrice * ((o.discount || 0) / 100);
  return Math.round((lensPrice - disc + extras + sumAdditionalPrice(o.additionalPrice)) * 100) / 100;
};

// ─── Constants ────────────────────────────────────────────────────────────────
export const STATUS_CONFIG = {
  DRAFT: { label: "Draft", color: "bg-gray-100 text-gray-700 border-gray-300" },
  ISSUED: { label: "Issued", color: "bg-blue-100 text-blue-700 border-blue-300" },
  PARTIALLY_PAID: { label: "Partially Paid", color: "bg-yellow-100 text-yellow-700 border-yellow-300" },
  PAID: { label: "Paid", color: "bg-green-100 text-green-700 border-green-300" },
  CANCELLED: { label: "Cancelled", color: "bg-red-100 text-red-700 border-red-300" },
};

/** Invoices eligible for payment (Accounting Customer Payments deep-link). */
export const PAYABLE_INVOICE_STATUSES = ["ISSUED", "PARTIALLY_PAID"];

export function canRecordPayment(status) {
  return PAYABLE_INVOICE_STATUSES.includes(status);
}

/** Invoices tab status filter (Billing and invoicing). */
export const INVOICE_LIST_STATUS_FILTER_OPTIONS = [
  { id: "OPEN", name: "Issued & partially paid" },
  { id: "ALL", name: "All statuses" },
  { id: "DRAFT", name: STATUS_CONFIG.DRAFT.label },
  { id: "ISSUED", name: STATUS_CONFIG.ISSUED.label },
  { id: "PARTIALLY_PAID", name: STATUS_CONFIG.PARTIALLY_PAID.label },
  { id: "PAID", name: STATUS_CONFIG.PAID.label },
  { id: "CANCELLED", name: STATUS_CONFIG.CANCELLED.label },
];

export const PAYMENT_METHODS = ["CASH", "UPI", "CARD", "BANK_TRANSFER", "CHECK"];
export const PAGE_SIZE = 20;

export const billingFilters = {
  status: "ALL",
  startDate: "",
  endDate: "",
};

// ─── Helpers for Tax Invoice ──────────────────────────────────────────────────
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

function hasSpec(v) {
  return v !== null && v !== undefined && v !== "";
}

function formatEyeSpecs(prefix, order) {
  const fields = [
    ["SPH", `${prefix}Spherical`],
    ["CYL", `${prefix}Cylindrical`],
    ["AXIS", `${prefix}Axis`],
    ["ADD", `${prefix}Add`],
  ];
  const parts = fields
    .map(([label, key]) => (hasSpec(order?.[key]) ? `${label}:${order[key]}` : null))
    .filter(Boolean);
  return parts.length ? parts.join(" ") : "";
}

/** Multi-line goods description lines (plain text). */
function goodsDescriptionLines(o) {
  const product = o.lensProduct || {};
  const name = product.lens_name || "Lens";
  const coating = o.coating?.name || "";

  const r = formatEyeSpecs("right", o);
  const l = formatEyeSpecs("left", o);
  const eyes = [r ? `[R] ${r}` : null, l ? `[L] ${l}` : null].filter(Boolean);

  return [name, coating, eyes.join(" ")].filter(Boolean);
}

/** HTML goods description (kept for Dispatch Challan). */
export function formatGoodsDescription(o) {
  return goodsDescriptionLines(o).map(escapeHtml).join("<br/>");
}

/** Compact 2-line goods description for Tax Invoice: "Name · Coating" + "[R]/[L] specs". */
export function formatInvoiceGoodsDescription(o) {
  const product = o.lensProduct || {};
  const name = product.lens_name || "Lens";
  const coating = o.coating?.name || "";

  const r = formatEyeSpecs("right", o);
  const l = formatEyeSpecs("left", o);
  const eyes = [r ? `[R] ${r}` : null, l ? `[L] ${l}` : null].filter(Boolean).join(" ");

  const line1 = `<span class="desc-main">${escapeHtml(name)}</span>${coating ? ` · <span class="desc-coat">${escapeHtml(coating)}</span>` : ""
    }`;
  return eyes ? `${line1}<br/><span class="desc-specs">${escapeHtml(eyes)}</span>` : line1;
}

export const INVOICE_ROWS_PER_PAGE = 25;
export const INVOICE_ROW_LINE_HEIGHT_PX = 12;
export const INVOICE_ROW_VERTICAL_PADDING_PX = 6; // 2.5px top + 2.5px bottom + 1px border
export const INVOICE_DEFAULT_ROW_HEIGHT_PX = 30;
export const INVOICE_SHEET_USABLE_HEIGHT_PX = 1058; // 296.5mm - 12mm padding - 16px safety buffer

function estimateWrappedLines(text, maxCharsPerLine) {
  const clean = String(text || "").trim();
  if (!clean) return 1;
  return Math.max(1, Math.ceil(clean.length / maxCharsPerLine));
}

/** Estimate rendered row height in px from actual lens/coating, [R]/[L] specs, SO No, and Ref. */
export function estimateInvoiceRowHeight(order) {
  if (!order || typeof order !== "object") return INVOICE_DEFAULT_ROW_HEIGHT_PX;

  const product = order.lensProduct || {};
  const name = product.lens_name || "Lens";
  const coating = order.coating?.name || "";
  const titleLine = coating ? `${name} · ${coating}` : name;

  const r = formatEyeSpecs("right", order);
  const l = formatEyeSpecs("left", order);
  const specsLine = [r ? `[R] ${r}` : null, l ? `[L] ${l}` : null]
    .filter(Boolean)
    .join(" ");

  const descLines =
    estimateWrappedLines(titleLine, 56) +
    (specsLine ? estimateWrappedLines(specsLine, 84) : 0);
  const soLines = estimateWrappedLines(dash(order.orderNo), 16);
  const refText = dash(
    formatCustomerRefMrd(order.customerRefNo, order.mrdRefNo) || order.customerRefNo
  );
  const refLines = estimateWrappedLines(refText, 12);

  const totalLines = Math.max(descLines, soLines, refLines);
  const extraWrapSafety = totalLines > 2 ? (totalLines - 2) * 1.5 : 0;
  return (
    totalLines * INVOICE_ROW_LINE_HEIGHT_PX +
    INVOICE_ROW_VERTICAL_PADDING_PX +
    extraWrapSafety
  );
}

/** Estimate fixed top/bottom chrome heights on Page 1 vs continuation sheets. */
export function estimateInvoicePageMetrics({
  company = {},
  customer = {},
  sellerAddress = "",
  buyerAddress = "",
  tintingShown = 0,
  eyeExtrasShown = 0,
} = {}) {
  const sellerAddrLines = estimateWrappedLines(sellerAddress || "—", 52);
  const headerLeftH = (company.tagline ? 76 : 64) + Math.max(0, sellerAddrLines - 1) * 13;
  const headerBlockH = Math.max(headerLeftH, 84) + 13;

  const buyerAddrLines = estimateWrappedLines(buyerAddress || "—", 46);
  const buyerPartyLines =
    3 +
    (customer.shopname && customer.name ? 1 : 0) +
    (customer.phone ? 1 : 0) +
    buyerAddrLines;
  const partyRows = Math.max(5, buyerPartyLines);
  const partiesBlockH = 16 + partyRows * 13.5 + 18;
  const shipBlockH = 30;

  const totalRowsCount =
    8 + (tintingShown > 0 ? 1 : 0) + (eyeExtrasShown > 0 ? 1 : 0);
  const totalsH = 10 + (totalRowsCount - 1) * 18.5 + 26 + 6;
  const summaryFooterPx = totalsH + 32 + 30 + 62;

  return {
    usableHeightPx: INVOICE_SHEET_USABLE_HEIGHT_PX,
    firstPageHeaderPx: headerBlockH + partiesBlockH + shipBlockH,
    contPageHeaderPx: 32,
    tableHeadPx: 36,
    contFooterPx: 24,
    summaryFooterPx,
  };
}

export function chunkArray(items, size) {
  if (!items.length) return [[]];
  const pages = [];
  for (let i = 0; i < items.length; i += size) {
    pages.push(items.slice(i, i + size));
  }
  return pages;
}

/**
 * Dynamically pack invoice rows across A4 sheets by remaining vertical capacity:
 * - If remaining rows + Summary Footer fit on the current sheet, finish on it.
 * - Otherwise pack as many rows as fit without Summary Footer (keeping >= 1 row for next sheet).
 */
export function paginateInvoiceRows(items, metrics = {}) {
  if (!items.length) return [[]];

  const {
    usableHeightPx = INVOICE_SHEET_USABLE_HEIGHT_PX,
    firstPageHeaderPx = 240,
    contPageHeaderPx = 32,
    tableHeadPx = 36,
    contFooterPx = 24,
    summaryFooterPx = 296,
    rowHeights = null,
  } = metrics;

  const heights = items.map((item, idx) => {
    if (Array.isArray(rowHeights) && Number.isFinite(rowHeights[idx])) {
      return Math.max(18, rowHeights[idx]);
    }
    return estimateInvoiceRowHeight(item);
  });

  const suffixSum = new Array(heights.length + 1).fill(0);
  for (let i = heights.length - 1; i >= 0; i -= 1) {
    suffixSum[i] = suffixSum[i + 1] + heights[i];
  }

  const pages = [];
  let cursor = 0;

  while (cursor < items.length) {
    const isFirst = pages.length === 0;
    const headerPx = isFirst ? firstPageHeaderPx : contPageHeaderPx;
    const lastPageRowBudget = Math.max(
      120,
      usableHeightPx - headerPx - tableHeadPx - summaryFooterPx
    );
    const nonLastRowBudget = Math.max(
      180,
      usableHeightPx - headerPx - tableHeadPx - contFooterPx
    );

    if (suffixSum[cursor] <= lastPageRowBudget) {
      pages.push(items.slice(cursor));
      break;
    }

    let usedPx = 0;
    let count = 0;
    const maxNonLastCount = items.length - cursor - 1;
    while (count < maxNonLastCount) {
      const nextH = heights[cursor + count];
      if (count > 0 && usedPx + nextH > nonLastRowBudget) break;
      usedPx += nextH;
      count += 1;
    }
    if (count === 0) {
      count = maxNonLastCount >= 1 ? 1 : items.length - cursor;
    }

    pages.push(items.slice(cursor, cursor + count));
    cursor += count;
  }

  return pages;
}

export function formatGoodsDescriptionPlain(o) {
  return goodsDescriptionLines(o).join(" · ");
}

function lineDiscountAmount(o) {
  const lensPrice = o.lensPrice || 0;
  return Math.round(lensPrice * ((o.discount || 0) / 100) * 100) / 100;
}

/** Per-line additional charges only (excludes fitting/tinting/eye extras). */
function lineAdditionalCharges(o) {
  return sumAdditionalPrice(o.additionalPrice);
}

/** Lens price after discount (per line). */
function lineLensAfterDiscount(o) {
  return Math.round(((o.lensPrice || 0) - lineDiscountAmount(o)) * 100) / 100;
}

function lineQtyPairs(o) {
  const r = o.rightEye ? 1 : 0;
  const l = o.leftEye ? 1 : 0;
  const eyes = r + l;
  return eyes > 0 ? eyes : 1;
}

function fittingChargesTotal(orders) {
  return (orders || []).reduce((sum, o) => sum + (o.fittingPrice || 0), 0);
}

function tintingChargesTotal(orders) {
  return (orders || []).reduce((sum, o) => sum + (o.tintingPrice || 0), 0);
}

function eyeExtrasTotal(orders) {
  return (orders || []).reduce(
    (sum, o) => sum + (o.rightEyeExtra || 0) + (o.leftEyeExtra || 0),
    0
  );
}

/** Indian-style amount in words (rupees). */
export function amountInWords(amount) {
  const n = Math.round(Math.abs(Number(amount) || 0));
  if (n === 0) return "Zero Rupees Only";

  const ones = [
    "", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine",
    "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen",
    "Seventeen", "Eighteen", "Nineteen",
  ];
  const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

  const twoDigits = (num) => {
    if (num < 20) return ones[num];
    return `${tens[Math.floor(num / 10)]}${num % 10 ? ` ${ones[num % 10]}` : ""}`.trim();
  };
  const threeDigits = (num) => {
    if (num < 100) return twoDigits(num);
    return `${ones[Math.floor(num / 100)]} Hundred${num % 100 ? ` ${twoDigits(num % 100)}` : ""}`.trim();
  };

  let remaining = n;
  const crore = Math.floor(remaining / 10000000);
  remaining %= 10000000;
  const lakh = Math.floor(remaining / 100000);
  remaining %= 100000;
  const thousand = Math.floor(remaining / 1000);
  remaining %= 1000;
  const hundred = remaining;

  const parts = [];
  if (crore) parts.push(`${twoDigits(crore)} Crore`);
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (hundred) parts.push(threeDigits(hundred));
  return `${parts.join(" ")} Rupees Only`;
}

function readCompanyAttrs(company) {
  const attrs = company?.customAttributes && typeof company.customAttributes === "object"
    ? company.customAttributes
    : {};
  return {
    pan: attrs.pan || attrs.PAN || attrs.sellerPan || "",
    stateCode: attrs.stateCode || attrs.state_code || attrs.STATE_CODE || "",
    hsn: attrs.hsn || attrs.defaultHsn || attrs.gstHsn || "",
    bankAccountNo: attrs.bankAccountNo || attrs.bankAcNo || attrs.bankAccount || attrs.bank_ac_no || "",
    bankName: attrs.bankName || attrs.bank_name || "",
    ifsc: attrs.ifsc || attrs.IFSC || "",
    electronicRefNo: attrs.electronicRefNo || attrs.electronicReferenceNo || attrs.electronic_ref_no || "",
    gstPercent: parseFloat(attrs.gstPercent ?? attrs.invoiceGstPercent ?? 0) || 0,
    sgstPercent: parseFloat(attrs.sgstPercent ?? attrs.invoiceSgstPercent ?? 0) || 0,
  };
}

function readCustomerAttrs(customer) {
  return {
    pan: customer?.pan || "",
    stateCode: customer?.stateCode || customer?.state_code || "",
  };
}

// Removed duplicate getCustomerPhone/openWhatsApp — delegated to @/utils/whatsappShare

function buildInvoiceMessageText(invoice) {
  const remaining = (invoice.totalAmount || 0) - (invoice.paidAmount || 0);
  const orderNos = invoice.saleOrders?.map((o) => o.orderNo).join(", ") || "—";
  const products = (invoice.saleOrders || [])
    .map((o) => formatGoodsDescriptionPlain(o))
    .filter(Boolean)
    .slice(0, 5);
  const productLines =
    products.length > 0
      ? products.map((p, i) => `${i + 1}. ${p}`).join("\n")
      : "—";

  return [
    `*Invoice: ${invoice.invoiceNo}*`,
    `Customer: ${invoice.customer?.name || "—"}`,
    `Amount: ${fmt(invoice.totalAmount)}`,
    `Paid: ${fmt(invoice.paidAmount)}`,
    ...(remaining > 0.01 ? [`*Outstanding: ${fmt(remaining)}*`] : []),
    `Due Date: ${new Date(invoice.dueDate).toLocaleDateString("en-IN")}`,
    `Orders: ${orderNos}`,
    `Status: ${STATUS_CONFIG[invoice.status]?.label || invoice.status}`,
    "",
    "*Products:*",
    productLines,
  ].join("\n");
}

function buildInvoicePdfNote(invoice) {
  const remaining = (invoice.totalAmount || 0) - (invoice.paidAmount || 0);
  return [
    `Invoice *${invoice.invoiceNo}*`,
    `Amount: ${fmt(invoice.totalAmount)}`,
    ...(remaining > 0.01 ? [`Outstanding: ${fmt(remaining)}`] : []),
    `Due Date: ${new Date(invoice.dueDate).toLocaleDateString("en-IN")}`,
    "",
    "Invoice PDF ready; please find attached.",
  ].join("\n");
}

// ─── buildInvoiceHtml — modern GST Tax Invoice ────────────────────────────────
/**
 * @param {object} invoice - invoice payload (from getInvoiceById)
 * @param {object} [companyOverride] - optional company from useCompany(); falls back to invoice.company
 */
export function buildInvoiceHtml(invoice, companyOverride) {
  const company = companyOverride || invoice.company || {};
  const sellerAttrs = readCompanyAttrs(company);
  const customer = invoice.customer || {};
  const buyerAttrs = readCustomerAttrs(customer);
  const orders = invoice.saleOrders || [];

  const companyName = escapeHtml(company.companyName || company.name || "—");
  const sellerAddress = escapeHtml(
    [company.address, company.city, company.state, company.pincode].filter(Boolean).join(", ")
  );
  const buyerAddress = escapeHtml(
    [customer.address, customer.city, customer.state, customer.pincode].filter(Boolean).join(", ")
  );

  const invoiceDate = invoice.createdAt
    ? new Date(invoice.createdAt).toLocaleDateString("en-IN")
    : "—";
  const dueDateStr = invoice.dueDate
    ? new Date(invoice.dueDate).toLocaleDateString("en-IN")
    : "—";
  const printNow = new Date().toLocaleString("en-IN");

  const courier = dash(invoice.courier || invoice.notes?.match?.(/courier[:\s]+([^,\n]+)/i)?.[1]);
  const destination = dash(
    invoice.destination ||
    [customer.city, customer.state].filter(Boolean).join(", ") ||
    null
  );

  let lensGrossSubtotal = 0;
  let additionalSubtotal = 0;
  let discountSubtotal = 0;

  const orderRows = orders.map((o, idx) => {
    const discAmt = lineDiscountAmount(o);
    const additional = lineAdditionalCharges(o);
    const billableAmount = lineLensAfterDiscount(o);
    const lensRate = o.lensPrice || 0;
    lensGrossSubtotal += lensRate;
    additionalSubtotal += additional;
    discountSubtotal += discAmt;

    return `<tr>
      <td class="c num">${idx + 1}</td>
      <td>${escapeHtml(dash(o.orderNo))}</td>
      <td>${escapeHtml(dash(formatCustomerRefMrd(o.customerRefNo, o.mrdRefNo) || o.customerRefNo))}</td>
      <td class="desc">${formatInvoiceGoodsDescription(o)}</td>
      <td class="r num">${lensRate.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
      <td class="r num">${additional > 0 ? additional.toLocaleString("en-IN", { minimumFractionDigits: 2 }) : "0.00"}</td>
      <td class="r num">${discAmt > 0 ? discAmt.toLocaleString("en-IN", { minimumFractionDigits: 2 }) : "0.00"}</td>
      <td class="r num">${billableAmount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
    </tr>`;
  });

  const fittingShown = Math.round(fittingChargesTotal(orders) * 100) / 100;
  const tintingShown = Math.round(tintingChargesTotal(orders) * 100) / 100;
  const eyeExtrasShown = Math.round(eyeExtrasTotal(orders) * 100) / 100;
  const goodsTaxable = Math.round(
    (lensGrossSubtotal - discountSubtotal + additionalSubtotal + fittingShown + tintingShown + eyeExtrasShown) * 100
  ) / 100;
  const invoiceTax = Number(invoice.taxAmount) || 0;
  const netTotal = Number(invoice.totalAmount) || goodsTaxable + invoiceTax;
  const taxableShown =
    invoiceTax > 0
      ? Math.round((netTotal - invoiceTax) * 100) / 100
      : goodsTaxable;
  const rateSum = (sellerAttrs.gstPercent || 0) + (sellerAttrs.sgstPercent || 0);
  const gstAmount =
    rateSum > 0
      ? Math.round(invoiceTax * ((sellerAttrs.gstPercent || 0) / rateSum) * 100) / 100
      : 0;
  const sgstAmount =
    rateSum > 0
      ? Math.round((invoiceTax - gstAmount) * 100) / 100
      : invoiceTax;
  const subtotalShown = Math.round((lensGrossSubtotal + additionalSubtotal) * 100) / 100;
  const discountShown = Math.round(discountSubtotal * 100) / 100;
  const roundOff = Math.round((netTotal - Math.floor(netTotal + 1e-9)) * 100) / 100;

  const logoHtml = company.logo
    ? `<img class="logo" src="${escapeHtml(company.logo)}" alt=""/>`
    : "";

  const buyerDisplayName = escapeHtml(dash(customer.shopname || customer.name));
  const pageMetrics = estimateInvoicePageMetrics({
    company,
    customer,
    sellerAddress,
    buyerAddress,
    tintingShown,
    eyeExtrasShown,
  });
  const rowHeights = orders.map((o) => estimateInvoiceRowHeight(o));
  const rowPages = paginateInvoiceRows(orderRows, { ...pageMetrics, rowHeights });
  const totalPages = rowPages.length;

  const renderItemsTable = (rowsHtml) => `
    <table class="items">
      <thead>
        <tr>
          <th class="c" style="width:3%">#</th>
          <th style="width:11.5%">SO No</th>
          <th style="width:10%">Cust Ref / MRD</th>
          <th style="width:46.5%">Description of Goods</th>
          <th class="r" style="width:7%">Rate</th>
          <th class="r" style="width:6%">Addl.</th>
          <th class="r" style="width:6%">Disc.</th>
          <th class="r" style="width:10%">Billable Amt</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml || `<tr><td colspan="8" class="c muted">No sale orders</td></tr>`}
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
        <div class="doc-title">TAX INVOICE</div>
        <div class="inv-meta">
          <div><span class="lbl">Invoice No</span><strong>${escapeHtml(dash(invoice.invoiceNo))}</strong></div>
          <div><span class="lbl">Date</span><strong>${invoiceDate}</strong></div>
          <div><span class="lbl">Due Date</span><strong>${dueDateStr}</strong></div>
          ${totalPages > 1 ? `<div><span class="lbl">Page</span><strong>${pageNum} of ${totalPages}</strong></div>` : ""}
        </div>
      </div>
    </header>

    <section class="parties">
      <div class="party">
        <div class="party-title">Seller (Bill From)</div>
        <div class="party-name">${companyName}</div>
        <div class="muted">GSTIN: <strong>${escapeHtml(dash(company.gstin))}</strong></div>
        <div class="muted">PAN: ${escapeHtml(dash(sellerAttrs.pan))} &nbsp; HSN: ${escapeHtml(dash(sellerAttrs.hsn))}</div>
        <div class="muted">State: ${escapeHtml(dash(company.state))} &nbsp; Code: ${escapeHtml(dash(sellerAttrs.stateCode))}</div>
      </div>
      <div class="party">
        <div class="party-title">Buyer (Bill To)</div>
        <div class="party-name">${buyerDisplayName}</div>
        ${customer.shopname && customer.name ? `<div class="muted">${escapeHtml(customer.name)}</div>` : ""}
        <div class="muted">${buyerAddress || "—"}</div>
        ${customer.phone ? `<div class="muted">Ph: ${escapeHtml(customer.phone)}</div>` : ""}
        <div class="muted">GSTIN: <strong>${escapeHtml(dash(customer.gstin))}</strong></div>
        <div class="muted">State: ${escapeHtml(dash(customer.state))} &nbsp; Code: ${escapeHtml(dash(buyerAttrs.stateCode))}</div>
      </div>
    </section>

    <div class="ship-row">
      <div><span class="lbl">Courier</span> ${escapeHtml(courier)}</div>
      <div><span class="lbl">Destination</span> ${escapeHtml(destination)}</div>
    </div>`;

  const continuationHeaderHtml = (pageNum) => `
    <header class="cont-header">
      <div>
        <span class="cont-company">${companyName}</span>
        <span class="cont-badge">TAX INVOICE (Continued)</span>
      </div>
      <div class="cont-meta">
        <span><span class="lbl">Invoice</span><strong>${escapeHtml(dash(invoice.invoiceNo))}</strong></span>
        <span><span class="lbl">Date</span><strong>${invoiceDate}</strong></span>
        <span><span class="lbl">Buyer</span><strong>${buyerDisplayName}</strong></span>
        <span><span class="lbl">Page</span><strong>${pageNum} of ${totalPages}</strong></span>
      </div>
    </header>`;

  const summaryAndFooterHtml = (pageNum) => `
    <div class="totals-grid">
      <div class="charges">
        <div class="words"><strong>Amount in words:</strong> ${escapeHtml(amountInWords(netTotal))}</div>
      </div>
      <div class="totals">
        <div class="t-row"><span>Subtotal</span><span>₹${subtotalShown.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</span></div>
        <div class="t-row"><span>Discount</span><span>${discountShown > 0 ? `-₹${discountShown.toLocaleString("en-IN", { minimumFractionDigits: 2 })}` : "₹0.00"}</span></div>
        <div class="t-row"><span>Fitting Charges</span><span>₹${fittingShown.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</span></div>
        ${tintingShown > 0 ? `<div class="t-row"><span>Tinting Charges</span><span>₹${tintingShown.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</span></div>` : ""}
        ${eyeExtrasShown > 0 ? `<div class="t-row"><span>Eye Extras</span><span>₹${eyeExtrasShown.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</span></div>` : ""}
        <div class="t-row"><span>Taxable</span><span>₹${taxableShown.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</span></div>
        <div class="t-row"><span>GST (${sellerAttrs.gstPercent || 0}%)</span><span>₹${gstAmount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</span></div>
        <div class="t-row"><span>SGST (${sellerAttrs.sgstPercent || 0}%)</span><span>₹${sgstAmount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</span></div>
        <div class="t-row"><span>Round Off</span><span>${roundOff ? roundOff.toFixed(2) : "0.00"}</span></div>
        <div class="t-row net"><span>Net Total</span><span>₹${netTotal.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</span></div>
      </div>
    </div>

    <div class="bank-strip">
      <div><span class="lbl">Bank</span> ${escapeHtml(dash(sellerAttrs.bankName))}</div>
      <div><span class="lbl">A/C No</span> ${escapeHtml(dash(sellerAttrs.bankAccountNo))}</div>
      <div><span class="lbl">IFSC</span> ${escapeHtml(dash(sellerAttrs.ifsc))}</div>
      <div><span class="lbl">E-Ref</span> ${escapeHtml(dash(sellerAttrs.electronicRefNo))}</div>
    </div>

    <div class="decl">
      We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.
      GST charged (if any) is as per applicable rates under the GST Act.
    </div>

    <footer class="footer">
      <div class="print-meta">Printed ${escapeHtml(printNow)}${totalPages > 1 ? ` · Page ${pageNum} of ${totalPages}` : ""}</div>
      <div class="sign">
        <div class="sign-line">For ${companyName}</div>
        <div class="sign-box"></div>
        <div class="sign-caption">Authorised Signatory</div>
      </div>
    </footer>`;

  // Paginated A4 tax invoice sheets (filled dynamically from row descriptions & sheet capacity)
  const sheetsHtml = rowPages
    .map((pageRows, pageIdx) => {
      const pageNum = pageIdx + 1;
      const isFirst = pageIdx === 0;
      const isLast = pageIdx === totalPages - 1;
      const bodyTop = isFirst ? fullHeaderHtml(pageNum) : continuationHeaderHtml(pageNum);
      const bodyBottom = isLast
        ? summaryAndFooterHtml(pageNum)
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

  // A4 sheet geometry is identical for preview iframe and print:
  // each .sheet = 210mm × 297mm (clipped). Shell matches Dispatch Challan (ink-light).
  // @page margin:0 so print does not double-margin vs preview.
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"/>
    <title>Tax Invoice ${escapeHtml(dash(invoice.invoiceNo))}</title>
    <style>
      @page { size: A4 portrait; margin: 0; }
      * { box-sizing: border-box; }
      html, body { margin: 0; padding: 0; }
      html { height: 100%; }
      body {
        font-family: "Segoe UI", Arial, sans-serif;
        font-size: 11.5px;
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
        padding: 6mm 8mm;
      }
      .header {
        display: flex;
        justify-content: space-between;
        gap: 12px;
        border-bottom: 1px solid #94a3b8;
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
      .cont-company { font-size: 13.5px; font-weight: 700; margin-right: 8px; }
      .cont-badge {
        font-size: 10.5px; font-weight: 700; letter-spacing: .06em;
        color: #0f766e; text-transform: uppercase;
      }
      .cont-meta { display: flex; gap: 10px; font-size: 10.5px; }
      .brand { display: flex; gap: 8px; align-items: flex-start; max-width: 60%; }
      .logo { max-height: 40px; max-width: 64px; object-fit: contain; }
      .company-name { font-size: 16px; font-weight: 700; letter-spacing: .02em; }
      .tagline { font-size: 10px; color: #64748b; margin-top: 1px; }
      .muted { color: #475569; font-size: 10.5px; line-height: 1.25; margin-top: 1px; }
      .inv-head {
        display: flex;
        flex-direction: column;
        align-items: stretch;
        text-align: right;
        min-width: 155px;
        flex-shrink: 0;
      }
      .doc-title {
        font-size: 15px; font-weight: 800; letter-spacing: .08em;
        color: #0f766e; margin-bottom: 4px;
      }
      .inv-meta {
        display: flex;
        flex-direction: column;
        gap: 2px;
        width: 100%;
        font-size: 11px;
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
        font-size: 9px; text-transform: uppercase; letter-spacing: .04em;
        color: #64748b; margin-right: 0;
      }
      .lbl {
        color: #64748b; font-size: 9px; text-transform: uppercase;
        letter-spacing: .04em; margin-right: 4px;
      }
      .parties {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
        margin-bottom: 6px;
        flex-shrink: 0;
      }
      .party {
        border: 1px solid #e2e8f0;
        border-radius: 4px;
        padding: 5px 8px;
        background: #fff;
        line-height: 1.3;
      }
      .party-title {
        font-size: 9px; font-weight: 700; text-transform: uppercase;
        letter-spacing: .06em; color: #64748b; margin-bottom: 2px;
      }
      .party-name { font-size: 12.5px; font-weight: 700; margin-bottom: 1px; }
      .ship-row {
        display: flex; gap: 14px;
        border: 1px solid #e2e8f0;
        border-radius: 4px;
        padding: 4px 8px;
        margin-bottom: 6px;
        font-size: 11px;
        flex-shrink: 0;
      }
      .ship-row > div { flex: 1; }
      table.items {
        width: 100%;
        table-layout: fixed;
        border-collapse: collapse;
        margin-bottom: 5px;
      }
      table.items th, table.items td {
        border: 1px solid #cbd5e1;
        padding: 2.5px 4px;
        vertical-align: top;
        font-size: 10.5px;
        line-height: 1.2;
        overflow-wrap: break-word;
      }
      table.items th {
        background: #fff;
        font-size: 9.5px;
        line-height: 1.15;
        padding: 3.5px 4px;
        text-transform: uppercase;
        letter-spacing: .03em;
        text-align: left;
        font-weight: 700;
      }
      table.items th.c, table.items td.c { text-align: center; }
      table.items th.r, table.items td.r { text-align: right; }
      table.items td.num { white-space: nowrap; font-variant-numeric: tabular-nums; }
      table.items td.desc { font-size: 10px; line-height: 1.2; letter-spacing: -0.015em; }
      table.items td.desc .desc-main { font-weight: 600; }
      table.items td.desc .desc-coat { color: #334155; }
      table.items td.desc .desc-specs { color: #475569; }
      .c { text-align: center; }
      .r { text-align: right; }
      .totals-grid {
        display: flex; justify-content: space-between; gap: 10px;
        margin-bottom: 6px; flex-shrink: 0;
      }
      .charges { flex: 1; }
      .words { padding: 3px 0; line-height: 1.3; font-size: 11px; }
      .totals {
        width: 215px; flex-shrink: 0;
        border: 1px solid #e2e8f0;
        border-radius: 4px;
        padding: 2px 0;
        font-size: 11.5px;
      }
      .t-row { display: flex; justify-content: space-between; padding: 2px 8px; line-height: 1.25; }
      .t-row.net {
        font-weight: 700; font-size: 12.5px;
        border-top: 1px solid #94a3b8;
        margin-top: 2px; padding-top: 4px; padding-bottom: 4px;
      }
      .bank-strip {
        display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px;
        border: 1px solid #e2e8f0;
        border-radius: 4px;
        padding: 5px 8px;
        margin-bottom: 5px;
        font-size: 10.5px;
        flex-shrink: 0;
      }
      .decl {
        font-size: 9.5px; color: #475569; line-height: 1.3;
        margin-bottom: 5px; flex-shrink: 0;
      }
      .footer {
        display: flex; justify-content: space-between; align-items: flex-end;
        gap: 12px; margin-top: auto; padding-top: 4px; flex-shrink: 0;
      }
      .cont-footer {
        display: flex; justify-content: space-between; align-items: center;
        margin-top: auto; padding-top: 5px; border-top: 1px dashed #cbd5e1;
        flex-shrink: 0;
      }
      .cont-next { font-size: 10px; font-weight: 600; color: #475569; }
      .print-meta { font-size: 9px; color: #94a3b8; }
      .sign { width: 165px; text-align: center; }
      .sign-line { font-size: 10px; margin-bottom: 2px; }
      .sign-box {
        border-bottom: 1px solid #94a3b8;
        height: 28px;
        margin-bottom: 2px;
      }
      .sign-caption {
        font-size: 9px; font-weight: 700;
        text-transform: uppercase; letter-spacing: .04em;
      }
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

// ─── printInvoice ─────────────────────────────────────────────────────────────
export function printInvoice(invoice, company) {
  if (!invoice) return;
  const html = buildInvoiceHtml(invoice, company);
  try {
    printHtmlDocument(html, { title: `Invoice ${invoice.invoiceNo || ""}`, delayMs: 400 });
  } catch (err) {
    toast.error(err?.message || "Please allow printing to continue");
  }
}

// ─── Share helpers ────────────────────────────────────────────────────────────
export async function shareInvoice(invoice) {
  const remaining = invoice.totalAmount - invoice.paidAmount;
  const orderNos = invoice.saleOrders?.map((o) => o.orderNo).join(", ") || "—";
  const text = [
    `Invoice: ${invoice.invoiceNo}`,
    `Customer: ${invoice.customer?.name || "—"}`,
    `Amount: ${fmt(invoice.totalAmount)}`,
    `Paid: ${fmt(invoice.paidAmount)}`,
    ...(remaining > 0.01 ? [`Outstanding: ${fmt(remaining)}`] : []),
    `Due Date: ${new Date(invoice.dueDate).toLocaleDateString("en-IN")}`,
    `Orders: ${orderNos}`,
    `Status: ${STATUS_CONFIG[invoice.status]?.label || invoice.status}`,
  ].join("\n");

  if (navigator.share) {
    try {
      await navigator.share({ title: `Invoice ${invoice.invoiceNo}`, text });
      return;
    } catch (_) {
      /* user cancelled */
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    toast.success("Invoice details copied to clipboard");
  } catch (_) {
    toast.error("Could not copy to clipboard");
  }
}

/** WhatsApp text summary (no print). */
export function whatsappShareInvoiceMessage(invoice) {
  const phone = getCustomerPhone(invoice);
  openWhatsApp(phone, buildInvoiceMessageText(invoice));
}

/** Download Invoice PDF automatically (no Chrome Print), then open WhatsApp note. */
export async function whatsappShareInvoicePdf(invoice, company) {
  if (!invoice) return false;
  const html = buildInvoiceHtml(invoice, company);
  return shareHtmlPdfViaWhatsApp({
    html,
    filename: invoice.invoiceNo || "Tax-Invoice",
    phone: getCustomerPhone(invoice),
    message: buildInvoicePdfNote(invoice),
  });
}

/** @deprecated Prefer whatsappShareInvoiceMessage */
export function whatsappShare(invoice) {
  whatsappShareInvoiceMessage(invoice);
}

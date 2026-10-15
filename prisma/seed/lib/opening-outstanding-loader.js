import fs from 'fs';
import path from 'path';

const BUCKETS = ['0_30', '31_60', '61_90_plus'];
const AGING_KEY_MAP = {
  days_0_30: '0_30',
  days_31_60: '31_60',
  days_61_90_plus: '61_90_plus',
  '0_30': '0_30',
  '31_60': '31_60',
  '61_90_plus': '61_90_plus',
};

export function round2(n) {
  return Math.round(parseFloat(n || 0) * 100) / 100;
}

/**
 * taxableAmount = GST-inclusive outstanding total.
 * gstAmount = tax portion inside taxableAmount (not added on top).
 */
export function splitInclusiveAmounts(taxableAmount, gstAmount) {
  const totalAmount = round2(taxableAmount);
  const taxAmount = round2(gstAmount);
  const netAmount = round2(totalAmount - taxAmount);
  if (totalAmount <= 0) {
    return { skip: true, reason: 'total is zero or negative' };
  }
  if (taxAmount < 0) {
    throw new Error(`gstAmount cannot be negative (got ${gstAmount})`);
  }
  if (taxAmount > totalAmount + 0.01) {
    throw new Error(
      `gstAmount (${taxAmount}) cannot exceed taxableAmount (${totalAmount}); GST is included in taxableAmount`,
    );
  }
  return { skip: false, totalAmount, taxAmount, netAmount };
}

export function parseCalendarDate(value, fieldName) {
  if (value == null || String(value).trim() === '') return null;
  const d = new Date(`${String(value).trim()}T12:00:00`);
  if (Number.isNaN(d.getTime())) {
    throw new Error(`Invalid date for ${fieldName}: ${value}`);
  }
  return d;
}

function flattenCustomerLines(customer, cutoverDate) {
  if (Array.isArray(customer.lines) && customer.lines.length) {
    return customer.lines.map((line) => ({ ...line }));
  }
  if (customer.aging && typeof customer.aging === 'object') {
    const out = [];
    for (const [key, row] of Object.entries(customer.aging)) {
      const bucket = AGING_KEY_MAP[key];
      if (!bucket || !row) continue;
      const taxableAmount = row.taxableAmount ?? row.amount ?? 0;
      const gstAmount = row.gstAmount ?? 0;
      if (round2(taxableAmount) <= 0) continue;
      out.push({
        bucket,
        taxableAmount,
        gstAmount,
        dueDate: row.dueDate,
        billDate: row.billDate,
        referenceInvoiceNumbers: row.referenceInvoiceNumbers || row.referenceInvoices || [],
        migrationKey:
          row.migrationKey ||
          `${customer.customerCode || customer.customerName}|${bucket}|${cutoverDate}`,
      });
    }
    return out;
  }
  return [];
}

export function loadOpeningOutstandingJson(filePath) {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`JSON file not found: ${resolved}`);
  }
  const raw = JSON.parse(fs.readFileSync(resolved, 'utf8'));
  if (!raw || typeof raw !== 'object') {
    throw new Error('JSON root must be an object');
  }
  const version = raw.version ?? 1;
  if (version !== 1) {
    throw new Error(`Unsupported JSON version: ${version} (expected 1)`);
  }
  const cutoverDate = raw.cutoverDate || new Date().toISOString().slice(0, 10);
  const options = {
    dryRun: false,
    skipGlPosting: false,
    customerPartyKey: 'code',
    vendorPartyKey: 'code',
    ...(raw.options || {}),
  };

  const customers = (raw.customers || []).map((c) => ({
    ...c,
    lines: flattenCustomerLines(c, cutoverDate),
  }));

  const vendors = (raw.vendors || []).map((v) => ({
    ...v,
    lines: Array.isArray(v.lines) ? v.lines : [],
  }));

  return { cutoverDate, options, customers, vendors };
}

export function buildCustomerNotes({
  cutoverDate,
  bucket,
  referenceInvoiceNumbers,
  migrationKey,
}) {
  const refs = (referenceInvoiceNumbers || []).filter(Boolean).join(', ') || '(none)';
  return [
    `Opening balance migration (cutover ${cutoverDate}).`,
    `Legacy invoice(s): ${refs}.`,
    `Bucket: ${bucket || 'n/a'}.`,
    `migrationKey=${migrationKey}`,
  ].join('\n');
}

export function buildVendorNotes({ cutoverDate, referenceVendorInvoices, migrationKey }) {
  const refs = (referenceVendorInvoices || []).filter(Boolean).join(', ') || '(none)';
  return [
    `Opening balance migration (cutover ${cutoverDate}).`,
    `Legacy vendor invoice(s): ${refs}.`,
    `migrationKey=${migrationKey}`,
  ].join('\n');
}

export function migrationKeyMarker(migrationKey) {
  return `migrationKey=${migrationKey}`;
}

export { BUCKETS, AGING_KEY_MAP };

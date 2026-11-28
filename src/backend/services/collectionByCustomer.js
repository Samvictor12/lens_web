function round2(n) {
  return Math.round((parseFloat(n) || 0) * 100) / 100;
}

/** Customer.credit_days. Null and missing stay null; 0 stays 0. */
function creditDaysOf(record) {
  const customer = record?.customer;
  if (customer && Object.prototype.hasOwnProperty.call(customer, 'credit_days')) {
    return customer.credit_days ?? null;
  }
  if (record && Object.prototype.hasOwnProperty.call(record, 'creditDays')) {
    return record.creditDays ?? null;
  }
  return null;
}

/**
 * Balance = unpaid remaining (totalAmount − paidAmount) grouped by customer.
 * Actual = receipt voucher totals grouped by customer.
 * Target = Balance + Actual. Rows with both balance and actual zero are omitted.
 * creditDays is Customer.credit_days; null stays null.
 */
export function aggregateCollectionByCustomer(targetInvoices = [], paymentVouchers = []) {
  const map = new Map();

  function row(customerId, customerName, creditDays) {
    const id = customerId ?? 0;
    if (!map.has(id)) {
      map.set(id, {
        customerId: id,
        customerName: customerName || 'Unknown',
        creditDays: null,
        balance: 0,
        actual: 0,
      });
    }
    const existing = map.get(id);
    if (customerName && existing.customerName === 'Unknown') existing.customerName = customerName;
    if (existing.creditDays == null && creditDays != null) existing.creditDays = creditDays;
    return existing;
  }

  for (const inv of targetInvoices) {
    const remaining = Math.max(0, (parseFloat(inv.totalAmount) || 0) - (parseFloat(inv.paidAmount) || 0));
    const r = row(inv.customerId, inv.customer?.name, creditDaysOf(inv));
    r.balance = round2(r.balance + remaining);
  }

  for (const p of paymentVouchers) {
    const r = row(p.customerId, p.customer?.name, creditDaysOf(p));
    r.actual = round2(r.actual + (parseFloat(p.totalAmount) || 0));
  }

  return Array.from(map.values())
    .filter((r) => r.balance !== 0 || r.actual !== 0)
    .map((r) => ({
      customerId: r.customerId,
      customerName: r.customerName,
      creditDays: r.creditDays ?? null,
      target: round2(r.balance + r.actual),
      actual: round2(r.actual),
      balance: round2(r.balance),
    }))
    .sort((a, b) => a.customerName.localeCompare(b.customerName));
}

/** KPI is the sum of row Balance (unpaid), not the sum of Target. */
export function monthEndCollectibleTotal(rows = []) {
  return round2(rows.reduce((s, r) => s + (parseFloat(r.balance) || 0), 0));
}

function asDate(value) {
  if (value == null || value === '') return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function startOfLocalDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/** Numeric credit_days, including 0. Null and non-numbers stay unset. */
function numericCreditDays(record) {
  const raw = creditDaysOf(record);
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Days past the stored due date as of the cap day. Not-yet-due is negative. */
function daysPastDue(dueDate, cap) {
  const due = asDate(dueDate);
  const capDate = asDate(cap);
  if (!due || !capDate) return null;
  return Math.floor((startOfLocalDay(capDate).getTime() - startOfLocalDay(due).getTime()) / MS_PER_DAY);
}

/**
 * Collection target uses the same three splits as credit analysis, counted from
 * the stored due date as of the cap day: 30 (0–30, including not yet due),
 * 60 (31–60), 90+ (61 and older).
 * Credit days of 30 or less, and a missing credit limit, include every split.
 * Credit days of 31 through 60 include 60 and 90+ only.
 * Credit days above 60 (90, 120, and longer) include 90+ only.
 */
export function isInvoiceCollectible(invoice, cap) {
  const past = daysPastDue(invoice?.dueDate, cap);
  if (past == null) return false;
  const credit = numericCreditDays(invoice);
  const limit = credit == null ? 0 : credit;
  if (limit <= 30) return true;
  if (limit <= 60) return past > 30;
  return past > 60;
}

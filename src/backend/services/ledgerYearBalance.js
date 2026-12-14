import { currentFinancialYear } from '../utils/calendarDate.js';

export const RETAINED_EARNINGS_CODE = 'AC-5002';
const MONEY_EPS = 0.009;

export function roundMoney(value) {
  if (value == null || value === '') return 0;
  let num = value;
  if (typeof value === 'object') {
    if (typeof value.toNumber === 'function') num = value.toNumber();
    else if (typeof value.toString === 'function') num = parseFloat(value.toString());
  }
  const parsed = typeof num === 'number' ? num : parseFloat(num);
  if (!Number.isFinite(parsed)) return 0;
  return Math.round((parsed + Number.EPSILON) * 100) / 100;
}

export function isDebitNormal(ledgerType) {
  return ledgerType === 'ASSET' || ledgerType === 'EXPENSE';
}

/** Signed movement: debit-normal ledgers grow on debit; the others grow on credit. */
export function signedAmount(ledgerType, entryType, amount) {
  const amt = roundMoney(amount);
  const debitNormal = isDebitNormal(ledgerType);
  if (entryType === 'DEBIT') return debitNormal ? amt : -amt;
  return debitNormal ? -amt : amt;
}

export function localDayKey(value) {
  if (value == null || value === '') return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate();
}

export function dayKeyToDate(dayKey) {
  const year = Math.floor(dayKey / 10000);
  const month = Math.floor((dayKey % 10000) / 100);
  const day = dayKey % 100;
  return new Date(year, month - 1, day, 12, 0, 0, 0);
}

export function previousDayKey(dayKey) {
  const date = dayKeyToDate(dayKey);
  date.setDate(date.getDate() - 1);
  return localDayKey(date);
}

export function dayKeyToIso(dayKey) {
  const date = dayKeyToDate(dayKey);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Noon on 1 April. Matches currentFinancialYear().start so upserts and lookups agree. */
export function fyStartInstant(startYear) {
  return new Date(startYear, 3, 1, 12, 0, 0, 0);
}

export function fyEndInstant(startYear) {
  return new Date(startYear + 1, 2, 31, 23, 59, 59, 999);
}

export function fyOfDayKey(dayKey) {
  const year = Math.floor(dayKey / 10000);
  const month = Math.floor((dayKey % 10000) / 100);
  return month >= 4 ? year : year - 1;
}

export function fyRangeKeys(startYear) {
  return {
    startYear,
    startKey: startYear * 10000 + 401,
    endKey: (startYear + 1) * 10000 + 331,
    fyStart: fyStartInstant(startYear),
    start: new Date(startYear, 3, 1, 0, 0, 0, 0),
    end: fyEndInstant(startYear),
  };
}

export function parseRangeDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  if (value == null || String(value).trim() === '') return null;
  const raw = String(value).trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  if (iso) {
    const date = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]), 12, 0, 0, 0);
    if (date.getFullYear() === Number(iso[1]) && date.getMonth() === Number(iso[2]) - 1) return date;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function flattenEntry(row) {
  const txn = row.transaction || {};
  return {
    id: row.id,
    ledgerId: row.ledgerId,
    entryType: row.entryType,
    amount: row.amount,
    transactionDate: txn.transactionDate || row.transactionDate,
    transactionType: txn.transactionType || row.transactionType || null,
    transactionId: txn.id || row.transactionId || null,
  };
}

/**
 * Omit OPENING_BALANCE lines from movement when their signed net already
 * equals Ledger.openingBalance. The rows themselves stay on the statement.
 * A contra that is not already stored on that ledger, including AC-5002, still counts.
 */
export function openingEntriesOmitted(ledger, entries) {
  const openingEntries = (entries || []).filter(
    (entry) => entry.ledgerId === ledger.id && entry.transactionType === 'OPENING_BALANCE',
  );
  if (!openingEntries.length) return false;
  const net = roundMoney(
    openingEntries.reduce(
      (sum, entry) => sum + signedAmount(ledger.ledgerType, entry.entryType, entry.amount),
      0,
    ),
  );
  return Math.abs(net - roundMoney(ledger.openingBalance)) <= MONEY_EPS;
}

export function entryCountsInMovement(entry, omitOpening) {
  return !(omitOpening && entry.transactionType === 'OPENING_BALANCE');
}

export function movementBetween(ledger, entries, fromKey, toKey, omitOpening) {
  if (fromKey != null && toKey != null && fromKey > toKey) return 0;
  let total = 0;
  for (const entry of entries || []) {
    if (entry.ledgerId !== ledger.id) continue;
    const key = localDayKey(entry.transactionDate);
    if (key == null) continue;
    if (fromKey != null && key < fromKey) continue;
    if (toKey != null && key > toKey) continue;
    if (!entryCountsInMovement(entry, omitOpening)) continue;
    total += signedAmount(ledger.ledgerType, entry.entryType, entry.amount);
  }
  return roundMoney(total);
}

function ledgerEntries(entries, ledgerId) {
  return (entries || []).filter((entry) => entry.ledgerId === ledgerId);
}

/**
 * Stored year rows from the earliest posted date through the later of today and the latest posting.
 * First opening is Ledger.openingBalance. Income and expense open later years at 0.
 * Other types carry the 31 March closing. That year's profit is added once to the next AC-5002 opening.
 */
export function computeLedgerYearBalances(ledgers, entries, now = new Date()) {
  const current = currentFinancialYear(now);
  const dayKeys = (entries || []).map((entry) => localDayKey(entry.transactionDate)).filter((key) => key != null);
  let firstStart = current.startYear;
  let lastStart = current.startYear;
  if (dayKeys.length) {
    firstStart = Math.min(fyOfDayKey(Math.min(...dayKeys)), current.startYear);
    lastStart = Math.max(fyOfDayKey(Math.max(...dayKeys)), current.startYear);
  }
  const startYears = [];
  for (let year = firstStart; year <= lastStart; year += 1) startYears.push(year);

  const byLedger = new Map();
  for (const entry of entries || []) {
    if (!byLedger.has(entry.ledgerId)) byLedger.set(entry.ledgerId, []);
    byLedger.get(entry.ledgerId).push(entry);
  }

  const omitByLedger = new Map();
  for (const ledger of ledgers) {
    omitByLedger.set(ledger.id, openingEntriesOmitted(ledger, byLedger.get(ledger.id) || []));
  }

  const movement = (ledger, startYear) => {
    const range = fyRangeKeys(startYear);
    return movementBetween(
      ledger,
      byLedger.get(ledger.id) || [],
      range.startKey,
      range.endKey,
      omitByLedger.get(ledger.id),
    );
  };

  const yearProfit = (startYear) => {
    let income = 0;
    let expense = 0;
    for (const ledger of ledgers) {
      if (ledger.ledgerType !== 'INCOME' && ledger.ledgerType !== 'EXPENSE') continue;
      const move = movement(ledger, startYear);
      if (ledger.ledgerType === 'INCOME') income += move;
      else expense += move;
    }
    return roundMoney(income - expense);
  };

  const rows = [];
  for (const ledger of ledgers) {
    let opening = roundMoney(ledger.openingBalance);
    for (let index = 0; index < startYears.length; index += 1) {
      const startYear = startYears[index];
      const move = movement(ledger, startYear);
      const closing = roundMoney(opening + move);
      const range = fyRangeKeys(startYear);
      const closed = startYear < current.startYear;
      rows.push({
        ledgerId: ledger.id,
        ledgerCode: ledger.ledgerCode,
        startYear,
        fyStart: range.fyStart,
        opening,
        closing,
        closedAt: closed ? range.end : null,
      });
      if (index < startYears.length - 1) {
        if (ledger.ledgerType === 'INCOME' || ledger.ledgerType === 'EXPENSE') {
          opening = 0;
        } else if (ledger.ledgerCode === RETAINED_EARNINGS_CODE) {
          opening = roundMoney(closing + yearProfit(startYear));
        } else {
          opening = closing;
        }
      }
    }
  }
  return rows;
}

/**
 * Period opening is the stored opening of the FY that contains `from`,
 * plus posted movement from 1 April through the day before `from`.
 * Entries on `from` belong to the period. A range that crosses 31 March
 * keeps adding real entries and does not insert stored closings.
 */
export function statementBalances({ ledger, entries, from, to, yearOpening }) {
  const own = ledgerEntries(entries, ledger.id);
  const omitOpening = openingEntriesOmitted(ledger, own);
  const fromDate = parseRangeDate(from);
  const toDate = parseRangeDate(to);
  const fromKey = fromDate ? localDayKey(fromDate) : null;
  const toKey = toDate ? localDayKey(toDate) : null;

  let opening;
  if (fromKey == null) {
    opening = roundMoney(ledger.openingBalance);
  } else {
    const range = fyRangeKeys(fyOfDayKey(fromKey));
    const base = yearOpening == null ? roundMoney(ledger.openingBalance) : roundMoney(yearOpening);
    const dayBefore = previousDayKey(fromKey);
    const prior = movementBetween(ledger, own, range.startKey, dayBefore, omitOpening);
    opening = roundMoney(base + prior);
  }

  const period = movementBetween(ledger, own, fromKey, toKey, omitOpening);
  return {
    opening,
    closing: roundMoney(opening + period),
    omitOpening,
  };
}

/** Balance through `asOf` inside the financial year that contains that date. */
export function balanceAsOf(ledger, entries, asOf, yearOpening) {
  const asOfDate = parseRangeDate(asOf) || new Date();
  const key = localDayKey(asOfDate);
  const range = fyRangeKeys(fyOfDayKey(key));
  return statementBalances({
    ledger,
    entries,
    from: dayKeyToIso(range.startKey),
    to: dayKeyToIso(key),
    yearOpening,
  }).closing;
}

/** Posted income minus posted expense from 1 April through `asOf`. Openings are not included. */
export function profitThroughDate(ledgers, entries, asOf) {
  const asOfDate = parseRangeDate(asOf) || new Date();
  const key = localDayKey(asOfDate);
  const range = fyRangeKeys(fyOfDayKey(key));
  let income = 0;
  let expense = 0;
  for (const ledger of ledgers) {
    if (ledger.ledgerType !== 'INCOME' && ledger.ledgerType !== 'EXPENSE') continue;
    const own = ledgerEntries(entries, ledger.id);
    const move = movementBetween(
      ledger,
      own,
      range.startKey,
      key,
      openingEntriesOmitted(ledger, own),
    );
    if (ledger.ledgerType === 'INCOME') income += move;
    else expense += move;
  }
  return roundMoney(income - expense);
}

export function yearOpeningFor(rows, ledgerId, asOf) {
  const key = localDayKey(parseRangeDate(asOf) || new Date());
  const startYear = fyOfDayKey(key);
  const row = (rows || []).find((item) => item.ledgerId === ledgerId && item.startYear === startYear);
  return row ? roundMoney(row.opening) : null;
}

const LEDGER_SELECT = {
  id: true,
  ledgerCode: true,
  ledgerName: true,
  ledgerType: true,
  openingBalance: true,
  isGroupLedger: true,
  allowsDirectPosting: true,
  parentLedgerId: true,
};

const ENTRY_SELECT = {
  id: true,
  ledgerId: true,
  entryType: true,
  amount: true,
  transaction: {
    select: { id: true, transactionDate: true, transactionType: true, isPosted: true },
  },
};

function canRebuild(db) {
  return typeof db?.ledger?.findMany === 'function'
    && typeof db?.transactionEntry?.findMany === 'function'
    && typeof db?.ledgerYearBalance?.upsert === 'function'
    && typeof db?.ledgerYearBalance?.findFirst === 'function';
}

export async function rebuildLedgerYearBalances(db, now = new Date()) {
  const ledgers = await db.ledger.findMany({
    where: { delete_status: false },
    select: LEDGER_SELECT,
  });
  if (!Array.isArray(ledgers)) return [];
  const raw = await db.transactionEntry.findMany({
    where: { transaction: { isPosted: true } },
    select: ENTRY_SELECT,
  });
  const entries = (Array.isArray(raw) ? raw : []).map(flattenEntry);
  const rows = computeLedgerYearBalances(ledgers, entries, now);
  for (const row of rows) {
    await db.ledgerYearBalance.upsert({
      where: { ledgerId_fyStart: { ledgerId: row.ledgerId, fyStart: row.fyStart } },
      create: {
        ledgerId: row.ledgerId,
        fyStart: row.fyStart,
        opening: row.opening,
        closing: row.closing,
        closedAt: row.closedAt,
      },
      update: {
        opening: row.opening,
        closing: row.closing,
        closedAt: row.closedAt,
      },
    });
  }
  return rows;
}

/** Fill year rows through the current FY when they are missing. Does not rewrite transactions. */
export async function ensureLedgerYearBalances(db, now = new Date()) {
  if (!canRebuild(db)) return [];
  const current = currentFinancialYear(now);
  const marker = await db.ledgerYearBalance.findFirst({
    where: { fyStart: current.start },
  });
  if (marker) return [];
  return rebuildLedgerYearBalances(db, now);
}

/**
 * After a posting, recompute stored year rows.
 * A date in a closed year, or a date past 31 March of the open year, refreshes that year and every later year.
 * The open year is refreshed as well so its closing stays current. Ledger.openingBalance is not written.
 */
export async function syncAfterPosting(db, transactionDate, now = new Date()) {
  if (!canRebuild(db)) return null;
  const current = currentFinancialYear(now);
  const key = transactionDate ? localDayKey(transactionDate) : null;
  const txnYear = key != null ? fyOfDayKey(key) : current.startYear;
  const pastOpenYearEnd = key != null && key > fyRangeKeys(current.startYear).endKey;
  const inClosedYear = txnYear < current.startYear;
  if (pastOpenYearEnd || inClosedYear || txnYear >= current.startYear) {
    return rebuildLedgerYearBalances(db, now);
  }
  return rebuildLedgerYearBalances(db, now);
}

async function readYearRows(db, ledgerIds, fyStart) {
  if (typeof db?.ledgerYearBalance?.findMany !== 'function' || !ledgerIds.length) return [];
  const rows = await db.ledgerYearBalance.findMany({
    where: { ledgerId: { in: ledgerIds }, fyStart },
  });
  return Array.isArray(rows) ? rows : [];
}

async function readPostedEntries(db, ledgerIds, from, to, transactionType) {
  if (typeof db?.transactionEntry?.findMany !== 'function' || !ledgerIds.length) return [];
  const rows = await db.transactionEntry.findMany({
    where: {
      ledgerId: { in: ledgerIds },
      transaction: {
        isPosted: true,
        ...(transactionType && { transactionType }),
        ...(from || to
          ? {
              transactionDate: {
                ...(from && { gte: from }),
                ...(to && { lte: to }),
              },
            }
          : {}),
      },
    },
    select: ENTRY_SELECT,
  });
  return (Array.isArray(rows) ? rows : []).map(flattenEntry);
}

/** Posted income minus posted expense from 1 April through `asOf`. */
export async function profitAsOf(db, ledgers, asOf) {
  const pnlLedgers = (ledgers || []).filter(
    (ledger) => ledger.ledgerType === 'INCOME' || ledger.ledgerType === 'EXPENSE',
  );
  if (!pnlLedgers.length) return 0;
  const asOfDate = parseRangeDate(asOf) || new Date();
  const range = fyRangeKeys(fyOfDayKey(localDayKey(asOfDate)));
  const asOfEnd = new Date(asOfDate.getFullYear(), asOfDate.getMonth(), asOfDate.getDate(), 23, 59, 59, 999);
  const ids = pnlLedgers.map((ledger) => ledger.id);
  const [periodEntries, openingEntries] = await Promise.all([
    readPostedEntries(db, ids, range.start, asOfEnd),
    readPostedEntries(db, ids, null, null, 'OPENING_BALANCE'),
  ]);
  const seen = new Set();
  const entries = [];
  for (const entry of [...openingEntries, ...periodEntries]) {
    const key = entry.id != null ? `id:${entry.id}` : `${entry.ledgerId}|${entry.transactionDate}|${entry.entryType}|${entry.amount}|${entry.transactionType}`;
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push(entry);
  }
  return profitThroughDate(pnlLedgers, entries, asOfDate);
}

/** Cutoff signed balance for each ledger through `asOf` in the FY that contains it. */
export async function cutoffBalanceMap(db, ledgers, asOf) {
  const asOfDate = parseRangeDate(asOf) || new Date();
  const range = fyRangeKeys(fyOfDayKey(localDayKey(asOfDate)));
  const asOfEnd = new Date(asOfDate.getFullYear(), asOfDate.getMonth(), asOfDate.getDate(), 23, 59, 59, 999);
  const ids = ledgers.map((ledger) => ledger.id).filter((id) => id != null);
  const [yearRows, periodEntries, openingEntries] = await Promise.all([
    readYearRows(db, ids, range.fyStart),
    readPostedEntries(db, ids, range.start, asOfEnd),
    readPostedEntries(db, ids, null, null, 'OPENING_BALANCE'),
  ]);
  const openingByLedger = new Map(yearRows.map((row) => [row.ledgerId, roundMoney(row.opening)]));
  const periodByLedger = new Map();
  for (const entry of periodEntries) {
    if (!periodByLedger.has(entry.ledgerId)) periodByLedger.set(entry.ledgerId, []);
    periodByLedger.get(entry.ledgerId).push(entry);
  }
  const openingById = new Map();
  for (const entry of openingEntries) {
    if (!openingById.has(entry.ledgerId)) openingById.set(entry.ledgerId, []);
    openingById.get(entry.ledgerId).push(entry);
  }

  const balances = new Map();
  for (const ledger of ledgers) {
    const stored = openingByLedger.has(ledger.id)
      ? openingByLedger.get(ledger.id)
      : roundMoney(ledger.openingBalance);
    const ownPeriod = periodByLedger.get(ledger.id) || [];
    const ownOpening = openingById.get(ledger.id) || [];
    const omit = openingEntriesOmitted(ledger, ownOpening.length ? ownOpening : ownPeriod);
    const move = movementBetween(ledger, ownPeriod, range.startKey, localDayKey(asOfDate), omit);
    balances.set(ledger.id, roundMoney(stored + move));
  }
  return balances;
}

export async function storedYearOpening(db, ledger, fromDate) {
  const parsed = parseRangeDate(fromDate);
  if (!parsed || typeof db?.ledgerYearBalance?.findFirst !== 'function') {
    return roundMoney(ledger.openingBalance);
  }
  const range = fyRangeKeys(fyOfDayKey(localDayKey(parsed)));
  const row = await db.ledgerYearBalance.findFirst({
    where: { ledgerId: ledger.id, fyStart: range.fyStart },
  });
  if (!row) return roundMoney(ledger.openingBalance);
  return roundMoney(row.opening);
}

/** Parse YYYY-MM-DD as local noon; Date/ISO otherwise. Empty → null. Invalid → null. */
export function parseInvoiceCalendarDate(value) {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  const dateStr = String(value).trim();
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(dateStr)
    ? new Date(`${dateStr}T12:00:00`)
    : new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed;
}

/** Inclusive local calendar-day window (00:00:00.000–23:59:59.999). */
export function localDayBounds(date) {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
  const end = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 999);
  return { start, end };
}

export function todayLocalNoon() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0);
}

export function toLocalIsoDate(date) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** YYYY-MM-DD as local noon. Invalid or non-calendar dates return null. */
export function parseIsoDateOnly(value) {
  if (value == null) return null;
  const raw = String(Array.isArray(value) ? value[0] : value).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const [year, month, day] = raw.split('-').map((part) => Number(part));
  const date = new Date(year, month - 1, day, 12, 0, 0, 0);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return date;
}

/** Indian financial year containing `now`: 1 April through 31 March. */
export function currentFinancialYear(now = new Date()) {
  const year = now.getFullYear();
  const startYear = now.getMonth() >= 3 ? year : year - 1;
  return financialYearStarting(startYear);
}

/** Indian financial year that starts on 1 April of `startYear`. */
export function financialYearStarting(startYear) {
  const start = new Date(startYear, 3, 1, 12, 0, 0, 0);
  const end = new Date(startYear + 1, 2, 31, 12, 0, 0, 0);
  return {
    start,
    end,
    from: toLocalIsoDate(start),
    to: toLocalIsoDate(end),
    startYear,
    label: `FY ${startYear}-${String(startYear + 1).slice(-2)}`,
  };
}

/** First day through last day of the calendar month containing `now`. */
export function currentCalendarMonth(now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), 1, 12, 0, 0, 0);
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 12, 0, 0, 0);
  return { start, end, from: toLocalIsoDate(start), to: toLocalIsoDate(end) };
}

/**
 * `fy` is the Indian FY start year. Blank uses the FY containing `now`.
 * A non-integer or out-of-range year is `{ error }`.
 */
export function resolveFinancialYear(fy, now = new Date()) {
  if (fy == null || String(fy).trim() === '') return currentFinancialYear(now);
  const year = Number(String(fy).trim());
  if (!Number.isInteger(year) || year < 1990 || year > 2100) return { error: 'Invalid financial year' };
  return financialYearStarting(year);
}

/**
 * Inclusive from/to for the financial dashboard. Both omitted → current calendar month.
 * One side only, a bad date, or from after to → { error }.
 */
export function resolveDashboardMonthRange({ from, to } = {}, now = new Date()) {
  const fromBlank = from == null || String(from).trim() === '';
  const toBlank = to == null || String(to).trim() === '';
  if (fromBlank && toBlank) {
    const month = currentCalendarMonth(now);
    return { fromDate: month.start, toDate: month.end, from: month.from, to: month.to };
  }
  return resolveInclusiveRange({ from, to }, now);
}

/**
 * Inclusive from/to. Both omitted → current financial year.
 * One side only, a bad date, or from after to → { error }.
 */
export function resolveInclusiveRange({ from, to } = {}, now = new Date()) {
  const fromBlank = from == null || String(from).trim() === '';
  const toBlank = to == null || String(to).trim() === '';
  if (fromBlank && toBlank) {
    const fy = currentFinancialYear(now);
    return { fromDate: fy.start, toDate: fy.end, from: fy.from, to: fy.to, financialYear: fy };
  }
  if (fromBlank || toBlank) return { error: 'from and to are required together' };
  const fromDate = parseIsoDateOnly(from);
  const toDate = parseIsoDateOnly(to);
  if (!fromDate || !toDate) return { error: 'Invalid date' };
  if (fromDate > toDate) return { error: 'from must be on or before to' };
  return {
    fromDate,
    toDate,
    from: toLocalIsoDate(fromDate),
    to: toLocalIsoDate(toDate),
    financialYear: currentFinancialYear(toDate),
  };
}

/** Previous window of the same inclusive length, ending the day before `from`. */
export function priorEqualWindow(fromDate, toDate) {
  const fromDay = new Date(fromDate.getFullYear(), fromDate.getMonth(), fromDate.getDate());
  const toDay = new Date(toDate.getFullYear(), toDate.getMonth(), toDate.getDate());
  const days = Math.round((toDay.getTime() - fromDay.getTime()) / 86400000) + 1;
  const end = new Date(fromDay);
  end.setDate(end.getDate() - 1);
  const start = new Date(end);
  start.setDate(start.getDate() - (days - 1));
  return {
    start: new Date(start.getFullYear(), start.getMonth(), start.getDate(), 0, 0, 0, 0),
    end: new Date(end.getFullYear(), end.getMonth(), end.getDate(), 23, 59, 59, 999),
    from: toLocalIsoDate(start),
    to: toLocalIsoDate(end),
  };
}

/** Calendar months that overlap the range. Each month is clipped to from and to. */
export function monthsOverlappingRange(fromDate, toDate) {
  const months = [];
  const fromDay = new Date(fromDate.getFullYear(), fromDate.getMonth(), fromDate.getDate());
  const toDay = new Date(toDate.getFullYear(), toDate.getMonth(), toDate.getDate());
  let cursor = new Date(fromDay.getFullYear(), fromDay.getMonth(), 1);
  const cap = new Date(toDay.getFullYear(), toDay.getMonth(), 1);
  while (cursor <= cap) {
    const year = cursor.getFullYear();
    const month = cursor.getMonth();
    const monthStart = new Date(year, month, 1);
    const monthLast = new Date(year, month + 1, 0);
    const from = monthStart < fromDay ? fromDay : monthStart;
    const to = monthLast > toDay ? toDay : monthLast;
    months.push({
      month: `${year}-${String(month + 1).padStart(2, '0')}`,
      monthLabel: monthStart.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }),
      from: toLocalIsoDate(from),
      to: toLocalIsoDate(to),
    });
    cursor = new Date(year, month + 1, 1);
  }
  return months;
}

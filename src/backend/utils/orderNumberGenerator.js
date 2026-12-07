const IST_TIMEZONE = 'Asia/Kolkata';

const istYearMonthFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: IST_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
});

/**
 * Extract 4-digit year and 2-digit month in IST (Asia/Kolkata).
 * Ensures monthly rollover occurs at 12:00 AM IST on the 1st of each month.
 * @param {Date} [date]
 * @returns {{ year: string, month: string }}
 */
export function getIstYearMonth(date = new Date()) {
  const parts = istYearMonthFormatter.formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  return { year, month };
}

/**
 * Compute the next document number in `PREFIX-YYYY-MM-XXXX` format.
 * Rules:
 *  1. If numbers already exist for the current month (`PREFIX-YYYY-MM-XXXX`), increment max + 1.
 *  2. Else if an earlier month in the same year already uses `YYYY-MM-XXXX`, reset to `0001`.
 *  3. Else if legacy yearly numbers (`PREFIX-YYYY-NNN`) exist in the same year, continue from max + 1
 *     (e.g. `SO-2026-114` -> `SO-2026-12-0115`), then reset to `0001` in subsequent months.
 *  4. Otherwise start fresh at `0001`.
 *
 * @param {{ docPrefix: string, year: string, month: string, existingNumbers?: Array<string|null|undefined> }} params
 * @returns {string}
 */
export function computeNextMonthlySequence({
  docPrefix,
  year,
  month,
  existingNumbers = [],
}) {
  const monthlyPattern = new RegExp(`^${docPrefix}-${year}-${month}-(\\d+)$`);
  const anyMonthlyInYearPattern = new RegExp(`^${docPrefix}-${year}-\\d{2}-(\\d+)$`);
  const legacyYearPattern = new RegExp(`^${docPrefix}-${year}-(\\d+)$`);

  let currentMonthMax = null;
  let hasMonthlyInYear = false;
  let legacyYearMax = null;

  for (const raw of existingNumbers) {
    if (typeof raw !== 'string') continue;

    const monthlyMatch = raw.match(monthlyPattern);
    if (monthlyMatch) {
      const seq = parseInt(monthlyMatch[1], 10);
      currentMonthMax = currentMonthMax === null ? seq : Math.max(currentMonthMax, seq);
      hasMonthlyInYear = true;
      continue;
    }

    if (anyMonthlyInYearPattern.test(raw)) {
      hasMonthlyInYear = true;
      continue;
    }

    const legacyMatch = raw.match(legacyYearPattern);
    if (legacyMatch) {
      const seq = parseInt(legacyMatch[1], 10);
      legacyYearMax = legacyYearMax === null ? seq : Math.max(legacyYearMax, seq);
    }
  }

  let nextSeq;
  if (currentMonthMax !== null) {
    nextSeq = currentMonthMax + 1;
  } else if (hasMonthlyInYear) {
    nextSeq = 1;
  } else if (legacyYearMax !== null) {
    nextSeq = legacyYearMax + 1;
  } else {
    nextSeq = 1;
  }

  return `${docPrefix}-${year}-${month}-${String(nextSeq).padStart(4, '0')}`;
}

/**
 * Generate the next unique document number from a Prisma client or transaction client.
 * @param {any} client - PrismaClient or transaction client
 * @param {{ model: string, field: string, docPrefix: string, now?: Date }} config
 * @returns {Promise<string>}
 */
export async function generateNextDocumentNumber(
  client,
  { model, field, docPrefix, now = new Date() }
) {
  const { year, month } = getIstYearMonth(now);
  const yearPrefix = `${docPrefix}-${year}-`;

  const rows = await client[model].findMany({
    where: {
      [field]: { startsWith: yearPrefix },
    },
    select: { [field]: true },
  });

  return computeNextMonthlySequence({
    docPrefix,
    year,
    month,
    existingNumbers: rows.map((row) => row[field]),
  });
}

export const generateNextSaleOrderNumber = (client, now = new Date()) =>
  generateNextDocumentNumber(client, {
    model: 'saleOrder',
    field: 'orderNo',
    docPrefix: 'SO',
    now,
  });

export const generateNextPurchaseOrderNumber = (client, now = new Date()) =>
  generateNextDocumentNumber(client, {
    model: 'purchaseOrder',
    field: 'poNumber',
    docPrefix: 'PO',
    now,
  });

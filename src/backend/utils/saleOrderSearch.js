/**
 * Shared sale-order free-text search (list + operator queues + live tracking).
 * Keep backend OR clause and UI placeholder in sync.
 */

export const SALE_ORDER_SEARCH_PLACEHOLDER =
  "Search order no, customer, ref, patient ref, MRD…";

/**
 * Prisma OR conditions for sale order text search.
 * @param {string} search
 * @returns {object[]|null}
 */
export function buildSaleOrderTextSearchOr(search) {
  const q = String(search || "").trim();
  if (!q) return null;
  return [
    { orderNo: { contains: q, mode: "insensitive" } },
    { customerRefNo: { contains: q, mode: "insensitive" } },
    { itemRefNo: { contains: q, mode: "insensitive" } },
    { mrdRefNo: { contains: q, mode: "insensitive" } },
    { customer: { name: { contains: q, mode: "insensitive" } } },
    { customer: { code: { contains: q, mode: "insensitive" } } },
    { customer: { shopname: { contains: q, mode: "insensitive" } } },
  ];
}

/**
 * Build Prisma `orderDate` filter using Asia/Kolkata calendar day bounds.
 * @param {string|Date|null|undefined} startDate
 * @param {string|Date|null|undefined} endDate
 * @returns {{ gte?: Date, lte?: Date }|null}
 */
export function buildOrderDateRange(startDate, endDate) {
  if (!startDate && !endDate) return null;

  const parseBound = (raw, endOfDay) => {
    const text = raw == null ? "" : String(raw).trim();
    if (!text) return null;
    const m = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) {
      const suffix = endOfDay ? "T23:59:59.999+05:30" : "T00:00:00.000+05:30";
      const parsed = new Date(`${m[1]}-${m[2]}-${m[3]}${suffix}`);
      return Number.isNaN(parsed.getTime()) ? null : parsed;
    }
    const d = new Date(text);
    return Number.isNaN(d.getTime()) ? null : d;
  };

  const range = {};
  const gte = parseBound(startDate, false);
  const lte = parseBound(endDate, true);
  if (gte) range.gte = gte;
  if (lte) range.lte = lte;
  return Object.keys(range).length > 0 ? range : null;
}

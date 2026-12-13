import prisma from "../config/prisma.js";
import { APIError } from "../middleware/errorHandler.js";
import { INVENTORY_QUEUE_STATUSES } from "../constants/saleOrderStatus.js";
import {
  decrementSourceUnit,
  nonSourceLedgerFields,
  pickOpenSourceUnits,
  resolveBilledPoUnitPrice,
  sourceLedgerFields,
} from "./inventoryUnitCostLedger.js";

const MONTH_INWARD_TYPES = ["INWARD_PO", "INWARD_DIRECT"];
const MONTH_OUTWARD_TYPES = ["OUTWARD_SALE", "OUTWARD_RETURN"];
const DASHBOARD_FIFO_LIMIT = 10;
const TOP_LOW_ALLOWED_DAYS = [30, 60, 90];

// Excludes InventoryItems sourced from an RX-linked PurchaseOrder (linked to an RX sale order),
// while keeping manually-initialized items (purchaseOrderId null), stock-type PO items, and
// QC-reused lenses (isReused=true) which are intentionally back in general stock.
// NOT: bare { purchaseOrder: { saleOrder: { procurementType: 'RX' } } } — that form on an
// optional relation would also drop rows with no PO.
const RX_SOURCE_EXCLUSION_FILTER = {
  NOT: {
    AND: [
      { isReused: false },
      {
        purchaseOrder: {
          saleOrder: {
            procurementType: 'RX',
          },
        },
      },
    ],
  },
};

// Same RX-source rule as above, nested for InventoryTransaction queries.
const RX_SOURCE_EXCLUSION_TXN_FILTER = {
  NOT: {
    AND: [
      { inventoryItem: { isReused: false } },
      {
        inventoryItem: {
          purchaseOrder: {
            saleOrder: {
              procurementType: 'RX',
            },
          },
        },
      },
    ],
  },
};

/** Normalize godown query to STOCK | RX | null */
function normalizeGodownType(godownType) {
  const raw = String(godownType || '').trim().toUpperCase();
  if (raw === 'STOCK' || raw === 'RX') return raw;
  return null;
}

/** Filter inventory rows to locations of the given godown type (STOCK | RX). */
function locationGodownClause(godownType) {
  const gt = normalizeGodownType(godownType);
  if (!gt) return null;
  return { location: { godownType: gt } };
}

/**
 * Normalize SPH/CYL/ADD for stock grouping keys.
 * null/empty → "0.00"; "0" ≡ "0.00", "-1" ≡ "-1.00".
 * Apply after coalesce (rightX || leftX || "0").
 */
function normalizePowerValue(val) {
  if (val == null || String(val).trim() === "") return "0.00";
  const n = Number(val);
  if (!Number.isFinite(n)) return "0.00";
  return (n === 0 ? 0 : n).toFixed(2);
}

/**
 * Expand a single optical power filter input (e.g. "-1.00", "-1", "+1", "0")
 * into all equivalent stored string formats for SQL pushdown.
 */
export function opticalPowerFilterVariants(rawValue) {
  const trimmed = String(rawValue ?? "").trim();
  if (!trimmed) return null;

  const num = Number(trimmed);
  if (!Number.isFinite(num)) {
    return {
      trimmed,
      isNumeric: false,
      isZero: false,
      canonical: null,
      variants: [trimmed],
    };
  }

  const canonicalNum = num === 0 ? 0 : num;
  const canonical = canonicalNum.toFixed(2);
  const variants = new Set([
    trimmed,
    String(canonicalNum),
    canonicalNum.toFixed(1),
    canonical,
  ]);

  if (canonicalNum > 0) {
    variants.add(`+${canonicalNum}`);
    variants.add(`+${canonicalNum.toFixed(1)}`);
    variants.add(`+${canonical}`);
  } else if (canonicalNum === 0) {
    variants.add("+0");
    variants.add("+0.0");
    variants.add("+0.00");
    variants.add("-0");
    variants.add("-0.0");
    variants.add("-0.00");
  }

  return {
    trimmed,
    isNumeric: true,
    isZero: canonicalNum === 0,
    canonical,
    variants: [...variants].filter((v) => v !== ""),
  };
}

/**
 * Eye-aware Prisma filter for an optical power field pair (rightX / leftX),
 * mirroring coalescePower semantics across numeric formatting variants ("-1" ≡ "-1.00", 0 ≡ null/"").
 */
function buildSinglePowerFilterClause(rightField, leftField, rawValue) {
  const parsed = opticalPowerFilterVariants(rawValue);
  if (!parsed) return null;

  const { variants, isZero } = parsed;
  const nonEmptyMatch = (field) => ({ [field]: { in: variants } });
  const emptySlot = (field) => ({ OR: [{ [field]: null }, { [field]: "" }] });
  const fallbackMatch = (field) =>
    isZero ? { OR: [nonEmptyMatch(field), emptySlot(field)] } : nonEmptyMatch(field);

  const matchForPrimaryAndFallback = (primaryField, fallbackField) => ({
    OR: [
      nonEmptyMatch(primaryField),
      { AND: [emptySlot(primaryField), fallbackMatch(fallbackField)] },
    ],
  });

  return {
    OR: [
      {
        AND: [
          { leftEye: true },
          { rightEye: false },
          matchForPrimaryAndFallback(leftField, rightField),
        ],
      },
      {
        AND: [
          { NOT: { AND: [{ leftEye: true }, { rightEye: false }] } },
          matchForPrimaryAndFallback(rightField, leftField),
        ],
      },
    ],
  };
}

/** Build shared Prisma AND clauses for Stock Summary sph / cyl / add filters. */
export function buildStockPowerFilterClauses({ sph, cyl, add } = {}) {
  const clauses = [];
  const specs = [
    ["rightSpherical", "leftSpherical", sph],
    ["rightCylindrical", "leftCylindrical", cyl],
    ["rightAdd", "leftAdd", add],
  ];
  for (const [rightField, leftField, rawValue] of specs) {
    const clause = buildSinglePowerFilterClause(rightField, leftField, rawValue);
    if (clause) clauses.push(clause);
  }
  return clauses;
}

/** Verify coalesced item powers match any active numeric sph/cyl/add filters. */
export function matchesStockPowerFilter(power, { sph, cyl, add } = {}) {
  const checks = [
    [power?.sph, sph],
    [power?.cyl, cyl],
    [power?.add, add],
  ];
  for (const [actualCanonical, rawFilter] of checks) {
    const parsed = opticalPowerFilterVariants(rawFilter);
    if (parsed?.isNumeric && actualCanonical !== parsed.canonical) {
      return false;
    }
  }
  return true;
}

/** True when SPH/CYL/ADD holds a usable (non-blank) value. */
function opticalNonEmpty(val) {
  return val != null && String(val).trim() !== "";
}

/**
 * Prefer primary eye power; if empty, fall back to the other eye (FIFO cross-match rows).
 */
function pickEyePower(primary, fallback) {
  return opticalNonEmpty(primary) ? primary : opticalNonEmpty(fallback) ? fallback : primary;
}

/**
 * Eye-aware SPH/CYL/ADD coalesce for Stock Summary list / grouping / pivot.
 * left-only → left powers (fallback right if left empty); right-only → right (fallback left);
 * else legacy right || left.
 */
export function coalescePower(item) {
  const leftOnly = item.leftEye && !item.rightEye;
  const rightOnly = item.rightEye && !item.leftEye;
  if (leftOnly) {
    return {
      sph: normalizePowerValue(pickEyePower(item.leftSpherical, item.rightSpherical) || "0"),
      cyl: normalizePowerValue(pickEyePower(item.leftCylindrical, item.rightCylindrical) || "0"),
      add: normalizePowerValue(pickEyePower(item.leftAdd, item.rightAdd) || "0"),
    };
  }
  if (rightOnly) {
    return {
      sph: normalizePowerValue(pickEyePower(item.rightSpherical, item.leftSpherical) || "0"),
      cyl: normalizePowerValue(pickEyePower(item.rightCylindrical, item.leftCylindrical) || "0"),
      add: normalizePowerValue(pickEyePower(item.rightAdd, item.leftAdd) || "0"),
    };
  }
  return {
    sph: normalizePowerValue(item.rightSpherical || item.leftSpherical || "0"),
    cyl: normalizePowerValue(item.rightCylindrical || item.leftCylindrical || "0"),
    add: normalizePowerValue(item.rightAdd || item.leftAdd || "0"),
  };
}

/**
 * Eye bucket for Stock Summary. Only Progressive stock is per-eye; Single/Bifocal
 * are stored on the right slot by convention, so they stay unlabeled ('').
 */
export function stockEyeSide(item, categoryName) {
  if (!String(categoryName || "").toLowerCase().includes("prog")) return "";
  if (item.rightEye && !item.leftEye) return "R";
  if (item.leftEye && !item.rightEye) return "L";
  return "";
}

/** Calendar month start 00:00 through `now` (inclusive). */
export function calendarMonthWindow(now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
  return { start, end: now };
}

export function parseTopLowSellingDays(days) {
  const n = parseInt(days, 10);
  return TOP_LOW_ALLOWED_DAYS.includes(n) ? n : 30;
}

/** Qty = abs(quantity); value = abs(totalValue). Inward = PO+DIRECT; outward = SALE+RETURN. */
export function aggregateMonthInOut(txns = []) {
  let monthInwardQty = 0;
  let monthOutwardQty = 0;
  let monthInwardValue = 0;
  let monthOutwardValue = 0;
  for (const txn of txns) {
    const qty = Math.abs(Number(txn.quantity) || 0);
    const val = Math.abs(Number(txn.totalValue) || 0);
    if (MONTH_INWARD_TYPES.includes(txn.type)) {
      monthInwardQty += qty;
      monthInwardValue += val;
    } else if (MONTH_OUTWARD_TYPES.includes(txn.type)) {
      monthOutwardQty += qty;
      monthOutwardValue += val;
    }
  }
  return { monthInwardQty, monthOutwardQty, monthInwardValue, monthOutwardValue };
}

export function specSaleKey(lensId, sph, cyl, add) {
  return `${lensId}|${sph}|${cyl}|${add}`;
}

/** Aggregate OUTWARD_SALE rows by lens_id + coalescePower(sph,cyl,add). */
export function aggregateSpecSales(txns = []) {
  const bySpec = {};
  for (const txn of txns) {
    const item = txn.inventoryItem;
    const lensId = item?.lens_id;
    if (!lensId) continue;
    const { sph, cyl, add } = coalescePower(item);
    const key = specSaleKey(lensId, sph, cyl, add);
    if (!bySpec[key]) {
      bySpec[key] = {
        lens_id: lensId,
        lens_name: item.lensProduct?.lens_name ?? `Lens #${lensId}`,
        product_code: item.lensProduct?.product_code ?? "",
        sph,
        cyl,
        add,
        unitsSold: 0,
      };
    }
    bySpec[key].unitsSold += Math.abs(Number(txn.quantity) || 0);
  }
  return bySpec;
}

/** Aggregate OUTWARD_SALE rows by lens_id only (RX product grain). Omits sph, cyl, and add. */
export function aggregateProductSales(txns = []) {
  const byProduct = {};
  for (const txn of txns) {
    const item = txn.inventoryItem;
    const lensId = item?.lens_id;
    if (!lensId) continue;
    if (!byProduct[lensId]) {
      byProduct[lensId] = {
        lens_id: lensId,
        lens_name: item.lensProduct?.lens_name ?? `Lens #${lensId}`,
        product_code: item.lensProduct?.product_code ?? "",
        unitsSold: 0,
      };
    }
    byProduct[lensId].unitsSold += Math.abs(Number(txn.quantity) || 0);
  }
  return byProduct;
}

/** RX → one row per lens_id. STOCK, null, and unknown godownType stay spec grain. */
export function aggregateSellingGrain(txns = [], godownType) {
  if (normalizeGodownType(godownType) === "RX") return aggregateProductSales(txns);
  return aggregateSpecSales(txns);
}

/** Top high→low; Low low→high among specs with sales. Bar % denom = sum of that list of 10. */
export function rankTopLowSelling(bySpec, limit = 10) {
  const withSales = Object.values(bySpec).filter((row) => (row.unitsSold || 0) > 0);
  const top10 = [...withSales].sort((a, b) => b.unitsSold - a.unitsSold).slice(0, limit);
  const low10 = [...withSales].sort((a, b) => a.unitsSold - b.unitsSold).slice(0, limit);
  return { top10, low10 };
}

export function shareOfTenPct(unitsSold, list = []) {
  const sum = list.reduce((s, row) => s + (Number(row.unitsSold) || 0), 0);
  if (!sum) return 0;
  return (Number(unitsSold) || 0) / sum;
}

function inwardFifoTime(receipt) {
  const received = receipt.receivedDate ? new Date(receipt.receivedDate).getTime() : NaN;
  const created = receipt.createdAt ? new Date(receipt.createdAt).getTime() : NaN;
  if (Number.isFinite(received) && Number.isFinite(created)) return Math.min(received, created);
  if (Number.isFinite(received)) return received;
  if (Number.isFinite(created)) return created;
  return Number.POSITIVE_INFINITY;
}

export function fifoPendingInwards(receipts = [], limit = DASHBOARD_FIFO_LIMIT) {
  return receipts
    .filter((r) => (Number(r.totalReceivedQty) || 0) > (Number(r.inwardedQty) || 0))
    .sort((a, b) => {
      const dt = inwardFifoTime(a) - inwardFifoTime(b);
      if (dt !== 0) return dt;
      return (Number(a.id) || 0) - (Number(b.id) || 0);
    })
    .slice(0, limit)
    .map((r) => {
      const pendingQty = Math.max(
        0,
        (Number(r.totalReceivedQty) || 0) - (Number(r.inwardedQty) || 0)
      );
      return {
        id: r.id,
        receiptNumber: r.receiptNumber,
        purchaseOrderId: r.purchaseOrderId,
        purchaseOrderNo: r.purchaseOrder?.poNumber || null,
        poNumber: r.purchaseOrder?.poNumber || null,
        vendorName: r.purchaseOrder?.vendor?.name || r.purchaseOrder?.vendor?.code || null,
        lensName: r.purchaseOrder?.lensProduct?.lens_name || null,
        pendingQty,
        createdAt: r.createdAt,
        receivedDate: r.receivedDate,
      };
    });
}

/** Distinct non-null ids for dashboard locationCount / trayCount (no schema change). */
export function countDistinctNonNullIds(rows = [], field) {
  const ids = new Set();
  for (const row of rows) {
    const id = row?.[field];
    if (id != null) ids.add(id);
  }
  return ids.size;
}

export function specQtyMapFromItems(items = []) {
  const map = new Map();
  for (const item of items) {
    const { sph, cyl, add } = coalescePower(item);
    const key = `${item.lens_id}|${sph}|${cyl}|${add}`;
    map.set(key, (map.get(key) || 0) + (Number(item.quantity) || 0));
  }
  return map;
}

export function sumSpecQtyMap(specQtyMap) {
  let total = 0;
  if (!specQtyMap) return 0;
  for (const qty of specQtyMap.values()) total += Number(qty) || 0;
  return total;
}

/** Same bucket grain + avg cost × qty as Stock Summary grouping. */
export function aggregateStockSummaryTotals(items = []) {
  const buckets = {};
  for (const item of items) {
    const power = coalescePower(item);
    const key = `${item.lens_id}|${item.coating_id}|${item.location_id}|${item.tray_id}|${power.sph}|${power.cyl}|${power.add}`;
    if (!buckets[key]) {
      buckets[key] = { totalStock: 0, costSum: 0, costCount: 0 };
    }
    const bucket = buckets[key];
    const qty = Number(item.quantity) || 0;
    bucket.totalStock += qty;
    if (item.costPrice != null) {
      bucket.costSum += Number(item.costPrice);
      bucket.costCount += 1;
    }
  }
  let totalValue = 0;
  for (const g of Object.values(buckets)) {
    const avgCostPrice = g.costCount > 0 ? g.costSum / g.costCount : 0;
    totalValue += g.totalStock * avgCostPrice;
  }
  return { totalValue };
}

const DASHBOARD_STOCK_ITEM_SELECT = {
  quantity: true,
  costPrice: true,
  rightEye: true,
  leftEye: true,
  rightSpherical: true,
  rightCylindrical: true,
  rightAdd: true,
  leftSpherical: true,
  leftCylindrical: true,
  leftAdd: true,
  lens_id: true,
  coating_id: true,
  location_id: true,
  tray_id: true,
};

export function fifoSaleOrders(orders = [], limit = DASHBOARD_FIFO_LIMIT) {
  return [...orders]
    .sort((a, b) => {
      const da = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const db = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      if (da !== db) return da - db;
      return (Number(a.id) || 0) - (Number(b.id) || 0);
    })
    .slice(0, limit)
    .map((o) => ({
      id: o.id,
      orderNo: o.orderNo,
      customerRefNo: o.customerRefNo || null,
      status: o.status,
      createdAt: o.createdAt,
      procurementType: o.procurementType || null,
      customerName: o.customer?.name || o.customer?.code || null,
      lensName: o.lensProduct?.lens_name || null,
    }));
}

/**
 * Build AND clauses for stock queries scoped by godown.
 * STOCK: location STOCK + exclude RX-sourced PO stock + exclude RX lens type
 * RX: location RX + exclude STOCK lens type
 */
function stockScopeClauses(godownType) {
  const gt = normalizeGodownType(godownType);
  const clauses = [];
  if (gt === 'RX') {
    const loc = locationGodownClause('RX');
    if (loc) clauses.push(loc);
    // Never show STOCK lens-type products in Rx Godown
    clauses.push({
      NOT: { lensType: { name: { equals: 'STOCK', mode: 'insensitive' } } },
    });
    return clauses;
  }
  if (gt === 'STOCK') {
    clauses.push(RX_SOURCE_EXCLUSION_FILTER);
    const loc = locationGodownClause('STOCK');
    if (loc) clauses.push(loc);
    // Never show RX lens-type products in Stock Godown
    clauses.push({
      NOT: { lensType: { name: { equals: 'RX', mode: 'insensitive' } } },
    });
    return clauses;
  }
  // Unscoped (legacy): keep RX-source exclusion only
  clauses.push(RX_SOURCE_EXCLUSION_FILTER);
  return clauses;
}

/** Prisma where for InventoryItem rows under a godown (includes PO/RX-source exclusion). */
export function inventoryItemGodownWhere(godownType, extra = {}) {
  const clauses = stockScopeClauses(godownType);
  if (!clauses.length) return { ...extra };
  return { ...extra, AND: [...(extra.AND || []), ...clauses] };
}

/**
 * InventoryStock has no purchaseOrder relation — location + lens type only.
 */
function stockTableScopeClauses(godownType) {
  const gt = normalizeGodownType(godownType);
  const clauses = [];
  if (!gt) return clauses;
  const loc = locationGodownClause(gt);
  if (loc) clauses.push(loc);
  const oppositeType = gt === 'RX' ? 'STOCK' : 'RX';
  clauses.push({
    NOT: { lensType: { name: { equals: oppositeType, mode: 'insensitive' } } },
  });
  return clauses;
}

/** Prisma where for InventoryStock rows under a godown. */
function inventoryStockGodownWhere(godownType, extra = {}) {
  const clauses = stockTableScopeClauses(godownType);
  if (!clauses.length) return { ...extra };
  return { ...extra, AND: [...(extra.AND || []), ...clauses] };
}

/**
 * Transaction filter aligned with Inward Queue / KB-028:
 * STOCK vs RX is primarily procurementType (+ lens type), not only location.
 * Location still matches when present; RX PO inwarded into a STOCK location
 * must still appear under Rx Godown (and not under Stock).
 */
function transactionGodownWhere(godownType) {
  const gt = normalizeGodownType(godownType);
  if (!gt) return {};

  if (gt === 'RX') {
    return {
      AND: [
        {
          OR: [
            { fromLocation: { godownType: 'RX' } },
            { toLocation: { godownType: 'RX' } },
            { inventoryItem: { location: { godownType: 'RX' } } },
            { saleOrder: { procurementType: 'RX' } },
            {
              AND: [
                { purchaseOrder: { saleOrder: { procurementType: 'RX' } } },
                {
                  NOT: {
                    purchaseOrder: {
                      lensType: { name: { equals: 'STOCK', mode: 'insensitive' } },
                    },
                  },
                },
              ],
            },
            {
              inventoryItem: {
                lensType: { name: { equals: 'RX', mode: 'insensitive' } },
              },
            },
          ],
        },
        {
          NOT: {
            inventoryItem: {
              lensType: { name: { equals: 'STOCK', mode: 'insensitive' } },
            },
          },
        },
      ],
    };
  }

  // STOCK
  return {
    AND: [
      {
        OR: [
          { fromLocation: { godownType: 'STOCK' } },
          { toLocation: { godownType: 'STOCK' } },
          { inventoryItem: { location: { godownType: 'STOCK' } } },
          { saleOrder: { procurementType: 'STOCK' } },
          {
            AND: [
              { purchaseOrderId: { not: null } },
              {
                OR: [
                  { purchaseOrder: { saleOrderId: null } },
                  { purchaseOrder: { saleOrder: { procurementType: 'STOCK' } } },
                  {
                    purchaseOrder: {
                      lensType: { name: { equals: 'STOCK', mode: 'insensitive' } },
                    },
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        NOT: {
          inventoryItem: {
            lensType: { name: { equals: 'RX', mode: 'insensitive' } },
          },
        },
      },
      RX_SOURCE_EXCLUSION_TXN_FILTER,
    ],
  };
}

/**
 * Inventory Service
 * Handles all database operations for Inventory management
 */
export class InventoryService {
  
  /**
   * Ensure lens product type matches the target godown (STOCK ↔ STOCK, RX ↔ RX).
   */
  async assertLensProductMatchesGodown(lensId, godownTypeOrLocationId, { locationId } = {}) {
    if (!lensId) return null;

    const gt =
      normalizeGodownType(godownTypeOrLocationId) ||
      (locationId
        ? (
            await prisma.locationMaster.findFirst({
              where: { id: parseInt(locationId, 10), deleteStatus: false },
              select: { godownType: true },
            })
          )?.godownType
        : null);

    const lens = await prisma.lensProductMaster.findFirst({
      where: { id: parseInt(lensId, 10), deleteStatus: false },
      select: {
        id: true,
        lens_name: true,
        category_id: true,
        type_id: true,
        type: { select: { id: true, name: true } },
      },
    });
    if (!lens) {
      throw new APIError('Lens product not found', 404, 'LENS_NOT_FOUND');
    }

    const lensTypeName = String(lens.type?.name || '').trim().toUpperCase();
    if (gt && lensTypeName && lensTypeName !== gt) {
      throw new APIError(
        `Lens product "${lens.lens_name}" is ${lensTypeName} and cannot be added to ${gt} Godown`,
        400,
        'LENS_GODOWN_MISMATCH'
      );
    }
    return lens;
  }

  /**
   * Create a new inventory item (inward entry)
   * @param {Object} itemData - Inventory item data
   * @returns {Promise<Object>} Created inventory item with transaction
   */
  async createInventoryItem(itemData) {
    try {
      let resolvedLocationId = itemData.location_id ? parseInt(itemData.location_id, 10) : null;
      const resolvedTrayId = itemData.tray_id ? parseInt(itemData.tray_id, 10) : null;

      if (resolvedTrayId) {
        const tray = await prisma.trayMaster.findFirst({
          where: { id: resolvedTrayId, deleteStatus: false },
          select: { id: true, location_id: true },
        });
        if (!tray) {
          throw new APIError('Tray not found', 404, 'TRAY_NOT_FOUND');
        }
        if (resolvedLocationId && tray.location_id && Number(tray.location_id) !== resolvedLocationId) {
          throw new APIError(
            'Selected bin/tray does not belong to the chosen rack/location',
            400,
            'TRAY_LOCATION_MISMATCH'
          );
        }
        if (!resolvedLocationId && tray.location_id) {
          resolvedLocationId = tray.location_id;
        }
      }

      const lens = await this.assertLensProductMatchesGodown(itemData.lens_id, null, {
        locationId: resolvedLocationId,
      });

      const resolvedItemData = {
        ...itemData,
        location_id: resolvedLocationId,
        tray_id: resolvedTrayId,
        category_id: itemData.category_id ?? lens?.category_id ?? null,
        Type_id: itemData.Type_id ?? lens?.type_id ?? null,
      };

      return await prisma.$transaction(async (tx) => {
        const isPoInward = !!resolvedItemData.purchaseOrderId;
        const billedPoPrice = isPoInward
          ? await resolveBilledPoUnitPrice(tx, resolvedItemData.purchaseOrderId, resolvedItemData.quantity)
          : null;
        // PO receipt must not lock unit price; billed POs copy the billed unit price.
        const itemCostPrice = isPoInward ? (billedPoPrice ?? 0) : resolvedItemData.costPrice;
        const txUnitPrice = isPoInward ? billedPoPrice : resolvedItemData.costPrice;
        const txTotalValue =
          txUnitPrice != null ? resolvedItemData.quantity * txUnitPrice : null;

        const transactionNo = await this.generateTransactionNumber(tx);

        const inventoryItem = await tx.inventoryItem.create({
          data: { ...resolvedItemData, costPrice: itemCostPrice },
          include: {
            lensProduct: { select: { id: true, lens_name: true, product_code: true } },
            category: { select: { id: true, name: true } },
            lensType: { select: { id: true, name: true } },
            coating: { select: { id: true, name: true } },
            location: { select: { id: true, name: true } },
            tray: { select: { id: true, name: true } },
            vendor: { select: { id: true, name: true } },
            purchaseOrder: { select: { id: true, poNumber: true } }
          }
        });

        const transactionType = isPoInward ? 'INWARD_PO' : 'INWARD_DIRECT';
        const transaction = await tx.inventoryTransaction.create({
          data: {
            transactionNo,
            type: transactionType,
            inventoryItemId: inventoryItem.id,
            quantity: resolvedItemData.quantity,
            balanceAfter: resolvedItemData.quantity,
            unitPrice: txUnitPrice,
            totalValue: txTotalValue,
            toLocationId: resolvedItemData.location_id,
            toTrayId: resolvedItemData.tray_id,
            purchaseOrderId: resolvedItemData.purchaseOrderId,
            vendorId: resolvedItemData.vendorId,
            batchNo: resolvedItemData.batchNo,
            notes: resolvedItemData.notes || null,
            reason: 'Initial inward entry',
            createdBy: resolvedItemData.createdBy,
            ...sourceLedgerFields(resolvedItemData.quantity),
          }
        });

        await this.updateInventoryStock(inventoryItem, resolvedItemData.quantity, 'ADD', tx);

        return {
          inventoryItem,
          transaction
        };
      });
    } catch (error) {
      if (error instanceof APIError) throw error;
      console.error("Error creating inventory item:", error);
      throw new APIError(
        error.message || "Failed to create inventory item",
        500,
        "CREATE_INVENTORY_ITEM_ERROR"
      );
    }
  }

  /**
   * Get paginated inventory items
   * @param {Object} queryParams - Query parameters
   * @returns {Promise<Object>} Paginated inventory items
   */
  async getInventoryItems(queryParams) {
    try {
      const {
        page = 1,
        limit = 10,
        search = "",
        status,
        lens_id,
        location_id,
        tray_id,
        vendor_id,
        category_id,
        startDate,
        endDate,
        sortBy = "createdAt",
        sortOrder = "desc",
        godownType,
      } = queryParams;

      const skip = (page - 1) * limit;
      const take = limit;

      // Build where clause
      const where =
        normalizeGodownType(godownType)
          ? inventoryItemGodownWhere(godownType, { deleteStatus: false })
          : { deleteStatus: false };

      // Search filter
      if (search) {
        where.OR = [
          { batchNo: { contains: search, mode: "insensitive" } },
          { serialNo: { contains: search, mode: "insensitive" } },
          { notes: { contains: search, mode: "insensitive" } },
          { lensProduct: { lens_name: { contains: search, mode: "insensitive" } } },
          { lensProduct: { product_code: { contains: search, mode: "insensitive" } } }
        ];
      }

      // Status filter
      if (status) {
        where.status = status;
      }

      // ID filters
      if (lens_id) where.lens_id = lens_id;
      if (location_id) where.location_id = location_id;
      if (tray_id) where.tray_id = tray_id;
      if (vendor_id) where.vendorId = vendor_id;
      if (category_id) where.category_id = category_id;

      // Date range filter
      if (startDate || endDate) {
        where.inwardDate = {};
        if (startDate) {
          where.inwardDate.gte = new Date(startDate);
        }
        if (endDate) {
          where.inwardDate.lte = new Date(endDate);
        }
      }

      // Build orderBy
      const orderBy = {};
      orderBy[sortBy] = sortOrder;

      // Execute query with pagination
      const [inventoryItems, total] = await Promise.all([
        prisma.inventoryItem.findMany({
          where,
          skip,
          take,
          orderBy,
          include: {
            lensProduct: {
              select: {
                id: true,
                lens_name: true,
                product_code: true,
                brand: { select: { name: true } }
              }
            },
            category: { select: { id: true, name: true } },
            lensType: { select: { id: true, name: true } },
            coating: { select: { id: true, name: true } },
            dia: { select: { id: true, name: true } },
            fitting: { select: { id: true, name: true } },
            tinting: { select: { id: true, name: true } },
            location: { select: { id: true, name: true } },
            tray: { select: { id: true, name: true } },
            vendor: { select: { id: true, name: true, code: true } },
            purchaseOrder: { select: { id: true, poNumber: true } },
            saleOrder: { select: { id: true, orderNo: true } },
            createdByUser: { select: { id: true, name: true } }
          }
        }),
        prisma.inventoryItem.count({ where })
      ]);

      const totalPages = Math.ceil(total / limit);

      return {
        inventoryItems,
        pagination: {
          currentPage: page,
          totalPages,
          totalItems: total,
          itemsPerPage: limit,
          hasNextPage: page < totalPages,
          hasPreviousPage: page > 1
        }
      };
    } catch (error) {
      console.error("Error fetching inventory items:", error);
      throw new APIError(
        error.message || "Failed to fetch inventory items",
        500,
        "FETCH_INVENTORY_ITEMS_ERROR"
      );
    }
  }

  /**
   * Get purchase order receipts that still have pending inward quantity.
   * This powers the inventory-side inward queue.
   */
  async getInventoryInwardQueue(queryParams) {
    try {
      const {
        page = 1,
        limit = 10,
        search = '',
        godownType = 'STOCK',
      } = queryParams;

      const gt = String(godownType || 'STOCK').trim().toUpperCase();

      // Scope by godown using SO procurement + PO lens type so STOCK lenses
      // (e.g. 978567) never appear under Rx Godown even if linked to an RX SO.
      let purchaseOrderWhere;
      if (gt === 'RX') {
        purchaseOrderWhere = {
          deleteStatus: false,
          saleOrder: { procurementType: 'RX' },
          NOT: {
            lensType: { name: { equals: 'STOCK', mode: 'insensitive' } },
          },
        };
      } else {
        // Stock Godown: unlinked / STOCK SOs, plus STOCK lens-type POs (even if SO is RX)
        purchaseOrderWhere = {
          deleteStatus: false,
          AND: [
            {
              OR: [
                { saleOrderId: null },
                { saleOrder: { procurementType: 'STOCK' } },
                { lensType: { name: { equals: 'STOCK', mode: 'insensitive' } } },
              ],
            },
            {
              NOT: {
                lensType: { name: { equals: 'RX', mode: 'insensitive' } },
              },
            },
          ],
        };
      }

      const receipts = await prisma.purchaseOrderReceipt.findMany({
        where: {
          deleteStatus: false,
          purchaseOrder: purchaseOrderWhere,
        },
        include: {
          purchaseOrder: {
            select: {
              id: true,
              poNumber: true,
              orderType: true,
              vendor: {
                select: {
                  id: true,
                  name: true,
                  code: true,
                },
              },
              lensProduct: {
                select: {
                  id: true,
                  lens_name: true,
                  product_code: true,
                },
              },
              lensType: {
                select: {
                  id: true,
                  name: true,
                },
              },
            },
          },
          createdByUser: {
            select: {
              id: true,
              name: true,
            },
          },
        },
        orderBy: {
          createdAt: 'desc',
        },
      });

      const normalizedSearch = search.trim().toLowerCase();
      const queueItems = receipts
        .map((receipt) => {
          const totalReceivedQty = parseFloat(receipt.totalReceivedQty || 0);
          const inwardedQty = parseFloat(receipt.inwardedQty || 0);
          const pendingQty = Math.max(0, totalReceivedQty - inwardedQty);

          return {
            id: receipt.id,
            receiptId: receipt.id,
            receiptNumber: receipt.receiptNumber,
            purchaseOrderId: receipt.purchaseOrderId,
            poNumber: receipt.purchaseOrder?.poNumber || '-',
            orderType: receipt.purchaseOrder?.orderType || 'Single',
            vendor: receipt.purchaseOrder?.vendor || null,
            lensProduct: receipt.purchaseOrder?.lensProduct || null,
            lensType: receipt.purchaseOrder?.lensType || null,
            receivedDate: receipt.receivedDate,
            actualDeliveryDate: receipt.actualDeliveryDate,
            createdAt: receipt.createdAt,
            supplierInvoiceNo: receipt.supplierInvoiceNo,
            totalReceivedQty,
            inwardedQty,
            pendingQty,
            status: receipt.status,
            createdByUser: receipt.createdByUser || null,
          };
        })
        .filter((item) => item.pendingQty > 0)
        .filter((item) => {
          if (!normalizedSearch) return true;

          return [
            item.receiptNumber,
            item.poNumber,
            item.vendor?.name,
            item.vendor?.code,
            item.lensProduct?.lens_name,
            item.lensProduct?.product_code,
            item.supplierInvoiceNo,
          ]
            .filter(Boolean)
            .some((value) => value.toLowerCase().includes(normalizedSearch));
        });

      // QC returns (Reject → Inventory) pending Dispose or Reuse.
      // Scope by SO procurementType only — do not OR with location godownType.
      const qcReturnWhere = {
        status: 'PENDING',
        ...(gt === 'RX' || gt === 'STOCK'
          ? { saleOrder: { procurementType: gt } }
          : {}),
      };

      const qcReturns = await prisma.inventoryQcReturn.findMany({
        where: qcReturnWhere,
        include: {
          saleOrder: {
            select: {
              id: true,
              orderNo: true,
              customerRefNo: true,
              procurementType: true,
              rightSpherical: true,
              rightCylindrical: true,
              leftSpherical: true,
              leftCylindrical: true,
              customer: { select: { id: true, name: true, code: true } },
            },
          },
          inventoryItem: {
            include: {
              lensProduct: {
                select: { id: true, lens_name: true, product_code: true },
              },
              coating: { select: { id: true, name: true } },
              location: { select: { id: true, name: true, godownType: true } },
              tray: { select: { id: true, name: true } },
            },
          },
          createdByUser: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: 'desc' },
      });

      const sourceLabel = (status) => {
        switch (status) {
          case 'PRE_QC_REJECTED':
            return 'Return from Pre-QC';
          case 'POST_QC_REJECTED':
            return 'Return from Post-QC';
          case 'PRE_QC_SCRAPPED':
            return 'Scrap — Pre-QC';
          case 'POST_QC_SCRAPPED':
            return 'Scrap — Post-QC';
          default:
            return status || 'QC Return';
        }
      };

      // One lens per QC return row — never join R·L on a single record.
      const eyeSideLabel = (side, item, saleOrder) => {
        const resolved =
          side === 'RIGHT' || side === 'LEFT'
            ? side
            : item?.issuedEye === 'RIGHT' || item?.issuedEye === 'LEFT'
              ? item.issuedEye
              : null;

        if (resolved === 'RIGHT') {
          const sph =
            item?.rightSpherical ?? saleOrder?.rightSpherical ?? '0';
          const cyl =
            item?.rightCylindrical ?? saleOrder?.rightCylindrical ?? '0';
          return `R ${sph || '0'}/${cyl || '0'}`;
        }
        if (resolved === 'LEFT') {
          const sph = item?.leftSpherical ?? saleOrder?.leftSpherical ?? '0';
          const cyl =
            item?.leftCylindrical ?? saleOrder?.leftCylindrical ?? '0';
          return `L ${sph || '0'}/${cyl || '0'}`;
        }
        return '—';
      };

      // Legacy PENDING returns may lack eyeSide; assign distinct sides per SO
      // so dual-reject rows don't both render "R · L".
      const legacySidePoolBySo = new Map();
      const resolveDisplayEyeSide = (r) => {
        if (r.eyeSide === 'RIGHT' || r.eyeSide === 'LEFT') return r.eyeSide;
        if (
          r.inventoryItem?.issuedEye === 'RIGHT' ||
          r.inventoryItem?.issuedEye === 'LEFT'
        ) {
          return r.inventoryItem.issuedEye;
        }
        const item = r.inventoryItem;
        if (item?.rightEye && !item?.leftEye) return 'RIGHT';
        if (item?.leftEye && !item?.rightEye) return 'LEFT';

        const key = r.saleOrderId;
        if (!legacySidePoolBySo.has(key)) {
          legacySidePoolBySo.set(key, ['RIGHT', 'LEFT']);
        }
        const pool = legacySidePoolBySo.get(key);
        return pool.length > 0 ? pool.shift() : null;
      };

      const returnQueueItems = qcReturns
        .map((r) => {
          const item = r.inventoryItem;
          const displayEyeSide = resolveDisplayEyeSide(r);
          return {
            id: `qcr-${r.id}`,
            queueType: 'QC_RETURN',
            qcReturnId: r.id,
            receiptId: null,
            receiptNumber: r.saleOrder?.orderNo || `SO-${r.saleOrderId}`,
            purchaseOrderId: null,
            poNumber: r.saleOrder?.customerRefNo || '—',
            orderType: 'QC_RETURN',
            vendor: r.saleOrder?.customer
              ? {
                  id: r.saleOrder.customer.id,
                  name: r.saleOrder.customer.name,
                  code: r.saleOrder.customer.code,
                }
              : null,
            lensProduct: item?.lensProduct || null,
            lensType: null,
            coating: item?.coating || null,
            location: item?.location || null,
            tray: item?.tray || null,
            eyeSide: displayEyeSide,
            eyeSummary: eyeSideLabel(displayEyeSide, item, r.saleOrder),
            isReused: Boolean(item?.isReused),
            receivedDate: r.createdAt,
            actualDeliveryDate: null,
            createdAt: r.createdAt,
            supplierInvoiceNo: null,
            totalReceivedQty: 1,
            inwardedQty: 0,
            pendingQty: 1,
            status: 'PENDING_RETURN',
            sourceStatus: r.sourceStatus,
            sourceLabel: sourceLabel(r.sourceStatus),
            rejectRemark: r.rejectRemark || '',
            saleOrderId: r.saleOrderId,
            inventoryItemId: r.inventoryItemId,
            createdByUser: r.createdByUser || null,
          };
        })
        .filter((item) => {
          if (!normalizedSearch) return true;
          return [
            item.receiptNumber,
            item.poNumber,
            item.vendor?.name,
            item.vendor?.code,
            item.lensProduct?.lens_name,
            item.lensProduct?.product_code,
            item.rejectRemark,
            item.sourceLabel,
            item.eyeSummary,
          ]
            .filter(Boolean)
            .some((value) => String(value).toLowerCase().includes(normalizedSearch));
        });

      // Tag PO rows for the UI
      const poQueueItems = queueItems.map((item) => ({
        ...item,
        queueType: 'PO_RECEIPT',
        sourceLabel: null,
        rejectRemark: null,
        qcReturnId: null,
      }));

      const merged = [...returnQueueItems, ...poQueueItems].sort(
        (a, b) => new Date(b.createdAt) - new Date(a.createdAt)
      );

      const total = merged.length;
      const totalPages = Math.max(1, Math.ceil(total / limit));
      const skip = (page - 1) * limit;
      const paginatedItems = merged.slice(skip, skip + limit);

      return {
        queueItems: paginatedItems,
        pagination: {
          currentPage: page,
          totalPages,
          totalItems: total,
          itemsPerPage: limit,
          hasNextPage: page < totalPages,
          hasPreviousPage: page > 1,
        },
      };
    } catch (error) {
      console.error('Error fetching inventory inward queue:', error);
      throw new APIError(
        error.message || 'Failed to fetch inventory inward queue',
        500,
        'FETCH_INVENTORY_INWARD_QUEUE_ERROR'
      );
    }
  }

  /**
   * Dispose or Reuse a QC-returned lens from Inward Queue.
   * @param {number} qcReturnId
   * @param {'REUSE'|'DISPOSE'} disposition
   * @param {string} [remark]
   * @param {number} userId
   * @param {{ locationId?: number, trayId?: number }} [options]
   */
  async dispositionQcReturn(qcReturnId, disposition, remark, userId, options = {}) {
    const action = String(disposition || '').toUpperCase();
    if (action !== 'REUSE' && action !== 'DISPOSE') {
      throw new APIError('disposition must be REUSE or DISPOSE', 400, 'INVALID_DISPOSITION');
    }

    const locationId =
      options.locationId != null ? parseInt(options.locationId, 10) : null;
    const trayId = options.trayId != null ? parseInt(options.trayId, 10) : null;

    if (action === 'REUSE') {
      if (!locationId || Number.isNaN(locationId)) {
        throw new APIError('locationId is required for Reuse', 400, 'LOCATION_REQUIRED');
      }
      if (!trayId || Number.isNaN(trayId)) {
        throw new APIError('trayId is required for Reuse', 400, 'TRAY_REQUIRED');
      }
    }

    try {
      return await prisma.$transaction(async (tx) => {
        const row = await tx.inventoryQcReturn.findUnique({
          where: { id: qcReturnId },
          include: { inventoryItem: true },
        });
        if (!row) {
          throw new APIError('QC return not found', 404, 'QC_RETURN_NOT_FOUND');
        }
        if (row.status !== 'PENDING') {
          throw new APIError('This return was already processed', 400, 'QC_RETURN_ALREADY_DONE');
        }

        const item = row.inventoryItem;
        if (item && !item.deleteStatus) {
          // Reserved rows have quantity ~0; reuse must restore a sellable unit qty.
          const qty = Math.max(1, item.quantity || 1);
          if (action === 'REUSE') {
            const location = await tx.locationMaster.findFirst({
              where: { id: locationId, deleteStatus: false },
            });
            if (!location) {
              throw new APIError('Location not found', 404, 'LOCATION_NOT_FOUND');
            }
            const tray = await tx.trayMaster.findFirst({
              where: {
                id: trayId,
                location_id: locationId,
                deleteStatus: false,
              },
            });
            if (!tray) {
              throw new APIError(
                'Tray not found for the selected location',
                400,
                'TRAY_NOT_FOUND'
              );
            }

            const locationChanged =
              item.location_id !== locationId || item.tray_id !== trayId;

            // Restore available at the item's current (pre-move) stock bucket
            await this.updateInventoryStock(item, qty, 'MAKE_AVAILABLE', tx);

            if (locationChanged) {
              await this.updateInventoryStock(item, qty, 'SUBTRACT', tx);
              await this.updateInventoryStock(
                { ...item, location_id: locationId, tray_id: trayId },
                qty,
                'ADD',
                tx
              );
            }

            // Canonicalize to single-eye optical identity so Stock Summary
            // buckets by the returned eye (not the preferred-right coalesce).
            const resolvedEye = (() => {
              const side = String(row.eyeSide || item.issuedEye || '')
                .trim()
                .toUpperCase();
              return side === 'RIGHT' || side === 'LEFT' ? side : null;
            })();
            const opticalCanonicalize = {};
            if (resolvedEye === 'RIGHT') {
              // Prefer right powers; if empty (symmetric cross-match gap), copy left → right.
              opticalCanonicalize.rightEye = true;
              opticalCanonicalize.leftEye = false;
              opticalCanonicalize.rightSpherical = pickEyePower(item.rightSpherical, item.leftSpherical);
              opticalCanonicalize.rightCylindrical = pickEyePower(item.rightCylindrical, item.leftCylindrical);
              opticalCanonicalize.rightAdd = pickEyePower(item.rightAdd, item.leftAdd);
              opticalCanonicalize.leftSpherical = null;
              opticalCanonicalize.leftCylindrical = null;
              opticalCanonicalize.leftAdd = null;
            } else if (resolvedEye === 'LEFT') {
              // Prefer left powers; FIFO left cross-match often stores power on right* only —
              // copy right → left when left optical fields are empty, then clear right.
              opticalCanonicalize.leftEye = true;
              opticalCanonicalize.rightEye = false;
              opticalCanonicalize.leftSpherical = pickEyePower(item.leftSpherical, item.rightSpherical);
              opticalCanonicalize.leftCylindrical = pickEyePower(item.leftCylindrical, item.rightCylindrical);
              opticalCanonicalize.leftAdd = pickEyePower(item.leftAdd, item.rightAdd);
              opticalCanonicalize.rightSpherical = null;
              opticalCanonicalize.rightCylindrical = null;
              opticalCanonicalize.rightAdd = null;
            }

            const updatedItem = await tx.inventoryItem.update({
              where: { id: item.id },
              data: {
                status: 'AVAILABLE',
                quantity: qty,
                saleOrderId: null,
                reservedDate: null,
                issuedEye: null,
                location_id: locationId,
                tray_id: trayId,
                isReused: true,
                ...opticalCanonicalize,
                notes: [
                  item.notes,
                  remark ? `Reuse note: ${remark}` : null,
                  'Returned to stock (Reuse)',
                ]
                  .filter(Boolean)
                  .join(' | '),
                updatedBy: userId ?? null,
              },
            });

            // Record reusable return-to-stock as an OPEN INWARD_DIRECT source (not ADJUSTMENT)
            const transactionNo = await this.generateTransactionNumber(tx);
            await tx.inventoryTransaction.create({
              data: {
                transactionNo,
                type: 'INWARD_DIRECT',
                inventoryItemId: updatedItem.id,
                quantity: qty,
                balanceAfter: qty,
                unitPrice: item.costPrice ?? null,
                totalValue:
                  item.costPrice != null ? qty * item.costPrice : null,
                toLocationId: locationId,
                toTrayId: trayId,
                fromLocationId: item.location_id ?? null,
                fromTrayId: item.tray_id ?? null,
                saleOrderId: row.saleOrderId ?? null,
                reason: remark
                  ? `QC reuse return to stock: ${remark}`
                  : 'QC reuse return to stock',
                createdBy: userId ?? null,
                ...sourceLedgerFields(qty),
              },
            });
          } else {
            await tx.inventoryItem.update({
              where: { id: item.id },
              data: {
                status: 'DAMAGED',
                saleOrderId: null,
                reservedDate: null,
                notes: [
                  item.notes,
                  remark ? `Dispose note: ${remark}` : null,
                  'Disposed after QC return',
                ]
                  .filter(Boolean)
                  .join(' | '),
                updatedBy: userId ?? null,
              },
            });
            await this.updateInventoryStock(item, qty, 'WRITE_OFF_HOLD', tx);

            const disposeUnits = Math.max(1, Math.round(qty));
            const disposePicks = await pickOpenSourceUnits(
              tx,
              item.id,
              disposeUnits,
              null,
              { required: false }
            );
            let runningBalance = qty;
            for (let i = 0; i < disposeUnits; i += 1) {
              const source = disposePicks[i] || null;
              if (source) await decrementSourceUnit(tx, source);
              const unitPrice = source?.unitPrice ?? item.costPrice ?? null;
              runningBalance = Math.max(0, runningBalance - 1);
              const transactionNo = await this.generateTransactionNumber(tx);
              await tx.inventoryTransaction.create({
                data: {
                  transactionNo,
                  type: 'DAMAGE',
                  inventoryItemId: item.id,
                  quantity: -1,
                  balanceAfter: runningBalance,
                  unitPrice,
                  totalValue: unitPrice != null ? unitPrice : null,
                  fromLocationId: item.location_id ?? null,
                  fromTrayId: item.tray_id ?? null,
                  saleOrderId: row.saleOrderId ?? null,
                  parentTransactionId: source?.id ?? null,
                  reason: remark
                    ? `QC return disposed: ${remark}`
                    : 'QC return disposed',
                  createdBy: userId ?? null,
                  ...nonSourceLedgerFields(),
                },
              });
            }
          }
        }

        return tx.inventoryQcReturn.update({
          where: { id: qcReturnId },
          data: {
            status: action === 'REUSE' ? 'REUSED' : 'DISPOSED',
            dispositionRemark: remark || null,
            disposedAt: new Date(),
            disposedBy: userId ?? null,
          },
          include: {
            saleOrder: { select: { id: true, orderNo: true } },
            inventoryItem: {
              select: {
                id: true,
                status: true,
                serialNo: true,
                isReused: true,
                location_id: true,
                tray_id: true,
              },
            },
          },
        });
      });
    } catch (error) {
      if (error instanceof APIError) throw error;
      console.error('Error disposing QC return:', error);
      throw new APIError(
        error.message || 'Failed to process QC return',
        500,
        'QC_RETURN_DISPOSITION_ERROR'
      );
    }
  }

  /**
   * Get inventory item by ID
   * @param {number} id - Inventory item ID
   * @returns {Promise<Object>} Inventory item details
   */
  async getInventoryItemById(id) {
    try {
      const inventoryItem = await prisma.inventoryItem.findFirst({
        where: { id, deleteStatus: false },
        include: {
          lensProduct: {
            include: {
              brand: true,
              category: true,
              material: true,
              type: true
            }
          },
          category: true,
          lensType: true,
          coating: true,
          dia: true,
          fitting: true,
          tinting: true,
          location: true,
          tray: true,
          vendor: true,
          purchaseOrder: true,
          saleOrder: true,
          createdByUser: { select: { id: true, name: true } },
          updatedByUser: { select: { id: true, name: true } },
          transactions: {
            orderBy: { createdAt: 'desc' },
            include: {
              createdByUser: { select: { name: true } }
            }
          }
        }
      });

      if (!inventoryItem) {
        throw new APIError("Inventory item not found", 404, "INVENTORY_ITEM_NOT_FOUND");
      }

      return inventoryItem;
    } catch (error) {
      if (error instanceof APIError) throw error;
      console.error("Error fetching inventory item:", error);
      throw new APIError(
        error.message || "Failed to fetch inventory item",
        500,
        "FETCH_INVENTORY_ITEM_ERROR"
      );
    }
  }

  /**
   * Update inventory item
   * @param {number} id - Inventory item ID
   * @param {Object} updateData - Update data
   * @returns {Promise<Object>} Updated inventory item
   */
  async updateInventoryItem(id, updateData) {
    try {
      // Check if inventory item exists
      const existingItem = await prisma.inventoryItem.findFirst({
        where: { id, deleteStatus: false }
      });

      if (!existingItem) {
        throw new APIError("Inventory item not found", 404, "INVENTORY_ITEM_NOT_FOUND");
      }

      // Update inventory item
      const inventoryItem = await prisma.inventoryItem.update({
        where: { id },
        data: {
          ...updateData,
          updatedAt: new Date()
        },
        include: {
          lensProduct: { select: { id: true, lens_name: true, product_code: true } },
          category: { select: { id: true, name: true } },
          location: { select: { id: true, name: true } },
          tray: { select: { id: true, name: true } }
        }
      });

      return inventoryItem;
    } catch (error) {
      if (error instanceof APIError) throw error;
      console.error("Error updating inventory item:", error);
      throw new APIError(
        error.message || "Failed to update inventory item",
        500,
        "UPDATE_INVENTORY_ITEM_ERROR"
      );
    }
  }

  /**
   * Get inventory transactions
   * @param {Object} queryParams - Query parameters
   * @returns {Promise<Object>} Paginated inventory transactions
   */
  async getInventoryTransactions(queryParams) {
    try {
      const {
        page = 1,
        limit = 10,
        search = "",
        type,
        inventoryItemId,
        startDate,
        endDate,
        sortBy = "createdAt",
        sortOrder = "desc",
        godownType,
      } = queryParams;

      const skip = (page - 1) * limit;
      const take = limit;

      // Build where clause
      const where = {};

      // Search filter
      if (search) {
        where.OR = [
          { transactionNo: { contains: search, mode: "insensitive" } },
          { reason: { contains: search, mode: "insensitive" } },
          { notes: { contains: search, mode: "insensitive" } },
          { batchNo: { contains: search, mode: "insensitive" } },
          { saleOrder: { is: { orderNo: { contains: search, mode: "insensitive" } } } },
          { purchaseOrder: { is: { poNumber: { contains: search, mode: "insensitive" } } } },
          { purchaseOrder: { is: { saleOrder: { is: { orderNo: { contains: search, mode: "insensitive" } } } } } },
          { inventoryItem: { is: { purchaseOrder: { is: { poNumber: { contains: search, mode: "insensitive" } } } } } },
          { inventoryItem: { is: { purchaseOrder: { is: { saleOrder: { is: { orderNo: { contains: search, mode: "insensitive" } } } } } } } },
          { parentTransaction: { is: { purchaseOrder: { is: { poNumber: { contains: search, mode: "insensitive" } } } } } },
        ];
      }

      // Filters
      if (type) where.type = type;
      if (inventoryItemId) where.inventoryItemId = inventoryItemId;

      // Scope to godown: matching location AND never opposite lens type
      const txnGodown = transactionGodownWhere(godownType);
      if (Object.keys(txnGodown).length) {
        where.AND = [...(where.AND || []), ...(txnGodown.AND || [])];
      }

      // Date range filter
      if (startDate || endDate) {
        where.transactionDate = {};
        if (startDate) {
          where.transactionDate.gte = new Date(startDate);
        }
        if (endDate) {
          const end = new Date(endDate);
          end.setHours(23, 59, 59, 999);
          where.transactionDate.lte = end;
        }
      }

      // Build orderBy
      const orderBy = {};
      orderBy[sortBy] = sortOrder;

      // Execute query
      const [transactions, total] = await Promise.all([
        prisma.inventoryTransaction.findMany({
          where,
          skip,
          take,
          orderBy,
          include: {
            inventoryItem: {
              select: {
                id: true,
                batchNo: true,
                serialNo: true,
                lensProduct: { select: { lens_name: true, product_code: true } },
                purchaseOrder: {
                  select: {
                    id: true,
                    poNumber: true,
                    saleOrder: { select: { id: true, orderNo: true } }
                  }
                }
              }
            },
            fromLocation: { select: { id: true, name: true } },
            toLocation: { select: { id: true, name: true } },
            fromTray: { select: { id: true, name: true } },
            toTray: { select: { id: true, name: true } },
            purchaseOrder: {
              select: {
                id: true,
                poNumber: true,
                saleOrder: { select: { id: true, orderNo: true } }
              }
            },
            saleOrder: { select: { id: true, orderNo: true } },
            parentTransaction: {
              select: {
                id: true,
                purchaseOrder: {
                  select: {
                    id: true,
                    poNumber: true,
                    saleOrder: { select: { id: true, orderNo: true } }
                  }
                }
              }
            },
            vendor: { select: { id: true, name: true } },
            createdByUser: { select: { id: true, name: true } }
          }
        }),
        prisma.inventoryTransaction.count({ where })
      ]);

      const totalPages = Math.ceil(total / limit);

      return {
        transactions,
        pagination: {
          currentPage: page,
          totalPages,
          totalItems: total,
          itemsPerPage: limit,
          hasNextPage: page < totalPages,
          hasPreviousPage: page > 1
        }
      };
    } catch (error) {
      console.error("Error fetching inventory transactions:", error);
      throw new APIError(
        error.message || "Failed to fetch inventory transactions",
        500,
        "FETCH_INVENTORY_TRANSACTIONS_ERROR"
      );
    }
  }

  /**
   * Create inventory transaction (for stock movements)
   * @param {Object} transactionData - Transaction data
   * @returns {Promise<Object|Object[]>} Created transaction(s)
   */
  async createInventoryTransaction(transactionData) {
    try {
      if (transactionData.type === 'ADJUSTMENT') {
        throw new APIError(
          'ADJUSTMENT is no longer allowed; use INWARD_DIRECT, TRANSFER, or DAMAGE',
          400,
          'ADJUSTMENT_NOT_ALLOWED'
        );
      }

      return await prisma.$transaction(async (tx) => {
        const inventoryItem = await tx.inventoryItem.findUnique({
          where: { id: transactionData.inventoryItemId }
        });

        if (!inventoryItem) {
          throw new APIError("Inventory item not found", 404, "INVENTORY_ITEM_NOT_FOUND");
        }

        const consumingTypes = ['OUTWARD_SALE', 'OUTWARD_RETURN', 'DAMAGE', 'TRANSFER'];
        if (consumingTypes.includes(transactionData.type)) {
          return this._createConsumingUnitTransactions(tx, inventoryItem, transactionData);
        }

        const signedQty = transactionData.quantity;
        const currentBalance = inventoryItem.quantity;
        const newBalance = currentBalance + signedQty;

        if (newBalance < 0) {
          throw new APIError("Insufficient stock available", 400, "INSUFFICIENT_STOCK");
        }

        let unitPrice = transactionData.unitPrice ?? null;
        if (transactionData.type === 'INWARD_PO') {
          unitPrice = await resolveBilledPoUnitPrice(
            tx,
            transactionData.purchaseOrderId || inventoryItem.purchaseOrderId,
            Math.abs(signedQty)
          );
        } else if (transactionData.type === 'INWARD_DIRECT' && unitPrice == null) {
          unitPrice = inventoryItem.costPrice ?? null;
        }

        const isSourceType = transactionData.type === 'INWARD_PO' || transactionData.type === 'INWARD_DIRECT';
        const transactionNo = await this.generateTransactionNumber(tx);
        const transaction = await tx.inventoryTransaction.create({
          data: {
            type: transactionData.type,
            inventoryItemId: transactionData.inventoryItemId,
            quantity: signedQty,
            unitPrice,
            fromLocationId: transactionData.fromLocationId ?? null,
            fromTrayId: transactionData.fromTrayId ?? null,
            toLocationId: transactionData.toLocationId ?? null,
            toTrayId: transactionData.toTrayId ?? null,
            purchaseOrderId: transactionData.purchaseOrderId ?? null,
            saleOrderId: transactionData.saleOrderId ?? null,
            vendorId: transactionData.vendorId ?? null,
            reason: transactionData.reason ?? null,
            notes: transactionData.notes ?? null,
            batchNo: transactionData.batchNo ?? null,
            transactionDate: transactionData.transactionDate || new Date(),
            createdBy: transactionData.createdBy,
            transactionNo,
            balanceAfter: newBalance,
            totalValue: unitPrice != null ? Math.abs(signedQty) * unitPrice : null,
            ...(isSourceType ? sourceLedgerFields(Math.abs(signedQty)) : nonSourceLedgerFields()),
          }
        });

        await tx.inventoryItem.update({
          where: { id: transactionData.inventoryItemId },
          data: {
            quantity: newBalance,
            updatedAt: new Date(),
            updatedBy: transactionData.createdBy
          }
        });

        await this.updateInventoryStock(
          inventoryItem,
          signedQty,
          signedQty > 0 ? 'ADD' : 'SUBTRACT',
          tx
        );

        return transaction;
      });
    } catch (error) {
      if (error instanceof APIError) throw error;
      console.error("Error creating inventory transaction:", error);
      throw new APIError(
        error.message || "Failed to create inventory transaction",
        500,
        "CREATE_INVENTORY_TRANSACTION_ERROR"
      );
    }
  }

  async _createConsumingUnitTransactions(tx, inventoryItem, transactionData) {
    const units = Math.max(1, Math.round(Math.abs(transactionData.quantity)));
    if (transactionData.type === 'TRANSFER') {
      if (units > inventoryItem.quantity) {
        throw new APIError(
          `Transfer quantity (${units}) cannot exceed available quantity (${inventoryItem.quantity})`,
          400,
          "INSUFFICIENT_STOCK"
        );
      }
    } else {
      const newBalance = inventoryItem.quantity - units;
      if (newBalance < 0) {
        throw new APIError("Insufficient stock available", 400, "INSUFFICIENT_STOCK");
      }
    }

    const picks = await pickOpenSourceUnits(
      tx,
      inventoryItem.id,
      units,
      transactionData.parentTransactionId,
      { required: true }
    );

    if (transactionData.type === 'TRANSFER') {
      const isFullTransfer = Math.abs(units - inventoryItem.quantity) < 0.001;
      let destItemId = inventoryItem.id;

      if (isFullTransfer) {
        await tx.inventoryItem.update({
          where: { id: inventoryItem.id },
          data: {
            location_id: transactionData.toLocationId,
            tray_id: transactionData.toTrayId,
            updatedAt: new Date(),
            updatedBy: transactionData.createdBy,
          },
        });
      } else {
        await tx.inventoryItem.update({
          where: { id: inventoryItem.id },
          data: {
            quantity: inventoryItem.quantity - units,
            updatedAt: new Date(),
            updatedBy: transactionData.createdBy,
          },
        });
        const destItem = await tx.inventoryItem.create({
          data: {
            batchNo: inventoryItem.batchNo,
            serialNo: inventoryItem.serialNo,
            lens_id: inventoryItem.lens_id,
            category_id: inventoryItem.category_id,
            Type_id: inventoryItem.Type_id,
            coating_id: inventoryItem.coating_id,
            dia_id: inventoryItem.dia_id,
            fitting_id: inventoryItem.fitting_id,
            tinting_id: inventoryItem.tinting_id,
            location_id: transactionData.toLocationId,
            tray_id: transactionData.toTrayId,
            quantity: units,
            costPrice: inventoryItem.costPrice,
            sellingPrice: inventoryItem.sellingPrice,
            rightEye: inventoryItem.rightEye,
            leftEye: inventoryItem.leftEye,
            rightSpherical: inventoryItem.rightSpherical,
            rightCylindrical: inventoryItem.rightCylindrical,
            rightAxis: inventoryItem.rightAxis,
            rightAdd: inventoryItem.rightAdd,
            leftSpherical: inventoryItem.leftSpherical,
            leftCylindrical: inventoryItem.leftCylindrical,
            leftAxis: inventoryItem.leftAxis,
            leftAdd: inventoryItem.leftAdd,
            status: inventoryItem.status,
            expiryDate: inventoryItem.expiryDate,
            manufactureDate: inventoryItem.manufactureDate,
            inwardDate: inventoryItem.inwardDate,
            purchaseOrderId: inventoryItem.purchaseOrderId,
            purchaseReceiptId: inventoryItem.purchaseReceiptId,
            vendorId: inventoryItem.vendorId,
            qualityGrade: inventoryItem.qualityGrade,
            notes: inventoryItem.notes,
            createdBy: transactionData.createdBy,
          },
        });
        destItemId = destItem.id;
      }

      const created = [];
      let sourceBalance = inventoryItem.quantity;
      for (let i = 0; i < units; i += 1) {
        const source = picks[i];
        await decrementSourceUnit(tx, source);
        sourceBalance -= 1;
        const unitPrice = source.unitPrice ?? inventoryItem.costPrice ?? null;
        const transactionNo = await this.generateTransactionNumber(tx);
        const row = await tx.inventoryTransaction.create({
          data: {
            transactionNo,
            type: 'TRANSFER',
            inventoryItemId: destItemId,
            quantity: 1,
            balanceAfter: isFullTransfer ? sourceBalance : units - i,
            unitPrice,
            totalValue: unitPrice,
            fromLocationId: transactionData.fromLocationId ?? inventoryItem.location_id,
            fromTrayId: transactionData.fromTrayId ?? inventoryItem.tray_id,
            toLocationId: transactionData.toLocationId,
            toTrayId: transactionData.toTrayId,
            purchaseOrderId: transactionData.purchaseOrderId ?? inventoryItem.purchaseOrderId,
            saleOrderId: transactionData.saleOrderId ?? null,
            vendorId: transactionData.vendorId ?? inventoryItem.vendorId,
            reason: transactionData.reason ?? null,
            notes: transactionData.notes ?? null,
            batchNo: transactionData.batchNo ?? null,
            parentTransactionId: source.id,
            createdBy: transactionData.createdBy,
            ...sourceLedgerFields(1),
          },
        });
        created.push(row);
      }

      await this.updateInventoryStock(inventoryItem, units, 'SUBTRACT', tx);
      await this.updateInventoryStock(
        { ...inventoryItem, location_id: transactionData.toLocationId, tray_id: transactionData.toTrayId },
        units,
        'ADD',
        tx
      );

      return created.length === 1 ? created[0] : created;
    }

    const signedUnit = -1;
    const created = [];
    let runningBalance = inventoryItem.quantity;
    for (let i = 0; i < units; i += 1) {
      const source = picks[i];
      await decrementSourceUnit(tx, source);
      runningBalance += signedUnit;
      const unitPrice = source.unitPrice ?? inventoryItem.costPrice ?? null;
      const transactionNo = await this.generateTransactionNumber(tx);
      const row = await tx.inventoryTransaction.create({
        data: {
          transactionNo,
          type: transactionData.type,
          inventoryItemId: inventoryItem.id,
          quantity: signedUnit,
          balanceAfter: runningBalance,
          unitPrice,
          totalValue: unitPrice != null ? Math.abs(signedUnit) * unitPrice : null,
          fromLocationId: transactionData.fromLocationId ?? inventoryItem.location_id,
          fromTrayId: transactionData.fromTrayId ?? inventoryItem.tray_id,
          toLocationId: transactionData.toLocationId ?? null,
          toTrayId: transactionData.toTrayId ?? null,
          purchaseOrderId: transactionData.purchaseOrderId ?? null,
          saleOrderId: transactionData.saleOrderId ?? null,
          vendorId: transactionData.vendorId ?? null,
          reason: transactionData.reason ?? null,
          notes: transactionData.notes ?? null,
          batchNo: transactionData.batchNo ?? null,
          parentTransactionId: source.id,
          createdBy: transactionData.createdBy,
          ...nonSourceLedgerFields(),
        },
      });
      created.push(row);
    }

    await tx.inventoryItem.update({
      where: { id: inventoryItem.id },
      data: {
        quantity: runningBalance,
        updatedAt: new Date(),
        updatedBy: transactionData.createdBy,
      },
    });

    await this.updateInventoryStock(
      inventoryItem,
      -units,
      transactionData.type === 'DAMAGE' ? 'DAMAGE' : 'SUBTRACT',
      tx
    );

    return created.length === 1 ? created[0] : created;
  }

  /**
   * Get inventory stock summary
   * @param {Object} queryParams - Query parameters
   * @returns {Promise<Object>} Stock summary
   */
  async getInventoryStock(queryParams) {
    try {
      const {
        page = 1,
        limit = 10,
        lens_id,
        location_id,
        tray_id,
        category_id,
        godownType,
      } = queryParams;

      const skip = (page - 1) * limit;
      const take = limit;

      const where = inventoryStockGodownWhere(godownType, {});
      if (lens_id) where.lens_id = lens_id;
      if (location_id) where.location_id = location_id;
      if (tray_id) where.tray_id = tray_id;
      if (category_id) where.category_id = category_id;

      const [stockItems, total] = await Promise.all([
        prisma.inventoryStock.findMany({
          where,
          skip,
          take,
          include: {
            lensProduct: {
              select: {
                id: true,
                lens_name: true,
                product_code: true,
                brand: { select: { name: true } }
              }
            },
            category: { select: { id: true, name: true } },
            lensType: { select: { id: true, name: true } },
            coating: { select: { id: true, name: true } },
            location: { select: { id: true, name: true } },
            tray: { select: { id: true, name: true } }
          }
        }),
        prisma.inventoryStock.count({ where })
      ]);

      const totalPages = Math.ceil(total / limit);

      return {
        stockItems: stockItems.map((s) => ({
          ...s,
          totalValue: (s.totalStock || 0) * (s.avgCostPrice || 0),
        })),
        pagination: {
          currentPage: page,
          totalPages,
          totalItems: total,
          itemsPerPage: limit,
          hasNextPage: page < totalPages,
          hasPreviousPage: page > 1
        }
      };
    } catch (error) {
      console.error("Error fetching inventory stock:", error);
      throw new APIError(
        error.message || "Failed to fetch inventory stock",
        500,
        "FETCH_INVENTORY_STOCK_ERROR"
      );
    }
  }

  /**
   * Reserve inventory for sale order
   * @param {number} inventoryItemId - Inventory item ID
   * @param {number} quantity - Quantity to reserve
   * @param {number} saleOrderId - Sale order ID
   * @param {number} userId - User ID
   * @param {object} [dbClient=prisma] - Prisma client or transaction handle to use.
   *   When omitted, a new internal `prisma.$transaction` is opened so the call is
   *   atomic on its own. When a caller passes its own transaction's `tx`, this
   *   function's writes participate in that outer transaction instead.
   * @returns {Promise<Object>} Updated inventory item
   */
  async reserveInventoryForSale(inventoryItemId, quantity, saleOrderId, userId, dbClient = prisma, options = {}) {
    try {
      const { issuedEye } = options;
      const runner = async (client) => {
        const inventoryItem = await client.inventoryItem.findUnique({
          where: { id: inventoryItemId }
        });

        if (!inventoryItem) {
          throw new APIError("Inventory item not found", 404, "INVENTORY_ITEM_NOT_FOUND");
        }

        if (inventoryItem.quantity < quantity) {
          throw new APIError("Insufficient stock available", 400, "INSUFFICIENT_STOCK");
        }

        if (inventoryItem.status !== 'AVAILABLE') {
          throw new APIError("Inventory item is not available for reservation", 400, "ITEM_NOT_AVAILABLE");
        }

        // Quantity-aware status flip: a row's full quantity should only be
        // marked RESERVED (with saleOrderId/reservedDate set) once it is fully
        // consumed. Partial consumption keeps the row AVAILABLE with the
        // remaining quantity decremented, so it stays visible to FIFO matching,
        // and creates SO-linked RESERVED child unit row(s).
        const remainingQty = inventoryItem.quantity - quantity;
        const fullyConsumed = remainingQty <= 0.001;
        const units = Math.max(1, Math.round(quantity));
        const sourcePicks = await pickOpenSourceUnits(
          client,
          inventoryItemId,
          units,
          null,
          { required: false }
        );

        const writeOutwardSale = async (targetItemId, source, balanceAfter) => {
          if (source) await decrementSourceUnit(client, source);
          const unitPrice = source?.unitPrice ?? inventoryItem.costPrice ?? null;
          const transactionNo = await this.generateTransactionNumber(client);
          await client.inventoryTransaction.create({
            data: {
              transactionNo,
              type: 'OUTWARD_SALE',
              inventoryItemId: targetItemId,
              quantity: -1,
              balanceAfter,
              unitPrice,
              totalValue: unitPrice != null ? unitPrice : null,
              saleOrderId,
              parentTransactionId: source?.id ?? null,
              reason: 'Reserved for sale order',
              createdBy: userId,
              ...nonSourceLedgerFields(),
            }
          });
        };

        // Full consume: flip source to RESERVED (no split child).
        if (fullyConsumed) {
          const updateData = {
            status: 'RESERVED',
            quantity: 0,
            saleOrderId,
            reservedDate: new Date(),
            updatedBy: userId,
            updatedAt: new Date()
          };
          if (issuedEye === 'RIGHT' || issuedEye === 'LEFT') {
            updateData.issuedEye = issuedEye;
          }

          const updatedItem = await client.inventoryItem.update({
            where: { id: inventoryItemId },
            data: updateData
          });

          await this.updateInventoryStock(inventoryItem, quantity, 'RESERVE', client);

          let running = inventoryItem.quantity;
          for (let i = 0; i < units; i += 1) {
            running -= 1;
            await writeOutwardSale(inventoryItemId, sourcePicks[i] || null, Math.max(0, running));
          }

          return updatedItem;
        }

        // Partial consume (remainingQty > 0.001): decrement source only; keep
        // AVAILABLE + unlinked. Create one RESERVED SO-linked child per unit.
        await client.inventoryItem.update({
          where: { id: inventoryItemId },
          data: {
            status: 'AVAILABLE',
            quantity: Math.max(0, remainingQty),
            updatedBy: userId,
            updatedAt: new Date()
          }
        });

        await this.updateInventoryStock(inventoryItem, quantity, 'RESERVE', client);

        const reservedChildren = [];
        const eyeStamp =
          issuedEye === 'RIGHT' || issuedEye === 'LEFT' ? issuedEye : null;

        for (let i = 0; i < units; i += 1) {
          const child = await client.inventoryItem.create({
            data: {
              batchNo: inventoryItem.batchNo,
              serialNo: inventoryItem.serialNo,
              lens_id: inventoryItem.lens_id,
              category_id: inventoryItem.category_id,
              Type_id: inventoryItem.Type_id,
              coating_id: inventoryItem.coating_id,
              dia_id: inventoryItem.dia_id,
              fitting_id: inventoryItem.fitting_id,
              tinting_id: inventoryItem.tinting_id,
              location_id: inventoryItem.location_id,
              tray_id: inventoryItem.tray_id,
              quantity: 0,
              costPrice: inventoryItem.costPrice,
              sellingPrice: inventoryItem.sellingPrice,
              rightEye: inventoryItem.rightEye,
              leftEye: inventoryItem.leftEye,
              rightSpherical: inventoryItem.rightSpherical,
              rightCylindrical: inventoryItem.rightCylindrical,
              rightAxis: inventoryItem.rightAxis,
              rightAdd: inventoryItem.rightAdd,
              leftSpherical: inventoryItem.leftSpherical,
              leftCylindrical: inventoryItem.leftCylindrical,
              leftAxis: inventoryItem.leftAxis,
              leftAdd: inventoryItem.leftAdd,
              status: 'RESERVED',
              expiryDate: inventoryItem.expiryDate,
              manufactureDate: inventoryItem.manufactureDate,
              inwardDate: inventoryItem.inwardDate,
              purchaseOrderId: inventoryItem.purchaseOrderId,
              purchaseReceiptId: inventoryItem.purchaseReceiptId,
              vendorId: inventoryItem.vendorId,
              saleOrderId,
              reservedDate: new Date(),
              issuedEye: eyeStamp,
              qualityGrade: inventoryItem.qualityGrade,
              notes: inventoryItem.notes,
              isReused: inventoryItem.isReused,
              createdBy: userId,
              updatedBy: userId,
            }
          });

          await writeOutwardSale(child.id, sourcePicks[i] || null, 0);
          reservedChildren.push(child);
        }

        return units === 1 ? reservedChildren[0] : reservedChildren;
      };

      // If no explicit dbClient was passed, open our own transaction so this
      // call remains atomic in isolation (preserves prior default behavior).
      if (dbClient === prisma) {
        return await prisma.$transaction((tx) => runner(tx));
      }
      return await runner(dbClient);
    } catch (error) {
      if (error instanceof APIError) throw error;
      console.error("Error reserving inventory:", error);
      throw new APIError(
        error.message || "Failed to reserve inventory",
        500,
        "RESERVE_INVENTORY_ERROR"
      );
    }
  }

  /**
   * Helper: Generate transaction number
   * Format: IT-{localYear}-{MM}-{suffix}. Suffix is the next integer after the
   * highest numeric suffix already stored for that prefix (1 when none exist),
   * zero-padded to at least 3 digits. 1000 and above are written in full.
   * @param {object} [dbClient=prisma] - Prisma client or transaction handle to use.
   *   The max read runs on this client so uncommitted rows in the caller's
   *   transaction are visible. A transaction-scoped advisory lock is taken on
   *   the same client before that read so concurrent creators cannot persist
   *   the same transactionNo. The lock lasts until the caller commits or rolls back.
   */
  async generateTransactionNumber(dbClient = prisma) {
    try {
      const now = new Date();
      const year = now.getFullYear();
      const month = String(now.getMonth() + 1).padStart(2, "0");
      const prefix = `IT-${year}-${month}-`;
      const pattern = `^${prefix}([0-9]+)$`;

      // pg_advisory_xact_lock returns void, which Prisma cannot deserialize from
      // $queryRaw. $executeRaw still runs it on this transaction's connection.
      // Re-entrant for the same transaction, so a unit loop can take the next suffix.
      await dbClient.$executeRaw`
        SELECT pg_advisory_xact_lock(
          hashtext('lens.inventory.transactionNo'),
          hashtext(${prefix})
        )
      `;

      const rows = await dbClient.$queryRaw`
        SELECT MAX(
          CAST((regexp_match("transactionNo", ${pattern}))[1] AS INTEGER)
        ) AS "maxSuffix"
        FROM "InventoryTransaction"
        WHERE "transactionNo" LIKE ${`${prefix}%`}
          AND "transactionNo" ~ ${pattern}
      `;

      const maxSuffix = rows?.[0]?.maxSuffix;
      const sequence = (maxSuffix == null ? 0 : Number(maxSuffix)) + 1;
      if (!Number.isFinite(sequence) || sequence < 1) {
        throw new Error("Invalid inventory transaction sequence");
      }

      return `${prefix}${String(sequence).padStart(3, "0")}`;
    } catch (error) {
      console.error("Error generating transaction number:", error);
      throw new APIError(
        "Failed to generate transaction number",
        500,
        "GENERATE_TRANSACTION_NUMBER_ERROR"
      );
    }
  }

  /**
   * Helper: Update inventory stock summary
   * @param {object} [dbClient=prisma] - Prisma client or transaction handle to use.
   */
  async updateInventoryStock(inventoryItem, quantity, operation, dbClient = prisma) {
    try {
      const stockKey = {
        lens_id: inventoryItem.lens_id,
        category_id: inventoryItem.category_id,
        Type_id: inventoryItem.Type_id,
        coating_id: inventoryItem.coating_id,
        location_id: inventoryItem.location_id,
        tray_id: inventoryItem.tray_id
      };

      const existingStock = await dbClient.inventoryStock.findFirst({
        where: stockKey
      });

      if (!existingStock && (operation === 'RESERVE' || operation === 'UNRESERVE' || operation === 'CONSUME_RESERVED' || operation === 'RELEASE_RESERVED_HOLD' || operation === 'MAKE_AVAILABLE' || operation === 'WRITE_OFF_HOLD')) {
        // A stock bucket should already exist from the original inward —
        // do not fabricate one with reservedStock but zero totalStock.
        console.error(
          `updateInventoryStock: no existing InventoryStock bucket found for ${operation} operation`,
          stockKey
        );
        return;
      }

      // Compute updateData (used only when existingStock is present; the
      // create branch below handles the first-time bucket creation case)
      const updateData = {};
      if (existingStock) {
        if (operation === 'ADD') {
          const newQty = Math.abs(quantity);
          const priorTotal = existingStock.totalStock;
          const newAvgCost = inventoryItem.costPrice != null && priorTotal + newQty > 0
            ? ((existingStock.avgCostPrice || 0) * priorTotal + inventoryItem.costPrice * newQty) / (priorTotal + newQty)
            : existingStock.avgCostPrice;
          updateData.totalStock = priorTotal + newQty;
          updateData.availableStock = existingStock.availableStock + newQty;
          updateData.avgCostPrice = newAvgCost;
          if (inventoryItem.costPrice != null) updateData.lastCostPrice = inventoryItem.costPrice;
          if (inventoryItem.sellingPrice != null) updateData.sellingPrice = inventoryItem.sellingPrice;
          updateData.lastInwardDate = new Date();
        } else if (operation === 'SUBTRACT') {
          updateData.totalStock = Math.max(0, existingStock.totalStock - Math.abs(quantity));
          updateData.availableStock = Math.max(0, existingStock.availableStock - Math.abs(quantity));
          updateData.lastOutwardDate = new Date();
        } else if (operation === 'RESERVE') {
          updateData.availableStock = Math.max(0, existingStock.availableStock - Math.abs(quantity));
          updateData.reservedStock = existingStock.reservedStock + Math.abs(quantity);
        } else if (operation === 'UNRESERVE') {
          updateData.availableStock = existingStock.availableStock + Math.abs(quantity);
          updateData.reservedStock = Math.max(0, existingStock.reservedStock - Math.abs(quantity));
        } else if (operation === 'RELEASE_RESERVED_HOLD') {
          // QC return: leave reserved hold without making available until Reuse
          updateData.reservedStock = Math.max(0, existingStock.reservedStock - Math.abs(quantity));
        } else if (operation === 'MAKE_AVAILABLE') {
          // After RELEASE_RESERVED_HOLD — put units back into available without changing total
          updateData.availableStock = existingStock.availableStock + Math.abs(quantity);
        } else if (operation === 'WRITE_OFF_HOLD') {
          // Dispose after RELEASE_RESERVED_HOLD — write off total into damaged (available unchanged)
          updateData.totalStock = Math.max(0, existingStock.totalStock - Math.abs(quantity));
          updateData.damagedStock = existingStock.damagedStock + Math.abs(quantity);
        } else if (operation === 'CONSUME_RESERVED') {
          updateData.totalStock = Math.max(0, existingStock.totalStock - Math.abs(quantity));
          updateData.reservedStock = Math.max(0, existingStock.reservedStock - Math.abs(quantity));
          updateData.lastOutwardDate = new Date();
        } else if (operation === 'DAMAGE') {
          updateData.totalStock = Math.max(0, existingStock.totalStock - Math.abs(quantity));
          updateData.availableStock = Math.max(0, existingStock.availableStock - Math.abs(quantity));
          updateData.damagedStock = existingStock.damagedStock + Math.abs(quantity);
        }
      }

      if (existingStock) {
        await dbClient.inventoryStock.update({
          where: { id: existingStock.id },
          data: updateData,
        });
      } else {
        await dbClient.inventoryStock.create({
          data: {
            ...stockKey,
            totalStock: operation === 'ADD' ? Math.abs(quantity) : 0,
            availableStock: operation === 'ADD' ? Math.abs(quantity) : 0,
            avgCostPrice: inventoryItem.costPrice,
            lastCostPrice: inventoryItem.costPrice,
            sellingPrice: inventoryItem.sellingPrice,
            lastInwardDate: new Date(),
          },
        });
      }
    } catch (error) {
      console.error("Error updating inventory stock:", error);
      // Don't throw error here as it's a helper function
    }
  }

  /**
   * Get dropdown data for inventory forms
   */
  async getInventoryDropdowns({ godownType } = {}) {
    try {
      const gt = normalizeGodownType(godownType);
      const locationWhere = {
        deleteStatus: false,
        activeStatus: true,
        ...(gt ? { godownType: gt } : {}),
      };
      const lensTypeWhere = {
        deleteStatus: false,
        activeStatus: true,
        ...(gt
          ? { name: { equals: gt, mode: 'insensitive' } }
          : {}),
      };
      const trayWhere = {
        deleteStatus: false,
        activeStatus: true,
        ...(gt ? { location: { godownType: gt } } : {}),
      };

      const [lensProducts, categories, lensTypes, coatings, locations, trays, vendors, inventoryItems, purchaseOrders, saleOrders] = await Promise.all([
        prisma.lensProductMaster.findMany({
          where: {
            deleteStatus: false,
            activeStatus: true,
            ...(gt
              ? { type: { name: { equals: gt, mode: 'insensitive' } } }
              : {}),
          },
          select: {
            id: true,
            lens_name: true,
            product_code: true,
            type_id: true,
            sphere_min: true,
            sphere_max: true,
            cyl_min: true,
            cyl_max: true,
            add_min: true,
            add_max: true,
            category_id: true,
            type: { select: { id: true, name: true } },
            category: { select: { id: true, name: true } },
          },
          orderBy: { lens_name: 'asc' }
        }),
        prisma.lensCategoryMaster.findMany({
          where: { deleteStatus: false, activeStatus: true },
          select: { id: true, name: true },
          orderBy: { name: 'asc' }
        }),
        prisma.lensTypeMaster.findMany({
          where: lensTypeWhere,
          select: { id: true, name: true },
          orderBy: { name: 'asc' }
        }),
        prisma.lensCoatingMaster.findMany({
          where: { deleteStatus: false, activeStatus: true },
          select: { id: true, name: true },
          orderBy: { name: 'asc' }
        }),
        prisma.locationMaster.findMany({
          where: locationWhere,
          select: { id: true, name: true, godownType: true },
          orderBy: { name: 'asc' }
        }),
        prisma.trayMaster.findMany({
          where: trayWhere,
          select: { id: true, name: true, location_id: true },
          orderBy: { name: 'asc' }
        }),
        prisma.vendor.findMany({
          where: { delete_status: false, active_status: true },
          select: { id: true, name: true, code: true },
          orderBy: { name: 'asc' }
        }),
        prisma.inventoryItem.findMany({
          where: inventoryItemGodownWhere(gt, { deleteStatus: false }),
          select: {
            id: true,
            quantity: true,
            costPrice: true,
            location_id: true,
            tray_id: true,
            status: true,
            lensProduct: {
              select: {
                id: true,
                lens_name: true,
              },
            },
            location: {
              select: {
                id: true,
                name: true,
              },
            },
          },
          orderBy: { createdAt: 'desc' },
        }),
        prisma.purchaseOrder.findMany({
          where: { deleteStatus: false },
          select: {
            id: true,
            poNumber: true,
            vendor: {
              select: {
                id: true,
                name: true,
              },
            },
          },
          orderBy: { createdAt: 'desc' },
        }),
        prisma.saleOrder.findMany({
          where: { deleteStatus: false },
          select: {
            id: true,
            orderNo: true,
            customer: {
              select: {
                id: true,
                name: true,
              },
            },
          },
          orderBy: { createdAt: 'desc' },
        })
      ]);

      return {
        lensProducts: lensProducts.map((p) => ({
          ...p,
          name: p.lens_name,
          Type_id: p.type_id,
          lensTypeName: p.type?.name || null,
          categoryName: p.category?.name || null,
        })),
        categories,
        lensTypes,
        types: lensTypes, // alias used by some inventory forms
        coatings,
        locations,
        trays,
        vendors,
        inventoryItems: inventoryItems.map((item) => ({
          ...item,
          lensProduct: item.lensProduct
            ? {
                ...item.lensProduct,
                name: item.lensProduct.lens_name,
              }
            : null,
        })),
        purchaseOrders: purchaseOrders.map((po) => ({
          ...po,
          orderNumber: po.poNumber,
        })),
        saleOrders: saleOrders.map((saleOrder) => ({
          ...saleOrder,
          orderNumber: saleOrder.orderNo,
          customer: saleOrder.customer
            ? {
                ...saleOrder.customer,
                name: saleOrder.customer.name,
              }
            : null,
        })),
      };
    } catch (error) {
      console.error("Error fetching inventory dropdowns:", error);
      throw new APIError(
        "Failed to fetch dropdown data",
        500,
        "FETCH_INVENTORY_DROPDOWNS_ERROR"
      );
    }
  }

  /**
   * Get tray occupancy information
   * @param {number} trayId - Tray ID
   * @returns {Promise<Object>} Tray occupancy data
   */
  async getTrayOccupancy(trayId) {
    try {
      const tray = await prisma.trayMaster.findUnique({
        where: { id: trayId, deleteStatus: false },
        select: { id: true, name: true, capacity: true },
      });

      if (!tray) {
        throw new APIError("Tray not found", 404, "TRAY_NOT_FOUND");
      }

      // Get current quantity in tray (excluding RX-sourced stock, so Initialize Stock
      // capacity checks are based on general/non-RX occupancy only)
      const currentQty = await prisma.inventoryItem.aggregate({
        where: { tray_id: trayId, deleteStatus: false, ...RX_SOURCE_EXCLUSION_FILTER },
        _sum: { quantity: true },
      });

      const usedQty = currentQty._sum.quantity || 0;
      const availableQty = (tray.capacity || 0) - usedQty;
      const percentUsed = tray.capacity ? (usedQty / tray.capacity) * 100 : 0;

      return {
        trayId: tray.id,
        trayName: tray.name,
        capacity: tray.capacity || 0,
        currentQty: usedQty,
        availableQty: Math.max(0, availableQty),
        percentUsed: Math.min(100, percentUsed),
      };
    } catch (error) {
      if (error instanceof APIError) throw error;
      console.error("Error getting tray occupancy:", error);
      throw new APIError(
        "Failed to get tray occupancy",
        500,
        "GET_TRAY_OCCUPANCY_ERROR"
      );
    }
  }

  /**
   * Get inventory stock with grouping support
   * @param {Object} queryParams - Query parameters including groupBy
   * @returns {Promise<Object>} Grouped or flat stock data
   */
  async getInventoryStockWithGrouping(queryParams) {
    try {
      const {
        page = 1,
        limit = 10,
        lens_id,
        location_id,
        tray_id,
        category_id,
        groupBy = null, // 'location' or 'location_tray' or null
        search = "",
        sph,
        cyl,
        add,
        godownType,
      } = queryParams;

      const skip = (page - 1) * limit;
      const take = limit;

      const isGrouped = groupBy && groupBy !== "none";

      // Shared filter builder: AND-combine godown scope, dims, search, and power
      // filters (same OR semantics as getInventoryStockPivot for sph/cyl/add).
      const buildItemWhere = ({ requireActiveLens = false } = {}) => {
        const andClauses = [...stockScopeClauses(godownType)];
        if (requireActiveLens) {
          andClauses.push({ lensProduct: { deleteStatus: false } });
        }
        if (lens_id) andClauses.push({ lens_id });
        if (location_id) andClauses.push({ location_id });
        if (tray_id) andClauses.push({ tray_id });
        if (category_id) andClauses.push({ category_id });
        andClauses.push(...buildStockPowerFilterClauses({ sph, cyl, add }));
        if (search) {
          andClauses.push({
            OR: [
              { lensProduct: { lens_name: { contains: search, mode: "insensitive" } } },
              { lensProduct: { product_code: { contains: search, mode: "insensitive" } } },
              { category: { name: { contains: search, mode: "insensitive" } } },
              { location: { name: { contains: search, mode: "insensitive" } } },
              { tray: { name: { contains: search, mode: "insensitive" } } },
            ],
          });
        }
        return {
          deleteStatus: false,
          AND: andClauses,
        };
      };

      if (!isGrouped) {
        // No grouping - return raw items directly, excluding RX-sourced stock
        const where = buildItemWhere();

        const count = await prisma.inventoryItem.count({ where });
        const items = await prisma.inventoryItem.findMany({
          where,
          skip,
          take,
          include: {
            lensProduct: {
              select: { id: true, lens_name: true, product_code: true },
            },
            category: { select: { id: true, name: true } },
            location: { select: { id: true, name: true } },
            tray: { select: { id: true, name: true } },
          },
        });

        // Expose flat sph/cyl/add (eye-aware coalesce) so list UI shows compact power text
        const data = items.map((item) => {
          const power = coalescePower(item);
          return { ...item, ...power, eye: stockEyeSide(item, item.category?.name) };
        });

        return {
          data,
          grouping: "none",
          total: count,
        };
      }

      // Grouped views ("location" | "location_tray" | "category" | "lens"): aggregate
      // live off InventoryItem (excluding RX-sourced stock) instead of the InventoryStock
      // bucket table. InventoryStock has no relation to PurchaseOrder/saleOrderId and
      // permanently mixes RX + non-RX quantities once accumulated, so it cannot be used
      // to answer "non-RX stock only" queries without touching its shared update lifecycle
      // (relied on elsewhere for FIFO picking / low-stock alerts).
      // Grain includes effective optical power (eye-aware coalesce) — same as pivot —
      // because Prisma groupBy cannot express coalesce; aggregate in memory.
      const itemWhere = buildItemWhere({ requireActiveLens: true });

      const items = await prisma.inventoryItem.findMany({
        where: itemWhere,
        select: {
          quantity: true,
          status: true,
          costPrice: true,
          inwardDate: true,
          rightEye: true,
          leftEye: true,
          rightSpherical: true,
          rightCylindrical: true,
          rightAdd: true,
          leftSpherical: true,
          leftCylindrical: true,
          leftAdd: true,
          lens_id: true,
          category_id: true,
          category: { select: { name: true } },
          Type_id: true,
          coating_id: true,
          location_id: true,
          tray_id: true,
        },
      });

      // Bucket by lens + coating + location + tray + normalized SPH/CYL/ADD + eye (Progressive only).
      // category_id / Type_id are display-only (first-seen representative), not identity.
      // availableStock = total - reserved (same semantics as InventoryStock schema comment).
      const buckets = {};
      for (const item of items) {
        const power = coalescePower(item);
        if (!matchesStockPowerFilter(power, { sph, cyl, add })) continue;
        const eye = stockEyeSide(item, item.category?.name);
        const key = [
          item.lens_id,
          item.coating_id,
          item.location_id,
          item.tray_id,
          power.sph,
          power.cyl,
          power.add,
          eye,
        ].join("|");

        if (!buckets[key]) {
          buckets[key] = {
            lens_id: item.lens_id,
            category_id: item.category_id,
            Type_id: item.Type_id,
            coating_id: item.coating_id,
            location_id: item.location_id,
            tray_id: item.tray_id,
            sph: power.sph,
            cyl: power.cyl,
            add: power.add,
            eye,
            totalStock: 0,
            reservedStock: 0,
            damagedStock: 0,
            costSum: 0,
            costCount: 0,
            lastInwardDate: null,
            lastCostPrice: null,
          };
        }

        const bucket = buckets[key];
        const qty = item.quantity || 0;
        bucket.totalStock += qty;
        if (item.status === "RESERVED") bucket.reservedStock += qty;
        if (item.status === "DAMAGED") bucket.damagedStock += qty;
        if (item.costPrice != null) {
          bucket.costSum += Number(item.costPrice);
          bucket.costCount += 1;
        }
        if (
          item.inwardDate &&
          (!bucket.lastInwardDate || item.inwardDate > bucket.lastInwardDate)
        ) {
          bucket.lastInwardDate = item.inwardDate;
          bucket.lastCostPrice = item.costPrice;
        }
      }

      const groups = Object.values(buckets);

      const sortKeyFor = {
        location: (g) => [g.location_id ?? -1],
        location_tray: (g) => [g.location_id ?? -1, g.tray_id ?? -1],
        category: (g) => [g.category_id ?? -1],
        lens: (g) => [g.lens_id ?? -1],
      };
      const sortKey = sortKeyFor[groupBy] || sortKeyFor.location;

      const sorted = [...groups].sort((a, b) => {
        const ka = sortKey(a);
        const kb = sortKey(b);
        for (let i = 0; i < ka.length; i++) {
          if (ka[i] !== kb[i]) return ka[i] - kb[i];
        }
        // Stable secondary: power then product dims
        const powerCmp =
          parseFloat(a.sph) - parseFloat(b.sph) ||
          parseFloat(a.cyl) - parseFloat(b.cyl) ||
          parseFloat(a.add) - parseFloat(b.add);
        if (powerCmp !== 0) return powerCmp;
        return (
          (a.lens_id ?? 0) - (b.lens_id ?? 0) ||
          (a.tray_id ?? 0) - (b.tray_id ?? 0)
        );
      });

      const total = sorted.length;
      const pageSlice = sorted.slice(skip, skip + take);

      const lensIds = [...new Set(pageSlice.map((g) => g.lens_id).filter(Boolean))];
      const categoryIds = [...new Set(pageSlice.map((g) => g.category_id).filter(Boolean))];
      const locationIds = [...new Set(pageSlice.map((g) => g.location_id).filter(Boolean))];
      const trayIds = [...new Set(pageSlice.map((g) => g.tray_id).filter(Boolean))];

      const [lensProducts, categories, locations, trays] = await Promise.all([
        lensIds.length
          ? prisma.lensProductMaster.findMany({ where: { id: { in: lensIds } }, select: { id: true, lens_name: true, product_code: true } })
          : [],
        categoryIds.length
          ? prisma.lensCategoryMaster.findMany({ where: { id: { in: categoryIds } }, select: { id: true, name: true } })
          : [],
        locationIds.length
          ? prisma.locationMaster.findMany({ where: { id: { in: locationIds } }, select: { id: true, name: true } })
          : [],
        trayIds.length
          ? prisma.trayMaster.findMany({ where: { id: { in: trayIds } }, select: { id: true, name: true, capacity: true } })
          : [],
      ]);

      const lensMap = Object.fromEntries(lensProducts.map((p) => [p.id, p]));
      const categoryMap = Object.fromEntries(categories.map((c) => [c.id, c]));
      const locationMap = Object.fromEntries(locations.map((l) => [l.id, l]));
      const trayMap = Object.fromEntries(trays.map((t) => [t.id, t]));

      const data = pageSlice.map((g) => {
        const totalStock = g.totalStock || 0;
        const avgCostPrice = g.costCount > 0 ? g.costSum / g.costCount : 0;
        const reservedStock = g.reservedStock || 0;
        const damagedStock = g.damagedStock || 0;
        const availableStock = Math.max(0, totalStock - reservedStock);
        return {
          lens_id: g.lens_id,
          category_id: g.category_id,
          Type_id: g.Type_id,
          coating_id: g.coating_id,
          location_id: g.location_id,
          tray_id: g.tray_id,
          sph: g.sph,
          cyl: g.cyl,
          add: g.add,
          eye: g.eye,
          totalStock,
          availableStock,
          reservedStock,
          damagedStock,
          avgCostPrice,
          lastCostPrice: g.lastCostPrice ?? avgCostPrice,
          totalValue: totalStock * avgCostPrice,
          lastInwardDate: g.lastInwardDate,
          lensProduct: g.lens_id ? lensMap[g.lens_id] || null : null,
          category: g.category_id ? categoryMap[g.category_id] || null : null,
          location: g.location_id ? locationMap[g.location_id] || null : null,
          tray: g.tray_id ? trayMap[g.tray_id] || null : null,
        };
      });

      return {
        data,
        grouping: groupBy,
        total,
      };
    } catch (error) {
      console.error("Error getting inventory stock with grouping:", error);
      throw new APIError(
        "Failed to get inventory stock",
        500,
        "GET_INVENTORY_STOCK_ERROR",
        { originalError: error.message, stack: error.stack }
      );
    }
  }

  /**
   * Build spec-level quantity map: lens_id + normalized SPH/CYL/ADD → total qty.
   * Includes AVAILABLE, RESERVED, RETURNED active non-deleted items in godown scope.
   */
  async buildSpecQtyMap(godownType) {
    const items = await prisma.inventoryItem.findMany({
      where: inventoryItemGodownWhere(godownType, {
        deleteStatus: false,
        activeStatus: true,
        status: { in: ['AVAILABLE', 'RESERVED', 'RETURNED'] },
      }),
      select: {
        lens_id: true,
        quantity: true,
        rightEye: true,
        leftEye: true,
        rightSpherical: true,
        rightCylindrical: true,
        rightAdd: true,
        leftSpherical: true,
        leftCylindrical: true,
        leftAdd: true,
      },
    });

    return specQtyMapFromItems(items);
  }

  /** Classify a spec row against threshold bounds. Returns 'low'|'out'|'over'|null */
  classifySpecAlert(specQty, minQty, maxQty) {
    const qty = Number(specQty) || 0;
    const min = Number(minQty) || 0;
    if (qty === 0) return 'out';
    if (qty > 0 && qty < min) return 'low';
    if (maxQty != null && qty > Number(maxQty)) return 'over';
    return null;
  }

  /** Compute gap for alert display */
  specAlertGap(type, specQty, minQty, maxQty) {
    const qty = Number(specQty) || 0;
    if (type === 'out') return Number(minQty) || 0;
    if (type === 'low') return (Number(minQty) || 0) - qty;
    if (type === 'over') return qty - (Number(maxQty) || 0);
    return 0;
  }

  /**
   * Get all spec alerts for a godown, optionally filtered by type and lens_id.
   * Computed-only — no InventoryAlert writes.
   */
  async getSpecAlerts({ godownType, type, page = 1, limit = 20, lens_id } = {}) {
    const gt = normalizeGodownType(godownType);
    if (!gt) {
      throw new APIError('godownType is required (STOCK or RX)', 400, 'INVALID_GODOWN');
    }

    const thresholdWhere = { godownType: gt };
    if (lens_id) thresholdWhere.lens_id = parseInt(lens_id, 10);

    const [thresholds, specQtyMap] = await Promise.all([
      prisma.inventorySpecThreshold.findMany({
        where: thresholdWhere,
        include: {
          lensProduct: {
            select: {
              id: true,
              lens_name: true,
              product_code: true,
              category_id: true,
              type_id: true,
              category: { select: { id: true, name: true } },
              type: { select: { id: true, name: true } },
            },
          },
        },
        orderBy: [{ lens_id: 'asc' }, { sph: 'asc' }, { cyl: 'asc' }, { add: 'asc' }],
      }),
      this.buildSpecQtyMap(gt),
    ]);

    const alertType = type ? String(type).toLowerCase() : null;
    const rows = [];

    for (const th of thresholds) {
      const sph = normalizePowerValue(th.sph);
      const cyl = normalizePowerValue(th.cyl);
      const add = normalizePowerValue(th.add);
      const key = `${th.lens_id}|${sph}|${cyl}|${add}`;
      const specQty = specQtyMap.get(key) || 0;
      const alertKind = this.classifySpecAlert(specQty, th.minQty, th.maxQty);
      if (!alertKind) continue;
      if (alertType && alertKind !== alertType) continue;

      rows.push({
        id: th.id,
        lens_id: th.lens_id,
        lensProduct: th.lensProduct,
        category_id: th.lensProduct?.category_id ?? null,
        Type_id: th.lensProduct?.type_id ?? null,
        categoryName: th.lensProduct?.category?.name ?? null,
        godownType: th.godownType,
        sph,
        cyl,
        add,
        specQty,
        minQty: th.minQty,
        maxQty: th.maxQty,
        type: alertKind,
        gap: this.specAlertGap(alertKind, specQty, th.minQty, th.maxQty),
      });
    }

    const total = rows.length;
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const offset = (pageNum - 1) * limitNum;
    const data = rows.slice(offset, offset + limitNum);

    return {
      data,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages: Math.ceil(total / limitNum) || 1,
      },
    };
  }

  /** Aggregate spec alert counts for dashboard KPIs */
  async getSpecAlertCounts(godownType) {
    const gt = normalizeGodownType(godownType);
    if (!gt) return { lowStockCount: 0, outOfStockCount: 0, overStockCount: 0 };

    const [thresholds, specQtyMap] = await Promise.all([
      prisma.inventorySpecThreshold.findMany({ where: { godownType: gt } }),
      this.buildSpecQtyMap(gt),
    ]);

    let lowStockCount = 0;
    let outOfStockCount = 0;
    let overStockCount = 0;

    for (const th of thresholds) {
      const sph = normalizePowerValue(th.sph);
      const cyl = normalizePowerValue(th.cyl);
      const add = normalizePowerValue(th.add);
      const key = `${th.lens_id}|${sph}|${cyl}|${add}`;
      const specQty = specQtyMap.get(key) || 0;
      const kind = this.classifySpecAlert(specQty, th.minQty, th.maxQty);
      if (kind === 'low') lowStockCount++;
      else if (kind === 'out') outOfStockCount++;
      else if (kind === 'over') overStockCount++;
    }

    return { lowStockCount, outOfStockCount, overStockCount };
  }

  /**
   * List spec thresholds for a product + godown
   */
  async listSpecThresholds({ lens_id, godownType }) {
    const gt = normalizeGodownType(godownType);
    if (!gt) throw new APIError('godownType is required', 400, 'INVALID_GODOWN');
    if (!lens_id) throw new APIError('lens_id is required', 400, 'INVALID_LENS');

    const rows = await prisma.inventorySpecThreshold.findMany({
      where: { lens_id: parseInt(lens_id, 10), godownType: gt },
      orderBy: [{ sph: 'asc' }, { cyl: 'asc' }, { add: 'asc' }],
    });

    return rows.map((r) => ({
      ...r,
      sph: normalizePowerValue(r.sph),
      cyl: normalizePowerValue(r.cyl),
      add: normalizePowerValue(r.add),
    }));
  }

  /**
   * Upsert one or bulk spec threshold rows
   */
  async upsertSpecThresholds(rows, userId) {
    if (!Array.isArray(rows) || rows.length === 0) {
      throw new APIError('At least one threshold row required', 400, 'INVALID_PAYLOAD');
    }

    const results = [];
    for (const row of rows) {
      const gt = normalizeGodownType(row.godownType);
      if (!gt) throw new APIError('Invalid godownType', 400, 'INVALID_GODOWN');
      const lensId = parseInt(row.lens_id, 10);
      if (!lensId) throw new APIError('lens_id required', 400, 'INVALID_LENS');

      const sph = normalizePowerValue(row.sph);
      const cyl = normalizePowerValue(row.cyl);
      const add = normalizePowerValue(row.add);
      const minQty = Math.max(0, parseInt(row.minQty, 10) || 0);
      const maxQty = row.maxQty != null && row.maxQty !== ''
        ? parseInt(row.maxQty, 10)
        : null;

      const saved = await prisma.inventorySpecThreshold.upsert({
        where: {
          lens_id_godownType_sph_cyl_add: {
            lens_id: lensId,
            godownType: gt,
            sph,
            cyl,
            add,
          },
        },
        create: {
          lens_id: lensId,
          godownType: gt,
          sph,
          cyl,
          add,
          minQty,
          maxQty,
        },
        update: {
          minQty,
          maxQty,
        },
      });
      results.push({
        ...saved,
        sph: normalizePowerValue(saved.sph),
        cyl: normalizePowerValue(saved.cyl),
        add: normalizePowerValue(saved.add),
      });
    }
    return results;
  }

  /** Generate power values from range with step */
  generatePowerRange(from, to, step = 0.25) {
    const values = [];
    const f = parseFloat(from);
    const t = parseFloat(to);
    const s = parseFloat(step) || 0.25;
    if (!Number.isFinite(f) || !Number.isFinite(t)) return values;
    const min = Math.min(f, t);
    const max = Math.max(f, t);
    for (let v = min; v <= max + 0.0001; v += s) {
      values.push(parseFloat(v.toFixed(2)));
    }
    return values;
  }

  /**
   * Generate cartesian spec threshold grid from power ranges
   */
  async generateSpecThresholds(params, userId) {
    const {
      lens_id,
      godownType,
      sphFrom,
      sphTo,
      cylFrom,
      cylTo,
      addFrom,
      addTo,
      step = 0.25,
      defaultMin = 0,
      defaultMax,
    } = params;

    const gt = normalizeGodownType(godownType);
    if (!gt) throw new APIError('godownType is required', 400, 'INVALID_GODOWN');
    const lensId = parseInt(lens_id, 10);
    if (!lensId) throw new APIError('lens_id is required', 400, 'INVALID_LENS');

    const product = await prisma.lensProductMaster.findUnique({
      where: { id: lensId },
      select: {
        sphere_min: true,
        sphere_max: true,
        cyl_min: true,
        cyl_max: true,
        add_min: true,
        add_max: true,
      },
    });
    if (!product) throw new APIError('Lens product not found', 404, 'LENS_NOT_FOUND');

    const validateRange = (from, to, minBound, maxBound, label) => {
      const f = parseFloat(from);
      const t = parseFloat(to);
      const hasMin = minBound != null && Number.isFinite(minBound);
      const hasMax = maxBound != null && Number.isFinite(maxBound);
      if (hasMin && f < minBound) {
        throw new APIError(`${label} from below product minimum (${minBound})`, 400, 'RANGE_ERROR');
      }
      if (hasMax && t > maxBound) {
        throw new APIError(`${label} to above product maximum (${maxBound})`, 400, 'RANGE_ERROR');
      }
    };

    validateRange(sphFrom, sphTo, product.sphere_min, product.sphere_max, 'SPH');
    validateRange(cylFrom, cylTo, product.cyl_min, product.cyl_max, 'CYL');
    if (addFrom != null && addTo != null && addFrom !== '' && addTo !== '') {
      validateRange(addFrom, addTo, product.add_min, product.add_max, 'ADD');
    }

    const sphVals = this.generatePowerRange(sphFrom, sphTo, step);
    const cylVals = this.generatePowerRange(cylFrom, cylTo, step);
    const hasAdd = addFrom != null && addTo != null && addFrom !== '' && addTo !== '';
    const addVals = hasAdd ? this.generatePowerRange(addFrom, addTo, step) : [0];

    const rows = [];
    for (const sph of sphVals) {
      for (const cyl of cylVals) {
        for (const add of addVals) {
          rows.push({
            lens_id: lensId,
            godownType: gt,
            sph: normalizePowerValue(sph),
            cyl: normalizePowerValue(cyl),
            add: normalizePowerValue(add),
            minQty: Math.max(0, parseInt(defaultMin, 10) || 0),
            maxQty: defaultMax != null && defaultMax !== ''
              ? parseInt(defaultMax, 10)
              : null,
          });
        }
      }
    }

    return this.upsertSpecThresholds(rows, userId);
  }

  /** Delete a single spec threshold by id */
  async deleteSpecThreshold(id) {
    const rowId = parseInt(id, 10);
    if (!rowId) throw new APIError('Invalid id', 400, 'INVALID_ID');
    await prisma.inventorySpecThreshold.delete({ where: { id: rowId } });
    return { deleted: true };
  }

  /** Delete all thresholds for a lens + godown */
  async deleteSpecThresholdsByLens(lens_id, godownType) {
    const gt = normalizeGodownType(godownType);
    if (!gt) throw new APIError('godownType is required', 400, 'INVALID_GODOWN');
    const lensId = parseInt(lens_id, 10);
    if (!lensId) throw new APIError('lens_id is required', 400, 'INVALID_LENS');

    const result = await prisma.inventorySpecThreshold.deleteMany({
      where: { lens_id: lensId, godownType: gt },
    });
    return { deletedCount: result.count };
  }

  /**
   * @deprecated Use getSpecAlerts for spec-level low stock
   * Get items below low stock threshold (legacy product-level)
   */
  async getItemsBelowThreshold(godownType) {
    try {
      const where = inventoryStockGodownWhere(godownType, {
        lensProduct: {
          minThresholdQty: { not: null },
        },
      });

      const lowStockItems = await prisma.inventoryStock.findMany({
        where,
        include: {
          lensProduct: {
            select: {
              id: true,
              lens_name: true,
              product_code: true,
              minThresholdQty: true,
            },
          },
          category: { select: { id: true, name: true } },
          location: { select: { id: true, name: true } },
        },
        orderBy: { totalStock: "asc" },
        take: 15, // Top 15 low stock items
      });

      // Filter items where current stock < min threshold
      return lowStockItems
        .filter(
          (item) =>
            item.totalStock <
            (item.lensProduct?.minThresholdQty || Number.MAX_VALUE)
        )
        .map((item) => ({
          ...item,
          gap: (item.lensProduct?.minThresholdQty || 0) - item.totalStock,
        }));
    } catch (error) {
      console.error("Error getting low stock items:", error);
      throw new APIError(
        "Failed to get low stock items",
        500,
        "GET_LOW_STOCK_ERROR"
      );
    }
  }

  /**
   * Get enhanced inventory dashboard with pending inwards and low stock
   * @param {Object} [options]
   * @param {'STOCK'|'RX'} [options.godownType]
   * @returns {Promise<Object>} Dashboard statistics
   */
  async getInventoryDashboardEnhanced({ godownType } = {}) {
    try {
      const gt = normalizeGodownType(godownType);

      const pendingPoWhere =
        gt === 'RX'
          ? {
              deleteStatus: false,
              saleOrder: { procurementType: 'RX' },
              NOT: {
                lensType: { name: { equals: 'STOCK', mode: 'insensitive' } },
              },
            }
          : gt === 'STOCK'
            ? {
                deleteStatus: false,
                AND: [
                  {
                    OR: [
                      { saleOrderId: null },
                      { saleOrder: { procurementType: 'STOCK' } },
                      { lensType: { name: { equals: 'STOCK', mode: 'insensitive' } } },
                    ],
                  },
                  {
                    NOT: {
                      lensType: { name: { equals: 'RX', mode: 'insensitive' } },
                    },
                  },
                ],
              }
            : { deleteStatus: false };

      const itemWhere = inventoryItemGodownWhere(gt, {
        deleteStatus: false,
        activeStatus: true,
        status: { in: ['AVAILABLE', 'RESERVED', 'RETURNED'] },
      });
      const { start: monthStart, end: monthEnd } = calendarMonthWindow();
      const txnGodown = transactionGodownWhere(gt);
      const soWhere = {
        deleteStatus: false,
        status: { in: INVENTORY_QUEUE_STATUSES },
        ...(gt ? { procurementType: gt } : {}),
      };

      const [
        productCountResult,
        specQtyMap,
        stockItems,
        alertCounts,
        pendingReceipts,
        monthTxns,
        soQueueCount,
        soQueueOldest,
      ] = await Promise.all([
        prisma.inventoryItem.groupBy({
          by: ['lens_id'],
          where: itemWhere,
        }),
        this.buildSpecQtyMap(gt),
        prisma.inventoryItem.findMany({
          where: itemWhere,
          select: DASHBOARD_STOCK_ITEM_SELECT,
        }),
        this.getSpecAlertCounts(gt),
        prisma.purchaseOrderReceipt.findMany({
          where: {
            deleteStatus: false,
            purchaseOrder: pendingPoWhere,
          },
          include: {
            purchaseOrder: {
              select: {
                id: true,
                poNumber: true,
                vendor: { select: { id: true, name: true, code: true } },
                lensProduct: { select: { id: true, lens_name: true, product_code: true } },
              },
            },
          },
          orderBy: { createdAt: 'desc' },
        }),
        prisma.inventoryTransaction.findMany({
          where: {
            transactionDate: { gte: monthStart, lte: monthEnd },
            type: { in: [...MONTH_INWARD_TYPES, ...MONTH_OUTWARD_TYPES] },
            ...txnGodown,
          },
          select: { type: true, quantity: true, totalValue: true },
        }),
        prisma.saleOrder.count({ where: soWhere }),
        prisma.saleOrder.findMany({
          where: soWhere,
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          take: DASHBOARD_FIFO_LIMIT,
          select: {
            id: true,
            orderNo: true,
            customerRefNo: true,
            status: true,
            createdAt: true,
            procurementType: true,
            customer: { select: { id: true, name: true, code: true } },
            lensProduct: { select: { id: true, lens_name: true, product_code: true } },
          },
        }),
      ]);

      const productCount = productCountResult.length;
      const totalStockUnits = sumSpecQtyMap(specQtyMap);
      const { totalValue } = aggregateStockSummaryTotals(stockItems);
      const locationCount = countDistinctNonNullIds(stockItems, "location_id");
      const trayCount = countDistinctNonNullIds(stockItems, "tray_id");

      const pendingFiltered = pendingReceipts.filter(
        (r) => (r.totalReceivedQty || 0) > (r.inwardedQty || 0)
      );
      const pendingCount = pendingFiltered.length;
      const pendingInwardsList = pendingFiltered;
      const monthAgg = aggregateMonthInOut(monthTxns);

      return {
        productCount,
        totalItems: productCount,
        totalStockUnits,
        specQty: totalStockUnits,
        totalValue,
        locationCount,
        trayCount,
        lowStockCount: alertCounts.lowStockCount,
        outOfStockCount: alertCounts.outOfStockCount,
        overStockCount: alertCounts.overStockCount,
        pendingInwardsCount: pendingCount,
        pendingInwardsList: pendingInwardsList || [],
        pendingInwardsFifo: fifoPendingInwards(pendingFiltered, DASHBOARD_FIFO_LIMIT),
        soQueueCount,
        soQueueFifo: fifoSaleOrders(soQueueOldest, DASHBOARD_FIFO_LIMIT),
        ...monthAgg,
        cycleCount: await (async () => {
          try {
            const { getCycleCountDashboardKpis } = await import("./inventoryCycleCount.service.js");
            return await getCycleCountDashboardKpis(gt);
          } catch (kpiErr) {
            console.error("Error getting cycle count dashboard KPIs:", kpiErr);
            return {
              sessionId: null,
              sessionNo: null,
              status: null,
              traysInScope: 0,
              traysCounted: 0,
              completionPct: 0,
              accuracyPct: null,
              matched: 0,
              variance: 0,
              pendingRecount: 0,
              shortage: 0,
              overage: 0,
              lineCount: 0,
            };
          }
        })(),
      };
    } catch (error) {
      console.error("Error getting inventory dashboard:", error);
      throw new APIError(
        "Failed to get dashboard data",
        500,
        "GET_DASHBOARD_ERROR"
      );
    }
  }


  /**
   * Get stock value report by date range
   * @param {Object} queryParams - Date range and grouping params
   * @returns {Promise<Object>} Stock value report data
   */
  async getStockValueReport(queryParams) {
    try {
      const {
        startDate,
        endDate,
        groupBy = "lens_id", // lens_id, category_id, location_id
        godownType,
      } = queryParams;

      const dateFilter = {};
      if (startDate) {
        dateFilter.gte = new Date(startDate);
      }
      if (endDate) {
        const end = new Date(endDate);
        end.setHours(23, 59, 59, 999);
        dateFilter.lte = end;
      }

      const txnGodown = transactionGodownWhere(godownType);

      // Get inward and outward transactions
      const transactions = await prisma.inventoryTransaction.findMany({
        where: {
          transactionDate: Object.keys(dateFilter).length > 0 ? dateFilter : undefined,
          type: { in: ["INWARD_PO", "INWARD_DIRECT", "OUTWARD_SALE", "OUTWARD_RETURN"] },
          ...txnGodown,
        },
        include: {
          inventoryItem: {
            select: {
              id: true,
              lens_id: true,
              category_id: true,
              location_id: true,
              lensProduct: {
                select: { id: true, lens_name: true, product_code: true },
              },
              category: { select: { id: true, name: true } },
              location: { select: { id: true, name: true } },
            },
          },
        },
      });

      // Group and aggregate
      const grouped = {};
      let totalInwardValue = 0;
      let totalOutwardValue = 0;

      transactions.forEach((txn) => {
        const groupKey =
          groupBy === "lens_id"
            ? txn.inventoryItem.lens_id
            : groupBy === "category_id"
              ? txn.inventoryItem.category_id
              : txn.inventoryItem.location_id;

        const label =
          groupBy === "lens_id"
            ? txn.inventoryItem.lensProduct?.lens_name || "N/A"
            : groupBy === "category_id"
              ? txn.inventoryItem.category?.name || "N/A"
              : txn.inventoryItem.location?.name || "N/A";

        if (!grouped[groupKey]) {
          grouped[groupKey] = {
            groupKey,
            label,
            inwardValue: 0,
            outwardValue: 0,
            quantity: 0,
          };
        }

        if (["INWARD_PO", "INWARD_DIRECT"].includes(txn.type)) {
          grouped[groupKey].inwardValue += txn.totalValue || 0;
          grouped[groupKey].quantity += txn.quantity || 0;
          totalInwardValue += txn.totalValue || 0;
        } else {
          grouped[groupKey].outwardValue += Math.abs(txn.totalValue || 0);
          totalOutwardValue += Math.abs(txn.totalValue || 0);
        }
      });

      // Group by date (YYYY-MM-DD) for trend — quantity-based, not value-based
      // (outward txn.quantity is stored negative, e.g. `quantity: -quantity` in
      // reserveInventoryForSale, so Math.abs() it the same way the old ₹ sum did)
      const trendMap = {};
      transactions.forEach((txn) => {
        const dateKey = txn.transactionDate
          ? txn.transactionDate.toISOString().slice(0, 10)
          : 'unknown';

        if (!trendMap[dateKey]) {
          trendMap[dateKey] = {
            date: dateKey,
            inward: 0,
            outward: 0,
          };
        }

        if (["INWARD_PO", "INWARD_DIRECT"].includes(txn.type)) {
          trendMap[dateKey].inward += txn.quantity || 0;
        } else {
          trendMap[dateKey].outward += Math.abs(txn.quantity || 0);
        }
      });

      const trend = Object.values(trendMap).sort((a, b) => a.date.localeCompare(b.date));

      const data = Object.values(grouped);

      return {
        summary: {
          totalInwardValue,
          totalOutwardValue,
          netValue: totalInwardValue - totalOutwardValue,
          startDate,
          endDate,
          groupBy,
        },
        data,
        trend,
      };
    } catch (error) {
      console.error("Error getting stock value report:", error);
      throw new APIError(
        "Failed to get stock value report",
        500,
        "GET_STOCK_VALUE_REPORT_ERROR"
      );
    }
  }

  parseBulkSelectionKey(key) {
    const parts = key.split("_");
    const sphIdx = parts.indexOf("sph");
    const cylIdx = parts.indexOf("cyl");
    const addIdx = parts.indexOf("add");
    const lastPart = parts[parts.length - 1];
    const eye = lastPart === "L" || lastPart === "R" ? lastPart : null;
    return {
      spherical: sphIdx !== -1 ? parts[sphIdx + 1] : "0",
      cylindrical: cylIdx !== -1 ? parts[cylIdx + 1] : "0",
      add: addIdx !== -1 ? parts[addIdx + 1] : null,
      eye,
    };
  }

  getBulkSelectionQty(val) {
    if (typeof val === "object" && val !== null) {
      if (val.quantity != null) return parseInt(val.quantity, 10) || 0;
      return Object.values(val).reduce((s, v) => s + (parseInt(v, 10) || 0), 0);
    }
    return parseInt(val, 10) || 0;
  }

  /**
   * Bulk inward stock from power grid (Initialize Stock)
   * Supports multi-tray splits via `rows` payload.
   */
  async bulkInwardFromGrid(payload, userId) {
    const {
      location_id,
      lens_id,
      category_id,
      Type_id,
      coating_id,
      costPrice = 0,
      defaultDia = "70",
      rows,
      lensBulkSelection,
      tray_id,
    } = payload;

    const hasGlobalLocation = !!location_id;
    const hasPerSplitLocation = rows?.every(r => r.splits?.every(sp => sp.location_id));
    if (!hasGlobalLocation && !hasPerSplitLocation) {
      throw new APIError("Location is required", 400, "LOCATION_REQUIRED");
    }
    if (!lens_id) throw new APIError("Lens product is required", 400, "LENS_REQUIRED");

    const lens = await prisma.lensProductMaster.findUnique({
      where: { id: parseInt(lens_id, 10), deleteStatus: false },
      include: { type: { select: { id: true, name: true } } },
    });
    if (!lens) throw new APIError("Lens product not found", 404, "LENS_NOT_FOUND");

    // Prefer explicit godown from payload; else infer from first split / global location
    const firstLocId =
      location_id ||
      rows?.find((r) => r.splits?.some((sp) => sp.location_id))?.splits?.find((sp) => sp.location_id)
        ?.location_id;
    await this.assertLensProductMatchesGodown(lens_id, payload.godownType, {
      locationId: firstLocId,
    });

    // Normalize legacy single-tray payload
    let inwardRows = rows;
    if (!inwardRows?.length && lensBulkSelection?.selections) {
      inwardRows = Object.entries(lensBulkSelection.selections)
        .map(([key, val]) => {
          const qty = this.getBulkSelectionQty(val);
          if (qty <= 0) return null;
          const parsed = this.parseBulkSelectionKey(key);
          return {
            key,
            ...parsed,
            splits: [{ tray_id: tray_id ? parseInt(tray_id, 10) : null, qty }],
          };
        })
        .filter(Boolean);
    }

    if (!inwardRows?.length) {
      throw new APIError("Enter at least one quantity in the grid", 400, "NO_SELECTIONS");
    }

    // Validate tray capacity across entire batch
    const trayAllocations = {};
    for (const row of inwardRows) {
      for (const split of row.splits || []) {
        const qty = parseFloat(split.qty) || 0;
        if (qty <= 0) continue;
        if (!split.tray_id) {
          throw new APIError("Tray is required for each split", 400, "TRAY_REQUIRED");
        }
        const tId = parseInt(split.tray_id, 10);
        trayAllocations[tId] = (trayAllocations[tId] || 0) + qty;
      }
    }

    for (const [trayIdStr, allocQty] of Object.entries(trayAllocations)) {
      const occ = await this.getTrayOccupancy(parseInt(trayIdStr, 10));
      if (!occ.capacity) {
        throw new APIError(
          `Tray "${occ.trayName}" has no capacity set. Update Tray Master.`,
          400,
          "TRAY_NO_CAPACITY"
        );
      }
      if (allocQty > occ.availableQty + 0.001) {
        throw new APIError(
          `Tray "${occ.trayName}" only has ${occ.availableQty} available, but ${allocQty} allocated in this batch`,
          400,
          "TRAY_CAPACITY_EXCEEDED"
        );
      }
    }

    const dia = defaultDia || "70";
    const itemsToCreate = [];

    for (const row of inwardRows) {
      for (const split of row.splits || []) {
        const qty = parseFloat(split.qty) || 0;
        if (qty <= 0) continue;

        const { spherical, cylindrical, add, eye } = row.key
          ? this.parseBulkSelectionKey(row.key)
          : {
              spherical: row.spherical ?? "0",
              cylindrical: row.cylindrical ?? "0",
              add: row.add ?? null,
              eye: row.eye ?? null,
            };

        const base = {
          lens_id: parseInt(lens_id, 10),
          category_id: category_id ? parseInt(category_id, 10) : lens.category_id,
          Type_id: Type_id ? parseInt(Type_id, 10) : lens.type_id,
          coating_id: coating_id ? parseInt(coating_id, 10) : null,
          location_id: split.location_id ? parseInt(split.location_id, 10) : parseInt(location_id, 10),
          tray_id: parseInt(split.tray_id, 10),
          quantity: qty,
          costPrice: parseFloat(split.costPrice ?? costPrice) || 0,
          status: "AVAILABLE",
          createdBy: userId,
        };

        if (eye === "R" || eye === "L") {
          itemsToCreate.push({
            ...base,
            rightEye: eye === "R",
            leftEye: eye === "L",
            rightSpherical: eye === "R" ? spherical : null,
            rightCylindrical: eye === "R" ? cylindrical : null,
            rightAdd: eye === "R" ? add : null,
            leftSpherical: eye === "L" ? spherical : null,
            leftCylindrical: eye === "L" ? cylindrical : null,
            leftAdd: eye === "L" ? add : null,
          });
        } else {
          itemsToCreate.push({
            ...base,
            rightEye: true,
            leftEye: false,
            rightSpherical: spherical,
            rightCylindrical: cylindrical,
            rightAdd: add,
          });
        }
      }
    }

    if (itemsToCreate.length === 0) {
      throw new APIError("No valid quantities to inward", 400, "NO_VALID_QTY");
    }

    const createdIds = [];
    for (const itemData of itemsToCreate) {
      const result = await this.createInventoryItem(itemData);
      createdIds.push(result.inventoryItem.id);
    }

    return {
      createdCount: createdIds.length,
      totalQuantity: itemsToCreate.reduce((s, i) => s + i.quantity, 0),
      inventoryItemIds: createdIds,
    };
  }

  /**
   * Product spec count trend — daily count of distinct (lens_id, coating_id, Sph, Cyl, Add)
   * combinations inwarded within the date range.
   * @param {Object} params - { startDate, endDate, lensTypeId }
   */
  async getInventorySpecCountTrend({ startDate, endDate, lensTypeId } = {}) {
    try {
      const where = {
        type: { in: ['INWARD_PO', 'INWARD_DIRECT'] },
      };
      if (startDate || endDate) {
        where.transactionDate = {};
        if (startDate) where.transactionDate.gte = new Date(startDate);
        if (endDate) {
          const end = new Date(endDate);
          end.setHours(23, 59, 59, 999);
          where.transactionDate.lte = end;
        }
      }
      if (lensTypeId) {
        where.inventoryItem = { lensType: { id: parseInt(lensTypeId, 10) } };
      }

      const txns = await prisma.inventoryTransaction.findMany({
        where,
        select: {
          transactionDate: true,
          inventoryItem: {
            select: {
              lens_id: true,
              coating_id: true,
              rightSpherical: true,
              rightCylindrical: true,
              rightAdd: true,
              lensType: { select: { id: true, name: true } },
            },
          },
        },
        orderBy: { transactionDate: 'asc' },
      });

      // Group by date (YYYY-MM-DD) then count distinct spec signatures per day
      const byDate = {};
      for (const txn of txns) {
        const dateKey = txn.transactionDate
          ? txn.transactionDate.toISOString().slice(0, 10)
          : 'unknown';
        if (!byDate[dateKey]) byDate[dateKey] = new Set();
        const item = txn.inventoryItem;
        const sig = `${item.lens_id}|${item.coating_id ?? 'none'}|${item.rightSpherical ?? ''}|${item.rightCylindrical ?? ''}|${item.rightAdd ?? ''}`;
        byDate[dateKey].add(sig);
      }

      const trend = Object.entries(byDate)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, specs]) => ({ date, specCount: specs.size }));

      return { trend };
    } catch (error) {
      console.error('Error getting spec count trend:', error);
      throw new APIError('Failed to get spec count trend', 500, 'SPEC_TREND_ERROR');
    }
  }

  /**
   * Top 10 and Low 10 selling rows by OUTWARD_SALE volume.
   * RX: one row per lens_id (no sph/cyl/add). STOCK and any other godown: spec grain.
   * @param {Object} params - { days: 30 | 60 | 90, godownType }
   */
  async getTopLowSellingProducts({ days = 30, godownType } = {}) {
    try {
      const parsedDays = parseTopLowSellingDays(days);
      const since = new Date();
      since.setDate(since.getDate() - parsedDays);

      const txnGodown = transactionGodownWhere(godownType);

      const txns = await prisma.inventoryTransaction.findMany({
        where: {
          type: 'OUTWARD_SALE',
          transactionDate: { gte: since },
          ...txnGodown,
        },
        select: {
          quantity: true,
          inventoryItem: {
            select: {
              lens_id: true,
              rightEye: true,
              leftEye: true,
              rightSpherical: true,
              rightCylindrical: true,
              rightAdd: true,
              leftSpherical: true,
              leftCylindrical: true,
              leftAdd: true,
              lensProduct: { select: { id: true, lens_name: true, product_code: true } },
            },
          },
        },
      });

      const byGrain = aggregateSellingGrain(txns, godownType);
      const { top10, low10 } = rankTopLowSelling(byGrain, 10);

      return { top10, low10, days: parsedDays };
    } catch (error) {
      console.error('Error getting top/low selling products:', error);
      throw new APIError('Failed to get top/low selling products', 500, 'TOP_LOW_SELLING_ERROR');
    }
  }

  /**
   * Get inventory stock pivot representation
   * @param {Object} queryParams - Filters: lens_id, category_id, Type_id, coating_id, location_id, search, sph, cyl, add
   */
  async getInventoryStockPivot(queryParams = {}) {
    try {
      const {
        lens_id,
        category_id,
        Type_id,
        coating_id,
        location_id,
        search,
        sph,
        cyl,
        add,
        godownType,
      } = queryParams;

      const where = {
        deleteStatus: false,
        activeStatus: true,
      };

      const andClauses = [...stockScopeClauses(godownType)];

      if (lens_id) andClauses.push({ lens_id: parseInt(lens_id, 10) });
      if (category_id) andClauses.push({ category_id: parseInt(category_id, 10) });
      if (Type_id) andClauses.push({ Type_id: parseInt(Type_id, 10) });
      if (coating_id) andClauses.push({ coating_id: parseInt(coating_id, 10) });
      if (location_id) andClauses.push({ location_id: parseInt(location_id, 10) });

      andClauses.push(...buildStockPowerFilterClauses({ sph, cyl, add }));

      if (search) {
        andClauses.push({
          OR: [
            { lensProduct: { lens_name: { contains: search, mode: 'insensitive' } } },
            { lensProduct: { product_code: { contains: search, mode: 'insensitive' } } },
            { location: { name: { contains: search, mode: 'insensitive' } } },
            { tray: { name: { contains: search, mode: 'insensitive' } } }
          ]
        });
      }

      if (andClauses.length > 0) {
        where.AND = andClauses;
      }

      const items = await prisma.inventoryItem.findMany({
        where,
        select: {
          id: true,
          quantity: true,
          status: true,
          rightEye: true,
          leftEye: true,
          rightSpherical: true,
          rightCylindrical: true,
          rightAdd: true,
          leftSpherical: true,
          leftCylindrical: true,
          leftAdd: true,
          lens_id: true,
          coating_id: true,
          lensProduct: {
            select: { id: true, lens_name: true, product_code: true }
          },
          category: { select: { id: true, name: true } },
          lensType: { select: { id: true, name: true } },
          coating: { select: { id: true, name: true } },
          location_id: true,
          location: { select: { id: true, name: true } },
          tray_id: true,
          tray: { select: { id: true, name: true, capacity: true } }
        }
      });

      const locationsMap = {};
      const productMap = {};

      for (const item of items) {
        const locId = item.location_id;
        const trayId = item.tray_id;

        if (locId && item.location) {
          if (!locationsMap[locId]) {
            locationsMap[locId] = {
              id: locId,
              name: item.location.name,
              trays: {}
            };
          }
          if (trayId && item.tray) {
            locationsMap[locId].trays[trayId] = {
              id: trayId,
              name: item.tray.name,
              capacity: item.tray.capacity || 0
            };
          }
        }

        const { sph: sphVal, cyl: cylVal, add: addVal } = coalescePower(item);
        if (!matchesStockPowerFilter({ sph: sphVal, cyl: cylVal, add: addVal }, { sph, cyl, add })) {
          continue;
        }
        const eye = stockEyeSide(item, item.category?.name);

        // Identity: lens + coating + normalized power + eye (Progressive only; lensType is display-only).
        const prodKey = `${item.lens_id}|${item.coating_id ?? '0'}|${sphVal}|${cylVal}|${addVal}|${eye}`;

        if (!productMap[prodKey]) {
          productMap[prodKey] = {
            key: prodKey,
            lensProduct: item.lensProduct,
            lensType: item.lensType,
            coating: item.coating,
            sph: sphVal,
            cyl: cylVal,
            add: addVal,
            eye,
            trays: {},
            totalQty: 0
          };
        }

        if (trayId) {
          productMap[prodKey].trays[trayId] = (productMap[prodKey].trays[trayId] || 0) + item.quantity;
          productMap[prodKey].totalQty += item.quantity;
        }
      }

      const locationsList = Object.values(locationsMap).map(loc => ({
        id: loc.id,
        name: loc.name,
        trays: Object.values(loc.trays).sort((a, b) => a.name.localeCompare(b.name))
      })).sort((a, b) => a.name.localeCompare(b.name));

      const productsList = Object.values(productMap).sort((a, b) => {
        const nameA = a.lensProduct?.lens_name || '';
        const nameB = b.lensProduct?.lens_name || '';
        const comp = nameA.localeCompare(nameB);
        if (comp !== 0) return comp;
        return (
          parseFloat(a.sph) - parseFloat(b.sph) ||
          parseFloat(a.add) - parseFloat(b.add) ||
          a.eye.localeCompare(b.eye)
        );
      });

      return {
        products: productsList,
        locations: locationsList
      };
    } catch (error) {
      console.error('Error compiling stock pivot:', error);
      throw new APIError('Failed to get stock pivot data', 500, 'STOCK_PIVOT_ERROR');
    }
  }
}

export default InventoryService;

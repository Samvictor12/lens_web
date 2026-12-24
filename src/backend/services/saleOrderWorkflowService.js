import prisma from '../config/prisma.js';
import { APIError } from '../middleware/errorHandler.js';
import saleOrderStatusService from './saleOrderStatusService.js';
import {
  INVENTORY_QUEUE_STATUSES,
  LIVE_TRACKING_STATUSES,
  buildIssuableQueueWhere,
} from '../constants/saleOrderStatus.js';
import InventoryService from './inventory.service.js';
import SaleOrderService, {
  SOFT_CLAIM_ORDER_SELECT,
  runInBatches,
  isExactOrderInventoryMatch,
} from './saleOrderService.js';
import {
  createClaimPool,
  softAllocateOrder,
  resolvePoEyes,
} from './softAllocationHelper.js';
import {
  issueEyeReadinessFromReserved,
  getIssueEyeReadiness,
  batchGetIssueEyeReadiness,
  applyEyeReadinessToSoftOrder,
  loadActiveOwnerNeedsMap,
} from './issueEyeReadinessHelper.js';
import { isPoReceiptComplete } from '../utils/poPayable.js';

export {
  issueEyeReadinessFromReserved,
  getIssueEyeReadiness,
  batchGetIssueEyeReadiness,
};
import { assertFreeLensApprovedForFulfillment } from '../utils/freeLensApproval.js';
import {
  buildSaleOrderTextSearchOr,
  buildOrderDateRange,
} from '../utils/saleOrderSearch.js';
import { resolveAutoInwardLocationAndBin } from '../utils/autoInwardBin.js';
import { resolveBilledPoUnitPrice, sourceLedgerFields } from './inventoryUnitCostLedger.js';
import { generateNextPurchaseOrderNumber } from '../utils/orderNumberGenerator.js';
import {
  RECEIPT_INWARD_ITEM_SELECT,
  parseReceiptMatchId,
  buildInwardedByReceiptKey,
} from '../utils/poInwardInventory.js';

const inventoryService = new InventoryService();
const saleOrderService = new SaleOrderService();

const ACTIVE_PO_STATUSES = ['DRAFT', 'PO_PARTIAL_RECEIVED', 'RECEIVED'];
/** Linked POs that block Raise/Link PO (in-flight only; RECEIVED does not block re-raise). */
const IN_FLIGHT_PO_STATUSES = ['DRAFT', 'PO_PARTIAL_RECEIVED'];

function specsMatch(so, po) {
  const fields = [
    'lens_id',
    'category_id',
    'Type_id',
    'rightEye',
    'leftEye',
    'rightSpherical',
    'rightCylindrical',
    'rightAxis',
    'rightAdd',
    'rightDia',
    'leftSpherical',
    'leftCylindrical',
    'leftAxis',
    'leftAdd',
    'leftDia',
  ];
  for (const f of fields) {
    const a = so[f] ?? null;
    const b = po[f] ?? null;
    if (String(a ?? '') !== String(b ?? '')) return false;
  }
  return true;
}

function requiredPoQty(order, eyeOverride) {
  if (eyeOverride && (eyeOverride.rightEye || eyeOverride.leftEye)) {
    let qty = 0;
    if (eyeOverride.rightEye) qty += 1;
    if (eyeOverride.leftEye) qty += 1;
    return qty || 1;
  }
  let qty = 0;
  if (order.rightEye) qty += 1;
  if (order.leftEye) qty += 1;
  return qty || 1;
}

const subtractMatchClaim = (matches = [], claimedMatchId = null) => {
  if (!claimedMatchId) return matches;
  let deducted = false;
  return matches
    .map((m) => {
      if (!m || m.id !== claimedMatchId || deducted) return m;
      deducted = true;
      const nextQty = Math.max(0, (Number(m.quantity) || 0) - 1);
      return nextQty > 0 ? { ...m, quantity: nextQty } : null;
    })
    .filter(Boolean);
};

const sumMatchQty = (matches = [], onlyPhysical = false) =>
  matches.reduce(
    (sum, m) => (onlyPhysical && m?.isReceipt ? sum : sum + (Number(m?.quantity) || 0)),
    0
  );

const sumUniquePhysicalQty = (...matchLists) => {
  const seen = new Map();
  for (const list of matchLists) {
    for (const m of list || []) {
      if (!m || m.isReceipt || !m.id || seen.has(m.id)) continue;
      seen.set(m.id, Number(m.quantity) || 0);
    }
  }
  let total = 0;
  for (const qty of seen.values()) total += qty;
  return total;
};

/**
 * Run FIFO soft allocation across issuable waiting queue SOs (oldest first).
 * Excludes PO_RAISED, rejected/scrapped SOs awaiting reset, rejected Free Lens
 * SOs, and eyes that already hold a hard-reserved lens.
 * Returns per-SO result map + aggregate softReservedQty.
 * Does not write reservedStock.
 */
export async function computeQueueSoftAllocation({ procurementType } = {}) {
  const where = buildIssuableQueueWhere({ procurementType });

  const waitingOrders = await prisma.saleOrder.findMany({
    where,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: SOFT_CLAIM_ORDER_SELECT,
  });

  if (waitingOrders.length === 0) {
    return { byOrderId: new Map(), softReservedQty: 0 };
  }

  const [readinessByOrderId, rawMatchesList] = await Promise.all([
    batchGetIssueEyeReadiness(waitingOrders),
    runInBatches(waitingOrders, 6, async (order) => {
      try {
        return await saleOrderService.findMatchingInventoryBySpecs(order, {
          applySoftClaims: false,
        });
      } catch (e) {
        console.error(`Soft allocation match load failed for SO ${order.id}:`, e);
        return null;
      }
    }),
  ]);

  const pool = createClaimPool();
  const byOrderId = new Map();
  let softReservedQty = 0;

  for (let i = 0; i < waitingOrders.length; i++) {
    const order = waitingOrders[i];
    const readiness = readinessByOrderId.get(order.id);
    const softOrder = applyEyeReadinessToSoftOrder(order, readiness);
    const matches = rawMatchesList[i];
    if (!matches) {
      byOrderId.set(order.id, {
        isStockAvailable: false,
        shortageRight: Boolean(softOrder.rightEye),
        shortageLeft: Boolean(softOrder.leftEye),
        claimedQty: 0,
        physicalRightQty: 0,
        physicalLeftQty: 0,
        physicalUniqueQty: 0,
        rawRightQty: 0,
        rawLeftQty: 0,
      });
      continue;
    }
    const rawRight = matches.rightEyeMatches || [];
    const rawLeft = matches.leftEyeMatches || [];
    const result = softAllocateOrder(
      softOrder,
      rawRight,
      rawLeft,
      pool
    );
    softReservedQty += result.claimedQty;
    // Deduct unit claimed by this order's other eye so a 1-pc shared bucket
    // allocated to R does not falsely show up as earlier-SO FIFO stock on L.
    const availableRawRight = subtractMatchClaim(rawRight, result.claimedLeftId);
    const availableRawLeft = subtractMatchClaim(rawLeft, result.claimedRightId);
    byOrderId.set(order.id, {
      ...result,
      physicalRightQty: sumMatchQty(availableRawRight, true),
      physicalLeftQty: sumMatchQty(availableRawLeft, true),
      // Only count remaining bin stock belonging to eye(s) that are actually short
      physicalUniqueQty: sumUniquePhysicalQty(
        result.shortageRight ? availableRawRight : [],
        result.shortageLeft ? availableRawLeft : []
      ),
      rawRightQty: sumMatchQty(availableRawRight, false),
      rawLeftQty: sumMatchQty(availableRawLeft, false),
    });
  }

  return { byOrderId, softReservedQty };
}

/**
 * Shortage eyes for a single SO under queue-wide FIFO soft allocation.
 * Accepted reserved eyes (after partial reject) count as covered.
 */
async function getSoftShortageForSaleOrder(saleOrderId) {
  const so = await prisma.saleOrder.findUnique({
    where: { id: saleOrderId },
    select: {
      id: true,
      rightEye: true,
      leftEye: true,
      procurementType: true,
    },
  });
  const softOpts =
    so?.procurementType === 'STOCK' || so?.procurementType === 'RX'
      ? { procurementType: so.procurementType }
      : {};
  const { byOrderId } = await computeQueueSoftAllocation(softOpts);
  const result = byOrderId.get(saleOrderId) || {
    shortageRight: false,
    shortageLeft: false,
    isStockAvailable: false,
  };

  const readiness = await getIssueEyeReadiness(saleOrderId, so);
  // Accepted reserved eye is covered — not a PO shortage
  if (readiness.right.alreadyHasLens) result.shortageRight = false;
  if (readiness.left.alreadyHasLens) result.shortageLeft = false;
  // Eyes not on SO are never shortage
  if (!so?.rightEye) result.shortageRight = false;
  if (!so?.leftEye) result.shortageLeft = false;
  result.isStockAvailable =
    (!so?.rightEye || readiness.right.alreadyHasLens || !result.shortageRight) &&
    (!so?.leftEye || readiness.left.alreadyHasLens || !result.shortageLeft);

  return result;
}

function buildPoNumberMatchWhere(rawQuery) {
  const q = String(rawQuery || '').trim();
  if (!q) return null;
  return {
    OR: [
      {
        purchaseOrders: {
          some: {
            deleteStatus: false,
            poNumber: { contains: q, mode: 'insensitive' },
          },
        },
      },
      {
        inventoryItems: {
          some: {
            deleteStatus: false,
            purchaseOrder: {
              deleteStatus: false,
              poNumber: { contains: q, mode: 'insensitive' },
            },
          },
        },
      },
    ],
  };
}

function resolveRequestedQueueStatuses(rawStatuses) {
  if (rawStatuses === undefined || rawStatuses === null) {
    return INVENTORY_QUEUE_STATUSES;
  }
  const tokens = Array.isArray(rawStatuses)
    ? rawStatuses
    : String(rawStatuses)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
  if (tokens.includes('__NONE__') || tokens.length === 0) {
    return [];
  }
  return [...new Set(tokens.filter((s) => INVENTORY_QUEUE_STATUSES.includes(s)))];
}

export class SaleOrderWorkflowService {
  async getInventoryQueue({
    page = 1,
    limit = 50,
    search,
    customerId,
    lensProductId,
    customerRefNo,
    orderNo,
    poNumber,
    startDate,
    endDate,
    statuses,
    procurementType,
    includeAlternateStock = false,
  } = {}) {
    const parsedPage = parseInt(page, 10) || 1;
    const parsedLimit = parseInt(limit, 10) || 50;
    const skip = (parsedPage - 1) * parsedLimit;
    const targetStatuses = resolveRequestedQueueStatuses(statuses);
    const softAllocScope =
      procurementType === 'STOCK' || procurementType === 'RX'
        ? { procurementType }
        : {};

    if (targetStatuses.length === 0) {
      const softAlloc = await computeQueueSoftAllocation(softAllocScope);
      return {
        data: [],
        softReservedQty: softAlloc.softReservedQty,
        total: 0,
        page: parsedPage,
        limit: parsedLimit,
      };
    }

    const where = {
      deleteStatus: false,
      status: { in: targetStatuses },
    };

    if (procurementType === 'STOCK' || procurementType === 'RX') {
      where.procurementType = procurementType;
    }

    const parsedCustomerId = parseInt(customerId, 10);
    if (!Number.isNaN(parsedCustomerId) && parsedCustomerId > 0) {
      where.customerId = parsedCustomerId;
    }

    const parsedLensProductId = parseInt(lensProductId, 10);
    if (!Number.isNaN(parsedLensProductId) && parsedLensProductId > 0) {
      where.lens_id = parsedLensProductId;
    }

    if (customerRefNo?.trim()) {
      where.customerRefNo = { contains: customerRefNo.trim(), mode: 'insensitive' };
    }

    if (orderNo?.trim()) {
      where.orderNo = { contains: orderNo.trim(), mode: 'insensitive' };
    }

    const orderDateRange = buildOrderDateRange(startDate, endDate);
    if (orderDateRange) {
      where.orderDate = orderDateRange;
    }

    const andConditions = [];
    const poFilterWhere = buildPoNumberMatchWhere(poNumber);
    if (poFilterWhere) {
      andConditions.push(poFilterWhere);
    }

    if (search?.trim()) {
      const q = search.trim();
      const searchTextOr = buildSaleOrderTextSearchOr(q) || [];
      const searchPoWhere = buildPoNumberMatchWhere(q);
      andConditions.push({
        OR: [
          ...searchTextOr,
          ...(searchPoWhere ? searchPoWhere.OR : []),
        ],
      });
    }

    if (andConditions.length > 0) {
      where.AND = andConditions;
    }

    const [orders, total, softAlloc] = await Promise.all([
      prisma.saleOrder.findMany({
        where,
        skip,
        take: parsedLimit,
        orderBy: { updatedAt: 'desc' },
        include: {
          customer: { select: { id: true, code: true, name: true } },
          lensProduct: { select: { id: true, lens_name: true, product_code: true } },
          category: { select: { id: true, name: true } },
          lensType: { select: { id: true, name: true } },
          coating: { select: { id: true, name: true } },
          purchaseOrders: {
            where: { deleteStatus: false },
            select: { id: true, poNumber: true, status: true, receivedQty: true, quantity: true },
            orderBy: { createdAt: 'desc' },
          },
        },
      }),
      prisma.saleOrder.count({ where }),
      computeQueueSoftAllocation(softAllocScope),
    ]);

    const readinessByOrderId = await batchGetIssueEyeReadiness(orders);

    const enrichedOrders = await Promise.all(
      orders.map(async (order) => {
        const alloc = softAlloc.byOrderId.get(order.id);
        let isStockAvailable = alloc ? alloc.isStockAvailable : false;
        let shortageRight = alloc ? alloc.shortageRight : Boolean(order.rightEye);
        let shortageLeft = alloc ? alloc.shortageLeft : Boolean(order.leftEye);

        const eyeReadiness =
          readinessByOrderId.get(order.id) ||
          issueEyeReadinessFromReserved(order, []);
        if (eyeReadiness.right.alreadyHasLens) shortageRight = false;
        if (eyeReadiness.left.alreadyHasLens) shortageLeft = false;
        if (!order.rightEye) shortageRight = false;
        if (!order.leftEye) shortageLeft = false;

        const rightOk =
          !order.rightEye ||
          eyeReadiness.right.alreadyHasLens ||
          !shortageRight;
        const leftOk =
          !order.leftEye ||
          eyeReadiness.left.alreadyHasLens ||
          !shortageLeft;
        isStockAvailable = rightOk && leftOk;

        let hasAlternateStock = false;
        const shouldCheckAlternate =
          (includeAlternateStock === true || includeAlternateStock === 'true') &&
          !isStockAvailable &&
          (order.rightEye || order.leftEye);

        if (shouldCheckAlternate) {
          try {
            const altMatches = await saleOrderService.getAlternateMatchingInventory(order.id, {
              applySoftClaims: true,
            });
            const rightHasAlt =
              eyeReadiness.right.needsIssue &&
              (altMatches.rightEyeMatches || []).length > 0;
            const leftHasAlt =
              eyeReadiness.left.needsIssue &&
              (altMatches.leftEyeMatches || []).length > 0;
            hasAlternateStock = rightHasAlt || leftHasAlt;
          } catch (e) {
            console.error(`Alternate stock check failed for SO ${order.id}:`, e);
          }
        }

        return {
          ...order,
          isStockAvailable,
          shortageRight,
          shortageLeft,
          physicalRightQty: alloc?.physicalRightQty ?? 0,
          physicalLeftQty: alloc?.physicalLeftQty ?? 0,
          physicalUniqueQty: alloc?.physicalUniqueQty ?? 0,
          rawRightQty: alloc?.rawRightQty ?? 0,
          rawLeftQty: alloc?.rawLeftQty ?? 0,
          hasAlternateStock,
          issueReadiness: {
            right: eyeReadiness.right,
            left: eyeReadiness.left,
          },
        };
      })
    );

    return {
      data: enrichedOrders,
      softReservedQty: softAlloc.softReservedQty,
      total,
      page: parsedPage,
      limit: parsedLimit,
    };
  }

  async raisePoFromSo(saleOrderId, userId, options = {}) {
    const { source = 'USER', vendorId, rightEye: eyeRightOpt, leftEye: eyeLeftOpt } = options;
    const parsedVendorId = parseInt(vendorId, 10);
    if (!parsedVendorId) {
      throw new APIError('Vendor is required to raise PO', 400, 'VENDOR_REQUIRED');
    }

    const vendor = await prisma.vendor.findFirst({
      where: { id: parsedVendorId, delete_status: false },
      select: { id: true, other_vendor: true },
    });
    if (!vendor) {
      throw new APIError('Vendor not found', 400, 'VENDOR_NOT_FOUND');
    }
    if (vendor.other_vendor) {
      throw new APIError(
        'Other Vendors cannot be used on purchase orders',
        400,
        'OTHER_VENDOR_NOT_ALLOWED'
      );
    }

    const shortage = await getSoftShortageForSaleOrder(saleOrderId);

    return prisma.$transaction(async (tx) => {
      const so = await tx.saleOrder.findUnique({
        where: { id: saleOrderId, deleteStatus: false },
        include: {
          purchaseOrders: { where: { deleteStatus: false, status: { not: 'CANCELLED' } } },
        },
      });
      if (!so) throw new APIError('Sale order not found', 404, 'ORDER_NOT_FOUND');

      assertFreeLensApprovedForFulfillment(so);

      const allowedFrom = ['DRAFT', 'PO_CANCELLED', 'PO_RECEIVED'];
      if (!allowedFrom.includes(so.status)) {
        throw new APIError(`Cannot raise PO from status ${so.status}`, 400, 'INVALID_STATUS');
      }
      if (so.status === 'PO_RECEIVED' && shortage.isStockAvailable) {
        throw new APIError(
          'Stock is already available for all required eyes — use Issue & Pre-QC',
          400,
          'STOCK_ALREADY_AVAILABLE'
        );
      }
      if (so.purchaseOrders.some((p) => IN_FLIGHT_PO_STATUSES.includes(p.status))) {
        throw new APIError('An active purchase order already exists for this sale order', 400, 'PO_EXISTS');
      }

      let poEyes;
      try {
        poEyes = resolvePoEyes(so, {
          rightEye: eyeRightOpt,
          leftEye: eyeLeftOpt,
          shortageRight: shortage.shortageRight,
          shortageLeft: shortage.shortageLeft,
        });
      } catch (e) {
        throw new APIError(e.message || 'Invalid eye selection', 400, e.code || 'INVALID_EYE_SELECTION');
      }

      const poNumber = await generateNextPurchaseOrderNumber(tx);

      const qty = requiredPoQty(so, poEyes);
      const po = await tx.purchaseOrder.create({
        data: {
          poNumber,
          saleOrderId: so.id,
          orderType: 'Single',
          status: 'DRAFT',
          lens_id: so.lens_id,
          category_id: so.category_id,
          Type_id: so.Type_id,
          fitting_id: so.fitting_id,
          coating_id: so.coating_id,
          tinting_id: so.tinting_id,
          rightEye: poEyes.rightEye,
          leftEye: poEyes.leftEye,
          rightSpherical: poEyes.rightEye ? so.rightSpherical : null,
          rightCylindrical: poEyes.rightEye ? so.rightCylindrical : null,
          rightAxis: poEyes.rightEye ? so.rightAxis : null,
          rightAdd: poEyes.rightEye ? so.rightAdd : null,
          rightDia: poEyes.rightEye ? so.rightDia : null,
          leftSpherical: poEyes.leftEye ? so.leftSpherical : null,
          leftCylindrical: poEyes.leftEye ? so.leftCylindrical : null,
          leftAxis: poEyes.leftEye ? so.leftAxis : null,
          leftAdd: poEyes.leftEye ? so.leftAdd : null,
          leftDia: poEyes.leftEye ? so.leftDia : null,
          quantity: qty,
          unitPrice: 0,
          subtotal: 0,
          totalValue: 0,
          itemDescription: so.orderNo,
          notes: so.remark,
          vendorId: parsedVendorId,
          expectedDeliveryDate: so.deliverySchedule ? new Date(so.deliverySchedule) : null,
          createdBy: userId,
        },
      });

      await tx.saleOrder.update({
        where: { id: so.id },
        data: { hasLinkedPoEver: true, updatedBy: userId },
      });

      await saleOrderStatusService.transition({
        tx,
        saleOrderId: so.id,
        toStatus: 'PO_RAISED',
        userId,
        remark: `PO ${po.poNumber} raised`,
        source: source === 'INVENTORY' ? 'INVENTORY' : 'PO',
        referenceType: 'PurchaseOrder',
        referenceId: po.id,
      });

      return po;
    });
  }

  async cancelSaleOrder(saleOrderId, userId, remark) {
    if (!remark?.trim()) {
      throw new APIError('Cancel remark is required', 400, 'REMARK_REQUIRED');
    }

    return prisma.$transaction(async (tx) => {
      const so = await tx.saleOrder.findUnique({
        where: { id: saleOrderId, deleteStatus: false },
        include: {
          purchaseOrders: { where: { deleteStatus: false } },
          invoice: true,
        },
      });
      if (!so) throw new APIError('Sale order not found', 404, 'ORDER_NOT_FOUND');
      if (so.status === 'CANCELLED') {
        throw new APIError('Sale order is already cancelled', 400, 'ALREADY_CANCELLED');
      }
      if (so.invoiceId) {
        throw new APIError('Cannot cancel sale order with an invoice', 400, 'HAS_INVOICE');
      }

      const allowedFrom = ['DRAFT', 'PO_CANCELLED', 'PO_RAISED', 'PO_RECEIVED'];
      if (!allowedFrom.includes(so.status)) {
        throw new APIError(`Cannot cancel sale order in status ${so.status}`, 400, 'INVALID_STATUS');
      }

      // Cancel only unreceived DRAFT POs; keep any PO with received/inwarded qty
      // intact so receipts, warehouse stock, and vendor billing stay accurate.
      const unreceivedDraftPos = so.purchaseOrders.filter(
        (p) => p.status === 'DRAFT' && !(parseFloat(p.receivedQty) > 0)
      );
      for (const po of unreceivedDraftPos) {
        await tx.purchaseOrder.update({
          where: { id: po.id },
          data: { status: 'CANCELLED', updatedBy: userId },
        });
      }

      return saleOrderStatusService.transition({
        tx,
        saleOrderId: so.id,
        toStatus: 'CANCELLED',
        userId,
        remark: remark.trim(),
        source: 'USER',
      });
    });
  }

  async linkPoToSo(saleOrderId, poId, userId) {
    return prisma.$transaction(async (tx) => {
      const so = await tx.saleOrder.findUnique({
        where: { id: saleOrderId, deleteStatus: false },
        include: { purchaseOrders: { where: { deleteStatus: false, status: { not: 'CANCELLED' } } } },
      });
      const po = await tx.purchaseOrder.findUnique({ where: { id: poId, deleteStatus: false } });
      if (!so || !po) throw new APIError('Sale order or PO not found', 404, 'NOT_FOUND');
      assertFreeLensApprovedForFulfillment(so);
      if (po.saleOrderId) throw new APIError('PO is already linked to a sale order', 400, 'PO_LINKED');
      if (po.orderType !== 'Single') throw new APIError('Only Single PO can be linked', 400, 'INVALID_PO_TYPE');
      if (po.status !== 'DRAFT') throw new APIError('Only DRAFT PO can be linked', 400, 'INVALID_PO_STATUS');
      if (!['DRAFT', 'PO_CANCELLED'].includes(so.status)) {
        throw new APIError(`Cannot link PO when SO status is ${so.status}`, 400, 'INVALID_SO_STATUS');
      }
      if (so.purchaseOrders.some((p) => IN_FLIGHT_PO_STATUSES.includes(p.status))) {
        throw new APIError('Active PO already exists', 400, 'PO_EXISTS');
      }
      if (!specsMatch(so, po)) {
        throw new APIError('PO lens/specifications do not match sale order', 400, 'SPEC_MISMATCH');
      }

      await tx.purchaseOrder.update({
        where: { id: poId },
        data: { saleOrderId: so.id, updatedBy: userId },
      });
      await tx.saleOrder.update({
        where: { id: so.id },
        data: { hasLinkedPoEver: true, updatedBy: userId },
      });

      await saleOrderStatusService.transition({
        tx,
        saleOrderId: so.id,
        toStatus: 'PO_RAISED',
        userId,
        remark: `Linked PO ${po.poNumber}`,
        source: 'PO',
        referenceType: 'PurchaseOrder',
        referenceId: po.id,
      });

      return tx.purchaseOrder.findUnique({ where: { id: poId } });
    });
  }

  async cancelLinkedPo(poId, userId, remark) {
    return prisma.$transaction(async (tx) => {
      const po = await tx.purchaseOrder.findUnique({
        where: { id: poId, deleteStatus: false },
        include: { saleOrder: true },
      });
      if (!po) throw new APIError('PO not found', 404, 'PO_NOT_FOUND');
      if (!po.saleOrderId) throw new APIError('PO is not linked to a sale order', 400, 'NOT_LINKED');
      if ((po.receivedQty || 0) > 0) {
        throw new APIError('Cannot cancel PO after any quantity has been received', 400, 'PO_RECEIVED');
      }
      if (po.status === 'CANCELLED') throw new APIError('PO already cancelled', 400, 'ALREADY_CANCELLED');

      await tx.purchaseOrder.update({
        where: { id: poId },
        data: { status: 'CANCELLED', updatedBy: userId },
      });

      await saleOrderStatusService.transition({
        tx,
        saleOrderId: po.saleOrderId,
        toStatus: 'PO_CANCELLED',
        userId,
        remark: remark || `PO ${po.poNumber} cancelled`,
        source: 'PO',
        referenceType: 'PurchaseOrder',
        referenceId: po.id,
      });

      return po;
    });
  }

  async _loadAndReserveSoEyes(tx, {
    saleOrderId,
    userId,
    inventoryItemIds = [],
    rightItemId = null,
    leftItemId = null,
    isAlternate = false,
    allowPartial = false,
  } = {}) {
    const so = await tx.saleOrder.findUnique({
      where: { id: saleOrderId, deleteStatus: false },
      include: {
        purchaseOrders: {
          where: { deleteStatus: false, status: { not: 'CANCELLED' } },
        },
      },
    });
    if (!so) throw new APIError('Sale order not found', 404, 'ORDER_NOT_FOUND');

    assertFreeLensApprovedForFulfillment(so);

    const allowedFrom = ['DRAFT', 'PO_RECEIVED', 'PO_CANCELLED'];
    if (!allowedFrom.includes(so.status)) {
      throw new APIError(
        so.status?.includes('REJECTED') || so.status?.includes('SCRAPPED')
          ? 'Confirm Reset to Draft before issuing stock'
          : `Cannot issue from status ${so.status}`,
        400,
        'INVALID_STATUS'
      );
    }

    const openPo = so.purchaseOrders.find((p) => ['DRAFT', 'PO_PARTIAL_RECEIVED'].includes(p.status));
    if (openPo && so.status !== 'PO_RECEIVED') {
      throw new APIError('Open PO blocks shelf issue until PO is fully received or cancelled', 400, 'OPEN_PO');
    }

    const readiness = await getIssueEyeReadiness(saleOrderId, so, tx);
    const needsRight = readiness.right.needsIssue;
    const needsLeft = readiness.left.needsIssue;

    // Resolve per-eye picks: prefer explicit rightItemId/leftItemId
    let resolvedRight = rightItemId ?? null;
    let resolvedLeft = leftItemId ?? null;

    if (!resolvedRight && !resolvedLeft && Array.isArray(inventoryItemIds) && inventoryItemIds.length > 0) {
      // Map ordered ids onto eyes that need issue (RE first, then LE)
      const queue = [...inventoryItemIds];
      if (needsRight) resolvedRight = queue.shift() ?? null;
      if (needsLeft) resolvedLeft = queue.shift() ?? null;
    }

    if (allowPartial && ((rightItemId && !needsRight) || (leftItemId && !needsLeft))) {
      throw new APIError('Selected eye already has a reserved lens', 400, 'EYE_ALREADY_RESERVED');
    }

    if (!allowPartial) {
      if (needsRight && !resolvedRight) {
        throw new APIError(
          'Right eye inventory item required',
          400,
          needsLeft ? 'BOTH_EYES_REQUIRED' : 'RIGHT_EYE_REQUIRED'
        );
      }
      if (needsLeft && !resolvedLeft) {
        throw new APIError(
          'Left eye inventory item required',
          400,
          needsRight ? 'BOTH_EYES_REQUIRED' : 'LEFT_EYE_REQUIRED'
        );
      }
    }

    // Build reservation plan with eye attribution (collapse duplicate keys)
    const eyePicks = [];
    if (needsRight && resolvedRight) {
      eyePicks.push({ itemId: resolvedRight, issuedEye: 'RIGHT' });
    }
    if (needsLeft && resolvedLeft) {
      eyePicks.push({ itemId: resolvedLeft, issuedEye: 'LEFT' });
    }

    if (allowPartial && eyePicks.length === 0) {
      throw new APIError(
        'Select at least one available eye stock item to reserve',
        400,
        'RESERVATION_ITEM_REQUIRED'
      );
    }

    const reservationPlan = [];
    for (const pick of eyePicks) {
      const key = String(pick.itemId);
      const existing = reservationPlan.find((p) => p.key === key);
      if (existing) {
        existing.quantity += 1;
        existing.issuedEyes.push(pick.issuedEye);
      } else {
        reservationPlan.push({
          key,
          itemId: pick.itemId,
          quantity: 1,
          issuedEyes: [pick.issuedEye],
        });
      }
    }

    // M2: capture only the actually substituted alternate items' product identity
    // (brand, lens name, coating) BEFORE reservation runs, tagged per eye.
    let alternateLensNote = null;
    if (isAlternate) {
      const eyesByInventoryItemId = new Map();
      for (const pick of eyePicks) {
        if (typeof pick.itemId === 'string' && pick.itemId.startsWith('rec_')) continue;
        const parsedId =
          typeof pick.itemId === 'string' && pick.itemId.startsWith('inv_')
            ? parseInt(pick.itemId.replace('inv_', ''), 10)
            : parseInt(pick.itemId, 10);
        if (!Number.isFinite(parsedId)) continue;
        const sideLabel = pick.issuedEye === 'RIGHT' ? 'R' : 'L';
        const sides = eyesByInventoryItemId.get(parsedId) || [];
        if (!sides.includes(sideLabel)) sides.push(sideLabel);
        eyesByInventoryItemId.set(parsedId, sides);
      }

      const pickedInventoryItemIds = [...eyesByInventoryItemId.keys()];
      if (pickedInventoryItemIds.length > 0) {
        const pickedItems = await tx.inventoryItem.findMany({
          where: { id: { in: pickedInventoryItemIds } },
          include: {
            lensProduct: { include: { brand: true } },
            coating: true,
            location: { select: { id: true, godownType: true } },
          },
        });

        const identities = [];
        const seen = new Set();
        for (const item of pickedItems) {
          if (isExactOrderInventoryMatch(so, item)) continue;
          const brandName = item.lensProduct?.brand?.name || 'Unknown Brand';
          const lensName = item.lensProduct?.lens_name || 'Unknown Lens';
          const coatingName = item.coating?.name || 'No Coating';
          const sides = (eyesByInventoryItemId.get(item.id) || []).join('/');
          const label = `${sides}: ${brandName} — ${lensName} — ${coatingName}`;
          if (!seen.has(label)) {
            seen.add(label);
            identities.push(label);
          }
        }
        if (identities.length > 0) {
          alternateLensNote = `Changed to new Lens (${identities.join('; ')})`;
        }
      }
    }

    // Reserve via the shared quantity-aware path. Runs inside this transaction
    // (tx as dbClient) so a failure rolls back all earlier reservations.
    for (const { itemId, quantity, issuedEyes } of reservationPlan) {
      try {
        if (typeof itemId === 'string' && itemId.startsWith('rec_')) {
          // Receipt lines are auto-inwarded one unit at a time
          for (let i = 0; i < quantity; i += 1) {
            const { receiptId, receiptKey } = parseReceiptMatchId(itemId);
            const issuedEye = issuedEyes[i] || issuedEyes[0] || null;

            // 1. Fetch the PurchaseOrderReceipt and its purchaseOrder + existing items
            const receipt = await tx.purchaseOrderReceipt.findUnique({
              where: { id: receiptId },
              include: {
                purchaseOrder: true,
                inventoryItems: { select: RECEIPT_INWARD_ITEM_SELECT },
              },
            });
            if (!receipt) throw new APIError('Purchase order receipt not found', 404, 'RECEIPT_NOT_FOUND');
            const headerPending = Math.max(
              0,
              (receipt.totalReceivedQty || 0) - (receipt.inwardedQty || 0)
            );
            if (headerPending <= 0) {
              throw new APIError('Receipt has no pending inward quantity', 400, 'NO_PENDING_QTY');
            }
            let effectivePending = headerPending;
            if (receiptKey && Array.isArray(receipt.receivedItems)) {
              const rowItem = receipt.receivedItems.find(
                (ri) => (ri?.key || `sph_${ri?.spherical}_cyl_${ri?.cylindrical}`) === receiptKey
              );
              if (rowItem) {
                const inwardedByRow = buildInwardedByReceiptKey(
                  receipt.inventoryItems || [],
                  receipt.receivedItems
                );
                const rowPending =
                  (parseFloat(rowItem.receivedQty) || 0) - (inwardedByRow[receiptKey] || 0);
                effectivePending = Math.min(headerPending, Math.max(0, rowPending));
                if (effectivePending < 1) {
                  throw new APIError(`Receipt row ${receiptKey} has no pending inward quantity`, 400, 'NO_PENDING_QTY');
                }
              }
            }

            const recOwnerId = receipt.purchaseOrder?.saleOrderId ?? null;
            if (recOwnerId && recOwnerId !== so.id) {
              const ownerNeedsMap = await loadActiveOwnerNeedsMap([recOwnerId], tx);
              const ownerNeed = ownerNeedsMap.get(recOwnerId);
              if (ownerNeed) {
                const eyeNeed =
                  receiptKey === 'single_R'
                    ? ownerNeed.right
                    : receiptKey === 'single_L'
                      ? ownerNeed.left
                      : ownerNeed.right + ownerNeed.left;
                if (effectivePending - eyeNeed < 1) {
                  throw new APIError(
                    'This PO receipt unit is reserved for its linked Sale Order',
                    400,
                    'RESERVED_FOR_OWNER_SO'
                  );
                }
              }
            }

            // 2. Find a location/bin (TrayMaster). Destination LocationTray is recorded on the SO only.
            const preferredGodown =
              so.procurementType === 'STOCK' ? 'STOCK' : 'RX';
            const { location, tray } = await resolveAutoInwardLocationAndBin(tx, preferredGodown);

            // 3. Create the InventoryItem on the fly — stamp only the issued
            // eye's powers/flags so Stock Summary does not coalesce to the other eye.
            const eyeSide = String(issuedEye || '').trim().toUpperCase();
            let eyePowers;
            if (eyeSide === 'RIGHT') {
              eyePowers = {
                rightEye: true,
                leftEye: false,
                rightSpherical: so.rightSpherical,
                rightCylindrical: so.rightCylindrical,
                rightAdd: so.rightAdd,
                leftSpherical: null,
                leftCylindrical: null,
                leftAdd: null,
              };
            } else if (eyeSide === 'LEFT') {
              eyePowers = {
                leftEye: true,
                rightEye: false,
                leftSpherical: so.leftSpherical,
                leftCylindrical: so.leftCylindrical,
                leftAdd: so.leftAdd,
                rightSpherical: null,
                rightCylindrical: null,
                rightAdd: null,
              };
            } else {
              // Legacy / unknown issuedEye — keep full SO pair
              eyePowers = {
                rightEye: so.rightEye,
                leftEye: so.leftEye,
                rightSpherical: so.rightSpherical,
                rightCylindrical: so.rightCylindrical,
                rightAdd: so.rightAdd,
                leftSpherical: so.leftSpherical,
                leftCylindrical: so.leftCylindrical,
                leftAdd: so.leftAdd,
              };
            }
            const billedPrice = await resolveBilledPoUnitPrice(
              tx,
              receipt.purchaseOrderId,
              1
            );
            const itemData = {
              lens_id: so.lens_id,
              category_id: so.category_id,
              Type_id: so.Type_id,
              coating_id: so.coating_id,
              dia_id: so.dia_id,
              fitting_id: so.fitting_id,
              tinting_id: so.tinting_id,
              location_id: location.id,
              tray_id: tray?.id ?? null,
              quantity: 1, // we only issue 1 unit per eye
              costPrice: billedPrice ?? 0,
              batchNo: receipt.receiptNumber,
              purchaseOrderId: receipt.purchaseOrderId,
              purchaseReceiptId: receipt.id,
              vendorId: receipt.purchaseOrder?.vendorId,
              ...eyePowers,
              status: 'AVAILABLE',
              createdBy: userId,
            };
            const item = await tx.inventoryItem.create({ data: itemData });

            // 4. Record the inward transaction and update the stock summary
            const transactionNo = await inventoryService.generateTransactionNumber(tx);
            await tx.inventoryTransaction.create({
              data: {
                transactionNo,
                type: 'INWARD_PO',
                inventoryItemId: item.id,
                quantity: itemData.quantity,
                balanceAfter: itemData.quantity,
                unitPrice: billedPrice,
                totalValue: billedPrice != null ? itemData.quantity * billedPrice : null,
                toLocationId: itemData.location_id,
                toTrayId: itemData.tray_id,
                purchaseOrderId: itemData.purchaseOrderId,
                vendorId: itemData.vendorId,
                batchNo: itemData.batchNo,
                reason: 'Auto-inward from Inward Queue for Pre-QC issue',
                createdBy: userId,
                ...sourceLedgerFields(itemData.quantity),
              },
            });
            await inventoryService.updateInventoryStock(item, itemData.quantity, 'ADD', tx);

            // 5. Update the receipt's inwardedQty
            await tx.purchaseOrderReceipt.update({
              where: { id: receipt.id },
              data: {
                inwardedQty: { increment: 1 },
                updatedBy: userId,
              },
            });

            // 6. Reserve this item for the sale order with eye stamp
            await inventoryService.reserveInventoryForSale(
              item.id,
              1,
              so.id,
              userId,
              tx,
              { issuedEye }
            );
          }
        } else {
          // Standard inventory item — always one unit per eye with issuedEye
          // stamp (even when both eyes resolve to the same inv_* source id).
          // Sequential calls: first may split a RESERVED child + decrement
          // source; second reserves from remaining source or fully consumes it.
          const inventoryItemId = typeof itemId === 'string' && itemId.startsWith('inv_')
            ? parseInt(itemId.replace('inv_', ''), 10)
            : parseInt(itemId, 10);

          const invOwnerRow = tx.inventoryItem?.findUnique
            ? await tx.inventoryItem.findUnique({
                where: { id: inventoryItemId },
                select: {
                  quantity: true,
                  rightEye: true,
                  leftEye: true,
                  purchaseOrder: { select: { saleOrderId: true } },
                },
              })
            : null;
          const invOwnerId = invOwnerRow?.purchaseOrder?.saleOrderId ?? null;
          if (invOwnerId && invOwnerId !== so.id) {
            const ownerNeedsMap = await loadActiveOwnerNeedsMap([invOwnerId], tx);
            const ownerNeed = ownerNeedsMap.get(invOwnerId);
            if (ownerNeed) {
              const eyeNeed =
                invOwnerRow.rightEye && !invOwnerRow.leftEye
                  ? ownerNeed.right
                  : invOwnerRow.leftEye && !invOwnerRow.rightEye
                    ? ownerNeed.left
                    : ownerNeed.right + ownerNeed.left;
              if ((invOwnerRow.quantity || 0) - eyeNeed < quantity) {
                throw new APIError(
                  'This PO inventory item is reserved for its linked Sale Order',
                  400,
                  'RESERVED_FOR_OWNER_SO'
                );
              }
            }
          }

          for (const eye of issuedEyes) {
            await inventoryService.reserveInventoryForSale(
              inventoryItemId,
              1,
              so.id,
              userId,
              tx,
              { issuedEye: eye }
            );
          }
        }
      } catch (err) {
        const reason = err?.message || 'Failed to reserve inventory item';
        throw new APIError(
          `Could not reserve inventory item ${itemId}: ${reason}`,
          err?.statusCode || 400,
          err?.code || 'RESERVE_FAILED'
        );
      }
    }

    return { so, eyePicks, alternateLensNote };
  }

  /**
   * Hold available eye stock (status = RESERVED) without leaving the queue
   * so partial-stock orders can lock ready eye(s) while raising PO for the missing eye.
   */
  async reservePartialEyes(saleOrderId, userId, {
    inventoryItemIds = [],
    rightItemId = null,
    leftItemId = null,
    isAlternate = false,
  } = {}) {
    return prisma.$transaction(async (tx) => {
      const { so, eyePicks, alternateLensNote } = await this._loadAndReserveSoEyes(tx, {
        saleOrderId,
        userId,
        inventoryItemIds,
        rightItemId,
        leftItemId,
        isAlternate,
        allowPartial: true,
      });

      const mergedAlternateNote = [so.alternateLensNote, alternateLensNote]
        .filter((part, idx, arr) => part && arr.indexOf(part) === idx)
        .join('; ') || null;

      const updated = await tx.saleOrder.update({
        where: { id: saleOrderId },
        data: {
          updatedBy: userId,
          ...(mergedAlternateNote ? { alternateLensNote: mergedAlternateNote } : {}),
        },
        include: {
          customer: { select: { id: true, code: true, name: true } },
        },
      });

      const reservedLabels = eyePicks.map((p) => p.issuedEye).join(' & ');
      await saleOrderStatusService.appendLog(tx, {
        saleOrderId,
        fromStatus: so.status,
        toStatus: so.status,
        remark: alternateLensNote
          ? `Reserved ${reservedLabels} eye stock on order (${alternateLensNote})`
          : `Reserved ${reservedLabels} eye stock on order (awaiting remaining eye)`,
        source: 'INVENTORY',
        userId,
      });

      const issueReadiness = await getIssueEyeReadiness(saleOrderId, so, tx);
      return { ...updated, issueReadiness };
    });
  }

  /** Issue stock and move SO to PRE_QC (log STOCK_ISSUED + PRE_QC) */
  async issueToPreQc(saleOrderId, userId, {
    inventoryItemIds = [],
    rightItemId = null,
    leftItemId = null,
    isAlternate = false,
    locationTrayId = null,
  } = {}) {
    return prisma.$transaction(async (tx) => {
      const parsedLocationTrayId = locationTrayId != null
        ? parseInt(locationTrayId, 10)
        : null;
      if (!parsedLocationTrayId || Number.isNaN(parsedLocationTrayId)) {
        throw new APIError('Tray is required', 400, 'LOCATION_TRAY_REQUIRED');
      }
      const locationTray = await tx.locationTrayMaster.findFirst({
        where: {
          id: parsedLocationTrayId,
          deleteStatus: false,
          activeStatus: true,
        },
      });
      if (!locationTray) {
        throw new APIError('Invalid or inactive tray', 400, 'INVALID_LOCATION_TRAY');
      }

      const { so, alternateLensNote } = await this._loadAndReserveSoEyes(tx, {
        saleOrderId,
        userId,
        inventoryItemIds,
        rightItemId,
        leftItemId,
        isAlternate,
        allowPartial: false,
      });

      const mergedAlternateNote = [so.alternateLensNote, alternateLensNote]
        .filter((part, idx, arr) => part && arr.indexOf(part) === idx)
        .join('; ') || null;

      return saleOrderStatusService.transition({
        tx,
        saleOrderId,
        toStatus: 'PRE_QC',
        userId,
        remark: mergedAlternateNote || 'Stock issued to Pre-QC station',
        source: 'INVENTORY',
        // M2: only ever sets alternateLensNote — never lens_id/coating_id/category_id/pricing.
        // Persist destination Tray on SO; do not move inventory Bin (tray_id).
        extraOrderData: {
          locationTrayId: parsedLocationTrayId,
          ...(mergedAlternateNote ? { alternateLensNote: mergedAlternateNote } : {}),
        },
      });
    });
  }

  async onPoReceiveUpdateSo(poId, cumulativeReceivedQty, userId, tx) {
    const po = await tx.purchaseOrder.findUnique({
      where: { id: poId },
      include: {
        saleOrder: true,
        receipts: {
          where: { deleteStatus: false },
          select: { totalReceivedQty: true, receivedItems: true },
        },
      },
    });
    if (!po?.saleOrderId || !po.saleOrder) return null;

    // Fullness of THIS PO only (may be single-eye after partial QC reject),
    // verifying both ordered eyes were received when per-eye rows exist.
    const poEyeQty =
      (po.rightEye ? 1 : 0) + (po.leftEye ? 1 : 0);
    const requiredQty =
      poEyeQty > 0 ? poEyeQty : parseFloat(po.quantity) || 1;
    const isFull =
      Array.isArray(po.receipts) && po.receipts.length > 0
        ? isPoReceiptComplete(po, po.receipts)
        : cumulativeReceivedQty >= requiredQty;

    if (isFull && po.saleOrder.status === 'PO_RAISED') {
      await saleOrderStatusService.transition({
        tx,
        saleOrderId: po.saleOrderId,
        toStatus: 'PO_RECEIVED',
        userId,
        remark: `PO ${po.poNumber} fully received`,
        source: 'PO',
        referenceType: 'PurchaseOrder',
        referenceId: po.id,
      });
    } else if (!isFull && po.saleOrder.status === 'PO_RAISED') {
      // partial — SO unchanged; PO status handled in PO service
    }
    return po.saleOrder;
  }

  requiredPoQty(order) {
    return requiredPoQty(order);
  }

  /**
   * Live Tracking Kanban — Pre-QC, Fitting, Post-QC, Ready for Dispatch.
   * GET /api/sale-orders/live-tracking
   */
  async getLiveTracking({ search } = {}) {
    const where = {
      deleteStatus: false,
      status: { in: LIVE_TRACKING_STATUSES },
    };

    if (search?.trim()) {
      const searchOr = buildSaleOrderTextSearchOr(search);
      if (searchOr) where.OR = searchOr;
    }

    const orders = await prisma.saleOrder.findMany({
      where,
      orderBy: [{ urgentOrder: 'desc' }, { updatedAt: 'asc' }],
      include: {
        customer: { select: { id: true, code: true, name: true, shopname: true } },
        lensProduct: { select: { id: true, lens_name: true, product_code: true } },
        lensType: { select: { id: true, name: true } },
        coating: { select: { id: true, name: true, short_name: true } },
        category: { select: { id: true, name: true } },
        statusLogs: {
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 8,
          include: {
            createdByUser: { select: { id: true, name: true, username: true } },
          },
        },
      },
    });

    const now = Date.now();
    const data = orders.map((order) => {
      const stageEntry =
        (order.statusLogs || []).find((log) => log.toStatus === order.status) || null;
      const stageEnteredAt = stageEntry?.createdAt || order.updatedAt;
      const timeInStageMs = Math.max(0, now - new Date(stageEnteredAt).getTime());

      return {
        id: order.id,
        orderNo: order.orderNo,
        status: order.status,
        urgentOrder: Boolean(order.urgentOrder),
        orderDate: order.orderDate,
        updatedAt: order.updatedAt,
        customerRefNo: order.customerRefNo,
        itemRefNo: order.itemRefNo,
        mrdRefNo: order.mrdRefNo,
        customer: order.customer,
        lensProduct: order.lensProduct,
        lensType: order.lensType,
        coating: order.coating,
        category: order.category,
        rightEye: Boolean(order.rightEye),
        leftEye: Boolean(order.leftEye),
        type: order.type,
        procurementType: order.procurementType,
        stageEnteredAt,
        timeInStageMs,
        recentStatusLogs: (order.statusLogs || []).slice(0, 5).map((log) => ({
          id: log.id,
          fromStatus: log.fromStatus,
          toStatus: log.toStatus,
          remark: log.remark,
          createdAt: log.createdAt,
          createdByUser: log.createdByUser,
        })),
      };
    });

    const counts = {
      preQc: data.filter((o) => o.status === 'PRE_QC').length,
      fitting: data.filter((o) =>
        ['FITTING_READY', 'IN_FITTING', 'ON_HOLD'].includes(o.status)
      ).length,
      postQc: data.filter((o) => o.status === 'AWAITING_QUALITY').length,
      readyForDispatch: data.filter((o) => o.status === 'READY_FOR_DISPATCH').length,
      total: data.length,
    };

    return { data, counts };
  }
}

export default new SaleOrderWorkflowService();

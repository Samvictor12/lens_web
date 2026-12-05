import prisma from '../config/prisma.js';
import { APIError } from '../middleware/errorHandler.js';
import saleOrderStatusService from './saleOrderStatusService.js';
import { INVENTORY_QUEUE_STATUSES, LIVE_TRACKING_STATUSES } from '../constants/saleOrderStatus.js';
import InventoryService from './inventory.service.js';
import SaleOrderService from './saleOrderService.js';
import {
  createClaimPool,
  softAllocateOrder,
  resolvePoEyes,
} from './softAllocationHelper.js';
import { assertFreeLensApprovedForFulfillment } from '../utils/freeLensApproval.js';
import { buildSaleOrderTextSearchOr } from '../utils/saleOrderSearch.js';
import { resolveAutoInwardLocationAndBin } from '../utils/autoInwardBin.js';
import { resolveBilledPoUnitPrice, sourceLedgerFields } from './inventoryUnitCostLedger.js';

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

/**
 * Run FIFO soft allocation across all waiting queue SOs (oldest first).
 * Returns per-SO result map + aggregate softReservedQty.
 * Does not write reservedStock.
 */
export async function computeQueueSoftAllocation({ procurementType } = {}) {
  const where = {
    deleteStatus: false,
    status: { in: INVENTORY_QUEUE_STATUSES },
  };
  if (procurementType === 'STOCK' || procurementType === 'RX') {
    where.procurementType = procurementType;
  }

  const waitingOrders = await prisma.saleOrder.findMany({
    where,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      rightEye: true,
      leftEye: true,
      createdAt: true,
    },
  });

  const pool = createClaimPool();
  const byOrderId = new Map();
  let softReservedQty = 0;

  for (const order of waitingOrders) {
    try {
      const matches = await saleOrderService.getMatchingInventoryFIFO(order.id, {
        applySoftClaims: false,
      });
      const result = softAllocateOrder(
        order,
        matches.rightEyeMatches || [],
        matches.leftEyeMatches || [],
        pool
      );
      softReservedQty += result.claimedQty;
      byOrderId.set(order.id, result);
    } catch (e) {
      console.error(`Soft allocation failed for SO ${order.id}:`, e);
      byOrderId.set(order.id, {
        isStockAvailable: false,
        shortageRight: Boolean(order.rightEye),
        shortageLeft: Boolean(order.leftEye),
        claimedQty: 0,
      });
    }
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

/**
 * Per-eye readiness from reserved rows already loaded for the SO.
 * @param {object|null} so
 * @param {Array} reserved
 */
export function issueEyeReadinessFromReserved(so, reserved = []) {
  const rightItem =
    reserved.find((i) => i.issuedEye === 'RIGHT') ||
    // Legacy single-eye / single-item without stamp
    (so?.rightEye &&
    !so?.leftEye &&
    reserved.length === 1 &&
    !reserved[0].issuedEye
      ? reserved[0]
      : null);
  const leftItem =
    reserved.find((i) => i.issuedEye === 'LEFT') ||
    (so?.leftEye &&
    !so?.rightEye &&
    reserved.length === 1 &&
    !reserved[0].issuedEye
      ? reserved[0]
      : null);

  // Dual-eye legacy pair: one unstamped reserved item covers both eyes
  if (
    so?.rightEye &&
    so?.leftEye &&
    !rightItem &&
    !leftItem &&
    reserved.length === 1 &&
    !reserved[0].issuedEye
  ) {
    return {
      right: {
        needsIssue: false,
        alreadyHasLens: true,
        reservedItemId: reserved[0].id,
        serialNo: reserved[0].serialNo,
      },
      left: {
        needsIssue: false,
        alreadyHasLens: true,
        reservedItemId: reserved[0].id,
        serialNo: reserved[0].serialNo,
      },
    };
  }

  // Dual-eye legacy: if two unstamped reserved items, treat as both covered
  if (
    so?.rightEye &&
    so?.leftEye &&
    !rightItem &&
    !leftItem &&
    reserved.length >= 2 &&
    reserved.every((i) => !i.issuedEye)
  ) {
    return {
      right: {
        needsIssue: false,
        alreadyHasLens: true,
        reservedItemId: reserved[0].id,
        serialNo: reserved[0].serialNo,
      },
      left: {
        needsIssue: false,
        alreadyHasLens: true,
        reservedItemId: reserved[1].id,
        serialNo: reserved[1].serialNo,
      },
    };
  }

  return {
    right: {
      needsIssue: Boolean(so?.rightEye) && !rightItem,
      alreadyHasLens: Boolean(so?.rightEye) && Boolean(rightItem),
      reservedItemId: rightItem?.id ?? null,
      serialNo: rightItem?.serialNo ?? null,
    },
    left: {
      needsIssue: Boolean(so?.leftEye) && !leftItem,
      alreadyHasLens: Boolean(so?.leftEye) && Boolean(leftItem),
      reservedItemId: leftItem?.id ?? null,
      serialNo: leftItem?.serialNo ?? null,
    },
  };
}

/**
 * Per-eye issue readiness from SO-linked reserved/in-fitting/QC items.
 */
export async function getIssueEyeReadiness(saleOrderId, order = null, db = prisma) {
  const so =
    order ||
    (await db.saleOrder.findUnique({
      where: { id: saleOrderId },
      select: { id: true, rightEye: true, leftEye: true },
    }));

  const reserved = await db.inventoryItem.findMany({
    where: {
      saleOrderId,
      status: { in: ['RESERVED', 'IN_FITTING', 'QUALITY_CHECK'] },
      deleteStatus: false,
    },
    select: {
      id: true,
      serialNo: true,
      issuedEye: true,
      status: true,
    },
  });

  return issueEyeReadinessFromReserved(so, reserved);
}

/**
 * One query for all SOs on the current queue page (avoids N+1).
 * @param {Array<{ id: number, rightEye?: boolean, leftEye?: boolean }>} orders
 */
export async function batchGetIssueEyeReadiness(orders = [], db = prisma) {
  const byOrderId = new Map();
  if (!orders.length) return byOrderId;

  const orderIds = orders.map((o) => o.id).filter((id) => id != null);
  const reserved = await db.inventoryItem.findMany({
    where: {
      saleOrderId: { in: orderIds },
      status: { in: ['RESERVED', 'IN_FITTING', 'QUALITY_CHECK'] },
      deleteStatus: false,
    },
    select: {
      id: true,
      saleOrderId: true,
      serialNo: true,
      issuedEye: true,
      status: true,
    },
  });

  const reservedBySo = new Map();
  for (const row of reserved) {
    const list = reservedBySo.get(row.saleOrderId) || [];
    list.push(row);
    reservedBySo.set(row.saleOrderId, list);
  }

  for (const order of orders) {
    byOrderId.set(
      order.id,
      issueEyeReadinessFromReserved(order, reservedBySo.get(order.id) || [])
    );
  }
  return byOrderId;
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
    procurementType,
    includeAlternateStock = false,
  } = {}) {
    const parsedPage = parseInt(page, 10) || 1;
    const parsedLimit = parseInt(limit, 10) || 50;
    const skip = (parsedPage - 1) * parsedLimit;
    const where = {
      deleteStatus: false,
      status: { in: INVENTORY_QUEUE_STATUSES },
    };

    if (procurementType === 'STOCK' || procurementType === 'RX') {
      where.procurementType = procurementType;
    }

    if (customerId) {
      where.customerId = parseInt(customerId, 10);
    }

    if (lensProductId) {
      where.lens_id = parseInt(lensProductId, 10);
    }

    if (customerRefNo?.trim()) {
      where.customerRefNo = { contains: customerRefNo.trim(), mode: 'insensitive' };
    }

    if (orderNo?.trim()) {
      where.orderNo = { contains: orderNo.trim(), mode: 'insensitive' };
    }

    if (search?.trim()) {
      where.OR = [
        { orderNo: { contains: search.trim(), mode: 'insensitive' } },
        { customerRefNo: { contains: search.trim(), mode: 'insensitive' } },
        { customer: { name: { contains: search.trim(), mode: 'insensitive' } } },
      ];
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
      computeQueueSoftAllocation(
        procurementType === 'STOCK' || procurementType === 'RX'
          ? { procurementType }
          : {}
      ),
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

      const allowedFrom = ['DRAFT', 'PO_CANCELLED'];
      if (!allowedFrom.includes(so.status)) {
        throw new APIError(`Cannot raise PO from status ${so.status}`, 400, 'INVALID_STATUS');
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

      const year = new Date().getFullYear();
      const prefix = `PO-${year}-`;
      const last = await tx.purchaseOrder.findFirst({
        where: { poNumber: { startsWith: prefix } },
        orderBy: { poNumber: 'desc' },
      });
      const next = last ? parseInt(last.poNumber.split('-')[2], 10) + 1 : 1;
      const poNumber = `${prefix}${String(next).padStart(3, '0')}`;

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

      const blockedStatuses = [
        'PO_RECEIVED',
        'PRE_QC',
        'PRE_QC_REJECTED',
        'PRE_QC_SCRAPPED',
        'FITTING_READY',
        'IN_FITTING',
        'ON_HOLD',
        'AWAITING_QUALITY',
        'POST_QC_REJECTED',
        'POST_QC_SCRAPPED',
        'READY_FOR_DISPATCH',
        'READY_FOR_PICKUP',
        'DISPATCHED',
        'DELIVERED',
        'INVOICED',
        'COMPLETED',
      ];
      if (blockedStatuses.includes(so.status)) {
        throw new APIError(`Cannot cancel sale order in status ${so.status}`, 400, 'INVALID_STATUS');
      }

      const activePos = so.purchaseOrders.filter(
        (p) => p.status !== 'CANCELLED' && ACTIVE_PO_STATUSES.includes(p.status)
      );

      if (so.status === 'PO_RAISED' && activePos.length > 0) {
        for (const po of activePos) {
          if ((po.receivedQty || 0) > 0) {
            throw new APIError(
              'Cannot cancel sale order while linked PO has received quantity',
              400,
              'PO_RECEIVED'
            );
          }
          await tx.purchaseOrder.update({
            where: { id: po.id },
            data: { status: 'CANCELLED', updatedBy: userId },
          });
        }
      } else if (activePos.some((p) => (p.receivedQty || 0) > 0)) {
        throw new APIError(
          'Cannot cancel sale order while linked PO has received quantity',
          400,
          'PO_RECEIVED'
        );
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

  /** Issue stock and move SO to PRE_QC (log STOCK_ISSUED + PRE_QC) */
  async issueToPreQc(saleOrderId, userId, {
    inventoryItemIds = [],
    rightItemId = null,
    leftItemId = null,
    isAlternate = false,
    locationTrayId = null,
  } = {}) {
    return prisma.$transaction(async (tx) => {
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

      // Build reservation plan with eye attribution (collapse duplicate keys)
      const eyePicks = [];
      if (needsRight && resolvedRight) {
        eyePicks.push({ itemId: resolvedRight, issuedEye: 'RIGHT' });
      }
      if (needsLeft && resolvedLeft) {
        eyePicks.push({ itemId: resolvedLeft, issuedEye: 'LEFT' });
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

      // M2: capture the picked alternate items' actual product identity (brand,
      // lens name, coating) BEFORE reservation runs, so we can build the
      // substitution note. Does NOT touch so.lens_id/coating_id/category_id/pricing.
      let alternateLensNote = null;
      if (isAlternate) {
        const pickedInventoryItemIds = [
          ...new Set(
            eyePicks
              .map((p) => p.itemId)
              .filter((itemId) => !(typeof itemId === 'string' && itemId.startsWith('rec_')))
              .map((itemId) =>
                typeof itemId === 'string' && itemId.startsWith('inv_')
                  ? parseInt(itemId.replace('inv_', ''), 10)
                  : parseInt(itemId, 10)
              )
          ),
        ];

        if (pickedInventoryItemIds.length > 0) {
          const pickedItems = await tx.inventoryItem.findMany({
            where: { id: { in: pickedInventoryItemIds } },
            include: {
              lensProduct: { include: { brand: true } },
              coating: true,
            },
          });

          const identities = [];
          const seen = new Set();
          for (const item of pickedItems) {
            const brandName = item.lensProduct?.brand?.name || 'Unknown Brand';
            const lensName = item.lensProduct?.lens_name || 'Unknown Lens';
            const coatingName = item.coating?.name || 'No Coating';
            const label = `${brandName} — ${lensName} — ${coatingName}`;
            if (!seen.has(label)) {
              seen.add(label);
              identities.push(label);
            }
          }
          if (identities.length > 0) {
            alternateLensNote = `Changed to new Lens: ${identities.join('; ')}`;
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
              const receiptId = parseInt(itemId.replace('rec_', ''), 10);
              const issuedEye = issuedEyes[i] || issuedEyes[0] || null;

              // 1. Fetch the PurchaseOrderReceipt and its purchaseOrder
              const receipt = await tx.purchaseOrderReceipt.findUnique({
                where: { id: receiptId },
                include: { purchaseOrder: true },
              });
              if (!receipt) throw new APIError('Purchase order receipt not found', 404, 'RECEIPT_NOT_FOUND');
              if (receipt.inwardedQty >= receipt.totalReceivedQty) {
                throw new APIError('Receipt has no pending inward quantity', 400, 'NO_PENDING_QTY');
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

      return saleOrderStatusService.transition({
        tx,
        saleOrderId,
        toStatus: 'PRE_QC',
        userId,
        remark: alternateLensNote || 'Stock issued to Pre-QC station',
        source: 'INVENTORY',
        // M2: only ever sets alternateLensNote — never lens_id/coating_id/category_id/pricing.
        // Persist destination Tray on SO; do not move inventory Bin (tray_id).
        extraOrderData: {
          locationTrayId: parsedLocationTrayId,
          ...(alternateLensNote ? { alternateLensNote } : {}),
        },
      });
    });
  }

  async onPoReceiveUpdateSo(poId, cumulativeReceivedQty, userId, tx) {
    const po = await tx.purchaseOrder.findUnique({
      where: { id: poId },
      include: { saleOrder: true },
    });
    if (!po?.saleOrderId || !po.saleOrder) return null;

    // Fullness of THIS PO only (may be single-eye after partial QC reject).
    // Do NOT compare against the SO's full L+R pair — that blocked PO_RECEIVED
    // when a replacement PO ordered only the rejected eye.
    const poEyeQty =
      (po.rightEye ? 1 : 0) + (po.leftEye ? 1 : 0);
    const requiredQty =
      poEyeQty > 0 ? poEyeQty : parseFloat(po.quantity) || 1;
    const isFull = cumulativeReceivedQty >= requiredQty;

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

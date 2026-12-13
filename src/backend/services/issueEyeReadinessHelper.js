import prisma from '../config/prisma.js';

/**
 * Per-eye issue readiness from reserved/in-fitting/QC inventory rows already loaded for an SO.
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
 * Batch-load per-eye issue readiness for multiple SOs in one query (avoids N+1).
 * @param {Array<{ id: number, rightEye?: boolean, leftEye?: boolean }>} orders
 */
export async function batchGetIssueEyeReadiness(orders = [], db = prisma) {
  const byOrderId = new Map();
  if (!orders.length) return byOrderId;

  const orderIds = orders.map((o) => o.id).filter((id) => id != null);
  const reserved = orderIds.length
    ? await db.inventoryItem.findMany({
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
      })
    : [];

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

/**
 * Mask out eyes that already have a hard-reserved lens so FIFO soft allocation
 * only claims stock for eyes still needing issue.
 */
export function applyEyeReadinessToSoftOrder(order, readiness) {
  return {
    ...order,
    rightEye: Boolean(order?.rightEye) && !readiness?.right?.alreadyHasLens,
    leftEye: Boolean(order?.leftEye) && !readiness?.left?.alreadyHasLens,
  };
}

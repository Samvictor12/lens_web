/** Shared PO payable / payment-status helpers (vendor payments + PO stage sync). */

export function round2(n) {
  return Math.round(parseFloat(n) * 100) / 100;
}

/** Payable for vendor payment — PO header value set at payment time, not from receipts. */
export function computePayableAmount(po) {
  return round2(parseFloat(po.totalValue) || 0);
}

export const PO_PAYABLE_SELECT = {
  id: true,
  poNumber: true,
  totalValue: true,
  subtotal: true,
  taxAmount: true,
  unitPrice: true,
  quantity: true,
  receivedQty: true,
  status: true,
  orderDate: true,
  expectedDeliveryDate: true,
  vendorId: true,
  lens_id: true,
  supplierInvoiceNo: true,
  saleOrderId: true,
  rightEye: true,
  leftEye: true,
};

/** Required receive qty: 1 per eye for SO-linked POs, else PO quantity */
export function requiredReceiveQty(po) {
  if (po.saleOrderId) {
    let qty = 0;
    if (po.rightEye) qty += 1;
    if (po.leftEye) qty += 1;
    return qty || 1;
  }
  return parseFloat(po.quantity) || 1;
}

/**
 * Determine whether cumulative receipts satisfy full receipt completion.
 * For SO-linked Single POs using per-eye rows (single_R / single_L), both ordered
 * eyes must receive at least 1 unit so receiving R=2 / L=0 stays PO_PARTIAL_RECEIVED.
 */
export function isPoReceiptComplete(po, receipts = []) {
  const totalReceived = (receipts || []).reduce(
    (sum, r) => sum + (parseFloat(r?.totalReceivedQty) || 0),
    0
  );

  if (po?.saleOrderId && po?.orderType !== 'Bulk' && (po?.rightEye || po?.leftEye)) {
    let rQty = 0;
    let lQty = 0;
    let hasPerEyeRows = false;
    let hasLegacyNonEyeRows = false;

    for (const r of receipts || []) {
      const items = Array.isArray(r?.receivedItems) ? r.receivedItems : [];
      if (items.length === 0) {
        if ((parseFloat(r?.totalReceivedQty) || 0) > 0) hasLegacyNonEyeRows = true;
        continue;
      }
      for (const item of items) {
        const qty = parseFloat(item?.receivedQty) || 0;
        if (qty <= 0) continue;
        if (item?.key === 'single_R' || (item?.eye === 'R' && !item?.key)) {
          hasPerEyeRows = true;
          rQty += qty;
        } else if (item?.key === 'single_L' || (item?.eye === 'L' && !item?.key)) {
          hasPerEyeRows = true;
          lQty += qty;
        } else {
          hasLegacyNonEyeRows = true;
        }
      }
    }

    if (hasPerEyeRows && !hasLegacyNonEyeRows) {
      const needR = po.rightEye ? rQty >= 1 - 0.001 : true;
      const needL = po.leftEye ? lQty >= 1 - 0.001 : true;
      return needR && needL;
    }
  }

  const required = requiredReceiveQty(po);
  return totalReceived >= required - 0.001;
}

/** Revert PO status after removal from a vendor bill (based on received & inwarded qty). */
export function poStatusAfterBillRemoval(po) {
  const received = parseFloat(po.receivedQty) || 0;
  if (received <= 0) return 'DRAFT';
  if (Array.isArray(po.receipts) && po.receipts.length > 0) {
    const totalInwarded = po.receipts.reduce((s, r) => s + (parseFloat(r.inwardedQty) || 0), 0);
    const totalReceiptQty = po.receipts.reduce((s, r) => s + (parseFloat(r.totalReceivedQty) || 0), 0);
    if (totalReceiptQty > 0 && totalInwarded + 0.001 >= totalReceiptQty) {
      return 'CLOSED';
    }
    return isPoReceiptComplete(po, po.receipts) ? 'RECEIVED' : 'PO_PARTIAL_RECEIVED';
  }
  const required = requiredReceiveQty(po);
  if (received >= required - 0.001) return 'RECEIVED';
  return 'PO_PARTIAL_RECEIVED';
}

/** POs eligible for vendor payment (received, not yet fully paid to vendor). */
export const PO_PAYMENT_ELIGIBLE_STATUSES = ['PO_PARTIAL_RECEIVED', 'RECEIVED', 'INVOICE_RECEIVED'];

/** POs eligible for new Vendor Invoice registration (excludes INVOICE_RECEIVED / PAID / CANCELLED). */
export const PO_VENDOR_INVOICE_ELIGIBLE_STATUSES = ['PO_PARTIAL_RECEIVED', 'RECEIVED', 'CLOSED'];

/** List filter: POs not yet vendor-billed (Pending + Partial + Full Received + Inwarded Closed). */
export const PO_UNBILLED_LIST_STATUSES = ['DRAFT', 'PO_PARTIAL_RECEIVED', 'RECEIVED', 'CLOSED'];

/** PO statuses where receipt editing is permanently blocked (billing registered, paid, or cancelled). */
export const RECEIPT_EDIT_BLOCKED_STATUSES = ['INVOICE_RECEIVED', 'PAID', 'CANCELLED'];

/** True when PO already has at least one non-cancelled VendorInvoice linked. */
export async function hasActiveVendorInvoice(client, poId) {
  if (!poId) return false;
  const link = await client.vendorInvoiceItem.findFirst({
    where: {
      purchaseOrderId: poId,
      vendorInvoice: { deleteStatus: false, status: { not: 'CANCELLED' } },
    },
    select: { id: true },
  });
  return Boolean(link);
}

/** Aggregate PO header pricing across active receipts. */
export function summarizeReceiptsPricing(receipts = []) {
  const totalReceivedQty = receipts.reduce(
    (sum, r) => sum + (parseFloat(r.totalReceivedQty) || 0),
    0
  );
  const subtotal = round2(
    receipts.reduce((sum, r) => sum + (parseFloat(r.subtotal) || 0), 0)
  );
  const taxAmount = round2(
    receipts.reduce((sum, r) => sum + (parseFloat(r.taxAmount) || 0), 0)
  );
  const totalValue = round2(
    receipts.reduce((sum, r) => sum + (parseFloat(r.totalValue) || 0), 0)
  );
  const unitPrice = totalReceivedQty > 0 ? subtotal / totalReceivedQty : 0;
  return {
    totalReceivedQty,
    subtotal,
    taxAmount,
    totalValue,
    unitPrice,
  };
}

/** True when PO already has a legacy/Excel supplier invoice mark. */
export function hasSupplierInvoiceNo(po) {
  return !!(po?.supplierInvoiceNo && String(po.supplierInvoiceNo).trim());
}

/**
 * After vendor payment: set status to PAID only when fully paid (no partial-paid stage).
 * Partial payments leave PO at PO_PARTIAL_RECEIVED / RECEIVED.
 */
export async function syncPoPaidStatus(tx, poIds, userId) {
  if (!poIds?.length) return;

  const uniqueIds = [...new Set(poIds.map((id) => parseInt(id)).filter(Boolean))];
  const pos = await tx.purchaseOrder.findMany({
    where: { id: { in: uniqueIds }, deleteStatus: false },
    select: PO_PAYABLE_SELECT,
  });

  if (!pos.length) return;

  const [allocations] = await Promise.all([
    tx.vendorPaymentVoucherItem.findMany({
      where: {
        purchaseOrderId: { in: uniqueIds },
        voucher: { cancelledStatus: false, delete_status: false },
      },
      select: { purchaseOrderId: true, allocatedAmount: true },
    }),
  ]);

  const paidByPo = allocations.reduce((acc, a) => {
    acc[a.purchaseOrderId] = (acc[a.purchaseOrderId] || 0) + parseFloat(a.allocatedAmount);
    return acc;
  }, {});

  for (const po of pos) {
    if (po.status === 'PAID' || po.status === 'CANCELLED') continue;
    if (!PO_PAYMENT_ELIGIBLE_STATUSES.includes(po.status)) continue;

    const payable = computePayableAmount(po);
    const paid = paidByPo[po.id] || 0;

    if (payable > 0.01 && paid >= payable - 0.01) {
      await tx.purchaseOrder.update({
        where: { id: po.id },
        data: { status: 'PAID', updatedBy: userId },
      });
    }
  }
}

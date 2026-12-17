import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockTx = {
  purchaseOrderReceipt: {
    create: vi.fn(),
  },
  purchaseOrder: {
    update: vi.fn(),
  },
};

const mockPrisma = {
  purchaseOrder: {
    findUnique: vi.fn(),
    update: vi.fn(),
  },
  purchaseOrderReceipt: {
    findFirst: vi.fn(),
    update: vi.fn(),
    findMany: vi.fn(),
  },
  purchaseReceiptLog: {
    create: vi.fn(),
  },
  vendorInvoiceItem: {
    findFirst: vi.fn(),
  },
  inventoryItem: {
    update: vi.fn(),
    updateMany: vi.fn(),
  },
  inventoryTransaction: {
    update: vi.fn(),
    updateMany: vi.fn(),
  },
  $transaction: vi.fn(async (arg) => {
    if (typeof arg === 'function') return arg(mockTx);
    return Promise.all(arg);
  }),
};

vi.mock('../config/prisma.js', () => ({
  default: mockPrisma,
}));

vi.mock('./inventory.service.js', () => ({
  default: class InventoryServiceMock {},
}));

const {
  PO_VENDOR_INVOICE_ELIGIBLE_STATUSES,
  PO_UNBILLED_LIST_STATUSES,
  RECEIPT_EDIT_BLOCKED_STATUSES,
  poStatusAfterBillRemoval,
  summarizeReceiptsPricing,
  isPoReceiptComplete,
} = await import('../utils/poPayable.js');

const {
  VENDOR_BILL_ELIGIBLE_STATUSES,
  canAdminEditReceipt,
  isReceiptEditBlocked,
  canReceivePurchaseOrder,
} = await import('../../pages/PurchaseOrder/PurchaseOrder.constants.js');

const { default: purchaseOrderService } = await import('../services/purchaseOrderService.js');

const adminUser = { id: 1, role_id: 1, role: { id: 1, name: 'Admin' } };
const staffUser = { id: 2, role_id: 2, role: { id: 2, name: 'Staff' } };

const makePoWithReceipt = (poOverrides = {}, receiptOverrides = {}, extraReceipts = []) => {
  const mainReceipt = {
    id: 101,
    receiptNumber: 'REC-0001',
    purchaseOrderId: 50,
    receivedDate: new Date('2026-12-10T00:00:00Z'),
    actualDeliveryDate: new Date('2026-12-11T00:00:00Z'),
    receivedItems: [
      { key: 'single_R', eye: 'R', spherical: '-1.00', cylindrical: '0.00', orderedQty: 1, receivedQty: 1, unitPrice: 240 },
      { key: 'single_L', eye: 'L', spherical: '-1.50', cylindrical: '0.00', orderedQty: 1, receivedQty: 1, unitPrice: 240 },
    ],
    totalReceivedQty: 2,
    unitPrice: 240,
    subtotal: 480,
    taxAmount: 24,
    totalValue: 504,
    supplierInvoiceNo: 'OLD-INV-01',
    purchaseType: 'Local',
    placeOfSupply: 'NASHIK - Maharashtra',
    itemDescription: 'SO-2026-053',
    notes: 'Initial note',
    inwardedQty: 2,
    deleteStatus: false,
    ...receiptOverrides,
  };

  return {
    id: 50,
    poNumber: 'PO-2026-12-0050',
    vendorId: 7,
    saleOrderId: 99,
    rightEye: true,
    leftEye: true,
    quantity: 2,
    receivedQty: 2,
    unitPrice: 240,
    subtotal: 480,
    taxAmount: 24,
    totalValue: 504,
    supplierInvoiceNo: null,
    status: 'RECEIVED',
    deleteStatus: false,
    receipts: [mainReceipt, ...extraReceipts],
    ...poOverrides,
  };
};

describe('View Receipt Admin Edit — Backend & Eligibility Rules', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.vendorInvoiceItem.findFirst.mockResolvedValue(null);
    mockPrisma.purchaseOrderReceipt.update.mockImplementation(async ({ where, data }) => ({
      id: where.id,
      receiptNumber: 'REC-0001',
      ...data,
    }));
    mockPrisma.purchaseOrder.update.mockImplementation(async ({ where, data }) => ({
      id: where.id,
      ...data,
    }));
    mockPrisma.purchaseReceiptLog.create.mockImplementation(async ({ data }) => ({
      id: 900,
      ...data,
    }));
  });

  it('rejects non-Admin users with 403', async () => {
    await expect(
      purchaseOrderService.updateReceipt(50, 101, {
        subtotal: 500,
        taxAmount: 25,
        totalValue: 525,
        user: staffUser,
        updatedBy: staffUser.id,
      })
    ).rejects.toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });

    expect(mockPrisma.purchaseOrder.findUnique).not.toHaveBeenCalled();
  });

  it('blocks INVOICE_RECEIVED, PAID, and CANCELLED POs', async () => {
    for (const status of RECEIPT_EDIT_BLOCKED_STATUSES) {
      mockPrisma.purchaseOrder.findUnique.mockResolvedValueOnce(makePoWithReceipt({ status }));
      await expect(
        purchaseOrderService.updateReceipt(50, 101, {
          subtotal: 500,
          taxAmount: 25,
          totalValue: 525,
          user: adminUser,
          updatedBy: adminUser.id,
        })
      ).rejects.toMatchObject({ statusCode: 400, code: 'PO_RECEIPT_LOCKED' });
    }
  });

  it('blocks edit when an active VendorInvoiceItem already exists', async () => {
    mockPrisma.purchaseOrder.findUnique.mockResolvedValueOnce(
      makePoWithReceipt({ status: 'CLOSED' })
    );
    mockPrisma.vendorInvoiceItem.findFirst.mockResolvedValueOnce({ id: 77 });

    await expect(
      purchaseOrderService.updateReceipt(50, 101, {
        subtotal: 500,
        taxAmount: 25,
        totalValue: 525,
        user: adminUser,
        updatedBy: adminUser.id,
      })
    ).rejects.toMatchObject({ statusCode: 400, code: 'PO_ALREADY_INVOICED' });
  });

  it('rejects any attempt to edit Receiving Quantities', async () => {
    mockPrisma.purchaseOrder.findUnique.mockResolvedValue(makePoWithReceipt({ status: 'CLOSED' }));

    await expect(
      purchaseOrderService.updateReceipt(50, 101, {
        subtotal: 500,
        taxAmount: 25,
        totalValue: 525,
        receivedItems: [
          { key: 'single_R', receivedQty: 2 },
          { key: 'single_L', receivedQty: 1 },
        ],
        priceAndInvoiceOnly: true,
        user: adminUser,
        updatedBy: adminUser.id,
      })
    ).rejects.toMatchObject({ statusCode: 400, code: 'RECEIPT_QTY_LOCKED' });

    // Even same total (2) with shifted per-eye qty (2 vs 0) must be blocked
    await expect(
      purchaseOrderService.updateReceipt(50, 101, {
        subtotal: 500,
        taxAmount: 25,
        totalValue: 525,
        receivedItems: [
          { key: 'single_R', receivedQty: 2 },
          { key: 'single_L', receivedQty: 0 },
        ],
        priceAndInvoiceOnly: true,
        user: adminUser,
        updatedBy: adminUser.id,
      })
    ).rejects.toMatchObject({ statusCode: 400, code: 'RECEIPT_QTY_LOCKED' });
  });

  it('allows Admin to edit CLOSED receipt pricing & invoice details while preserving CLOSED, locking qty, keeping po.supplierInvoiceNo empty, and leaving inventory cost untouched', async () => {
    mockPrisma.purchaseOrder.findUnique.mockResolvedValueOnce(
      makePoWithReceipt({ status: 'CLOSED' })
    );

    const result = await purchaseOrderService.updateReceipt(50, 101, {
      actualDeliveryDate: '2026-12-14',
      notes: 'Corrected vendor rate',
      subtotal: 600,
      taxAmount: 30,
      totalValue: 630,
      supplierInvoiceNo: 'BL-999/26',
      purchaseType: 'Interstate',
      placeOfSupply: 'Mumbai - Maharashtra',
      itemDescription: 'Updated desc',
      receivedItems: [
        { key: 'single_R', receivedQty: 1, unitPrice: 300 },
        { key: 'single_L', receivedQty: 1, unitPrice: 300 },
      ],
      priceAndInvoiceOnly: true,
      user: adminUser,
      updatedBy: adminUser.id,
    });

    expect(result.poStatus).toBe('CLOSED');

    const receiptUpdateCall = mockPrisma.purchaseOrderReceipt.update.mock.calls[0][0];
    expect(receiptUpdateCall.data).toMatchObject({
      totalReceivedQty: 2,
      unitPrice: 300,
      subtotal: 600,
      taxAmount: 30,
      totalValue: 630,
      supplierInvoiceNo: 'BL-999/26',
      purchaseType: 'Interstate',
      placeOfSupply: 'Mumbai - Maharashtra',
      itemDescription: 'Updated desc',
      notes: 'Corrected vendor rate',
    });
    expect(receiptUpdateCall.data.receivedItems).toEqual([
      expect.objectContaining({ key: 'single_R', receivedQty: 1, unitPrice: 300 }),
      expect.objectContaining({ key: 'single_L', receivedQty: 1, unitPrice: 300 }),
    ]);

    const poUpdateCall = mockPrisma.purchaseOrder.update.mock.calls[0][0];
    expect(poUpdateCall.data).toMatchObject({
      status: 'CLOSED',
      receivedQty: 2,
      unitPrice: 300,
      subtotal: 600,
      taxAmount: 30,
      totalValue: 630,
      purchaseType: 'Interstate',
      placeOfSupply: 'Mumbai - Maharashtra',
      itemDescription: 'Updated desc',
    });
    // po.supplierInvoiceNo MUST stay unset until Register Vendor Invoice
    expect(poUpdateCall.data).not.toHaveProperty('supplierInvoiceNo');
    // Option A: inventory cost is untouched until Vendor Invoice push
    expect(mockPrisma.inventoryItem.update).not.toHaveBeenCalled();
    expect(mockPrisma.inventoryItem.updateMany).not.toHaveBeenCalled();
    expect(mockPrisma.inventoryTransaction.update).not.toHaveBeenCalled();
    expect(mockPrisma.inventoryTransaction.updateMany).not.toHaveBeenCalled();
    expect(mockPrisma.purchaseReceiptLog.create).toHaveBeenCalledTimes(1);
  });

  it('aggregates multiple partial receipts into PurchaseOrder totals and handles zero price cleanly', async () => {
    const secondReceipt = {
      id: 102,
      receiptNumber: 'REC-0002',
      purchaseOrderId: 50,
      receivedItems: [{ key: 'single_L', receivedQty: 1, unitPrice: 200 }],
      totalReceivedQty: 1,
      unitPrice: 200,
      subtotal: 200,
      taxAmount: 10,
      totalValue: 210,
      deleteStatus: false,
    };

    mockPrisma.purchaseOrder.findUnique.mockResolvedValueOnce(
      makePoWithReceipt(
        { status: 'RECEIVED' },
        {
          totalReceivedQty: 1,
          receivedItems: [{ key: 'single_R', receivedQty: 1, unitPrice: 240 }],
          subtotal: 240,
          taxAmount: 12,
          totalValue: 252,
        },
        [secondReceipt]
      )
    );

    await purchaseOrderService.updateReceipt(50, 101, {
      subtotal: 0,
      taxAmount: 0,
      totalValue: 0,
      priceAndInvoiceOnly: true,
      user: adminUser,
      updatedBy: adminUser.id,
    });

    const poUpdateCall = mockPrisma.purchaseOrder.update.mock.calls[0][0];
    expect(poUpdateCall.data).toMatchObject({
      subtotal: 200,
      taxAmount: 10,
      totalValue: 210,
      unitPrice: 100, // 200 / (1 + 1)
    });
  });

  it('receivePurchaseOrder stores supplierInvoiceNo on receipt only without prematurely blocking po.supplierInvoiceNo', async () => {
    mockPrisma.purchaseOrder.findUnique.mockResolvedValueOnce({
      id: 60,
      vendorId: 7,
      saleOrderId: null,
      quantity: 2,
      status: 'DRAFT',
      receipts: [],
      vendor: { id: 7, code: 'V01', ledgerId: 11 },
    });
    mockPrisma.purchaseOrderReceipt.findFirst.mockResolvedValueOnce(null);
    mockTx.purchaseOrderReceipt.create.mockResolvedValueOnce({
      id: 201,
      receiptNumber: 'REC-0001',
    });
    mockTx.purchaseOrder.update.mockResolvedValueOnce({ id: 60 });
    mockPrisma.purchaseReceiptLog.create.mockResolvedValueOnce({ id: 1 });

    await purchaseOrderService.receivePurchaseOrder(60, {
      receivedItems: [{ key: 'bulk_1', receivedQty: 2, unitPrice: 240 }],
      unitPrice: 240,
      subtotal: 480,
      taxAmount: 24,
      totalValue: 504,
      supplierInvoiceNo: 'VEND-INV-77',
      purchaseType: 'Local',
      createdBy: 1,
    });

    const receiptCreateData = mockTx.purchaseOrderReceipt.create.mock.calls[0][0].data;
    expect(receiptCreateData.supplierInvoiceNo).toBe('VEND-INV-77');

    const poUpdateData = mockTx.purchaseOrder.update.mock.calls[0][0].data;
    expect(poUpdateData).not.toHaveProperty('supplierInvoiceNo');
    expect(poUpdateData).toMatchObject({
      status: 'RECEIVED',
      subtotal: 480,
      taxAmount: 24,
      totalValue: 504,
      unitPrice: 240,
    });
  });
});

describe('CLOSED Vendor Bill Eligibility & View Receipt UI Guards', () => {
  it('includes CLOSED in unbilled and vendor bill eligible status lists', () => {
    expect(PO_VENDOR_INVOICE_ELIGIBLE_STATUSES).toEqual(['PO_PARTIAL_RECEIVED', 'RECEIVED', 'CLOSED']);
    expect(PO_UNBILLED_LIST_STATUSES).toEqual(['DRAFT', 'PO_PARTIAL_RECEIVED', 'RECEIVED', 'CLOSED']);
    expect(VENDOR_BILL_ELIGIBLE_STATUSES).toEqual(['PO_PARTIAL_RECEIVED', 'RECEIVED', 'CLOSED']);
  });

  it('restores CLOSED status on bill removal when all received qty is inwarded', () => {
    expect(
      poStatusAfterBillRemoval({
        receivedQty: 2,
        quantity: 2,
        receipts: [{ totalReceivedQty: 2, inwardedQty: 2 }],
      })
    ).toBe('CLOSED');

    expect(
      poStatusAfterBillRemoval({
        receivedQty: 2,
        quantity: 2,
        receipts: [{ totalReceivedQty: 2, inwardedQty: 0 }],
      })
    ).toBe('RECEIVED');
  });

  it('summarizes multiple receipts cleanly', () => {
    expect(
      summarizeReceiptsPricing([
        { totalReceivedQty: 2, subtotal: 400, taxAmount: 20, totalValue: 420 },
        { totalReceivedQty: 2, subtotal: 600, taxAmount: 30, totalValue: 630 },
      ])
    ).toEqual({
      totalReceivedQty: 4,
      subtotal: 1000,
      taxAmount: 50,
      totalValue: 1050,
      unitPrice: 250,
    });
  });

  it('controls View Receipt Admin Edit visibility & blocks billing/terminal states', () => {
    const receipt = { id: 101 };
    expect(
      canAdminEditReceipt({ po: { status: 'RECEIVED' }, user: adminUser, receipt, hasVendorInvoice: false })
    ).toBe(true);
    expect(
      canAdminEditReceipt({ po: { status: 'CLOSED' }, user: adminUser, receipt, hasVendorInvoice: false })
    ).toBe(true);
    expect(
      canAdminEditReceipt({ po: { status: 'PO_PARTIAL_RECEIVED' }, user: adminUser, receipt, hasVendorInvoice: false })
    ).toBe(true);

    expect(
      canAdminEditReceipt({ po: { status: 'RECEIVED' }, user: staffUser, receipt, hasVendorInvoice: false })
    ).toBe(false);
    expect(
      canAdminEditReceipt({ po: { status: 'INVOICE_RECEIVED' }, user: adminUser, receipt, hasVendorInvoice: false })
    ).toBe(false);
    expect(
      canAdminEditReceipt({ po: { status: 'PAID' }, user: adminUser, receipt, hasVendorInvoice: false })
    ).toBe(false);
    expect(
      canAdminEditReceipt({ po: { status: 'CANCELLED' }, user: adminUser, receipt, hasVendorInvoice: false })
    ).toBe(false);
    expect(
      canAdminEditReceipt({ po: { status: 'CLOSED' }, user: adminUser, receipt, hasVendorInvoice: true })
    ).toBe(false);

    expect(isReceiptEditBlocked({ po: { status: 'INVOICE_RECEIVED' } })).toBe(true);
    expect(isReceiptEditBlocked({ po: { status: 'CLOSED' }, hasVendorInvoice: false })).toBe(false);
    expect(isReceiptEditBlocked({ po: { status: 'CLOSED' }, hasVendorInvoice: true })).toBe(true);
  });

  it('requires both ordered eyes on SO-linked per-eye PO receipts before marking RECEIVED', () => {
    const pairPo = {
      id: 70,
      saleOrderId: 99,
      orderType: 'Single',
      rightEye: true,
      leftEye: true,
      quantity: 2,
    };

    // Receiving R=2, L=0 on a pair PO must stay incomplete despite qty sum >= 2
    expect(
      isPoReceiptComplete(pairPo, [
        { totalReceivedQty: 2, receivedItems: [{ key: 'single_R', receivedQty: 2 }] },
      ])
    ).toBe(false);

    // UI Receive button remains available on PO_PARTIAL_RECEIVED even when receivedQty >= quantity
    expect(
      canReceivePurchaseOrder({ status: 'PO_PARTIAL_RECEIVED', quantity: 2, receivedQty: 2 })
    ).toBe(true);

    // Completing L in a second receipt marks it complete
    expect(
      isPoReceiptComplete(pairPo, [
        { totalReceivedQty: 2, receivedItems: [{ key: 'single_R', receivedQty: 2 }] },
        { totalReceivedQty: 1, receivedItems: [{ key: 'single_L', receivedQty: 1 }] },
      ])
    ).toBe(true);

    // Legacy receipts without per-eye keys fall back to required qty
    expect(
      isPoReceiptComplete(pairPo, [{ totalReceivedQty: 2, receivedItems: [{ receivedQty: 2 }] }])
    ).toBe(true);
  });
});

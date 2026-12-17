import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  DEFAULT_COURIER_GST_PERCENT,
  getDefaultCourierGstPercent,
  resolveInitialCourierGstPercent,
  computeVendorInvoiceTotals,
} from '../../../pages/Accounting/VendorPayments/vendorInvoiceFormHelpers.js';

const mockPostVendorInvoice = vi.fn().mockResolvedValue({});
const mockPostReversingTransaction = vi.fn().mockResolvedValue({});
const mockSyncInward = vi.fn().mockResolvedValue({});

const mockTx = {
  purchaseOrder: {
    update: vi.fn().mockResolvedValue({}),
  },
  vendorInvoice: {
    create: vi.fn(),
    update: vi.fn(),
  },
  vendorInvoiceItem: {
    update: vi.fn().mockResolvedValue({}),
    create: vi.fn().mockResolvedValue({}),
    deleteMany: vi.fn().mockResolvedValue({}),
  },
  vendor: {
    findFirst: vi.fn(),
  },
  financialTransaction: {
    findFirst: vi.fn().mockResolvedValue(null),
  },
};

const mockPrisma = {
  vendorInvoice: {
    findFirst: vi.fn(),
  },
  purchaseOrder: {
    findMany: vi.fn(),
  },
  vendorInvoiceItem: {
    findMany: vi.fn().mockResolvedValue([]),
  },
  vendor: {
    findFirst: vi.fn(),
  },
  $transaction: vi.fn(async (cb) => cb(mockTx)),
};

vi.mock('../../config/prisma.js', () => ({
  default: mockPrisma,
}));
vi.mock('../../services/accountingService.js', () => ({
  postVendorInvoice: mockPostVendorInvoice,
  postReversingTransaction: mockPostReversingTransaction,
}));
vi.mock('../../services/inventoryUnitCostLedger.js', () => ({
  syncInwardPoPricesFromVendorBill: mockSyncInward,
}));

const {
  default: vendorInvoiceService,
  resolveCourierAmounts,
} = await import('../../services/vendorInvoiceService.js');

describe('Register Vendor Invoice — Courier GST calculation & persistence', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.vendorInvoice.findFirst.mockResolvedValue(null);
    mockPrisma.vendorInvoiceItem.findMany.mockResolvedValue([]);
    mockPrisma.vendor.findFirst.mockResolvedValue({
      id: 7,
      code: 'V-007',
      ledgerId: 50,
      credit_days: 30,
    });
    mockTx.vendor.findFirst.mockResolvedValue({
      id: 7,
      code: 'V-007',
      ledgerId: 50,
    });
    mockPrisma.purchaseOrder.findMany.mockResolvedValue([
      {
        id: 11,
        poNumber: 'PO-2026-12-0011',
        status: 'RECEIVED',
        supplierInvoiceNo: null,
        totalValue: 1050,
        subtotal: 1000,
        taxAmount: 50,
        quantity: 1,
        receivedQty: 1,
      },
    ]);
  });

  it('defaults Courier GST to 18%, preserves 0% on legacy courier bills, and calculates combined totals', () => {
    expect(DEFAULT_COURIER_GST_PERCENT).toBe('18');
    expect(
      getDefaultCourierGstPercent([
        { id: '0', name: 'GST 0%', value: 0 },
        { id: '18', name: 'GST 18%', value: 18 },
      ])
    ).toBe('18');
    expect(getDefaultCourierGstPercent([{ id: '5', name: 'GST 5%', value: 5 }])).toBe('');

    // New bill defaults to 18%
    expect(resolveInitialCourierGstPercent(null)).toBe('18');
    // Saved bill restores exact Decimal rate
    expect(
      resolveInitialCourierGstPercent({
        courierCharges: '100.00',
        courierGstPercent: '18.00',
        courierTaxAmount: '18.00',
      })
    ).toBe('18');
    // Pre-existing legacy bill with courier > 0 and no stored GST preserves 0%
    expect(
      resolveInitialCourierGstPercent({
        courierCharges: '150.00',
        courierGstPercent: null,
        courierTaxAmount: '0.00',
      })
    ).toBe('0');

    // Combined totals calculation
    const totals = computeVendorInvoiceTotals({
      selectedPOs: [{ id: 11 }],
      poLines: { 11: { subtotalAmount: '1000', gstPercent: '5', taxAmount: '50' } },
      courierCharges: '100',
      courierGstPercent: '18',
    });
    expect(totals).toEqual({
      subtotal: 1000,
      tax: 50,
      courier: 100,
      courierGstPercent: 18,
      courierTax: 18,
      courierTotal: 118,
      linesTotal: 1050,
      total: 1168,
    });

    // Clearing GST sets courierTax = 0
    const cleared = computeVendorInvoiceTotals({
      selectedPOs: [{ id: 11 }],
      poLines: { 11: { subtotalAmount: '1000', gstPercent: '5', taxAmount: '50' } },
      courierCharges: '100',
      courierGstPercent: '',
    });
    expect(cleared.courierTax).toBe(0);
    expect(cleared.courierTotal).toBe(100);
    expect(cleared.total).toBe(1150);
  });

  it('resolveCourierAmounts validates bounds and calculates courier tax accurately', () => {
    expect(resolveCourierAmounts(100, 18)).toEqual({
      courierCharges: 100,
      courierGstPercent: 18,
      courierTaxAmount: 18,
    });
    expect(resolveCourierAmounts(0, 18)).toEqual({
      courierCharges: 0,
      courierGstPercent: 18,
      courierTaxAmount: 0,
    });
    expect(resolveCourierAmounts(100, null)).toEqual({
      courierCharges: 100,
      courierGstPercent: null,
      courierTaxAmount: 0,
    });
    expect(() => resolveCourierAmounts(-10, 18)).toThrow(/negative/i);
    expect(() => resolveCourierAmounts(100, 150)).toThrow(/between 0 and 100/i);
  });

  it('create persists courierGstPercent/courierTaxAmount and posts combined taxAmount to accounting', async () => {
    mockTx.vendorInvoice.create.mockImplementation(async ({ data }) => ({
      id: 99,
      ...data,
    }));

    const created = await vendorInvoiceService.create(
      {
        vendorId: 7,
        supplierInvoiceNo: 'SUP-INV-101',
        invoiceDate: '2026-12-17',
        courierCharges: 100,
        courierGstPercent: 18,
        items: [{ purchaseOrderId: 11, subtotalAmount: 1000, taxAmount: 50 }],
      },
      1,
      { filename: 'bill.pdf' }
    );

    expect(created.courierCharges).toBe(100);
    expect(created.courierGstPercent).toBe(18);
    expect(created.courierTaxAmount).toBe(18);
    expect(created.subtotalAmount).toBe(1000);
    expect(created.taxAmount).toBe(68);
    expect(created.totalAmount).toBe(1168);

    expect(mockPostVendorInvoice).toHaveBeenCalledTimes(1);
    expect(mockPostVendorInvoice.mock.calls[0][1]).toMatchObject({
      vendorInvoiceId: 99,
      subtotal: 1000,
      taxAmount: 68,
      totalAmount: 1168,
    });
  });

  it('update recalculates courier GST, reverses prior GL txn, and re-posts updated taxAmount', async () => {
    mockPrisma.vendorInvoice.findFirst.mockResolvedValue({
      id: 99,
      invoiceNumber: 'VINV-2026-0099',
      vendorId: 7,
      supplierInvoiceNo: 'SUP-INV-101',
      invoiceDate: new Date('2026-12-17T06:30:00Z'),
      subtotalAmount: '1000.00',
      taxAmount: '50.00',
      totalAmount: '1150.00',
      courierCharges: '100.00',
      courierGstPercent: null,
      courierTaxAmount: '0.00',
      paidAmount: '0.00',
      invoiceCopyPath: '/uploads/vendor-invoices/bill.pdf',
      notes: null,
      status: 'OUTSTANDING',
      items: [
        {
          id: 501,
          purchaseOrderId: 11,
          purchaseOrder: {
            id: 11,
            poNumber: 'PO-2026-12-0011',
            status: 'INVOICE_RECEIVED',
            receipts: [{ inwardedQty: 1, totalReceivedQty: 1 }],
          },
        },
      ],
    });
    mockTx.financialTransaction.findFirst.mockResolvedValue({ id: 777 });
    mockTx.vendorInvoice.update.mockImplementation(async ({ data }) => ({
      id: 99,
      invoiceNumber: 'VINV-2026-0099',
      ...data,
    }));

    const updated = await vendorInvoiceService.update(
      99,
      {
        supplierInvoiceNo: 'SUP-INV-101',
        invoiceDate: '2026-12-17',
        courierCharges: 100,
        courierGstPercent: 18,
        items: [{ purchaseOrderId: 11, subtotalAmount: 1000, taxAmount: 50 }],
      },
      1,
      null
    );

    expect(updated.courierCharges).toBe(100);
    expect(updated.courierGstPercent).toBe(18);
    expect(updated.courierTaxAmount).toBe(18);
    expect(updated.taxAmount).toBe(68);
    expect(updated.totalAmount).toBe(1168);

    expect(mockPostReversingTransaction).toHaveBeenCalledTimes(1);
    expect(mockPostVendorInvoice).toHaveBeenCalledTimes(1);
    expect(mockPostVendorInvoice.mock.calls[0][1]).toMatchObject({
      vendorInvoiceId: 99,
      taxAmount: 68,
      totalAmount: 1168,
    });
  });
});

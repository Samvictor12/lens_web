import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  invoiceAggregate: vi.fn(),
  invoiceFindMany: vi.fn(),
  vendorInvoiceAggregate: vi.fn(),
  txnAggregate: vi.fn(),
  paymentAggregate: vi.fn(),
  paymentFindMany: vi.fn(),
  getCashBankLedgers: vi.fn(),
  getInventoryDashboardEnhanced: vi.fn(),
  vendorGetStats: vi.fn(),
  txnGroupBy: vi.fn(),
  txnFindMany: vi.fn(),
  ledgerFindMany: vi.fn(),
  customerAllocGroupBy: vi.fn(),
  vendorInvoiceFindMany: vi.fn(),
  vendorAllocGroupBy: vi.fn(),
  vendorExpenseAllocGroupBy: vi.fn(),
  indirectAllocGroupBy: vi.fn(),
  expenseFindMany: vi.fn(),
}));

vi.mock('../../config/prisma.js', () => ({
  default: {
    invoice: { aggregate: mocks.invoiceAggregate, findMany: mocks.invoiceFindMany },
    vendorInvoice: { aggregate: mocks.vendorInvoiceAggregate, findMany: mocks.vendorInvoiceFindMany },
    transactionEntry: { aggregate: mocks.txnAggregate, groupBy: mocks.txnGroupBy, findMany: mocks.txnFindMany },
    customerPaymentVoucher: { aggregate: mocks.paymentAggregate, findMany: mocks.paymentFindMany },
    customerPaymentVoucherItem: { groupBy: mocks.customerAllocGroupBy },
    vendorPaymentVoucherItem: { groupBy: mocks.vendorAllocGroupBy },
    indirectExpensePaymentVoucherItem: { groupBy: mocks.indirectAllocGroupBy },
    expense: { findMany: mocks.expenseFindMany },
    ledger: { findMany: mocks.ledgerFindMany, findFirst: vi.fn() },
  },
}));

vi.mock('../../services/accountGroupService.js', () => ({
  AccountGroupService: class {},
}));

vi.mock('../../services/ledgerService.js', () => ({
  LedgerService: class {
    constructor() {
      this.getCashBankLedgers = mocks.getCashBankLedgers;
    }
  },
}));

vi.mock('../../services/inventory.service.js', () => ({
  default: class {
    constructor() {
      this.getInventoryDashboardEnhanced = mocks.getInventoryDashboardEnhanced;
    }
  },
}));

vi.mock('../../services/vendorPaymentService.js', () => ({
  default: { getStats: mocks.vendorGetStats },
}));

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import prisma from '../../config/prisma.js';
import { FinancialReportService, coerceNumber } from '../../services/financialReportService.js';
import {
  unwrapDashboardPayload,
  financeKpiSlice,
} from '../../../services/financialReport.js';

function decimal(n) {
  return {
    toNumber: () => n,
    toString: () => String(n),
  };
}

const service = new FinancialReportService();

describe('coerceNumber Decimal', () => {
  it('coerces Prisma-like Decimal via toNumber when parseFloat would be NaN', () => {
    const decimal = { toNumber: () => 250 };
    expect(Number.isNaN(parseFloat(decimal))).toBe(true);
    expect(coerceNumber(decimal)).toBe(250);
    expect(coerceNumber('100.5')).toBe(100.5);
  });
});

describe('getDashboard (TC-3)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(service, 'getProfitLoss').mockResolvedValue({
      grossProfit: '80.00',
      netProfit: '50.00',
      costOfGoodsSold: { breakdown: [] },
      operatingExpenses: { breakdown: [] },
    });
    vi.spyOn(service, '_getReceivablesRisk').mockResolvedValue([]);
    vi.spyOn(service, '_getExpenseBreakup').mockResolvedValue({ from: '', to: '', total: 0 });
    vi.spyOn(service, '_getProfitLossSnapshot').mockResolvedValue({});
    vi.spyOn(service, '_getFyTrend').mockResolvedValue([]);
    vi.spyOn(service, '_getCollectionByCustomer').mockResolvedValue([
      { customerId: 1, customerName: 'A', target: 200, actual: 60, balance: 140 },
    ]);

    mocks.invoiceAggregate.mockResolvedValue({ _sum: { totalAmount: decimal(1500) } });
    mocks.vendorInvoiceAggregate.mockResolvedValue({ _sum: { totalAmount: 200 } });
    mocks.txnAggregate.mockResolvedValue({ _sum: { amount: 40 } });
    mocks.paymentAggregate.mockResolvedValue({ _sum: { totalAmount: 300 } });
    mocks.invoiceFindMany.mockResolvedValue([
      { id: 10, totalAmount: decimal(1000), paidAmount: decimal(1000) },
    ]);
    mocks.customerAllocGroupBy.mockResolvedValue([
      { invoiceId: 10, _sum: { allocatedAmount: decimal(250) } },
    ]);
    mocks.vendorInvoiceFindMany.mockResolvedValue([
      { id: 5, totalAmount: decimal(100), paidAmount: decimal(100) },
    ]);
    mocks.vendorAllocGroupBy.mockImplementation(async ({ by }) => {
      if (by[0] === 'vendorInvoiceId') {
        return [{ vendorInvoiceId: 5, _sum: { allocatedAmount: decimal(25) } }];
      }
      return [];
    });
    mocks.expenseFindMany.mockResolvedValue([]);
    mocks.indirectAllocGroupBy.mockResolvedValue([]);
    mocks.txnGroupBy.mockResolvedValue([]);
    mocks.txnFindMany.mockResolvedValue([]);
    mocks.getCashBankLedgers.mockResolvedValue([
      { id: 1, ledgerType: 'ASSET', openingBalance: decimal(400), currentBalance: decimal(400) },
      { id: 2, ledgerType: 'ASSET', openingBalance: decimal(50.5), currentBalance: decimal(50.5) },
    ]);
    mocks.getInventoryDashboardEnhanced.mockResolvedValue({ totalValue: 180, totalStockUnits: 6 });
  });

  it('today/position KPIs equal parsed operational totals for asOf, not 0', async () => {
    const dash = await service.getDashboard({ asOf: '2026-09-14' });

    expect(dash.today.todaySales).toBe(1500);
    expect(dash.today.todayCollection).toBe(300);
    expect(dash.today.todayPurchases).toBe(200);
    expect(dash.today.todayExpenses).toBe(40);
    expect(dash.today.grossProfit).toBe(80);
    expect(dash.today.netProfit).toBe(50);
    expect(dash.position.cashBankTotal).toBe(450.5);
    expect(dash.position.receivableOutstanding).toBe(750);
    expect(dash.position.payablesPending).toBe(75);
    expect(dash.position.inventoryValue).toBe(180);
    expect(dash.position.collectionTarget).toBe(140);

    const salesWhere = mocks.invoiceAggregate.mock.calls[0][0].where;
    expect(salesWhere.OR).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ billDate: expect.any(Object) }),
      ])
    );
    expect(salesWhere.createdAt).toBeUndefined();
    expect(mocks.getInventoryDashboardEnhanced).toHaveBeenCalledWith({});
  });
});

describe('Finance KPI bind (TC-4)', () => {
  const inner = {
    today: { todaySales: 1500, todayCollection: 0, todayPurchases: 0, todayExpenses: 0, grossProfit: 80, netProfit: 50 },
    position: { cashBankTotal: 450.5, collectionTarget: 140, receivableOutstanding: 750, payablesPending: 75, inventoryValue: 180 },
  };
  const envelope = { success: true, data: inner };

  it('binding envelope { success, data } zeros cards via dashboard?.today', () => {
    const sliced = financeKpiSlice(envelope);
    expect(sliced.today.todaySales).toBeUndefined();
    expect(sliced.position.cashBankTotal).toBeUndefined();
  });

  it('after apiClient shape, unwrap yields non-zero cards', () => {
    const dashboard = unwrapDashboardPayload(envelope);
    const sliced = financeKpiSlice(dashboard);
    expect(sliced.today.todaySales).toBe(1500);
    expect(sliced.position.cashBankTotal).toBe(450.5);
    expect(sliced.position.inventoryValue).toBe(180);
  });
});

describe('getDashboard inclusive from/to window', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(service, 'getProfitLoss').mockResolvedValue({
      grossProfit: '80.00',
      netProfit: '50.00',
      costOfGoodsSold: { breakdown: [] },
      operatingExpenses: { breakdown: [] },
    });
    vi.spyOn(service, '_getReceivablesRisk').mockResolvedValue([]);
    vi.spyOn(service, '_getExpenseBreakup').mockResolvedValue({ from: '', to: '', total: 0 });
    vi.spyOn(service, '_getProfitLossSnapshot').mockResolvedValue({});
    vi.spyOn(service, '_getFyTrend').mockResolvedValue([]);
    vi.spyOn(service, '_getCollectionByCustomer').mockResolvedValue([]);

    mocks.invoiceAggregate.mockResolvedValue({ _sum: { totalAmount: 1500 } });
    mocks.vendorInvoiceAggregate.mockResolvedValue({ _sum: { totalAmount: 200 } });
    mocks.txnAggregate.mockResolvedValue({ _sum: { amount: 40 } });
    mocks.paymentAggregate.mockResolvedValue({ _sum: { totalAmount: 300 } });
    mocks.invoiceFindMany.mockResolvedValue([]);
    mocks.customerAllocGroupBy.mockResolvedValue([]);
    mocks.vendorInvoiceFindMany.mockResolvedValue([]);
    mocks.vendorAllocGroupBy.mockResolvedValue([]);
    mocks.expenseFindMany.mockResolvedValue([]);
    mocks.indirectAllocGroupBy.mockResolvedValue([]);
    mocks.txnGroupBy.mockResolvedValue([]);
    mocks.txnFindMany.mockResolvedValue([]);
    mocks.getCashBankLedgers.mockResolvedValue([]);
    mocks.getInventoryDashboardEnhanced.mockResolvedValue({ totalValue: 180, totalStockUnits: 6 });
  });

  function expectMonthWindow(range, monthStart, asOfEnd) {
    expect(range.gte.getTime()).toBe(monthStart.getTime());
    expect(range.lte.getTime()).toBe(asOfEnd.getTime());
  }

  it('from/to 2026-09-01 through 2026-09-15 is that inclusive window (TC-2)', async () => {
    await service.getDashboard({ from: '2026-09-01', to: '2026-09-15' });

    const salesWhere = mocks.invoiceAggregate.mock.calls[0][0].where;
    const billRange = salesWhere.OR.find((clause) => clause.billDate).billDate;
    const createdAtRange = salesWhere.OR.find((clause) => clause.createdAt).createdAt;
    const rangeStart = new Date(2026, 8, 1, 0, 0, 0, 0);
    const rangeEnd = new Date(2026, 8, 15, 23, 59, 59, 999);

    expectMonthWindow(billRange, rangeStart, rangeEnd);
    expectMonthWindow(createdAtRange, rangeStart, rangeEnd);
    expect(salesWhere.deleteStatus).toBe(false);
    expect(salesWhere.status).toEqual({ not: 'CANCELLED' });
  });

  it('omitted dates on 2026-12-02 use FY 2026-04-01 through 2027-03-31, and a date before 1 April uses the previous 1 April (TC-3)', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 2, 12, 0, 0));
    await service.getDashboard({});
    let billRange = mocks.invoiceAggregate.mock.calls[0][0].where.OR.find((clause) => clause.billDate).billDate;
    expectMonthWindow(
      billRange,
      new Date(2026, 3, 1, 0, 0, 0, 0),
      new Date(2027, 2, 31, 23, 59, 59, 999),
    );

    mocks.invoiceAggregate.mockClear();
    vi.setSystemTime(new Date(2026, 1, 15, 12, 0, 0));
    await service.getDashboard({});
    billRange = mocks.invoiceAggregate.mock.calls[0][0].where.OR.find((clause) => clause.billDate).billDate;
    expectMonthWindow(
      billRange,
      new Date(2025, 3, 1, 0, 0, 0, 0),
      new Date(2026, 2, 31, 23, 59, 59, 999),
    );
    vi.useRealTimers();
  });

  it('rejects an inverted or invalid range (TC-6)', async () => {
    await expect(service.getDashboard({ from: '2026-05-02', to: '2026-05-01' })).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(service.getDashboard({ from: '2026-13-01', to: '2026-05-01' })).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(service.getDashboard({ from: '2026-05-01' })).rejects.toMatchObject({ statusCode: 400 });
  });

  it('purchases, collection, expenses, and P&L use the same from→to window (TC-2)', async () => {
    await service.getDashboard({ from: '2026-09-01', to: '2026-09-15' });

    const rangeStart = new Date(2026, 8, 1, 0, 0, 0, 0);
    const rangeEnd = new Date(2026, 8, 15, 23, 59, 59, 999);

    const purchaseWhere = mocks.vendorInvoiceAggregate.mock.calls[0][0].where;
    expect(purchaseWhere.invoiceDate).toBeUndefined();
    const invoiceDateRange = purchaseWhere.OR.find((clause) => clause.invoiceDate).invoiceDate;
    const purchaseCreated = purchaseWhere.OR.find((clause) => clause.createdAt).createdAt;
    expectMonthWindow(invoiceDateRange, rangeStart, rangeEnd);
    expectMonthWindow(purchaseCreated, rangeStart, rangeEnd);

    const paymentWhere = mocks.paymentAggregate.mock.calls[0][0].where;
    expectMonthWindow(paymentWhere.paymentDate, rangeStart, rangeEnd);
    expect(paymentWhere.cancelledStatus).toBe(false);

    const expenseWhere = mocks.txnAggregate.mock.calls[0][0].where;
    expect(expenseWhere.entryType).toBe('DEBIT');
    expect(expenseWhere.ledger).toEqual({ ledgerType: 'EXPENSE', delete_status: false });
    expectMonthWindow(expenseWhere.transaction.transactionDate, rangeStart, rangeEnd);
    expect(expenseWhere.transaction.isPosted).toBe(true);

    expect(service.getProfitLoss).toHaveBeenCalledWith({ from: '2026-09-01', to: '2026-09-15' });
    const priorPayment = mocks.paymentAggregate.mock.calls[1][0].where.paymentDate;
    expectMonthWindow(
      priorPayment,
      new Date(2026, 7, 17, 0, 0, 0, 0),
      new Date(2026, 7, 31, 23, 59, 59, 999),
    );
  });

  it('position KPIs stay end-date snapshots; today.* keys still carry period values (TC-4)', async () => {
    const dash = await service.getDashboard({ from: '2026-04-01', to: '2026-09-15' });

    expect(dash.today).toEqual(
      expect.objectContaining({
        todaySales: 1500,
        todayCollection: 300,
        todayPurchases: 200,
        todayExpenses: 40,
        grossProfit: 80,
        netProfit: 50,
      })
    );

    expect(mocks.getInventoryDashboardEnhanced).toHaveBeenCalledWith({});
    expect(mocks.vendorGetStats).not.toHaveBeenCalled();

    const asOfEnd = new Date(2026, 8, 15, 23, 59, 59, 999);
    const receivableWhere = mocks.invoiceFindMany.mock.calls.find(
      (call) => call[0]?.where?.status?.in
    )?.[0]?.where;
    expect(receivableWhere.billDate).toBeUndefined();
    expect(receivableWhere.OR.find((clause) => clause.billDate).billDate.lte.getTime()).toBe(asOfEnd.getTime());
    expect(receivableWhere.OR.find((clause) => clause.billDate).billDate.gte).toBeUndefined();
    expect(receivableWhere.status.in).toEqual(expect.arrayContaining(['ISSUED', 'PARTIALLY_PAID', 'PAID']));
    expect(receivableWhere.paidAmount).toBeUndefined();

    const payableWhere = mocks.vendorInvoiceFindMany.mock.calls[0][0].where;
    expect(payableWhere.OR.find((clause) => clause.invoiceDate).invoiceDate.lte.getTime()).toBe(asOfEnd.getTime());
    const payablePayment = mocks.vendorAllocGroupBy.mock.calls.find((call) => call[0].by[0] === 'vendorInvoiceId')[0].where;
    expect(payablePayment.voucher.paymentDate.lte.getTime()).toBe(asOfEnd.getTime());
    expect(payablePayment.voucher.cancelledStatus).toBe(false);

    expect(dash.position.inventoryValue).toBe(180);
    expect(dash.position.payablesPending).toBe(0);
  });

  it('cash, receivables, and payables are balances as of to and ignore later movements (TC-5)', async () => {
    const asOfEnd = new Date(2026, 8, 15, 23, 59, 59, 999);
    mocks.getCashBankLedgers.mockResolvedValue([
      { id: 1, ledgerType: 'ASSET', openingBalance: 500, currentBalance: 500 },
    ]);
    mocks.txnFindMany.mockImplementation(async ({ where }) => {
      if (where?.transaction?.transactionType === 'OPENING_BALANCE') return [];
      expect(where.transaction.isPosted).toBe(true);
      expect(where.transaction.transactionDate.lte.getTime()).toBe(asOfEnd.getTime());
      expect(where.transaction.transactionDate.gte.getTime()).toBe(new Date(2026, 3, 1, 0, 0, 0, 0).getTime());
      return [
        {
          id: 1,
          ledgerId: 1,
          entryType: 'CREDIT',
          amount: 75,
          transaction: {
            transactionDate: new Date(2026, 7, 1, 12, 0, 0),
            transactionType: 'PAYMENT',
            isPosted: true,
          },
        },
        {
          id: 2,
          ledgerId: 1,
          entryType: 'DEBIT',
          amount: 80,
          transaction: {
            transactionDate: new Date(2026, 9, 1, 12, 0, 0),
            transactionType: 'RECEIPT',
            isPosted: true,
          },
        },
      ];
    });
    mocks.invoiceFindMany.mockResolvedValue([
      { id: 10, totalAmount: 1000, paidAmount: 1000 },
    ]);
    mocks.customerAllocGroupBy.mockImplementation(async ({ where }) => {
      expect(where.voucher.cancelledStatus).toBe(false);
      expect(where.voucher.paymentDate.lte.getTime()).toBe(asOfEnd.getTime());
      return [{ invoiceId: 10, _sum: { allocatedAmount: 250 } }];
    });
    mocks.vendorInvoiceFindMany.mockResolvedValue([
      { id: 5, totalAmount: 100, paidAmount: 100 },
    ]);
    mocks.expenseFindMany.mockResolvedValue([
      { id: 7, amount: 40, paidAmount: 40 },
    ]);
    mocks.vendorAllocGroupBy.mockImplementation(async ({ by, where }) => {
      expect(where.voucher.paymentDate.lte.getTime()).toBe(asOfEnd.getTime());
      if (by[0] === 'vendorInvoiceId') return [{ vendorInvoiceId: 5, _sum: { allocatedAmount: 25 } }];
      return [{ expenseId: 7, _sum: { allocatedAmount: 10 } }];
    });
    mocks.indirectAllocGroupBy.mockResolvedValue([
      { expenseId: 7, _sum: { allocatedAmount: 5 } },
    ]);

    const dash = await service.getDashboard({ from: '2026-04-01', to: '2026-09-15' });

    expect(dash.position.cashBankTotal).toBe(425);
    expect(dash.position.receivableOutstanding).toBe(750);
    expect(dash.position.payablesPending).toBe(100);
    expect(dash.position.inventoryValue).toBe(180);

    const fyMonths = service._getFyTrend.mock.calls[0][0];
    expect(fyMonths[0]).toMatchObject({ month: '2026-04', from: '2026-04-01', to: '2026-04-30' });
    expect(fyMonths.at(-1)).toMatchObject({ month: '2026-09', from: '2026-09-01', to: '2026-09-15' });
    expect(fyMonths.map((m) => m.month)).toEqual([
      '2026-04',
      '2026-05',
      '2026-06',
      '2026-07',
      '2026-08',
      '2026-09',
    ]);
  });

  it('todaySales/todayPurchases come from invoice and vendorInvoice aggregates, not ledger balances', async () => {
    const dash = await service.getDashboard({ from: '2026-09-01', to: '2026-09-15' });

    expect(dash.today.todaySales).toBe(1500);
    expect(dash.today.todayPurchases).toBe(200);
    expect(mocks.invoiceAggregate.mock.calls[0][0]._sum).toEqual({ totalAmount: true });
    expect(mocks.vendorInvoiceAggregate.mock.calls[0][0]._sum).toEqual({ totalAmount: true });
    expect(prisma.ledger.findFirst).not.toHaveBeenCalled();
    expect(prisma.ledger.findMany).not.toHaveBeenCalled();
  });
});

describe('FinanceDashboardKpis Row-1 labels (TC-6)', () => {
  it('month row is the profit bridge and position row has no purchases card', () => {
    const src = readFileSync(
      path.join(
        path.dirname(fileURLToPath(import.meta.url)),
        '../../../pages/Accounting/FinanceDashboard/FinanceDashboardKpis.jsx'
      ),
      'utf8'
    );
    expect(src).toMatch(/label:\s*"Sales"/);
    expect(src).not.toMatch(/Sales this month/);
    expect(src).toMatch(/label:\s*"Cost of goods"/);
    expect(src).toMatch(/label:\s*"Gross profit"/);
    expect(src).toMatch(/label:\s*"Operating expenses"/);
    expect(src).toMatch(/label:\s*"Net profit"/);
    expect(src).toMatch(/label:\s*"Collection"/);
    expect(src).not.toMatch(/Collection this month/);
    expect(src).not.toMatch(/label:\s*"Purchases"/);
    expect(src).not.toMatch(/Today Sales/);
    expect(src).not.toMatch(/Today Collection/);
    expect(src).not.toMatch(/Today Purchases/);
    expect(src).not.toMatch(/Today Expenses/);
  });
});

describe('CreateVendorInvoiceDialog local invoiceDate (TC-5)', () => {
  it('emptyForm invoiceDate uses formatLocalDate / local today, not toISOString date-only', () => {
    const src = readFileSync(
      path.join(
        path.dirname(fileURLToPath(import.meta.url)),
        '../../../pages/Accounting/VendorPayments/CreateVendorInvoiceDialog.jsx'
      ),
      'utf8'
    );
    expect(src).toMatch(/formatLocalDate/);
    expect(src).toMatch(/invoiceDate:\s*formatLocalDate\(new Date\(\)\)/);
    expect(src).not.toMatch(/toISOString\(\)\.split\(['"]T['"]\)\[0\]/);
  });
});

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
  expenseCategoryFindMany: vi.fn(),
  saleOrderFindMany: vi.fn(),
  creditNoteFindMany: vi.fn(),
  debitNoteFindMany: vi.fn(),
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
    expenseCategory: { findMany: mocks.expenseCategoryFindMany },
    saleOrder: { findMany: mocks.saleOrderFindMany },
    creditNote: { findMany: mocks.creditNoteFindMany },
    debitNote: { findMany: mocks.debitNoteFindMany },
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

  it('omitted dates on 2026-12-12 use the calendar month, and a date before 1 April uses that month (TC-2)', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 11, 12, 12, 0, 0));
      await service.getDashboard({});
      let billRange = mocks.invoiceAggregate.mock.calls[0][0].where.OR.find((clause) => clause.billDate).billDate;
      expectMonthWindow(
        billRange,
        new Date(2026, 11, 1, 0, 0, 0, 0),
        new Date(2026, 11, 31, 23, 59, 59, 999),
      );
      const fyMonths = service._getFyTrend.mock.calls[0][0];
      expect(fyMonths[0]).toMatchObject({ month: '2026-04', from: '2026-04-01', to: '2026-04-30' });
      expect(fyMonths.at(-1)).toMatchObject({ month: '2027-03', from: '2027-03-01', to: '2027-03-31' });

      mocks.invoiceAggregate.mockClear();
      service._getFyTrend.mockClear();
      vi.setSystemTime(new Date(2026, 1, 15, 12, 0, 0));
      await service.getDashboard({});
      billRange = mocks.invoiceAggregate.mock.calls[0][0].where.OR.find((clause) => clause.billDate).billDate;
      expectMonthWindow(
        billRange,
        new Date(2026, 1, 1, 0, 0, 0, 0),
        new Date(2026, 1, 28, 23, 59, 59, 999),
      );
      const priorFy = service._getFyTrend.mock.calls[0][0];
      expect(priorFy[0]).toMatchObject({ month: '2025-04', from: '2025-04-01', to: '2025-04-30' });
      expect(priorFy.at(-1)).toMatchObject({ month: '2026-03', from: '2026-03-01', to: '2026-03-31' });
    } finally {
      vi.useRealTimers();
    }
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

  it('position KPIs stay as of today and ignore from/to; today.* keys still carry period values (TC-4)', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 12, 12, 0, 0));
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

    const todayEnd = new Date(2026, 11, 12, 23, 59, 59, 999);
    const receivableWhere = mocks.invoiceFindMany.mock.calls.find(
      (call) => call[0]?.where?.status?.in
    )?.[0]?.where;
    expect(receivableWhere.billDate).toBeUndefined();
    expect(receivableWhere.customerId).toBeUndefined();
    expect(receivableWhere.OR.find((clause) => clause.billDate).billDate.lte.getTime()).toBe(todayEnd.getTime());
    expect(receivableWhere.OR.find((clause) => clause.billDate).billDate.gte).toBeUndefined();
    expect(receivableWhere.status.in).toEqual(expect.arrayContaining(['ISSUED', 'PARTIALLY_PAID', 'PAID']));
    expect(receivableWhere.paidAmount).toBeUndefined();

    const payableWhere = mocks.vendorInvoiceFindMany.mock.calls[0][0].where;
    expect(payableWhere.customerId).toBeUndefined();
    expect(payableWhere.OR).toBeUndefined();
    expect(payableWhere.invoiceDate.lte.getTime()).toBe(todayEnd.getTime());
    expect(payableWhere.invoiceDate.gte).toBeUndefined();
    const payablePayment = mocks.vendorAllocGroupBy.mock.calls.find((call) => call[0].by[0] === 'vendorInvoiceId')[0].where;
    expect(payablePayment.voucher.paymentDate.lte.getTime()).toBe(todayEnd.getTime());
    expect(payablePayment.voucher.cancelledStatus).toBe(false);

    expect(dash.position.inventoryValue).toBe(180);
    expect(dash.position.payablesPending).toBe(0);
    expect(service._getExpenseBreakup).toHaveBeenCalledWith('2026-04-01', '2026-09-15');
    expect(service._getReceivablesRisk.mock.calls[0][0]).toBeInstanceOf(Date);
    expect(service._getReceivablesRisk.mock.calls[0][0].getMonth()).toBe(11);
    expect(service._getReceivablesRisk.mock.calls[0][0].getDate()).toBe(12);
    vi.useRealTimers();
  });

  it('cash, receivables, and payables are balances as of today and ignore later movements (TC-5)', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 15, 12, 0, 0));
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
    expect(fyMonths.at(-1)).toMatchObject({ month: '2027-03', from: '2027-03-01', to: '2027-03-31' });
    expect(fyMonths).toHaveLength(12);
    expect(fyMonths.map((m) => m.month)).toEqual([
      '2026-04',
      '2026-05',
      '2026-06',
      '2026-07',
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11',
      '2026-12',
      '2027-01',
      '2027-02',
      '2027-03',
    ]);
    vi.useRealTimers();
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

function pnlTotals(income, cogs, opex) {
  const gross = income - cogs;
  return {
    income: { total: String(income) },
    grossProfit: String(gross),
    netProfit: String(gross - opex),
    costOfGoodsSold: { total: String(cogs), breakdown: [] },
    operatingExpenses: { total: String(opex), breakdown: [] },
  };
}

describe('financial dashboard windows (req-049)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    vi.spyOn(service, 'getProfitLoss').mockResolvedValue(pnlTotals(0, 0, 0));
    vi.spyOn(service, '_getReceivablesRisk').mockResolvedValue([]);
    vi.spyOn(service, '_getExpenseBreakup').mockResolvedValue({ from: '', to: '', total: 0, items: [] });
    vi.spyOn(service, '_getProfitLossSnapshot').mockResolvedValue({});
    vi.spyOn(service, '_getFyTrend').mockResolvedValue([]);
    vi.spyOn(service, '_getCollectionByCustomer').mockResolvedValue([]);

    mocks.invoiceAggregate.mockResolvedValue({ _sum: { totalAmount: 1500 } });
    mocks.vendorInvoiceAggregate.mockResolvedValue({ _sum: { totalAmount: 200 } });
    mocks.txnAggregate.mockResolvedValue({ _sum: { amount: 40 } });
    mocks.paymentAggregate.mockResolvedValue({ _sum: { totalAmount: 300 } });
    mocks.invoiceFindMany.mockResolvedValue([]);
    mocks.paymentFindMany.mockResolvedValue([]);
    mocks.customerAllocGroupBy.mockResolvedValue([]);
    mocks.vendorInvoiceFindMany.mockResolvedValue([]);
    mocks.vendorAllocGroupBy.mockResolvedValue([]);
    mocks.expenseFindMany.mockResolvedValue([]);
    mocks.indirectAllocGroupBy.mockResolvedValue([]);
    mocks.txnGroupBy.mockResolvedValue([]);
    mocks.txnFindMany.mockResolvedValue([]);
    mocks.expenseCategoryFindMany.mockResolvedValue([]);
    mocks.saleOrderFindMany.mockResolvedValue([]);
    mocks.creditNoteFindMany.mockResolvedValue([]);
    mocks.debitNoteFindMany.mockResolvedValue([]);
    mocks.getCashBankLedgers.mockResolvedValue([]);
    mocks.getInventoryDashboardEnhanced.mockResolvedValue({ totalValue: 180, totalStockUnits: 6 });
  });

  it('fy drives sales, gross profit, net profit, and the chart; from/to drives cost, expenses, and collection', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 12, 12, 0, 0));
    service.getProfitLoss.mockImplementation(async ({ from, to }) => {
      if (from === '2026-04-01' && to === '2027-03-31') return pnlTotals(1000, 100, 50);
      if (from === '2026-09-01' && to === '2026-09-15') return pnlTotals(9, 30, 12);
      if (from === '2026-08-01' && to === '2026-08-31') return pnlTotals(1, 7, 4);
      return pnlTotals(0, 0, 0);
    });

    try {
      const september = await service.getDashboard({ from: '2026-09-01', to: '2026-09-15', fy: '2026' });
      const august = await service.getDashboard({ from: '2026-08-01', to: '2026-08-31', fy: '2026' });

      expect(september.monthCards.sales.amount).toBe(1000);
      expect(september.monthCards.grossProfit.amount).toBe(900);
      expect(september.monthCards.netProfit.amount).toBe(850);
      expect(august.monthCards.sales.amount).toBe(1000);
      expect(august.monthCards.grossProfit.amount).toBe(900);
      expect(august.monthCards.netProfit.amount).toBe(850);
      expect(september.monthCards.costOfGoods.amount).toBe(30);
      expect(september.monthCards.operatingExpenses.amount).toBe(12);
      expect(august.monthCards.costOfGoods.amount).toBe(7);
      expect(august.monthCards.operatingExpenses.amount).toBe(4);
      expect(september.monthCards.collection.amount).toBe(300);

      const fyMonths = service._getFyTrend.mock.calls[0][0];
      expect(fyMonths).toHaveLength(12);
      expect(fyMonths[0]).toMatchObject({ month: '2026-04', from: '2026-04-01', to: '2026-04-30' });
      expect(fyMonths.at(-1)).toMatchObject({ month: '2027-03', from: '2027-03-01', to: '2027-03-31' });
      expect(fyMonths.some((month) => month.to === '2026-09-15')).toBe(false);

      const [cap, options] = service._getCollectionByCustomer.mock.calls[0];
      expect(cap.getFullYear()).toBe(2026);
      expect(cap.getMonth()).toBe(11);
      expect(cap.getDate()).toBe(12);
      expect(options.receiptFrom.getMonth()).toBe(11);
      expect(options.receiptFrom.getDate()).toBe(1);
      expect(options.receiptTo.getMonth()).toBe(11);
      expect(options.receiptTo.getDate()).toBe(31);
    } finally {
      vi.useRealTimers();
    }
  });

  it('customer and product narrow commercial sections and leave cash, payables, inventory, and expense breakup alone', async () => {
    await service.getDashboard({
      from: '2026-09-01',
      to: '2026-09-15',
      fy: '2026',
      customerId: '7',
      productId: '3',
    });

    expect(service.getProfitLoss).toHaveBeenCalledWith(expect.objectContaining({
      from: '2026-04-01',
      to: '2027-03-31',
      customerId: 7,
      productId: 3,
    }));
    expect(service.getProfitLoss).toHaveBeenCalledWith(expect.objectContaining({
      from: '2026-09-01',
      to: '2026-09-15',
      customerId: 7,
      productId: 3,
    }));
    expect(mocks.paymentAggregate.mock.calls[0][0].where.customerId).toBe(7);
    expect(mocks.paymentAggregate.mock.calls[0][0].where.items).toEqual({
      some: { invoice: { saleOrders: { some: { lens_id: 3 } } } },
    });
    expect(service._getExpenseBreakup).toHaveBeenCalledWith('2026-09-01', '2026-09-15');
    expect(service._getCollectionByCustomer.mock.calls[0][1]).toEqual(expect.objectContaining({
      customerId: 7,
      productId: 3,
    }));
    expect(service._getReceivablesRisk.mock.calls[0][1]).toEqual({ customerId: 7, productId: 3 });

    const receivable = mocks.invoiceFindMany.mock.calls.find((call) => call[0]?.where?.status?.in?.includes('PAID'));
    expect(receivable[0].where.customerId).toBe(7);
    expect(receivable[0].where.saleOrders).toEqual({ some: { lens_id: 3 } });
    expect(mocks.vendorInvoiceFindMany.mock.calls[0][0].where.customerId).toBeUndefined();
    expect(mocks.getInventoryDashboardEnhanced).toHaveBeenCalledWith({});
    expect(mocks.getCashBankLedgers.mock.calls[0]).toEqual([]);
  });

  it('expense breakup lists expense categories and that category ledger amount in the range', async () => {
    service._getExpenseBreakup.mockRestore();
    mocks.expenseCategoryFindMany.mockResolvedValue([
      {
        id: 4,
        name: 'Rent',
        ledger_id: 9,
        ledger: { id: 9, ledgerCode: 'EX-RENT', ledgerName: 'Rent ledger' },
      },
      { id: 5, name: 'Unlinked', ledger_id: null, ledger: null },
    ]);
    mocks.txnGroupBy.mockImplementation(async ({ where }) => {
      expect(where.ledgerId).toEqual({ in: [9] });
      expect(where.transaction.isPosted).toBe(true);
      if (where.entryType === 'DEBIT') return [{ ledgerId: 9, _sum: { amount: 80 } }];
      return [{ ledgerId: 9, _sum: { amount: 5 } }];
    });

    const breakup = await service._getExpenseBreakup('2026-09-01', '2026-09-15');
    expect(breakup).toMatchObject({ from: '2026-09-01', to: '2026-09-15', total: 75 });
    expect(breakup.items).toHaveLength(2);
    expect(breakup.items[0]).toMatchObject({
      categoryId: 4,
      categoryName: 'Rent',
      ledgerId: 9,
      ledgerCode: 'EX-RENT',
      ledgerName: 'Rent ledger',
      amount: 75,
      credits: [],
    });
    expect(breakup.items[1]).toMatchObject({
      categoryId: 5,
      categoryName: 'Unlinked',
      amount: 0,
      credits: [],
    });
    expect(breakup.items.some((item) => item.amount === 0)).toBe(true);
  });

  function creditLine({ ledgerId, amount, code, name, debitLedgerId, date = '2026-09-10', isPosted = true }) {
    return {
      entryType: 'CREDIT',
      ledgerId,
      amount,
      ledger: { ledgerCode: code, ledgerName: name },
      transaction: {
        isPosted,
        transactionDate: new Date(date),
        entries: [{ entryType: 'DEBIT', ledgerId: debitLedgerId }],
      },
    };
  }

  function inBreakupWindow(where, row) {
    if (where.entryType && row.entryType !== where.entryType) return false;
    const txn = where.transaction || {};
    if (txn.isPosted === true && row.transaction.isPosted !== true) return false;
    const gte = txn.transactionDate?.gte;
    const lte = txn.transactionDate?.lte;
    const at = row.transaction.transactionDate.getTime();
    if (gte && at < gte.getTime()) return false;
    if (lte && at > lte.getTime()) return false;
    const some = txn.entries?.some;
    if (some?.entryType === 'DEBIT') {
      const allowed = some.ledgerId?.in || [];
      const debited = (row.transaction.entries || []).some(
        (line) => line.entryType === 'DEBIT' && allowed.includes(line.ledgerId),
      );
      if (!debited) return false;
    }
    expect(txn.customerId).toBeUndefined();
    expect(where.customerId).toBeUndefined();
    expect(where.productId).toBeUndefined();
    return true;
  }

  it('groups repeated credits to one ledger and keeps a second credit ledger (TC-3)', async () => {
    service._getExpenseBreakup.mockRestore();
    mocks.expenseCategoryFindMany.mockResolvedValue([
      {
        id: 8,
        name: 'Petrol',
        ledger_id: 11,
        ledger: { id: 11, ledgerCode: 'EX-PETROL', ledgerName: 'Petrol ledger' },
      },
    ]);
    mocks.txnGroupBy.mockImplementation(async ({ where }) => {
      if (where.entryType === 'DEBIT') return [{ ledgerId: 11, _sum: { amount: 12500 } }];
      return [];
    });
    const rows = [
      ...Array.from({ length: 10 }, () => creditLine({
        ledgerId: 20,
        amount: 1000,
        code: 'L-SAM',
        name: 'Sam',
        debitLedgerId: 11,
      })),
      creditLine({ ledgerId: 21, amount: 2500, code: 'L-CASH', name: 'Cash', debitLedgerId: 11 }),
    ];
    mocks.txnFindMany.mockImplementation(async ({ where }) => rows.filter((row) => inBreakupWindow(where, row)));

    const breakup = await service._getExpenseBreakup('2026-09-01', '2026-09-15');
    expect(breakup.items[0].credits).toEqual([
      { ledgerId: 21, ledgerCode: 'L-CASH', ledgerName: 'Cash', amount: 2500 },
      { ledgerId: 20, ledgerCode: 'L-SAM', ledgerName: 'Sam', amount: 10000 },
    ]);
    expect(breakup.items[0].credits.filter((line) => line.ledgerId === 20)).toHaveLength(1);
  });

  it('puts each credit only on the category that transaction debited (TC-4)', async () => {
    service._getExpenseBreakup.mockRestore();
    mocks.expenseCategoryFindMany.mockResolvedValue([
      {
        id: 8,
        name: 'Petrol',
        ledger_id: 11,
        ledger: { id: 11, ledgerCode: 'EX-PETROL', ledgerName: 'Petrol ledger' },
      },
      {
        id: 4,
        name: 'Rent',
        ledger_id: 9,
        ledger: { id: 9, ledgerCode: 'EX-RENT', ledgerName: 'Rent ledger' },
      },
    ]);
    mocks.txnGroupBy.mockImplementation(async ({ where }) => {
      if (where.entryType === 'DEBIT') {
        return [
          { ledgerId: 11, _sum: { amount: 1000 } },
          { ledgerId: 9, _sum: { amount: 400 } },
        ];
      }
      return [];
    });
    const rows = [
      creditLine({ ledgerId: 20, amount: 1000, code: 'L-SAM', name: 'Sam', debitLedgerId: 11 }),
      creditLine({ ledgerId: 30, amount: 400, code: 'L-LAND', name: 'Landlord', debitLedgerId: 9 }),
    ];
    mocks.txnFindMany.mockImplementation(async ({ where }) => rows.filter((row) => inBreakupWindow(where, row)));

    const breakup = await service._getExpenseBreakup('2026-09-01', '2026-09-15');
    const petrol = breakup.items.find((item) => item.categoryName === 'Petrol');
    const rent = breakup.items.find((item) => item.categoryName === 'Rent');
    expect(petrol.credits).toEqual([
      { ledgerId: 20, ledgerCode: 'L-SAM', ledgerName: 'Sam', amount: 1000 },
    ]);
    expect(rent.credits).toEqual([
      { ledgerId: 30, ledgerCode: 'L-LAND', ledgerName: 'Landlord', amount: 400 },
    ]);
  });

  it('drops out-of-range, unposted, own-ledger, and zero credit sums (TC-5)', async () => {
    service._getExpenseBreakup.mockRestore();
    mocks.expenseCategoryFindMany.mockResolvedValue([
      {
        id: 8,
        name: 'Petrol',
        ledger_id: 11,
        ledger: { id: 11, ledgerCode: 'EX-PETROL', ledgerName: 'Petrol ledger' },
      },
    ]);
    mocks.txnGroupBy.mockResolvedValue([]);
    const rows = [
      creditLine({ ledgerId: 20, amount: 1000, code: 'L-SAM', name: 'Sam', debitLedgerId: 11 }),
      creditLine({
        ledgerId: 22,
        amount: 700,
        code: 'L-OLD',
        name: 'Old liability',
        debitLedgerId: 11,
        date: '2026-08-01',
      }),
      creditLine({
        ledgerId: 23,
        amount: 800,
        code: 'L-DRAFT',
        name: 'Draft liability',
        debitLedgerId: 11,
        isPosted: false,
      }),
      creditLine({
        ledgerId: 11,
        amount: 1000,
        code: 'EX-PETROL',
        name: 'Petrol ledger',
        debitLedgerId: 11,
      }),
      creditLine({ ledgerId: 24, amount: 0, code: 'L-ZERO', name: 'Zero', debitLedgerId: 11 }),
    ];
    mocks.txnFindMany.mockImplementation(async ({ where }) => {
      expect(where.transaction.isPosted).toBe(true);
      expect(where.transaction.transactionDate.gte).toBeInstanceOf(Date);
      expect(where.transaction.transactionDate.lte).toBeInstanceOf(Date);
      return rows.filter((row) => inBreakupWindow(where, row));
    });

    const breakup = await service._getExpenseBreakup('2026-09-01', '2026-09-15');
    expect(breakup.items[0].credits).toEqual([
      { ledgerId: 20, ledgerCode: 'L-SAM', ledgerName: 'Sam', amount: 1000 },
    ]);
  });

  it('ExpenseBreakupChart lists credit lines and keeps the card filling its section (TC-6)', () => {
    const src = readFileSync(
      path.join(
        path.dirname(fileURLToPath(import.meta.url)),
        '../../../pages/Accounting/FinanceDashboard/ExpenseBreakupChart.jsx',
      ),
      'utf8',
    );
    expect(src).toMatch(/amount !== 0/);
    expect(src).toMatch(/flex h-full flex-col/);
    expect(src).toMatch(/CardContent className="flex flex-1 flex-col/);
    expect(src).not.toMatch(/max-h-56/);
    expect(src).toMatch(/No credited accounts in this range/);
    expect(src).toMatch(/line\.ledgerName/);
    expect(src).toMatch(/line\.ledgerCode/);
    expect(src).toMatch(/fmtMoney\(line\.amount\)/);
    expect(src).not.toMatch(/Ledger:/);
  });

  it('collection target keeps earlier unpaid by credit days and adds the current-month receipt', async () => {
    service._getCollectionByCustomer.mockRestore();
    const cap = new Date(2026, 11, 12, 12, 0, 0);
    mocks.invoiceFindMany.mockResolvedValue([
      {
        customerId: 1,
        totalAmount: 100,
        paidAmount: 0,
        dueDate: new Date(2026, 10, 1, 12),
        customer: { name: 'Thirty', credit_days: 30 },
      },
      {
        customerId: 2,
        totalAmount: 40,
        paidAmount: 0,
        dueDate: new Date(2026, 11, 1, 12),
        customer: { name: 'Long', credit_days: 90 },
      },
      {
        customerId: 3,
        totalAmount: 15,
        paidAmount: 0,
        dueDate: new Date(2026, 9, 1, 12),
        customer: { name: 'Sixty', credit_days: 45 },
      },
    ]);
    mocks.paymentFindMany.mockResolvedValue([
      { customerId: 1, totalAmount: 25, customer: { name: 'Thirty', credit_days: 30 } },
    ]);

    const rows = await service._getCollectionByCustomer(cap, {
      receiptFrom: new Date(2026, 11, 1, 0, 0, 0, 0),
      receiptTo: new Date(2026, 11, 31, 23, 59, 59, 999),
    });
    const byId = Object.fromEntries(rows.map((row) => [row.customerId, row]));
    expect(byId[1]).toMatchObject({ balance: 100, actual: 25, target: 125, creditDays: 30 });
    expect(byId[2]).toBeUndefined();
    expect(byId[3]).toMatchObject({ balance: 15, actual: 0, target: 15, creditDays: 45 });
    expect(mocks.invoiceFindMany.mock.calls[0][0].where.dueDate).toBeUndefined();
    const pay = mocks.paymentFindMany.mock.calls[0][0].where;
    expect(pay.cancelledStatus).toBe(false);
    expect(pay.paymentDate.gte.getDate()).toBe(1);
    expect(pay.paymentDate.gte.getMonth()).toBe(11);
    expect(pay.paymentDate.lte.getDate()).toBe(31);
  });

  it('cash and bank book rows as of To sum to cashBankAsOfTo and the position card stays as of today (TC-7)', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 12, 12, 0, 0));
    mocks.getCashBankLedgers.mockResolvedValue([
      {
        id: 1,
        ledgerCode: 'AC-1001',
        ledgerName: 'Cash',
        ledgerType: 'ASSET',
        openingBalance: 400,
        currentBalance: 9999,
        bankDetails: null,
      },
      {
        id: 2,
        ledgerCode: 'AC-1002',
        ledgerName: 'Bank',
        ledgerType: 'ASSET',
        openingBalance: 100,
        currentBalance: 8888,
        bankDetails: { accountNumber: '123', ifscCode: 'HDFC0001' },
      },
    ]);
    const entries = [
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
      {
        id: 3,
        ledgerId: 2,
        entryType: 'DEBIT',
        amount: 20,
        transaction: {
          transactionDate: new Date(2026, 8, 1, 12, 0, 0),
          transactionType: 'RECEIPT',
          isPosted: true,
        },
      },
      {
        id: 4,
        ledgerId: 2,
        entryType: 'CREDIT',
        amount: 10,
        transaction: {
          transactionDate: new Date(2026, 10, 1, 12, 0, 0),
          transactionType: 'PAYMENT',
          isPosted: true,
        },
      },
    ];
    mocks.txnFindMany.mockImplementation(async ({ where }) => {
      if (where?.transaction?.transactionType === 'OPENING_BALANCE') return [];
      const lte = where.transaction.transactionDate.lte.getTime();
      return entries.filter((entry) => entry.transaction.transactionDate.getTime() <= lte);
    });

    try {
      const dash = await service.getDashboard({ from: '2026-09-01', to: '2026-09-15' });
      const book = await service.getCashBankAccountsAsOf({ to: '2026-09-15' });
      const rowSum = book.accounts.reduce((sum, row) => sum + row.balance, 0);

      expect(book.asOf).toBe('2026-09-15');
      expect(book.accounts).toEqual([
        expect.objectContaining({ id: 1, ledgerCode: 'AC-1001', ledgerName: 'Cash', balance: 325, bankDetails: null }),
        expect.objectContaining({
          id: 2,
          ledgerCode: 'AC-1002',
          ledgerName: 'Bank',
          balance: 120,
          bankDetails: { accountNumber: '123', ifscCode: 'HDFC0001' },
        }),
      ]);
      expect(book.accounts.every((row) => row.currentBalance == null)).toBe(true);
      expect(rowSum).toBe(445);
      expect(book.total).toBe(dash.cashBankAsOfTo);
      expect(rowSum).toBe(dash.cashBankAsOfTo);
      expect(dash.position.cashBankTotal).toBe(515);
      expect(dash.position.cashBankTotal).not.toBe(dash.cashBankAsOfTo);
    } finally {
      vi.useRealTimers();
    }
  });
});

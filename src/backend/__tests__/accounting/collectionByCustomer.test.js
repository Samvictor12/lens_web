/**
 * TC-2 through TC-8 — Collection Target / Actual / Balance.
 * Balance is unpaid. Target is Balance + Actual. KPI sums Balance.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const mocks = vi.hoisted(() => ({
  invoiceFindMany: vi.fn(),
  invoiceCount: vi.fn(),
  paymentFindMany: vi.fn(),
  paymentFindFirst: vi.fn(),
  paymentAggregate: vi.fn(),
  paymentCount: vi.fn(),
  customerFindFirst: vi.fn(),
  creditNoteAggregate: vi.fn(),
  saleOrderFindMany: vi.fn(),
  saleOrderCount: vi.fn(),
}));

vi.mock('../../config/prisma.js', () => ({
  default: {
    invoice: { findMany: mocks.invoiceFindMany, count: mocks.invoiceCount, aggregate: vi.fn() },
    customerPaymentVoucher: {
      findMany: mocks.paymentFindMany,
      findFirst: mocks.paymentFindFirst,
      aggregate: mocks.paymentAggregate,
      count: mocks.paymentCount,
    },
    customer: { findFirst: mocks.customerFindFirst },
    creditNote: { aggregate: mocks.creditNoteAggregate },
    saleOrder: { findMany: mocks.saleOrderFindMany, count: mocks.saleOrderCount },
    vendorInvoice: { aggregate: vi.fn() },
    transactionEntry: { aggregate: vi.fn(), groupBy: vi.fn(), findMany: vi.fn() },
    ledger: { findMany: vi.fn(), findFirst: vi.fn() },
  },
}));

vi.mock('../../services/accountGroupService.js', () => ({
  AccountGroupService: class {},
}));

vi.mock('../../services/ledgerService.js', () => ({
  LedgerService: class {
    getCashBankLedgers() {
      return [];
    }
  },
}));

vi.mock('../../services/inventory.service.js', () => ({
  default: class {
    getInventoryDashboardEnhanced() {
      return {};
    }
  },
}));

vi.mock('../../services/vendorPaymentService.js', () => ({
  default: { getStats: vi.fn() },
}));

import {
  aggregateCollectionByCustomer,
  isInvoiceCollectible,
  monthEndCollectibleTotal,
} from '../../services/collectionByCustomer.js';
import { FinancialReportService } from '../../services/financialReportService.js';
import { Customer360Service } from '../../services/customer360Service.js';
import { CustomerPaymentService } from '../../services/customerPaymentService.js';

const finance = new FinancialReportService();
const customer360 = new Customer360Service();
const payments = new CustomerPaymentService();

const srcRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../..');

function readSrc(rel) {
  return readFileSync(path.join(srcRoot, rel), 'utf8');
}

function primeCustomer360() {
  mocks.customerFindFirst.mockResolvedValue({
    id: 1,
    code: 'C1',
    name: 'Ada',
    shopname: null,
    phone: null,
    email: null,
    address: null,
    city: null,
    state: null,
    pincode: null,
    gstin: null,
    credit_limit: null,
    credit_days: 15,
    outstanding_credit: 0,
    advance_credit: 0,
    ledgerId: null,
    category: null,
    salePerson: null,
    deliveryPerson: null,
  });
  mocks.creditNoteAggregate.mockResolvedValue({ _sum: { amount: 0 }, _count: { id: 0 } });
  mocks.saleOrderFindMany.mockResolvedValue([]);
  mocks.saleOrderCount.mockResolvedValue(0);
  mocks.paymentFindFirst.mockResolvedValue(null);
  mocks.paymentAggregate.mockResolvedValue({ _sum: { totalAmount: 250 }, _count: { id: 2 } });
  mocks.paymentFindMany.mockResolvedValue([]);
  mocks.paymentCount.mockResolvedValue(0);
  mocks.invoiceFindMany.mockResolvedValue([]);
  mocks.invoiceCount.mockResolvedValue(0);
}

function issuedInvoice(overrides = {}) {
  return {
    id: 1,
    invoiceNo: 'INV-1',
    customerId: 5,
    customer: {
      id: 5,
      code: 'C5',
      name: 'North',
      shopname: 'North Shop',
      city: '',
      phone: '',
      address: '',
      state: '',
      advance_credit: 0,
      outstanding_credit: 0,
      credit_days: null,
      ledgerId: null,
    },
    dueDate: new Date(2020, 0, 10),
    createdAt: new Date(2020, 0, 1),
    totalAmount: 100,
    paidAmount: 0,
    status: 'ISSUED',
    ...overrides,
  };
}

describe('aggregateCollectionByCustomer', () => {
  it('TC-2 invoice 1000 paid 400 with in-period receipt 400 is Target 1000, Actual 400, Balance 600', () => {
    const rows = aggregateCollectionByCustomer(
      [{ customerId: 1, totalAmount: 1000, paidAmount: 400, customer: { name: 'Alpha', credit_days: 15 } }],
      [{ customerId: 1, totalAmount: 400, customer: { name: 'Alpha', credit_days: 15 } }]
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      customerName: 'Alpha',
      creditDays: 15,
      target: 1000,
      actual: 400,
      balance: 600,
    });
  });

  it('TC-5 receipts-only customer has Target equal to Actual and Balance 0', () => {
    const rows = aggregateCollectionByCustomer(
      [],
      [{ customerId: 3, totalAmount: 150, customer: { name: 'Gamma', credit_days: null } }]
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      customerName: 'Gamma',
      creditDays: null,
      target: 150,
      actual: 150,
      balance: 0,
    });
  });

  it('TC-6 collectionTarget KPI sums Balance, not Target, when Actual > 0', () => {
    const rows = aggregateCollectionByCustomer(
      [
        { customerId: 1, totalAmount: 1000, paidAmount: 400, customer: { name: 'A' } },
        { customerId: 2, totalAmount: 50, paidAmount: 0, customer: { name: 'B' } },
      ],
      [{ customerId: 1, totalAmount: 400, customer: { name: 'A' } }]
    );
    const alpha = rows.find((r) => r.customerId === 1);
    expect(alpha.target).toBe(1000);
    expect(alpha.balance).toBe(600);
    expect(monthEndCollectibleTotal(rows)).toBe(650);
  });

  it('omits customers whose Balance and Actual are both zero', () => {
    const rows = aggregateCollectionByCustomer(
      [{ customerId: 9, totalAmount: 100, paidAmount: 100, customer: { name: 'Zero' } }],
      [{ customerId: 9, totalAmount: 0, customer: { name: 'Zero' } }]
    );
    expect(rows).toHaveLength(0);
  });

  it('TC-4 prior unpaid invoice stays in Balance with no period-start cutoff in the aggregator', () => {
    const rows = aggregateCollectionByCustomer(
      [{ customerId: 4, totalAmount: 500, paidAmount: 0, customer: { name: 'Old', credit_days: 10 } }],
      []
    );
    expect(rows[0]).toMatchObject({ target: 500, actual: 0, balance: 500, creditDays: 10 });
  });

  it('TC-7 numeric credit days are kept and null stays null, including 0', () => {
    const rows = aggregateCollectionByCustomer(
      [
        { customerId: 1, totalAmount: 10, paidAmount: 0, customer: { name: 'Num', credit_days: 21 } },
        { customerId: 2, totalAmount: 10, paidAmount: 0, customer: { name: 'Blank', credit_days: null } },
        { customerId: 3, totalAmount: 10, paidAmount: 0, customer: { name: 'Zero', credit_days: 0 } },
      ],
      []
    );
    expect(rows.find((r) => r.customerId === 1).creditDays).toBe(21);
    expect(rows.find((r) => r.customerId === 2).creditDays).toBeNull();
    expect(rows.find((r) => r.customerId === 3).creditDays).toBe(0);
  });
});

describe('credit-days collectible predicate', () => {
  const cap = new Date(2026, 10, 27, 23, 59, 59, 999);

  function abbasBill(monthIndex, amount) {
    return {
      customerId: 404,
      totalAmount: amount,
      paidAmount: 0,
      billDate: new Date(2026, monthIndex, 1, 12, 0, 0),
      dueDate: new Date(2026, monthIndex, 30, 12, 0, 0),
      customer: { name: 'ABBAS OPTICALS', credit_days: 60 },
    };
  }

  const abbasBills = [
    abbasBill(9, 20177),
    abbasBill(8, 86433),
    abbasBill(7, 72806),
    abbasBill(6, 63308),
  ];

  it('ABBAS OPTICALS credit_days 60 excludes 2026-10-01 and balances the three older bills at 222547', () => {
    expect(isInvoiceCollectible(abbasBills[0], cap)).toBe(false);
    expect(isInvoiceCollectible(abbasBills[1], cap)).toBe(true);
    expect(isInvoiceCollectible(abbasBills[2], cap)).toBe(true);
    expect(isInvoiceCollectible(abbasBills[3], cap)).toBe(true);

    const included = abbasBills.filter((bill) => isInvoiceCollectible(bill, cap));
    const rows = aggregateCollectionByCustomer(included, []);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      customerId: 404,
      customerName: 'ABBAS OPTICALS',
      creditDays: 60,
      balance: 222547,
      actual: 0,
      target: 222547,
    });
  });

  it('includes a same-day due even when the cap timestamp is earlier that day', () => {
    const morning = new Date(2026, 10, 27, 8, 0, 0);
    expect(
      isInvoiceCollectible(
        { dueDate: new Date(2026, 10, 27, 18, 30, 0), customer: { credit_days: null } },
        morning
      )
    ).toBe(true);
  });

  it('credit days of 30 or less include every split, and 40 to 120 drop the younger splits', () => {
    const due30 = new Date(2026, 10, 7, 12);
    const due60 = new Date(2026, 9, 13, 12);
    const due90 = new Date(2026, 8, 8, 12);
    const flags = {
      0: [true, true, true],
      30: [true, true, true],
      40: [false, true, true],
      50: [false, true, true],
      60: [false, true, true],
      90: [false, false, true],
      120: [false, false, true],
    };
    for (const [credit, expected] of Object.entries(flags)) {
      const days = Number(credit);
      expect(isInvoiceCollectible({ dueDate: due30, customer: { credit_days: days } }, cap)).toBe(expected[0]);
      expect(isInvoiceCollectible({ dueDate: due60, customer: { credit_days: days } }, cap)).toBe(expected[1]);
      expect(isInvoiceCollectible({ dueDate: due90, customer: { credit_days: days } }, cap)).toBe(expected[2]);
    }
    expect(isInvoiceCollectible({ dueDate: due30, customer: { credit_days: null } }, cap)).toBe(true);
    expect(
      isInvoiceCollectible(
        { dueDate: new Date(2026, 9, 30, 12), totalAmount: 56365, paidAmount: 0, customer: { credit_days: 40 } },
        cap
      )
    ).toBe(false);
  });
});

describe('Finance Dashboard collection cap', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.invoiceFindMany.mockResolvedValue([]);
    mocks.paymentFindMany.mockResolvedValue([]);
  });

  it('TC-3 filters collectible invoices in memory at the as-of day and keeps the receipt window', async () => {
    mocks.invoiceFindMany.mockResolvedValue([
      {
        customerId: 1,
        totalAmount: 10,
        paidAmount: 0,
        billDate: null,
        dueDate: new Date(2026, 7, 15, 12, 0, 0),
        customer: { name: 'SameDay', credit_days: 60 },
      },
      {
        customerId: 2,
        totalAmount: 99,
        paidAmount: 0,
        billDate: null,
        dueDate: new Date(2026, 8, 1, 12, 0, 0),
        customer: { name: 'NextDay', credit_days: 60 },
      },
    ]);

    const rows = await finance._getCollectionByCustomer(new Date(2026, 8, 15, 10, 0, 0));

    const invoiceArgs = mocks.invoiceFindMany.mock.calls[0][0];
    expect(invoiceArgs.where.dueDate).toBeUndefined();
    expect(invoiceArgs.where.billDate).toBeUndefined();
    expect(invoiceArgs.where.createdAt).toBeUndefined();
    expect(invoiceArgs.where.status).toEqual({ in: ['ISSUED', 'PARTIALLY_PAID'] });
    expect(invoiceArgs.where.deleteStatus).toBe(false);
    expect(invoiceArgs.select.billDate).toBe(true);
    expect(invoiceArgs.select.dueDate).toBe(true);
    expect(invoiceArgs.select.customer.select.credit_days).toBe(true);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ customerId: 1, balance: 10, actual: 0, target: 10 });

    const pay = mocks.paymentFindMany.mock.calls[0][0].where;
    expect(pay.cancelledStatus).toBe(false);
    expect(pay.delete_status).toBe(false);
    expect(pay.paymentDate.gte.getFullYear()).toBe(2026);
    expect(pay.paymentDate.gte.getMonth()).toBe(8);
    expect(pay.paymentDate.gte.getDate()).toBe(1);
    expect(pay.paymentDate.lte.getDate()).toBe(15);
    expect(pay.paymentDate.lte.getMonth()).toBe(8);
    expect(mocks.paymentFindMany.mock.calls[0][0].select.customer.select.credit_days).toBe(true);
  });

  it('TC-4 Finance Dashboard invoice query has no period-start lower bound and no dueDate filter', async () => {
    await finance._getCollectionByCustomer(new Date(2026, 8, 15));
    const where = mocks.invoiceFindMany.mock.calls[0][0].where;
    expect(where.dueDate).toBeUndefined();
    expect(where.billDate).toBeUndefined();
    expect(where.createdAt).toBeUndefined();
  });

  it('ABBAS OPTICALS customer 404 is Balance 222547 for cap 2026-11-27', async () => {
    const customer = { name: 'ABBAS OPTICALS', credit_days: 60 };
    mocks.invoiceFindMany.mockResolvedValue([
      { customerId: 404, totalAmount: 20177, paidAmount: 0, billDate: new Date(2026, 9, 1, 12), dueDate: new Date(2026, 9, 30, 12), customer },
      { customerId: 404, totalAmount: 86433, paidAmount: 0, billDate: new Date(2026, 8, 1, 12), dueDate: new Date(2026, 8, 30, 12), customer },
      { customerId: 404, totalAmount: 72806, paidAmount: 0, billDate: new Date(2026, 7, 1, 12), dueDate: new Date(2026, 7, 30, 12), customer },
      { customerId: 404, totalAmount: 63308, paidAmount: 0, billDate: new Date(2026, 6, 1, 12), dueDate: new Date(2026, 6, 30, 12), customer },
    ]);

    const rows = await finance._getCollectionByCustomer(new Date(2026, 10, 27, 15, 0, 0));
    expect(mocks.invoiceFindMany.mock.calls[0][0].where.dueDate).toBeUndefined();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      customerId: 404,
      creditDays: 60,
      balance: 222547,
      actual: 0,
      target: 222547,
    });
  });
});

describe('Billing outstanding collectible cap', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('TC-3 Billing due cap is min(today, filter endDate) with no period start and no dueDate filter', async () => {
    const today = new Date();
    const aged = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 31, 12);
    const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1, 12);
    const credit60 = { ...issuedInvoice().customer, credit_days: 60 };
    mocks.invoiceFindMany.mockResolvedValue([
      issuedInvoice({ id: 1, dueDate: aged, billDate: null, totalAmount: 10, customer: credit60 }),
      issuedInvoice({
        id: 2,
        invoiceNo: 'INV-LATER',
        customerId: 8,
        dueDate: tomorrow,
        billDate: null,
        totalAmount: 20,
        customer: { ...credit60, id: 8, name: 'Later' },
      }),
    ]);
    const future = await payments.getOutstanding({ collectible: true, endDate: '2099-12-31', groupBy: 'invoice' });
    const futureWhere = mocks.invoiceFindMany.mock.calls[0][0].where;
    expect(futureWhere.dueDate).toBeUndefined();
    expect(futureWhere.billDate).toBeUndefined();
    expect(futureWhere.status).toEqual({ in: ['ISSUED', 'PARTIALLY_PAID'] });
    expect(future.invoices.map((row) => row.id)).toEqual([1]);

    const filterEnd = new Date('2020-01-15');
    filterEnd.setHours(23, 59, 59, 999);
    const onCap = new Date(filterEnd.getFullYear(), filterEnd.getMonth(), filterEnd.getDate() - 31, 12);
    const afterCap = new Date(filterEnd.getFullYear(), filterEnd.getMonth(), filterEnd.getDate() + 1, 12);
    const prior = new Date(filterEnd.getFullYear(), filterEnd.getMonth(), filterEnd.getDate() - 400, 12);
    mocks.invoiceFindMany.mockResolvedValue([
      issuedInvoice({ id: 11, dueDate: onCap, billDate: null, totalAmount: 10, customer: credit60 }),
      issuedInvoice({
        id: 12,
        invoiceNo: 'INV-AFTER',
        customerId: 8,
        dueDate: afterCap,
        billDate: null,
        totalAmount: 20,
        customer: { ...credit60, id: 8 },
      }),
      issuedInvoice({
        id: 13,
        invoiceNo: 'INV-PRIOR',
        customerId: 9,
        dueDate: prior,
        billDate: null,
        totalAmount: 5,
        customer: { ...credit60, id: 9 },
      }),
    ]);
    const past = await payments.getOutstanding({ collectible: true, endDate: '2020-01-15', groupBy: 'invoice' });
    const pastWhere = mocks.invoiceFindMany.mock.calls[1][0].where;
    expect(pastWhere.dueDate).toBeUndefined();
    expect(past.invoices.map((row) => row.id)).toEqual([11, 13]);
  });

  it('TC-4 and TC-7 prior unpaid stays in, and null credit_days stays null', async () => {
    mocks.invoiceFindMany.mockResolvedValue([
      issuedInvoice({ credit_days: undefined, customer: { ...issuedInvoice().customer, credit_days: null } }),
      issuedInvoice({
        id: 2,
        invoiceNo: 'INV-2',
        customerId: 6,
        totalAmount: 40,
        customer: { ...issuedInvoice().customer, id: 6, name: 'ZeroDays', credit_days: 0 },
      }),
      issuedInvoice({
        id: 3,
        invoiceNo: 'INV-3',
        customerId: 7,
        totalAmount: 80,
        customer: { ...issuedInvoice().customer, id: 7, name: 'Thirty', credit_days: 30 },
      }),
    ]);

    const result = await payments.getOutstanding({
      collectible: true,
      groupBy: 'customer',
      endDate: '2026-11-27',
    });
    const byId = Object.fromEntries(result.groups.map((g) => [g.customerId, g]));
    expect(byId[5].creditDays).toBeNull();
    expect(byId[6].creditDays).toBe(0);
    expect(byId[7].creditDays).toBe(30);
    expect(byId[5].invoices[0].outstanding).toBe(100);

    expect(mocks.invoiceFindMany.mock.calls[0][0].where.dueDate).toBeUndefined();
    expect(mocks.invoiceFindMany.mock.calls[0][0].where.createdAt).toBeUndefined();
  });
});

describe('Customer 360 collection target', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    primeCustomer360();
  });

  it('TC-8 overview collectible cap is end of today with no month-start, and the card amount is unpaid', async () => {
    const today = new Date();
    const aged = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 45, 18, 30, 0);
    const recent = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 5, 12);
    mocks.invoiceFindMany.mockImplementation(async (args) => {
      if (args.select?.billDate) {
        return [
          {
            totalAmount: 1000,
            paidAmount: 400,
            billDate: null,
            dueDate: aged,
            customer: { credit_days: 60 },
          },
          {
            totalAmount: 50,
            paidAmount: 0,
            billDate: null,
            dueDate: recent,
            customer: { credit_days: 60 },
          },
        ];
      }
      return [];
    });

    const overview = await customer360.getOverview(1);
    const targetCall = mocks.invoiceFindMany.mock.calls.find((call) => call[0].select?.billDate);
    expect(targetCall[0].where.dueDate).toBeUndefined();
    expect(targetCall[0].where.billDate).toBeUndefined();
    expect(targetCall[0].where.createdAt).toBeUndefined();
    expect(targetCall[0].select.customer.select.credit_days).toBe(true);
    expect(targetCall[0].where.status).toEqual({ in: ['ISSUED', 'PARTIALLY_PAID'] });
    const agingCall = mocks.invoiceFindMany.mock.calls.find((call) => call[0].select?.dueDate && !call[0].select?.billDate);
    expect(agingCall[0].where.dueDate).toBeUndefined();
    expect(overview.cards.collectionTarget.amount).toBe(600);
    expect(overview.cards.collectionTarget.count).toBe(1);

    const actualWhere = mocks.paymentAggregate.mock.calls[0][0].where;
    const monthEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0);
    expect(actualWhere.paymentDate.gte.getDate()).toBe(1);
    expect(actualWhere.paymentDate.lte.getDate()).toBe(monthEnd.getDate());
    expect(actualWhere.cancelledStatus).toBe(false);
    expect(overview.cards.collectionActual.amount).toBe(250);
  });

  it('TC-8 collectionTarget card list filters then paginates, and collectionActual stays the month window', async () => {
    const today = new Date();
    const aged = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 45, 18, 30, 0);
    const recent = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 5, 12);
    const openRows = Array.from({ length: 6 }, (_, index) => ({
      id: index + 1,
      invoiceNo: `INV-${index + 1}`,
      status: 'ISSUED',
      totalAmount: 10,
      paidAmount: 0,
      dueDate: aged,
      billDate: null,
      createdAt: aged,
      customer: { credit_days: 60 },
    }));
    openRows.push({
      id: 99,
      invoiceNo: 'RECENT',
      status: 'ISSUED',
      totalAmount: 999,
      paidAmount: 0,
      dueDate: recent,
      billDate: null,
      createdAt: aged,
      customer: { credit_days: 60 },
    });
    mocks.invoiceFindMany.mockResolvedValue(openRows);

    const page = await customer360.getCardList(1, 'collectionTarget', { page: 2, limit: 5 });
    const targetArgs = mocks.invoiceFindMany.mock.calls[0][0];
    expect(targetArgs.where.dueDate).toBeUndefined();
    expect(targetArgs.skip).toBeUndefined();
    expect(targetArgs.take).toBeUndefined();
    expect(targetArgs.select.billDate).toBe(true);
    expect(targetArgs.select.customer.select.credit_days).toBe(true);
    expect(targetArgs.where.status).toEqual({ in: ['ISSUED', 'PARTIALLY_PAID'] });
    expect(page.pagination.total).toBe(6);
    expect(page.data).toHaveLength(1);
    expect(page.data[0].id).toBe(6);
    expect(page.data[0].balance).toBe(10);

    mocks.invoiceFindMany.mockClear();
    await customer360.getCardList(1, 'collectionActual');
    const actualWhere = mocks.paymentFindMany.mock.calls[0][0].where;
    const monthEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0);
    expect(actualWhere.paymentDate.gte.getDate()).toBe(1);
    expect(actualWhere.paymentDate.lte.getDate()).toBe(monthEnd.getDate());
    expect(actualWhere.paymentDate.lte.getMonth()).toBe(monthEnd.getMonth());
    expect(actualWhere.cancelledStatus).toBe(false);
  });
});

describe('Collection column source', () => {
  it('TC-7 Billing and Finance Dashboard show the shared columns and Billing receipts are not capped at 500', () => {
    const collectionTab = readSrc('pages/Accounting/BillingAndInvoicing/CollectionTab.jsx');
    const dashboardTable = readSrc('pages/Accounting/FinanceDashboard/CollectionByCustomerTable.jsx');

    for (const src of [collectionTab, dashboardTable]) {
      expect(src).toContain('Customer');
      expect(src).toContain('Credit days');
      expect(src).toContain('Target');
      expect(src).toContain('Actual');
      expect(src).toContain('Balance to collect');
      expect(src).toMatch(/creditDays == null \? ""/);
    }

    expect(collectionTab).not.toMatch(/limit:\s*500/);
    expect(collectionTab).toContain('pagination?.totalPages');
    expect(collectionTab).toContain('receiptCapDate');
    expect(collectionTab).toContain('collectible: true');
    expect(collectionTab).not.toMatch(/creditDays \?\? 0/);
    expect(collectionTab).not.toMatch(/creditDays \|\| 0/);

    const outstanding = readSrc('backend/services/customerPaymentService.js');
    expect(outstanding).toContain('creditDays: c.credit_days ?? null');
    expect(outstanding).not.toContain('creditDays: c.credit_days ?? 0');
  });
});

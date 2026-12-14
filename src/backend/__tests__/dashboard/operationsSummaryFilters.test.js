import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  invoiceFindMany: vi.fn(),
  invoiceGroupBy: vi.fn(),
  paymentFindMany: vi.fn(),
  saleOrderCount: vi.fn(),
  saleOrderGroupBy: vi.fn(),
  saleOrderFindMany: vi.fn(),
  poFindMany: vi.fn(),
  poCount: vi.fn(),
  inventoryDash: vi.fn(),
  specCounts: vi.fn(),
  specAlerts: vi.fn(),
}));

vi.mock('../../config/prisma.js', () => ({
  default: {
    invoice: { findMany: mocks.invoiceFindMany, groupBy: mocks.invoiceGroupBy },
    customerPaymentVoucher: { findMany: mocks.paymentFindMany },
    saleOrder: {
      count: mocks.saleOrderCount,
      groupBy: mocks.saleOrderGroupBy,
      findMany: mocks.saleOrderFindMany,
    },
    purchaseOrder: { findMany: mocks.poFindMany, count: mocks.poCount },
  },
}));

vi.mock('../../services/inventory.service.js', () => ({
  default: class {
    getInventoryDashboardEnhanced(...args) {
      return mocks.inventoryDash(...args);
    }

    getSpecAlertCounts(...args) {
      return mocks.specCounts(...args);
    }

    getSpecAlerts(...args) {
      return mocks.specAlerts(...args);
    }
  },
}));

import { DashboardService } from '../../services/dashboardService.js';
import { currentCalendarMonth } from '../../utils/calendarDate.js';

const service = new DashboardService();
const RANGE = { from: '2026-04-01', to: '2026-04-30' };
const PERF = { perfMode: 'daily', perfYear: '2026', perfMonth: '12' };

function noon(year, month, day) {
  return new Date(year, month - 1, day, 12, 0, 0, 0);
}

function salesInvoice({ id, invoiceNo, customerId, name, amount, when }) {
  return {
    id,
    invoiceNo,
    status: 'ISSUED',
    customerId,
    totalAmount: amount,
    billDate: when,
    createdAt: when,
    customer: { name },
  };
}

const scopedSales = [
  salesInvoice({ id: 1, invoiceNo: 'INV-END', customerId: 7, name: 'Selected', amount: 80, when: noon(2026, 4, 30) }),
  salesInvoice({ id: 2, invoiceNo: 'INV-YDAY', customerId: 7, name: 'Selected', amount: 20, when: noon(2026, 4, 29) }),
  salesInvoice({ id: 3, invoiceNo: 'INV-PRIOR', customerId: 7, name: 'Selected', amount: 25, when: noon(2026, 3, 10) }),
];

const performanceSales = [
  salesInvoice({ id: 10, invoiceNo: 'INV-PERF', customerId: 99, name: 'Other', amount: 500, when: noon(2026, 12, 10) }),
  salesInvoice({ id: 11, invoiceNo: 'INV-PREV', customerId: 99, name: 'Other', amount: 50, when: noon(2026, 11, 15) }),
];

const scopedOpen = [{
  id: 51,
  invoiceNo: 'SEL-OPEN',
  customerId: 7,
  totalAmount: 40,
  paidAmount: 0,
  billDate: noon(2026, 4, 10),
  createdAt: noon(2026, 4, 10),
  dueDate: noon(2026, 4, 20),
  customer: { name: 'Selected', credit_days: 0 },
}];

const allOpen = [{
  id: 50,
  invoiceNo: 'OLD',
  customerId: 99,
  totalAmount: 80,
  paidAmount: 0,
  billDate: noon(2020, 1, 1),
  createdAt: noon(2020, 1, 1),
  dueDate: noon(2020, 1, 15),
  customer: { name: 'Other', credit_days: 30 },
}];

function whereHasSelection(where) {
  if (!where || typeof where !== 'object') return false;
  return where.customerId != null
    || where.lens_id != null
    || where.saleOrders != null
    || where.saleOrder != null
    || where.items != null;
}

function callsWhere(mockFn) {
  return mockFn.mock.calls.map((call) => call[0]?.where).filter(Boolean);
}

function installSelectionMocks() {
  mocks.invoiceFindMany.mockImplementation(async ({ where }) => {
    const open = Array.isArray(where.status?.in);
    const selected = whereHasSelection(where);
    if (open) return selected ? scopedOpen : allOpen;
    if (where.status?.not === 'CANCELLED') return selected ? scopedSales : performanceSales;
    return [];
  });
  mocks.invoiceGroupBy.mockImplementation(async ({ where }) => {
    const when = whereHasSelection(where) ? noon(2026, 4, 10) : noon(2020, 1, 1);
    return [{ customerId: 7, _min: { billDate: when, createdAt: when } }];
  });
  mocks.paymentFindMany.mockImplementation(async ({ where }) => {
    if (whereHasSelection(where)) {
      return [{ customerId: 7, totalAmount: 15, customer: { name: 'Selected', credit_days: 0 } }];
    }
    return [{ customerId: 99, totalAmount: 999, customer: { name: 'Other', credit_days: 30 } }];
  });
  mocks.saleOrderCount.mockImplementation(async ({ where }) => {
    const selected = where.customerId != null || where.lens_id != null;
    if (selected && where.status === 'CANCELLED') return 2;
    if (selected && where.procurementType === 'RX') return 4;
    if (selected) return 10;
    if (where.urgentOrder === true) return 3;
    if (where.deliverySchedule?.lt) return 5;
    if (where.deliverySchedule) return 6;
    return 0;
  });
  mocks.saleOrderGroupBy.mockImplementation(async ({ where }) => {
    if (where.customerId != null || where.lens_id != null) {
      return [{ status: 'DRAFT', _count: 9 }, { status: 'PO_RAISED', _count: 1 }];
    }
    return [{ status: 'DRAFT', _count: 1 }];
  });
  mocks.saleOrderFindMany.mockImplementation(async ({ where }) => {
    if (where.lens_id === 3 || where.customerId === 7) {
      return [{
        lensPrice: 80,
        fittingPrice: 0,
        tintingPrice: 0,
        rightEyeExtra: 0,
        leftEyeExtra: 0,
        discount: 0,
        additionalPrice: [],
        lensProduct: { lens_name: 'Selected Lens' },
      }];
    }
    return [{
      lensPrice: 500,
      fittingPrice: 0,
      tintingPrice: 0,
      rightEyeExtra: 0,
      leftEyeExtra: 0,
      discount: 0,
      additionalPrice: [],
      lensProduct: { lens_name: 'Other Lens' },
    }];
  });
  mocks.poCount.mockImplementation(async ({ where }) => (
    where.saleOrder?.customerId || where.lens_id ? 12 : 0
  ));
  mocks.poFindMany.mockResolvedValue([{
    id: 1,
    poNumber: 'PO-1',
    totalValue: 50,
    quantity: 2,
    receivedQty: 0,
    expectedDeliveryDate: null,
    status: 'DRAFT',
    vendor: { name: 'Vendor' },
  }]);
}

describe('operations summary customer and product filters', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.invoiceFindMany.mockResolvedValue([]);
    mocks.invoiceGroupBy.mockResolvedValue([]);
    mocks.paymentFindMany.mockResolvedValue([]);
    mocks.saleOrderCount.mockResolvedValue(0);
    mocks.saleOrderGroupBy.mockResolvedValue([]);
    mocks.saleOrderFindMany.mockResolvedValue([]);
    mocks.poFindMany.mockResolvedValue([]);
    mocks.poCount.mockResolvedValue(0);
    mocks.inventoryDash.mockResolvedValue({ productCount: 42, totalStockUnits: 100 });
    mocks.specCounts.mockResolvedValue({ lowStockCount: 1, outOfStockCount: 2, overStockCount: 3 });
    mocks.specAlerts.mockResolvedValue({
      data: [{
        id: 1,
        type: 'low',
        lensProduct: { lens_name: 'Power' },
        sph: '0.00',
        cyl: '0.00',
        add: '0.00',
        specQty: 1,
        minQty: 2,
        gap: 1,
      }],
      pagination: { totalPages: 1 },
    });
  });

  it('TC-5 blank or omitted customerId and productId leave the summary unfiltered', async () => {
    for (const query of [{}, { customerId: '', productId: '' }, { customerId: '   ', productId: null }]) {
      vi.clearAllMocks();
      const data = await service.getSummary({ ...RANGE, ...query });
      const wheres = [
        ...callsWhere(mocks.invoiceFindMany),
        ...callsWhere(mocks.invoiceGroupBy),
        ...callsWhere(mocks.paymentFindMany),
        ...callsWhere(mocks.saleOrderCount),
        ...callsWhere(mocks.saleOrderGroupBy),
        ...callsWhere(mocks.saleOrderFindMany),
        ...callsWhere(mocks.poFindMany),
        ...callsWhere(mocks.poCount),
      ];
      expect(wheres.some(whereHasSelection)).toBe(false);
      expect(data.stock.productCount).toBe(42);
      expect(data.sales.performance.mode).toBe('daily');
      expect(mocks.inventoryDash).toHaveBeenCalledWith({});
    }
  });

  it('TC-5 a non-integer or non-positive id is 400', async () => {
    const bad = ['0', '-1', '1.5', 'abc', '2abc'];
    for (const customerId of bad) {
      await expect(service.getSummary({ customerId })).rejects.toMatchObject({ statusCode: 400 });
    }
    for (const productId of bad) {
      await expect(service.getSummary({ productId })).rejects.toMatchObject({ statusCode: 400 });
    }
    expect(mocks.invoiceFindMany).not.toHaveBeenCalled();
  });

  it('TC-6 customer and product narrow header-range sections and rank inside that selection', async () => {
    installSelectionMocks();
    const data = await service.getSummary({
      ...RANGE,
      ...PERF,
      customerId: '7',
      productId: '3',
    });

    const salesWheres = callsWhere(mocks.invoiceFindMany).filter((where) => where.status?.not === 'CANCELLED');
    const filteredSales = salesWheres.find((where) => where.customerId === 7);
    const plainSales = salesWheres.find((where) => where.customerId == null);
    expect(filteredSales.saleOrders).toEqual({ some: { lens_id: 3 } });
    expect(plainSales.saleOrders).toBeUndefined();
    expect(plainSales.customerId).toBeUndefined();

    const openWheres = callsWhere(mocks.invoiceFindMany).filter((where) => Array.isArray(where.status?.in));
    expect(openWheres).toHaveLength(2);
    expect(openWheres.filter((where) => where.customerId === 7 && where.saleOrders?.some?.lens_id === 3)).toHaveLength(1);
    expect(openWheres.filter((where) => !whereHasSelection(where))).toHaveLength(1);

    for (const where of callsWhere(mocks.invoiceGroupBy)) {
      expect(where.customerId).toBe(7);
      expect(where.saleOrders).toEqual({ some: { lens_id: 3 } });
    }

    const paymentWhere = callsWhere(mocks.paymentFindMany)[0];
    expect(paymentWhere.customerId).toBe(7);
    expect(paymentWhere.items).toEqual({
      some: { invoice: { saleOrders: { some: { lens_id: 3 } } } },
    });

    const selectedOrders = callsWhere(mocks.saleOrderCount).filter((where) => where.customerId === 7);
    expect(selectedOrders.length).toBeGreaterThanOrEqual(3);
    for (const where of selectedOrders) expect(where.lens_id).toBe(3);
    for (const where of callsWhere(mocks.saleOrderGroupBy)) {
      expect(where.customerId).toBe(7);
      expect(where.lens_id).toBe(3);
    }

    const poWhere = callsWhere(mocks.poCount)[0];
    expect(poWhere.saleOrder).toEqual({ customerId: 7 });
    expect(poWhere.lens_id).toBe(3);
    expect(poWhere.status).toEqual({ in: ['DRAFT', 'PO_PARTIAL_RECEIVED'] });

    expect(data.customers.active).toBe(1);
    expect(data.customers.new).toBe(1);
    expect(data.customers.returning).toBe(0);
    expect(data.customers.top[0]).toMatchObject({ customerName: 'Selected', amount: 100 });
    expect(data.purchaseOrders.pendingInRange).toBe(12);
    expect(data.rxThisMonth).toBe(4);
    expect(data.outstanding.amount).toBe(40);
    expect(data.sales.thisMonth).toBe(100);
    expect(data.sales.lastMonth).toBe(25);
    expect(data.sales.today).toBe(80);
    expect(data.sales.yesterday).toBe(20);
    expect(data.ordersThisMonth).toBe(10);
    expect(data.averageOrderValue).toBe(10);
    expect(data.cancelledOrders).toBe(2);
    expect(data.overdue).toEqual({ amount: 40, customers: 1 });
    expect(data.collection.actual).toBe(15);
    expect(data.sales.top5.map((row) => row.invoiceNo)).toEqual(['INV-END', 'INV-YDAY']);
    expect(data.sales.topProduct).toMatchObject({ name: 'Selected Lens' });
    expect(data.lab.draft).toBe(9);
    expect(data.lab.poRaised).toBe(1);
    expect(mocks.saleOrderFindMany.mock.calls[0][0].where).toEqual(expect.objectContaining({
      customerId: 7,
      lens_id: 3,
      deleteStatus: false,
    }));

    const exported = await service.getSummary({
      ...RANGE,
      ...PERF,
      customerId: '7',
      productId: '3',
    }, { exportLists: true });
    expect(exported.sales.products[0].name).toBe('Selected Lens');
    expect(exported.sales.top5.map((row) => row.invoiceNo)).toEqual(['INV-END', 'INV-YDAY']);
    expect(exported.watchlist.rows[0].invoiceNo).toBe('OLD');
    expect(exported.purchaseOrders.pendingInRange).toBe(12);
    expect(exported.stock.shortages[0].lensName).toBe('Power');
  });

  it('TC-6 a customer matches the sale order and a product matches the purchase-order lens', async () => {
    installSelectionMocks();
    await service.getSummary({ ...RANGE, customerId: ['7'] });
    let poWhere = callsWhere(mocks.poCount).at(-1);
    expect(poWhere.saleOrder).toEqual({ customerId: 7 });
    expect(poWhere.lens_id).toBeUndefined();
    const customerSales = callsWhere(mocks.invoiceFindMany).find((where) => where.customerId === 7);
    expect(customerSales.saleOrders).toBeUndefined();

    await service.getSummary({ ...RANGE, productId: '3' });
    poWhere = callsWhere(mocks.poCount).at(-1);
    expect(poWhere.lens_id).toBe(3);
    expect(poWhere.saleOrder).toBeUndefined();
    expect(poWhere.customerId).toBeUndefined();
    const productSales = callsWhere(mocks.invoiceFindMany).find((where) => where.saleOrders && where.customerId == null && where.status?.not === 'CANCELLED');
    expect(productSales.saleOrders).toEqual({ some: { lens_id: 3 } });
  });

  it('TC-7 customer and product do not change performance, stock, open purchase orders, delivery, or the watchlist', async () => {
    installSelectionMocks();
    const data = await service.getSummary({
      ...RANGE,
      ...PERF,
      customerId: '7',
      productId: '3',
    });

    expect(data.sales.performance.total).toBe(500);
    expect(data.sales.performance.previousTotal).toBe(50);
    expect(data.stock).toMatchObject({
      productCount: 42,
      units: 100,
      low: 2,
      out: 4,
      over: 6,
    });
    expect(data.stock.shortages.every((row) => row.lensName === 'Power')).toBe(true);
    expect(mocks.inventoryDash).toHaveBeenCalledWith({});
    expect(mocks.specAlerts.mock.calls.map((call) => call[0])).toEqual([
      { godownType: 'RX', page: 1, limit: 100 },
      { godownType: 'STOCK', page: 1, limit: 100 },
    ]);
    expect(mocks.specCounts.mock.calls.map((call) => call[0])).toEqual(['RX', 'STOCK']);

    const listWhere = callsWhere(mocks.poFindMany)[0];
    expect(listWhere.saleOrder).toBeUndefined();
    expect(listWhere.lens_id).toBeUndefined();
    expect(listWhere.customerId).toBeUndefined();
    expect(data.purchaseOrders.count).toBe(1);
    expect(data.purchaseOrders.pendingValue).toBe(50);
    expect(data.purchaseOrders.expectedThisWeek).toBe(0);
    expect(data.purchaseOrders.rows[0].number).toBe('PO-1');

    const delivery = callsWhere(mocks.saleOrderCount).filter((where) => where.deliverySchedule || where.urgentOrder);
    expect(delivery.length).toBe(3);
    for (const where of delivery) {
      expect(where.customerId).toBeUndefined();
      expect(where.lens_id).toBeUndefined();
    }
    expect(data.delivery).toEqual({ dueToday: 6, overdue: 5, urgent: 3 });
    expect(data.watchlist.total).toBe(1);
    expect(data.watchlist.rows[0].invoiceNo).toBe('OLD');
  });

  it('TC-9 both dates omitted uses the current calendar month', async () => {
    const month = currentCalendarMonth(new Date());
    const data = await service.getSummary({});
    expect(data.from).toBe(month.from);
    expect(data.to).toBe(month.to);
  });
});

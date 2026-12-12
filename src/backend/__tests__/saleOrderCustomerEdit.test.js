import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockTx = {
  customer: {
    findUnique: vi.fn(),
    update: vi.fn(),
  },
  saleOrder: {
    update: vi.fn(),
  },
};

const mockPrisma = {
  saleOrder: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
  },
  customer: {
    findUnique: vi.fn(),
  },
  $transaction: vi.fn(async (fn) => fn(mockTx)),
};

vi.mock('../config/prisma.js', () => ({
  default: mockPrisma,
}));

vi.mock('../utils/auditLogger.js', () => ({
  logCreate: vi.fn(),
  logUpdate: vi.fn(),
  logDelete: vi.fn(),
}));

vi.mock('../utils/errorLogger.js', () => ({
  logDatabaseError: vi.fn().mockResolvedValue(undefined),
  logValidationError: vi.fn().mockResolvedValue(undefined),
  logNotFoundError: vi.fn().mockResolvedValue(undefined),
  logBusinessError: vi.fn().mockResolvedValue(undefined),
}));

const {
  default: SaleOrderService,
  computeSaleOrderReservedTotal,
  assertCustomerCreditLimit,
} = await import('../services/saleOrderService.js');

const makeDraftOrder = (overrides = {}) => ({
  id: 10,
  orderNo: 'SO-2026-12-0005',
  status: 'DRAFT',
  deleteStatus: false,
  invoiceId: null,
  customerId: 1,
  customerRefNo: 'REF-100',
  rightEye: true,
  leftEye: false,
  rightCylindrical: '0',
  rightAxis: '90',
  leftCylindrical: null,
  leftAxis: null,
  freeLens: false,
  lensPrice: 1000,
  discount: 10, // net lens = 900
  rightEyeExtra: 100,
  leftEyeExtra: 0,
  fittingPrice: 50,
  tintingPrice: 0,
  additionalPrice: [{ label: 'Edge', value: '50' }], // total = 1100
  ...overrides,
});

describe('SaleOrderService updateSaleOrder customer edit', () => {
  let service;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new SaleOrderService();
    mockPrisma.$transaction.mockImplementation(async (fn) => fn(mockTx));
  });

  it('computes un-invoiced reserved total accurately', () => {
    expect(
      computeSaleOrderReservedTotal({
        lensPrice: 1000,
        discount: 10,
        rightEyeExtra: 100,
        leftEyeExtra: 50,
        fittingPrice: 200,
        tintingPrice: 100,
        additionalPrice: [{ value: '50' }, { value: 25 }],
      })
    ).toBe(1425);
    expect(computeSaleOrderReservedTotal(null)).toBe(0);
  });

  it('enforces credit limit cleanly', () => {
    expect(() =>
      assertCustomerCreditLimit({ credit_limit: 0, reserved_amount: 9999, outstanding_credit: 9999 }, 500)
    ).not.toThrow();

    expect(() =>
      assertCustomerCreditLimit({ credit_limit: 5000, reserved_amount: 3000, outstanding_credit: 1000 }, 999)
    ).not.toThrow();

    expect(() =>
      assertCustomerCreditLimit({ credit_limit: 5000, reserved_amount: 3000, outstanding_credit: 1500 }, 500)
    ).toThrow(/Credit limit exceeded/);
  });

  it('rejects non-admin users changing customerId on a DRAFT order with 403', async () => {
    mockPrisma.saleOrder.findUnique.mockResolvedValue(makeDraftOrder());

    await expect(
      service.updateSaleOrder(
        10,
        { customerId: 2, updatedBy: 20 },
        20,
        { user: { id: 20, role_id: 2, role: { id: 2, name: 'Sales' } } }
      )
    ).rejects.toMatchObject({
      statusCode: 403,
      code: 'FORBIDDEN_CUSTOMER_CHANGE',
    });

    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it('allows non-admin users to update other fields when customerId is unchanged', async () => {
    const existing = makeDraftOrder();
    mockPrisma.saleOrder.findUnique.mockResolvedValue(existing);
    mockPrisma.customer.findUnique.mockResolvedValue({
      id: 1,
      credit_limit: 5000,
      reserved_amount: 1100,
      outstanding_credit: 0,
    });
    mockTx.saleOrder.update.mockResolvedValue({
      ...existing,
      remark: 'Updated remark',
      customer: { id: 1, name: 'Old Customer' },
    });

    const updated = await service.updateSaleOrder(
      10,
      { customerId: 1, remark: 'Updated remark', updatedBy: 20 },
      20,
      { user: { id: 20, role_id: 2, role: { id: 2, name: 'Sales' } } }
    );

    expect(updated.remark).toBe('Updated remark');
    expect(mockTx.customer.update).not.toHaveBeenCalled();
    expect(mockTx.saleOrder.update).toHaveBeenCalledOnce();
  });

  it('rejects Admin changing customer on non-DRAFT order', async () => {
    mockPrisma.saleOrder.findUnique.mockResolvedValue(makeDraftOrder({ status: 'CONFIRMED' }));

    await expect(
      service.updateSaleOrder(
        10,
        { customerId: 2, updatedBy: 1 },
        1,
        { user: { id: 1, role_id: 1, role: { id: 1, name: 'System' } } }
      )
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'ORDER_NOT_EDITABLE',
    });
  });

  it('re-checks customerRefNo uniqueness under new customer even if customerRefNo is unchanged', async () => {
    mockPrisma.saleOrder.findUnique.mockResolvedValue(makeDraftOrder({ customerId: 1, customerRefNo: 'REF-100' }));
    mockPrisma.customer.findUnique.mockResolvedValue({
      id: 2,
      credit_limit: 10000,
      reserved_amount: 0,
      outstanding_credit: 0,
    });
    mockPrisma.saleOrder.findFirst.mockResolvedValue({ id: 99, orderNo: 'SO-2026-12-0001' });

    await expect(
      service.updateSaleOrder(
        10,
        { customerId: 2, updatedBy: 1 },
        1,
        { user: { id: 1, role_id: 7, role: { id: 7, name: 'Admin' } } }
      )
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'DUPLICATE_CUSTOMER_REF',
    });

    expect(mockPrisma.saleOrder.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          customerId: 2,
          customerRefNo: { equals: 'REF-100', mode: 'insensitive' },
          id: { not: 10 },
        }),
      })
    );
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it('blocks customer transfer when new customer credit limit would be exceeded', async () => {
    mockPrisma.saleOrder.findUnique.mockResolvedValue(makeDraftOrder({ customerId: 1 }));
    mockPrisma.customer.findUnique.mockResolvedValue({
      id: 2,
      credit_limit: 2000,
      reserved_amount: 1200,
      outstanding_credit: 0,
    });

    await expect(
      service.updateSaleOrder(
        10,
        { customerId: 2, lensPrice: 900, discount: 0, fittingPrice: 0, tintingPrice: 0, rightEyeExtra: 0, leftEyeExtra: 0, additionalPrice: [], updatedBy: 1 },
        1,
        { user: { id: 1, role_id: 7, role: { id: 7, name: 'Admin' } } }
      )
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'CREDIT_LIMIT_EXCEEDED',
    });

    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it('allows Admin to change customer on DRAFT order and moves reserved_amount atomically', async () => {
    const existing = makeDraftOrder({ customerId: 1 }); // old total = 1100
    mockPrisma.saleOrder.findUnique.mockResolvedValue(existing);
    mockPrisma.customer.findUnique.mockResolvedValue({
      id: 2,
      credit_limit: 10000,
      reserved_amount: 500,
      outstanding_credit: 200,
    });
    mockPrisma.saleOrder.findFirst.mockResolvedValue(null);

    mockTx.customer.findUnique
      .mockResolvedValueOnce({ id: 1, reserved_amount: 900 }) // clamped decrement check (min(900, 1100) = 900)
      .mockResolvedValueOnce({ id: 2, credit_limit: 10000, reserved_amount: 500, outstanding_credit: 200 });

    mockTx.saleOrder.update.mockResolvedValue({
      ...existing,
      customerId: 2,
      lensPrice: 1200,
      discount: 0,
      fittingPrice: 100,
      rightEyeExtra: 0,
      leftEyeExtra: 0,
      additionalPrice: [],
      customer: { id: 2, name: 'New Customer' },
    });

    const result = await service.updateSaleOrder(
      10,
      {
        customerId: 2,
        lensPrice: 1200,
        discount: 0,
        rightEyeExtra: 0,
        leftEyeExtra: 0,
        fittingPrice: 100,
        tintingPrice: 0,
        additionalPrice: [],
        updatedBy: 1,
      },
      1,
      { user: { id: 1, role_id: 7, role: { id: 7, name: 'Admin' } } }
    );

    expect(result.customerId).toBe(2);
    expect(mockTx.customer.update).toHaveBeenNthCalledWith(1, {
      where: { id: 1 },
      data: { reserved_amount: { decrement: 900 } },
    });
    expect(mockTx.customer.update).toHaveBeenNthCalledWith(2, {
      where: { id: 2 },
      data: { reserved_amount: { increment: 1300 } },
    });
    expect(mockTx.saleOrder.update).toHaveBeenCalledOnce();
  });
});

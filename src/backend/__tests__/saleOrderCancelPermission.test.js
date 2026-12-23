import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const mockTx = {
  saleOrder: {
    findUnique: vi.fn(),
    update: vi.fn(),
  },
  saleOrderStatusLog: {
    create: vi.fn(),
  },
  purchaseOrder: {
    update: vi.fn(),
  },
  inventoryItem: {
    findMany: vi.fn(),
    update: vi.fn(),
  },
  inventoryTransaction: {
    findMany: vi.fn(),
    deleteMany: vi.fn(),
  },
  inventoryStock: {
    findFirst: vi.fn(),
    update: vi.fn(),
  },
  customer: {
    findUnique: vi.fn(),
    update: vi.fn(),
  },
};

const mockPrisma = {
  role: {
    findUnique: vi.fn(),
  },
  permission: {
    findMany: vi.fn(),
  },
  saleOrder: {
    findUnique: vi.fn(),
    findMany: vi.fn(),
    update: vi.fn(),
  },
  customer: {
    findUnique: vi.fn(),
    update: vi.fn(),
  },
  $transaction: vi.fn(async (arg) => {
    if (typeof arg === 'function') return arg(mockTx);
    return Promise.all(arg);
  }),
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
  logDatabaseError: vi.fn(),
  logValidationError: vi.fn(),
  logNotFoundError: vi.fn(),
  logBusinessError: vi.fn(),
}));

const {
  ROLE_PERMISSION_ACTIONS,
  PERMISSION_CATALOG,
} = await import('../../constants/role.constants.js');
const { getRolePermissions } = await import('../services/roleService.js');
const { hasModulePermission } = await import('../utils/freeLensApproval.js');
const { canTransition } = await import('../constants/saleOrderStatus.js');
const { default: saleOrderStatusService } = await import('../services/saleOrderStatusService.js');
const { default: saleOrderWorkflowService } = await import('../services/saleOrderWorkflowService.js');
const { default: SaleOrderService } = await import('../services/saleOrderService.js');
const { SaleOrderController } = await import('../controllers/saleOrderController.js');
const { canUserCancelSaleOrder } = await import('../../pages/SaleOrder/SaleOrder.constants.js');

const adminUser = { id: 1, role_id: 1, role: { id: 1, name: 'Admin', permissions: [] } };
const salesWithoutCancel = {
  id: 2,
  role_id: 2,
  role: {
    id: 2,
    name: 'Sales',
    permissions: [
      { subject: 'sale_orders', action: 'Screen' },
      { subject: 'sale_orders', action: 'View' },
      { subject: 'sale_orders', action: 'Create' },
    ],
  },
};
const managerWithCancel = {
  id: 3,
  role_id: 3,
  role: {
    id: 3,
    name: 'Manager',
    permissions: [{ subject: 'sale_orders', action: 'Cancel' }],
  },
};

describe('Sale Order Cancel after PO Receive/Inward & Access Control', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTx.inventoryItem.findMany.mockResolvedValue([]);
    mockTx.inventoryTransaction.findMany.mockResolvedValue([]);
    mockTx.saleOrderStatusLog.create.mockResolvedValue({ id: 1 });
  });

  it('registers Cancel under Sale Orders in Access Control catalog and formats DB permissions', async () => {
    expect(ROLE_PERMISSION_ACTIONS.CANCEL).toBe('Cancel');

    const soCatalog = PERMISSION_CATALOG.find((p) => p.key === 'sale_orders');
    expect(soCatalog.actions).toEqual({
      Screen: false,
      Create: false,
      Edit: false,
      View: false,
      Delete: false,
      Cancel: false,
    });

    const custCatalog = PERMISSION_CATALOG.find((p) => p.key === 'customers');
    expect(custCatalog.actions.Cancel).toBeUndefined();

    mockPrisma.permission.findMany.mockResolvedValueOnce([
      { subject: 'sale_orders', action: 'View' },
      { subject: 'sale_orders', action: 'Cancel' },
    ]);
    const formatted = await getRolePermissions(3);
    const formattedSo = formatted.permissions.find((p) => p.key === 'sale_orders');
    expect(formattedSo.actions.View).toBe(true);
    expect(formattedSo.actions.Cancel).toBe(true);
    expect(formattedSo.actions.Delete).toBe(false);

    expect(hasModulePermission(adminUser, 'sale_orders', 'Cancel')).toBe(true);
    expect(hasModulePermission(managerWithCancel, 'sale_orders', 'Cancel')).toBe(true);
    expect(hasModulePermission(salesWithoutCancel, 'sale_orders', 'Cancel')).toBe(false);
  });

  it('enforces Cancel permission on POST /api/sale-orders/:id/cancel controller', async () => {
    const controller = new SaleOrderController();
    const res = {
      statusCode: 200,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        this.body = payload;
        return this;
      },
    };
    const next = vi.fn();

    await controller.cancelSaleOrder(
      { params: { id: '55' }, body: { remark: 'Wrong power' }, user: salesWithoutCancel },
      res,
      next
    );
    expect(res.statusCode).toBe(403);
    expect(res.body.success).toBe(false);
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();

    const spyWorkflow = vi
      .spyOn(saleOrderWorkflowService, 'cancelSaleOrder')
      .mockResolvedValueOnce({ id: 55, status: 'CANCELLED' });

    await controller.cancelSaleOrder(
      { params: { id: '55' }, body: { remark: 'Wrong power' }, user: managerWithCancel },
      res,
      next
    );
    expect(res.statusCode).toBe(200);
    expect(spyWorkflow).toHaveBeenCalledWith(55, 3, 'Wrong power');
    spyWorkflow.mockRestore();
  });

  it('allows PO_RECEIVED -> CANCELLED transition, preserves received/inwarded POs, and blocks PRE_QC+', async () => {
    expect(canTransition('PO_RECEIVED', 'CANCELLED')).toBe(true);
    expect(canTransition('PRE_QC', 'CANCELLED')).toBe(false);
    expect(canTransition('FITTING_READY', 'CANCELLED')).toBe(false);
    expect(canTransition('DISPATCHED', 'CANCELLED')).toBe(false);

    // Scenario: SO in PO_RECEIVED with CLOSED (received & inwarded) PO + an unreceived DRAFT PO
    mockTx.saleOrder.findUnique
      .mockResolvedValueOnce({
        id: 10,
        customerId: 7,
        status: 'PO_RECEIVED',
        invoiceId: null,
        lensPrice: 1000,
        discount: 10,
        rightEyeExtra: 0,
        leftEyeExtra: 0,
        fittingPrice: 100,
        tintingPrice: 0,
        additionalPrice: [],
        purchaseOrders: [
          { id: 101, poNumber: 'PO-1', status: 'CLOSED', receivedQty: 2 },
          { id: 102, poNumber: 'PO-2', status: 'DRAFT', receivedQty: 0 },
        ],
      })
      // Second lookup inside saleOrderStatusService.transition
      .mockResolvedValueOnce({
        id: 10,
        customerId: 7,
        status: 'PO_RECEIVED',
        invoiceId: null,
        lensPrice: 1000,
        discount: 10,
        rightEyeExtra: 0,
        leftEyeExtra: 0,
        fittingPrice: 100,
        tintingPrice: 0,
        additionalPrice: [],
      });

    mockTx.customer.findUnique.mockResolvedValueOnce({ reserved_amount: 1000 });
    mockTx.customer.update.mockResolvedValueOnce({ id: 7, reserved_amount: 0 });
    mockTx.saleOrder.update.mockResolvedValueOnce({
      id: 10,
      status: 'CANCELLED',
      customer: { id: 7, code: 'C7', name: 'Test Opticals' },
    });

    const result = await saleOrderWorkflowService.cancelSaleOrder(10, 1, 'Wrong frame spec');
    expect(result.status).toBe('CANCELLED');

    // Only the unreceived DRAFT PO (102) is cancelled; CLOSED PO (101) stays intact
    expect(mockTx.purchaseOrder.update).toHaveBeenCalledTimes(1);
    expect(mockTx.purchaseOrder.update).toHaveBeenCalledWith({
      where: { id: 102 },
      data: { status: 'CANCELLED', updatedBy: 1 },
    });

    // Customer reserved_amount decremented by exact SO reserved total (1000 - 10% + 100 = 1000)
    expect(mockTx.customer.update).toHaveBeenCalledWith({
      where: { id: 7 },
      data: { reserved_amount: { decrement: 1000 } },
    });

    // Any SO already issued to PRE_QC or later cannot be cancelled
    mockTx.saleOrder.findUnique.mockResolvedValueOnce({
      id: 11,
      status: 'PRE_QC',
      invoiceId: null,
      purchaseOrders: [],
    });
    await expect(
      saleOrderWorkflowService.cancelSaleOrder(11, 1, 'Late cancel attempt')
    ).rejects.toThrow('Cannot cancel sale order in status PRE_QC');
  });

  it('clamps customer reserved_amount decrement cleanly and prevents double decrement on deleteSaleOrder', async () => {
    const soService = new SaleOrderService();

    // Already cancelled SO deleted later -> must NOT decrement customer.reserved_amount again
    mockPrisma.saleOrder.findUnique.mockResolvedValueOnce({
      id: 12,
      orderNo: 'SO-12',
      customerId: 9,
      status: 'CANCELLED',
      invoiceId: null,
      deleteStatus: false,
      lensPrice: 500,
      discount: 0,
      purchaseOrders: [],
      customer: { name: 'Demo' },
    });
    mockPrisma.saleOrder.update.mockResolvedValueOnce({ id: 12, deleteStatus: true });

    await soService.deleteSaleOrder(12, 1);
    expect(mockPrisma.customer.update).not.toHaveBeenCalled();

    // Also test clamped decrement when current reserved_amount < computed SO total
    mockTx.saleOrder.findUnique.mockResolvedValueOnce({
      id: 13,
      customerId: 9,
      status: 'DRAFT',
      invoiceId: null,
      lensPrice: 800,
      discount: 0,
    });
    mockTx.customer.findUnique.mockResolvedValueOnce({ reserved_amount: 300 });
    mockTx.saleOrder.update.mockResolvedValueOnce({
      id: 13,
      status: 'CANCELLED',
      customer: { id: 9, code: 'C9', name: 'Demo' },
    });

    await saleOrderStatusService.transition({
      saleOrderId: 13,
      toStatus: 'CANCELLED',
      userId: 1,
      remark: 'Clamped credit release',
    });
    expect(mockTx.customer.update).toHaveBeenCalledWith({
      where: { id: 9 },
      data: { reserved_amount: { decrement: 300 } },
    });
  });

  it('computes Cancel SO visibility accurately in SaleOrderForm for Admin and permitted roles only', () => {
    const poReceivedSo = { id: 20, status: 'PO_RECEIVED', invoiceId: null };
    const preQcSo = { id: 21, status: 'PRE_QC', invoiceId: null };

    expect(
      canUserCancelSaleOrder({ mode: 'view', isEditing: false, order: poReceivedSo, isAdmin: true })
    ).toBe(true);
    expect(
      canUserCancelSaleOrder({
        mode: 'view',
        isEditing: false,
        order: poReceivedSo,
        isAdmin: false,
        canCancelPermission: true,
      })
    ).toBe(true);
    expect(
      canUserCancelSaleOrder({
        mode: 'view',
        isEditing: false,
        order: { id: 22, status: 'DRAFT', invoiceId: null },
        isAdmin: false,
        canCancelPermission: false,
      })
    ).toBe(false);
    expect(
      canUserCancelSaleOrder({
        mode: 'view',
        isEditing: false,
        order: preQcSo,
        isAdmin: true,
        canCancelPermission: true,
      })
    ).toBe(false);

    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
    const formSrc = readFileSync(path.join(root, 'src/pages/SaleOrder/SaleOrderForm.jsx'), 'utf8');
    expect(formSrc).toContain('ROLE_PERMISSION_ACTIONS.CANCEL');
    expect(formSrc).toContain('canUserCancelSaleOrder');
  });
});

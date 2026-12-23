import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const mockPrisma = {
  purchaseOrder: {
    findMany: vi.fn(),
    count: vi.fn(),
  },
  purchaseOrderReceipt: {
    count: vi.fn(),
    findMany: vi.fn(),
  },
};

const mockApiClient = vi.fn();

vi.mock('../../config/prisma.js', () => ({
  default: mockPrisma,
}));

vi.mock('../../services/inventory.service.js', () => ({
  default: class InventoryServiceMock {},
}));

vi.mock('../../../services/apiClient.js', () => ({
  apiClient: mockApiClient,
}));

vi.mock('../../../services/api.js', () => ({
  default: {},
}));

const { default: purchaseOrderService } = await import('../../services/purchaseOrderService.js');
const {
  getPurchaseOrders: fetchPoListApi,
  getPurchaseOrderDashboard: fetchPoDashboardApi,
} = await import('../../../services/purchaseOrder.js');
const {
  ALL_STATUS,
  purchaseOrderFilters,
  toggleZeroReceiveAmountFilter,
} = await import('../../../pages/PurchaseOrder/PurchaseOrder.constants.js');

const adminUser = { id: 1, role_id: 1, role: { id: 1, name: 'Admin' } };
const staffUser = { id: 2, role_id: 2, role: { id: 2, name: 'Staff' } };

describe('PO Admin filter: Receive Amount 0', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.purchaseOrder.findMany.mockResolvedValue([]);
    mockPrisma.purchaseOrder.count.mockResolvedValue(0);
    mockPrisma.purchaseOrderReceipt.count.mockResolvedValue(0);
    mockPrisma.purchaseOrderReceipt.findMany.mockResolvedValue([]);
    mockApiClient.mockResolvedValue({ success: true, data: [], pagination: { total: 0 } });
  });

  it('ignores zero_receive_amount for non-admin or spoofed queryParams.user', () => {
    const whereStaff = purchaseOrderService.buildPurchaseOrderListWhere(
      { status: 'all', zero_receive_amount: 'true', user: adminUser },
      { user: staffUser }
    );
    expect(whereStaff.status).toEqual({ not: 'CANCELLED' });
    expect(whereStaff.OR).toBeUndefined();
    expect(whereStaff.AND).toBeUndefined();

    const whereAnon = purchaseOrderService.buildPurchaseOrderListWhere(
      { status: 'all', zero_receive_amount: true },
      {}
    );
    expect(whereAnon.status).toEqual({ not: 'CANCELLED' });
    expect(whereAnon.OR).toBeUndefined();
  });

  it('restricts statuses to PO_PARTIAL_RECEIVED, RECEIVED, CLOSED (never DRAFT) and checks 0-amount receipts', () => {
    const whereAll = purchaseOrderService.buildPurchaseOrderListWhere(
      { status: 'all', zero_receive_amount: 'true' },
      { user: adminUser }
    );

    expect(whereAll.deleteStatus).toBe(false);
    expect(whereAll.status).toEqual({
      in: ['PO_PARTIAL_RECEIVED', 'RECEIVED', 'CLOSED'],
    });
    expect(whereAll.OR).toHaveLength(2);
    expect(whereAll.OR[0]).toEqual({
      AND: [
        { receipts: { some: { deleteStatus: false } } },
        {
          receipts: {
            none: {
              deleteStatus: false,
              OR: [
                { totalValue: { gt: 0 } },
                { subtotal: { gt: 0 } },
                { taxAmount: { gt: 0 } },
              ],
            },
          },
        },
      ],
    });
    expect(whereAll.OR[1]).toEqual({
      AND: [
        { receipts: { none: { deleteStatus: false } } },
        { totalValue: { lte: 0 } },
        { subtotal: { lte: 0 } },
      ],
    });

    // Unbilled includes DRAFT normally, so zero_receive_amount must exclude DRAFT
    const whereUnbilled = purchaseOrderService.buildPurchaseOrderListWhere(
      { status: 'unbilled', zero_receive_amount: true },
      { user: adminUser }
    );
    expect(whereUnbilled.status).toEqual({
      in: ['PO_PARTIAL_RECEIVED', 'RECEIVED', 'CLOSED'],
    });

    // Pending summary card intersects DRAFT + PO_PARTIAL_RECEIVED down to PO_PARTIAL_RECEIVED only
    const wherePendingCard = purchaseOrderService.buildPurchaseOrderListWhere(
      { status: 'pending', zero_receive_amount: true },
      { user: adminUser }
    );
    expect(wherePendingCard.status).toBe('PO_PARTIAL_RECEIVED');

    // Explicit DRAFT yields impossible status match
    const whereDraft = purchaseOrderService.buildPurchaseOrderListWhere(
      { status: 'DRAFT', zero_receive_amount: true },
      { user: adminUser }
    );
    expect(whereDraft.id).toEqual({ in: [] });

    // Specific eligible status narrows down to that status
    const whereClosed = purchaseOrderService.buildPurchaseOrderListWhere(
      { status: 'CLOSED', zero_receive_amount: true },
      { user: adminUser }
    );
    expect(whereClosed.status).toBe('CLOSED');
  });

  it('applies Receive Amount 0 filter to both getPurchaseOrders and getPurchaseOrderDashboard for Admin', async () => {
    await purchaseOrderService.getPurchaseOrders(
      { page: 1, limit: 10, status: 'all', zero_receive_amount: 'true', search: 'PO-2026' },
      { user: adminUser }
    );

    expect(mockPrisma.purchaseOrder.findMany).toHaveBeenCalledTimes(1);
    const listWhere = mockPrisma.purchaseOrder.findMany.mock.calls[0][0].where;
    expect(listWhere.status).toEqual({
      in: ['PO_PARTIAL_RECEIVED', 'RECEIVED', 'CLOSED'],
    });
    expect(listWhere.AND).toHaveLength(2);

    await purchaseOrderService.getPurchaseOrderDashboard(
      { zero_receive_amount: 'true', card_receive_start_date: '2026-12-22', card_receive_end_date: '2026-12-22' },
      { user: adminUser }
    );

    const receiptWhereArg = mockPrisma.purchaseOrderReceipt.count.mock.calls[0][0].where;
    expect(receiptWhereArg.purchaseOrder.status).toEqual({
      in: ['PO_PARTIAL_RECEIVED', 'RECEIVED', 'CLOSED'],
    });
    expect(receiptWhereArg.purchaseOrder.OR).toHaveLength(2);
  });

  it('forwards zero_receive_amount in frontend API client for list and dashboard, and toggles safely', async () => {
    expect(purchaseOrderFilters.zero_receive_amount).toBe(false);

    // Turning ON when DRAFT resets status to All; turning ON when RECEIVED keeps RECEIVED
    const fromDraft = toggleZeroReceiveAmountFilter({ ...purchaseOrderFilters, status: 'DRAFT' });
    expect(fromDraft.zero_receive_amount).toBe(true);
    expect(fromDraft.status).toBe(ALL_STATUS);

    const fromReceived = toggleZeroReceiveAmountFilter({ ...purchaseOrderFilters, status: 'RECEIVED' });
    expect(fromReceived.zero_receive_amount).toBe(true);
    expect(fromReceived.status).toBe('RECEIVED');

    const toggledOff = toggleZeroReceiveAmountFilter(fromReceived);
    expect(toggledOff.zero_receive_amount).toBe(false);
    expect(toggledOff.status).toBe('RECEIVED');

    await fetchPoListApi(1, 10, '', fromDraft);
    await fetchPoDashboardApi('', fromDraft);

    expect(mockApiClient).toHaveBeenNthCalledWith(1, 'get', '/purchase-orders', {
      params: expect.objectContaining({ zero_receive_amount: true }),
    });
    expect(mockApiClient).toHaveBeenNthCalledWith(2, 'get', '/purchase-orders/dashboard', {
      params: expect.objectContaining({ zero_receive_amount: true }),
    });

    await fetchPoListApi(1, 10, '', purchaseOrderFilters);
    expect(mockApiClient.mock.calls[2][2].params.zero_receive_amount).toBeUndefined();
  });

  it('gates Receive Amount 0 button on Admin role in PO UI and wires req.user in controller', () => {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
    const filterSrc = readFileSync(path.join(root, 'src/pages/PurchaseOrder/PurchaseOrderFilter.jsx'), 'utf8');
    const mainSrc = readFileSync(path.join(root, 'src/pages/PurchaseOrder/PurchaseOrdersMain.jsx'), 'utf8');
    const ctrlSrc = readFileSync(path.join(root, 'src/backend/controllers/purchaseOrderController.js'), 'utf8');

    expect(filterSrc).toContain('{isAdmin && (');
    expect(filterSrc).toContain('Rec Amt 0');
    expect(mainSrc).toContain('isAdminUserRole(getCurrentUser())');
    expect(mainSrc).toContain('isAdmin={isAdminUser}');
    expect(mainSrc).toContain('Boolean(filters.zero_receive_amount)');
    expect(ctrlSrc).toContain('purchaseOrderService.getPurchaseOrders(req.query, {');
    expect(ctrlSrc).toContain('purchaseOrderService.getPurchaseOrderDashboard(req.query, {');
  });
});

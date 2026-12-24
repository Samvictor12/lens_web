import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const mockPrisma = {
  saleOrder: {
    findMany: vi.fn(),
    count: vi.fn(),
  },
  inventoryItem: {
    findMany: vi.fn(),
  },
};

vi.mock('../../config/prisma.js', () => ({
  default: mockPrisma,
}));

vi.mock('../../services/inventory.service.js', () => ({
  InventoryService: class InventoryServiceMock {},
  default: class InventoryServiceDefaultMock {},
}));

vi.mock('../../services/issueEyeReadinessHelper.js', () => ({
  issueEyeReadinessFromReserved: vi.fn(),
  getIssueEyeReadiness: vi.fn(),
  batchGetIssueEyeReadiness: vi.fn(async () => new Map()),
  applyEyeReadinessToSoftOrder: vi.fn((order) => order),
  loadActiveOwnerNeedsMap: vi.fn(async () => new Map()),
}));

const { buildOrderDateRange } = await import('../../utils/saleOrderSearch.js');
const { default: saleOrderWorkflowService } = await import('../../services/saleOrderWorkflowService.js');
const { default: SaleOrderService } = await import('../../services/saleOrderService.js');
const {
  INVENTORY_QUEUE_STATUSES,
  soRequestQueueFilters,
  hasActiveSoQueueDrawerFilters,
  countActiveSoQueueFilters,
} = await import('../../../pages/Inventory/InventoryRequestQueue.constants.js');

describe('Inventory SO Request Queue: SO From-To date & full filter audit', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.saleOrder.findMany.mockResolvedValue([]);
    mockPrisma.saleOrder.count.mockResolvedValue(0);
    mockPrisma.inventoryItem.findMany.mockResolvedValue([]);
  });

  it('builds IST calendar day orderDate bounds for startDate and endDate safely', () => {
    expect(buildOrderDateRange('', '')).toBeNull();
    expect(buildOrderDateRange('not-a-date', null)).toBeNull();

    const both = buildOrderDateRange('2026-12-01', '2026-12-24');
    expect(both.gte.toISOString()).toBe(new Date('2026-12-01T00:00:00.000+05:30').toISOString());
    expect(both.lte.toISOString()).toBe(new Date('2026-12-24T23:59:59.999+05:30').toISOString());

    const startOnly = buildOrderDateRange('2026-12-10', '');
    expect(startOnly.gte).toBeInstanceOf(Date);
    expect(startOnly.lte).toBeUndefined();

    const endOnly = buildOrderDateRange('', '2026-12-15');
    expect(endOnly.gte).toBeUndefined();
    expect(endOnly.lte).toBeInstanceOf(Date);

    // SaleOrderService list filter shares buildOrderDateRange identically
    const listWhere = new SaleOrderService().buildSaleOrderListWhere({
      startDate: '2026-12-01',
      endDate: '2026-12-24',
    });
    expect(listWhere.orderDate).toEqual(both);
  });

  it('applies SO date range and every queue filter cleanly in getInventoryQueue', async () => {
    await saleOrderWorkflowService.getInventoryQueue({
      startDate: '2026-12-01',
      endDate: '2026-12-24',
      customerId: '12',
      lensProductId: '45',
      customerRefNo: ' REF-9 ',
      orderNo: ' SO-2026 ',
      poNumber: ' PO-77 ',
      search: 'Vision',
      statuses: 'DRAFT,PO_RECEIVED',
      procurementType: 'STOCK',
    });

    // Two findMany calls happen: main query and computeQueueSoftAllocation
    expect(mockPrisma.saleOrder.findMany).toHaveBeenCalledTimes(2);
    const mainWhere = mockPrisma.saleOrder.findMany.mock.calls[0][0].where;

    expect(mainWhere.deleteStatus).toBe(false);
    expect(mainWhere.status).toEqual({ in: ['DRAFT', 'PO_RECEIVED'] });
    expect(mainWhere.procurementType).toBe('STOCK');
    expect(mainWhere.customerId).toBe(12);
    expect(mainWhere.lens_id).toBe(45);
    expect(mainWhere.customerRefNo).toEqual({ contains: 'REF-9', mode: 'insensitive' });
    expect(mainWhere.orderNo).toEqual({ contains: 'SO-2026', mode: 'insensitive' });
    expect(mainWhere.orderDate).toEqual({
      gte: new Date('2026-12-01T00:00:00.000+05:30'),
      lte: new Date('2026-12-24T23:59:59.999+05:30'),
    });
    expect(mainWhere.AND).toHaveLength(2);

    // Invalid numeric ids are safely ignored instead of producing NaN
    await saleOrderWorkflowService.getInventoryQueue({
      customerId: 'invalid',
      lensProductId: '0',
    });
    const sanitizedWhere = mockPrisma.saleOrder.findMany.mock.calls[2][0].where;
    expect(sanitizedWhere.customerId).toBeUndefined();
    expect(sanitizedWhere.lens_id).toBeUndefined();
    expect(sanitizedWhere.orderDate).toBeUndefined();
  });

  it('tracks startDate/endDate in queue filter helpers and wires UI safely', () => {
    expect(soRequestQueueFilters.startDate).toBe('');
    expect(soRequestQueueFilters.endDate).toBe('');
    expect(hasActiveSoQueueDrawerFilters(soRequestQueueFilters)).toBe(false);
    expect(
      hasActiveSoQueueDrawerFilters({ ...soRequestQueueFilters, startDate: '2026-12-01' })
    ).toBe(true);
    expect(
      hasActiveSoQueueDrawerFilters({ ...soRequestQueueFilters, endDate: '2026-12-24' })
    ).toBe(true);

    expect(
      countActiveSoQueueFilters({
        search: 'SO-1',
        groupBy: 'customer',
        selectedStatuses: ['DRAFT'],
        filters: {
          ...soRequestQueueFilters,
          customerId: 5,
          startDate: '2026-12-01',
          endDate: '2026-12-24',
        },
      })
    ).toBe(6);

    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
    const filterSrc = readFileSync(
      path.join(root, 'src/pages/Inventory/InventoryRequestQueueFilter.jsx'),
      'utf8'
    );
    const tabSrc = readFileSync(
      path.join(root, 'src/pages/Inventory/InventoryRequestQueueTab.jsx'),
      'utf8'
    );

    expect(filterSrc).toContain('SO Date From');
    expect(filterSrc).toContain('SO Date To');
    expect(filterSrc).toContain('.react-select__menu-portal');
    expect(tabSrc).toContain('startDate: filters.startDate || undefined');
    expect(tabSrc).toContain('endDate: filters.endDate || undefined');
    expect(tabSrc).toContain('handleFilterSheetOpenChange');
    expect(tabSrc).toContain('label="SO Date"');
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockTx = {
  inventoryItem: {
    create: vi.fn(),
  },
  inventoryTransaction: {
    create: vi.fn(),
    findMany: vi.fn(),
    findFirst: vi.fn(),
  },
  inventoryStock: {
    findFirst: vi.fn(),
    update: vi.fn(),
    create: vi.fn(),
  },
};

const mockPrisma = {
  locationMaster: {
    findFirst: vi.fn(),
  },
  trayMaster: {
    findFirst: vi.fn(),
  },
  lensProductMaster: {
    findFirst: vi.fn(),
  },
  inventoryTransaction: {
    findFirst: vi.fn(),
  },
  $transaction: vi.fn(async (fn) => fn(mockTx)),
};

vi.mock('../../config/prisma.js', () => ({
  default: mockPrisma,
}));

const { InventoryService } = await import('../../services/inventory.service.js');

describe('InventoryService.createInventoryItem manual inward save guarantees', () => {
  let service;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new InventoryService();
    mockPrisma.$transaction.mockImplementation(async (fn) => fn(mockTx));
    mockTx.inventoryTransaction.findMany.mockResolvedValue([]);
    mockTx.inventoryTransaction.findFirst.mockResolvedValue(null);
    mockPrisma.inventoryTransaction.findFirst.mockResolvedValue(null);
  });

  it('rejects tray_id that belongs to a different location with 400 TRAY_LOCATION_MISMATCH', async () => {
    mockPrisma.trayMaster.findFirst.mockResolvedValue({ id: 36, location_id: 3 });

    await expect(
      service.createInventoryItem({
        lens_id: 88,
        location_id: 1,
        tray_id: 36,
        quantity: 2,
        costPrice: 50,
        createdBy: 1,
      })
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'TRAY_LOCATION_MISMATCH',
    });

    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it('backfills category_id & Type_id from LensProductMaster, persists notes on INWARD_DIRECT tx, and updates InventoryStock bucket', async () => {
    mockPrisma.trayMaster.findFirst.mockResolvedValue({ id: 36, location_id: 3 });
    mockPrisma.locationMaster.findFirst.mockResolvedValue({ godownType: 'STOCK' });
    mockPrisma.lensProductMaster.findFirst.mockResolvedValue({
      id: 88,
      lens_name: 'Vitrix Blupro HD',
      category_id: 1,
      type_id: 2,
      type: { id: 2, name: 'STOCK' },
    });

    mockTx.inventoryItem.create.mockImplementation(async ({ data }) => ({
      id: 900,
      ...data,
    }));
    mockTx.inventoryTransaction.create.mockImplementation(async ({ data }) => ({
      id: 1001,
      ...data,
    }));
    mockTx.inventoryStock.findFirst.mockResolvedValue({
      id: 79,
      totalStock: 87,
      availableStock: 86,
      avgCostPrice: 48.5,
    });
    mockTx.inventoryStock.update.mockResolvedValue({ id: 79, totalStock: 89, availableStock: 88 });

    const res = await service.createInventoryItem({
      lens_id: 88,
      coating_id: 3,
      location_id: 3,
      tray_id: 36,
      quantity: 2,
      costPrice: 48.5,
      rightEye: true,
      leftEye: false,
      rightSpherical: '-1',
      rightCylindrical: '-0.5',
      rightAdd: null,
      status: 'AVAILABLE',
      notes: 'Manual add check',
      createdBy: 1,
    });

    expect(mockTx.inventoryItem.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          lens_id: 88,
          category_id: 1,
          Type_id: 2,
          location_id: 3,
          tray_id: 36,
          rightSpherical: '-1',
          rightCylindrical: '-0.5',
          rightAdd: null,
          notes: 'Manual add check',
        }),
      })
    );

    expect(mockTx.inventoryTransaction.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          type: 'INWARD_DIRECT',
          inventoryItemId: 900,
          quantity: 2,
          toLocationId: 3,
          toTrayId: 36,
          notes: 'Manual add check',
        }),
      })
    );

    expect(mockTx.inventoryStock.findFirst).toHaveBeenCalledWith({
      where: {
        lens_id: 88,
        category_id: 1,
        Type_id: 2,
        coating_id: 3,
        location_id: 3,
        tray_id: 36,
      },
    });
    expect(mockTx.inventoryStock.update).toHaveBeenCalledOnce();
    expect(res.inventoryItem.id).toBe(900);
  });
});

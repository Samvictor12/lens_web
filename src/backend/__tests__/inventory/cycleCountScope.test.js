import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockPrisma = {
  inventoryCycleCountSession: {
    findUnique: vi.fn(),
    update: vi.fn(),
  },
  locationMaster: {
    findFirst: vi.fn(),
  },
  trayMaster: {
    findMany: vi.fn(),
  },
};

vi.mock('../../config/prisma.js', () => ({
  default: mockPrisma,
}));

const {
  getCycleCountSession,
  updateCycleCountSessionLocation,
  cancelCycleCountSession,
} = await import('../../services/inventoryCycleCount.service.js');

describe('Cycle Count Rack scope and cancellation service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns scopeTrays sorted naturally (Bin 1, Bin 2, Bin 10)', async () => {
    mockPrisma.inventoryCycleCountSession.findUnique.mockResolvedValue({
      id: 1,
      sessionNo: 'CC-2026-12-001',
      godownType: 'STOCK',
      status: 'PLANNED',
      location_id: null,
      lines: [],
    });
    mockPrisma.trayMaster.findMany.mockResolvedValue([
      { id: 10, name: 'Bin 10', location_id: 1, location: { id: 1, name: 'RACK 1' } },
      { id: 2, name: 'Bin 2', location_id: 1, location: { id: 1, name: 'RACK 1' } },
      { id: 1, name: 'Bin 1', location_id: 1, location: { id: 1, name: 'RACK 1' } },
    ]);

    const res = await getCycleCountSession(1, 'STOCK');
    expect(res.scopeTrays.map((t) => t.name)).toEqual(['Bin 1', 'Bin 2', 'Bin 10']);
  });

  it('updates Rack scope on uncounted PLANNED session (specific Rack or All Racks)', async () => {
    mockPrisma.inventoryCycleCountSession.findUnique
      .mockResolvedValueOnce({
        id: 1,
        sessionNo: 'CC-2026-12-001',
        godownType: 'STOCK',
        status: 'PLANNED',
        location_id: 1,
        lines: [],
      })
      .mockResolvedValueOnce({
        id: 1,
        sessionNo: 'CC-2026-12-001',
        godownType: 'STOCK',
        status: 'PLANNED',
        location_id: null,
        location: null,
        lines: [],
      });
    mockPrisma.inventoryCycleCountSession.update.mockResolvedValue({ id: 1, location_id: null });
    mockPrisma.trayMaster.findMany.mockResolvedValue([
      { id: 1, name: 'Bin 1', location_id: 1, location: { id: 1, name: 'RACK 1' } },
      { id: 42, name: 'Bin 42', location_id: 3, location: { id: 3, name: 'RACK 2' } },
    ]);

    const updated = await updateCycleCountSessionLocation({
      sessionId: 1,
      locationId: null,
      userId: 1,
      godownType: 'STOCK',
    });

    expect(mockPrisma.inventoryCycleCountSession.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: { location_id: null, updatedBy: 1 },
    });
    expect(updated.scopeTrays).toHaveLength(2);
  });

  it('blocks Rack scope change once counts exist', async () => {
    mockPrisma.inventoryCycleCountSession.findUnique.mockResolvedValue({
      id: 1,
      godownType: 'STOCK',
      status: 'IN_PROGRESS',
      location_id: 1,
      lines: [{ id: 10, outcome: 'MATCH' }],
    });

    await expect(
      updateCycleCountSessionLocation({
        sessionId: 1,
        locationId: 3,
        userId: 1,
        godownType: 'STOCK',
      })
    ).rejects.toMatchObject({ statusCode: 400, code: 'CYCLE_COUNT_HAS_COUNTS' });
  });

  it('cancels an uncounted PLANNED session and rejects cancelling once counted', async () => {
    mockPrisma.inventoryCycleCountSession.findUnique.mockResolvedValueOnce({
      id: 1,
      godownType: 'STOCK',
      status: 'PLANNED',
      lines: [],
    });
    mockPrisma.inventoryCycleCountSession.update.mockResolvedValueOnce({
      id: 1,
      status: 'CANCELLED',
    });

    const cancelled = await cancelCycleCountSession({
      sessionId: 1,
      userId: 1,
      godownType: 'STOCK',
    });
    expect(cancelled.status).toBe('CANCELLED');

    mockPrisma.inventoryCycleCountSession.findUnique.mockResolvedValueOnce({
      id: 1,
      godownType: 'STOCK',
      status: 'IN_PROGRESS',
      lines: [{ id: 11, outcome: 'SHORTAGE' }],
    });
    await expect(
      cancelCycleCountSession({ sessionId: 1, userId: 1, godownType: 'STOCK' })
    ).rejects.toMatchObject({ statusCode: 400, code: 'CYCLE_COUNT_HAS_COUNTS' });
  });
});

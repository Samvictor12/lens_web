import { describe, it, expect, vi, beforeEach } from 'vitest';
import prisma from '../../config/prisma.js';
import {
  InventoryService,
  coalescePower,
  opticalPowerFilterVariants,
  buildStockPowerFilterClauses,
  matchesStockPowerFilter,
} from '../../services/inventory.service.js';

describe('Stock Summary normalized power filter helpers', () => {
  it('expands numeric powers across decimal and sign variants', () => {
    const minusOne = opticalPowerFilterVariants(' -1.00 ');
    expect(minusOne.isNumeric).toBe(true);
    expect(minusOne.isZero).toBe(false);
    expect(minusOne.canonical).toBe('-1.00');
    expect(minusOne.variants).toEqual(expect.arrayContaining(['-1', '-1.0', '-1.00']));

    const plusQuarter = opticalPowerFilterVariants('1.25');
    expect(plusQuarter.canonical).toBe('1.25');
    expect(plusQuarter.variants).toEqual(expect.arrayContaining(['1.25', '+1.25']));

    const plusTwo = opticalPowerFilterVariants('+2');
    expect(plusTwo.canonical).toBe('2.00');
    expect(plusTwo.variants).toEqual(
      expect.arrayContaining(['2', '2.0', '2.00', '+2', '+2.0', '+2.00'])
    );

    const zero = opticalPowerFilterVariants('0.00');
    expect(zero.isZero).toBe(true);
    expect(zero.canonical).toBe('0.00');
    expect(zero.variants).toEqual(
      expect.arrayContaining(['0', '0.0', '0.00', '+0', '-0', '+0.00', '-0.00'])
    );

    expect(opticalPowerFilterVariants('   ')).toBeNull();
    expect(opticalPowerFilterVariants('-')).toMatchObject({
      isNumeric: false,
      variants: ['-'],
    });
  });

  it('builds eye-aware Prisma power clauses without leaking null left slots into SPH=0', () => {
    const sphClauses = buildStockPowerFilterClauses({ sph: '-1.00', cyl: '-0.50', add: '0.00' });
    expect(sphClauses).toHaveLength(3);
    expect(JSON.stringify(sphClauses[0])).toContain('"-1"');
    expect(JSON.stringify(sphClauses[0])).toContain('"-1.00"');
    expect(JSON.stringify(sphClauses[2])).toContain('null');
  });

  it('matches coalesced item powers across formatted inputs', () => {
    const bin36Compact = coalescePower({
      rightEye: true,
      leftEye: false,
      rightSpherical: '-1',
      rightCylindrical: '-0.5',
      rightAdd: null,
      leftSpherical: null,
      leftCylindrical: null,
      leftAdd: null,
    });
    expect(bin36Compact).toEqual({ sph: '-1.00', cyl: '-0.50', add: '0.00' });

    expect(matchesStockPowerFilter(bin36Compact, { sph: '-1.00', cyl: '-0.50', add: '0.00' })).toBe(true);
    expect(matchesStockPowerFilter(bin36Compact, { sph: '-1', cyl: '-0.5', add: '0' })).toBe(true);
    expect(matchesStockPowerFilter(bin36Compact, { sph: '0.00' })).toBe(false);

    const leftOnlyProg = coalescePower({
      rightEye: false,
      leftEye: true,
      rightSpherical: null,
      rightCylindrical: null,
      rightAdd: null,
      leftSpherical: '+1',
      leftCylindrical: '0',
      leftAdd: '+2',
    });
    expect(matchesStockPowerFilter(leftOnlyProg, { sph: '+1.00', add: '2.00' })).toBe(true);
  });
});

describe('Stock Summary queries against restored production database', () => {
  const service = new InventoryService();

  it('returns both Bin 36 (3) and Bin 42 (3) when filtering Vitrix Blupro HD by sph=-1.00 or sph=-1', async () => {
    const [pivotUnfiltered, pivotDotZeroZero, pivotCompact, grouped, ungrouped] = await Promise.all([
      service.getInventoryStockPivot({
        godownType: 'STOCK',
        lens_id: 88,
        coating_id: 3,
      }),
      service.getInventoryStockPivot({
        godownType: 'STOCK',
        lens_id: 88,
        coating_id: 3,
        sph: '-1.00',
      }),
      service.getInventoryStockPivot({
        godownType: 'STOCK',
        lens_id: 88,
        coating_id: 3,
        sph: '-1',
      }),
      service.getInventoryStockWithGrouping({
        godownType: 'STOCK',
        groupBy: 'location_tray',
        lens_id: 88,
        sph: '-1.00',
        cyl: '-0.50',
        limit: 100,
      }),
      service.getInventoryStockWithGrouping({
        godownType: 'STOCK',
        groupBy: null,
        lens_id: 88,
        sph: '-1.00',
        cyl: '-0.50',
        limit: 100,
      }),
    ]);

    const unfilteredMinusOne = pivotUnfiltered.products.filter((p) => p.sph === '-1.00');
    expect(pivotDotZeroZero.products).toEqual(unfilteredMinusOne);
    expect(pivotCompact.products).toEqual(unfilteredMinusOne);

    const cylHalfRow = pivotDotZeroZero.products.find((p) => p.cyl === '-0.50' && p.add === '0.00');
    expect(cylHalfRow).toBeDefined();
    expect(cylHalfRow.trays[36]).toBe(3);
    expect(cylHalfRow.trays[42]).toBe(3);
    expect(cylHalfRow.totalQty).toBe(6);

    const groupedBin36 = grouped.data.find((r) => r.tray_id === 36 && r.coating_id === 3);
    const groupedBin42 = grouped.data.find((r) => r.tray_id === 42 && r.coating_id === 3);
    expect(groupedBin36?.availableStock).toBe(3);
    expect(groupedBin42?.availableStock).toBe(3);

    const ungroupedAvailableQty = ungrouped.data
      .filter((r) => r.coating_id === 3 && r.status === 'AVAILABLE')
      .reduce((sum, r) => sum + (r.quantity || 0), 0);
    expect(ungroupedAvailableQty).toBe(6);
  });

  it('does not falsely return SPH=-1 rows when searching sph=0 or add=2', async () => {
    const [sphZero, addZero, addTwo] = await Promise.all([
      service.getInventoryStockPivot({
        godownType: 'STOCK',
        lens_id: 88,
        coating_id: 3,
        sph: '0.00',
      }),
      service.getInventoryStockPivot({
        godownType: 'STOCK',
        lens_id: 88,
        coating_id: 3,
        sph: '-1.00',
        cyl: '-0.50',
        add: '0.00',
      }),
      service.getInventoryStockPivot({
        godownType: 'STOCK',
        lens_id: 88,
        coating_id: 3,
        sph: '-1.00',
        add: '2.00',
      }),
    ]);

    expect(sphZero.products.every((p) => p.sph === '0.00')).toBe(true);
    expect(sphZero.products.some((p) => p.sph === '-1.00')).toBe(false);
    expect(addZero.products).toHaveLength(1);
    expect(addZero.products[0].totalQty).toBe(6);
    expect(addTwo.products).toHaveLength(0);
  });
});

import { describe, it, expect } from 'vitest';
import {
  classifyCycleCountOutcome,
  summarizeCycleCountKpis,
  validateAuditTrayTransfer,
  naturalNameCompare,
  canModifyCycleCountScope,
  buildRackOptionsFromScope,
  buildBinOptionsForRack,
} from '../../services/inventoryCycleCount.helpers.js';

describe('inventory cycle count helpers', () => {
  it('TC-2 classifyCycleCountOutcome: match, pending recount, shortage/overage after recount', () => {
    expect(classifyCycleCountOutcome({ bookQty: 10, countedQty: 10 })).toBe('MATCH');
    expect(
      classifyCycleCountOutcome({ bookQty: 10, countedQty: 11, recountThreshold: 1 })
    ).toBe('MATCH');
    expect(
      classifyCycleCountOutcome({
        bookQty: 10,
        countedQty: 8,
        recountThreshold: 1,
        isRecount: false,
      })
    ).toBe('PENDING_RECOUNT');
    expect(
      classifyCycleCountOutcome({
        bookQty: 10,
        countedQty: 7,
        recountThreshold: 1,
        isRecount: true,
      })
    ).toBe('SHORTAGE');
    expect(
      classifyCycleCountOutcome({
        bookQty: 10,
        countedQty: 13,
        recountThreshold: 1,
        isRecount: true,
      })
    ).toBe('OVERAGE');
  });

  it('TC-3 summarizeCycleCountKpis: completion, accuracy, outcome buckets', () => {
    const kpis = summarizeCycleCountKpis({
      traysInScope: 4,
      trayIdsCounted: [1, 1, 2],
      lines: [
        { outcome: 'MATCH' },
        { outcome: 'MATCH' },
        { outcome: 'SHORTAGE' },
        { outcome: 'OVERAGE' },
        { outcome: 'PENDING_RECOUNT' },
        { outcome: 'UNCOUNTED' },
      ],
    });
    expect(kpis.traysCounted).toBe(2);
    expect(kpis.completionPct).toBe(50);
    expect(kpis.matched).toBe(2);
    expect(kpis.variance).toBe(2);
    expect(kpis.pendingRecount).toBe(1);
    expect(kpis.shortage).toBe(1);
    expect(kpis.overage).toBe(1);
    expect(kpis.accuracyPct).toBe(40);
    expect(kpis.lineCount).toBe(5);
  });

  it('TC-4 Transfer same-tray rejected in Audit form validation helper', () => {
    const same = validateAuditTrayTransfer({ fromTrayId: 5, toTrayId: 5, quantity: 2 });
    expect(same.ok).toBe(false);
    expect(same.message).toMatch(/different/i);

    const ok = validateAuditTrayTransfer({ fromTrayId: 5, toTrayId: 9, quantity: 2 });
    expect(ok.ok).toBe(true);
  });

  it('builds naturally sorted Rack options and filters Bin options per Rack', () => {
    const scopeTrays = [
      { id: 10, name: 'Bin 10', location_id: 1, location: { id: 1, name: 'RACK 1' } },
      { id: 2, name: 'Bin 2', location_id: 1, location: { id: 1, name: 'RACK 1' } },
      { id: 1, name: 'Bin 1', location_id: 1, location: { id: 1, name: 'RACK 1' } },
      { id: 42, name: 'Bin 42', location_id: 3, location: { id: 3, name: 'RACK 2' } },
      { id: 36, name: 'Bin 36', location_id: 3, location: { id: 3, name: 'RACK 2' } },
      { id: 100, name: 'Bin 100', location_id: 10, location: { id: 10, name: 'RACK 10' } },
    ];

    expect(['Bin 10', 'Bin 2', 'Bin 1'].sort(naturalNameCompare)).toEqual([
      'Bin 1',
      'Bin 2',
      'Bin 10',
    ]);

    expect(buildRackOptionsFromScope(scopeTrays)).toEqual([
      { value: '1', label: 'RACK 1' },
      { value: '3', label: 'RACK 2' },
      { value: '10', label: 'RACK 10' },
    ]);

    expect(buildBinOptionsForRack(scopeTrays, '')).toEqual([]);
    expect(buildBinOptionsForRack(scopeTrays, '1')).toEqual([
      { value: '1', label: 'Bin 1' },
      { value: '2', label: 'Bin 2' },
      { value: '10', label: 'Bin 10' },
    ]);
    expect(buildBinOptionsForRack(scopeTrays, '3')).toEqual([
      { value: '36', label: 'Bin 36' },
      { value: '42', label: 'Bin 42' },
    ]);
  });

  it('allows scope modification/cancellation only while PLANNED with no saved counts', () => {
    expect(canModifyCycleCountScope({ status: 'PLANNED', lines: [] })).toBe(true);
    expect(canModifyCycleCountScope({ status: 'PLANNED', lines: [{ outcome: 'UNCOUNTED' }] })).toBe(true);
    expect(canModifyCycleCountScope({ status: 'PLANNED', lines: [{ outcome: 'MATCH' }] })).toBe(false);
    expect(canModifyCycleCountScope({ status: 'IN_PROGRESS', lines: [{ outcome: 'MATCH' }] })).toBe(false);
    expect(canModifyCycleCountScope({ status: 'POSTED', lines: [] })).toBe(false);
    expect(canModifyCycleCountScope(null)).toBe(false);
  });
});

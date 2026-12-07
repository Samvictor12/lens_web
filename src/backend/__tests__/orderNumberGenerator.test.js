import { describe, it, expect, vi } from 'vitest';
import {
  getIstYearMonth,
  computeNextMonthlySequence,
  generateNextSaleOrderNumber,
  generateNextPurchaseOrderNumber,
} from '../utils/orderNumberGenerator.js';

describe('orderNumberGenerator', () => {
  it('resolves year and month in IST across UTC month boundaries', () => {
    expect(getIstYearMonth(new Date('2026-11-30T19:00:00Z'))).toEqual({
      year: '2026',
      month: '12',
    });
    expect(getIstYearMonth(new Date('2026-12-31T19:00:00Z'))).toEqual({
      year: '2027',
      month: '01',
    });
  });

  it('continues from legacy yearly count on first transition month for SO and PO', () => {
    expect(
      computeNextMonthlySequence({
        docPrefix: 'SO',
        year: '2026',
        month: '12',
        existingNumbers: ['SO-2026-001', 'SO-2026-114'],
      })
    ).toBe('SO-2026-12-0115');

    // Ignores legacy PO-2027 / PO-2028 (non YYYY-NNN) and continues PO-2026-070
    expect(
      computeNextMonthlySequence({
        docPrefix: 'PO',
        year: '2026',
        month: '12',
        existingNumbers: ['PO-2026-069', 'PO-2026-070'],
      })
    ).toBe('PO-2026-12-0071');
  });

  it('increments current month numbers beyond 9999 numerically', () => {
    expect(
      computeNextMonthlySequence({
        docPrefix: 'SO',
        year: '2026',
        month: '12',
        existingNumbers: ['SO-2026-114', 'SO-2026-12-0115', 'SO-2026-12-9999'],
      })
    ).toBe('SO-2026-12-10000');
  });

  it('resets to 0001 on a new year and on subsequent months within the same year', () => {
    expect(
      computeNextMonthlySequence({
        docPrefix: 'SO',
        year: '2027',
        month: '01',
        existingNumbers: [],
      })
    ).toBe('SO-2027-01-0001');

    expect(
      computeNextMonthlySequence({
        docPrefix: 'PO',
        year: '2027',
        month: '02',
        existingNumbers: ['PO-2027-01-0001', 'PO-2027-01-0042'],
      })
    ).toBe('PO-2027-02-0001');
  });

  it('queries matching year prefixes for SO and PO helpers', async () => {
    const mockClient = {
      saleOrder: {
        findMany: vi.fn().mockResolvedValue([{ orderNo: 'SO-2026-114' }]),
      },
      purchaseOrder: {
        findMany: vi.fn().mockResolvedValue([{ poNumber: 'PO-2026-12-0071' }]),
      },
    };

    const now = new Date('2026-12-07T06:00:00Z');
    await expect(generateNextSaleOrderNumber(mockClient, now)).resolves.toBe('SO-2026-12-0115');
    await expect(generateNextPurchaseOrderNumber(mockClient, now)).resolves.toBe('PO-2026-12-0072');

    expect(mockClient.saleOrder.findMany).toHaveBeenCalledWith({
      where: { orderNo: { startsWith: 'SO-2026-' } },
      select: { orderNo: true },
    });
    expect(mockClient.purchaseOrder.findMany).toHaveBeenCalledWith({
      where: { poNumber: { startsWith: 'PO-2026-' } },
      select: { poNumber: true },
    });
  });
});

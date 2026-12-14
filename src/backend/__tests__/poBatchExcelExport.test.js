import { PassThrough } from 'node:stream';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import ExcelJS from 'exceljs';

const mockFindMany = vi.fn();

vi.mock('../config/prisma.js', () => ({
  default: {
    purchaseOrder: {
      findMany: mockFindMany,
    },
  },
}));

const { default: purchaseOrderService } = await import('../services/purchaseOrderService.js');

function createMockStreamResponse() {
  const stream = new PassThrough();
  const chunks = [];
  stream.on('data', (chunk) => chunks.push(chunk));
  stream.headers = {};
  stream.setHeader = vi.fn((k, v) => {
    stream.headers[k] = v;
  });
  stream.status = vi.fn().mockReturnThis();
  stream.json = vi.fn();
  const done = new Promise((resolve) => {
    stream.on('finish', () => resolve(Buffer.concat(chunks)));
    stream.on('end', () => resolve(Buffer.concat(chunks)));
  });
  return { res: stream, done };
}

describe('purchaseOrderService.exportBatchSinglePOToExcel', () => {
  beforeEach(() => {
    mockFindMany.mockReset();
  });

  it('includes Coating column after Category with coating name or dash fallback', async () => {
    mockFindMany.mockResolvedValue([
      {
        id: 1,
        poNumber: 'PO-2026-001',
        reference_id: 'REF-1',
        vendor: { name: 'Zeiss Vendor' },
        lensProduct: { lens_name: 'ClearVision 1.56', product_code: 'CV156' },
        category: { name: 'Single Vision' },
        coating: { name: 'Anti-Reflective Coating' },
        saleOrder: { customerRefNo: 'CUST-101', orderNo: 'SO-1' },
        rightEye: true,
        rightSpherical: '-1.25',
        rightCylindrical: '-0.5',
        rightAxis: '90',
        rightAdd: null,
        leftEye: true,
        leftSpherical: '0.5',
        leftCylindrical: '0',
        leftAxis: '180',
        leftAdd: '1.5',
        quantity: 2,
        totalValue: 1500,
      },
      {
        id: 2,
        poNumber: 'PO-2026-002',
        reference_id: 'REF-2',
        vendor: { name: 'Essilor Vendor' },
        lensProduct: { lens_name: 'Bifocal 1.50', product_code: 'BF150' },
        category: { name: 'Bifocal' },
        coating: null,
        saleOrder: null,
        rightEye: true,
        rightSpherical: '2.00',
        rightCylindrical: null,
        rightAxis: null,
        rightAdd: null,
        leftEye: false,
        leftSpherical: null,
        leftCylindrical: null,
        leftAxis: null,
        leftAdd: null,
        quantity: 1,
        totalValue: 800,
      },
    ]);

    const { res, done } = createMockStreamResponse();
    await purchaseOrderService.exportBatchSinglePOToExcel([1, 2], res);
    const buffer = await done;

    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: [1, 2] }, deleteStatus: false },
        include: expect.objectContaining({
          coating: { select: { name: true } },
        }),
      })
    );

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    const ws = wb.getWorksheet('Purchase Orders');

    const headerValues = [];
    for (let c = 1; c <= 16; c++) {
      headerValues.push(ws.getCell(3, c).value);
    }
    expect(headerValues).toEqual([
      'PO Number',
      'Vendor',
      'Customer Ref',
      'Lens Name',
      'Category',
      'Coating',
      'R.SPH',
      'R.CYL',
      'R.Axis',
      'R.ADD',
      'L.SPH',
      'L.CYL',
      'L.Axis',
      'L.ADD',
      'Qty',
      'Total',
    ]);

    expect(ws.getCell(4, 1).value).toBe('PO-2026-001');
    expect(ws.getCell(4, 5).value).toBe('Single Vision');
    expect(ws.getCell(4, 6).value).toBe('Anti-Reflective Coating');
    expect(ws.getCell(4, 7).value).toBe('-1.25');
    expect(ws.getCell(4, 15).value).toBe(2);
    expect(ws.getCell(4, 16).value).toBe(1500);

    // Alignment and currency format preserved after shifting indices
    expect(ws.getCell(4, 6).alignment.horizontal).toBe('left');
    expect(ws.getCell(4, 7).alignment.horizontal).toBe('center');
    expect(ws.getCell(4, 14).alignment.horizontal).toBe('center');
    expect(ws.getCell(4, 15).alignment.horizontal).toBe('right');
    expect(ws.getCell(4, 16).alignment.horizontal).toBe('right');
    expect(ws.getCell(4, 16).numFmt).toBe('#,##0.00');

    // Missing coating falls back to em-dash
    expect(ws.getCell(5, 1).value).toBe('PO-2026-002');
    expect(ws.getCell(5, 6).value).toBe('—');
  });
});

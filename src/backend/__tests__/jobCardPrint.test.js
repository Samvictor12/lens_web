import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createRequire } from 'module';
import { readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const printServiceJobCard = require('../../../print_service/src/templates/jobCard.js');

const mockPrintRawToPrinter = vi.fn();
const mockCheckPrintServiceHealth = vi.fn();
const mockGetPrinterConfigs = vi.fn();

vi.mock('@/components/LensPrint/previews/JobCardPreview', async () => {
  return await import('../../components/LensPrint/previews/JobCardPreview.jsx');
});
vi.mock('@/constants/printPreviewFixtures', async () => {
  return await import('../../constants/printPreviewFixtures.js');
});
vi.mock('@/services/printerConfig', () => ({
  checkPrintServiceHealth: mockCheckPrintServiceHealth,
  getPrinterConfigs: mockGetPrinterConfigs,
  printRawToPrinter: mockPrintRawToPrinter,
}));

const {
  resolveJobCardCustomerName,
  jobCardLayout,
} = await import('../../components/LensPrint/previews/JobCardPreview.jsx');
const { buildJobCardHtml, printJobCard } = await import('../../utils/jobCardPrint.js');

describe('Job Card print includes customer name', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCheckPrintServiceHealth.mockResolvedValue({ ok: true });
    mockGetPrinterConfigs.mockResolvedValue({
      success: true,
      data: [{ config_type: 'JOB_CARD', printer_name: 'POS-80', paper_size: 'Label_80x25' }],
    });
    mockPrintRawToPrinter.mockResolvedValue({ success: true });
  });

  it('resolves customer name from order relations and scales 7 lines', () => {
    expect(resolveJobCardCustomerName({ customer: { name: 'Vision Xperts' } })).toBe('Vision Xperts');
    expect(resolveJobCardCustomerName({ customer_name: 'Eagle Optical' })).toBe('Eagle Optical');
    expect(resolveJobCardCustomerName({ customerName: 'ABBAS OPTICALS' })).toBe('ABBAS OPTICALS');
    expect(resolveJobCardCustomerName({})).toBe('-');

    const layout = jobCardLayout(80, 25);
    expect(layout.padY).toBeCloseTo(0.625, 4);
    expect(layout.lineH).toBeCloseTo((25 - 0.625 * 2) / 7, 4);
    expect(layout.qrMm).toBe(17.5);
    expect(layout.orderMm).toBeCloseTo(layout.lineH * 0.9, 4);
    expect(layout.bodyMm).toBeCloseTo(layout.lineH * 0.8, 4);

    const layout35 = jobCardLayout(80, 35);
    expect(layout35.qrMm).toBe(17.5);
    expect(layout35.bodyMm).toBeGreaterThan(layout.bodyMm);
  });

  it('renders Cust line in buildJobCardHtml right under orderNo and escapes HTML', () => {
    const html = buildJobCardHtml({
      orderNo: 'SO-2026-12-0001',
      customerName: 'A & B <Opticals>',
      customerRefNo: 'CA141',
      orderDate: '2026-12-17',
      qrDataUrl: '',
      lensType: 'RX',
      lensName: 'KT Clear',
      categoryName: 'Bifocal',
      widthMm: 80,
      heightMm: 25,
    });

    expect(html).toContain('<div class="line so">SO-2026-12-0001</div>');
    expect(html).toContain('<div class="line">Cust: A &amp; B &lt;Opticals&gt;</div>');
    expect(html.indexOf('SO-2026-12-0001')).toBeLessThan(html.indexOf('Cust: A &amp; B &lt;Opticals&gt;'));
  });

  it('sends customerName inside printJobCard EXE payload', async () => {
    const result = await printJobCard({
      orderNo: 'SO-2026-12-0042',
      customer: { name: 'Deepam Eye Hospital' },
      customerRefNo: '1594',
      orderDate: '2026-12-17T00:00:00.000Z',
      procurementType: 'STOCK',
      lensProduct: { lens_name: 'Vitrix Blupro HD' },
      category: { name: 'Single Vision' },
    });

    expect(result).toEqual({ mode: 'exe', printerName: 'POS-80' });
    expect(mockPrintRawToPrinter).toHaveBeenCalledTimes(1);
    const call = mockPrintRawToPrinter.mock.calls[0][0];
    expect(call.printType).toBe('JOB_CARD');
    expect(call.payload.customerName).toBe('Deepam Eye Hospital');
  });

  it('includes customerName in print_service TSPL, ESC/POS, and GDI job payload', async () => {
    const tspl = printServiceJobCard.buildJobCardTspl({
      orderNo: 'SO-2026-12-0001',
      customerName: 'Vision Optics',
      lensName: 'KT Clear',
      categoryName: 'Bifocal',
      lensType: 'RX',
      customerRefNo: '4018',
      orderDate: '17-12-2026',
      widthMm: 80,
      heightMm: 25,
    });
    expect(tspl).toContain('"Cust: Vision Optics"');

    const escPos = printServiceJobCard.buildJobCardEscPos({
      orderNo: 'SO-2026-12-0001',
      customerName: 'Vision Optics',
      lensName: 'KT Clear',
      categoryName: 'Bifocal',
      lensType: 'RX',
      customerRefNo: '4018',
      orderDate: '17-12-2026',
      widthMm: 80,
      heightMm: 25,
    });
    expect(escPos.toString('ascii')).toContain('Cust: Vision Optics\n');

    const gdiJob = await printServiceJobCard.prepareJobCardGdiJob({
      orderNo: 'SO-2026-12-0001',
      customerName: 'Vision Optics',
    });
    try {
      expect(gdiJob.customerName).toBe('Vision Optics');
    } finally {
      gdiJob.cleanup();
    }

    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
    const winPrintSrc = readFileSync(path.join(root, 'print_service/src/windowsPrint.js'), 'utf8');
    expect(winPrintSrc).toContain('function buildJobCardDrawPsScript()');
    expect(winPrintSrc).toContain('$qrSize = [Math]::Min(17.5, [Math]::Max(8.0, $hMm - (2.0 * $padY)))');
    expect(winPrintSrc).toContain('$orderSize = [Math]::Max(1.6, $lineH * 0.82)');
    expect(winPrintSrc).toContain('$bodySize = [Math]::Max(1.35, $lineH * 0.74)');
  });
});

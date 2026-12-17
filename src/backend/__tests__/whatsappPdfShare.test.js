import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const mockToast = {
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
};
const mockPrintHtmlDocument = vi.fn();
const mockDownloadHtmlAsPdf = vi.fn();

vi.mock('sonner', () => ({ toast: mockToast }));
vi.mock('@/utils/formatCustomerRefMrd', async () => {
  return await import('../../utils/formatCustomerRefMrd.js');
});
vi.mock('@/utils/printHtmlDocument', () => ({
  printHtmlDocument: mockPrintHtmlDocument,
}));
vi.mock('../../utils/downloadHtmlAsPdf.js', async () => {
  const actual = await vi.importActual('../../utils/downloadHtmlAsPdf.js');
  return {
    ...actual,
    downloadHtmlAsPdf: mockDownloadHtmlAsPdf,
  };
});

const { sanitizePdfFilename } = await import('../../utils/downloadHtmlAsPdf.js');
const { formatWhatsAppNumber } = await import('../../utils/whatsappShare.js');
const {
  whatsappShareInvoicePdf,
  whatsappShareInvoiceMessage,
} = await import('../../pages/Billing/Billing.constants.js');
const {
  whatsappShareDispatchPdf,
  whatsappShareDispatchMessage,
} = await import('../../pages/Dispatch/Dispatch.constants.js');

describe('Share PDF downloads directly without Chrome Print', () => {
  const originalWindow = globalThis.window;

  beforeEach(() => {
    vi.clearAllMocks();
    mockDownloadHtmlAsPdf.mockImplementation(async (_html, opts = {}) =>
      sanitizePdfFilename(opts.filename)
    );
    globalThis.window = {
      open: vi.fn(() => ({ opener: {} })),
    };
  });

  afterEach(() => {
    globalThis.window = originalWindow;
  });

  it('sanitizes filenames and normalizes Indian WhatsApp numbers', () => {
    expect(sanitizePdfFilename('INV-MIG-2026-0004')).toBe('INV-MIG-2026-0004.pdf');
    expect(sanitizePdfFilename('DC/2026:12*01.pdf')).toBe('DC-2026-12-01.pdf');
    expect(sanitizePdfFilename('')).toBe('document.pdf');
    expect(formatWhatsAppNumber('98765 43210')).toBe('919876543210');
    expect(formatWhatsAppNumber('+91-9876543210')).toBe('919876543210');
  });

  it('whatsappShareInvoicePdf downloads PDF without calling printHtmlDocument and opens WhatsApp', async () => {
    const invoice = {
      invoiceNo: 'INV-MIG-2026-0004',
      totalAmount: 63308,
      paidAmount: 60000,
      dueDate: '2026-07-30T00:00:00.000Z',
      createdAt: '2026-07-01T00:00:00.000Z',
      customer: { name: 'ABBAS OPTICALS', phone: '9876543210' },
      saleOrders: [],
    };

    const ok = await whatsappShareInvoicePdf(invoice, { companyName: 'LensFlow' });
    expect(ok).toBe(true);
    expect(mockPrintHtmlDocument).not.toHaveBeenCalled();
    expect(mockDownloadHtmlAsPdf).toHaveBeenCalledTimes(1);
    const [htmlArg, optsArg] = mockDownloadHtmlAsPdf.mock.calls[0];
    expect(htmlArg).toContain('INV-MIG-2026-0004');
    expect(optsArg.filename).toBe('INV-MIG-2026-0004');
    expect(globalThis.window.open).toHaveBeenCalledTimes(1);
    expect(globalThis.window.open.mock.calls[0][0]).toContain(
      'https://wa.me/919876543210?text='
    );
  });

  it('whatsappShareInvoicePdf still downloads PDF even if customer phone is missing', async () => {
    const invoice = {
      invoiceNo: 'INV-2026-0099',
      totalAmount: 1200,
      paidAmount: 0,
      dueDate: '2026-12-30T00:00:00.000Z',
      customer: { name: 'Walk-in' },
      saleOrders: [],
    };

    const ok = await whatsappShareInvoicePdf(invoice, { companyName: 'LensFlow' });
    expect(ok).toBe(true);
    expect(mockPrintHtmlDocument).not.toHaveBeenCalled();
    expect(mockDownloadHtmlAsPdf).toHaveBeenCalledTimes(1);
    expect(globalThis.window.open).not.toHaveBeenCalled();
    expect(mockToast.info).toHaveBeenCalled();
  });

  it('whatsappShareDispatchPdf downloads DC PDF without calling printHtmlDocument and opens WhatsApp', async () => {
    const dispatch = {
      dcNumber: 'DC-2026-0142',
      status: 'DELIVERED',
      createdAt: '2026-12-15T05:00:00.000Z',
      actualDeliveryDate: '2026-12-16T06:00:00.000Z',
      deliveryPerson: { name: 'Arun' },
      customer: { shopname: 'Vision Optics', alternatephone: '9123456789' },
      saleOrders: [
        {
          orderNo: 'SO-2026-12-0001',
          rightEye: true,
          leftEye: true,
          lensProduct: { lens_name: 'KT Clear' },
          coating: { name: 'Hart' },
        },
      ],
    };

    const ok = await whatsappShareDispatchPdf(dispatch, { companyName: 'LensFlow' });
    expect(ok).toBe(true);
    expect(mockPrintHtmlDocument).not.toHaveBeenCalled();
    expect(mockDownloadHtmlAsPdf).toHaveBeenCalledTimes(1);
    const [htmlArg, optsArg] = mockDownloadHtmlAsPdf.mock.calls[0];
    expect(htmlArg).toContain('DC-2026-0142');
    expect(optsArg.filename).toBe('DC-2026-0142');
    expect(globalThis.window.open).toHaveBeenCalledTimes(1);
    expect(globalThis.window.open.mock.calls[0][0]).toContain(
      'https://wa.me/919123456789?text='
    );
  });

  it('whatsappShareInvoiceMessage and whatsappShareDispatchMessage send text without print or PDF', () => {
    whatsappShareInvoiceMessage({
      invoiceNo: 'INV-1',
      totalAmount: 500,
      paidAmount: 0,
      dueDate: '2026-12-20T00:00:00.000Z',
      customer: { name: 'Test', phone: '9876543210' },
      saleOrders: [],
    });
    whatsappShareDispatchMessage({
      dcNumber: 'DC-1',
      status: 'IN_TRANSIT',
      customer: { name: 'Test', phone: '9876543210' },
      saleOrders: [],
    });
    expect(mockPrintHtmlDocument).not.toHaveBeenCalled();
    expect(mockDownloadHtmlAsPdf).not.toHaveBeenCalled();
    expect(globalThis.window.open).toHaveBeenCalledTimes(2);
  });
});

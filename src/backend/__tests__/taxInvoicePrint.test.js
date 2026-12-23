import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, vi } from 'vitest';

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock('@/utils/formatCustomerRefMrd', async () => {
  return await import('../../utils/formatCustomerRefMrd.js');
});
vi.mock('@/utils/printHtmlDocument', () => ({
  printHtmlDocument: vi.fn(),
}));

const {
  INVOICE_ROWS_PER_PAGE,
  buildInvoiceHtml,
  formatGoodsDescription,
  formatInvoiceGoodsDescription,
} = await import('../../pages/Billing/Billing.constants.js');

function makeOrder(i) {
  return {
    orderNo: `SO-2026-12-${String(i).padStart(4, '0')}`,
    customerRefNo: `REF-${i}`,
    mrdRefNo: `MRD-${i}`,
    lensProduct: { lens_name: `Vitrix Blupro HD ${i}` },
    coating: { name: 'Blu+' },
    rightSpherical: '-2.50',
    rightCylindrical: '-0.75',
    rightAxis: '90',
    rightAdd: '+1.50',
    leftSpherical: '-2.25',
    leftCylindrical: '-0.75',
    leftAxis: '180',
    leftAdd: '+1.50',
    lensPrice: 1000,
    discount: 10,
    additionalPrice: [{ name: 'Tint', value: 50 }],
    fittingPrice: 100,
    tintingPrice: 0,
    rightEyeExtra: 0,
    leftEyeExtra: 0,
  };
}

function makeInvoice(orderCount) {
  return {
    invoiceNo: 'INV-2026-0001',
    createdAt: '2026-12-15T05:00:00.000Z',
    dueDate: '2027-01-14T05:00:00.000Z',
    taxAmount: 180,
    totalAmount: orderCount * 1050 + 180,
    customer: {
      shopname: 'Vision Optics',
      name: 'Ravi Kumar',
      address: '123 Anna Salai',
      city: 'Chennai',
      state: 'Tamil Nadu',
      pincode: '600002',
      phone: '9876543210',
      gstin: '33AAAAA0000A1Z5',
      stateCode: '33',
    },
    saleOrders: Array.from({ length: orderCount }, (_, idx) => makeOrder(idx + 1)),
  };
}

const COMPANY = {
  companyName: 'Kashtech Lenses',
  address: '45 Industrial Estate',
  city: 'Chennai',
  state: 'Tamil Nadu',
  pincode: '600032',
  phone: '9000000000',
  email: 'billing@kashtech.test',
  gstin: '33BBBBB0000B1Z6',
  customAttributes: {
    pan: 'BBBBB0000B',
    stateCode: '33',
    bankName: 'HDFC Bank',
    bankAccountNo: '1234567890',
    ifsc: 'HDFC0001234',
    gstPercent: 9,
    sgstPercent: 9,
  },
};

function countMatches(str, regex) {
  return (str.match(regex) || []).length;
}

describe('Tax Invoice compact layout & pagination', () => {
  it('formats invoice description as max 2 lines while keeping formatGoodsDescription 3 lines for DC', () => {
    const order = makeOrder(1);
    const invDesc = formatInvoiceGoodsDescription(order);
    expect(countMatches(invDesc, /<br\/>/g)).toBe(1);
    expect(invDesc).toContain('Vitrix Blupro HD 1');
    expect(invDesc).toContain('Blu+');
    expect(invDesc).toContain('[R] SPH:-2.50 CYL:-0.75 AXIS:90 ADD:+1.50');
    expect(invDesc).toContain('[L] SPH:-2.25 CYL:-0.75 AXIS:180 ADD:+1.50');

    const dcDesc = formatGoodsDescription(order);
    expect(countMatches(dcDesc, /<br\/>/g)).toBe(2);
  });

  it('keeps 15 rows on a single A4 sheet with readable bumped font sizes and fitted column widths', () => {
    expect(INVOICE_ROWS_PER_PAGE).toBe(20);
    const html = buildInvoiceHtml(makeInvoice(15), COMPANY);

    expect(countMatches(html, /<div class="sheet">/g)).toBe(1);
    expect(html).not.toContain('Continued on next page');
    expect(html).not.toContain('TAX INVOICE (Continued)');
    expect(html).toContain('SO-2026-12-0001');
    expect(html).toContain('SO-2026-12-0015');
    expect(html).toContain('<div class="totals-grid">');
    expect(html).toContain('<footer class="footer">');

    // Table sizing, enlarged fonts & column widths summing to 100%
    expect(html).toContain('table-layout: fixed;');
    expect(html).toContain('style="width:44%"');
    expect(html).toContain('style="width:9.5%">Billable Amt');
    expect(html).toContain('Cust Ref / MRD');
    expect(html).toContain('Addl.');
    expect(html).toContain('Disc.');
    expect(html).toContain('Billable Amt');
    expect(html).toContain('font-size: 9.5px;');
    expect(html).toContain('font-size: 9px; line-height: 1.2; letter-spacing: -0.01em;');
    expect(html).toContain('justify-content: space-between;');
  });

  it('fills 20 rows per sheet on multi-page invoices (30 and 41 rows) and safely splits 16-20 across 2 sheets', () => {
    // 16..20 rows: Full Page-1 header + Totals would exceed 1 A4 page above 15 rows, so split 15 + remainder cleanly
    const html16 = buildInvoiceHtml(makeInvoice(16), COMPANY);
    expect(countMatches(html16, /<div class="sheet">/g)).toBe(2);
    expect(countMatches(html16, /<table class="items">/g)).toBe(2);
    expect(countMatches(html16, /Continued on next page/g)).toBe(1);
    expect(countMatches(html16, /<div class="totals-grid">/g)).toBe(1);
    expect(countMatches(html16, /<footer class="footer">/g)).toBe(1);
    expect(html16).toContain('TAX INVOICE (Continued)');
    expect(html16).toContain('Page 1 of 2');
    expect(html16).toContain('Page 2 of 2');
    expect(html16).toContain('<td class="c num">15</td>');
    expect(html16).toContain('<td class="c num">16</td>');

    // 30 rows: Page 1 gets rows 1..20 (Continued on next page), Page 2 gets rows 21..30 + Totals
    const html30 = buildInvoiceHtml(makeInvoice(30), COMPANY);
    expect(countMatches(html30, /<div class="sheet">/g)).toBe(2);
    expect(countMatches(html30, /Continued on next page/g)).toBe(1);
    expect(countMatches(html30, /<div class="totals-grid">/g)).toBe(1);
    const contIdx = html30.indexOf('TAX INVOICE (Continued)');
    const row20Idx = html30.indexOf('<td class="c num">20</td>');
    const row21Idx = html30.indexOf('<td class="c num">21</td>');
    expect(row20Idx).toBeGreaterThan(-1);
    expect(row20Idx).toBeLessThan(contIdx);
    expect(row21Idx).toBeGreaterThan(contIdx);
    expect(html30).toContain('<td class="c num">30</td>');
    expect(html30).toContain('Page 2 of 2');

    // 41 rows: 20 + 20 + 1 = 3 sheets
    const html41 = buildInvoiceHtml(makeInvoice(41), COMPANY);
    expect(countMatches(html41, /<div class="sheet">/g)).toBe(3);
    expect(countMatches(html41, /Continued on next page/g)).toBe(2);
    expect(countMatches(html41, /<div class="totals-grid">/g)).toBe(1);
    expect(html41).toContain('<td class="c num">41</td>');
    expect(html41).toContain('Page 3 of 3');
  });

  it('renders empty state cleanly when an invoice has 0 sale orders', () => {
    const html = buildInvoiceHtml(makeInvoice(0), COMPANY);
    expect(countMatches(html, /<div class="sheet">/g)).toBe(1);
    expect(html).toContain('No sale orders');
    expect(html).toContain('<div class="totals-grid">');
  });

  it('shows HSN: — when empty and configured HSN on Page 1 Seller details when set', () => {
    const htmlDefault = buildInvoiceHtml(makeInvoice(1), COMPANY);
    expect(htmlDefault).toContain('HSN: —');

    const withHsn = {
      ...COMPANY,
      customAttributes: { ...COMPANY.customAttributes, hsn: '90015000' },
    };
    const htmlWithHsn = buildInvoiceHtml(makeInvoice(16), withHsn);
    expect(countMatches(htmlWithHsn, /HSN: 90015000/g)).toBe(1);

    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
    const settingsSrc = readFileSync(
      path.join(root, 'src/pages/Settings/SettingsModal.jsx'),
      'utf8'
    );
    expect(settingsSrc).toContain('label="HSN Code"');
    expect(settingsSrc).toContain('hsn: (hsn || "").trim()');
  });
});

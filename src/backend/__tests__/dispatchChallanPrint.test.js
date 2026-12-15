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
vi.mock('@/pages/Billing/Billing.constants', async () => {
  return await import('../../pages/Billing/Billing.constants.js');
});

const {
  DISPATCH_ROWS_PER_PAGE,
  buildDispatchHtml,
} = await import('../../pages/Dispatch/Dispatch.constants.js');

function makeOrder(i) {
  return {
    orderNo: `SO-2026-12-${String(i).padStart(4, '0')}`,
    customerRefNo: `REF-${i}`,
    itemRefNo: `ITEM-${i}`,
    rightEye: true,
    leftEye: true,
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
  };
}

function makeDispatch(orderCount) {
  return {
    dcNumber: 'DC-2026-0001',
    status: 'IN_TRANSIT',
    createdAt: '2026-12-15T05:00:00.000Z',
    expectedDeliveryDate: '2026-12-16T05:00:00.000Z',
    vehicleNumber: 'TN01AB1234',
    deliveryPerson: { name: 'Arun', phonenumber: '9876500000' },
    customer: {
      shopname: 'Vision Optics',
      name: 'Ravi Kumar',
      address: '123 Anna Salai',
      city: 'Chennai',
      state: 'Tamil Nadu',
      pincode: '600002',
      phone: '9876543210',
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
  email: 'dispatch@kashtech.test',
};

function countMatches(str, regex) {
  return (str.match(regex) || []).length;
}

describe('Dispatch Challan compact layout & pagination', () => {
  it('keeps up to 15 rows on a single A4 sheet with compact widths and 2-line descriptions', () => {
    expect(DISPATCH_ROWS_PER_PAGE).toBe(15);
    const html = buildDispatchHtml(makeDispatch(15), COMPANY);

    expect(countMatches(html, /<div class="sheet">/g)).toBe(1);
    expect(html).not.toContain('Continued on next page');
    expect(html).not.toContain('DISPATCH CHALLAN (Continued)');
    expect(html).toContain('SO-2026-12-0001');
    expect(html).toContain('SO-2026-12-0015');
    expect(html).toContain('<footer class="footer">');
    expect(html).toContain('Delivered By');
    expect(html).toContain('Received By');
    expect(html).toContain('table-layout: fixed;');
    expect(html).toContain('style="width:61%"');
    expect(html).toContain('font-size: 8.5px;');
    expect(html).toContain('justify-content: space-between;');
    expect(html).toContain('<span class="desc-main">Vitrix Blupro HD 1</span> · <span class="desc-coat">Blu+</span>');
  });

  it('splits 16 and 32 rows across A4 sheets (max 15 rows per sheet) with signatures only on the last sheet', () => {
    const html16 = buildDispatchHtml(makeDispatch(16), COMPANY);
    expect(countMatches(html16, /<div class="sheet">/g)).toBe(2);
    expect(countMatches(html16, /<table class="items">/g)).toBe(2);
    expect(countMatches(html16, /Continued on next page/g)).toBe(1);
    expect(countMatches(html16, /<footer class="footer">/g)).toBe(1);
    expect(html16).toContain('DISPATCH CHALLAN (Continued)');
    expect(html16).toContain('Page 1 of 2');
    expect(html16).toContain('Page 2 of 2');
    expect(html16).toContain('<td class="c num">15</td>');
    expect(html16).toContain('<td class="c num">16</td>');

    const html32 = buildDispatchHtml(makeDispatch(32), COMPANY);
    expect(countMatches(html32, /<div class="sheet">/g)).toBe(3);
    expect(countMatches(html32, /Continued on next page/g)).toBe(2);
    expect(countMatches(html32, /<footer class="footer">/g)).toBe(1);
    expect(html32).toContain('<td class="c num">32</td>');
    expect(html32).toContain('Page 3 of 3');
  });

  it('renders empty state cleanly when a dispatch has 0 orders', () => {
    const html = buildDispatchHtml(makeDispatch(0), COMPANY);
    expect(countMatches(html, /<div class="sheet">/g)).toBe(1);
    expect(html).toContain('No sale orders on this dispatch');
    expect(html).toContain('<footer class="footer">');
  });
});

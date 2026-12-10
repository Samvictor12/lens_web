import { describe, it, expect } from 'vitest';
import {
  isAdminUserRole,
  canEditSaleOrderCustomer,
  buildSavedPriceBreakdown,
} from '../../pages/SaleOrder/SaleOrder.constants.js';

describe('SaleOrderForm customer edit helpers', () => {
  it('identifies Admin and System users consistently', () => {
    expect(isAdminUserRole({ roleName: 'Admin' })).toBe(true);
    expect(isAdminUserRole({ role: { name: 'System', id: 1 } })).toBe(true);
    expect(isAdminUserRole({ role_id: 1 })).toBe(true);
    expect(isAdminUserRole({ roleName: 'Sales', role_id: 2 })).toBe(false);
    expect(isAdminUserRole(null)).toBe(false);
  });

  it('controls Customer field editability by mode, draft status, and Admin role', () => {
    expect(
      canEditSaleOrderCustomer({ mode: 'add', status: 'DRAFT', isAdmin: false, isEditing: true })
    ).toBe(true);

    expect(
      canEditSaleOrderCustomer({ mode: 'edit', status: 'DRAFT', isAdmin: true, isEditing: true })
    ).toBe(true);

    expect(
      canEditSaleOrderCustomer({ mode: 'view', status: 'DRAFT', isAdmin: true, isEditing: true })
    ).toBe(true);

    expect(
      canEditSaleOrderCustomer({
        mode: 'view',
        status: 'DRAFT',
        isAdmin: true,
        isEditing: false,
        wasEditingBeforeCreditBlock: true,
      })
    ).toBe(true);

    expect(
      canEditSaleOrderCustomer({ mode: 'view', status: 'DRAFT', isAdmin: true, isEditing: false })
    ).toBe(false);

    expect(
      canEditSaleOrderCustomer({ mode: 'edit', status: 'DRAFT', isAdmin: false, isEditing: true })
    ).toBe(false);

    expect(
      canEditSaleOrderCustomer({ mode: 'edit', status: 'CONFIRMED', isAdmin: true, isEditing: true })
    ).toBe(false);
  });

  it('reconstructs saved price breakdown cleanly or returns null without prices', () => {
    expect(buildSavedPriceBreakdown({ lensPrice: 0, fittingPrice: 0, tintingPrice: 0 })).toBeNull();

    const breakdown = buildSavedPriceBreakdown({
      lensPrice: 1000,
      rightEyeExtra: 100,
      leftEyeExtra: 50,
      fittingPrice: 200,
      tintingPrice: 0,
      discount: 10,
      freeLens: false,
      freeFitting: false,
      additionalPrice: [{ value: '50' }],
    });

    expect(breakdown).toMatchObject({
      lensPrice: 1000,
      baseLensPrice: 1350,
      additionalPriceTotal: 50,
      subtotal: 1400,
      discountPercentage: 10,
      discountAmount: 100,
      finalTotal: 1300,
    });
  });
});

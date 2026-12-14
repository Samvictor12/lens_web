import { describe, it, expect } from 'vitest';
import {
  formatPowerForStorage,
  getManualPowerConfig,
  getInitialManualPowersForProduct,
  validateManualPowerFields,
  buildManualAddInventoryPayload,
} from '../../../pages/Inventory/inventoryProductPowers.js';

const svProduct = {
  id: 88,
  lens_name: 'Vitrix Blupro HD',
  category_id: 1,
  type_id: 2,
  Type_id: 2,
  categoryName: 'Single Vision',
  sphere_min: -6,
  sphere_max: 0,
  cyl_min: -2,
  cyl_max: 0,
  add_min: null,
  add_max: null,
};

const bifocalProduct = {
  id: 100,
  lens_name: 'F.Bifocal Blupro (-)',
  category_id: 2,
  type_id: 2,
  categoryName: 'Bifocal',
  sphere_min: -2,
  sphere_max: -0.25,
  cyl_min: null,
  cyl_max: null,
  add_min: 1,
  add_max: 3,
};

const progressiveProduct = {
  id: 106,
  lens_name: 'F.Prog Blupro (-)(FF)',
  category_id: 3,
  type_id: 2,
  categoryName: 'Progressive',
  sphere_min: -2,
  sphere_max: -0.25,
  cyl_min: null,
  cyl_max: null,
  add_min: 1,
  add_max: 3,
};

describe('InventoryManualAddForm product-based power & save payload helpers', () => {
  it('exposes SPH+CYL for Single Vision, SPH+ADD for Bifocal, and SPH+ADD+Eye for Progressive', () => {
    expect(getManualPowerConfig(svProduct)).toMatchObject({
      showCyl: true,
      showAdd: false,
      showEyeSelector: false,
    });
    expect(getManualPowerConfig(bifocalProduct)).toMatchObject({
      showCyl: false,
      showAdd: true,
      showEyeSelector: false,
    });
    expect(getManualPowerConfig(progressiveProduct)).toMatchObject({
      showCyl: false,
      showAdd: true,
      showEyeSelector: true,
    });
  });

  it('picks initial powers inside product bounds on product change', () => {
    expect(getInitialManualPowersForProduct(svProduct)).toEqual({
      spherical: '0',
      cylindrical: '0',
      add: '',
      eye: 'R',
    });
    expect(getInitialManualPowersForProduct(bifocalProduct)).toEqual({
      spherical: '-0.25',
      cylindrical: '0',
      add: '1',
      eye: 'R',
    });
    expect(
      getInitialManualPowersForProduct({
        categoryName: 'Single Vision',
        sphere_min: 0.25,
        sphere_max: 3,
        cyl_min: 0.25,
        cyl_max: 2,
      })
    ).toEqual({
      spherical: '0.25',
      cylindrical: '0.25',
      add: '',
      eye: 'R',
    });
  });

  it('validates 0.25 diopter steps and product min/max power bounds', () => {
    expect(
      validateManualPowerFields({ product: svProduct, spherical: '-1.00', cylindrical: '-0.50', add: '' })
    ).toBeNull();
    expect(
      validateManualPowerFields({ product: svProduct, spherical: '1.00', cylindrical: '0', add: '' })
    ).toMatch(/between -6 and 0/i);
    expect(
      validateManualPowerFields({ product: svProduct, spherical: '-1.10', cylindrical: '0', add: '' })
    ).toMatch(/0\.25/);
    expect(
      validateManualPowerFields({ product: bifocalProduct, spherical: '-1', cylindrical: '0', add: '' })
    ).toMatch(/ADD is required/i);
    expect(
      validateManualPowerFields({ product: progressiveProduct, spherical: '-1', cylindrical: '0', add: '1.5' })
    ).toBeNull();
  });

  it('builds Grid-compatible payloads with category_id, Type_id, normalized powers, and eye slots', () => {
    expect(formatPowerForStorage('-1.00')).toBe('-1');
    expect(formatPowerForStorage('-0.50')).toBe('-0.5');

    const svPayload = buildManualAddInventoryPayload({
      form: {
        lens_id: '88',
        coating_id: '3',
        location_id: '3',
        tray_id: '36',
        eye: 'R',
        quantity: '2',
        costPrice: '48.5',
        spherical: '-1.00',
        cylindrical: '-0.50',
        add: '0',
        notes: ' Bin 36 count fix ',
      },
      product: svProduct,
    });

    expect(svPayload).toMatchObject({
      lens_id: 88,
      category_id: 1,
      Type_id: 2,
      coating_id: 3,
      location_id: 3,
      tray_id: 36,
      rightEye: true,
      leftEye: false,
      rightSpherical: '-1',
      rightCylindrical: '-0.5',
      rightAdd: null,
      leftSpherical: null,
      notes: 'Bin 36 count fix',
    });

    const progLeftPayload = buildManualAddInventoryPayload({
      form: {
        lens_id: '106',
        coating_id: '',
        location_id: '3',
        tray_id: '38',
        eye: 'L',
        quantity: '4',
        costPrice: '210',
        spherical: '-1.00',
        cylindrical: '-0.75',
        add: '2.00',
        notes: '',
      },
      product: progressiveProduct,
    });

    expect(progLeftPayload).toMatchObject({
      lens_id: 106,
      category_id: 3,
      Type_id: 2,
      rightEye: false,
      leftEye: true,
      rightSpherical: null,
      rightAdd: null,
      leftSpherical: '-1',
      leftCylindrical: '0',
      leftAdd: '2',
      notes: undefined,
    });
  });
});

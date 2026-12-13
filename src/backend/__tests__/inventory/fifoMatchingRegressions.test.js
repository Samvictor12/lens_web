import { describe, it, expect, beforeEach } from 'vitest';
import prisma from '../../config/prisma.js';
import saleOrderWorkflowService, {
  computeQueueSoftAllocation,
} from '../../services/saleOrderWorkflowService.js';
import SaleOrderService from '../../services/saleOrderService.js';
import InventoryService from '../../services/inventory.service.js';
import {
  getSoQueueStockStatus,
  getQueueEyeBadgeInfo,
  getQueueSoftClaimNote,
} from '../../../pages/Inventory/InventoryRequestQueue.constants.js';
import {
  computeInitialEyePicks,
  selectEyePick,
  isHeldByOtherEye,
} from '../../../pages/Inventory/stockPickHelpers.js';

const saleOrderService = new SaleOrderService();
const inventoryService = new InventoryService();

async function cleanupStockBucket({ lensId, categoryId, typeId, locationId, trayId }) {
  await prisma.inventoryStock.deleteMany({
    where: {
      lens_id: lensId,
      category_id: categoryId ?? null,
      Type_id: typeId ?? null,
      location_id: locationId,
      tray_id: trayId,
    },
  });
}

async function cleanupItems(itemIds = []) {
  for (const id of itemIds) {
    await prisma.inventoryTransaction.deleteMany({ where: { inventoryItemId: id } });
    await prisma.inventoryItem.delete({ where: { id } }).catch(() => {});
  }
}

describe('FIFO stock matching & soft-allocation regressions', () => {
  let user;
  let customer;
  let location;
  let tray;
  let lens;
  let coating;
  let svCategory;
  let progCategory;
  let type;

  beforeEach(async () => {
    user = await prisma.user.findFirst({ where: { delete_status: false } });
    customer = await prisma.customer.findFirst({ where: { delete_status: false } });
    location = await prisma.locationMaster.findFirst({ where: { deleteStatus: false } });
    tray = await prisma.trayMaster.findFirst({
      where: { location_id: location.id, deleteStatus: false },
    });
    lens = await prisma.lensProductMaster.findFirst({ where: { deleteStatus: false } });
    coating = await prisma.lensCoatingMaster.findFirst({ where: { deleteStatus: false } });
    svCategory = await prisma.lensCategoryMaster.findFirst({
      where: { deleteStatus: false, name: { contains: 'Single', mode: 'insensitive' } },
    });
    progCategory = await prisma.lensCategoryMaster.findFirst({
      where: { deleteStatus: false, name: { contains: 'Prog', mode: 'insensitive' } },
    });
    type = await prisma.lensTypeMaster.findFirst({ where: { deleteStatus: false } });
  });

  it('0/0 SO does not wildcard-match non-zero right-slot items via NULL left columns, and enforces Progressive eye handedness', async () => {
    expect(svCategory).toBeTruthy();
    expect(progCategory).toBeTruthy();

    const ts = Date.now();
    const soZero = await prisma.saleOrder.create({
      data: {
        orderNo: `TEST-ZERO-${ts}`,
        customerId: customer.id,
        status: 'DRAFT',
        procurementType: location?.godownType || 'STOCK',
        rightEye: true,
        leftEye: true,
        lens_id: lens.id,
        category_id: svCategory.id,
        coating_id: coating?.id ?? null,
        Type_id: type?.id ?? null,
        rightSpherical: '0',
        rightCylindrical: '0',
        leftSpherical: '0',
        leftCylindrical: '0',
        createdBy: user.id,
      },
    });

    // Non-zero right-slot Single Vision item (-9.41 / 0, leftSpherical = null)
    const nonZeroSvItem = await prisma.inventoryItem.create({
      data: {
        lens_id: lens.id,
        category_id: svCategory.id,
        coating_id: coating?.id ?? null,
        Type_id: type?.id ?? null,
        location_id: location.id,
        tray_id: tray.id,
        quantity: 1,
        costPrice: 100,
        rightEye: true,
        leftEye: false,
        rightSpherical: '-9.41',
        rightCylindrical: '0',
        leftSpherical: null,
        leftCylindrical: null,
        status: 'AVAILABLE',
        createdBy: user.id,
      },
    });

    // Matching 0 / 0 right-slot symmetric Single Vision item
    const zeroSvItem = await prisma.inventoryItem.create({
      data: {
        lens_id: lens.id,
        category_id: svCategory.id,
        coating_id: coating?.id ?? null,
        Type_id: type?.id ?? null,
        location_id: location.id,
        tray_id: tray.id,
        quantity: 1,
        costPrice: 100,
        rightEye: true,
        leftEye: false,
        rightSpherical: '0',
        rightCylindrical: '0',
        leftSpherical: null,
        leftCylindrical: null,
        status: 'AVAILABLE',
        createdBy: user.id,
      },
    });

    // Left-only Progressive item (right slots NULL, leftEye: true)
    const progLeftOnlyItem = await prisma.inventoryItem.create({
      data: {
        lens_id: lens.id,
        category_id: progCategory.id,
        coating_id: coating?.id ?? null,
        Type_id: type?.id ?? null,
        location_id: location.id,
        tray_id: tray.id,
        quantity: 1,
        costPrice: 200,
        rightEye: false,
        leftEye: true,
        rightSpherical: null,
        rightCylindrical: null,
        rightAdd: null,
        leftSpherical: '-9.43',
        leftCylindrical: '0',
        leftAdd: '1.50',
        status: 'AVAILABLE',
        createdBy: user.id,
      },
    });

    // Right-only Progressive item (should NOT match Left Eye of Progressive SO)
    const progRightOnlyItem = await prisma.inventoryItem.create({
      data: {
        lens_id: lens.id,
        category_id: progCategory.id,
        coating_id: coating?.id ?? null,
        Type_id: type?.id ?? null,
        location_id: location.id,
        tray_id: tray.id,
        quantity: 1,
        costPrice: 200,
        rightEye: true,
        leftEye: false,
        rightSpherical: '-9.43',
        rightCylindrical: '0',
        rightAdd: '1.50',
        leftSpherical: null,
        leftCylindrical: null,
        leftAdd: null,
        status: 'AVAILABLE',
        createdBy: user.id,
      },
    });

    const soProgLeft = await prisma.saleOrder.create({
      data: {
        orderNo: `TEST-PROGL-${ts}`,
        customerId: customer.id,
        status: 'DRAFT',
        procurementType: location?.godownType || 'STOCK',
        rightEye: false,
        leftEye: true,
        lens_id: lens.id,
        category_id: progCategory.id,
        coating_id: coating?.id ?? null,
        Type_id: type?.id ?? null,
        leftSpherical: '-9.43',
        leftCylindrical: '0',
        leftAdd: '1.50',
        createdBy: user.id,
      },
    });

    // Symmetric zero-power left-eye-excluded test: 0/0 Progressive L item should NOT leak into 0/0 SV R eye
    const progLeftZeroItem = await prisma.inventoryItem.create({
      data: {
        lens_id: lens.id,
        category_id: svCategory.id,
        coating_id: coating?.id ?? null,
        Type_id: type?.id ?? null,
        location_id: location.id,
        tray_id: tray.id,
        quantity: 1,
        costPrice: 150,
        rightEye: false,
        leftEye: true,
        rightSpherical: null,
        rightCylindrical: null,
        leftSpherical: '-9.45',
        leftCylindrical: '0',
        status: 'AVAILABLE',
        createdBy: user.id,
      },
    });

    try {
      const svZeroFifo = await saleOrderService.getMatchingInventoryFIFO(soZero.id, {
        applySoftClaims: false,
      });
      const svRightIds = svZeroFifo.rightEyeMatches.map((m) => m.id);
      const svLeftIds = svZeroFifo.leftEyeMatches.map((m) => m.id);

      // Must NOT wildcard-match -9.41 right-slot item on left eye or -9.45 left-only item on right eye
      expect(svRightIds).not.toContain(`inv_${nonZeroSvItem.id}`);
      expect(svLeftIds).not.toContain(`inv_${nonZeroSvItem.id}`);
      expect(svRightIds).not.toContain(`inv_${progLeftZeroItem.id}`);
      expect(svLeftIds).not.toContain(`inv_${progLeftZeroItem.id}`);
      // Symmetric 0/0 SV right-slot item still matches both R and L
      expect(svRightIds).toContain(`inv_${zeroSvItem.id}`);
      expect(svLeftIds).toContain(`inv_${zeroSvItem.id}`);

      // Progressive left SO must match Progressive L item ONLY, never Progressive R item
      const progFifo = await saleOrderService.getMatchingInventoryFIFO(soProgLeft.id, {
        applySoftClaims: false,
      });
      const progLeftIds = progFifo.leftEyeMatches.map((m) => m.id);
      expect(progLeftIds).toContain(`inv_${progLeftOnlyItem.id}`);
      expect(progLeftIds).not.toContain(`inv_${progRightOnlyItem.id}`);

      // Alternate match must also obey Progressive handedness (no R-only Progressive in L alternate)
      const progAlt = await saleOrderService.getAlternateMatchingInventory(soProgLeft.id, {
        applySoftClaims: false,
      });
      const altLeftIds = progAlt.leftEyeMatches.map((m) => m.id);
      expect(altLeftIds).toContain(`inv_${progLeftOnlyItem.id}`);
      expect(altLeftIds).not.toContain(`inv_${progRightOnlyItem.id}`);
    } finally {
      await cleanupItems([
        nonZeroSvItem.id,
        zeroSvItem.id,
        progLeftOnlyItem.id,
        progRightOnlyItem.id,
        progLeftZeroItem.id,
      ]);
      await prisma.saleOrder.deleteMany({
        where: { id: { in: [soZero.id, soProgLeft.id] } },
      });
    }
  });

  it('matches legacy InventoryItem rows where category_id is NULL when lens_id matches', async () => {
    expect(svCategory).toBeTruthy();
    const ts = Date.now();
    const so = await prisma.saleOrder.create({
      data: {
        orderNo: `TEST-NULLCAT-${ts}`,
        customerId: customer.id,
        status: 'DRAFT',
        procurementType: location?.godownType || 'STOCK',
        rightEye: true,
        leftEye: false,
        lens_id: lens.id,
        category_id: svCategory.id,
        coating_id: coating?.id ?? null,
        Type_id: type?.id ?? null,
        rightSpherical: '-9.63',
        rightCylindrical: '0',
        createdBy: user.id,
      },
    });

    const nullCatItem = await prisma.inventoryItem.create({
      data: {
        lens_id: lens.id,
        category_id: null,
        coating_id: coating?.id ?? null,
        Type_id: null,
        location_id: location.id,
        tray_id: tray.id,
        quantity: 1,
        costPrice: 120,
        rightEye: true,
        leftEye: false,
        rightSpherical: '-9.63',
        rightCylindrical: '0',
        status: 'AVAILABLE',
        createdBy: user.id,
      },
    });
    await inventoryService.updateInventoryStock(nullCatItem, 1, 'ADD');

    try {
      const fifo = await saleOrderService.getMatchingInventoryFIFO(so.id, {
        applySoftClaims: false,
      });
      expect(fifo.rightEyeMatches.some((m) => m.id === `inv_${nullCatItem.id}`)).toBe(true);

      const queue = await saleOrderWorkflowService.getInventoryQueue({ orderNo: so.orderNo });
      const row = queue.data.find((o) => o.id === so.id);
      expect(row?.isStockAvailable).toBe(true);
      expect(row?.physicalRightQty).toBe(1);
    } finally {
      await cleanupStockBucket({
        lensId: lens.id,
        categoryId: null,
        typeId: null,
        locationId: location.id,
        trayId: tray.id,
      });
      await cleanupItems([nullCatItem.id]);
      await prisma.saleOrder.delete({ where: { id: so.id } });
    }
  });

  it('PO_RAISED, PRE_QC_REJECTED, rejected Free Lens SOs do not soft-claim stock; partially issued SO only claims missing eye; physicalUniqueQty surfaces bin hint', async () => {
    expect(svCategory).toBeTruthy();
    const ts = Date.now();
    const t0 = new Date(Date.now() - 120_000);
    const t1 = new Date(Date.now() - 100_000);
    const t2 = new Date(Date.now() - 80_000);
    const t3 = new Date(Date.now() - 60_000);
    const t4 = new Date(Date.now() - 40_000);
    const t5 = new Date(Date.now() - 20_000);

    const spec = {
      lens_id: lens.id,
      category_id: svCategory.id,
      coating_id: coating?.id ?? null,
      Type_id: type?.id ?? null,
      procurementType: location?.godownType || 'STOCK',
      rightSpherical: '-9.71',
      rightCylindrical: '0',
      leftSpherical: '-9.71',
      leftCylindrical: '0',
      customerId: customer.id,
      createdBy: user.id,
    };

    // 1 physical AVAILABLE unit in bin for -9.71 / 0
    const availItem = await prisma.inventoryItem.create({
      data: {
        lens_id: lens.id,
        category_id: svCategory.id,
        coating_id: coating?.id ?? null,
        Type_id: type?.id ?? null,
        location_id: location.id,
        tray_id: tray.id,
        quantity: 1,
        costPrice: 100,
        rightEye: true,
        leftEye: false,
        rightSpherical: '-9.71',
        rightCylindrical: '0',
        status: 'AVAILABLE',
        createdBy: user.id,
      },
    });
    await inventoryService.updateInventoryStock(availItem, 1, 'ADD');

    // Non-issuable earlier SOs that MUST NOT steal the 1 physical unit
    const soPoRaised = await prisma.saleOrder.create({
      data: { ...spec, orderNo: `TEST-NONISS-PO-${ts}`, status: 'PO_RAISED', rightEye: true, leftEye: false, createdAt: t0 },
    });
    const soRejected = await prisma.saleOrder.create({
      data: { ...spec, orderNo: `TEST-NONISS-REJ-${ts}`, status: 'PRE_QC_REJECTED', rightEye: true, leftEye: false, createdAt: t1 },
    });
    const soFreeRej = await prisma.saleOrder.create({
      data: {
        ...spec,
        orderNo: `TEST-NONISS-FREE-${ts}`,
        status: 'DRAFT',
        freeLens: true,
        freeLensApprovalStatus: 'REJECTED',
        rightEye: true,
        leftEye: false,
        createdAt: t2,
      },
    });

    // Partially-issued earlier DRAFT SO (R+L needed, RIGHT already hard-RESERVED -> only LEFT should soft-claim!)
    const soPartialIssued = await prisma.saleOrder.create({
      data: { ...spec, orderNo: `TEST-PARTIAL-ISS-${ts}`, status: 'DRAFT', rightEye: true, leftEye: true, createdAt: t3 },
    });
    const alreadyReservedRight = await prisma.inventoryItem.create({
      data: {
        lens_id: lens.id,
        category_id: svCategory.id,
        coating_id: coating?.id ?? null,
        Type_id: type?.id ?? null,
        location_id: location.id,
        tray_id: tray.id,
        quantity: 1,
        costPrice: 100,
        rightEye: true,
        leftEye: false,
        rightSpherical: '-9.71',
        rightCylindrical: '0',
        status: 'RESERVED',
        saleOrderId: soPartialIssued.id,
        issuedEye: 'RIGHT',
        createdBy: user.id,
      },
    });

    // Later DRAFT SO needing R only -> will be claimed by soPartialIssued's remaining LEFT eye (if 1 avail unit)
    const soLater = await prisma.saleOrder.create({
      data: { ...spec, orderNo: `TEST-LATER-R-${ts}`, status: 'DRAFT', rightEye: true, leftEye: false, createdAt: t4 },
    });

    // Also verify case when soPartialIssued doesn't consume the unit (temporarily check without t3, or check t4 sees physicalRightQty = 1!)
    // Actually we can check both:
    // 1. Add a 2nd item briefly OR inspect soft-alloc on t3 (`shortageRight=false, shortageLeft=false, claimedQty=1`) + t4 (`isStockAvailable=false, physicalUniqueQty=1`)!
    // And verify that BEFORE t3? If we delete t3 at end of step 1 and re-check with only non-issuable t0..t2 before t4 -> t4 gets `isStockAvailable: true`!
    const soExtra = await prisma.saleOrder.create({
      data: { ...spec, orderNo: `TEST-LATER-CHECK-${ts}`, status: 'DRAFT', rightEye: true, leftEye: false, createdAt: t5 },
    });

    try {
      const alloc = await computeQueueSoftAllocation();
      // Non-issuable orders must NOT enter soft-claim pool
      expect(alloc.byOrderId.has(soPoRaised.id)).toBe(false);
      expect(alloc.byOrderId.has(soRejected.id)).toBe(false);
      expect(alloc.byOrderId.has(soFreeRej.id)).toBe(false);

      // Partially issued SO only needed LEFT, so 1 unit satisfies it cleanly (claimedQty === 1, NOT 2)
      const partialAlloc = alloc.byOrderId.get(soPartialIssued.id);
      expect(partialAlloc?.claimedQty).toBe(1);
      expect(partialAlloc?.isStockAvailable).toBe(true);
      expect(partialAlloc?.shortageRight).toBe(false);
      expect(partialAlloc?.shortageLeft).toBe(false);

      // Later SO is OOS under FIFO because partialIssued took the 1 unit, yet physicalUniqueQty reports 1
      const queueLater = await saleOrderWorkflowService.getInventoryQueue({ orderNo: soLater.orderNo });
      const laterRow = queueLater.data.find((o) => o.id === soLater.id);
      expect(laterRow?.isStockAvailable).toBe(false);
      expect(laterRow?.shortageRight).toBe(true);
      expect(laterRow?.physicalRightQty).toBe(1);
      expect(laterRow?.physicalUniqueQty).toBe(1);

      // Remove partialIssued and check that non-issuable t0..t2 still leave the 1 unit AVAILABLE to soExtra!
      await cleanupItems([alreadyReservedRight.id]);
      await prisma.saleOrder.delete({ where: { id: soPartialIssued.id } });
      await prisma.saleOrder.delete({ where: { id: soLater.id } });

      const fifoExtra = await saleOrderService.getMatchingInventoryFIFO(soExtra.id);
      expect(fifoExtra.rightEyeMatches.some((m) => m.id === `inv_${availItem.id}`)).toBe(true);
    } finally {
      await cleanupStockBucket({
        lensId: lens.id,
        categoryId: svCategory.id,
        typeId: type?.id ?? null,
        locationId: location.id,
        trayId: tray.id,
      });
      await cleanupItems([availItem.id, alreadyReservedRight.id]);
      await prisma.saleOrder.deleteMany({
        where: {
          id: {
            in: [
              soPoRaised.id,
              soRejected.id,
              soFreeRej.id,
              soPartialIssued.id,
              soLater.id,
              soExtra.id,
            ],
          },
        },
      });
    }
  });

  it('SO queue card helpers show Claimed (N in bin) / No stock / Ready to issue accurately', () => {
    const claimedOrder = {
      rightEye: true,
      leftEye: true,
      isStockAvailable: false,
      shortageRight: true,
      shortageLeft: true,
      physicalRightQty: 3,
      physicalLeftQty: 3,
      physicalUniqueQty: 3,
      rawRightQty: 3,
      rawLeftQty: 3,
      issueReadiness: {
        right: { needsIssue: true, alreadyHasLens: false },
        left: { needsIssue: true, alreadyHasLens: false },
      },
    };
    expect(getSoQueueStockStatus(claimedOrder)).toBe('no_stock');
    expect(getQueueSoftClaimNote(claimedOrder, 'no_stock')).toBe(
      '3 pcs in bin — reserved FIFO by earlier SOs'
    );
    expect(getQueueEyeBadgeInfo('right', claimedOrder).label).toBe('R: Claimed (3 in bin)');
    expect(getQueueEyeBadgeInfo('left', claimedOrder).label).toBe('L: Claimed (3 in bin)');

    const partialReady = {
      ...claimedOrder,
      shortageRight: true,
      shortageLeft: false,
      physicalRightQty: 0,
      physicalLeftQty: 3,
      physicalUniqueQty: 3,
      rawRightQty: 0,
    };
    expect(getSoQueueStockStatus(partialReady)).toBe('partial');
    expect(getQueueSoftClaimNote(partialReady, 'partial')).toBeNull();
    expect(getQueueEyeBadgeInfo('right', partialReady).label).toBe('R: No stock');
    expect(getQueueEyeBadgeInfo('left', partialReady).label).toBe('L: Ready to issue');

    const partialWithClaimedShortEye = {
      ...partialReady,
      physicalRightQty: 2,
      physicalUniqueQty: 2,
      rawRightQty: 2,
    };
    expect(getQueueSoftClaimNote(partialWithClaimedShortEye, 'partial')).toBe(
      '2 pcs in bin — reserved FIFO by earlier SOs'
    );
    expect(getQueueEyeBadgeInfo('right', partialWithClaimedShortEye).label).toBe(
      'R: Claimed (2 in bin)'
    );

    const alreadyHas = {
      ...partialReady,
      shortageLeft: true,
      issueReadiness: {
        right: { needsIssue: false, alreadyHasLens: true },
        left: { needsIssue: true, alreadyHasLens: false },
      },
    };
    expect(getQueueEyeBadgeInfo('right', alreadyHas).label).toBe('R: Has lens');
  });

  it('Alternate prioritizes Exact Match before older Alternate items and logs alternateLensNote only for changed eyes', async () => {
    expect(svCategory).toBeTruthy();
    const altCoating = await prisma.lensCoatingMaster.findFirst({
      where: { deleteStatus: false, id: { not: coating.id } },
    });
    const locationTray = await prisma.locationTrayMaster.findFirst({
      where: { location_id: location.id, deleteStatus: false, activeStatus: true },
    });
    expect(altCoating).toBeTruthy();
    expect(locationTray).toBeTruthy();

    const ts = Date.now();
    const olderDate = new Date(Date.now() - 48 * 3600_000);
    const newerDate = new Date(Date.now() - 24 * 3600_000);

    const so = await prisma.saleOrder.create({
      data: {
        orderNo: `TEST-ALT-EXACT-${ts}`,
        customerId: customer.id,
        status: 'DRAFT',
        procurementType: location?.godownType || 'STOCK',
        rightEye: true,
        leftEye: true,
        lens_id: lens.id,
        category_id: svCategory.id,
        coating_id: coating.id,
        Type_id: type?.id ?? null,
        rightSpherical: '-9.31',
        rightCylindrical: '0',
        leftSpherical: '-9.37',
        leftCylindrical: '0',
        createdBy: user.id,
      },
    });

    // Older alternate for L (-9.37 / 0, different coating)
    const altLeftOlder = await prisma.inventoryItem.create({
      data: {
        lens_id: lens.id,
        category_id: svCategory.id,
        coating_id: altCoating.id,
        Type_id: type?.id ?? null,
        location_id: location.id,
        tray_id: tray.id,
        quantity: 1,
        costPrice: 100,
        rightEye: true,
        leftEye: false,
        rightSpherical: '-9.37',
        rightCylindrical: '0',
        inwardDate: olderDate,
        status: 'AVAILABLE',
        createdBy: user.id,
      },
    });
    // Newer exact match for L (-9.37 / 0, exact coating)
    const exactLeftNewer = await prisma.inventoryItem.create({
      data: {
        lens_id: lens.id,
        category_id: svCategory.id,
        coating_id: coating.id,
        Type_id: type?.id ?? null,
        location_id: location.id,
        tray_id: tray.id,
        quantity: 1,
        costPrice: 100,
        rightEye: true,
        leftEye: false,
        rightSpherical: '-9.37',
        rightCylindrical: '0',
        inwardDate: newerDate,
        status: 'AVAILABLE',
        createdBy: user.id,
      },
    });
    // Alternate-only for R (-9.31 / 0)
    const altRight = await prisma.inventoryItem.create({
      data: {
        lens_id: lens.id,
        category_id: svCategory.id,
        coating_id: altCoating.id,
        Type_id: type?.id ?? null,
        location_id: location.id,
        tray_id: tray.id,
        quantity: 1,
        costPrice: 100,
        rightEye: true,
        leftEye: false,
        rightSpherical: '-9.31',
        rightCylindrical: '0',
        status: 'AVAILABLE',
        createdBy: user.id,
      },
    });

    await inventoryService.updateInventoryStock(altLeftOlder, 1, 'ADD');
    await inventoryService.updateInventoryStock(exactLeftNewer, 1, 'ADD');
    await inventoryService.updateInventoryStock(altRight, 1, 'ADD');

    try {
      const alt = await saleOrderService.getAlternateMatchingInventory(so.id, {
        applySoftClaims: false,
      });
      // Exact Match must be sorted before older Alternate
      expect(alt.leftEyeMatches.length).toBeGreaterThanOrEqual(2);
      expect(alt.leftEyeMatches[0].id).toBe(`inv_${exactLeftNewer.id}`);
      expect(alt.leftEyeMatches[0].isExactMatch).toBe(true);
      expect(alt.leftEyeMatches[0].isAlternate).toBe(false);
      expect(alt.leftEyeMatches[1].id).toBe(`inv_${altLeftOlder.id}`);
      expect(alt.leftEyeMatches[1].isExactMatch).toBe(false);
      expect(alt.leftEyeMatches[1].isAlternate).toBe(true);

      // Issue Exact Left + Alternate Right -> alternateLensNote must mention ONLY R, not L
      const issued = await saleOrderWorkflowService.issueToPreQc(so.id, user.id, {
        rightItemId: `inv_${altRight.id}`,
        leftItemId: `inv_${exactLeftNewer.id}`,
        isAlternate: true,
        locationTrayId: locationTray.id,
      });
      expect(issued.status).toBe('PRE_QC');
      expect(issued.alternateLensNote).toContain('(R:');
      expect(issued.alternateLensNote).toContain(altCoating.name);
      expect(issued.alternateLensNote).not.toContain('L:');
    } finally {
      await cleanupStockBucket({
        lensId: lens.id,
        categoryId: svCategory.id,
        typeId: type?.id ?? null,
        locationId: location.id,
        trayId: tray.id,
      });
      await prisma.inventoryStock.deleteMany({
        where: {
          lens_id: lens.id,
          coating_id: altCoating.id,
          location_id: location.id,
          tray_id: tray.id,
        },
      });
      await prisma.inventoryTransaction.deleteMany({ where: { saleOrderId: so.id } }).catch(() => {});
      await cleanupItems([altLeftOlder.id, exactLeftNewer.id, altRight.id]);
      await prisma.saleOrderStatusLog.deleteMany({ where: { saleOrderId: so.id } }).catch(() => {});
      await prisma.saleOrder.delete({ where: { id: so.id } }).catch(() => {});
    }
  });

  it('reservePartialEyes holds L eye on DRAFT, Raise PO defaults to R only, and cancelSaleOrder cleanly unreserves L back to AVAILABLE', async () => {
    expect(svCategory).toBeTruthy();
    const vendor = await prisma.vendor.findFirst({ where: { delete_status: false } });
    expect(vendor).toBeTruthy();

    const ts = Date.now();
    const so = await prisma.saleOrder.create({
      data: {
        orderNo: `TEST-PARTIAL-RSV-${ts}`,
        customerId: customer.id,
        status: 'DRAFT',
        procurementType: location?.godownType || 'STOCK',
        rightEye: true,
        leftEye: true,
        lens_id: lens.id,
        category_id: svCategory.id,
        coating_id: coating?.id ?? null,
        Type_id: type?.id ?? null,
        rightSpherical: '-9.21',
        rightCylindrical: '0',
        leftSpherical: '-9.23',
        leftCylindrical: '0',
        createdBy: user.id,
      },
    });

    const leftItem = await prisma.inventoryItem.create({
      data: {
        lens_id: lens.id,
        category_id: svCategory.id,
        coating_id: coating?.id ?? null,
        Type_id: type?.id ?? null,
        location_id: location.id,
        tray_id: tray.id,
        quantity: 1,
        costPrice: 120,
        rightEye: true,
        leftEye: false,
        rightSpherical: '-9.23',
        rightCylindrical: '0',
        status: 'AVAILABLE',
        createdBy: user.id,
      },
    });
    await inventoryService.updateInventoryStock(leftItem, 1, 'ADD');

    let createdPoId = null;
    try {
      const reservedRes = await saleOrderWorkflowService.reservePartialEyes(so.id, user.id, {
        leftItemId: `inv_${leftItem.id}`,
      });
      expect(reservedRes.status).toBe('DRAFT');
      expect(reservedRes.issueReadiness.left.alreadyHasLens).toBe(true);
      expect(reservedRes.issueReadiness.right.alreadyHasLens).toBe(false);

      const itemReserved = await prisma.inventoryItem.findUnique({ where: { id: leftItem.id } });
      expect(itemReserved.status).toBe('RESERVED');
      expect(itemReserved.saleOrderId).toBe(so.id);
      expect(itemReserved.issuedEye).toBe('LEFT');

      const queueAfter = await saleOrderWorkflowService.getInventoryQueue({ orderNo: so.orderNo });
      const rowAfter = queueAfter.data.find((o) => o.id === so.id);
      expect(rowAfter?.issueReadiness?.left?.alreadyHasLens).toBe(true);
      expect(rowAfter?.shortageLeft).toBe(false);
      expect(rowAfter?.shortageRight).toBe(true);
      expect(getSoQueueStockStatus(rowAfter)).toBe('no_stock');
      expect(getQueueEyeBadgeInfo('left', rowAfter).label).toBe('L: Has lens');

      // Raise PO should now order ONLY Right Eye (qty 1) because Left already has reserved lens
      const po = await saleOrderWorkflowService.raisePoFromSo(so.id, user.id, {
        vendorId: vendor.id,
        source: 'INVENTORY',
      });
      createdPoId = po.id;
      expect(po.rightEye).toBe(true);
      expect(po.leftEye).toBe(false);
      expect(po.quantity).toBe(1);

      // Cancelling the SO must cleanly release the hard-reserved L item back to AVAILABLE
      const cancelled = await saleOrderWorkflowService.cancelSaleOrder(so.id, user.id, 'Cancel test order');
      expect(cancelled.status).toBe('CANCELLED');

      const itemRestored = await prisma.inventoryItem.findUnique({ where: { id: leftItem.id } });
      expect(itemRestored.status).toBe('AVAILABLE');
      expect(itemRestored.quantity).toBe(1);
      expect(itemRestored.saleOrderId).toBeNull();
      expect(itemRestored.issuedEye).toBeNull();
    } finally {
      if (createdPoId) {
        await prisma.purchaseOrder.delete({ where: { id: createdPoId } }).catch(() => {});
      }
      await cleanupStockBucket({
        lensId: lens.id,
        categoryId: svCategory.id,
        typeId: type?.id ?? null,
        locationId: location.id,
        trayId: tray.id,
      });
      await prisma.inventoryTransaction.deleteMany({ where: { saleOrderId: so.id } }).catch(() => {});
      await cleanupItems([leftItem.id]);
      await prisma.saleOrderStatusLog.deleteMany({ where: { saleOrderId: so.id } }).catch(() => {});
      await prisma.saleOrder.delete({ where: { id: so.id } }).catch(() => {});
    }
  });

  it('Single Vision same-spec 1-pc stock prefers R cleanly without false earlier-SO note, and 2-pc with 1 earlier claim reflects exact 1 remaining on L', async () => {
    expect(svCategory).toBeTruthy();
    const vendor = await prisma.vendor.findFirst({ where: { delete_status: false } });
    expect(vendor).toBeTruthy();

    const ts = Date.now();
    const t0 = new Date(Date.now() - 60_000);
    const t1 = new Date(Date.now() - 30_000);

    const soShared = await prisma.saleOrder.create({
      data: {
        orderNo: `TEST-SHARED1-${ts}`,
        customerId: customer.id,
        status: 'DRAFT',
        procurementType: location?.godownType || 'STOCK',
        rightEye: true,
        leftEye: true,
        lens_id: lens.id,
        category_id: svCategory.id,
        coating_id: coating?.id ?? null,
        Type_id: type?.id ?? null,
        rightSpherical: '-9.11',
        rightCylindrical: '0',
        leftSpherical: '-9.11',
        leftCylindrical: '0',
        createdAt: t1,
        createdBy: user.id,
      },
    });

    const singleUnit = await prisma.inventoryItem.create({
      data: {
        lens_id: lens.id,
        category_id: svCategory.id,
        coating_id: coating?.id ?? null,
        Type_id: type?.id ?? null,
        location_id: location.id,
        tray_id: tray.id,
        quantity: 1,
        costPrice: 100,
        rightEye: true,
        leftEye: false,
        rightSpherical: '-9.11',
        rightCylindrical: '0',
        status: 'AVAILABLE',
        createdBy: user.id,
      },
    });
    await inventoryService.updateInventoryStock(singleUnit, 1, 'ADD');

    let soEarlier = null;
    let extraUnit = null;
    let poR = null;

    try {
      // 1) Pure 1-pc shared Single Vision order: R gets preference, L must NOT falsely report earlier-SO claim
      const q1 = await saleOrderWorkflowService.getInventoryQueue({ orderNo: soShared.orderNo });
      const row1 = q1.data.find((o) => o.id === soShared.id);
      expect(row1?.isStockAvailable).toBe(false);
      expect(row1?.shortageRight).toBe(false);
      expect(row1?.shortageLeft).toBe(true);
      expect(row1?.physicalRightQty).toBe(1);
      expect(row1?.physicalLeftQty).toBe(0);
      expect(row1?.physicalUniqueQty).toBe(0);
      expect(getSoQueueStockStatus(row1)).toBe('partial');
      expect(getQueueSoftClaimNote(row1, 'partial')).toBeNull();
      expect(getQueueEyeBadgeInfo('right', row1).label).toBe('R: Ready to issue');
      expect(getQueueEyeBadgeInfo('left', row1).label).toBe('L: No stock');

      // 2) Add a 2nd unit AND an earlier single-eye SO claiming 1 unit: R gets remaining 1, L accurately shows 1 claimed earlier
      extraUnit = await prisma.inventoryItem.create({
        data: {
          lens_id: lens.id,
          category_id: svCategory.id,
          coating_id: coating?.id ?? null,
          Type_id: type?.id ?? null,
          location_id: location.id,
          tray_id: tray.id,
          quantity: 1,
          costPrice: 100,
          rightEye: true,
          leftEye: false,
          rightSpherical: '-9.11',
          rightCylindrical: '0',
          status: 'AVAILABLE',
          createdBy: user.id,
        },
      });
      await inventoryService.updateInventoryStock(extraUnit, 1, 'ADD');

      soEarlier = await prisma.saleOrder.create({
        data: {
          orderNo: `TEST-SHARED1-EARLIER-${ts}`,
          customerId: customer.id,
          status: 'DRAFT',
          procurementType: location?.godownType || 'STOCK',
          rightEye: true,
          leftEye: false,
          lens_id: lens.id,
          category_id: svCategory.id,
          coating_id: coating?.id ?? null,
          Type_id: type?.id ?? null,
          rightSpherical: '-9.11',
          rightCylindrical: '0',
          createdAt: t0,
          createdBy: user.id,
        },
      });

      const q2 = await saleOrderWorkflowService.getInventoryQueue({ orderNo: soShared.orderNo });
      const row2 = q2.data.find((o) => o.id === soShared.id);
      expect(row2?.shortageRight).toBe(false);
      expect(row2?.shortageLeft).toBe(true);
      expect(row2?.physicalLeftQty).toBe(1);
      expect(row2?.physicalUniqueQty).toBe(1);
      expect(getQueueSoftClaimNote(row2, 'partial')).toBe('1 pc in bin — reserved FIFO by earlier SOs');

      // 3) Remove extraUnit & earlier SO, reserve default R eye (1 pc), and Raise PO creates Left Eye only (qty 1)
      await cleanupItems([extraUnit.id]);
      extraUnit = null;
      await prisma.saleOrder.delete({ where: { id: soEarlier.id } });
      soEarlier = null;

      await saleOrderWorkflowService.reservePartialEyes(soShared.id, user.id, {
        rightItemId: `inv_${singleUnit.id}`,
      });
      poR = await saleOrderWorkflowService.raisePoFromSo(soShared.id, user.id, {
        vendorId: vendor.id,
        source: 'INVENTORY',
      });
      expect(poR.rightEye).toBe(false);
      expect(poR.leftEye).toBe(true);
      expect(poR.quantity).toBe(1);

      await saleOrderWorkflowService.cancelSaleOrder(soShared.id, user.id, 'Reset cleanup');
    } finally {
      if (poR) await prisma.purchaseOrder.delete({ where: { id: poR.id } }).catch(() => {});
      await cleanupStockBucket({
        lensId: lens.id,
        categoryId: svCategory.id,
        typeId: type?.id ?? null,
        locationId: location.id,
        trayId: tray.id,
      });
      await prisma.inventoryTransaction.deleteMany({ where: { saleOrderId: soShared.id } }).catch(() => {});
      await cleanupItems([singleUnit.id, ...(extraUnit ? [extraUnit.id] : [])]);
      await prisma.saleOrderStatusLog.deleteMany({ where: { saleOrderId: soShared.id } }).catch(() => {});
      if (soEarlier) await prisma.saleOrder.delete({ where: { id: soEarlier.id } }).catch(() => {});
      await prisma.saleOrder.delete({ where: { id: soShared.id } }).catch(() => {});
    }
  });

  it('StockPickModal helpers prioritize R on shared 1-pc stock and allow swapping R <-> L cleanly', () => {
    const sharedOne = [{ id: 'inv_1', quantity: 1 }];
    const initialShared = computeInitialEyePicks({
      needsRight: true,
      needsLeft: true,
      rightMatches: sharedOne,
      leftMatches: sharedOne,
    });
    expect(initialShared.rightEyeItemId).toBe('inv_1');
    expect(initialShared.leftEyeItemId).toBeUndefined();
    expect(isHeldByOtherEye({ id: 'inv_1', quantity: 1 }, initialShared.rightEyeItemId)).toBe(true);

    // Partial reserve: clicking L swaps the 1 unit cleanly from R -> L
    const swappedToLeft = selectEyePick(initialShared, {
      eyeKey: 'leftEyeItemId',
      itemId: 'inv_1',
      rightMatches: sharedOne,
      leftMatches: sharedOne,
      isPartialReserve: true,
    });
    expect(swappedToLeft.leftEyeItemId).toBe('inv_1');
    expect(swappedToLeft.rightEyeItemId).toBeNull();

    // Alternate mode: [Exact qty 1, Alternate qty 2] defaults to R=Exact, L=Alternate;
    // selecting Exact on L shifts R cleanly onto Alternate
    const mixed = [
      { id: 'inv_exact', quantity: 1 },
      { id: 'inv_alt', quantity: 2 },
    ];
    const initialAlt = computeInitialEyePicks({
      needsRight: true,
      needsLeft: true,
      rightMatches: mixed,
      leftMatches: mixed,
    });
    expect(initialAlt.rightEyeItemId).toBe('inv_exact');
    expect(initialAlt.leftEyeItemId).toBe('inv_alt');

    const swappedAltToLeft = selectEyePick(initialAlt, {
      eyeKey: 'leftEyeItemId',
      itemId: 'inv_exact',
      rightMatches: mixed,
      leftMatches: mixed,
      isPartialReserve: false,
    });
    expect(swappedAltToLeft.leftEyeItemId).toBe('inv_exact');
    expect(swappedAltToLeft.rightEyeItemId).toBe('inv_alt');

    // Qty >= 2 shared row allows both eyes cleanly
    const qtyTwo = [{ id: 'inv_2', quantity: 2 }];
    const initialTwo = computeInitialEyePicks({
      needsRight: true,
      needsLeft: true,
      rightMatches: qtyTwo,
      leftMatches: qtyTwo,
    });
    expect(initialTwo.rightEyeItemId).toBe('inv_2');
    expect(initialTwo.leftEyeItemId).toBe('inv_2');
  });
});

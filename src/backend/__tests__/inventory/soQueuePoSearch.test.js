import { describe, it, expect, beforeEach } from 'vitest';
import prisma from '../../config/prisma.js';
import saleOrderWorkflowService from '../../services/saleOrderWorkflowService.js';
import { SaleOrderService } from '../../services/saleOrderService.js';

const saleOrderService = new SaleOrderService();

describe('SO Request Queue PO number search & StockPick PO metadata', () => {
  let user;
  let customer;
  let vendor;
  let location;
  let tray;
  let lens;
  let category;
  let type;

  beforeEach(async () => {
    user = await prisma.user.findFirst({ where: { delete_status: false } });
    customer = await prisma.customer.findFirst({ where: { delete_status: false } });
    vendor = await prisma.vendor.findFirst({ where: { delete_status: false } });
    location = await prisma.locationMaster.findFirst({ where: { deleteStatus: false } });
    tray = await prisma.trayMaster.findFirst({
      where: { location_id: location.id, deleteStatus: false },
    });
    lens = await prisma.lensProductMaster.findFirst({ where: { deleteStatus: false } });
    category = await prisma.lensCategoryMaster.findFirst({ where: { deleteStatus: false } });
    type = await prisma.lensTypeMaster.findFirst({ where: { deleteStatus: false } });
  });

  it('finds queue SOs by PO number via top search and dedicated poNumber filter (including cancelled POs) and returns POs in FIFO/Alternate pick', async () => {
    const suffix = `${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const so = await prisma.saleOrder.create({
      data: {
        orderNo: `TEST-SO-PO-${suffix}`,
        customerId: customer.id,
        status: 'PO_CANCELLED',
        procurementType: 'RX',
        rightEye: true,
        leftEye: false,
        lens_id: lens.id,
        category_id: category?.id,
        Type_id: type?.id,
        rightSpherical: '-1.25',
        rightCylindrical: '-0.50',
        createdBy: user.id,
      },
    });

    const cancelledPo = await prisma.purchaseOrder.create({
      data: {
        poNumber: `PO-TEST-CANC-${suffix}`,
        vendorId: vendor.id,
        saleOrderId: so.id,
        orderType: 'Single',
        status: 'CANCELLED',
        lens_id: lens.id,
        category_id: category?.id,
        Type_id: type?.id,
        rightEye: true,
        quantity: 1,
        unitPrice: 100,
        subtotal: 100,
        totalValue: 100,
        createdBy: user.id,
      },
    });

    const receivedPo = await prisma.purchaseOrder.create({
      data: {
        poNumber: `PO-TEST-RCV-${suffix}`,
        vendorId: vendor.id,
        saleOrderId: so.id,
        orderType: 'Single',
        status: 'RECEIVED',
        receivedQty: 1,
        lens_id: lens.id,
        category_id: category?.id,
        Type_id: type?.id,
        rightEye: true,
        quantity: 1,
        unitPrice: 100,
        subtotal: 100,
        totalValue: 100,
        createdBy: user.id,
      },
    });

    try {
      // 1. Top search box finds SO by partial/lowercase PO number
      const bySearch = await saleOrderWorkflowService.getInventoryQueue({
        search: receivedPo.poNumber.toLowerCase(),
        procurementType: 'RX',
      });
      const hitSearch = bySearch.data.find((o) => o.id === so.id);
      expect(hitSearch).toBeDefined();
      expect(hitSearch.purchaseOrders.map((p) => p.poNumber)).toContain(receivedPo.poNumber);

      // 2. Dedicated poNumber filter finds cancelled PO as well
      const byCancelledPoFilter = await saleOrderWorkflowService.getInventoryQueue({
        poNumber: cancelledPo.poNumber,
        procurementType: 'RX',
      });
      expect(byCancelledPoFilter.data.some((o) => o.id === so.id)).toBe(true);

      // 3. Combining search (orderNo) + non-matching poNumber returns empty
      const mismatchCombo = await saleOrderWorkflowService.getInventoryQueue({
        search: so.orderNo,
        poNumber: `PO-DOES-NOT-EXIST-${suffix}`,
        procurementType: 'RX',
      });
      expect(mismatchCombo.data.some((o) => o.id === so.id)).toBe(false);

      // 4. FIFO and Alternate StockPick endpoints include purchaseOrders on saleOrder
      const fifoPick = await saleOrderService.getMatchingInventoryFIFO(so.id, {
        applySoftClaims: false,
      });
      expect(fifoPick.saleOrder.orderNo).toBe(so.orderNo);
      expect(fifoPick.saleOrder.purchaseOrders.map((p) => p.poNumber)).toEqual(
        expect.arrayContaining([receivedPo.poNumber, cancelledPo.poNumber])
      );

      const altPick = await saleOrderService.getAlternateMatchingInventory(so.id, {
        applySoftClaims: false,
      });
      expect(altPick.saleOrder.purchaseOrders.map((p) => p.poNumber)).toEqual(
        expect.arrayContaining([receivedPo.poNumber, cancelledPo.poNumber])
      );
    } finally {
      await prisma.purchaseOrder.deleteMany({
        where: { id: { in: [cancelledPo.id, receivedPo.id] } },
      });
      await prisma.saleOrder.delete({ where: { id: so.id } });
    }
  });

  it('also matches SO by reserved bulk PO inventoryItem when searching by PO number', async () => {
    const suffix = `${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    let so = null;
    let bulkPo = null;
    let reservedItem = null;

    try {
      so = await prisma.saleOrder.create({
        data: {
          orderNo: `TEST-SO-RES-${suffix}`,
          customerId: customer.id,
          status: 'DRAFT',
          procurementType: 'STOCK',
          rightEye: true,
          leftEye: true,
          lens_id: lens.id,
          category_id: category?.id,
          Type_id: type?.id,
          rightSpherical: '-2.00',
          rightCylindrical: '0.00',
          leftSpherical: '-2.50',
          leftCylindrical: '0.00',
          createdBy: user.id,
        },
      });

      bulkPo = await prisma.purchaseOrder.create({
        data: {
          poNumber: `PO-TEST-BLK-${suffix}`,
          vendorId: vendor.id,
          orderType: 'Bulk',
          status: 'RECEIVED',
          receivedQty: 1,
          lens_id: lens.id,
          category_id: category?.id,
          Type_id: type?.id,
          quantity: 1,
          unitPrice: 100,
          subtotal: 100,
          totalValue: 100,
          createdBy: user.id,
        },
      });

      reservedItem = await prisma.inventoryItem.create({
        data: {
          lens_id: lens.id,
          category_id: category?.id,
          Type_id: type?.id,
          location_id: location.id,
          tray_id: tray.id,
          purchaseOrderId: bulkPo.id,
          saleOrderId: so.id,
          issuedEye: 'RIGHT',
          quantity: 1,
          costPrice: 100,
          rightEye: true,
          leftEye: false,
          rightSpherical: '-2.00',
          rightCylindrical: '0.00',
          status: 'RESERVED',
          createdBy: user.id,
        },
      });

      const queueRes = await saleOrderWorkflowService.getInventoryQueue({
        poNumber: bulkPo.poNumber,
        procurementType: 'STOCK',
      });
      expect(queueRes.data.some((o) => o.id === so.id)).toBe(true);
    } finally {
      if (reservedItem) {
        await prisma.inventoryItem.delete({ where: { id: reservedItem.id } }).catch(() => {});
      }
      if (bulkPo) {
        await prisma.purchaseOrder.delete({ where: { id: bulkPo.id } }).catch(() => {});
      }
      if (so) {
        await prisma.saleOrder.delete({ where: { id: so.id } }).catch(() => {});
      }
    }
  });
});

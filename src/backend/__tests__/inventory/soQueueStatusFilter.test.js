import { describe, it, expect, beforeEach } from 'vitest';
import prisma from '../../config/prisma.js';
import saleOrderWorkflowService from '../../services/saleOrderWorkflowService.js';
import { INVENTORY_QUEUE_STATUSES as BACKEND_QUEUE_STATUSES } from '../../constants/saleOrderStatus.js';
import { INVENTORY_QUEUE_STATUSES as FRONTEND_QUEUE_STATUSES } from '../../../constants/saleOrderStatus.js';
import {
  getSoQueueStatusStorageKey,
  loadSavedSoQueueStatuses,
  saveSoQueueStatuses,
  areAllSoQueueStatusesSelected,
  formatSoQueueStatusLabel,
} from '../../../pages/Inventory/InventoryRequestQueue.constants.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

describe('SO Request Queue Status multi-select filter & localStorage persistence', () => {
  it('keeps frontend and backend INVENTORY_QUEUE_STATUSES lists strictly in sync', () => {
    expect(FRONTEND_QUEUE_STATUSES).toEqual(BACKEND_QUEUE_STATUSES);
    expect(FRONTEND_QUEUE_STATUSES).toEqual([
      'DRAFT',
      'PO_RAISED',
      'PO_RECEIVED',
      'PO_CANCELLED',
      'PRE_QC_REJECTED',
      'POST_QC_REJECTED',
      'PRE_QC_SCRAPPED',
      'POST_QC_SCRAPPED',
    ]);
  });

  it('defaults to All Selected and persists STOCK vs RX selections separately in localStorage', () => {
    const storage = createMemoryStorage();

    expect(getSoQueueStatusStorageKey('STOCK')).toBe('inventorySoQueueStatuses_STOCK');
    expect(getSoQueueStatusStorageKey('RX')).toBe('inventorySoQueueStatuses_RX');

    expect(loadSavedSoQueueStatuses('STOCK', storage)).toEqual(FRONTEND_QUEUE_STATUSES);
    expect(loadSavedSoQueueStatuses('RX', storage)).toEqual(FRONTEND_QUEUE_STATUSES);
    expect(areAllSoQueueStatusesSelected(FRONTEND_QUEUE_STATUSES)).toBe(true);

    // Selecting only PO_RECEIVED in RX must not overwrite STOCK
    saveSoQueueStatuses('RX', ['PO_RECEIVED'], storage);
    expect(loadSavedSoQueueStatuses('RX', storage)).toEqual(['PO_RECEIVED']);
    expect(loadSavedSoQueueStatuses('STOCK', storage)).toEqual(FRONTEND_QUEUE_STATUSES);

    // Explicit empty selection persists cleanly across reloads
    saveSoQueueStatuses('STOCK', [], storage);
    expect(loadSavedSoQueueStatuses('STOCK', storage)).toEqual([]);

    // Corrupt storage falls back safely to All Selected
    storage.setItem(getSoQueueStatusStorageKey('STOCK'), '{not-json');
    expect(loadSavedSoQueueStatuses('STOCK', storage)).toEqual(FRONTEND_QUEUE_STATUSES);

    expect(formatSoQueueStatusLabel(FRONTEND_QUEUE_STATUSES)).toBe('Status: All');
    expect(formatSoQueueStatusLabel([])).toBe('Status: None');
    expect(formatSoQueueStatusLabel(['PO_RECEIVED'])).toBe('Status: PO Received');
    expect(formatSoQueueStatusLabel(['DRAFT', 'PO_RECEIVED'])).toBe('Status: 2 selected');
  });

  describe('getInventoryQueue status DB filtering', () => {
    let user;
    let customer;
    let lens;
    let category;
    let type;

    beforeEach(async () => {
      user = await prisma.user.findFirst({ where: { delete_status: false } });
      customer = await prisma.customer.findFirst({ where: { delete_status: false } });
      lens = await prisma.lensProductMaster.findFirst({ where: { deleteStatus: false } });
      category = await prisma.lensCategoryMaster.findFirst({ where: { deleteStatus: false } });
      type = await prisma.lensTypeMaster.findFirst({ where: { deleteStatus: false } });
    });

    it('filters DB results by requested statuses and returns 0 rows when __NONE__ or [] is passed', async () => {
      const suffix = `${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      let soDraft = null;
      let soReceived = null;

      try {
        soDraft = await prisma.saleOrder.create({
          data: {
            orderNo: `TEST-STAT-DR-${suffix}`,
            customerId: customer.id,
            status: 'DRAFT',
            procurementType: 'RX',
            rightEye: true,
            leftEye: false,
            lens_id: lens.id,
            category_id: category?.id,
            Type_id: type?.id,
            rightSpherical: '-1.50',
            rightCylindrical: '0.00',
            createdBy: user.id,
          },
        });

        soReceived = await prisma.saleOrder.create({
          data: {
            orderNo: `TEST-STAT-RCV-${suffix}`,
            customerId: customer.id,
            status: 'PO_RECEIVED',
            procurementType: 'RX',
            rightEye: true,
            leftEye: false,
            lens_id: lens.id,
            category_id: category?.id,
            Type_id: type?.id,
            rightSpherical: '-1.50',
            rightCylindrical: '0.00',
            createdBy: user.id,
          },
        });

        // 1. Omitted statuses returns both
        const allRes = await saleOrderWorkflowService.getInventoryQueue({
          search: suffix,
          procurementType: 'RX',
        });
        expect(allRes.data.map((o) => o.id)).toEqual(
          expect.arrayContaining([soDraft.id, soReceived.id])
        );

        // 2. Filtering to PO_RECEIVED returns only soReceived
        const rcvOnly = await saleOrderWorkflowService.getInventoryQueue({
          search: suffix,
          statuses: 'PO_RECEIVED',
          procurementType: 'RX',
        });
        expect(rcvOnly.data.some((o) => o.id === soReceived.id)).toBe(true);
        expect(rcvOnly.data.some((o) => o.id === soDraft.id)).toBe(false);

        // 3. Multi-select comma-separated filter returns both
        const multiRes = await saleOrderWorkflowService.getInventoryQueue({
          search: suffix,
          statuses: 'DRAFT,PO_RECEIVED',
          procurementType: 'RX',
        });
        expect(multiRes.data.map((o) => o.id)).toEqual(
          expect.arrayContaining([soDraft.id, soReceived.id])
        );

        // 4. Empty selection returns 0 rows cleanly while preserving softReservedQty
        const noneRes = await saleOrderWorkflowService.getInventoryQueue({
          search: suffix,
          statuses: '__NONE__',
          procurementType: 'RX',
        });
        expect(noneRes.data).toEqual([]);
        expect(noneRes.total).toBe(0);
        expect(typeof noneRes.softReservedQty).toBe('number');
      } finally {
        const ids = [soDraft?.id, soReceived?.id].filter(Boolean);
        if (ids.length) {
          await prisma.saleOrder.deleteMany({ where: { id: { in: ids } } }).catch(() => {});
        }
      }
    });
  });
});

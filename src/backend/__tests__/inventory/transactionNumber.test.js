import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import request from 'supertest';
import prisma from '../../config/prisma.js';
import { InventoryService } from '../../services/inventory.service.js';
import { errorHandler } from '../../middleware/errorHandler.js';

const { authState } = vi.hoisted(() => ({ authState: { userId: 1 } }));

vi.mock('../../middleware/auth.js', () => ({
  authenticateToken: (req, _res, next) => {
    req.user = { id: authState.userId };
    next();
  },
}));

const { default: inventoryRoutes } = await import('../../routes/inventory.routes.js');

const service = new InventoryService();

class Rollback extends Error {
  constructor() {
    super('rollback');
    this.name = 'Rollback';
  }
}

function freezeLocalDate(frozen) {
  const RealDate = globalThis.Date;
  const frozenMs = frozen.getTime();
  class FrozenDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(frozenMs);
      else super(...args);
    }
  }
  FrozenDate.now = RealDate.now;
  FrozenDate.UTC = RealDate.UTC;
  FrozenDate.parse = RealDate.parse;
  globalThis.Date = FrozenDate;
  return () => {
    globalThis.Date = RealDate;
  };
}

async function withLocalDate(date, fn) {
  const restore = freezeLocalDate(date);
  try {
    return await fn();
  } finally {
    restore();
  }
}

function prefixFor(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `IT-${year}-${month}-`;
}

function formatNo(prefix, sequence) {
  return `${prefix}${String(sequence).padStart(3, '0')}`;
}

function suffixOf(transactionNo, prefix) {
  return Number(transactionNo.slice(prefix.length));
}

async function inRollback(fn) {
  try {
    await prisma.$transaction(async (tx) => {
      await fn(tx);
      throw new Rollback();
    }, { timeout: 20000 });
    throw new Error('transaction committed; rollback signal was swallowed');
  } catch (error) {
    if (error instanceof Rollback) return;
    if (error?.cause instanceof Rollback) return;
    throw error;
  }
}

async function seedNumber(db, { transactionNo, userId, lens, locationId, trayId = null }) {
  const item = await db.inventoryItem.create({
    data: {
      lens_id: lens.id,
      category_id: lens.category_id,
      Type_id: lens.type_id,
      location_id: locationId,
      tray_id: trayId,
      quantity: 1,
      costPrice: 1,
      status: 'AVAILABLE',
      rightEye: true,
      rightSpherical: '0.00',
      rightCylindrical: '0.00',
      createdBy: userId,
    },
  });
  const txn = await db.inventoryTransaction.create({
    data: {
      transactionNo,
      type: 'INWARD_DIRECT',
      status: 'OPEN',
      remainingQty: 1,
      inventoryItemId: item.id,
      quantity: 1,
      balanceAfter: 1,
      unitPrice: 1,
      totalValue: 1,
      toLocationId: locationId,
      toTrayId: trayId,
      createdBy: userId,
    },
  });
  return { item, txn };
}

async function cleanupPrefix(prefix) {
  const txns = await prisma.inventoryTransaction.findMany({
    where: { transactionNo: { startsWith: prefix } },
    select: { id: true, inventoryItemId: true, toTrayId: true },
  });
  const itemIds = [...new Set(txns.map((row) => row.inventoryItemId).filter(Boolean))];
  const trayIds = [...new Set(txns.map((row) => row.toTrayId).filter(Boolean))];
  if (txns.length) {
    await prisma.inventoryTransaction.deleteMany({
      where: { id: { in: txns.map((row) => row.id) } },
    });
  }
  if (itemIds.length) {
    const extraTrays = await prisma.inventoryItem.findMany({
      where: { id: { in: itemIds }, tray_id: { not: null } },
      select: { tray_id: true },
    });
    for (const row of extraTrays) {
      if (row.tray_id && !trayIds.includes(row.tray_id)) trayIds.push(row.tray_id);
    }
    await prisma.inventoryItem.deleteMany({ where: { id: { in: itemIds } } });
  }
  return trayIds;
}

async function cleanupTray(trayId) {
  if (!trayId) return;
  const items = await prisma.inventoryItem.findMany({
    where: { tray_id: trayId },
    select: { id: true },
  });
  const itemIds = items.map((row) => row.id);
  await prisma.inventoryTransaction.deleteMany({
    where: {
      OR: [
        { toTrayId: trayId },
        { fromTrayId: trayId },
        ...(itemIds.length ? [{ inventoryItemId: { in: itemIds } }] : []),
      ],
    },
  });
  if (itemIds.length) {
    await prisma.inventoryItem.deleteMany({ where: { id: { in: itemIds } } });
  }
  await prisma.inventoryStock.deleteMany({ where: { tray_id: trayId } });
  await prisma.trayMaster.deleteMany({ where: { id: trayId } });
}

let user;
let lens;
let location;
let app;

beforeAll(async () => {
  user = await prisma.user.findFirst({
    where: { delete_status: false },
    select: { id: true },
  });
  location = await prisma.locationMaster.findFirst({
    where: { deleteStatus: false, godownType: 'STOCK' },
    select: { id: true, godownType: true },
  });
  if (location) {
    lens = await prisma.lensProductMaster.findFirst({
      where: {
        deleteStatus: false,
        type: { name: { equals: 'STOCK', mode: 'insensitive' } },
      },
      select: { id: true, category_id: true, type_id: true },
    });
  }
  if (!user || !location || !lens) {
    throw new Error('Seed data required: a user, a STOCK location, and a STOCK lens product');
  }
  authState.userId = user.id;

  app = express();
  app.use(express.json());
  app.use('/api/inventory', inventoryRoutes);
  app.use(errorHandler);
}, 30000);

afterAll(async () => {
  await prisma.$disconnect();
});

describe('req-049 inventory transaction numbers', () => {
  it('TC-1 month ending at 999 yields 1000 then 1001', async () => {
    const when = new Date(2099, 0, 15, 12, 0, 0);
    const prefix = prefixFor(when);
    await withLocalDate(when, () => inRollback(async (tx) => {
      await seedNumber(tx, {
        transactionNo: formatNo(prefix, 999),
        userId: user.id,
        lens,
        locationId: location.id,
      });
      const first = await service.generateTransactionNumber(tx);
      expect(first).toBe(formatNo(prefix, 1000));
      await seedNumber(tx, {
        transactionNo: first,
        userId: user.id,
        lens,
        locationId: location.id,
      });
      const second = await service.generateTransactionNumber(tx);
      expect(second).toBe(formatNo(prefix, 1001));
    }));
  }, 30000);

  it('TC-2 numeric max wins when 999 and 1000 are both stored', async () => {
    const when = new Date(2099, 1, 15, 12, 0, 0);
    const prefix = prefixFor(when);
    await withLocalDate(when, () => inRollback(async (tx) => {
      for (const sequence of [998, 999, 1000]) {
        await seedNumber(tx, {
          transactionNo: formatNo(prefix, sequence),
          userId: user.id,
          lens,
          locationId: location.id,
        });
      }
      const next = await service.generateTransactionNumber(tx);
      expect(next).toBe(formatNo(prefix, 1001));
      expect(next).not.toBe(formatNo(prefix, 1000));
    }));
  }, 30000);

  it('TC-3 a second call on the same transaction sees the uncommitted row', async () => {
    const when = new Date(2099, 2, 15, 12, 0, 0);
    const prefix = prefixFor(when);
    await withLocalDate(when, () => inRollback(async (tx) => {
      const first = await service.generateTransactionNumber(tx);
      expect(first).toBe(formatNo(prefix, 1));
      await seedNumber(tx, {
        transactionNo: first,
        userId: user.id,
        lens,
        locationId: location.id,
      });

      const outside = await prisma.inventoryTransaction.findUnique({
        where: { transactionNo: first },
      });
      expect(outside).toBeNull();

      const inside = await tx.inventoryTransaction.findUnique({
        where: { transactionNo: first },
        select: { transactionNo: true },
      });
      expect(inside.transactionNo).toBe(first);

      const second = await service.generateTransactionNumber(tx);
      expect(second).toBe(formatNo(prefix, 2));
      expect(second).not.toBe(first);
    }));
  }, 30000);

  it('TC-4 concurrent creates persist distinct transaction numbers', async () => {
    const when = new Date(2099, 3, 15, 12, 0, 0);
    const prefix = prefixFor(when);
    const source = readFileSync(
      new URL('../../services/inventory.service.js', import.meta.url),
      'utf8'
    );
    const fnStart = source.indexOf('async generateTransactionNumber');
    const fnEnd = source.indexOf('async updateInventoryStock');
    const fnSource = source.slice(fnStart, fnEnd);
    expect(fnSource).toMatch(/pg_advisory_xact_lock/);
    expect(fnSource).not.toMatch(/orderBy:\s*\{\s*transactionNo:\s*['"]desc['"]/);

    const tray = await prisma.trayMaster.create({
      data: {
        name: 'REQ049-CONCURRENT',
        capacity: 100000,
        location_id: location.id,
        createdBy: user.id,
      },
    });

    try {
      await seedNumber(prisma, {
        transactionNo: formatNo(prefix, 999),
        userId: user.id,
        lens,
        locationId: location.id,
        trayId: tray.id,
      });
      await seedNumber(prisma, {
        transactionNo: formatNo(prefix, 1000),
        userId: user.id,
        lens,
        locationId: location.id,
        trayId: tray.id,
      });
      await prisma.inventoryStock.create({
        data: {
          lens_id: lens.id,
          category_id: lens.category_id,
          Type_id: lens.type_id,
          coating_id: null,
          location_id: location.id,
          tray_id: tray.id,
          totalStock: 0,
          availableStock: 0,
        },
      });

      const itemData = () => ({
        lens_id: lens.id,
        category_id: lens.category_id,
        Type_id: lens.type_id,
        location_id: location.id,
        tray_id: tray.id,
        quantity: 1,
        costPrice: 5,
        status: 'AVAILABLE',
        rightEye: true,
        rightSpherical: '1.00',
        rightCylindrical: '0.00',
        createdBy: user.id,
      });

      const created = await withLocalDate(when, () => Promise.all([
        service.createInventoryItem(itemData()),
        service.createInventoryItem(itemData()),
      ]));

      const numbers = created.map((row) => row.transaction.transactionNo);
      expect(new Set(numbers).size).toBe(2);
      expect(numbers.map((no) => suffixOf(no, prefix)).sort((a, b) => a - b)).toEqual([1001, 1002]);

      const stored = await prisma.inventoryTransaction.findMany({
        where: { transactionNo: { in: numbers } },
        select: { transactionNo: true },
      });
      expect(stored).toHaveLength(2);
    } finally {
      await cleanupTray(tray.id);
      await cleanupPrefix(prefix);
    }
  }, 30000);

  it('TC-5 issuing a new number does not rewrite stored transaction numbers', async () => {
    const when = new Date(2099, 4, 15, 12, 0, 0);
    const prefix = prefixFor(when);
    const before = await prisma.inventoryTransaction.findMany({
      select: { id: true, transactionNo: true },
      orderBy: { id: 'asc' },
    });

    await withLocalDate(when, () => inRollback(async (tx) => {
      const seededNo = formatNo(prefix, 999);
      const seeded = await seedNumber(tx, {
        transactionNo: seededNo,
        userId: user.id,
        lens,
        locationId: location.id,
      });
      const issued = await service.generateTransactionNumber(tx);
      expect(issued).toBe(formatNo(prefix, 1000));

      const reread = await tx.inventoryTransaction.findUnique({
        where: { id: seeded.txn.id },
        select: { transactionNo: true },
      });
      expect(reread.transactionNo).toBe(seededNo);

      const witnessId = before.at(-1)?.id;
      if (witnessId) {
        const witness = await tx.inventoryTransaction.findUnique({
          where: { id: witnessId },
          select: { transactionNo: true },
        });
        expect(witness.transactionNo).toBe(before.at(-1).transactionNo);
      }
    }));

    const after = await prisma.inventoryTransaction.findMany({
      select: { id: true, transactionNo: true },
      orderBy: { id: 'asc' },
    });
    expect(after).toEqual(before);
  }, 30000);

  it('TC-6 Initialize Stock saves every grid row at or past 999 on both routes', async () => {
    const when = new Date(2099, 5, 15, 12, 0, 0);
    const prefix = prefixFor(when);
    const tray = await prisma.trayMaster.create({
      data: {
        name: 'REQ049-INIT-STOCK',
        capacity: 100000,
        location_id: location.id,
        createdBy: user.id,
      },
    });

    const grid = (sphericalA, sphericalB) => ({
      location_id: location.id,
      lens_id: lens.id,
      category_id: lens.category_id,
      Type_id: lens.type_id,
      costPrice: 10,
      godownType: 'STOCK',
      rows: [
        {
          spherical: sphericalA,
          cylindrical: '0',
          add: null,
          eye: 'R',
          splits: [{ tray_id: tray.id, location_id: location.id, qty: 1 }],
        },
        {
          spherical: sphericalB,
          cylindrical: '0',
          add: null,
          eye: 'R',
          splits: [{ tray_id: tray.id, location_id: location.id, qty: 1 }],
        },
      ],
    });

    try {
      await seedNumber(prisma, {
        transactionNo: formatNo(prefix, 999),
        userId: user.id,
        lens,
        locationId: location.id,
        trayId: tray.id,
      });
      await seedNumber(prisma, {
        transactionNo: formatNo(prefix, 1000),
        userId: user.id,
        lens,
        locationId: location.id,
        trayId: tray.id,
      });

      const paths = ['/api/inventory/bulk-inward', '/api/inventory/items/bulk-grid'];
      const createdIds = [];
      await withLocalDate(when, async () => {
        for (const [index, path] of paths.entries()) {
          const response = await request(app)
            .post(path)
            .send(grid(String(index), String(index + 0.25)));
          expect(response.status, JSON.stringify(response.body)).toBe(201);
          expect(response.body.success).toBe(true);
          expect(response.body.data.createdCount).toBe(2);
          expect(response.body.data.inventoryItemIds).toHaveLength(2);
          createdIds.push(...response.body.data.inventoryItemIds);
        }
      });

      const txns = await prisma.inventoryTransaction.findMany({
        where: { inventoryItemId: { in: createdIds } },
        select: { transactionNo: true, inventoryItemId: true },
      });
      expect(txns).toHaveLength(4);
      const numbers = txns.map((row) => row.transactionNo);
      expect(new Set(numbers).size).toBe(4);
      expect(numbers.map((no) => suffixOf(no, prefix)).sort((a, b) => a - b)).toEqual([
        1001, 1002, 1003, 1004,
      ]);
      const bodyText = JSON.stringify(numbers);
      expect(bodyText).not.toMatch(/unique constraint/i);
    } finally {
      await cleanupTray(tray.id);
      await cleanupPrefix(prefix);
    }
  }, 30000);

  it('TC-7 a later save in the same month does not reuse an earlier number', async () => {
    const when = new Date(2099, 6, 15, 12, 0, 0);
    const prefix = prefixFor(when);
    const tray = await prisma.trayMaster.create({
      data: {
        name: 'REQ049-LATER-SAVE',
        capacity: 100000,
        location_id: location.id,
        createdBy: user.id,
      },
    });

    const oneRow = (spherical) => ({
      location_id: location.id,
      lens_id: lens.id,
      category_id: lens.category_id,
      Type_id: lens.type_id,
      costPrice: 10,
      godownType: 'STOCK',
      rows: [
        {
          spherical,
          cylindrical: '0',
          add: null,
          eye: 'R',
          splits: [{ tray_id: tray.id, location_id: location.id, qty: 1 }],
        },
      ],
    });

    try {
      await seedNumber(prisma, {
        transactionNo: formatNo(prefix, 999),
        userId: user.id,
        lens,
        locationId: location.id,
        trayId: tray.id,
      });

      let firstNo;
      let secondNo;
      await withLocalDate(when, async () => {
        const first = await request(app).post('/api/inventory/bulk-inward').send(oneRow('0.50'));
        expect(first.status, JSON.stringify(first.body)).toBe(201);
        const second = await request(app).post('/api/inventory/items/bulk-grid').send(oneRow('0.75'));
        expect(second.status, JSON.stringify(second.body)).toBe(201);

        const firstId = first.body.data.inventoryItemIds[0];
        const secondId = second.body.data.inventoryItemIds[0];
        const rows = await prisma.inventoryTransaction.findMany({
          where: { inventoryItemId: { in: [firstId, secondId] } },
          select: { inventoryItemId: true, transactionNo: true },
        });
        firstNo = rows.find((row) => row.inventoryItemId === firstId).transactionNo;
        secondNo = rows.find((row) => row.inventoryItemId === secondId).transactionNo;
      });

      expect(firstNo).toBe(formatNo(prefix, 1000));
      expect(secondNo).toBe(formatNo(prefix, 1001));
      expect(secondNo).not.toBe(firstNo);
    } finally {
      await cleanupTray(tray.id);
      await cleanupPrefix(prefix);
    }
  }, 30000);
});

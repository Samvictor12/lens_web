import path from 'path';
import prisma from '../config/prisma.js';
import { APIError } from '../middleware/errorHandler.js';
import { postTransaction } from './accountingService.js';
import { syncAfterPosting } from './ledgerYearBalance.js';
import { ensureExpenseCategoryLedger } from './expenseService.js';
import { SPOT_EXPENSE_UPLOADS_PREFIX } from '../middleware/upload.js';
import { localDayBounds, parseIsoDateOnly, todayLocalNoon, toLocalIsoDate } from '../utils/calendarDate.js';

const CASH_BANK_GROUPS = new Set(['GRP-CASH', 'GRP-BANK']);
const CASH_BANK_CODES = new Set(['AC-1001', 'AC-1002']);

const recordInclude = {
  category: { select: { id: true, name: true, ledger_id: true, expenseType: true } },
  expenseForLedger: {
    select: { id: true, ledgerCode: true, ledgerName: true, ledgerType: true },
  },
  paidThroughLedger: {
    select: { id: true, ledgerCode: true, ledgerName: true, ledgerType: true },
  },
};

function money(value) {
  if (value == null || value === '') return 0;
  const num = typeof value === 'object' && typeof value.toNumber === 'function'
    ? value.toNumber()
    : parseFloat(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100) / 100;
}

function parseRequiredId(value, label) {
  const id = parseInt(value, 10);
  if (!Number.isFinite(id) || id <= 0) {
    throw new APIError(`${label} is required`, 400, 'VALIDATION_ERROR');
  }
  return id;
}

function optionalId(value) {
  if (value == null || value === '') return null;
  const id = parseInt(value, 10);
  if (!Number.isFinite(id) || id <= 0) return null;
  return id;
}

function postingDateWhere(from, to) {
  const start = from ? parseIsoDateOnly(from) : null;
  const end = to ? parseIsoDateOnly(to) : null;
  if (!start && !end) return {};
  return {
    postingDate: {
      ...(start && { gte: localDayBounds(start).start }),
      ...(end && { lte: localDayBounds(end).end }),
    },
  };
}

function isNonPosting(ledger) {
  return !ledger
    || ledger.delete_status
    || ledger.active_status === false
    || ledger.isGroupLedger
    || ledger.allowsDirectPosting === false;
}

function isCashOrBank(ledger) {
  const groupCode = ledger.accountGroup?.groupCode;
  if (groupCode && CASH_BANK_GROUPS.has(groupCode)) return true;
  if (!ledger.accountGroupId && CASH_BANK_CODES.has(ledger.ledgerCode)) return true;
  return false;
}

async function generateSpotExpenseNumber(db) {
  const year = new Date().getFullYear();
  const prefix = `SPX-${year}-`;
  const last = await db.spotExpense.findFirst({
    where: { spotExpenseNumber: { startsWith: prefix } },
    orderBy: { spotExpenseNumber: 'desc' },
  });
  const next = last ? parseInt(last.spotExpenseNumber.split('-').pop(), 10) + 1 : 1;
  return `${prefix}${String(Number.isFinite(next) ? next : 1).padStart(4, '0')}`;
}

async function allocateTransactionNumbers(db, count) {
  const year = new Date().getFullYear();
  const prefix = `TXN-${year}-`;
  const last = await db.financialTransaction.findFirst({
    where: { transactionNumber: { startsWith: prefix } },
    orderBy: { transactionNumber: 'desc' },
  });
  let next = last ? parseInt(last.transactionNumber.split('-').pop(), 10) + 1 : 1;
  if (!Number.isFinite(next) || next < 1) next = 1;
  const numbers = [];
  for (let i = 0; i < count; i += 1) {
    numbers.push(`${prefix}${String(next).padStart(5, '0')}`);
    next += 1;
  }
  return numbers;
}

function storedAttachments(files) {
  return (files || []).map((file) => ({
    fileName: path.basename(file.originalname || 'attachment'),
    mimeType: file.mimetype || null,
    size: file.size ?? null,
    url: `${SPOT_EXPENSE_UPLOADS_PREFIX}/${file.filename}`,
  }));
}

function serializeJournal(txn) {
  return {
    id: txn.id,
    transactionNumber: txn.transactionNumber,
    transactionDate: txn.transactionDate,
    transactionType: txn.transactionType,
    referenceType: txn.referenceType,
    referenceId: txn.referenceId,
    referenceNumber: txn.referenceNumber,
    totalAmount: money(txn.totalAmount),
    entries: (txn.entries || []).map((entry) => ({
      ledgerId: entry.ledgerId,
      entryType: entry.entryType,
      amount: money(entry.amount),
      ledgerCode: entry.ledger?.ledgerCode ?? null,
      ledgerName: entry.ledger?.ledgerName ?? null,
      ledgerType: entry.ledger?.ledgerType ?? null,
    })),
  };
}

function serialize(row, journals = []) {
  const attachments = Array.isArray(row.attachments) ? row.attachments : [];
  const postingDate = row.postingDate ? new Date(row.postingDate) : null;
  return {
    id: row.id,
    spotExpenseNumber: row.spotExpenseNumber,
    amount: money(row.amount),
    notes: row.notes ?? null,
    postingDate: row.postingDate,
    postingDateKey: postingDate && !Number.isNaN(postingDate.getTime()) ? toLocalIsoDate(postingDate) : null,
    categoryId: row.categoryId,
    expenseForLedgerId: row.expenseForLedgerId,
    paidThroughLedgerId: row.paidThroughLedgerId,
    category: row.category
      ? {
          id: row.category.id,
          name: row.category.name,
          ledgerId: row.category.ledger_id ?? null,
          expenseType: row.category.expenseType ?? null,
        }
      : null,
    expenseForLedger: row.expenseForLedger
      ? {
          id: row.expenseForLedger.id,
          ledgerCode: row.expenseForLedger.ledgerCode,
          ledgerName: row.expenseForLedger.ledgerName,
          ledgerType: row.expenseForLedger.ledgerType,
        }
      : null,
    paidThroughLedger: row.paidThroughLedger
      ? {
          id: row.paidThroughLedger.id,
          ledgerCode: row.paidThroughLedger.ledgerCode,
          ledgerName: row.paidThroughLedger.ledgerName,
          ledgerType: row.paidThroughLedger.ledgerType,
        }
      : null,
    attachments: attachments.map((file) => ({
      fileName: file.fileName,
      mimeType: file.mimeType ?? null,
      size: file.size ?? null,
      url: file.url,
      previewUrl: file.url,
    })),
    journals: journals.map(serializeJournal),
  };
}

async function loadJournals(db, id) {
  return db.financialTransaction.findMany({
    where: { referenceType: 'SPOT_EXPENSE', referenceId: id },
    orderBy: { id: 'asc' },
    include: {
      entries: {
        orderBy: { id: 'asc' },
        include: {
          ledger: { select: { id: true, ledgerCode: true, ledgerName: true, ledgerType: true } },
        },
      },
    },
  });
}

export class SpotExpenseService {
  async list({ from, to, categoryId, expenseForLedgerId } = {}) {
    const category = optionalId(categoryId);
    const expenseFor = optionalId(expenseForLedgerId);
    const rows = await prisma.spotExpense.findMany({
      where: {
        delete_status: false,
        ...(category && { categoryId: category }),
        ...(expenseFor && { expenseForLedgerId: expenseFor }),
        ...postingDateWhere(from, to),
      },
      include: recordInclude,
      orderBy: [{ postingDate: 'desc' }, { id: 'desc' }],
    });
    return rows.map((row) => {
      const item = serialize(row);
      delete item.journals;
      return item;
    });
  }

  async getById(id) {
    const row = await prisma.spotExpense.findFirst({
      where: { id, delete_status: false },
      include: recordInclude,
    });
    if (!row) throw new APIError('Spot expense not found', 404, 'NOT_FOUND');
    const journals = await loadJournals(prisma, id);
    return serialize(row, journals);
  }

  async create(body, files, userId) {
    const amount = money(body?.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new APIError('Amount must be greater than zero', 400, 'VALIDATION_ERROR');
    }
    const categoryId = parseRequiredId(body?.categoryId, 'Category');
    const expenseForLedgerId = parseRequiredId(body?.expenseForLedgerId, 'Expense for');
    const paidThroughLedgerId = parseRequiredId(body?.paidThroughLedgerId, 'Paid through');
    const notesRaw = body?.notes == null ? '' : String(body.notes).trim();
    const notes = notesRaw ? notesRaw : null;
    const attachments = storedAttachments(files);

    return prisma.$transaction(async (tx) => {
      const category = await tx.expenseCategory.findFirst({
        where: { id: categoryId, delete_status: false },
        include: { ledger: true },
      });
      if (!category) throw new APIError('Expense category not found', 404, 'CATEGORY_NOT_FOUND');
      if (category.active_status === false) {
        throw new APIError('Expense category is not active', 400, 'CATEGORY_INACTIVE');
      }
      let categoryLedger = category.ledger;
      if (!category.ledger_id || !categoryLedger) {
        const ensuredId = await ensureExpenseCategoryLedger(tx, category, userId);
        categoryLedger = await tx.ledger.findUnique({ where: { id: ensuredId } });
      }
      if (isNonPosting(categoryLedger)) {
        throw new APIError('Expense category has no postable ledger', 400, 'CATEGORY_NOT_POSTABLE');
      }

      const expenseFor = await tx.ledger.findUnique({ where: { id: expenseForLedgerId } });
      if (!expenseFor || expenseFor.delete_status) {
        throw new APIError('Expense for ledger not found', 400, 'LEDGER_NOT_FOUND');
      }
      if (expenseFor.ledgerType !== 'LIABILITY') {
        throw new APIError('Expense for must be a liability ledger', 400, 'INVALID_LEDGER_TYPE');
      }
      if (isNonPosting(expenseFor)) {
        throw new APIError('Expense for ledger does not allow direct posting', 400, 'LEDGER_NOT_POSTABLE');
      }

      const paidThrough = await tx.ledger.findUnique({
        where: { id: paidThroughLedgerId },
        include: { accountGroup: { select: { groupCode: true } } },
      });
      if (!paidThrough || paidThrough.delete_status) {
        throw new APIError('Paid through ledger not found', 400, 'LEDGER_NOT_FOUND');
      }
      if (isNonPosting(paidThrough)) {
        throw new APIError('Paid through ledger does not allow direct posting', 400, 'LEDGER_NOT_POSTABLE');
      }
      if (!isCashOrBank(paidThrough)) {
        throw new APIError('Paid through must be a cash or bank ledger', 400, 'INVALID_PAID_THROUGH');
      }

      const postingDate = todayLocalNoon();
      const spotExpenseNumber = await generateSpotExpenseNumber(tx);
      const [movement1Number, movement2Number] = await allocateTransactionNumbers(tx, 2);
      const categoryLedgerId = categoryLedger.id;

      const created = await tx.spotExpense.create({
        data: {
          spotExpenseNumber,
          categoryId,
          amount,
          expenseForLedgerId,
          paidThroughLedgerId,
          notes,
          attachments: attachments.length ? attachments : null,
          postingDate,
          createdBy: userId,
        },
      });

      await postTransaction(tx, {
        transactionNumber: movement1Number,
        transactionType: 'JOURNAL',
        referenceType: 'SPOT_EXPENSE',
        referenceId: created.id,
        referenceNumber: spotExpenseNumber,
        description: `Spot expense ${spotExpenseNumber}: debit category, credit expense for`,
        transactionDate: postingDate,
        notes,
      }, [
        { ledgerId: categoryLedgerId, entryType: 'DEBIT', amount, description: `Debit category — ${category.name}` },
        { ledgerId: expenseForLedgerId, entryType: 'CREDIT', amount, description: `Credit expense for — ${expenseFor.ledgerName}` },
      ], userId);

      await postTransaction(tx, {
        transactionNumber: movement2Number,
        transactionType: 'JOURNAL',
        referenceType: 'SPOT_EXPENSE',
        referenceId: created.id,
        referenceNumber: spotExpenseNumber,
        description: `Spot expense ${spotExpenseNumber}: debit expense for, credit paid through`,
        transactionDate: postingDate,
        notes,
      }, [
        { ledgerId: expenseForLedgerId, entryType: 'DEBIT', amount, description: `Debit expense for — ${expenseFor.ledgerName}` },
        { ledgerId: paidThroughLedgerId, entryType: 'CREDIT', amount, description: `Credit paid through — ${paidThrough.ledgerName}` },
      ], userId);

      const full = await tx.spotExpense.findUnique({
        where: { id: created.id },
        include: recordInclude,
      });
      const journals = await loadJournals(tx, created.id);
      return serialize(full, journals);
    }, { timeout: 30000 });
  }
}

function signedBalance(ledgerType, currentBalance, entryType, amount) {
  const cur = parseFloat(currentBalance);
  const amt = parseFloat(amount);
  if (entryType === 'DEBIT') {
    return (ledgerType === 'ASSET' || ledgerType === 'EXPENSE') ? cur + amt : cur - amt;
  }
  return (ledgerType === 'LIABILITY' || ledgerType === 'INCOME' || ledgerType === 'EQUITY') ? cur + amt : cur - amt;
}

function oppositeEntry(entryType) {
  return entryType === 'DEBIT' ? 'CREDIT' : 'DEBIT';
}

/** Rewrite saved Spot Expense journals that used the reversed mark and pay sides. */
export async function realignSpotExpenseJournals() {
  return prisma.$transaction(async (tx) => {
    const spots = await tx.spotExpense.findMany({
      where: { delete_status: false },
      include: { category: { select: { name: true, ledger_id: true } } },
    });
    const cache = new Map();
    const loadLedger = async (id) => {
      if (!cache.has(id)) cache.set(id, await tx.ledger.findUnique({ where: { id } }));
      return cache.get(id);
    };
    const apply = async (ledgerId, entryType, amount) => {
      const ledger = await loadLedger(ledgerId);
      if (!ledger) return;
      ledger.currentBalance = signedBalance(ledger.ledgerType, ledger.currentBalance, entryType, amount);
      if (ledger.parentLedgerId) {
        const parent = await loadLedger(ledger.parentLedgerId);
        if (parent) {
          parent.currentBalance = signedBalance(parent.ledgerType, parent.currentBalance, entryType, amount);
        }
      }
    };

    let fixed = 0;
    for (const spot of spots) {
      const categoryLedgerId = spot.category?.ledger_id;
      if (!categoryLedgerId) continue;
      const txns = await tx.financialTransaction.findMany({
        where: { referenceType: 'SPOT_EXPENSE', referenceId: spot.id, isPosted: true },
        orderBy: { id: 'asc' },
        include: { entries: true },
      });
      if (txns.length !== 2) continue;
      const [mark, pay] = txns;
      const oldMark = mark.entries.some((e) => e.ledgerId === categoryLedgerId && e.entryType === 'CREDIT')
        && mark.entries.some((e) => e.ledgerId === spot.expenseForLedgerId && e.entryType === 'DEBIT');
      const oldPay = pay.entries.some((e) => e.ledgerId === spot.paidThroughLedgerId && e.entryType === 'CREDIT')
        && pay.entries.some((e) => e.ledgerId === categoryLedgerId && e.entryType === 'DEBIT');
      if (!oldMark || !oldPay) continue;

      for (const entry of [...mark.entries, ...pay.entries]) {
        await apply(entry.ledgerId, oppositeEntry(entry.entryType), entry.amount);
      }

      const amount = parseFloat(spot.amount);
      const categoryName = spot.category?.name || 'category';
      const expenseFor = await loadLedger(spot.expenseForLedgerId);
      const paidThrough = await loadLedger(spot.paidThroughLedgerId);
      const markCategory = mark.entries.find((e) => e.ledgerId === categoryLedgerId);
      const markLiability = mark.entries.find((e) => e.ledgerId === spot.expenseForLedgerId);
      const payAsset = pay.entries.find((e) => e.ledgerId === spot.paidThroughLedgerId);
      const payCategory = pay.entries.find((e) => e.ledgerId === categoryLedgerId);

      await tx.transactionEntry.update({
        where: { id: markCategory.id },
        data: { entryType: 'DEBIT', description: `Debit category — ${categoryName}` },
      });
      await tx.transactionEntry.update({
        where: { id: markLiability.id },
        data: { entryType: 'CREDIT', description: `Credit expense for — ${expenseFor?.ledgerName || ''}` },
      });
      await tx.financialTransaction.update({
        where: { id: mark.id },
        data: { description: `Spot expense ${spot.spotExpenseNumber}: debit category, credit expense for` },
      });
      await tx.transactionEntry.update({
        where: { id: payAsset.id },
        data: { entryType: 'CREDIT', description: `Credit paid through — ${paidThrough?.ledgerName || ''}` },
      });
      await tx.transactionEntry.update({
        where: { id: payCategory.id },
        data: {
          ledgerId: spot.expenseForLedgerId,
          entryType: 'DEBIT',
          description: `Debit expense for — ${expenseFor?.ledgerName || ''}`,
        },
      });
      await tx.financialTransaction.update({
        where: { id: pay.id },
        data: { description: `Spot expense ${spot.spotExpenseNumber}: debit expense for, credit paid through` },
      });

      await apply(categoryLedgerId, 'DEBIT', amount);
      await apply(spot.expenseForLedgerId, 'CREDIT', amount);
      await apply(spot.expenseForLedgerId, 'DEBIT', amount);
      await apply(spot.paidThroughLedgerId, 'CREDIT', amount);
      fixed += 1;
    }

    for (const ledger of cache.values()) {
      if (!ledger) continue;
      await tx.ledger.update({
        where: { id: ledger.id },
        data: { currentBalance: ledger.currentBalance },
      });
    }
    if (fixed) await syncAfterPosting(tx, new Date());
    return fixed;
  }, { timeout: 60000 });
}

export function absolutePreviewUrls(record, origin) {
  if (!record) return record;
  return {
    ...record,
    attachments: (record.attachments || []).map((file) => ({
      ...file,
      previewUrl: file.url
        ? (String(file.url).startsWith('http') ? file.url : `${origin}${file.url}`)
        : null,
    })),
  };
}

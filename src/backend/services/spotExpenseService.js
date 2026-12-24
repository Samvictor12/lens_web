import path from 'path';
import prisma from '../config/prisma.js';
import { APIError } from '../middleware/errorHandler.js';
import { postTransaction } from './accountingService.js';
import { syncAfterPosting } from './ledgerYearBalance.js';
import { ensureExpenseCategoryLedger, assertExpenseDateOnOrBeforeDue } from './expenseService.js';
import { SPOT_EXPENSE_UPLOADS_PREFIX } from '../middleware/upload.js';
import { localDayBounds, parseIsoDateOnly, toLocalIsoDate } from '../utils/calendarDate.js';

const CASH_BANK_GROUPS = new Set(['GRP-CASH', 'GRP-BANK']);
const CASH_BANK_CODES = new Set(['AC-1001', 'AC-1002']);
const PAYMENT_METHODS = new Set(['CASH', 'UPI', 'CARD', 'BANK_TRANSFER', 'CHECK']);

const recordInclude = {
  category: { select: { id: true, name: true, ledger_id: true, expenseType: true } },
  expenseForLedger: {
    select: { id: true, ledgerCode: true, ledgerName: true, ledgerType: true },
  },
  paidThroughLedger: {
    select: { id: true, ledgerCode: true, ledgerName: true, ledgerType: true },
  },
  expense: {
    include: {
      category: { select: { id: true, name: true, expenseType: true } },
      liabilityLedger: { select: { id: true, ledgerCode: true, ledgerName: true } },
    },
  },
  paymentVoucher: {
    include: {
      liabilityLedger: { select: { id: true, ledgerCode: true, ledgerName: true } },
      bankLedger: { select: { id: true, ledgerCode: true, ledgerName: true } },
      items: true,
    },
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

function optionalText(value) {
  if (value == null) return null;
  const text = String(value).trim();
  return text ? text : null;
}

function requiredText(value, label) {
  const text = optionalText(value);
  if (!text) throw new APIError(`${label} is required`, 400, 'VALIDATION_ERROR');
  return text;
}

function parseRequiredDate(value, label) {
  const parsed = parseIsoDateOnly(value) || (value ? new Date(value) : null);
  if (!parsed || Number.isNaN(parsed.getTime())) {
    throw new APIError(`${label} is required`, 400, 'VALIDATION_ERROR');
  }
  return parsed;
}

function parseOptionalDate(value) {
  if (value == null || String(value).trim() === '') return null;
  const parsed = parseIsoDateOnly(value) || new Date(value);
  if (!parsed || Number.isNaN(parsed.getTime())) {
    throw new APIError('Invalid date', 400, 'VALIDATION_ERROR');
  }
  return parsed;
}

function normalizePaymentMethod(method) {
  const aliases = {
    CHEQUE: 'CHECK',
    CHEQUEUE: 'CHECK',
    NEFT: 'BANK_TRANSFER',
    RTGS: 'BANK_TRANSFER',
    IMPS: 'BANK_TRANSFER',
  };
  const key = String(method || '').trim().toUpperCase();
  const resolved = aliases[key] || key;
  if (!PAYMENT_METHODS.has(resolved)) {
    throw new APIError('Payment Method is required', 400, 'VALIDATION_ERROR');
  }
  return resolved;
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

function isSpotDocumentNumber(value) {
  const number = String(value || '');
  return number.startsWith('SPE-') || number.startsWith('SPX-');
}

async function generateSpotExpenseNumber(db) {
  const year = new Date().getFullYear();
  const prefix = `SPE-${year}-`;
  const [lastSpot, lastExpense, lastVoucher] = await Promise.all([
    db.spotExpense.findFirst({
      where: { spotExpenseNumber: { startsWith: prefix } },
      orderBy: { spotExpenseNumber: 'desc' },
    }),
    db.expense.findFirst({
      where: { expenseNumber: { startsWith: prefix } },
      orderBy: { expenseNumber: 'desc' },
    }),
    db.indirectExpensePaymentVoucher.findFirst({
      where: { voucherNumber: { startsWith: prefix } },
      orderBy: { voucherNumber: 'desc' },
    }),
  ]);
  const suffixes = [lastSpot?.spotExpenseNumber, lastExpense?.expenseNumber, lastVoucher?.voucherNumber]
    .filter(Boolean)
    .map((value) => parseInt(String(value).split('-').pop(), 10))
    .filter((n) => Number.isFinite(n));
  const next = (suffixes.length ? Math.max(...suffixes) : 0) + 1;
  return `${prefix}${String(next).padStart(4, '0')}`;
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

function serializeExpense(expense, spot) {
  if (!expense && !spot) return null;
  const amount = money(expense?.amount ?? spot?.amount);
  const paidAmount = money(expense?.paidAmount ?? amount);
  return {
    id: expense?.id ?? null,
    expenseNumber: expense?.expenseNumber ?? spot?.spotExpenseNumber ?? null,
    categoryId: expense?.categoryId ?? spot?.categoryId ?? null,
    liabilityLedgerId: expense?.liabilityLedgerId ?? spot?.expenseForLedgerId ?? null,
    amount,
    paidAmount,
    outstanding: money(amount - paidAmount),
    vendorExpenseStatus: expense?.vendorExpenseStatus ?? 'PAID',
    expenseDate: expense?.expenseDate ?? spot?.postingDate ?? null,
    dueDate: expense?.dueDate ?? null,
    description: expense?.description ?? (spot?.notes || `Spot expense ${spot?.spotExpenseNumber || ''}`),
    referenceNo: expense?.referenceNo ?? null,
    notes: expense?.notes ?? spot?.notes ?? null,
    paymentMethod: expense?.paymentMethod ?? null,
    bankLedgerId: expense?.bankLedgerId ?? spot?.paidThroughLedgerId ?? null,
    category: expense?.category || spot?.category || null,
    liabilityLedger: expense?.liabilityLedger || spot?.expenseForLedger || null,
  };
}

function serializeVoucher(voucher, spot, expense) {
  if (!voucher && !spot) return null;
  const amount = money(voucher?.totalAmount ?? spot?.amount);
  return {
    id: voucher?.id ?? null,
    voucherNumber: voucher?.voucherNumber ?? spot?.spotExpenseNumber ?? null,
    liabilityLedgerId: voucher?.liabilityLedgerId ?? spot?.expenseForLedgerId ?? null,
    paymentDate: voucher?.paymentDate ?? spot?.postingDate ?? null,
    totalAmount: amount,
    paymentMethod: voucher?.paymentMethod ?? 'CASH',
    bankLedgerId: voucher?.bankLedgerId ?? spot?.paidThroughLedgerId ?? null,
    referenceNo: voucher?.referenceNo ?? null,
    notes: voucher?.notes ?? null,
    liabilityLedger: voucher?.liabilityLedger || spot?.expenseForLedger || null,
    bankLedger: voucher?.bankLedger || spot?.paidThroughLedger || null,
    items: voucher?.items?.length
      ? voucher.items.map((item) => ({
          id: item.id,
          expenseId: item.expenseId,
          allocatedAmount: money(item.allocatedAmount),
        }))
      : [{
          id: null,
          expenseId: expense?.id ?? null,
          allocatedAmount: amount,
        }],
  };
}

function serialize(row, journals = []) {
  const attachments = Array.isArray(row.attachments) ? row.attachments : [];
  const postingDate = row.postingDate ? new Date(row.postingDate) : null;
  const expense = serializeExpense(row.expense, row);
  const paymentVoucher = serializeVoucher(row.paymentVoucher, row, row.expense);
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
    expenseId: row.expenseId ?? expense?.id ?? null,
    paymentVoucherId: row.paymentVoucherId ?? paymentVoucher?.id ?? null,
    expenseDate: expense?.expenseDate ?? row.postingDate,
    paymentDate: paymentVoucher?.paymentDate ?? row.postingDate,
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
    expense,
    paymentVoucher,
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

function parsePairBody(body, { copySharedText = false } = {}) {
  const amount = money(body?.amount ?? body?.totalAmount ?? body?.paymentAmount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new APIError('Amount must be greater than zero', 400, 'VALIDATION_ERROR');
  }
  const paymentAmount = money(body?.paymentAmount ?? body?.totalAmount ?? amount);
  if (Math.abs(paymentAmount - amount) > 0.01) {
    throw new APIError('Payment amount must equal Amount', 400, 'VALIDATION_ERROR');
  }
  const categoryId = parseRequiredId(body?.categoryId, 'Category');
  const expenseForLedgerId = parseRequiredId(
    body?.expenseForLedgerId ?? body?.liabilityLedgerId,
    'Expense for'
  );
  const paidThroughLedgerId = parseRequiredId(
    body?.paidThroughLedgerId ?? body?.bankLedgerId ?? body?.paymentAccountId,
    'Payment Account'
  );
  const description = requiredText(body?.description, 'Description');
  const billDate = parseRequiredDate(body?.expenseDate ?? body?.billDate, 'Bill date');
  const dueDate = parseOptionalDate(body?.dueDate);
  assertExpenseDateOnOrBeforeDue(billDate, dueDate);
  const paymentDate = parseRequiredDate(body?.paymentDate, 'Payment Date');
  const paymentMethod = normalizePaymentMethod(body?.paymentMethod);
  return {
    amount,
    categoryId,
    expenseForLedgerId,
    paidThroughLedgerId,
    description,
    billDate,
    dueDate,
    paymentDate,
    paymentMethod,
    referenceNo: optionalText(body?.referenceNo),
    notes: optionalText(body?.notes),
    paymentReferenceNo: copySharedText
      ? optionalText(body?.referenceNo)
      : optionalText(body?.paymentReferenceNo ?? body?.paymentReferenceNumber),
    paymentNotes: copySharedText
      ? optionalText(body?.notes)
      : optionalText(body?.paymentNotes),
  };
}

function hasBodyValue(value) {
  return value != null && String(value).trim() !== '';
}

function mergePairBodyFromExisting(existing, body) {
  const expense = existing.expense || {};
  const voucher = existing.paymentVoucher || {};
  const expenseSide = hasBodyValue(body?.description) || hasBodyValue(body?.expenseDate) || hasBodyValue(body?.billDate) || hasBodyValue(body?.categoryId);
  const paymentSide = hasBodyValue(body?.paymentDate) || hasBodyValue(body?.paymentMethod) || hasBodyValue(body?.bankLedgerId) || hasBodyValue(body?.paidThroughLedgerId);
  return {
    amount: hasBodyValue(body?.amount) || hasBodyValue(body?.totalAmount) || hasBodyValue(body?.paymentAmount)
      ? (body.amount ?? body.totalAmount ?? body.paymentAmount)
      : existing.amount,
    categoryId: hasBodyValue(body?.categoryId) ? body.categoryId : (expense.categoryId ?? existing.categoryId),
    expenseForLedgerId: hasBodyValue(body?.expenseForLedgerId) || hasBodyValue(body?.liabilityLedgerId)
      ? (body.expenseForLedgerId ?? body.liabilityLedgerId)
      : existing.expenseForLedgerId,
    paidThroughLedgerId: hasBodyValue(body?.paidThroughLedgerId) || hasBodyValue(body?.bankLedgerId)
      ? (body.paidThroughLedgerId ?? body.bankLedgerId)
      : existing.paidThroughLedgerId,
    description: hasBodyValue(body?.description) ? body.description : (expense.description || existing.notes || `Spot expense ${existing.spotExpenseNumber}`),
    expenseDate: hasBodyValue(body?.expenseDate) || hasBodyValue(body?.billDate)
      ? (body.expenseDate ?? body.billDate)
      : (expense.expenseDate || existing.postingDate),
    dueDate: body?.dueDate !== undefined ? body.dueDate : expense.dueDate,
    paymentDate: hasBodyValue(body?.paymentDate) ? body.paymentDate : (voucher.paymentDate || existing.postingDate),
    paymentMethod: hasBodyValue(body?.paymentMethod) ? body.paymentMethod : (voucher.paymentMethod || 'CASH'),
    referenceNo: expenseSide || body?.referenceNo !== undefined
      ? (body.referenceNo ?? expense.referenceNo)
      : expense.referenceNo,
    notes: expenseSide || (!paymentSide && body?.notes !== undefined)
      ? (body.notes ?? expense.notes ?? existing.notes)
      : (expense.notes ?? existing.notes),
    paymentReferenceNo: paymentSide
      ? (body.paymentReferenceNo ?? body.referenceNo ?? voucher.referenceNo)
      : (body?.paymentReferenceNo !== undefined ? body.paymentReferenceNo : voucher.referenceNo),
    paymentNotes: paymentSide
      ? (body.paymentNotes ?? (paymentSide && !expenseSide ? body.notes : undefined) ?? voucher.notes)
      : (body?.paymentNotes !== undefined ? body.paymentNotes : voucher.notes),
  };
}

function sameCalendarDay(a, b) {
  const left = a ? new Date(a) : null;
  const right = b ? new Date(b) : null;
  if (!left || !right || Number.isNaN(left.getTime()) || Number.isNaN(right.getTime())) return false;
  return left.getFullYear() === right.getFullYear()
    && left.getMonth() === right.getMonth()
    && left.getDate() === right.getDate();
}

async function assertSpotJournalsEditable(tx, spotId) {
  const txns = await tx.financialTransaction.findMany({
    where: { referenceType: 'SPOT_EXPENSE', referenceId: spotId, isPosted: true },
  });
  if (txns.some((txn) => txn.isReconciled)) {
    throw new APIError('A connected ledger transaction is reconciled and cannot be edited', 400, 'BANK_RECONCILED');
  }
}

async function resolvePairLedgers(tx, parsed, userId) {
  const category = await tx.expenseCategory.findFirst({
    where: { id: parsed.categoryId, delete_status: false },
    include: { ledger: true },
  });
  if (!category) throw new APIError('Expense category not found', 404, 'CATEGORY_NOT_FOUND');
  if (category.active_status === false) {
    throw new APIError('Expense category is not active', 400, 'CATEGORY_INACTIVE');
  }
  if (category.expenseType && category.expenseType !== 'INDIRECT') {
    throw new APIError('Category must be an indirect expense category', 400, 'INVALID_CATEGORY');
  }
  let categoryLedger = category.ledger;
  if (!category.ledger_id || !categoryLedger) {
    const ensuredId = await ensureExpenseCategoryLedger(tx, category, userId);
    categoryLedger = await tx.ledger.findUnique({ where: { id: ensuredId } });
  }
  if (isNonPosting(categoryLedger)) {
    throw new APIError('Expense category has no postable ledger', 400, 'CATEGORY_NOT_POSTABLE');
  }

  const expenseFor = await tx.ledger.findUnique({ where: { id: parsed.expenseForLedgerId } });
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
    where: { id: parsed.paidThroughLedgerId },
    include: { accountGroup: { select: { groupCode: true } } },
  });
  if (!paidThrough || paidThrough.delete_status) {
    throw new APIError('Payment Account ledger not found', 400, 'LEDGER_NOT_FOUND');
  }
  if (isNonPosting(paidThrough)) {
    throw new APIError('Payment Account ledger does not allow direct posting', 400, 'LEDGER_NOT_POSTABLE');
  }
  if (!isCashOrBank(paidThrough)) {
    throw new APIError('Payment Account must be a cash or bank ledger', 400, 'INVALID_PAID_THROUGH');
  }

  return { category, categoryLedger, expenseFor, paidThrough };
}

async function postSpotJournals(tx, {
  spotId,
  spotExpenseNumber,
  amount,
  category,
  categoryLedgerId,
  expenseFor,
  paidThrough,
  billDate,
  paymentDate,
  notes,
  userId,
}) {
  const [movement1Number, movement2Number] = await allocateTransactionNumbers(tx, 2);
  await postTransaction(tx, {
    transactionNumber: movement1Number,
    transactionType: 'JOURNAL',
    referenceType: 'SPOT_EXPENSE',
    referenceId: spotId,
    referenceNumber: spotExpenseNumber,
    description: `Spot expense ${spotExpenseNumber}: debit category, credit expense for`,
    transactionDate: billDate,
    notes,
  }, [
    { ledgerId: categoryLedgerId, entryType: 'DEBIT', amount, description: `Debit category — ${category.name}` },
    { ledgerId: expenseFor.id, entryType: 'CREDIT', amount, description: `Credit expense for — ${expenseFor.ledgerName}` },
  ], userId);

  await postTransaction(tx, {
    transactionNumber: movement2Number,
    transactionType: 'JOURNAL',
    referenceType: 'SPOT_EXPENSE',
    referenceId: spotId,
    referenceNumber: spotExpenseNumber,
    description: `Spot expense ${spotExpenseNumber}: debit expense for, credit paid through`,
    transactionDate: paymentDate,
    notes,
  }, [
    { ledgerId: expenseFor.id, entryType: 'DEBIT', amount, description: `Debit expense for — ${expenseFor.ledgerName}` },
    { ledgerId: paidThrough.id, entryType: 'CREDIT', amount, description: `Credit paid through — ${paidThrough.ledgerName}` },
  ], userId);
}

async function reverseActiveSpotJournals(tx, spotId, userId, note) {
  const txns = await tx.financialTransaction.findMany({
    where: { referenceType: 'SPOT_EXPENSE', referenceId: spotId, isPosted: true },
    orderBy: { id: 'asc' },
  });
  const reversedNumbers = new Set();
  for (const txn of txns) {
    const match = String(txn.description || '').match(/^REVERSAL of (\S+)/);
    if (match) reversedNumbers.add(match[1]);
  }
  for (const txn of txns) {
    if (String(txn.description || '').startsWith('REVERSAL of ')) continue;
    if (reversedNumbers.has(txn.transactionNumber)) continue;
    const original = await tx.financialTransaction.findUnique({
      where: { id: txn.id },
      include: { entries: true },
    });
    if (!original) continue;
    const [txnNumber] = await allocateTransactionNumbers(tx, 1);
    await postTransaction(tx, {
      transactionNumber: txnNumber,
      transactionType: original.transactionType,
      referenceType: original.referenceType,
      referenceId: original.referenceId,
      referenceNumber: original.referenceNumber,
      description: `REVERSAL of ${original.transactionNumber} — ${note || ''}`,
      transactionDate: original.transactionDate,
    }, original.entries.map((entry) => ({
      ledgerId: entry.ledgerId,
      entryType: entry.entryType === 'DEBIT' ? 'CREDIT' : 'DEBIT',
      amount: parseFloat(entry.amount),
      description: `Reversal: ${entry.description || ''}`,
    })), userId);
  }
}

async function createPairRows(tx, {
  number,
  parsed,
  userId,
  attachments,
}) {
  const expense = await tx.expense.create({
    data: {
      expenseNumber: number,
      categoryId: parsed.categoryId,
      liabilityLedgerId: parsed.expenseForLedgerId,
      vendorId: null,
      amount: parsed.amount,
      paidAmount: parsed.amount,
      vendorExpenseStatus: 'PAID',
      paymentMethod: parsed.paymentMethod,
      bankLedgerId: parsed.paidThroughLedgerId,
      expenseDate: parsed.billDate,
      dueDate: parsed.dueDate,
      description: parsed.description,
      referenceNo: parsed.referenceNo,
      notes: parsed.notes,
      createdBy: userId,
    },
  });

  const voucher = await tx.indirectExpensePaymentVoucher.create({
    data: {
      voucherNumber: number,
      liabilityLedgerId: parsed.expenseForLedgerId,
      paymentDate: parsed.paymentDate,
      totalAmount: parsed.amount,
      paymentMethod: parsed.paymentMethod,
      bankLedgerId: parsed.paidThroughLedgerId,
      referenceNo: parsed.referenceNo,
      notes: parsed.notes,
      createdBy: userId,
      items: {
        create: [{ expenseId: expense.id, allocatedAmount: parsed.amount }],
      },
    },
  });

  return { expense, voucher, attachments };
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
    const parsed = parsePairBody(body, { copySharedText: true });
    const attachments = storedAttachments(files);

    return prisma.$transaction(async (tx) => {
      const ledgers = await resolvePairLedgers(tx, parsed, userId);
      const spotExpenseNumber = await generateSpotExpenseNumber(tx);
      const { expense, voucher } = await createPairRows(tx, {
        number: spotExpenseNumber,
        parsed,
        userId,
        attachments,
      });

      const created = await tx.spotExpense.create({
        data: {
          spotExpenseNumber,
          categoryId: parsed.categoryId,
          amount: parsed.amount,
          expenseForLedgerId: parsed.expenseForLedgerId,
          paidThroughLedgerId: parsed.paidThroughLedgerId,
          notes: parsed.notes,
          attachments: attachments.length ? attachments : null,
          postingDate: parsed.billDate,
          expenseId: expense.id,
          paymentVoucherId: voucher.id,
          createdBy: userId,
        },
      });

      await postSpotJournals(tx, {
        spotId: created.id,
        spotExpenseNumber,
        amount: parsed.amount,
        category: ledgers.category,
        categoryLedgerId: ledgers.categoryLedger.id,
        expenseFor: ledgers.expenseFor,
        paidThrough: ledgers.paidThrough,
        billDate: parsed.billDate,
        paymentDate: parsed.paymentDate,
        notes: parsed.notes,
        userId,
      });

      const full = await tx.spotExpense.findUnique({
        where: { id: created.id },
        include: recordInclude,
      });
      const journals = await loadJournals(tx, created.id);
      return serialize(full, journals);
    }, { timeout: 30000 });
  }

  async update(id, body, files, userId) {
    const newAttachments = storedAttachments(files);

    return prisma.$transaction(async (tx) => {
      const existing = await tx.spotExpense.findFirst({
        where: { id, delete_status: false },
        include: recordInclude,
      });
      if (!existing) throw new APIError('Spot expense not found', 404, 'NOT_FOUND');

      if (!existing.expenseId || !existing.paymentVoucherId) {
        await backfillOneSpotExpense(tx, existing, userId);
      }

      const current = await tx.spotExpense.findFirst({
        where: { id, delete_status: false },
        include: recordInclude,
      });
      await assertSpotJournalsEditable(tx, id);

      const parsed = parsePairBody(mergePairBodyFromExisting(current, body));
      const ledgers = await resolvePairLedgers(tx, parsed, userId);
      const priorAttachments = Array.isArray(current.attachments) ? current.attachments : [];
      const attachments = [...priorAttachments, ...newAttachments];
      const ledgerChanged = money(current.amount) !== parsed.amount
        || current.categoryId !== parsed.categoryId
        || current.expenseForLedgerId !== parsed.expenseForLedgerId
        || current.paidThroughLedgerId !== parsed.paidThroughLedgerId
        || !sameCalendarDay(current.expense?.expenseDate || current.postingDate, parsed.billDate)
        || !sameCalendarDay(current.paymentVoucher?.paymentDate || current.postingDate, parsed.paymentDate);

      await tx.indirectExpensePaymentVoucher.update({
        where: { id: current.paymentVoucherId },
        data: {
          liabilityLedgerId: parsed.expenseForLedgerId,
          paymentDate: parsed.paymentDate,
          totalAmount: parsed.amount,
          paymentMethod: parsed.paymentMethod,
          bankLedgerId: parsed.paidThroughLedgerId,
          referenceNo: parsed.paymentReferenceNo,
          notes: parsed.paymentNotes,
          updatedBy: userId,
        },
      });

      await tx.indirectExpensePaymentVoucherItem.updateMany({
        where: { voucherId: current.paymentVoucherId, expenseId: current.expenseId },
        data: { allocatedAmount: parsed.amount },
      });

      await tx.expense.update({
        where: { id: current.expenseId },
        data: {
          categoryId: parsed.categoryId,
          liabilityLedgerId: parsed.expenseForLedgerId,
          amount: parsed.amount,
          paidAmount: parsed.amount,
          vendorExpenseStatus: 'PAID',
          paymentMethod: parsed.paymentMethod,
          bankLedgerId: parsed.paidThroughLedgerId,
          expenseDate: parsed.billDate,
          dueDate: parsed.dueDate,
          description: parsed.description,
          referenceNo: parsed.referenceNo,
          notes: parsed.notes,
          updatedBy: userId,
        },
      });

      await tx.spotExpense.update({
        where: { id },
        data: {
          categoryId: parsed.categoryId,
          amount: parsed.amount,
          expenseForLedgerId: parsed.expenseForLedgerId,
          paidThroughLedgerId: parsed.paidThroughLedgerId,
          notes: parsed.notes,
          attachments: attachments.length ? attachments : null,
          postingDate: parsed.billDate,
          updatedBy: userId,
        },
      });

      if (ledgerChanged) {
        await reverseActiveSpotJournals(tx, id, userId, `Spot expense ${current.spotExpenseNumber} edit`);
        await postSpotJournals(tx, {
          spotId: id,
          spotExpenseNumber: current.spotExpenseNumber,
          amount: parsed.amount,
          category: ledgers.category,
          categoryLedgerId: ledgers.categoryLedger.id,
          expenseFor: ledgers.expenseFor,
          paidThrough: ledgers.paidThrough,
          billDate: parsed.billDate,
          paymentDate: parsed.paymentDate,
          notes: parsed.notes,
          userId,
        });
      }

      const full = await tx.spotExpense.findUnique({
        where: { id },
        include: recordInclude,
      });
      const journals = await loadJournals(tx, id);
      return serialize(full, journals);
    }, { timeout: 30000 });
  }
}

async function defaultPaymentMethod(tx, paidThroughLedgerId) {
  const ledger = await tx.ledger.findUnique({
    where: { id: paidThroughLedgerId },
    include: { accountGroup: { select: { groupCode: true } } },
  });
  if (ledger?.accountGroup?.groupCode === 'GRP-CASH' || ledger?.ledgerCode === 'AC-1001') return 'CASH';
  return 'BANK_TRANSFER';
}

async function backfillOneSpotExpense(tx, spot, userId) {
  if (spot.expenseId && spot.paymentVoucherId) return spot;
  const number = spot.spotExpenseNumber;
  const amount = money(spot.amount);
  const actor = userId || spot.createdBy;
  const paymentMethod = await defaultPaymentMethod(tx, spot.paidThroughLedgerId);
  const description = optionalText(spot.notes) || `Spot expense ${number}`;

  let expenseId = spot.expenseId;
  if (!expenseId) {
    const existingExpense = await tx.expense.findUnique({ where: { expenseNumber: number } });
    if (existingExpense) {
      expenseId = existingExpense.id;
    } else {
      const expense = await tx.expense.create({
        data: {
          expenseNumber: number,
          categoryId: spot.categoryId,
          liabilityLedgerId: spot.expenseForLedgerId,
          vendorId: null,
          amount,
          paidAmount: amount,
          vendorExpenseStatus: 'PAID',
          paymentMethod,
          bankLedgerId: spot.paidThroughLedgerId,
          expenseDate: spot.postingDate,
          dueDate: spot.postingDate,
          description,
          notes: spot.notes,
          createdBy: actor,
        },
      });
      expenseId = expense.id;
    }
  }

  let paymentVoucherId = spot.paymentVoucherId;
  if (!paymentVoucherId) {
    const existingVoucher = await tx.indirectExpensePaymentVoucher.findUnique({
      where: { voucherNumber: number },
    });
    if (existingVoucher) {
      paymentVoucherId = existingVoucher.id;
    } else {
      const voucher = await tx.indirectExpensePaymentVoucher.create({
        data: {
          voucherNumber: number,
          liabilityLedgerId: spot.expenseForLedgerId,
          paymentDate: spot.postingDate,
          totalAmount: amount,
          paymentMethod,
          bankLedgerId: spot.paidThroughLedgerId,
          notes: spot.notes,
          createdBy: actor,
          items: {
            create: [{ expenseId, allocatedAmount: amount }],
          },
        },
      });
      paymentVoucherId = voucher.id;
    }
  }

  return tx.spotExpense.update({
    where: { id: spot.id },
    data: { expenseId, paymentVoucherId },
  });
}

/** Create Expense + voucher for legacy SPX rows. Does not post or reverse journals. */
export async function backfillLegacySpotExpensePairs() {
  const spots = await prisma.spotExpense.findMany({
    where: {
      delete_status: false,
      OR: [{ expenseId: null }, { paymentVoucherId: null }],
    },
  });
  let filled = 0;
  for (const spot of spots) {
    await prisma.$transaction(async (tx) => {
      await backfillOneSpotExpense(tx, spot, spot.createdBy);
    });
    filled += 1;
  }
  return filled;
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

export { isSpotDocumentNumber };

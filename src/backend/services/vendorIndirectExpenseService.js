import prisma from '../config/prisma.js';
import { APIError } from '../middleware/errorHandler.js';
import {
  generateExpenseNumber,
  generateIndirectExpensePaymentVoucherNumber,
  postIndirectExpenseAccrual,
  postIndirectExpensePayment,
  postReversingTransaction,
} from './accountingService.js';
import { ensureExpenseCategoryLedger, assertExpenseDateOnOrBeforeDue } from './expenseService.js';
import { distributePayment } from '../utils/paymentAllocation.js';

function round2(n) {
  return Math.round(parseFloat(n || 0) * 100) / 100;
}

/** Map UI aliases to Prisma PaymentMethod enum. */
function normalizePaymentMethod(method) {
  const aliases = {
    CHEQUE: 'CHECK',
    CHEQUEUE: 'CHECK',
    NEFT: 'BANK_TRANSFER',
    RTGS: 'BANK_TRANSFER',
    IMPS: 'BANK_TRANSFER',
  };
  const key = String(method || '').trim().toUpperCase();
  return aliases[key] || key;
}

const markedExpenseWhere = {
  delete_status: false,
  liabilityLedgerId: { not: null },
  vendorExpenseStatus: { not: null },
  vendorId: null,
  spotExpense: null,
  expenseNumber: { startsWith: 'EXP-' },
};

const iepvWhere = {
  delete_status: false,
  cancelledStatus: false,
  spotExpense: null,
  voucherNumber: { startsWith: 'IEPV-' },
};

function statusFromPaid(amount, paidAmount) {
  const total = round2(amount);
  const paid = round2(paidAmount);
  if (paid <= 0.01) return 'MARKED';
  if (paid >= total - 0.01) return 'PAID';
  return 'PARTIALLY_PAID';
}

async function findActiveManualTxns(db, referenceId, referenceNumber) {
  const txns = await db.financialTransaction.findMany({
    where: {
      referenceType: 'MANUAL',
      referenceId,
      referenceNumber,
      isPosted: true,
    },
    orderBy: { id: 'asc' },
  });
  const reversedNumbers = new Set();
  for (const txn of txns) {
    const match = String(txn.description || '').match(/^REVERSAL of (\S+)/);
    if (match) reversedNumbers.add(match[1]);
  }
  return txns.filter((txn) =>
    !String(txn.description || '').startsWith('REVERSAL of ')
    && !reversedNumbers.has(txn.transactionNumber)
  );
}

async function assertManualTxnsEditable(db, referenceId, referenceNumber) {
  const active = await findActiveManualTxns(db, referenceId, referenceNumber);
  if (active.some((txn) => txn.isReconciled)) {
    throw new APIError('A connected ledger transaction is reconciled and cannot be edited', 400, 'BANK_RECONCILED');
  }
  return active;
}

async function reverseActiveManualTxns(tx, referenceId, referenceNumber, userId, note) {
  const active = await findActiveManualTxns(tx, referenceId, referenceNumber);
  for (const txn of active) {
    await postReversingTransaction(tx, txn.id, userId, note);
  }
}

function serializeMarkedExpense(expense) {
  return {
    ...expense,
    amount: round2(expense.amount),
    paidAmount: round2(expense.paidAmount),
    outstanding: round2(parseFloat(expense.amount) - parseFloat(expense.paidAmount)),
  };
}

function isTruthyFlag(value) {
  return value === true || value === 'true' || value === 1 || value === '1';
}

function isPaidOrPartial(expense) {
  const status = expense?.vendorExpenseStatus;
  return status === 'PAID' || status === 'PARTIALLY_PAID' || round2(expense?.paidAmount) > 0.01;
}

async function loadLinkedPayments(db, expenseId, paidAmount) {
  if (round2(paidAmount) <= 0.01) return [];
  const vouchers = await db.indirectExpensePaymentVoucher.findMany({
    where: {
      ...iepvWhere,
      items: { some: { expenseId } },
    },
    select: { id: true, voucherNumber: true },
    orderBy: [{ paymentDate: 'desc' }, { id: 'desc' }],
  });
  return vouchers.map((voucher) => ({ id: voucher.id, voucherNumber: voucher.voucherNumber }));
}

function serializeIepv(voucher) {
  return {
    id: voucher.id,
    voucherNumber: voucher.voucherNumber,
    liabilityLedgerId: voucher.liabilityLedgerId,
    paymentDate: voucher.paymentDate,
    totalAmount: round2(voucher.totalAmount),
    paymentMethod: voucher.paymentMethod,
    bankLedgerId: voucher.bankLedgerId,
    referenceNo: voucher.referenceNo,
    notes: voucher.notes,
    liabilityLedger: voucher.liabilityLedger || null,
    bankLedger: voucher.bankLedger || null,
    items: (voucher.items || []).map((item) => ({
      id: item.id,
      expenseId: item.expenseId,
      allocatedAmount: round2(item.allocatedAmount),
      expense: item.expense
        ? {
            id: item.expense.id,
            expenseNumber: item.expense.expenseNumber,
            description: item.expense.description,
            amount: round2(item.expense.amount),
            paidAmount: round2(item.expense.paidAmount),
            dueDate: item.expense.dueDate,
          }
        : null,
    })),
  };
}

export class VendorIndirectExpenseService {
  async list({ liabilityLedgerId, categoryId, status, from, to, page = 1, limit = 100 } = {}) {
    const where = {
      delete_status: false,
      liabilityLedgerId: { not: null },
      vendorExpenseStatus: { not: null },
      spotExpense: null,
      NOT: {
        OR: [
          { expenseNumber: { startsWith: 'SPE-' } },
          { expenseNumber: { startsWith: 'SPX-' } },
        ],
      },
      ...(liabilityLedgerId && { liabilityLedgerId: parseInt(liabilityLedgerId, 10) }),
      ...(categoryId && { categoryId: parseInt(categoryId, 10) }),
      ...(status && { vendorExpenseStatus: status }),
      ...((from || to) && {
        expenseDate: {
          ...(from && { gte: new Date(from) }),
          ...(to && { lte: new Date(new Date(to).setHours(23, 59, 59, 999)) }),
        },
      }),
    };

    const [data, total] = await Promise.all([
      prisma.expense.findMany({
        where,
        include: {
          liabilityLedger: { select: { id: true, ledgerCode: true, ledgerName: true } },
          category: { select: { id: true, name: true, expenseType: true } },
        },
        orderBy: [{ dueDate: 'asc' }, { expenseDate: 'asc' }],
        skip: (parseInt(page, 10) - 1) * parseInt(limit, 10),
        take: parseInt(limit, 10),
      }),
      prisma.expense.count({ where }),
    ]);

    return {
      data: data.map((e) => ({
        ...e,
        outstanding: round2(parseFloat(e.amount) - parseFloat(e.paidAmount)),
      })),
      pagination: {
        page: parseInt(page, 10),
        limit: parseInt(limit, 10),
        total,
        totalPages: Math.ceil(total / parseInt(limit, 10)),
      },
    };
  }

  /**
   * Mark indirect expense — Dr expense category / Cr selected liability ledger.
   */
  async create(
    { liabilityLedgerId, categoryId, amount, dueDate, expenseDate, description, referenceNo, notes, vendorId },
    userId
  ) {
    if (vendorId != null && vendorId !== '') {
      throw new APIError('vendorId is not accepted for indirect expenses; use liabilityLedgerId', 400, 'VALIDATION_ERROR');
    }
    if (!liabilityLedgerId || !categoryId || !amount || !description) {
      throw new APIError(
        'liabilityLedgerId, categoryId, amount, description are required',
        400,
        'VALIDATION_ERROR'
      );
    }

    const lid = parseInt(liabilityLedgerId, 10);
    const amt = round2(amount);
    if (amt <= 0) throw new APIError('Amount must be greater than zero', 400, 'VALIDATION_ERROR');

    const [liabilityLedger, category] = await Promise.all([
      prisma.ledger.findFirst({
        where: {
          id: lid,
          delete_status: false,
          active_status: true,
          ledgerType: 'LIABILITY',
          allowsDirectPosting: true,
          isGroupLedger: false,
        },
        select: { id: true, ledgerCode: true, ledgerName: true },
      }),
      prisma.expenseCategory.findFirst({
        where: { id: parseInt(categoryId, 10), delete_status: false },
        include: { ledger: true },
      }),
    ]);
    if (!liabilityLedger) {
      throw new APIError('Liability posting ledger not found or not eligible', 404, 'LEDGER_NOT_FOUND');
    }
    if (!category) throw new APIError('Expense category not found', 404, 'CATEGORY_NOT_FOUND');

    const expenseNumber = await generateExpenseNumber();
    const now = new Date();
    const resolvedExpenseDate = expenseDate ? new Date(expenseDate) : now;
    const resolvedDue = dueDate ? new Date(dueDate) : now;
    assertExpenseDateOnOrBeforeDue(resolvedExpenseDate, resolvedDue);

    return prisma.$transaction(async (tx) => {
      const categoryLedgerId = await ensureExpenseCategoryLedger(tx, category, userId);

      const expense = await tx.expense.create({
        data: {
          expenseNumber,
          categoryId: category.id,
          liabilityLedgerId: lid,
          vendorId: null,
          amount: amt,
          paidAmount: 0,
          vendorExpenseStatus: 'MARKED',
          expenseDate: resolvedExpenseDate,
          dueDate: resolvedDue,
          description: description.trim(),
          referenceNo: referenceNo || null,
          notes: notes || null,
          createdBy: userId,
        },
        include: {
          liabilityLedger: { select: { id: true, ledgerCode: true, ledgerName: true } },
          category: { select: { id: true, name: true } },
        },
      });

      await postIndirectExpenseAccrual(
        tx,
        {
          expenseId: expense.id,
          expenseNumber,
          amount: amt,
          categoryLedgerId,
          liabilityLedgerId: lid,
          description: description.trim(),
          transactionDate: resolvedExpenseDate,
        },
        userId
      );

      return { ...expense, outstanding: amt };
    });
  }

  /**
   * Pay open indirect expenses for a liability ledger (FIFO by due date).
   */
  async pay(payload, userId) {
    const {
      liabilityLedgerId,
      paymentDate,
      bankLedgerId,
      referenceNo,
      notes,
      items = [],
      totalAmount: totalRaw,
    } = payload;
    const paymentMethod = normalizePaymentMethod(payload.paymentMethod);

    if (!liabilityLedgerId || !paymentMethod) {
      throw new APIError('liabilityLedgerId, paymentMethod required', 400, 'VALIDATION_ERROR');
    }
    if (!items?.length) {
      throw new APIError('At least one expense allocation is required', 400, 'VALIDATION_ERROR');
    }

    const lid = parseInt(liabilityLedgerId, 10);
    const cashAmount = round2(totalRaw ?? payload.paymentAmount ?? 0);

    if (cashAmount <= 0) {
      throw new APIError('Payment amount must be greater than zero', 400, 'VALIDATION_ERROR');
    }
    if (!bankLedgerId) {
      throw new APIError('bankLedgerId required when paying cash/bank', 400, 'VALIDATION_ERROR');
    }

    const expenseIds = items.map((i) => parseInt(i.expenseId, 10));
    const [liabilityLedger, expenses] = await Promise.all([
      prisma.ledger.findFirst({
        where: {
          id: lid,
          delete_status: false,
          active_status: true,
          ledgerType: 'LIABILITY',
          allowsDirectPosting: true,
          isGroupLedger: false,
        },
        select: { id: true, ledgerCode: true, ledgerName: true },
      }),
      prisma.expense.findMany({
        where: {
          id: { in: expenseIds },
          delete_status: false,
          liabilityLedgerId: lid,
          vendorExpenseStatus: { in: ['MARKED', 'PARTIALLY_PAID'] },
          spotExpense: null,
          NOT: {
            OR: [
              { expenseNumber: { startsWith: 'SPE-' } },
              { expenseNumber: { startsWith: 'SPX-' } },
            ],
          },
        },
      }),
    ]);

    if (!liabilityLedger) {
      throw new APIError('Liability posting ledger not found', 404, 'LEDGER_NOT_FOUND');
    }
    if (expenseIds.length && expenses.length !== expenseIds.length) {
      throw new APIError('One or more indirect expenses not found for this liability ledger', 404, 'EXPENSE_NOT_FOUND');
    }

    const openExpenses = await prisma.expense.findMany({
      where: {
        delete_status: false,
        liabilityLedgerId: lid,
        vendorExpenseStatus: { in: ['MARKED', 'PARTIALLY_PAID'] },
        spotExpense: null,
        NOT: {
          OR: [
            { expenseNumber: { startsWith: 'SPE-' } },
            { expenseNumber: { startsWith: 'SPX-' } },
          ],
        },
      },
      orderBy: [{ dueDate: 'asc' }, { expenseDate: 'asc' }],
    });

    const overrides = {};
    for (const item of items) {
      overrides[item.expenseId] = item.allocatedAmount;
    }

    const fifoItems = openExpenses.map((e) => ({
      id: e.id,
      outstanding: round2(parseFloat(e.amount) - parseFloat(e.paidAmount)),
      dueDate: e.dueDate,
      orderDate: e.expenseDate,
      documentNo: e.expenseNumber,
    }));

    let fifoResult;
    try {
      fifoResult = distributePayment({ items: fifoItems, totalAmount: cashAmount, overrides });
    } catch (err) {
      throw new APIError(err.message, 400, 'ALLOCATION_ERROR');
    }

    const expectedMap = Object.fromEntries(
      fifoResult.allocations.map((a) => [a.id, a.amount])
    );
    const submittedMap = Object.fromEntries(
      items.map((i) => [parseInt(i.expenseId, 10), round2(i.allocatedAmount)])
    );

    for (const [expId, submitted] of Object.entries(submittedMap)) {
      const expected = expectedMap[parseInt(expId, 10)] ?? 0;
      if (Math.abs(submitted - expected) > 0.01) {
        throw new APIError(
          'Expense allocations must follow FIFO by due date (or valid manual overrides)',
          400,
          'FIFO_VIOLATION'
        );
      }
    }

    const allocationTotal = round2(
      items.reduce((s, i) => s + round2(i.allocatedAmount), 0)
    );
    if (Math.abs(allocationTotal - cashAmount) > 0.01) {
      throw new APIError(
        `Total allocations (${allocationTotal}) must equal payment amount (${cashAmount})`,
        400,
        'ALLOCATION_MISMATCH'
      );
    }

    const normalizedItems = [];
    for (const item of items) {
      const expId = parseInt(item.expenseId, 10);
      const expense = expenses.find((e) => e.id === expId);
      const outstanding = round2(parseFloat(expense.amount) - parseFloat(expense.paidAmount));
      const allocated = round2(item.allocatedAmount);
      if (allocated <= 0) {
        throw new APIError(`Payment amount required for expense ${expense.expenseNumber}`, 400, 'VALIDATION_ERROR');
      }
      if (allocated > outstanding + 0.01) {
        throw new APIError(
          `Allocation for ${expense.expenseNumber} exceeds outstanding (${outstanding})`,
          400,
          'OVER_ALLOCATION'
        );
      }
      normalizedItems.push({ expenseId: expId, allocatedAmount: allocated });
    }

    const voucherNumber = await generateIndirectExpensePaymentVoucherNumber();
    const now = new Date();
    const resolvedBankLedgerId = parseInt(bankLedgerId, 10);
    const resolvedPaymentDate = paymentDate ? new Date(paymentDate) : now;

    return prisma.$transaction(async (tx) => {
      const voucher = await tx.indirectExpensePaymentVoucher.create({
        data: {
          voucherNumber,
          liabilityLedgerId: lid,
          paymentDate: resolvedPaymentDate,
          totalAmount: cashAmount,
          paymentMethod,
          bankLedgerId: resolvedBankLedgerId,
          referenceNo: referenceNo || null,
          notes: notes || null,
          createdBy: userId,
          items: {
            create: normalizedItems.map((item) => ({
              expenseId: item.expenseId,
              allocatedAmount: item.allocatedAmount,
            })),
          },
        },
        include: {
          items: true,
          liabilityLedger: { select: { id: true, ledgerCode: true, ledgerName: true } },
        },
      });

      for (const item of normalizedItems) {
        const expense = expenses.find((e) => e.id === item.expenseId);
        const newPaid = round2(parseFloat(expense.paidAmount) + item.allocatedAmount);
        const total = round2(expense.amount);
        let newStatus = 'PARTIALLY_PAID';
        if (newPaid >= total - 0.01) newStatus = 'PAID';
        await tx.expense.update({
          where: { id: expense.id },
          data: { paidAmount: newPaid, vendorExpenseStatus: newStatus, updatedBy: userId },
        });
      }

      await postIndirectExpensePayment(
        tx,
        {
          voucherId: voucher.id,
          voucherNumber,
          totalAmount: cashAmount,
          bankLedgerId: resolvedBankLedgerId,
          liabilityLedgerId: lid,
          transactionDate: resolvedPaymentDate,
        },
        userId
      );

      return voucher;
    });
  }

  async getById(id) {
    const expense = await prisma.expense.findFirst({
      where: { id: parseInt(id, 10), ...markedExpenseWhere },
      include: {
        liabilityLedger: { select: { id: true, ledgerCode: true, ledgerName: true } },
        category: { select: { id: true, name: true, expenseType: true } },
      },
    });
    if (!expense) throw new APIError('Marked expense not found', 404, 'NOT_FOUND');
    const journals = await findActiveManualTxns(prisma, expense.id, expense.expenseNumber);
    const linkedPayments = await loadLinkedPayments(prisma, expense.id, expense.paidAmount);
    return {
      ...serializeMarkedExpense(expense),
      linkedPayments,
      isReconciled: journals.some((txn) => txn.isReconciled),
    };
  }

  async rewriteLinkedPaymentsForExpenseAmount(tx, expense, newAmount, userId) {
    const vouchers = await tx.indirectExpensePaymentVoucher.findMany({
      where: {
        ...iepvWhere,
        items: { some: { expenseId: expense.id } },
      },
      include: { items: true },
      orderBy: [{ paymentDate: 'desc' }, { id: 'desc' }],
    });

    for (const voucher of vouchers) {
      await assertManualTxnsEditable(tx, voucher.id, voucher.voucherNumber);
      await reverseActiveManualTxns(
        tx,
        voucher.id,
        voucher.voucherNumber,
        userId,
        `Amount change of ${expense.expenseNumber}`
      );
    }

    if (!vouchers.length) return round2(expense.paidAmount);

    let paidAmount = round2(expense.paidAmount);
    let remainingReduce = round2(Math.max(0, paidAmount - newAmount));

    if (remainingReduce > 0.01) {
      for (const voucher of vouchers) {
        if (remainingReduce <= 0.01) break;
        const item = voucher.items.find((row) => row.expenseId === expense.id);
        if (!item) continue;
        const allocated = round2(item.allocatedAmount);
        const reduceBy = round2(Math.min(allocated, remainingReduce));
        const nextAlloc = round2(allocated - reduceBy);
        if (nextAlloc <= 0.01) {
          await tx.indirectExpensePaymentVoucherItem.delete({ where: { id: item.id } });
        } else {
          await tx.indirectExpensePaymentVoucherItem.update({
            where: { id: item.id },
            data: { allocatedAmount: nextAlloc },
          });
        }
        const remainingItems = await tx.indirectExpensePaymentVoucherItem.findMany({
          where: { voucherId: voucher.id },
        });
        const nextTotal = round2(
          remainingItems.reduce((sum, row) => sum + parseFloat(row.allocatedAmount), 0)
        );
        if (nextTotal <= 0.01) {
          await tx.indirectExpensePaymentVoucher.update({
            where: { id: voucher.id },
            data: {
              totalAmount: 0,
              cancelledStatus: true,
              cancelledAt: new Date(),
              updatedBy: userId,
            },
          });
        } else {
          await tx.indirectExpensePaymentVoucher.update({
            where: { id: voucher.id },
            data: { totalAmount: nextTotal, updatedBy: userId },
          });
        }
        remainingReduce = round2(remainingReduce - reduceBy);
        paidAmount = round2(paidAmount - reduceBy);
      }

      if (remainingReduce > 0.01) {
        throw new APIError('Unable to reduce linked payments to the new amount', 400, 'VALIDATION_ERROR');
      }

      await tx.expense.update({
        where: { id: expense.id },
        data: {
          paidAmount,
          vendorExpenseStatus: statusFromPaid(expense.amount, paidAmount),
          updatedBy: userId,
        },
      });
    }

    const refreshed = await tx.indirectExpensePaymentVoucher.findMany({
      where: { id: { in: vouchers.map((voucher) => voucher.id) } },
    });
    for (const voucher of refreshed) {
      if (voucher.cancelledStatus || round2(voucher.totalAmount) <= 0.01) continue;
      await postIndirectExpensePayment(
        tx,
        {
          voucherId: voucher.id,
          voucherNumber: voucher.voucherNumber,
          totalAmount: round2(voucher.totalAmount),
          bankLedgerId: voucher.bankLedgerId,
          liabilityLedgerId: voucher.liabilityLedgerId,
          transactionDate: voucher.paymentDate,
        },
        userId
      );
    }

    return paidAmount;
  }

  async update(id, payload, userId) {
    const expenseId = parseInt(id, 10);
    const existing = await prisma.expense.findFirst({
      where: { id: expenseId, ...markedExpenseWhere },
      include: { category: { include: { ledger: true } } },
    });
    if (!existing) throw new APIError('Marked expense not found', 404, 'NOT_FOUND');

    const liabilityLedgerId = payload.liabilityLedgerId != null && payload.liabilityLedgerId !== ''
      ? parseInt(payload.liabilityLedgerId, 10)
      : existing.liabilityLedgerId;
    const categoryId = payload.categoryId != null && payload.categoryId !== ''
      ? parseInt(payload.categoryId, 10)
      : existing.categoryId;
    const amount = payload.amount != null && payload.amount !== ''
      ? round2(payload.amount)
      : round2(existing.amount);
    const paidAmount = round2(existing.paidAmount);
    const amountChanged = Math.abs(amount - round2(existing.amount)) > 0.01;
    const paidOrPartial = isPaidOrPartial(existing);
    const confirmedAmountChange = isTruthyFlag(payload.confirmAmountChange);
    if (amount <= 0) throw new APIError('Amount must be greater than zero', 400, 'VALIDATION_ERROR');
    if (paidOrPartial && amountChanged && !confirmedAmountChange) {
      throw new APIError(
        'Confirm the amount change before updating a paid or partially paid expense',
        400,
        'CONFIRM_AMOUNT_CHANGE_REQUIRED'
      );
    }
    if (!(paidOrPartial && amountChanged && confirmedAmountChange) && amount + 0.01 < paidAmount) {
      throw new APIError('Amount cannot fall below paid amount', 400, 'VALIDATION_ERROR');
    }
    if (paidAmount > 0.01 && liabilityLedgerId !== existing.liabilityLedgerId) {
      throw new APIError('Expense for cannot change after a payment is recorded', 400, 'VALIDATION_ERROR');
    }

    const description = payload.description != null ? String(payload.description).trim() : existing.description;
    if (!description) throw new APIError('Description is required', 400, 'VALIDATION_ERROR');
    const expenseDate = payload.expenseDate ? new Date(payload.expenseDate) : existing.expenseDate;
    const dueDate = payload.dueDate !== undefined
      ? (payload.dueDate ? new Date(payload.dueDate) : null)
      : existing.dueDate;
    assertExpenseDateOnOrBeforeDue(expenseDate, dueDate);

    const [liabilityLedger, category] = await Promise.all([
      prisma.ledger.findFirst({
        where: {
          id: liabilityLedgerId,
          delete_status: false,
          active_status: true,
          ledgerType: 'LIABILITY',
          allowsDirectPosting: true,
          isGroupLedger: false,
        },
        select: { id: true },
      }),
      prisma.expenseCategory.findFirst({
        where: { id: categoryId, delete_status: false },
        include: { ledger: true },
      }),
    ]);
    if (!liabilityLedger) {
      throw new APIError('Liability posting ledger not found or not eligible', 404, 'LEDGER_NOT_FOUND');
    }
    if (!category) throw new APIError('Expense category not found', 404, 'CATEGORY_NOT_FOUND');

    return prisma.$transaction(async (tx) => {
      let paidAmountNow = paidAmount;
      if (paidOrPartial && amountChanged && confirmedAmountChange) {
        paidAmountNow = await this.rewriteLinkedPaymentsForExpenseAmount(tx, existing, amount, userId);
      }
      if (amount + 0.01 < paidAmountNow) {
        throw new APIError('Amount cannot fall below paid amount', 400, 'VALIDATION_ERROR');
      }

      await assertManualTxnsEditable(tx, existing.id, existing.expenseNumber);
      await reverseActiveManualTxns(tx, existing.id, existing.expenseNumber, userId, `Edit of ${existing.expenseNumber}`);
      const categoryLedgerId = await ensureExpenseCategoryLedger(tx, category, userId);
      const updated = await tx.expense.update({
        where: { id: existing.id },
        data: {
          liabilityLedgerId,
          categoryId,
          amount,
          paidAmount: paidAmountNow,
          vendorExpenseStatus: statusFromPaid(amount, paidAmountNow),
          expenseDate,
          dueDate,
          description,
          referenceNo: payload.referenceNo !== undefined ? (payload.referenceNo || null) : existing.referenceNo,
          notes: payload.notes !== undefined ? (payload.notes || null) : existing.notes,
          updatedBy: userId,
        },
        include: {
          liabilityLedger: { select: { id: true, ledgerCode: true, ledgerName: true } },
          category: { select: { id: true, name: true, expenseType: true } },
        },
      });
      await postIndirectExpenseAccrual(
        tx,
        {
          expenseId: updated.id,
          expenseNumber: updated.expenseNumber,
          amount,
          categoryLedgerId,
          liabilityLedgerId,
          description,
          transactionDate: expenseDate,
        },
        userId
      );
      return serializeMarkedExpense(updated);
    });
  }

  async listPayments({ from, to, liabilityLedgerId, page = 1, limit = 500 } = {}) {
    const where = {
      ...iepvWhere,
      ...(liabilityLedgerId && { liabilityLedgerId: parseInt(liabilityLedgerId, 10) }),
      ...((from || to) && {
        paymentDate: {
          ...(from && { gte: new Date(from) }),
          ...(to && { lte: new Date(new Date(to).setHours(23, 59, 59, 999)) }),
        },
      }),
    };
    const [rows, total] = await Promise.all([
      prisma.indirectExpensePaymentVoucher.findMany({
        where,
        include: {
          liabilityLedger: { select: { id: true, ledgerCode: true, ledgerName: true } },
          bankLedger: { select: { id: true, ledgerCode: true, ledgerName: true } },
          items: {
            include: {
              expense: { select: { id: true, expenseNumber: true, description: true, amount: true, paidAmount: true, dueDate: true } },
            },
          },
        },
        orderBy: [{ paymentDate: 'desc' }, { id: 'desc' }],
        skip: (parseInt(page, 10) - 1) * parseInt(limit, 10),
        take: parseInt(limit, 10),
      }),
      prisma.indirectExpensePaymentVoucher.count({ where }),
    ]);
    return {
      data: rows.map(serializeIepv),
      pagination: {
        page: parseInt(page, 10),
        limit: parseInt(limit, 10),
        total,
        totalPages: Math.ceil(total / parseInt(limit, 10)),
      },
    };
  }

  async getPaymentById(id) {
    const voucher = await prisma.indirectExpensePaymentVoucher.findFirst({
      where: { id: parseInt(id, 10), ...iepvWhere },
      include: {
        liabilityLedger: { select: { id: true, ledgerCode: true, ledgerName: true } },
        bankLedger: { select: { id: true, ledgerCode: true, ledgerName: true } },
        items: {
          include: {
            expense: { select: { id: true, expenseNumber: true, description: true, amount: true, paidAmount: true, dueDate: true, liabilityLedgerId: true } },
          },
        },
      },
    });
    if (!voucher) throw new APIError('Expense payment not found', 404, 'NOT_FOUND');
    const journals = await findActiveManualTxns(prisma, voucher.id, voucher.voucherNumber);
    return { ...serializeIepv(voucher), isReconciled: journals.some((txn) => txn.isReconciled) };
  }

  async updatePayment(id, payload, userId) {
    const voucherId = parseInt(id, 10);
    const existing = await prisma.indirectExpensePaymentVoucher.findFirst({
      where: { id: voucherId, ...iepvWhere },
      include: { items: true },
    });
    if (!existing) throw new APIError('Expense payment not found', 404, 'NOT_FOUND');

    const paymentMethod = payload.paymentMethod
      ? normalizePaymentMethod(payload.paymentMethod)
      : existing.paymentMethod;
    const bankLedgerId = payload.bankLedgerId != null && payload.bankLedgerId !== ''
      ? parseInt(payload.bankLedgerId, 10)
      : existing.bankLedgerId;
    const liabilityLedgerId = payload.liabilityLedgerId != null && payload.liabilityLedgerId !== ''
      ? parseInt(payload.liabilityLedgerId, 10)
      : existing.liabilityLedgerId;
    const totalAmount = payload.totalAmount != null && payload.totalAmount !== ''
      ? round2(payload.totalAmount)
      : round2(existing.totalAmount);
    const paymentDate = payload.paymentDate ? new Date(payload.paymentDate) : existing.paymentDate;
    if (totalAmount <= 0) throw new APIError('Payment amount must be greater than zero', 400, 'VALIDATION_ERROR');
    if (!paymentMethod) throw new APIError('Payment method is required', 400, 'VALIDATION_ERROR');

    const [liabilityLedger, bankLedger] = await Promise.all([
      prisma.ledger.findFirst({
        where: {
          id: liabilityLedgerId,
          delete_status: false,
          active_status: true,
          ledgerType: 'LIABILITY',
          allowsDirectPosting: true,
          isGroupLedger: false,
        },
        select: { id: true },
      }),
      prisma.ledger.findFirst({
        where: { id: bankLedgerId, delete_status: false, active_status: true },
        select: { id: true },
      }),
    ]);
    if (!liabilityLedger) throw new APIError('Liability posting ledger not found', 404, 'LEDGER_NOT_FOUND');
    if (!bankLedger) throw new APIError('Payment Account ledger not found', 400, 'LEDGER_NOT_FOUND');

    return prisma.$transaction(async (tx) => {
      await assertManualTxnsEditable(tx, existing.id, existing.voucherNumber);
      await reverseActiveManualTxns(tx, existing.id, existing.voucherNumber, userId, `Edit of ${existing.voucherNumber}`);

      const expenseIds = existing.items.map((item) => item.expenseId);
      const expenses = await tx.expense.findMany({
        where: { id: { in: expenseIds }, delete_status: false },
      });
      if (expenses.length !== expenseIds.length) {
        throw new APIError('One or more linked expenses were not found', 404, 'EXPENSE_NOT_FOUND');
      }
      if (expenses.some((expense) => expense.liabilityLedgerId !== liabilityLedgerId)) {
        throw new APIError('Linked expenses must belong to the selected liability account', 400, 'VALIDATION_ERROR');
      }

      for (const item of existing.items) {
        const expense = expenses.find((row) => row.id === item.expenseId);
        const restoredPaid = round2(Math.max(0, parseFloat(expense.paidAmount) - parseFloat(item.allocatedAmount)));
        await tx.expense.update({
          where: { id: expense.id },
          data: {
            paidAmount: restoredPaid,
            vendorExpenseStatus: statusFromPaid(expense.amount, restoredPaid),
            updatedBy: userId,
          },
        });
        expense.paidAmount = restoredPaid;
      }

      let nextItems = existing.items.map((item) => ({
        expenseId: item.expenseId,
        allocatedAmount: round2(item.allocatedAmount),
      }));
      if (Math.abs(totalAmount - round2(existing.totalAmount)) > 0.01) {
        const fifoItems = expenses.map((expense) => ({
          id: expense.id,
          outstanding: round2(parseFloat(expense.amount) - parseFloat(expense.paidAmount)),
          dueDate: expense.dueDate,
          orderDate: expense.expenseDate,
          documentNo: expense.expenseNumber,
        }));
        const outstandingTotal = round2(fifoItems.reduce((sum, item) => sum + item.outstanding, 0));
        if (totalAmount > outstandingTotal + 0.01) {
          throw new APIError(
            `Payment amount exceeds outstanding (${outstandingTotal})`,
            400,
            'OVER_ALLOCATION'
          );
        }
        let fifoResult;
        try {
          fifoResult = distributePayment({ items: fifoItems, totalAmount });
        } catch (err) {
          throw new APIError(err.message, 400, 'ALLOCATION_ERROR');
        }
        nextItems = fifoResult.allocations
          .filter((row) => row.amount > 0)
          .map((row) => ({ expenseId: row.id, allocatedAmount: round2(row.amount) }));
      } else {
        for (const item of nextItems) {
          const expense = expenses.find((row) => row.id === item.expenseId);
          const outstanding = round2(parseFloat(expense.amount) - parseFloat(expense.paidAmount));
          if (item.allocatedAmount > outstanding + 0.01) {
            throw new APIError(
              `Allocation for ${expense.expenseNumber} exceeds outstanding (${outstanding})`,
              400,
              'OVER_ALLOCATION'
            );
          }
        }
      }

      await tx.indirectExpensePaymentVoucherItem.deleteMany({ where: { voucherId: existing.id } });
      const voucher = await tx.indirectExpensePaymentVoucher.update({
        where: { id: existing.id },
        data: {
          liabilityLedgerId,
          paymentDate,
          totalAmount,
          paymentMethod,
          bankLedgerId,
          referenceNo: payload.referenceNo !== undefined ? (payload.referenceNo || null) : existing.referenceNo,
          notes: payload.notes !== undefined ? (payload.notes || null) : existing.notes,
          updatedBy: userId,
          items: {
            create: nextItems.map((item) => ({
              expenseId: item.expenseId,
              allocatedAmount: item.allocatedAmount,
            })),
          },
        },
        include: {
          liabilityLedger: { select: { id: true, ledgerCode: true, ledgerName: true } },
          bankLedger: { select: { id: true, ledgerCode: true, ledgerName: true } },
          items: {
            include: {
              expense: { select: { id: true, expenseNumber: true, description: true, amount: true, paidAmount: true, dueDate: true } },
            },
          },
        },
      });

      for (const item of nextItems) {
        const expense = expenses.find((row) => row.id === item.expenseId);
        const newPaid = round2(parseFloat(expense.paidAmount) + item.allocatedAmount);
        await tx.expense.update({
          where: { id: expense.id },
          data: {
            paidAmount: newPaid,
            vendorExpenseStatus: statusFromPaid(expense.amount, newPaid),
            updatedBy: userId,
          },
        });
      }

      await postIndirectExpensePayment(
        tx,
        {
          voucherId: voucher.id,
          voucherNumber: voucher.voucherNumber,
          totalAmount,
          bankLedgerId,
          liabilityLedgerId,
          transactionDate: paymentDate,
        },
        userId
      );

      return serializeIepv(voucher);
    });
  }
}

export default new VendorIndirectExpenseService();

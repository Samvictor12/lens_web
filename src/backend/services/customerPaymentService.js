import prisma from '../config/prisma.js';
import { APIError } from '../middleware/errorHandler.js';
import {
  generateReceiptNumber,
  postCustomerPaymentReceipt,
  postCustomerAdvanceApplied,
  postReversingTransaction,
} from './accountingService.js';
import { distributePayment } from '../utils/paymentAllocation.js';
import { isInvoiceCollectible } from './collectionByCustomer.js';

function round2(n) {
  return Math.round(parseFloat(n) * 100) / 100;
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

export class CustomerPaymentService {

  async list({ customerId, from, to, paymentMethod, page = 1, limit = 20, productId, cancelledStatus } = {}) {
    const pid = productId ? parseInt(productId) : null;
    const excludeCancelled = cancelledStatus === false || cancelledStatus === 'false';
    const where = {
      delete_status: false,
      ...(excludeCancelled && { cancelledStatus: false }),
      ...(customerId && { customerId: parseInt(customerId) }),
      ...(paymentMethod && { paymentMethod }),
      ...(pid && {
        items: {
          some: {
            invoice: { saleOrders: { some: { lens_id: pid } } },
          },
        },
      }),
      ...((from || to) && {
        paymentDate: {
          ...(from && { gte: new Date(from) }),
          ...(to && { lte: new Date(new Date(to).setHours(23, 59, 59, 999)) }),
        },
      }),
    };
    const [data, total] = await Promise.all([
      prisma.customerPaymentVoucher.findMany({
        where,
        include: {
          customer: { select: { id: true, code: true, name: true, credit_days: true } },
          bankLedger: { select: { id: true, ledgerName: true } },
          items: {
            include: {
              invoice: { select: { id: true, invoiceNo: true, dueDate: true } },
            },
          },
        },
        orderBy: { paymentDate: 'desc' },
        skip: (parseInt(page) - 1) * parseInt(limit),
        take: parseInt(limit),
      }),
      prisma.customerPaymentVoucher.count({ where }),
    ]);
    return { data, pagination: { page: parseInt(page), limit: parseInt(limit), total, totalPages: Math.ceil(total / limit) } };
  }

  async getById(id) {
    const v = await prisma.customerPaymentVoucher.findFirst({
      where: { id, delete_status: false },
      include: {
        customer: true,
        bankLedger: true,
        items: {
          include: {
            invoice: { select: { id: true, invoiceNo: true, totalAmount: true, paidAmount: true, dueDate: true } },
          },
        },
        createdByUser: { select: { id: true, name: true } },
      },
    });
    if (!v) throw new APIError('Receipt not found', 404, 'NOT_FOUND');
    return v;
  }

  async closeReceipt(id, userId) {
    const v = await prisma.customerPaymentVoucher.findFirst({
      where: { id, delete_status: false },
    });
    if (!v) throw new APIError('Receipt not found', 404, 'NOT_FOUND');
    if (v.closedStatus) throw new APIError('Receipt already closed', 400, 'ALREADY_CLOSED');

    return prisma.customerPaymentVoucher.update({
      where: { id },
      data: { closedStatus: true, closedAt: new Date(), updatedBy: userId },
      include: {
        customer: true,
        bankLedger: true,
        items: { include: { invoice: { select: { id: true, invoiceNo: true } } } },
        createdByUser: { select: { id: true, name: true } },
      },
    });
  }

  async getOutstanding({
    groupBy = 'customer',
    customerId,
    productId,
    endDate,
    status,
    collectible = false,
  } = {}) {
    // Collectible: 30 / 60 / 90+ splits as of min(end of today, filter endDate),
    // kept or dropped by Customer.credit_days. Never a period start.
    // Invoices tab: ignore month dates (PRD-4.1 / KB-009).
    let collectibleCap = null;
    if (collectible) {
      collectibleCap = new Date();
      collectibleCap.setHours(23, 59, 59, 999);
      if (endDate) {
        const filterEnd = new Date(endDate);
        filterEnd.setHours(23, 59, 59, 999);
        if (filterEnd < collectibleCap) collectibleCap.setTime(filterEnd.getTime());
      }
    }

    const allInvoiceStatuses = ['DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'CANCELLED'];
    const openReceivableStatuses = ['ISSUED', 'PARTIALLY_PAID'];
    const legacyDefaultStatuses = ['DRAFT', 'ISSUED', 'PARTIALLY_PAID'];
    const statusKey = String(status || '').trim().toUpperCase();
    const statusFilter = collectible
      ? { in: openReceivableStatuses }
      : statusKey === 'OPEN'
        ? { in: openReceivableStatuses }
        : statusKey === 'ALL'
          ? { in: allInvoiceStatuses }
          : allInvoiceStatuses.includes(statusKey)
            ? statusKey
            : { in: legacyDefaultStatuses };

    const filterByOutstandingBalance =
      collectible ||
      (statusKey !== 'ALL' &&
        statusKey !== 'PAID' &&
        statusKey !== 'CANCELLED' &&
        (statusKey === 'OPEN' ||
          statusKey === '' ||
          openReceivableStatuses.includes(statusKey) ||
          legacyDefaultStatuses.includes(statusKey)));

    const invoices = await prisma.invoice.findMany({
      where: {
        status: statusFilter,
        deleteStatus: false,
        ...(customerId && { customerId: parseInt(customerId) }),
        ...(productId && {
          saleOrders: { some: { lens_id: parseInt(productId) } },
        }),
      },
      include: {
        customer: {
          select: {
            id: true,
            code: true,
            name: true,
            shopname: true,
            city: true,
            phone: true,
            address: true,
            state: true,
            advance_credit: true,
            outstanding_credit: true,
            credit_days: true,
            ledgerId: true,
          },
        },
      },
      orderBy: [{ dueDate: 'asc' }, { invoiceNo: 'asc' }],
    });

    const rows = invoices
      .filter((inv) => collectibleCap == null || isInvoiceCollectible(inv, collectibleCap))
      .map((inv) => {
        const outstanding = round2(inv.totalAmount - inv.paidAmount);
        return {
          id: inv.id,
          invoiceNo: inv.invoiceNo,
          customerId: inv.customerId,
          customer: inv.customer,
          dueDate: inv.dueDate,
          issueDate: inv.createdAt,
          totalAmount: round2(inv.totalAmount),
          paidAmount: round2(inv.paidAmount),
          outstanding,
          status: inv.status,
        };
      })
      .filter((r) => !filterByOutstandingBalance || r.outstanding > 0.01);

    if (groupBy === 'customer') {
      const groupMap = new Map();
      for (const row of rows) {
        const key = row.customerId;
        if (!groupMap.has(key)) {
          const c = row.customer || {};
          groupMap.set(key, {
            customerId: row.customerId,
            customerName: c.shopname || c.name || '',
            customerCode: c.code || '',
            shopname: c.shopname || '',
            city: c.city || '',
            phone: c.phone || '',
            address: [c.address, c.city, c.state].filter(Boolean).join(', '),
            advanceCredit: round2(c.advance_credit || 0),
            outstandingCredit: round2(c.outstanding_credit || 0),
            creditDays: c.credit_days ?? null,
            ledgerId: c.ledgerId || null,
            invoices: [],
          });
        }
        groupMap.get(key).invoices.push(row);
      }
      return { groups: Array.from(groupMap.values()) };
    }

    return { invoices: rows };
  }

  async create(
    {
      customerId,
      paymentDate,
      paymentMethod,
      bankLedgerId,
      referenceNo,
      notes,
      totalAmount,
      items,
      advanceAmount = 0,
      acceptAdvance,
      applyAdvanceAmount = 0,
    },
    userId
  ) {
    paymentMethod = normalizePaymentMethod(paymentMethod);
    if (!customerId || !paymentMethod || !items?.length) {
      throw new APIError('customerId, paymentMethod, items[] required', 400, 'VALIDATION_ERROR');
    }

    const cashAmount = round2(totalAmount);
    const applyPrior = round2(applyAdvanceAmount || 0);
    if (cashAmount < 0) throw new APIError('Total amount cannot be negative', 400, 'VALIDATION_ERROR');
    if (applyPrior < 0) throw new APIError('Apply advance amount cannot be negative', 400, 'VALIDATION_ERROR');
    if (cashAmount <= 0 && applyPrior <= 0) {
      throw new APIError('Payment amount or prior advance apply must be greater than zero', 400, 'VALIDATION_ERROR');
    }
    if (cashAmount > 0 && !bankLedgerId) {
      throw new APIError('bankLedgerId required when receiving cash/bank payment', 400, 'VALIDATION_ERROR');
    }

    const advance = round2(advanceAmount || 0);
    if (advance < 0) throw new APIError('Advance amount cannot be negative', 400, 'VALIDATION_ERROR');
    if (advance > 0 && !acceptAdvance) {
      throw new APIError('Excess payment requires acceptAdvance: true', 400, 'ADVANCE_NOT_ACCEPTED');
    }

    const invoiceIds = items.map((i) => parseInt(i.invoiceId));
    const invoices = await prisma.invoice.findMany({
      where: { id: { in: invoiceIds }, deleteStatus: false },
      include: {
        saleOrders: { select: { id: true } },
        customer: {
          select: {
            id: true,
            code: true,
            ledgerId: true,
            advance_credit: true,
          },
        },
      },
    });

    if (invoices.length !== invoiceIds.length) {
      throw new APIError('One or more invoices not found', 400, 'INVALID_INVOICE');
    }

    const cid = parseInt(customerId);
    if (invoices.some((inv) => inv.customerId !== cid)) {
      throw new APIError('All invoices must belong to the same customer', 400, 'MIXED_CUSTOMER');
    }

    for (const inv of invoices) {
      if (!['ISSUED', 'PARTIALLY_PAID'].includes(inv.status)) {
        throw new APIError(`Invoice ${inv.invoiceNo} is not eligible for payment (status: ${inv.status})`, 400, 'INVOICE_NOT_ELIGIBLE');
      }
    }

    const customer = invoices[0].customer;
    if (!customer) throw new APIError('Customer not found', 404, 'CUSTOMER_NOT_FOUND');

    const availableAdvance = round2(customer.advance_credit || 0);
    if (applyPrior > availableAdvance + 0.01) {
      throw new APIError(
        `Apply advance (₹${applyPrior.toFixed(2)}) exceeds available advance credit (₹${availableAdvance.toFixed(2)})`,
        400,
        'INSUFFICIENT_ADVANCE'
      );
    }

    const pool = round2(cashAmount + applyPrior);

    const allocationItems = invoices.map((inv) => ({
      id: inv.id,
      outstanding: round2(inv.totalAmount - inv.paidAmount),
      dueDate: inv.dueDate,
      documentNo: inv.invoiceNo,
    }));

    const overrides = {};
    let hasExplicitAllocations = false;
    for (const item of items) {
      const invId = parseInt(item.invoiceId);
      if (item.allocatedAmount != null && item.allocatedAmount !== '') {
        overrides[invId] = parseFloat(item.allocatedAmount);
        hasExplicitAllocations = true;
      }
    }

    // Distribute cash + prior advance, reserving new excess advance from the pool
    const distributable = round2(pool - advance);
    const { allocations, remaining } = distributePayment({
      items: allocationItems,
      totalAmount: distributable,
      overrides: hasExplicitAllocations ? overrides : {},
    });

    const allocationSum = round2(allocations.reduce((s, a) => s + a.amount, 0));
    const expectedAdvance = round2(pool - allocationSum);

    if (Math.abs(allocationSum + advance - pool) > 0.01) {
      throw new APIError(
        `Allocations (${allocationSum}) + advance (${advance}) must equal cash+prior advance (${pool})`,
        400,
        'ALLOCATION_MISMATCH'
      );
    }

    if (remaining > 0.01 && advance <= 0) {
      throw new APIError(
        `Payment exceeds selected invoice outstanding by ₹${remaining.toFixed(2)}. Select more invoices or accept advance.`,
        400,
        'EXCESS_PAYMENT'
      );
    }

    if (advance > 0 && Math.abs(advance - expectedAdvance) > 0.01) {
      throw new APIError('Advance amount does not match payment excess', 400, 'ADVANCE_MISMATCH');
    }

    for (const alloc of allocations) {
      const inv = invoices.find((i) => i.id === alloc.id);
      const maxOutstanding = round2(inv.totalAmount - inv.paidAmount);
      if (alloc.amount > maxOutstanding + 0.01) {
        throw new APIError(`Allocation for ${inv.invoiceNo} exceeds outstanding`, 400, 'OVER_ALLOCATION');
      }
    }

    const receiptNumber = await generateReceiptNumber();
    const arClearance = allocationSum;
    // Prefer a bank ledger when cash received; otherwise reuse any for voucher FK when advance-only
    let resolvedBankLedgerId = bankLedgerId ? parseInt(bankLedgerId) : null;
    if (!resolvedBankLedgerId) {
      const fallback = await prisma.ledger.findFirst({
        where: {
          delete_status: false,
          active_status: true,
          accountGroup: { groupCode: { in: ['GRP-CASH', 'GRP-BANK'] } },
        },
        select: { id: true },
      });
      if (!fallback) {
        throw new APIError('No cash/bank ledger available for advance-only receipt', 400, 'LEDGER_NOT_FOUND');
      }
      resolvedBankLedgerId = fallback.id;
    }

    return prisma.$transaction(async (tx) => {
      const voucher = await tx.customerPaymentVoucher.create({
        data: {
          receiptNumber,
          customerId: cid,
          paymentDate: paymentDate ? new Date(paymentDate) : new Date(),
          totalAmount: cashAmount,
          advanceAmount: advance,
          paymentMethod,
          bankLedgerId: resolvedBankLedgerId,
          referenceNo: referenceNo || null,
          notes: [
            notes || null,
            applyPrior > 0 ? `Applied prior advance: ₹${applyPrior.toFixed(2)}` : null,
          ]
            .filter(Boolean)
            .join(' | ') || null,
          closedStatus: true,
          closedAt: new Date(),
          createdBy: userId,
          items: {
            create: allocations
              .filter((a) => a.amount > 0)
              .map((a) => ({
                invoiceId: a.id,
                allocatedAmount: a.amount,
              })),
          },
        },
        include: { items: true },
      });

      for (const alloc of allocations) {
        if (alloc.amount <= 0) continue;

        const inv = invoices.find((i) => i.id === alloc.id);
        const newPaidAmount = round2(inv.paidAmount + alloc.amount);
        const isFullyPaid = newPaidAmount >= inv.totalAmount - 0.01;
        const newStatus = isFullyPaid ? 'PAID' : 'PARTIALLY_PAID';

        await tx.payment.create({
          data: {
            invoiceId: inv.id,
            voucherId: voucher.id,
            amount: alloc.amount,
            method: paymentMethod,
            referenceNo: referenceNo || null,
            notes: notes || null,
          },
        });

        await tx.invoice.update({
          where: { id: inv.id },
          data: { paidAmount: newPaidAmount, status: newStatus, updatedBy: userId },
        });

        if (isFullyPaid && inv.saleOrders?.length) {
          await tx.saleOrder.updateMany({
            where: { id: { in: inv.saleOrders.map((s) => s.id) } },
            data: { status: 'COMPLETED', updatedBy: userId },
          });
        }
      }

      if (arClearance > 0) {
        await tx.customer.update({
          where: { id: cid },
          data: { outstanding_credit: { decrement: Math.round(arClearance) } },
        });
      }

      const advanceDelta = round2(advance - applyPrior);
      if (Math.abs(advanceDelta) > 0.001) {
        await tx.customer.update({
          where: { id: cid },
          data: {
            advance_credit:
              advanceDelta > 0
                ? { increment: advanceDelta }
                : { decrement: Math.abs(advanceDelta) },
          },
        });
      }

      if (cashAmount > 0) {
        await postCustomerPaymentReceipt(tx, {
          voucherId: voucher.id,
          receiptNumber,
          totalAmount: cashAmount,
          bankLedgerId: resolvedBankLedgerId,
          customer,
          transactionDate: voucher.paymentDate,
        }, userId);
      }

      if (applyPrior > 0) {
        await postCustomerAdvanceApplied(
          tx,
          {
            voucherId: voucher.id,
            receiptNumber,
            amount: applyPrior,
            customer,
            transactionDate: voucher.paymentDate,
          },
          userId
        );
      }

      return voucher;
    });
  }

  /**
   * Cancel / reverse a customer payment receipt (full voucher only).
   * Restores invoice paid amounts, customer outstanding/advance, reverses ledger FT.
   */
  async cancelReceipt(id, userId) {
    const voucherId = parseInt(id, 10);
    const voucher = await prisma.customerPaymentVoucher.findFirst({
      where: { id: voucherId, delete_status: false },
      include: {
        items: {
          include: {
            invoice: {
              select: {
                id: true,
                invoiceNo: true,
                totalAmount: true,
                paidAmount: true,
                status: true,
                saleOrders: { select: { id: true } },
              },
            },
          },
        },
        payments: true,
      },
    });
    if (!voucher) throw new APIError('Receipt not found', 404, 'NOT_FOUND');
    if (voucher.cancelledStatus) {
      throw new APIError('Receipt already cancelled', 400, 'ALREADY_CANCELLED');
    }

    const originalTxns = await prisma.financialTransaction.findMany({
      where: {
        referenceType: 'RECEIPT',
        referenceId: voucherId,
        isPosted: true,
      },
      orderBy: { createdAt: 'asc' },
    });
    if (originalTxns.some((t) => t.isReconciled)) {
      throw new APIError(
        'Payment is bank-reconciled and cannot be cancelled',
        400,
        'BANK_RECONCILED'
      );
    }

    const advance = round2(voucher.advanceAmount);
    const allocationSum = round2(
      voucher.items.reduce((s, i) => s + parseFloat(i.allocatedAmount), 0)
    );

    return prisma.$transaction(async (tx) => {
      for (const txn of originalTxns) {
        if (txn.description?.startsWith('REVERSAL of ')) continue;
        await postReversingTransaction(
          tx,
          txn.id,
          userId,
          `Cancel receipt ${voucher.receiptNumber}`
        );
      }

      for (const item of voucher.items) {
        const alloc = round2(item.allocatedAmount);
        if (alloc <= 0) continue;
        const inv = item.invoice;
        const newPaid = round2(Math.max(0, parseFloat(inv.paidAmount) - alloc));
        const total = round2(inv.totalAmount);
        let newStatus = 'ISSUED';
        if (newPaid >= total - 0.01) newStatus = 'PAID';
        else if (newPaid > 0.01) newStatus = 'PARTIALLY_PAID';

        await tx.invoice.update({
          where: { id: inv.id },
          data: { paidAmount: newPaid, status: newStatus, updatedBy: userId },
        });

        // If invoice is no longer fully paid, reopen linked sale orders that were COMPLETED by this payment.
        if (newStatus !== 'PAID' && inv.saleOrders?.length) {
          await tx.saleOrder.updateMany({
            where: {
              id: { in: inv.saleOrders.map((s) => s.id) },
              status: 'COMPLETED',
            },
            data: { status: 'INVOICED', updatedBy: userId },
          });
        }
      }

      // Soft-handle linked Payment rows so they no longer count as live receipts.
      if (voucher.payments?.length) {
        await tx.payment.deleteMany({ where: { voucherId } });
      }

      if (allocationSum > 0) {
        await tx.customer.update({
          where: { id: voucher.customerId },
          data: { outstanding_credit: { increment: Math.round(allocationSum) } },
        });
      }
      if (advance > 0) {
        await tx.customer.update({
          where: { id: voucher.customerId },
          data: { advance_credit: { decrement: advance } },
        });
      }

      return tx.customerPaymentVoucher.update({
        where: { id: voucherId },
        data: {
          cancelledStatus: true,
          cancelledAt: new Date(),
          updatedBy: userId,
        },
        include: {
          customer: { select: { id: true, code: true, name: true } },
          bankLedger: { select: { id: true, ledgerName: true } },
          items: {
            include: { invoice: { select: { id: true, invoiceNo: true } } },
          },
        },
      });
    });
  }
}

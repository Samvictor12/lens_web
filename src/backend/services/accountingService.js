import prisma from '../config/prisma.js';
import { APIError } from '../middleware/errorHandler.js';
import { syncAfterPosting } from './ledgerYearBalance.js';

// ── Number generators ────────────────────────────────────────────────────────

async function generateTransactionNumber(dbClient = prisma) {
  const year = new Date().getFullYear();
  const prefix = `TXN-${year}-`;
  const last = await dbClient.financialTransaction.findFirst({
    where: { transactionNumber: { startsWith: prefix } },
    orderBy: { transactionNumber: 'desc' },
  });
  const next = last ? parseInt(last.transactionNumber.split('-').pop()) + 1 : 1;
  return `${prefix}${String(next).padStart(5, '0')}`;
}

export async function generateVoucherNumber() {
  const year = new Date().getFullYear();
  const prefix = `VPV-${year}-`;
  const last = await prisma.vendorPaymentVoucher.findFirst({
    where: { voucherNumber: { startsWith: prefix } },
    orderBy: { voucherNumber: 'desc' },
  });
  const next = last ? parseInt(last.voucherNumber.split('-').pop()) + 1 : 1;
  return `${prefix}${String(next).padStart(4, '0')}`;
}

export async function generateReceiptNumber() {
  const year = new Date().getFullYear();
  const prefix = `CRV-${year}-`;
  const last = await prisma.customerPaymentVoucher.findFirst({
    where: { receiptNumber: { startsWith: prefix } },
    orderBy: { receiptNumber: 'desc' },
  });
  const next = last ? parseInt(last.receiptNumber.split('-').pop()) + 1 : 1;
  return `${prefix}${String(next).padStart(4, '0')}`;
}

export async function generateExpenseNumber() {
  const year = new Date().getFullYear();
  const prefix = `EXP-${year}-`;
  const last = await prisma.expense.findFirst({
    where: { expenseNumber: { startsWith: prefix } },
    orderBy: { expenseNumber: 'desc' },
  });
  const next = last ? parseInt(last.expenseNumber.split('-').pop()) + 1 : 1;
  return `${prefix}${String(next).padStart(4, '0')}`;
}

export async function generateIndirectExpensePaymentVoucherNumber() {
  const year = new Date().getFullYear();
  const prefix = `IEPV-${year}-`;
  const last = await prisma.indirectExpensePaymentVoucher.findFirst({
    where: { voucherNumber: { startsWith: prefix } },
    orderBy: { voucherNumber: 'desc' },
  });
  const next = last ? parseInt(last.voucherNumber.split('-').pop()) + 1 : 1;
  return `${prefix}${String(next).padStart(4, '0')}`;
}

export async function generateIncomeNumber() {
  const year = new Date().getFullYear();
  const prefix = `INC-${year}-`;
  const last = await prisma.income.findFirst({
    where: { incomeNumber: { startsWith: prefix } },
    orderBy: { incomeNumber: 'desc' },
  });
  const next = last ? parseInt(last.incomeNumber.split('-').pop()) + 1 : 1;
  return `${prefix}${String(next).padStart(4, '0')}`;
}

// ── System ledger lookup by code ─────────────────────────────────────────────

async function getLedger(tx, code) {
  const ledger = await tx.ledger.findFirst({
    where: { ledgerCode: code, delete_status: false },
  });
  if (!ledger) throw new APIError(`System ledger ${code} not found. Run seed script.`, 500, 'LEDGER_NOT_FOUND');
  return ledger;
}

// ── Vendor/customer-owned ledger lookup ──────────────────────────────────────

async function getOwnedLedger(tx, owner, label) {
  // owner = vendor or customer row (must include ledgerId)
  if (!owner.ledgerId) {
    throw new APIError(
      `${label} ${owner.code || owner.id} has no ledger. Run backfill-vendor-customer-ledgers.js.`,
      500,
      'LEDGER_NOT_FOUND'
    );
  }
  const ledger = await tx.ledger.findUnique({ where: { id: owner.ledgerId } });
  if (!ledger) throw new APIError(`Ledger id ${owner.ledgerId} not found for ${label} ${owner.code || owner.id}`, 500, 'LEDGER_NOT_FOUND');
  return ledger;
}

// ── Balance calculation (double-entry rules) ─────────────────────────────────

function calculateNewBalance(ledgerType, currentBalance, entryType, amount) {
  const cur = parseFloat(currentBalance);
  const amt = parseFloat(amount);
  if (entryType === 'DEBIT') {
    return (ledgerType === 'ASSET' || ledgerType === 'EXPENSE') ? cur + amt : cur - amt;
  } else {
    return (ledgerType === 'LIABILITY' || ledgerType === 'INCOME' || ledgerType === 'EQUITY') ? cur + amt : cur - amt;
  }
}

// ── Core transaction poster ──────────────────────────────────────────────────

/**
 * Post a balanced double-entry financial transaction.
 * entries: [{ ledgerId, entryType: 'DEBIT'|'CREDIT', amount, description? }]
 * Must be called inside or outside an existing Prisma tx.
 */
export async function postTransaction(tx, { transactionType, referenceType, referenceId, referenceNumber, description, transactionDate, notes, transactionNumber }, entries, userId) {
  // Validate Dr = Cr
  let totalDr = 0, totalCr = 0;
  for (const e of entries) {
    if (e.entryType === 'DEBIT') totalDr += parseFloat(e.amount);
    else totalCr += parseFloat(e.amount);
  }
  if (Math.abs(totalDr - totalCr) > 0.01) {
    throw new APIError(`Transaction not balanced. Dr: ${totalDr}, Cr: ${totalCr}`, 400, 'UNBALANCED_TRANSACTION');
  }

  // Reject posting to group control / non-posting ledgers
  for (const e of entries) {
    const ledger = await tx.ledger.findUnique({ where: { id: e.ledgerId } });
    if (!ledger) throw new APIError(`Ledger id ${e.ledgerId} not found`, 500, 'LEDGER_NOT_FOUND');
    if (ledger.isGroupLedger || ledger.allowsDirectPosting === false) {
      throw new APIError(
        `Cannot post to control ledger ${ledger.ledgerCode}. Post to a sub-ledger instead.`,
        400,
        'NON_POSTING_LEDGER'
      );
    }
  }

  const txnNumber = transactionNumber || await generateTransactionNumber(tx);

  const txn = await tx.financialTransaction.create({
    data: {
      transactionNumber: txnNumber,
      transactionDate: transactionDate ? new Date(transactionDate) : new Date(),
      transactionType,
      referenceType: referenceType || null,
      referenceId: referenceId || null,
      referenceNumber: referenceNumber || null,
      description,
      totalAmount: totalDr,
      notes: notes || null,
      isPosted: true,
      createdBy: userId,
      entries: {
        create: entries.map(e => ({
          ledgerId: e.ledgerId,
          entryType: e.entryType,
          amount: parseFloat(e.amount),
          description: e.description || null,
          createdBy: userId,
        })),
      },
    },
    include: { entries: true },
  });

  // Update ledger running balances
  for (const entry of txn.entries) {
    const ledger = await tx.ledger.findUnique({ where: { id: entry.ledgerId } });
    if (!ledger) throw new APIError(`Ledger id ${entry.ledgerId} not found`, 500, 'LEDGER_NOT_FOUND');
    const newBalance = calculateNewBalance(ledger.ledgerType, ledger.currentBalance, entry.entryType, entry.amount);
    await tx.ledger.update({ where: { id: entry.ledgerId }, data: { currentBalance: newBalance } });

    if (ledger.parentLedgerId) {
      const parent = await tx.ledger.findUnique({ where: { id: ledger.parentLedgerId } });
      if (parent) {
        const parentNewBalance = calculateNewBalance(parent.ledgerType, parent.currentBalance, entry.entryType, entry.amount);
        await tx.ledger.update({ where: { id: parent.id }, data: { currentBalance: parentNewBalance } });
      }
    }
  }

  await syncAfterPosting(tx, txn.transactionDate);

  return txn;
}

// ── Specific auto-post functions ─────────────────────────────────────────────

/**
 * Auto-post on PO receipt save.
 * Dr Inventory (AC-1004), Dr GST Input (AC-1005 if tax > 0), Cr vendor's AP ledger (child of AC-2001)
 */
export async function postPurchaseReceipt(tx, { purchaseOrderId, poNumber, subtotal, taxAmount, totalValue, vendor }, userId) {
  const [inventoryLedger, apLedger] = await Promise.all([
    getLedger(tx, 'AC-1004'),
    getOwnedLedger(tx, vendor, 'Vendor'),
  ]);

  const entries = [
    { ledgerId: inventoryLedger.id, entryType: 'DEBIT', amount: subtotal, description: `PO receipt — ${poNumber}` },
    { ledgerId: apLedger.id, entryType: 'CREDIT', amount: totalValue, description: `Payable to vendor — ${poNumber}` },
  ];

  const tax = parseFloat(taxAmount || 0);
  if (tax > 0.001) {
    const gstInputLedger = await getLedger(tx, 'AC-1005');
    entries.splice(1, 0, { ledgerId: gstInputLedger.id, entryType: 'DEBIT', amount: tax, description: 'GST Input Credit' });
  }

  return postTransaction(tx, {
    transactionType: 'PURCHASE',
    referenceType: 'PURCHASE_ORDER',
    referenceId: purchaseOrderId,
    referenceNumber: poNumber,
    description: `Purchase receipt — ${poNumber}`,
  }, entries, userId);
}

/**
 * Auto-post on Vendor Bill (VendorInvoice) registration.
 * Dr Inventory (AC-1004) for totalAmount − taxAmount (subtotal + courier),
 * Dr GST Input (AC-1005 if tax > 0), Cr vendor's AP ledger (child of AC-2001)
 */
export async function postVendorInvoice(tx, { vendorInvoiceId, invoiceNumber, subtotal, taxAmount, totalAmount, vendor, transactionDate }, userId) {
  const [inventoryLedger, apLedger] = await Promise.all([
    getLedger(tx, 'AC-1004'),
    getOwnedLedger(tx, vendor, 'Vendor'),
  ]);

  const tax = parseFloat(taxAmount || 0);
  const total = parseFloat(totalAmount);
  const inventoryAmount = total - tax;

  const entries = [
    { ledgerId: inventoryLedger.id, entryType: 'DEBIT', amount: inventoryAmount, description: `Vendor bill — ${invoiceNumber}` },
    { ledgerId: apLedger.id, entryType: 'CREDIT', amount: total, description: `Payable to vendor — ${invoiceNumber}` },
  ];

  if (tax > 0.001) {
    const gstInputLedger = await getLedger(tx, 'AC-1005');
    entries.splice(1, 0, { ledgerId: gstInputLedger.id, entryType: 'DEBIT', amount: tax, description: 'GST Input Credit' });
  }

  return postTransaction(tx, {
    transactionType: 'PURCHASE',
    referenceType: 'VENDOR_INVOICE',
    referenceId: vendorInvoiceId,
    referenceNumber: invoiceNumber,
    description: `Vendor invoice — ${invoiceNumber}`,
    transactionDate,
  }, entries, userId);
}

/**
 * Sum OUTWARD_SALE unit costs for sale orders linked to an invoice.
 * Null unitPrice counts as 0.
 */
async function sumLinkedOutwardSaleCost(tx, invoiceId) {
  const orders = await tx.saleOrder.findMany({
    where: { invoiceId, deleteStatus: false },
    select: { id: true },
  });
  const saleOrderIds = orders.map((o) => o.id);
  if (!saleOrderIds.length) return 0;

  const rows = await tx.inventoryTransaction.findMany({
    where: { type: 'OUTWARD_SALE', saleOrderId: { in: saleOrderIds } },
    select: { unitPrice: true },
  });
  return rows.reduce((sum, row) => sum + (parseFloat(row.unitPrice) || 0), 0);
}

async function appendInventoryCogsEntries(tx, entries, { invoiceId, invoiceNo, reverse = false }) {
  const cost = await sumLinkedOutwardSaleCost(tx, invoiceId);
  if (cost < 0.01) return entries;

  const [cogsLedger, inventoryLedger] = await Promise.all([
    getLedger(tx, 'AC-4001'),
    getLedger(tx, 'AC-1004'),
  ]);
  const amount = Math.round(cost * 100) / 100;
  if (reverse) {
    entries.push(
      { ledgerId: inventoryLedger.id, entryType: 'DEBIT', amount, description: `Inventory restoration — ${invoiceNo}` },
      { ledgerId: cogsLedger.id, entryType: 'CREDIT', amount, description: `COGS reversal — ${invoiceNo}` },
    );
  } else {
    entries.push(
      { ledgerId: cogsLedger.id, entryType: 'DEBIT', amount, description: `COGS — ${invoiceNo}` },
      { ledgerId: inventoryLedger.id, entryType: 'CREDIT', amount, description: `Inventory issued — ${invoiceNo}` },
    );
  }
  return entries;
}

/**
 * Auto-post on Invoice issue.
 * Dr customer's AR ledger (child of AC-1003), Cr Sales Revenue (AC-3001), Cr GST Output (AC-2003 if tax > 0).
 * If linked OUTWARD_SALE cost >= 0.01: Dr AC-4001 Purchase/COGS, Cr AC-1004 Inventory/Stock.
 */
export async function postInvoice(tx, { invoiceId, invoiceNo, totalAmount, taxAmount, customer, transactionDate }, userId) {
  const [arLedger, salesLedger] = await Promise.all([
    getOwnedLedger(tx, customer, 'Customer'),
    getLedger(tx, 'AC-3001'),
  ]);

  const tax = parseFloat(taxAmount || 0);
  const net = parseFloat(totalAmount) - tax;

  const entries = [
    { ledgerId: arLedger.id, entryType: 'DEBIT', amount: parseFloat(totalAmount), description: `Invoice raised — ${invoiceNo}` },
    { ledgerId: salesLedger.id, entryType: 'CREDIT', amount: net, description: `Sales revenue — ${invoiceNo}` },
  ];

  if (tax > 0.001) {
    const gstOutputLedger = await getLedger(tx, 'AC-2003');
    entries.push({ ledgerId: gstOutputLedger.id, entryType: 'CREDIT', amount: tax, description: 'GST Output Collected' });
  }

  await appendInventoryCogsEntries(tx, entries, { invoiceId, invoiceNo, reverse: false });

  return postTransaction(tx, {
    transactionType: 'SALE',
    referenceType: 'INVOICE',
    referenceId: invoiceId,
    referenceNumber: invoiceNo,
    description: `Invoice — ${invoiceNo}`,
    transactionDate,
  }, entries, userId);
}

/**
 * Reverse a previously posted invoice (on cancel).
 * Dr Sales Revenue (AC-3001), Dr GST Output (AC-2003 if tax > 0), Cr customer's AR ledger.
 * Reverses COGS+Inventory when those lines were posted (same OUTWARD_SALE cost rule).
 */
export async function reverseInvoice(tx, { invoiceId, invoiceNo, totalAmount, taxAmount, customer, transactionDate }, userId) {
  const [arLedger, salesLedger] = await Promise.all([
    getOwnedLedger(tx, customer, 'Customer'),
    getLedger(tx, 'AC-3001'),
  ]);

  const tax = parseFloat(taxAmount || 0);
  const net = parseFloat(totalAmount) - tax;

  const entries = [
    { ledgerId: salesLedger.id, entryType: 'DEBIT', amount: net, description: `Sales revenue reversal — ${invoiceNo}` },
    { ledgerId: arLedger.id, entryType: 'CREDIT', amount: parseFloat(totalAmount), description: `Invoice reversal — ${invoiceNo}` },
  ];

  if (tax > 0.001) {
    const gstOutputLedger = await getLedger(tx, 'AC-2003');
    entries.splice(1, 0, { ledgerId: gstOutputLedger.id, entryType: 'DEBIT', amount: tax, description: 'GST Output reversal' });
  }

  await appendInventoryCogsEntries(tx, entries, { invoiceId, invoiceNo, reverse: true });

  return postTransaction(tx, {
    transactionType: 'JOURNAL',
    referenceType: 'INVOICE',
    referenceId: invoiceId,
    referenceNumber: invoiceNo,
    description: `Invoice reversal — ${invoiceNo}`,
    transactionDate,
  }, entries, userId);
}

/**
 * Auto-post on client payment received.
 * Dr Cash/Bank (bankLedgerId), Cr customer's AR ledger (child of AC-1003)
 */
export async function postClientPayment(tx, { invoiceId, invoiceNo, amount, bankLedgerId, customer }, userId) {
  const [bankLedger, arLedger] = await Promise.all([
    tx.ledger.findUnique({ where: { id: bankLedgerId } }),
    getOwnedLedger(tx, customer, 'Customer'),
  ]);
  if (!bankLedger) throw new APIError('Selected bank/cash ledger not found', 400, 'LEDGER_NOT_FOUND');

  return postTransaction(tx, {
    transactionType: 'RECEIPT',
    referenceType: 'INVOICE',
    referenceId: invoiceId,
    referenceNumber: invoiceNo,
    description: `Payment received — ${invoiceNo}`,
  }, [
    { ledgerId: bankLedger.id, entryType: 'DEBIT', amount, description: `Client payment — ${invoiceNo}` },
    { ledgerId: arLedger.id, entryType: 'CREDIT', amount, description: `AR cleared — ${invoiceNo}` },
  ], userId);
}

/**
 * Auto-post on customer payment receipt voucher.
 * Dr Cash/Bank (bankLedgerId), Cr customer's AR ledger (child of AC-1003)
 */
export async function postCustomerPaymentReceipt(tx, { voucherId, receiptNumber, totalAmount, bankLedgerId, customer, transactionDate }, userId) {
  const [bankLedger, arLedger] = await Promise.all([
    tx.ledger.findUnique({ where: { id: bankLedgerId } }),
    getOwnedLedger(tx, customer, 'Customer'),
  ]);
  if (!bankLedger) throw new APIError('Selected bank/cash ledger not found', 400, 'LEDGER_NOT_FOUND');

  return postTransaction(tx, {
    transactionType: 'RECEIPT',
    referenceType: 'RECEIPT',
    referenceId: voucherId,
    referenceNumber: receiptNumber,
    description: `Customer payment receipt — ${receiptNumber}`,
    transactionDate,
  }, [
    { ledgerId: bankLedger.id, entryType: 'DEBIT', amount: totalAmount, description: `Receipt — ${receiptNumber}` },
    { ledgerId: arLedger.id, entryType: 'CREDIT', amount: totalAmount, description: `AR cleared — ${receiptNumber}` },
  ], userId);
}

/**
 * AR clearance when allocating invoices from customer advance (no new cash).
 * Offsets against AC-5002 (same pattern as customer opening balance adjustments).
 */
export async function postCustomerAdvanceApplied(
  tx,
  { voucherId, receiptNumber, amount, customer, transactionDate },
  userId
) {
  const [arLedger, equityLedger] = await Promise.all([
    getOwnedLedger(tx, customer, 'Customer'),
    getLedger(tx, 'AC-5002'),
  ]);

  return postTransaction(
    tx,
    {
      transactionType: 'JOURNAL',
      referenceType: 'RECEIPT',
      referenceId: voucherId,
      referenceNumber: receiptNumber,
      description: `Customer advance applied — ${receiptNumber}`,
      transactionDate,
    },
    [
      {
        ledgerId: equityLedger.id,
        entryType: 'DEBIT',
        amount,
        description: `Advance applied — ${receiptNumber}`,
      },
      {
        ledgerId: arLedger.id,
        entryType: 'CREDIT',
        amount,
        description: `AR cleared from advance — ${receiptNumber}`,
      },
    ],
    userId
  );
}

/**
 * Auto-post on vendor payment voucher.
 * Dr vendor's AP ledger (child of AC-2001), Cr Cash/Bank (bankLedgerId)
 */
export async function postVendorPayment(tx, { voucherId, voucherNumber, totalAmount, bankLedgerId, vendor, transactionDate }, userId) {
  const [apLedger, bankLedger] = await Promise.all([
    getOwnedLedger(tx, vendor, 'Vendor'),
    tx.ledger.findUnique({ where: { id: bankLedgerId } }),
  ]);
  if (!bankLedger) throw new APIError('Selected bank/cash ledger not found', 400, 'LEDGER_NOT_FOUND');

  return postTransaction(tx, {
    transactionType: 'PAYMENT',
    referenceType: 'PURCHASE_ORDER',
    referenceId: voucherId,
    referenceNumber: voucherNumber,
    description: `Vendor payment — ${voucherNumber}`,
    transactionDate,
  }, [
    { ledgerId: apLedger.id, entryType: 'DEBIT', amount: totalAmount, description: `AP reduced — ${voucherNumber}` },
    { ledgerId: bankLedger.id, entryType: 'CREDIT', amount: totalAmount, description: `Payment from ${bankLedger.ledgerName}` },
  ], userId);
}

/**
 * Mark indirect expense — accrual only (no bank movement).
 * Dr expense category ledger, Cr selected liability posting ledger.
 */
export async function postIndirectExpenseAccrual(
  tx,
  { expenseId, expenseNumber, amount, categoryLedgerId, liabilityLedgerId, description, transactionDate },
  userId
) {
  const [expLedger, liabilityLedger] = await Promise.all([
    tx.ledger.findUnique({ where: { id: categoryLedgerId } }),
    tx.ledger.findUnique({ where: { id: liabilityLedgerId } }),
  ]);
  if (!expLedger) throw new APIError('Expense category ledger not found', 400, 'LEDGER_NOT_FOUND');
  if (!liabilityLedger) throw new APIError('Liability ledger not found', 400, 'LEDGER_NOT_FOUND');
  if (liabilityLedger.delete_status || !liabilityLedger.active_status) {
    throw new APIError('Liability ledger is inactive', 400, 'LEDGER_INACTIVE');
  }
  if (!liabilityLedger.allowsDirectPosting || liabilityLedger.isGroupLedger) {
    throw new APIError('Liability ledger does not allow direct posting', 400, 'LEDGER_NOT_POSTABLE');
  }
  if (liabilityLedger.ledgerType !== 'LIABILITY') {
    throw new APIError('Selected ledger is not a liability account', 400, 'INVALID_LEDGER_TYPE');
  }

  return postTransaction(
    tx,
    {
      transactionType: 'JOURNAL',
      referenceType: 'MANUAL',
      referenceId: expenseId,
      referenceNumber: expenseNumber,
      description: description || `Indirect expense accrual — ${expenseNumber}`,
      transactionDate,
    },
    [
      { ledgerId: expLedger.id, entryType: 'DEBIT', amount, description: `Expense — ${description}` },
      { ledgerId: liabilityLedger.id, entryType: 'CREDIT', amount, description: `Liability accrued — ${expenseNumber}` },
    ],
    userId
  );
}

/**
 * Pay indirect expense bill — Dr liability ledger, Cr bank/cash.
 */
export async function postIndirectExpensePayment(
  tx,
  { voucherId, voucherNumber, totalAmount, bankLedgerId, liabilityLedgerId, transactionDate },
  userId
) {
  const [liabilityLedger, bankLedger] = await Promise.all([
    tx.ledger.findUnique({ where: { id: liabilityLedgerId } }),
    tx.ledger.findUnique({ where: { id: bankLedgerId } }),
  ]);
  if (!liabilityLedger) throw new APIError('Liability ledger not found', 400, 'LEDGER_NOT_FOUND');
  if (!bankLedger) throw new APIError('Selected bank/cash ledger not found', 400, 'LEDGER_NOT_FOUND');

  return postTransaction(
    tx,
    {
      transactionType: 'PAYMENT',
      referenceType: 'MANUAL',
      referenceId: voucherId,
      referenceNumber: voucherNumber,
      description: `Indirect expense payment — ${voucherNumber}`,
      transactionDate,
    },
    [
      { ledgerId: liabilityLedger.id, entryType: 'DEBIT', amount: totalAmount, description: `Liability reduced — ${voucherNumber}` },
      { ledgerId: bankLedger.id, entryType: 'CREDIT', amount: totalAmount, description: `Payment from ${bankLedger.ledgerName}` },
    ],
    userId
  );
}

/**
 * Mark vendor indirect expense — accrual only (no bank movement).
 * Dr expense category ledger, Cr vendor AP ledger.
 * @deprecated Use postIndirectExpenseAccrual for liability-ledger-centric indirect expenses.
 */
export async function postVendorExpenseAccrual(
  tx,
  { expenseId, expenseNumber, amount, categoryLedgerId, vendor, description },
  userId
) {
  const [expLedger, apLedger] = await Promise.all([
    tx.ledger.findUnique({ where: { id: categoryLedgerId } }),
    getOwnedLedger(tx, vendor, 'Vendor'),
  ]);
  if (!expLedger) throw new APIError('Expense category ledger not found', 400, 'LEDGER_NOT_FOUND');

  return postTransaction(
    tx,
    {
      transactionType: 'JOURNAL',
      referenceType: 'MANUAL',
      referenceId: expenseId,
      referenceNumber: expenseNumber,
      description: description || `Vendor expense accrual — ${expenseNumber}`,
    },
    [
      { ledgerId: expLedger.id, entryType: 'DEBIT', amount, description: `Expense — ${description}` },
      { ledgerId: apLedger.id, entryType: 'CREDIT', amount, description: `AP accrued — ${expenseNumber}` },
    ],
    userId
  );
}

/**
 * Auto-post on expense creation.
 * Dr [category ledger], Cr Cash/Bank (bankLedgerId)
 */
export async function postExpense(tx, { expenseId, expenseNumber, amount, categoryLedgerId, bankLedgerId, description, transactionDate }, userId) {
  const [expLedger, bankLedger] = await Promise.all([
    tx.ledger.findUnique({ where: { id: categoryLedgerId } }),
    tx.ledger.findUnique({ where: { id: bankLedgerId } }),
  ]);
  if (!expLedger) throw new APIError('Expense category ledger not found', 400, 'LEDGER_NOT_FOUND');
  if (!bankLedger) throw new APIError('Bank/cash ledger not found', 400, 'LEDGER_NOT_FOUND');

  return postTransaction(tx, {
    transactionType: 'JOURNAL',
    referenceType: 'MANUAL',
    referenceId: expenseId,
    referenceNumber: expenseNumber,
    description: description || `Expense — ${expenseNumber}`,
    transactionDate,
  }, [
    { ledgerId: expLedger.id, entryType: 'DEBIT', amount, description: `Expense — ${description}` },
    { ledgerId: bankLedger.id, entryType: 'CREDIT', amount, description: `Paid from ${bankLedger.ledgerName}` },
  ], userId);
}

/**
 * Auto-post on income creation.
 * Dr To (Cash/Bank), Cr From (Capital for Income, Loans for Loan).
 */
export async function postIncome(tx, { incomeId, incomeNumber, amount, fromLedgerId, toLedgerId, description, transactionDate, fromKind }, userId) {
  if (!fromLedgerId || !toLedgerId) {
    throw new APIError('fromLedgerId and toLedgerId are required', 400, 'VALIDATION_ERROR');
  }
  if (parseInt(fromLedgerId, 10) === parseInt(toLedgerId, 10)) {
    throw new APIError('From and To ledgers must be different', 400, 'SAME_LEDGER');
  }

  const CASH_BANK_GROUPS = ['GRP-CASH', 'GRP-BANK'];
  const CASH_BANK_CODES = ['AC-1001', 'AC-1002'];
  const FROM_GROUPS = fromKind === 'LOANS'
    ? { groups: ['GRP-LOANS'], codes: ['AC-2004'], label: 'Loans' }
    : { groups: ['GRP-CAPITAL'], codes: ['AC-5001', 'AC-5002'], label: 'Capital' };

  const [fromLedger, toLedger] = await Promise.all([
    tx.ledger.findUnique({
      where: { id: parseInt(fromLedgerId, 10) },
      include: { accountGroup: { select: { groupCode: true } } },
    }),
    tx.ledger.findUnique({
      where: { id: parseInt(toLedgerId, 10) },
      include: { accountGroup: { select: { groupCode: true } } },
    }),
  ]);
  if (!fromLedger) throw new APIError('From ledger not found', 400, 'LEDGER_NOT_FOUND');
  if (!toLedger) throw new APIError('To ledger not found', 400, 'LEDGER_NOT_FOUND');

  for (const [label, ledger] of [['From', fromLedger], ['To', toLedger]]) {
    if (ledger.delete_status || !ledger.active_status) {
      throw new APIError(`${label} ledger is inactive`, 400, 'LEDGER_INACTIVE');
    }
    if (!ledger.allowsDirectPosting || ledger.isGroupLedger) {
      throw new APIError(`${label} ledger does not allow direct posting`, 400, 'LEDGER_NOT_POSTABLE');
    }
  }

  const toGroup = toLedger.accountGroup?.groupCode;
  const toOk =
    (toGroup && CASH_BANK_GROUPS.includes(toGroup)) ||
    (!toGroup && CASH_BANK_CODES.includes(toLedger.ledgerCode));
  if (!toOk) {
    throw new APIError('To ledger must be under Cash or Bank', 400, 'LEDGER_GROUP_INVALID');
  }

  const fromGroup = fromLedger.accountGroup?.groupCode;
  const fromOk =
    (fromGroup && FROM_GROUPS.groups.includes(fromGroup)) ||
    (!fromGroup && FROM_GROUPS.codes.includes(fromLedger.ledgerCode));
  if (!fromOk) {
    throw new APIError(
      `From ledger must be under ${FROM_GROUPS.label}`,
      400,
      'LEDGER_GROUP_INVALID'
    );
  }

  return postTransaction(tx, {
    transactionType: 'JOURNAL',
    referenceType: 'INCOME',
    referenceId: incomeId,
    referenceNumber: incomeNumber,
    description: description || `Income — ${incomeNumber}`,
    transactionDate,
  }, [
    { ledgerId: toLedger.id, entryType: 'DEBIT', amount, description: `To ${toLedger.ledgerName}` },
    { ledgerId: fromLedger.id, entryType: 'CREDIT', amount, description: `From ${fromLedger.ledgerName}` },
  ], userId);
}

/**
 * Auto-post on customer Credit Note (M4). Reduces AR balance.
 * Dr Sales Revenue (AC-3001) [net], Dr GST Output (AC-2003) [tax, if any], Cr customer's AR ledger [gross]
 */
export async function postCreditNote(tx, { creditNoteId, noteNumber, amount, taxAmount, customer }, userId) {
  const [arLedger, salesLedger] = await Promise.all([
    getOwnedLedger(tx, customer, 'Customer'),
    getLedger(tx, 'AC-3001'),
  ]);

  const tax = parseFloat(taxAmount || 0);
  const gross = parseFloat(amount);
  const net = gross - tax;

  const entries = [
    { ledgerId: salesLedger.id, entryType: 'DEBIT', amount: net, description: `Credit note — ${noteNumber}` },
    { ledgerId: arLedger.id, entryType: 'CREDIT', amount: gross, description: `AR reduced — ${noteNumber}` },
  ];

  if (tax > 0.001) {
    const gstOutputLedger = await getLedger(tx, 'AC-2003');
    entries.splice(1, 0, { ledgerId: gstOutputLedger.id, entryType: 'DEBIT', amount: tax, description: 'GST Output reversal' });
  }

  return postTransaction(tx, {
    transactionType: 'JOURNAL',
    referenceType: 'CREDIT_NOTE',
    referenceId: creditNoteId,
    referenceNumber: noteNumber,
    description: `Credit note — ${noteNumber}`,
  }, entries, userId);
}

/**
 * Auto-post on customer Debit Note (M4). Increases AR balance.
 * Dr customer's AR ledger [gross], Cr Sales Revenue (AC-3001) [net], Cr GST Output (AC-2003) [tax, if any]
 */
export async function postDebitNote(tx, { debitNoteId, noteNumber, amount, taxAmount, customer }, userId) {
  const [arLedger, salesLedger] = await Promise.all([
    getOwnedLedger(tx, customer, 'Customer'),
    getLedger(tx, 'AC-3001'),
  ]);

  const tax = parseFloat(taxAmount || 0);
  const gross = parseFloat(amount);
  const net = gross - tax;

  const entries = [
    { ledgerId: arLedger.id, entryType: 'DEBIT', amount: gross, description: `Debit note — ${noteNumber}` },
    { ledgerId: salesLedger.id, entryType: 'CREDIT', amount: net, description: `Debit note — ${noteNumber}` },
  ];

  if (tax > 0.001) {
    const gstOutputLedger = await getLedger(tx, 'AC-2003');
    entries.push({ ledgerId: gstOutputLedger.id, entryType: 'CREDIT', amount: tax, description: 'GST Output on debit note' });
  }

  return postTransaction(tx, {
    transactionType: 'JOURNAL',
    referenceType: 'DEBIT_NOTE',
    referenceId: debitNoteId,
    referenceNumber: noteNumber,
    description: `Debit note — ${noteNumber}`,
  }, entries, userId);
}

/**
 * Auto-post on vendor Credit Note (M5). Reduces vendor AP balance.
 * Dr vendor's AP ledger [gross], Cr Inventory (AC-1004) [net], Cr GST Input (AC-1005) [tax, if any]
 */
export async function postVendorCreditNote(tx, { creditNoteId, noteNumber, amount, taxAmount, vendor }, userId) {
  const [apLedger, inventoryLedger] = await Promise.all([
    getOwnedLedger(tx, vendor, 'Vendor'),
    getLedger(tx, 'AC-1004'),
  ]);

  const tax = parseFloat(taxAmount || 0);
  const gross = parseFloat(amount);
  const net = gross - tax;

  const entries = [
    { ledgerId: apLedger.id, entryType: 'DEBIT', amount: gross, description: `Vendor credit note — ${noteNumber}` },
    { ledgerId: inventoryLedger.id, entryType: 'CREDIT', amount: net, description: `Vendor credit note — ${noteNumber}` },
  ];

  if (tax > 0.001) {
    const gstInputLedger = await getLedger(tx, 'AC-1005');
    entries.push({ ledgerId: gstInputLedger.id, entryType: 'CREDIT', amount: tax, description: 'GST Input reversal' });
  }

  return postTransaction(tx, {
    transactionType: 'JOURNAL',
    referenceType: 'VENDOR_CREDIT_NOTE',
    referenceId: creditNoteId,
    referenceNumber: noteNumber,
    description: `Vendor credit note — ${noteNumber}`,
  }, entries, userId);
}

/**
 * Auto-post on vendor Debit Note (M5). Increases vendor AP balance.
 * Dr Inventory (AC-1004) [net], Dr GST Input (AC-1005) [tax, if any], Cr vendor's AP ledger [gross]
 */
export async function postVendorDebitNote(tx, { debitNoteId, noteNumber, amount, taxAmount, vendor }, userId) {
  const [apLedger, inventoryLedger] = await Promise.all([
    getOwnedLedger(tx, vendor, 'Vendor'),
    getLedger(tx, 'AC-1004'),
  ]);

  const tax = parseFloat(taxAmount || 0);
  const gross = parseFloat(amount);
  const net = gross - tax;

  const entries = [
    { ledgerId: inventoryLedger.id, entryType: 'DEBIT', amount: net, description: `Vendor debit note — ${noteNumber}` },
    { ledgerId: apLedger.id, entryType: 'CREDIT', amount: gross, description: `Vendor debit note — ${noteNumber}` },
  ];

  if (tax > 0.001) {
    const gstInputLedger = await getLedger(tx, 'AC-1005');
    entries.splice(1, 0, { ledgerId: gstInputLedger.id, entryType: 'DEBIT', amount: tax, description: 'GST Input on debit note' });
  }

  return postTransaction(tx, {
    transactionType: 'JOURNAL',
    referenceType: 'VENDOR_DEBIT_NOTE',
    referenceId: debitNoteId,
    referenceNumber: noteNumber,
    description: `Vendor debit note — ${noteNumber}`,
  }, entries, userId);
}

/**
 * Post a reversing transaction (negates a previous posting).
 * Swaps DEBIT↔CREDIT on all entries of the original transaction.
 */
export async function postReversingTransaction(tx, originalTxnId, userId, note) {
  const original = await tx.financialTransaction.findUnique({
    where: { id: originalTxnId },
    include: { entries: true },
  });
  if (!original) throw new APIError('Original transaction not found', 404, 'TXN_NOT_FOUND');

  const reversedEntries = original.entries.map(e => ({
    ledgerId: e.ledgerId,
    entryType: e.entryType === 'DEBIT' ? 'CREDIT' : 'DEBIT',
    amount: parseFloat(e.amount),
    description: `Reversal: ${e.description || ''}`,
  }));

  return postTransaction(tx, {
    transactionType: original.transactionType,
    referenceType: original.referenceType,
    referenceId: original.referenceId,
    referenceNumber: original.referenceNumber,
    description: `REVERSAL of ${original.transactionNumber} — ${note || ''}`,
  }, reversedEntries, userId);
}

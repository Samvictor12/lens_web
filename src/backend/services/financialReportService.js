import prisma from '../config/prisma.js';
import { APIError } from '../middleware/errorHandler.js';
import { AccountGroupService } from './accountGroupService.js';
import { LedgerService } from './ledgerService.js';
import InventoryService from './inventory.service.js';
import {
  aggregateCollectionByCustomer,
  isInvoiceCollectible,
  monthEndCollectibleTotal,
} from './collectionByCustomer.js';
import {
  parseInvoiceCalendarDate,
  parseIsoDateOnly,
  localDayBounds,
  currentFinancialYear,
  currentCalendarMonth,
  resolveDashboardMonthRange,
  resolveFinancialYear,
  priorEqualWindow,
  monthsOverlappingRange,
} from '../utils/calendarDate.js';
import {
  ensureLedgerYearBalances,
  storedYearOpening,
  fyRangeKeys,
  fyOfDayKey,
  localDayKey,
  signedAmount,
  flattenEntry,
  openingEntriesOmitted,
  entryCountsInMovement,
  cutoffBalanceMap,
  profitAsOf,
  roundMoney,
} from './ledgerYearBalance.js';

const accountGroupService = new AccountGroupService();
const ledgerService = new LedgerService();
const inventoryService = new InventoryService();

const EXPAND_TRIAL_BALANCE_GROUPS = new Set(['GRP-SUNDRY-DEBTORS', 'GRP-SUNDRY-CREDITORS']);

function addCurrentYearProfit(section, profit) {
  const amount = roundMoney(profit);
  if (!section || Math.abs(amount) < 0.005) return;
  const line = {
    ledgerCode: 'CY-PROFIT',
    ledgerName: 'Current year profit',
    balance: amount.toFixed(2),
  };
  const add = (node) => {
    const code = node.groupCode || node.group?.groupCode;
    if (code === 'GRP-CAPITAL') {
      node.totalBalance = (parseFloat(node.totalBalance || 0) + amount).toFixed(2);
      node.ledgers = [...(node.ledgers || []), line];
      return true;
    }
    for (const child of node.childGroups || []) {
      if (add(child)) {
        node.totalBalance = (parseFloat(node.totalBalance || 0) + amount).toFixed(2);
        return true;
      }
    }
    return false;
  };
  if (!add(section)) {
    section.totalBalance = (parseFloat(section.totalBalance || 0) + amount).toFixed(2);
    section.ledgers = [...(section.ledgers || []), line];
  }
}

function findSummaryGroupByCode(childGroups, code) {
  for (const child of childGroups || []) {
    if (child.group?.groupCode === code) return child;
    const nested = findSummaryGroupByCode(child.childGroups, code);
    if (nested) return nested;
  }
  return null;
}

function toIsoDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function marginRatio(profit, income) {
  const base = coerceNumber(income);
  if (base === 0) return null;
  return Math.round((coerceNumber(profit) / base) * 10000) / 10000;
}

function readPnlMonth(pnl) {
  const income = pnl?.income?.total;
  return {
    sales: round2(income),
    costOfGoods: round2(pnl?.costOfGoodsSold?.total),
    grossProfit: round2(pnl?.grossProfit),
    operatingExpenses: round2(pnl?.operatingExpenses?.total),
    netProfit: round2(pnl?.netProfit),
    grossMarginPct: marginRatio(pnl?.grossProfit, income),
    netMarginPct: marginRatio(pnl?.netProfit, income),
  };
}

/** Coerce Prisma Decimal / string / number so KPI addends never become NaN. */
export function coerceNumber(n) {
  if (n == null || n === '') return 0;
  if (typeof n === 'object') {
    if (typeof n.toNumber === 'function') {
      const v = n.toNumber();
      return Number.isFinite(v) ? v : 0;
    }
    if (typeof n.toString === 'function') {
      const v = parseFloat(n.toString());
      return Number.isFinite(v) ? v : 0;
    }
  }
  const v = parseFloat(n);
  return Number.isFinite(v) ? v : 0;
}

function round2(n) {
  return Math.round(coerceNumber(n) * 100) / 100;
}

function allocationMap(rows, idField) {
  const map = new Map();
  for (const row of rows || []) {
    const id = row[idField];
    if (id == null) continue;
    map.set(id, (map.get(id) || 0) + coerceNumber(row._sum?.allocatedAmount));
  }
  return map;
}

function openAmount(total, paid) {
  return Math.max(0, coerceNumber(total) - coerceNumber(paid));
}

const postedThrough = (asOfEnd) => ({
  delete_status: false,
  cancelledStatus: false,
  paymentDate: { lte: asOfEnd },
});

function documentDayFilter(dateField, dayStart, dayEnd) {
  return {
    OR: [
      { [dateField]: { gte: dayStart, lte: dayEnd } },
      { createdAt: { gte: dayStart, lte: dayEnd } },
    ],
  };
}

function dateRange(from, to) {
  if (!from && !to) return undefined;
  return {
    ...(from && { gte: new Date(from) }),
    ...(to && { lte: new Date(new Date(to).setHours(23, 59, 59, 999)) }),
  };
}

function applyLedgerEntryBalance(running, entryType, amt, isDebitNormal) {
  if (entryType === 'DEBIT') return isDebitNormal ? running + amt : running - amt;
  return isDebitNormal ? running - amt : running + amt;
}

function ledgerStatementTxnDateFilter(from, to) {
  if (!from && !to) return { fromStart: null, txnDate: undefined };
  const fromParsed = from ? parseInvoiceCalendarDate(from) : null;
  const toParsed = to ? parseInvoiceCalendarDate(to) : null;
  const fromStart = fromParsed ? localDayBounds(fromParsed).start : null;
  const toEnd = toParsed ? localDayBounds(toParsed).end : null;
  const txnDate = {
    ...(fromStart && { gte: fromStart }),
    ...(toEnd && { lte: toEnd }),
  };
  return {
    fromStart,
    txnDate: Object.keys(txnDate).length ? txnDate : undefined,
  };
}

function readOptionalId(value) {
  if (value == null || String(value).trim() === '') return null;
  const n = Number(String(value).trim());
  if (!Number.isInteger(n) || n <= 0) throw new APIError('Invalid id', 400, 'VALIDATION_ERROR');
  return n;
}

function idIn(ids) {
  return { in: ids.length ? ids : [-1] };
}

/** Posted transactions for the customer and/or product. Null when both are blank. */
async function commercialDocumentScope(customerId, productId) {
  if (!customerId && !productId) return null;
  const invoiceWhere = { deleteStatus: false };
  if (customerId) invoiceWhere.customerId = customerId;
  if (productId) invoiceWhere.saleOrders = { some: { lens_id: productId } };

  const saleWhere = {};
  if (customerId) saleWhere.customerId = customerId;
  if (productId) saleWhere.lens_id = productId;

  const voucherWhere = { delete_status: false, cancelledStatus: false };
  if (customerId) voucherWhere.customerId = customerId;
  if (productId) {
    voucherWhere.items = { some: { invoice: { saleOrders: { some: { lens_id: productId } } } } };
  }

  const noteWhere = {};
  if (customerId) noteWhere.customerId = customerId;
  if (productId) noteWhere.invoice = { saleOrders: { some: { lens_id: productId } } };

  const [invoices, saleOrders, vouchers, creditNotes, debitNotes] = await Promise.all([
    prisma.invoice.findMany({ where: invoiceWhere, select: { id: true } }),
    prisma.saleOrder.findMany({ where: saleWhere, select: { id: true } }),
    prisma.customerPaymentVoucher.findMany({ where: voucherWhere, select: { id: true } }),
    prisma.creditNote.findMany({ where: noteWhere, select: { id: true } }),
    prisma.debitNote.findMany({ where: noteWhere, select: { id: true } }),
  ]);
  const ids = (rows) => (rows || []).map((row) => row.id);
  return {
    OR: [
      { referenceType: 'INVOICE', referenceId: idIn(ids(invoices)) },
      { referenceType: 'SALE_ORDER', referenceId: idIn(ids(saleOrders)) },
      { referenceType: 'RECEIPT', referenceId: idIn(ids(vouchers)) },
      { referenceType: 'CREDIT_NOTE', referenceId: idIn(ids(creditNotes)) },
      { referenceType: 'DEBIT_NOTE', referenceId: idIn(ids(debitNotes)) },
    ],
  };
}

function postedTransaction(txnDateFilter, scope) {
  if (!txnDateFilter && !scope) return undefined;
  return {
    ...(txnDateFilter && { transactionDate: txnDateFilter }),
    isPosted: true,
    ...(scope || {}),
  };
}

function receiptWhere(from, to, customerId, productId) {
  return {
    delete_status: false,
    cancelledStatus: false,
    paymentDate: { gte: from, lte: to },
    ...(customerId ? { customerId } : {}),
    ...(productId
      ? { items: { some: { invoice: { saleOrders: { some: { lens_id: productId } } } } } }
      : {}),
  };
}

function commercialInvoiceWhere(customerId, productId) {
  return {
    ...(customerId ? { customerId } : {}),
    ...(productId ? { saleOrders: { some: { lens_id: productId } } } : {}),
  };
}

async function sumEntriesByLedgerType(types, entryType, txnDateFilter, scope) {
  const transaction = postedTransaction(txnDateFilter, scope);
  return prisma.transactionEntry.groupBy({
    by: ['ledgerId'],
    where: {
      entryType,
      ledger: { ledgerType: { in: types }, delete_status: false },
      ...(transaction && { transaction }),
    },
    _sum: { amount: true },
  });
}

export class FinancialReportService {

  // ── P&L ─────────────────────────────────────────────────────

  async getProfitLoss({ from, to, customerId, productId } = {}) {
    const customer = readOptionalId(customerId);
    const product = readOptionalId(productId);
    const scope = await commercialDocumentScope(customer, product);
    const fromBlank = from == null || String(from).trim() === '';
    const toBlank = to == null || String(to).trim() === '';
    let rangeFrom = from;
    let rangeTo = to;
    if (fromBlank && toBlank) {
      const fy = currentFinancialYear();
      rangeFrom = fy.from;
      rangeTo = fy.to;
    }
    const filter = rangeFrom || rangeTo ? dateRange(rangeFrom, rangeTo) : undefined;

    // Fetch all relevant ledgers
    const ledgers = await prisma.ledger.findMany({
      where: { delete_status: false, ledgerType: { in: ['INCOME', 'EXPENSE'] }, isGroupLedger: false },
      select: {
        id: true, ledgerCode: true, ledgerName: true, ledgerType: true, accountGroupId: true,
        accountGroup: { select: { pnlClassification: true } },
      },
    });
    // Ledger → expenseType map, to partition EXPENSE ledgers into Direct (COGS) vs Indirect (Opex)
    const expenseCategoryLedgers = await prisma.expenseCategory.findMany({
      where: { ledger_id: { not: null } },
      select: { ledger_id: true, expenseType: true },
    });
    const directLedgerIds = new Set(
      expenseCategoryLedgers.filter(c => c.expenseType === 'DIRECT').map(c => c.ledger_id)
    );

    const isDirectExpense = (l) => {
      const cls = l.accountGroup?.pnlClassification;
      if (cls === 'DIRECT_EXPENSE') return true;
      if (cls === 'INDIRECT_EXPENSE') return false;
      return directLedgerIds.has(l.id);
    };
    const gstInputLedger = await prisma.ledger.findFirst({ where: { ledgerCode: 'AC-1005' } });
    const gstOutputLedger = await prisma.ledger.findFirst({ where: { ledgerCode: 'AC-2003' } });

    // Aggregate: INCOME ledgers = CREDIT entries
    const incomeCredits = await sumEntriesByLedgerType(['INCOME'], 'CREDIT', filter, scope);
    const incomeDebits  = await sumEntriesByLedgerType(['INCOME'], 'DEBIT',  filter, scope);
    // Aggregate: EXPENSE ledgers = DEBIT entries
    const expenseDebits  = await sumEntriesByLedgerType(['EXPENSE'], 'DEBIT',  filter, scope);
    const expenseCredits = await sumEntriesByLedgerType(['EXPENSE'], 'CREDIT', filter, scope);
    const gstTxn = postedTransaction(filter, scope);
    // GST ledger entries
    const gstOutputCredits = gstOutputLedger ? await prisma.transactionEntry.aggregate({
      where: { ledgerId: gstOutputLedger.id, entryType: 'CREDIT', ...(gstTxn && { transaction: gstTxn }) },
      _sum: { amount: true },
    }) : { _sum: { amount: 0 } };
    const gstInputDebits = gstInputLedger ? await prisma.transactionEntry.aggregate({
      where: { ledgerId: gstInputLedger.id, entryType: 'DEBIT', ...(gstTxn && { transaction: gstTxn }) },
      _sum: { amount: true },
    }) : { _sum: { amount: 0 } };

    // Build net per ledger maps
    function netMap(debits, credits) {
      const map = {};
      for (const r of credits) map[r.ledgerId] = (map[r.ledgerId] || 0) + parseFloat(r._sum.amount || 0);
      for (const r of debits)  map[r.ledgerId] = (map[r.ledgerId] || 0) - parseFloat(r._sum.amount || 0);
      return map;
    }

    const incomeNet   = netMap(incomeDebits, incomeCredits);
    const expenseNet  = netMap(expenseCredits, expenseDebits);

    const incomeLedgers  = ledgers.filter(l => l.ledgerType === 'INCOME');
    const expenseLedgers = ledgers.filter(l => l.ledgerType === 'EXPENSE');

    const incomeBreakdown = incomeLedgers.map(l => ({
      ledgerCode: l.ledgerCode, ledgerName: l.ledgerName,
      amount: parseFloat(incomeNet[l.id] || 0).toFixed(2),
    }));
    const totalIncome = incomeBreakdown.reduce((s, i) => s + parseFloat(i.amount), 0);

    const gstOutput = parseFloat(gstOutputCredits._sum.amount || 0);
    const gstInput  = parseFloat(gstInputDebits._sum.amount  || 0);
    // GST Input/Output are ASSET/LIABILITY ledgers — informational only, not netted into P&L totals.
    const netRevenue = totalIncome;

    // Split expenses: DIRECT (Cost of Goods Sold) vs INDIRECT (Operating Expenses), by ExpenseCategory.expenseType.
    // Ledgers with no linked category (or no category at all) fall back to INDIRECT.
    const directLedgers = expenseLedgers.filter(isDirectExpense);
    const cogsAmount = directLedgers.reduce((s, l) => s + parseFloat(expenseNet[l.id] || 0), 0);
    const grossProfit = netRevenue - cogsAmount;

    const operatingExpenses = expenseLedgers
      .filter(l => !isDirectExpense(l))
      .map(l => ({ ledgerCode: l.ledgerCode, ledgerName: l.ledgerName, amount: parseFloat(expenseNet[l.id] || 0).toFixed(2) }));
    const totalOpex = operatingExpenses.reduce((s, e) => s + parseFloat(e.amount), 0);

    const netProfit = grossProfit - totalOpex;

    return {
      period: { from: rangeFrom || null, to: rangeTo || null },
      income: { total: totalIncome.toFixed(2), breakdown: incomeBreakdown },
      gstOutput: { total: gstOutput.toFixed(2), ledgerName: gstOutputLedger?.ledgerName || 'GST Output Payable' },
      netRevenue: netRevenue.toFixed(2),
      costOfGoodsSold: {
        total: cogsAmount.toFixed(2),
        breakdown: directLedgers.map(l => ({ ledgerCode: l.ledgerCode, ledgerName: l.ledgerName, amount: parseFloat(expenseNet[l.id] || 0).toFixed(2) })),
      },
      grossProfit: grossProfit.toFixed(2),
      gstInput: { total: gstInput.toFixed(2), ledgerName: gstInputLedger?.ledgerName || 'GST Input Credit' },
      operatingExpenses: { total: totalOpex.toFixed(2), breakdown: operatingExpenses },
      netProfit: netProfit.toFixed(2),
      isProfit: netProfit >= 0,
    };
  }

  // ── Ledger Statement ─────────────────────────────────────────

  async getLedgerStatement({ ledgerId, from, to, asOf, customerId, productId }) {
    if (!ledgerId) throw new APIError('ledgerId is required', 400, 'VALIDATION_ERROR');
    const lid = parseInt(ledgerId);
    const ledger = await prisma.ledger.findFirst({ where: { id: lid, delete_status: false } });
    if (!ledger) throw new APIError('Ledger not found', 404, 'NOT_FOUND');
    const scope = await commercialDocumentScope(readOptionalId(customerId), readOptionalId(productId));

    const end = to || asOf || undefined;
    const { fromStart, txnDate } = ledgerStatementTxnDateFilter(from, end);
    const isDebitNormal = ['ASSET', 'EXPENSE'].includes(ledger.ledgerType);

    await ensureLedgerYearBalances(prisma);
    let yearOpening = parseFloat(ledger.openingBalance) || 0;
    if (scope) yearOpening = 0;
    else if (fromStart) yearOpening = await storedYearOpening(prisma, ledger, fromStart);

    const priorEntries = fromStart
      ? await prisma.transactionEntry.findMany({
          where: {
            ledgerId: lid,
            transaction: scope
              ? { isPosted: true, transactionDate: { lt: fromStart }, ...scope }
              : {
                  isPosted: true,
                  transactionDate: {
                    gte: fyRangeKeys(fyOfDayKey(localDayKey(fromStart))).start,
                    lt: fromStart,
                  },
                },
          },
          select: {
            entryType: true,
            amount: true,
            transaction: { select: { transactionType: true, transactionDate: true } },
          },
          orderBy: [{ transaction: { transactionDate: 'asc' } }, { id: 'asc' }],
        })
      : [];

    const periodTxn = postedTransaction(txnDate, scope);
    const entries = await prisma.transactionEntry.findMany({
      where: {
        ledgerId: lid,
        ...(periodTxn && { transaction: periodTxn }),
      },
      include: {
        transaction: {
          select: {
            id: true,
            transactionNumber: true,
            transactionDate: true,
            description: true,
            referenceNumber: true,
            referenceType: true,
            referenceId: true,
            transactionType: true,
            isReconciled: true,
          },
        },
      },
      orderBy: { transaction: { transactionDate: 'asc' } },
    });

    const openingRows = await prisma.transactionEntry.findMany({
      where: {
        ledgerId: lid,
        transaction: { isPosted: true, transactionType: 'OPENING_BALANCE' },
      },
      select: {
        entryType: true,
        amount: true,
        transaction: { select: { transactionType: true, transactionDate: true } },
      },
    });
    const openingFlat = (Array.isArray(openingRows) ? openingRows : []).map((row) => flattenEntry({ ...row, ledgerId: lid }));
    const priorFlat = (Array.isArray(priorEntries) ? priorEntries : []).map((row) => flattenEntry({ ...row, ledgerId: lid }));
    const omitOpening = openingEntriesOmitted(
      ledger,
      openingFlat.length ? openingFlat : priorFlat,
    );
    let openingBalance = yearOpening;
    if (fromStart) {
      for (const entry of priorFlat) {
        if (!entryCountsInMovement(entry, omitOpening)) continue;
        openingBalance = roundMoney(openingBalance + signedAmount(ledger.ledgerType, entry.entryType, entry.amount));
      }
    }

    const receiptVoucherIds = new Set();
    const paymentVoucherIds = new Set();
    for (const e of entries) {
      const txn = e.transaction;
      if (txn.transactionType === 'RECEIPT' && txn.referenceType === 'RECEIPT' && txn.referenceId) {
        receiptVoucherIds.add(txn.referenceId);
      } else if (txn.transactionType === 'PAYMENT' && txn.referenceId) {
        paymentVoucherIds.add(txn.referenceId);
      }
    }

    const [customerItems, vendorItems] = await Promise.all([
      receiptVoucherIds.size
        ? prisma.customerPaymentVoucherItem.findMany({
            where: { voucherId: { in: [...receiptVoucherIds] } },
            include: { invoice: { select: { id: true, invoiceNo: true, dueDate: true } } },
          })
        : [],
      paymentVoucherIds.size
        ? prisma.vendorPaymentVoucherItem.findMany({
            where: { voucherId: { in: [...paymentVoucherIds] } },
            include: { purchaseOrder: { select: { id: true, poNumber: true, orderDate: true } } },
          })
        : [],
    ]);

    const receiptItemsByVoucher = {};
    for (const item of customerItems) {
      if (!receiptItemsByVoucher[item.voucherId]) receiptItemsByVoucher[item.voucherId] = [];
      receiptItemsByVoucher[item.voucherId].push({
        id: item.id,
        invoiceId: item.invoiceId,
        allocatedAmount: item.allocatedAmount,
        invoice: item.invoice,
      });
    }

    const paymentItemsByVoucher = {};
    for (const item of vendorItems) {
      if (!paymentItemsByVoucher[item.voucherId]) paymentItemsByVoucher[item.voucherId] = [];
      paymentItemsByVoucher[item.voucherId].push({
        id: item.id,
        purchaseOrderId: item.purchaseOrderId,
        allocatedAmount: item.allocatedAmount,
        purchaseOrder: item.purchaseOrder,
      });
    }

    const advanceByVoucher = {};
    if (receiptVoucherIds.size) {
      const vouchers = await prisma.customerPaymentVoucher.findMany({
        where: { id: { in: [...receiptVoucherIds] } },
        select: { id: true, receiptNumber: true, advanceAmount: true },
      });
      for (const v of vouchers) {
        advanceByVoucher[v.id] = { receiptNumber: v.receiptNumber, advanceAmount: v.advanceAmount };
      }
    }

    let running = openingBalance;

    const rows = entries.map(e => {
      const txn = e.transaction;
      const amt = parseFloat(e.amount);
      if (entryCountsInMovement({ transactionType: txn.transactionType }, omitOpening)) {
        running = applyLedgerEntryBalance(running, e.entryType, amt, isDebitNormal);
      }

      let breakdown = null;
      if (txn.transactionType === 'RECEIPT' && txn.referenceType === 'RECEIPT' && txn.referenceId) {
        const advance = advanceByVoucher[txn.referenceId];
        breakdown = {
          type: 'customer',
          documentNumber: txn.referenceNumber || advance?.receiptNumber,
          totalAmount: amt,
          advanceAmount: advance?.advanceAmount || 0,
          items: receiptItemsByVoucher[txn.referenceId] || [],
        };
      } else if (txn.transactionType === 'PAYMENT' && txn.referenceId) {
        breakdown = {
          type: 'vendor',
          documentNumber: txn.referenceNumber,
          totalAmount: amt,
          items: paymentItemsByVoucher[txn.referenceId] || [],
        };
      } else if (txn.transactionType === 'RECEIPT' && txn.referenceType === 'INVOICE' && txn.referenceId) {
        breakdown = {
          type: 'customer',
          documentNumber: txn.referenceNumber,
          totalAmount: amt,
          items: [{
            id: `legacy-${txn.referenceId}`,
            invoiceId: txn.referenceId,
            allocatedAmount: amt,
            invoice: { id: txn.referenceId, invoiceNo: txn.referenceNumber },
          }],
        };
      }

      return {
        date: txn.transactionDate,
        transactionNumber: txn.transactionNumber,
        referenceNumber: txn.referenceNumber,
        narration: txn.description,
        debit: e.entryType === 'DEBIT' ? amt.toFixed(2) : '0.00',
        credit: e.entryType === 'CREDIT' ? amt.toFixed(2) : '0.00',
        balance: running.toFixed(2),
        isReconciled: txn.isReconciled,
        breakdown,
      };
    });

    return {
      ledger: { id: ledger.id, ledgerCode: ledger.ledgerCode, ledgerName: ledger.ledgerName, ledgerType: ledger.ledgerType },
      openingBalance: openingBalance.toFixed(2),
      closingBalance: running.toFixed(2),
      entries: rows,
    };
  }

  // ── Trial Balance ────────────────────────────────────────────

  async getTrialBalance({ asOf, to } = {}) {
    const end = to || asOf;
    const asOfDate = end
      ? (parseIsoDateOnly(end) || parseInvoiceCalendarDate(end) || new Date())
      : new Date();
    await ensureLedgerYearBalances(prisma);

    const ledgers = await prisma.ledger.findMany({
      where: { delete_status: false },
      orderBy: [{ ledgerType: 'asc' }, { ledgerCode: 'asc' }],
    });
    const balances = await cutoffBalanceMap(prisma, ledgers, asOfDate);

    let totalDr = 0;
    let totalCr = 0;
    const rows = [];
    for (const l of ledgers) {
      const net = roundMoney(balances.get(l.id) || 0);
      if (Math.abs(net) < 0.005) continue;
      const isDebitNormal = ['ASSET', 'EXPENSE'].includes(l.ledgerType);
      let dr = 0;
      let cr = 0;
      if (isDebitNormal) {
        if (net >= 0) dr = net;
        else cr = roundMoney(-net);
      } else if (net >= 0) {
        cr = net;
      } else {
        dr = roundMoney(-net);
      }
      totalDr += dr;
      totalCr += cr;
      rows.push({
        ledgerCode: l.ledgerCode,
        ledgerName: l.ledgerName,
        ledgerType: l.ledgerType,
        totalDebit: dr.toFixed(2),
        totalCredit: cr.toFixed(2),
        netBalance: net.toFixed(2),
        normalBalance: isDebitNormal ? 'DEBIT' : 'CREDIT',
      });
    }

    return {
      asOf: end || toIsoDate(asOfDate),
      isBalanced: Math.abs(totalDr - totalCr) < 0.01,
      totalDebit: roundMoney(totalDr).toFixed(2),
      totalCredit: roundMoney(totalCr).toFixed(2),
      ledgers: rows,
    };
  }

  // ── Day Book ─────────────────────────────────────────────────

  async getDayBook({ date }) {
    const d = date ? new Date(date) : new Date();
    const start = new Date(d.setHours(0, 0, 0, 0));
    const end   = new Date(d.setHours(23, 59, 59, 999));

    const txns = await prisma.financialTransaction.findMany({
      where: { transactionDate: { gte: start, lte: end }, isPosted: true },
      include: {
        entries: { include: { ledger: { select: { ledgerCode: true, ledgerName: true } } } },
        createdByUser: { select: { id: true, name: true } },
      },
      orderBy: { transactionDate: 'asc' },
    });

    const totalAmount = txns.reduce((s, t) => s + parseFloat(t.totalAmount), 0);

    return {
      date: start.toISOString().split('T')[0],
      totalTransactions: txns.length,
      totalAmount: totalAmount.toFixed(2),
      transactions: txns.map(t => ({
        transactionNumber: t.transactionNumber,
        transactionType: t.transactionType,
        referenceNumber: t.referenceNumber,
        description: t.description,
        totalAmount: parseFloat(t.totalAmount).toFixed(2),
        createdBy: t.createdByUser?.name,
        entries: t.entries.map(e => ({
          ledgerCode: e.ledger.ledgerCode,
          ledgerName: e.ledger.ledgerName,
          entryType: e.entryType,
          amount: parseFloat(e.amount).toFixed(2),
        })),
      })),
    };
  }

  // ── Cash / Bank Book ─────────────────────────────────────────

  async getCashBankBook({ ledgerId, from, to }) {
    return this.getLedgerStatement({ ledgerId, from, to });
  }

  // ── Group Summary ────────────────────────────────────────────

  async getGroupSummary({ groupId, asOf }) {
    return accountGroupService.getSummary({ groupId, asOf });
  }

  // ── Balance Sheet (grouped) ──────────────────────────────────

  async getBalanceSheet({ asOf, to } = {}) {
    const end = to || asOf;
    const asOfDate = end
      ? (parseIsoDateOnly(end) || parseInvoiceCalendarDate(end) || new Date())
      : new Date();
    const asOfIso = end || toIsoDate(asOfDate);
    await ensureLedgerYearBalances(prisma);
    const balanceLedgers = await prisma.ledger.findMany({
      where: { delete_status: false },
      select: { id: true, ledgerCode: true, ledgerType: true, openingBalance: true },
    });
    const balances = await cutoffBalanceMap(prisma, balanceLedgers, asOfDate);
    const currentYearProfit = await profitAsOf(prisma, balanceLedgers, asOfDate);

    const rootCodes = ['GRP-ASSETS', 'GRP-LIABILITIES'];
    const roots = await prisma.accountGroup.findMany({
      where: { groupCode: { in: rootCodes }, delete_status: false },
      orderBy: { sortOrder: 'asc' },
    });

    const sections = [];

    for (const root of roots) {
      const summary = await accountGroupService.getSummary({ groupId: root.id, asOf: asOfIso, balances });
      sections.push({
        groupCode: root.groupCode,
        groupName: root.groupName,
        nature: root.nature,
        totalBalance: summary.totalBalance,
        childGroups: summary.childGroups,
        ledgers: summary.ledgers,
      });
    }

    const liabSection = sections.find((s) => s.groupCode === 'GRP-LIABILITIES');
    addCurrentYearProfit(liabSection, currentYearProfit);
    const totalAssets = parseFloat(sections.find((s) => s.groupCode === 'GRP-ASSETS')?.totalBalance || 0);
    const totalLiabilities = parseFloat(liabSection?.totalBalance || 0);
    const capitalSummary = findSummaryGroupByCode(liabSection?.childGroups, 'GRP-CAPITAL');
    const totalCapital = capitalSummary ? parseFloat(capitalSummary.totalBalance || 0) : currentYearProfit;

    return {
      asOf: asOfIso,
      sections,
      totalAssets: totalAssets.toFixed(2),
      totalLiabilities: totalLiabilities.toFixed(2),
      totalCapital: totalCapital.toFixed(2),
      totalLiabilitiesAndCapital: totalLiabilities.toFixed(2),
      isBalanced: Math.abs(totalAssets - totalLiabilities) < 0.02,
    };
  }

  // ── Dashboard Summary ────────────────────────────────────────

  async _cutoffForLedgers(ledgers, asOfDate) {
    await ensureLedgerYearBalances(prisma);
    const full = (ledgers || []).filter((ledger) => ledger?.id != null).map((ledger) => ({
      id: ledger.id,
      ledgerCode: ledger.ledgerCode,
      ledgerType: ledger.ledgerType || 'ASSET',
      openingBalance: ledger.openingBalance ?? 0,
    }));
    return cutoffBalanceMap(prisma, full, asOfDate);
  }

  async _familyBalanceAsOf(controlCode, asOfDate) {
    const control = await prisma.ledger.findFirst({
      where: { ledgerCode: controlCode, delete_status: false },
    });
    if (!control) return 0;
    const children = await prisma.ledger.findMany({
      where: { parentLedgerId: control.id, delete_status: false },
    });
    const posting = children.filter((ledger) => ledger.allowsDirectPosting !== false && !ledger.isGroupLedger);
    const family = posting.length ? [...posting] : [control];
    if (control.allowsDirectPosting && !control.isGroupLedger && !family.some((ledger) => ledger.id === control.id)) {
      family.push(control);
    }
    const balances = await this._cutoffForLedgers(family, asOfDate);
    return roundMoney(family.reduce((sum, ledger) => sum + (balances.get(ledger.id) || 0), 0));
  }

  async getSummary({ from, to }) {
    const filter = from || to ? dateRange(from, to) : undefined;
    const endRaw = to || from || null;
    const asOfDate = endRaw ? (parseIsoDateOnly(endRaw) || parseInvoiceCalendarDate(endRaw)) : null;

    const cashLedger = await prisma.ledger.findFirst({ where: { ledgerCode: 'AC-1001' } });
    const arLedger   = await prisma.ledger.findFirst({ where: { ledgerCode: 'AC-1003' } });
    const apLedger   = await prisma.ledger.findFirst({ where: { ledgerCode: 'AC-2001' } });

    const bankLedgers = await prisma.ledger.findMany({
      where: {
        ledgerType: 'ASSET',
        delete_status: false,
        parentLedgerId: null,
        ledgerCode: { not: { in: ['AC-1003', 'AC-1004', 'AC-1005'] } },
      },
      select: { id: true, ledgerCode: true, ledgerName: true, ledgerType: true, openingBalance: true, currentBalance: true },
    });

    const [incomeSum, expenseSum] = await Promise.all([
      prisma.transactionEntry.aggregate({
        where: { entryType: 'CREDIT', ledger: { ledgerType: 'INCOME' }, ...(filter && { transaction: { transactionDate: filter, isPosted: true } }) },
        _sum: { amount: true },
      }),
      prisma.transactionEntry.aggregate({
        where: { entryType: 'DEBIT', ledger: { ledgerType: 'EXPENSE' }, ...(filter && { transaction: { transactionDate: filter, isPosted: true } }) },
        _sum: { amount: true },
      }),
    ]);

    const income   = parseFloat(incomeSum._sum.amount  || 0);
    const expenses = parseFloat(expenseSum._sum.amount || 0);

    let cashBalance = cashLedger ? parseFloat(cashLedger.currentBalance) : 0;
    let bankBalances = bankLedgers
      .filter(l => l.id !== cashLedger?.id)
      .map(l => ({ ledgerName: l.ledgerName, balance: parseFloat(l.currentBalance).toFixed(2) }));
    let totalReceivable = arLedger ? parseFloat(arLedger.currentBalance) : 0;
    let totalPayable = apLedger ? parseFloat(apLedger.currentBalance) : 0;

    if (asOfDate) {
      const positionLedgers = [
        ...(cashLedger ? [cashLedger] : []),
        ...bankLedgers.filter((ledger) => ledger.id !== cashLedger?.id),
      ];
      const position = await this._cutoffForLedgers(positionLedgers, asOfDate);
      if (cashLedger) cashBalance = position.get(cashLedger.id) || 0;
      bankBalances = bankLedgers
        .filter((ledger) => ledger.id !== cashLedger?.id)
        .map((ledger) => ({
          ledgerName: ledger.ledgerName,
          balance: roundMoney(position.get(ledger.id) || 0).toFixed(2),
        }));
      totalReceivable = await this._familyBalanceAsOf('AC-1003', asOfDate);
      totalPayable = await this._familyBalanceAsOf('AC-2001', asOfDate);
    }

    return {
      cashBalance: roundMoney(cashBalance).toFixed(2),
      bankBalances,
      totalReceivable: roundMoney(totalReceivable).toFixed(2),
      totalPayable: roundMoney(totalPayable).toFixed(2),
      periodIncome:    income.toFixed(2),
      periodExpenses:  expenses.toFixed(2),
      netProfit:       (income - expenses).toFixed(2),
    };
  }

  // ── Finance Dashboard ────────────────────────────────────────

  /**
   * Each cash and bank ledger at `asOfEnd`.
   * Balance comes from `_cutoffForLedgers` (the same map `_cashBankTotalAsOf` sums).
   */
  async _cashBankAccountsAsOf(asOfEnd) {
    const ledgers = await ledgerService.getCashBankLedgers();
    const rows = (ledgers || []).filter((ledger) => ledger.id != null);
    if (!rows.length) return [];
    const balances = await this._cutoffForLedgers(rows, asOfEnd);
    return rows.map((ledger) => ({
      id: ledger.id,
      ledgerCode: ledger.ledgerCode,
      ledgerName: ledger.ledgerName,
      bankDetails: ledger.bankDetails ?? null,
      balance: roundMoney(balances.get(ledger.id) || 0),
    }));
  }

  /** Cash and bank total as of `asOfEnd`, the sum of `_cashBankAccountsAsOf`. */
  async _cashBankTotalAsOf(asOfEnd) {
    const rows = await this._cashBankAccountsAsOf(asOfEnd);
    return roundMoney(rows.reduce((sum, row) => sum + row.balance, 0));
  }

  /**
   * Opened cash & bank book for dashboard `to` (or `asOf`).
   * Each row uses the range-end cutoff, so the rows sum to `cashBankAsOfTo`.
   */
  async getCashBankAccountsAsOf({ to, asOf } = {}) {
    const raw = to ?? asOf;
    const parsed = raw instanceof Date && !Number.isNaN(raw.getTime())
      ? raw
      : (parseIsoDateOnly(raw) || parseInvoiceCalendarDate(raw) || new Date());
    const asOfEnd = localDayBounds(parsed).end;
    const accounts = await this._cashBankAccountsAsOf(asOfEnd);
    const total = roundMoney(accounts.reduce((sum, row) => sum + row.balance, 0));
    return { asOf: toIsoDate(parsed), total, accounts };
  }

  /** Customer bills dated on or before `asOfEnd`, minus receipts posted on or before that day. */
  async _receivableOutstandingAsOf(asOfEnd, { customerId = null, productId = null } = {}) {
    const invoices = await prisma.invoice.findMany({
      where: {
        deleteStatus: false,
        status: { in: ['ISSUED', 'PARTIALLY_PAID', 'PAID'] },
        ...commercialInvoiceWhere(customerId, productId),
        OR: [
          { billDate: { lte: asOfEnd } },
          { billDate: null, createdAt: { lte: asOfEnd } },
        ],
      },
      select: { id: true, totalAmount: true },
    });
    if (!invoices.length) return 0;
    const allocations = await prisma.customerPaymentVoucherItem.groupBy({
      by: ['invoiceId'],
      where: {
        invoiceId: { in: invoices.map((invoice) => invoice.id) },
        voucher: postedThrough(asOfEnd),
      },
      _sum: { allocatedAmount: true },
    });
    const paid = allocationMap(allocations, 'invoiceId');
    return invoices.reduce((sum, invoice) => sum + openAmount(invoice.totalAmount, paid.get(invoice.id)), 0);
  }

  /** Vendor bills and indirect expenses dated on or before `asOfEnd`, minus payments on or before that day. */
  async _payablesPendingAsOf(asOfEnd) {
    const [vendorInvoices, expenses, invoicePayments, expensePayments, indirectPayments] = await Promise.all([
      prisma.vendorInvoice.findMany({
        where: {
          deleteStatus: false,
          status: { not: 'CANCELLED' },
          invoiceDate: { lte: asOfEnd },
        },
        select: { id: true, totalAmount: true },
      }),
      prisma.expense.findMany({
        where: {
          delete_status: false,
          liabilityLedgerId: { not: null },
          vendorExpenseStatus: { not: null },
          expenseDate: { lte: asOfEnd },
        },
        select: { id: true, amount: true },
      }),
      prisma.vendorPaymentVoucherItem.groupBy({
        by: ['vendorInvoiceId'],
        where: {
          vendorInvoiceId: { not: null },
          voucher: postedThrough(asOfEnd),
        },
        _sum: { allocatedAmount: true },
      }),
      prisma.vendorPaymentVoucherItem.groupBy({
        by: ['expenseId'],
        where: {
          expenseId: { not: null },
          voucher: postedThrough(asOfEnd),
        },
        _sum: { allocatedAmount: true },
      }),
      prisma.indirectExpensePaymentVoucherItem.groupBy({
        by: ['expenseId'],
        where: { voucher: postedThrough(asOfEnd) },
        _sum: { allocatedAmount: true },
      }),
    ]);
    const paidInvoices = allocationMap(invoicePayments, 'vendorInvoiceId');
    const paidExpenses = allocationMap(expensePayments, 'expenseId');
    for (const [id, amount] of allocationMap(indirectPayments, 'expenseId')) {
      paidExpenses.set(id, (paidExpenses.get(id) || 0) + amount);
    }
    const invoiceOutstanding = (vendorInvoices || []).reduce(
      (sum, invoice) => sum + openAmount(invoice.totalAmount, paidInvoices.get(invoice.id)),
      0,
    );
    const expenseOutstanding = (expenses || []).reduce(
      (sum, expense) => sum + openAmount(expense.amount, paidExpenses.get(expense.id)),
      0,
    );
    return invoiceOutstanding + expenseOutstanding;
  }

  async getDashboard({ from, to, fy, customerId, productId } = {}) {
    const range = resolveDashboardMonthRange({ from, to });
    if (range.error) throw new APIError(range.error, 400, 'VALIDATION_ERROR');
    const year = resolveFinancialYear(fy);
    if (year.error) throw new APIError(year.error, 400, 'VALIDATION_ERROR');
    const customer = readOptionalId(customerId);
    const product = readOptionalId(productId);
    const scopeArgs = {
      ...(customer ? { customerId: customer } : {}),
      ...(product ? { productId: product } : {}),
    };
    const now = new Date();
    const todayEnd = localDayBounds(now).end;
    const calendarMonth = currentCalendarMonth(now);
    const receiptFrom = localDayBounds(calendarMonth.start).start;
    const receiptTo = localDayBounds(calendarMonth.end).end;
    const periodStart = localDayBounds(range.fromDate).start;
    const asOfEnd = localDayBounds(range.toDate).end;
    const priorWindow = priorEqualWindow(range.fromDate, range.toDate);
    const fyPrior = priorEqualWindow(year.start, year.end);
    const pnlWindow = (fromDate, toDate) => ({ from: fromDate, to: toDate, ...scopeArgs });

    const [
      daySalesAgg,
      dayPurchasesAgg,
      dayExpensesAgg,
      dayCollectionAgg,
      rangePnl,
      fyPnl,
      receivableOutstanding,
      payablesPending,
      cashBankTotal,
      cashBankAsOfTo,
      inventoryDash,
      fyTrendMonths,
      priorCollectionAgg,
      rangePriorPnl,
      fyPriorPnl,
    ] = await Promise.all([
      prisma.invoice.aggregate({
        where: {
          deleteStatus: false,
          status: { not: 'CANCELLED' },
          ...documentDayFilter('billDate', periodStart, asOfEnd),
        },
        _sum: { totalAmount: true },
      }),
      prisma.vendorInvoice.aggregate({
        where: {
          deleteStatus: false,
          status: { not: 'CANCELLED' },
          ...documentDayFilter('invoiceDate', periodStart, asOfEnd),
        },
        _sum: { totalAmount: true },
      }),
      prisma.transactionEntry.aggregate({
        where: {
          entryType: 'DEBIT',
          ledger: { ledgerType: 'EXPENSE', delete_status: false },
          transaction: { transactionDate: { gte: periodStart, lte: asOfEnd }, isPosted: true },
        },
        _sum: { amount: true },
      }),
      prisma.customerPaymentVoucher.aggregate({
        where: receiptWhere(periodStart, asOfEnd, customer, product),
        _sum: { totalAmount: true },
      }),
      this.getProfitLoss(pnlWindow(range.from, range.to)),
      this.getProfitLoss(pnlWindow(year.from, year.to)),
      this._receivableOutstandingAsOf(todayEnd, scopeArgs),
      this._payablesPendingAsOf(todayEnd),
      this._cashBankTotalAsOf(todayEnd),
      this._cashBankTotalAsOf(asOfEnd),
      inventoryService.getInventoryDashboardEnhanced({}),
      Promise.resolve(monthsOverlappingRange(year.start, year.end)),
      prisma.customerPaymentVoucher.aggregate({
        where: receiptWhere(priorWindow.start, priorWindow.end, customer, product),
        _sum: { totalAmount: true },
      }),
      this.getProfitLoss(pnlWindow(priorWindow.from, priorWindow.to)),
      this.getProfitLoss(pnlWindow(fyPrior.from, fyPrior.to)),
    ]);

    const fyMonth = readPnlMonth(fyPnl);
    const fyPriorMonth = readPnlMonth(fyPriorPnl);
    const rangeMonth = readPnlMonth(rangePnl);
    const rangePriorMonth = readPnlMonth(rangePriorPnl);
    const monthCards = {
      sales: { amount: fyMonth.sales, priorAmount: fyPriorMonth.sales },
      costOfGoods: { amount: rangeMonth.costOfGoods, priorAmount: rangePriorMonth.costOfGoods },
      grossProfit: {
        amount: fyMonth.grossProfit,
        priorAmount: fyPriorMonth.grossProfit,
        marginPct: fyMonth.grossMarginPct,
      },
      operatingExpenses: {
        amount: rangeMonth.operatingExpenses,
        priorAmount: rangePriorMonth.operatingExpenses,
      },
      netProfit: {
        amount: fyMonth.netProfit,
        priorAmount: fyPriorMonth.netProfit,
        marginPct: fyMonth.netMarginPct,
      },
      collection: {
        amount: round2(dayCollectionAgg._sum?.totalAmount),
        priorAmount: round2(priorCollectionAgg._sum?.totalAmount),
      },
    };

    const [receivablesRisk, expenseBreakup, profitLossSnapshot, fyTrend, collectionByCustomer] = await Promise.all([
      this._getReceivablesRisk(now, scopeArgs),
      this._getExpenseBreakup(range.from, range.to),
      this._getProfitLossSnapshot(range.from, range.to, inventoryDash),
      this._getFyTrend(fyTrendMonths),
      this._getCollectionByCustomer(now, { receiptFrom, receiptTo, ...scopeArgs }),
    ]);

    return {
      asOf: range.to,
      from: range.from,
      to: range.to,
      financialYear: { label: year.label, start: year.from, end: year.to },
      cashBankAsOfTo: round2(cashBankAsOfTo),
      today: {
        todaySales: round2(daySalesAgg._sum?.totalAmount),
        todayCollection: round2(dayCollectionAgg._sum?.totalAmount),
        todayPurchases: round2(dayPurchasesAgg._sum?.totalAmount),
        todayExpenses: round2(dayExpensesAgg._sum?.amount),
        grossProfit: round2(rangePnl.grossProfit),
        netProfit: round2(rangePnl.netProfit),
      },
      position: {
        cashBankTotal: round2(cashBankTotal),
        collectionTarget: monthEndCollectibleTotal(collectionByCustomer),
        receivableOutstanding: round2(receivableOutstanding),
        payablesPending: round2(payablesPending),
        inventoryValue: round2(inventoryDash?.totalValue),
      },
      monthCards,
      fyTrend,
      receivablesRisk,
      expenseBreakup,
      profitLossSnapshot,
      collectionByCustomer,
    };
  }

  /**
   * Balance = unpaid ISSUED and PARTIALLY_PAID that pass isInvoiceCollectible
   * as of `capDate` (including earlier months). Actual = non-cancelled receipts.
   * One date: receipts run from the 1st of that month through that day.
   * `options.receiptFrom` / `receiptTo` override the receipt window (the dashboard
   * passes the full current calendar month). Target = Balance + Actual.
   */
  async _getCollectionByCustomer(capDate, options = {}) {
    const cap = capDate instanceof Date && !Number.isNaN(capDate.getTime()) ? capDate : new Date();
    const asOfEnd = localDayBounds(cap).end;
    const monthStart = new Date(cap.getFullYear(), cap.getMonth(), 1, 0, 0, 0, 0);
    const receiptFrom = options.receiptFrom instanceof Date ? options.receiptFrom : monthStart;
    const receiptTo = options.receiptTo instanceof Date ? options.receiptTo : asOfEnd;
    const customerId = options.customerId || null;
    const productId = options.productId || null;

    const [targetInvoices, paymentVouchers] = await Promise.all([
      prisma.invoice.findMany({
        where: {
          deleteStatus: false,
          status: { in: ['ISSUED', 'PARTIALLY_PAID'] },
          ...commercialInvoiceWhere(customerId, productId),
          OR: [
            { billDate: { lte: asOfEnd } },
            { createdAt: { lte: asOfEnd } },
          ],
        },
        select: {
          customerId: true,
          totalAmount: true,
          paidAmount: true,
          billDate: true,
          createdAt: true,
          dueDate: true,
          customer: { select: { name: true, credit_days: true } },
        },
      }),
      prisma.customerPaymentVoucher.findMany({
        where: receiptWhere(receiptFrom, receiptTo, customerId, productId),
        select: {
          customerId: true,
          totalAmount: true,
          customer: { select: { name: true, credit_days: true } },
        },
      }),
    ]);

    const collectibleInvoices = targetInvoices.filter((inv) => isInvoiceCollectible(inv, asOfEnd));
    return aggregateCollectionByCustomer(collectibleInvoices, paymentVouchers);
  }

  async _getReceivablesRisk(asOfDate, { customerId = null, productId = null } = {}) {
    const cutoff = new Date(asOfDate);
    cutoff.setHours(0, 0, 0, 0);
    cutoff.setDate(cutoff.getDate() - 90);

    const invoices = await prisma.invoice.findMany({
      where: {
        deleteStatus: false,
        status: { in: ['ISSUED', 'PARTIALLY_PAID'] },
        dueDate: { lt: cutoff },
        ...commercialInvoiceWhere(customerId, productId),
      },
      select: {
        id: true,
        invoiceNo: true,
        dueDate: true,
        totalAmount: true,
        paidAmount: true,
        customerId: true,
        customer: { select: { name: true } },
      },
    });

    const asOfMs = new Date(asOfDate).setHours(0, 0, 0, 0);

    return invoices
      .map((inv) => {
        const balance = Math.max(0, coerceNumber(inv.totalAmount) - coerceNumber(inv.paidAmount));
        const dueMs = new Date(inv.dueDate).setHours(0, 0, 0, 0);
        const daysPastDue = Math.max(0, Math.floor((asOfMs - dueMs) / 86400000));
        return {
          customerId: inv.customerId,
          customerName: inv.customer?.name || '—',
          invoiceId: inv.id,
          invoiceNo: inv.invoiceNo,
          dueDate: inv.dueDate ? toIsoDate(new Date(inv.dueDate)) : null,
          daysPastDue,
          balance: round2(balance),
        };
      })
      .filter((r) => r.balance > 0)
      .sort((a, b) => b.balance - a.balance);
  }

  async _getExpenseBreakup(monthFrom, asOfStr) {
    const categories = await prisma.expenseCategory.findMany({
      where: { delete_status: false },
      select: {
        id: true,
        name: true,
        ledger_id: true,
        ledger: { select: { id: true, ledgerCode: true, ledgerName: true } },
      },
      orderBy: { name: 'asc' },
    });
    const ledgerIds = [...new Set((categories || []).map((row) => row.ledger_id).filter((id) => id != null))];
    const txnDate = dateRange(monthFrom, asOfStr);
    const [debits, credits] = ledgerIds.length
      ? await Promise.all([
          prisma.transactionEntry.groupBy({
            by: ['ledgerId'],
            where: {
              ledgerId: { in: ledgerIds },
              entryType: 'DEBIT',
              ...(txnDate && { transaction: { transactionDate: txnDate, isPosted: true } }),
            },
            _sum: { amount: true },
          }),
          prisma.transactionEntry.groupBy({
            by: ['ledgerId'],
            where: {
              ledgerId: { in: ledgerIds },
              entryType: 'CREDIT',
              ...(txnDate && { transaction: { transactionDate: txnDate, isPosted: true } }),
            },
            _sum: { amount: true },
          }),
        ])
      : [[], []];
    const amountByLedger = new Map();
    for (const row of debits || []) amountByLedger.set(row.ledgerId, coerceNumber(row._sum?.amount));
    for (const row of credits || []) {
      amountByLedger.set(row.ledgerId, (amountByLedger.get(row.ledgerId) || 0) - coerceNumber(row._sum?.amount));
    }

    const ledgerIdSet = new Set(ledgerIds);
    const creditEntries = ledgerIds.length
      ? await prisma.transactionEntry.findMany({
          where: {
            entryType: 'CREDIT',
            transaction: {
              ...(txnDate && { transactionDate: txnDate, isPosted: true }),
              entries: {
                some: {
                  entryType: 'DEBIT',
                  ledgerId: { in: ledgerIds },
                },
              },
            },
          },
          select: {
            ledgerId: true,
            amount: true,
            ledger: { select: { ledgerCode: true, ledgerName: true } },
            transaction: {
              select: {
                entries: {
                  where: { entryType: 'DEBIT', ledgerId: { in: ledgerIds } },
                  select: { ledgerId: true, entryType: true },
                },
              },
            },
          },
        })
      : [];

    const creditsByDebitLedger = new Map();
    for (const entry of creditEntries || []) {
      const debitLedgerIds = [
        ...new Set(
          (entry.transaction?.entries || [])
            .filter((line) => line.entryType == null || line.entryType === 'DEBIT')
            .map((line) => line.ledgerId)
            .filter((id) => ledgerIdSet.has(id)),
        ),
      ];
      for (const debitLedgerId of debitLedgerIds) {
        if (entry.ledgerId == null || entry.ledgerId === debitLedgerId) continue;
        if (!creditsByDebitLedger.has(debitLedgerId)) creditsByDebitLedger.set(debitLedgerId, new Map());
        const byCreditLedger = creditsByDebitLedger.get(debitLedgerId);
        const existing = byCreditLedger.get(entry.ledgerId);
        if (!existing) {
          byCreditLedger.set(entry.ledgerId, {
            ledgerId: entry.ledgerId,
            ledgerCode: entry.ledger?.ledgerCode ?? null,
            ledgerName: entry.ledger?.ledgerName ?? null,
            amount: coerceNumber(entry.amount),
          });
        } else {
          existing.amount += coerceNumber(entry.amount);
        }
      }
    }

    const creditsFor = (debitLedgerId) => {
      const grouped = creditsByDebitLedger.get(debitLedgerId);
      if (!grouped) return [];
      return [...grouped.values()]
        .map((line) => ({ ...line, amount: round2(line.amount) }))
        .filter((line) => line.amount !== 0)
        .sort((a, b) => {
          const byName = String(a.ledgerName || '').localeCompare(String(b.ledgerName || ''));
          if (byName !== 0) return byName;
          return (a.ledgerId ?? 0) - (b.ledgerId ?? 0);
        });
    };

    const items = (categories || []).map((row) => ({
      categoryId: row.id,
      categoryName: row.name,
      ledgerId: row.ledger_id ?? null,
      ledgerCode: row.ledger?.ledgerCode || null,
      ledgerName: row.ledger?.ledgerName || null,
      amount: round2(row.ledger_id != null ? amountByLedger.get(row.ledger_id) || 0 : 0),
      credits: row.ledger_id != null ? creditsFor(row.ledger_id) : [],
    }));

    return {
      from: monthFrom,
      to: asOfStr,
      total: round2(items.reduce((sum, row) => sum + row.amount, 0)),
      items,
    };
  }

  async _getProfitLossSnapshot(monthFrom, asOfStr, inventoryDash) {
    const [pnl, bs] = await Promise.all([
      this.getProfitLoss({ from: monthFrom, to: asOfStr }),
      this.getBalanceSheet({ asOf: asOfStr }),
    ]);

    return {
      period: { from: monthFrom, to: asOfStr },
      income: pnl.income?.total,
      costOfGoodsSold: pnl.costOfGoodsSold?.total,
      grossProfit: pnl.grossProfit,
      operatingExpenses: pnl.operatingExpenses?.total,
      netProfit: pnl.netProfit,
      isProfit: pnl.isProfit,
      inventoryValue: round2(inventoryDash.totalValue || 0).toFixed(2),
      totalAssets: bs.totalAssets,
      totalLiabilities: bs.totalLiabilities,
      totalCapital: bs.totalCapital,
      totalLiabilitiesAndCapital: bs.totalLiabilitiesAndCapital,
    };
  }

  async _getFyTrend(months) {
    const points = await Promise.all(
      months.map(async (m) => {
        const pnl = await this.getProfitLoss({ from: m.from, to: m.to });
        const income = parseFloat(pnl.income?.total || 0);
        const expenses =
          parseFloat(pnl.costOfGoodsSold?.total || 0) +
          parseFloat(pnl.operatingExpenses?.total || 0);
        return {
          month: m.month,
          monthLabel: m.monthLabel,
          income: round2(income),
          expenses: round2(expenses),
          sales: round2(income),
          grossProfit: round2(pnl.grossProfit),
          netProfit: round2(pnl.netProfit),
        };
      })
    );
    return points;
  }

  // ── Trial Balance (grouped) ──────────────────────────────────

  async getTrialBalanceGrouped({ asOf, from, to } = {}) {
    const flat = await this.getTrialBalance({ asOf: to || asOf, from, to });
    const ledgerCodes = flat.ledgers.map((l) => l.ledgerCode);

    const dbLedgers = await prisma.ledger.findMany({
      where: { ledgerCode: { in: ledgerCodes }, delete_status: false },
      select: {
        id: true,
        ledgerCode: true,
        ledgerName: true,
        ledgerType: true,
        accountGroupId: true,
        accountGroup: { select: { id: true, groupCode: true, groupName: true, sortOrder: true } },
      },
    });

    const ledgerByCode = Object.fromEntries(dbLedgers.map((l) => [l.ledgerCode, l]));
    const groupMap = new Map();

    for (const row of flat.ledgers) {
      const ledger = ledgerByCode[row.ledgerCode];
      const group = ledger?.accountGroup;
      if (!group) continue;

      if (!groupMap.has(group.id)) {
        groupMap.set(group.id, {
          groupCode: group.groupCode,
          groupName: group.groupName,
          sortOrder: group.sortOrder,
          totalDebit: 0,
          totalCredit: 0,
          netBalance: 0,
          ledgers: [],
        });
      }

      const g = groupMap.get(group.id);
      const dr = parseFloat(row.totalDebit) || 0;
      const cr = parseFloat(row.totalCredit) || 0;
      const net = parseFloat(row.netBalance) || 0;
      g.totalDebit += dr;
      g.totalCredit += cr;
      g.netBalance += net;

      if (EXPAND_TRIAL_BALANCE_GROUPS.has(group.groupCode)) {
        g.ledgers.push({
          ledgerCode: row.ledgerCode,
          ledgerName: row.ledgerName,
          ledgerType: row.ledgerType,
          totalDebit: row.totalDebit,
          totalCredit: row.totalCredit,
          netBalance: row.netBalance,
        });
      }
    }

    const groups = [...groupMap.values()]
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
      .map((g) => ({
        groupCode: g.groupCode,
        groupName: g.groupName,
        totalDebit: g.totalDebit.toFixed(2),
        totalCredit: g.totalCredit.toFixed(2),
        netBalance: g.netBalance.toFixed(2),
        ledgers: g.ledgers.sort((a, b) => a.ledgerCode.localeCompare(b.ledgerCode)),
      }));

    return {
      asOf: flat.asOf,
      isBalanced: flat.isBalanced,
      totalDebit: flat.totalDebit,
      totalCredit: flat.totalCredit,
      groups,
    };
  }
}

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
  localDayBounds,
  resolveInclusiveRange,
  priorEqualWindow,
  monthsOverlappingRange,
} from '../utils/calendarDate.js';

const accountGroupService = new AccountGroupService();
const ledgerService = new LedgerService();
const inventoryService = new InventoryService();

const EXPAND_TRIAL_BALANCE_GROUPS = new Set(['GRP-SUNDRY-DEBTORS', 'GRP-SUNDRY-CREDITORS']);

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

async function sumEntriesByLedgerType(types, entryType, txnDateFilter) {
  return prisma.transactionEntry.groupBy({
    by: ['ledgerId'],
    where: {
      entryType,
      ledger: { ledgerType: { in: types }, delete_status: false },
      ...(txnDateFilter && { transaction: { transactionDate: txnDateFilter, isPosted: true } }),
    },
    _sum: { amount: true },
  });
}

export class FinancialReportService {

  // ── P&L ─────────────────────────────────────────────────────

  async getProfitLoss({ from, to }) {
    const filter = from || to ? dateRange(from, to) : undefined;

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
    const incomeCredits = await sumEntriesByLedgerType(['INCOME'], 'CREDIT', filter);
    const incomeDebits  = await sumEntriesByLedgerType(['INCOME'], 'DEBIT',  filter);
    // Aggregate: EXPENSE ledgers = DEBIT entries
    const expenseDebits  = await sumEntriesByLedgerType(['EXPENSE'], 'DEBIT',  filter);
    const expenseCredits = await sumEntriesByLedgerType(['EXPENSE'], 'CREDIT', filter);
    // GST ledger entries
    const gstOutputCredits = gstOutputLedger ? await prisma.transactionEntry.aggregate({
      where: { ledgerId: gstOutputLedger.id, entryType: 'CREDIT', ...(filter && { transaction: { transactionDate: filter, isPosted: true } }) },
      _sum: { amount: true },
    }) : { _sum: { amount: 0 } };
    const gstInputDebits = gstInputLedger ? await prisma.transactionEntry.aggregate({
      where: { ledgerId: gstInputLedger.id, entryType: 'DEBIT', ...(filter && { transaction: { transactionDate: filter, isPosted: true } }) },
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
      period: { from: from || null, to: to || null },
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

  async getLedgerStatement({ ledgerId, from, to, asOf }) {
    if (!ledgerId) throw new APIError('ledgerId is required', 400, 'VALIDATION_ERROR');
    const lid = parseInt(ledgerId);
    const ledger = await prisma.ledger.findFirst({ where: { id: lid, delete_status: false } });
    if (!ledger) throw new APIError('Ledger not found', 404, 'NOT_FOUND');

    const end = to || asOf || undefined;
    const { fromStart, txnDate } = ledgerStatementTxnDateFilter(from, end);
    const isDebitNormal = ['ASSET', 'EXPENSE'].includes(ledger.ledgerType);

    let openingBalance = parseFloat(ledger.openingBalance);
    if (fromStart) {
      const priorEntries = await prisma.transactionEntry.findMany({
        where: {
          ledgerId: lid,
          transaction: { transactionDate: { lt: fromStart }, isPosted: true },
        },
        select: { entryType: true, amount: true },
        orderBy: [{ transaction: { transactionDate: 'asc' } }, { id: 'asc' }],
      });
      for (const e of priorEntries) {
        openingBalance = applyLedgerEntryBalance(
          openingBalance,
          e.entryType,
          parseFloat(e.amount),
          isDebitNormal
        );
      }
    }

    const entries = await prisma.transactionEntry.findMany({
      where: {
        ledgerId: lid,
        ...(txnDate && { transaction: { transactionDate: txnDate, isPosted: true } }),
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
      running = applyLedgerEntryBalance(running, e.entryType, amt, isDebitNormal);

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

  async getTrialBalance({ asOf }) {
    const filter = asOf ? { lte: new Date(new Date(asOf).setHours(23, 59, 59, 999)) } : undefined;

    const ledgers = await prisma.ledger.findMany({
      where: { delete_status: false },
      orderBy: [{ ledgerType: 'asc' }, { ledgerCode: 'asc' }],
    });

    const debits  = await prisma.transactionEntry.groupBy({ by: ['ledgerId'], where: { entryType: 'DEBIT',  ...(filter && { transaction: { transactionDate: filter, isPosted: true } }) }, _sum: { amount: true } });
    const credits = await prisma.transactionEntry.groupBy({ by: ['ledgerId'], where: { entryType: 'CREDIT', ...(filter && { transaction: { transactionDate: filter, isPosted: true } }) }, _sum: { amount: true } });

    const drMap = Object.fromEntries(debits.map(r  => [r.ledgerId, parseFloat(r._sum.amount || 0)]));
    const crMap = Object.fromEntries(credits.map(r => [r.ledgerId, parseFloat(r._sum.amount || 0)]));

    let totalDr = 0, totalCr = 0;
    const rows = ledgers.map(l => {
      const dr = drMap[l.id] || 0;
      const cr = crMap[l.id] || 0;
      totalDr += dr;
      totalCr += cr;
      const isDebitNormal = ['ASSET', 'EXPENSE'].includes(l.ledgerType);
      const netBalance = isDebitNormal ? dr - cr : cr - dr;
      return {
        ledgerCode: l.ledgerCode, ledgerName: l.ledgerName, ledgerType: l.ledgerType,
        totalDebit: dr.toFixed(2), totalCredit: cr.toFixed(2),
        netBalance: netBalance.toFixed(2),
        normalBalance: isDebitNormal ? 'DEBIT' : 'CREDIT',
      };
    }).filter(r => parseFloat(r.totalDebit) > 0 || parseFloat(r.totalCredit) > 0);

    return {
      asOf: asOf || null,
      isBalanced: Math.abs(totalDr - totalCr) < 0.01,
      totalDebit: totalDr.toFixed(2),
      totalCredit: totalCr.toFixed(2),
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

  async getBalanceSheet({ asOf }) {
    const rootCodes = ['GRP-ASSETS', 'GRP-LIABILITIES'];
    const roots = await prisma.accountGroup.findMany({
      where: { groupCode: { in: rootCodes }, delete_status: false },
      orderBy: { sortOrder: 'asc' },
    });

    const sections = [];
    let totalAssets = 0;
    let totalLiabilities = 0;

    for (const root of roots) {
      const summary = await accountGroupService.getSummary({ groupId: root.id, asOf });
      const total = parseFloat(summary.totalBalance || 0);
      sections.push({
        groupCode: root.groupCode,
        groupName: root.groupName,
        nature: root.nature,
        totalBalance: summary.totalBalance,
        childGroups: summary.childGroups,
        ledgers: summary.ledgers,
      });
      if (root.groupCode === 'GRP-ASSETS') totalAssets = total;
      else if (root.groupCode === 'GRP-LIABILITIES') totalLiabilities = total;
    }

    const liabSection = sections.find((s) => s.groupCode === 'GRP-LIABILITIES');
    const capitalSummary = findSummaryGroupByCode(liabSection?.childGroups, 'GRP-CAPITAL');
    const totalCapital = capitalSummary ? parseFloat(capitalSummary.totalBalance || 0) : 0;

    return {
      asOf: asOf || null,
      sections,
      totalAssets: totalAssets.toFixed(2),
      totalLiabilities: totalLiabilities.toFixed(2),
      totalCapital: totalCapital.toFixed(2),
      totalLiabilitiesAndCapital: totalLiabilities.toFixed(2),
      isBalanced: Math.abs(totalAssets - totalLiabilities) < 0.02,
    };
  }

  // ── Dashboard Summary ────────────────────────────────────────

  async getSummary({ from, to }) {
    const filter = from || to ? dateRange(from, to) : undefined;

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
      select: { id: true, ledgerName: true, currentBalance: true },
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

    return {
      cashBalance: cashLedger ? parseFloat(cashLedger.currentBalance).toFixed(2) : '0.00',
      bankBalances: bankLedgers
        .filter(l => l.id !== cashLedger?.id)
        .map(l => ({ ledgerName: l.ledgerName, balance: parseFloat(l.currentBalance).toFixed(2) })),
      totalReceivable: arLedger ? parseFloat(arLedger.currentBalance).toFixed(2) : '0.00',
      totalPayable:    apLedger ? parseFloat(apLedger.currentBalance).toFixed(2) : '0.00',
      periodIncome:    income.toFixed(2),
      periodExpenses:  expenses.toFixed(2),
      netProfit:       (income - expenses).toFixed(2),
    };
  }

  // ── Finance Dashboard ────────────────────────────────────────

  /** Cash and bank ledgers: live currentBalance minus posted entries after `asOfEnd`. */
  async _cashBankTotalAsOf(asOfEnd) {
    const ledgers = await ledgerService.getCashBankLedgers();
    const rows = (ledgers || []).filter((ledger) => ledger.id != null);
    if (!rows.length) return 0;
    const ids = rows.map((ledger) => ledger.id);
    const entryWhere = (entryType) => ({
      ledgerId: { in: ids },
      entryType,
      transaction: { isPosted: true, transactionDate: { gt: asOfEnd } },
    });
    const [laterDebits, laterCredits] = await Promise.all([
      prisma.transactionEntry.groupBy({
        by: ['ledgerId'],
        where: entryWhere('DEBIT'),
        _sum: { amount: true },
      }),
      prisma.transactionEntry.groupBy({
        by: ['ledgerId'],
        where: entryWhere('CREDIT'),
        _sum: { amount: true },
      }),
    ]);
    const debits = allocationMap(
      (laterDebits || []).map((row) => ({ ledgerId: row.ledgerId, _sum: { allocatedAmount: row._sum?.amount } })),
      'ledgerId',
    );
    const credits = allocationMap(
      (laterCredits || []).map((row) => ({ ledgerId: row.ledgerId, _sum: { allocatedAmount: row._sum?.amount } })),
      'ledgerId',
    );
    return rows.reduce((sum, ledger) => {
      const asOfBalance = coerceNumber(ledger.currentBalance) - (debits.get(ledger.id) || 0) + (credits.get(ledger.id) || 0);
      return sum + asOfBalance;
    }, 0);
  }

  /** Customer bills dated on or before `asOfEnd`, minus receipts posted on or before that day. */
  async _receivableOutstandingAsOf(asOfEnd) {
    const invoices = await prisma.invoice.findMany({
      where: {
        deleteStatus: false,
        status: { in: ['ISSUED', 'PARTIALLY_PAID', 'PAID'] },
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

  async getDashboard({ from, to } = {}) {
    const range = resolveInclusiveRange({ from, to });
    if (range.error) throw new APIError(range.error, 400, 'VALIDATION_ERROR');
    const asOfDate = range.toDate;
    const asOfStr = range.to;
    const periodStart = localDayBounds(range.fromDate).start;
    const asOfEnd = localDayBounds(range.toDate).end;
    const priorWindow = priorEqualWindow(range.fromDate, range.toDate);
    const fy = range.financialYear;

    const [
      daySalesAgg,
      dayPurchasesAgg,
      dayExpensesAgg,
      dayCollectionAgg,
      dayPnl,
      receivableOutstanding,
      payablesPending,
      cashBankTotal,
      inventoryDash,
      fyTrendMonths,
      priorCollectionAgg,
      priorPnl,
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
        where: {
          delete_status: false,
          cancelledStatus: false,
          paymentDate: { gte: periodStart, lte: asOfEnd },
        },
        _sum: { totalAmount: true },
      }),
      this.getProfitLoss({ from: range.from, to: asOfStr }),
      this._receivableOutstandingAsOf(asOfEnd),
      this._payablesPendingAsOf(asOfEnd),
      this._cashBankTotalAsOf(asOfEnd),
      inventoryService.getInventoryDashboardEnhanced({}),
      Promise.resolve(monthsOverlappingRange(range.fromDate, range.toDate)),
      prisma.customerPaymentVoucher.aggregate({
        where: {
          delete_status: false,
          cancelledStatus: false,
          paymentDate: { gte: priorWindow.start, lte: priorWindow.end },
        },
        _sum: { totalAmount: true },
      }),
      this.getProfitLoss({ from: priorWindow.from, to: priorWindow.to }),
    ]);

    const currentMonth = readPnlMonth(dayPnl);
    const priorMonth = readPnlMonth(priorPnl);
    const monthCards = {
      sales: { amount: currentMonth.sales, priorAmount: priorMonth.sales },
      costOfGoods: { amount: currentMonth.costOfGoods, priorAmount: priorMonth.costOfGoods },
      grossProfit: {
        amount: currentMonth.grossProfit,
        priorAmount: priorMonth.grossProfit,
        marginPct: currentMonth.grossMarginPct,
      },
      operatingExpenses: {
        amount: currentMonth.operatingExpenses,
        priorAmount: priorMonth.operatingExpenses,
      },
      netProfit: {
        amount: currentMonth.netProfit,
        priorAmount: priorMonth.netProfit,
        marginPct: currentMonth.netMarginPct,
      },
      collection: {
        amount: round2(dayCollectionAgg._sum?.totalAmount),
        priorAmount: round2(priorCollectionAgg._sum?.totalAmount),
      },
    };

    const [receivablesRisk, expenseBreakup, profitLossSnapshot, fyTrend, collectionByCustomer] = await Promise.all([
      this._getReceivablesRisk(asOfDate),
      this._getExpenseBreakup(range.from, asOfStr),
      this._getProfitLossSnapshot(range.from, asOfStr, inventoryDash),
      this._getFyTrend(fyTrendMonths),
      this._getCollectionByCustomer(range.fromDate, asOfDate),
    ]);

    return {
      asOf: asOfStr,
      from: range.from,
      to: range.to,
      financialYear: { label: fy.label, start: fy.from, end: fy.to },
      today: {
        todaySales: round2(daySalesAgg._sum?.totalAmount),
        todayCollection: round2(dayCollectionAgg._sum?.totalAmount),
        todayPurchases: round2(dayPurchasesAgg._sum?.totalAmount),
        todayExpenses: round2(dayExpensesAgg._sum?.amount),
        grossProfit: round2(dayPnl.grossProfit),
        netProfit: round2(dayPnl.netProfit),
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
   * Per-customer Balance (unpaid whose credit-days date, or stored dueDate,
   * is on or before the range end) and Actual (receipts from `fromDate`
   * through that end). Target = Balance + Actual.
   */
  async _getCollectionByCustomer(fromDate, toDate) {
    const from = localDayBounds(fromDate).start;
    const asOfEnd = localDayBounds(toDate).end;

    const [targetInvoices, paymentVouchers] = await Promise.all([
      prisma.invoice.findMany({
        where: {
          deleteStatus: false,
          status: { in: ['ISSUED', 'PARTIALLY_PAID'] },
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
        where: {
          delete_status: false,
          cancelledStatus: false,
          paymentDate: { gte: from, lte: asOfEnd },
        },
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

  async _getReceivablesRisk(asOfDate) {
    const cutoff = new Date(asOfDate);
    cutoff.setHours(0, 0, 0, 0);
    cutoff.setDate(cutoff.getDate() - 90);

    const invoices = await prisma.invoice.findMany({
      where: {
        deleteStatus: false,
        status: { in: ['ISSUED', 'PARTIALLY_PAID'] },
        dueDate: { lt: cutoff },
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
    const pnl = await this.getProfitLoss({ from: monthFrom, to: asOfStr });
    const rows = [
      ...(pnl.costOfGoodsSold?.breakdown || []).map((r) => ({
        ledgerCode: r.ledgerCode,
        ledgerName: r.ledgerName,
        amount: round2(r.amount),
        category: 'direct',
      })),
      ...(pnl.operatingExpenses?.breakdown || []).map((r) => ({
        ledgerCode: r.ledgerCode,
        ledgerName: r.ledgerName,
        amount: round2(r.amount),
        category: 'indirect',
      })),
    ]
      .filter((r) => r.amount > 0)
      .sort((a, b) => b.amount - a.amount);

    return {
      from: monthFrom,
      to: asOfStr,
      total: round2(rows.reduce((s, r) => s + r.amount, 0)),
      items: rows,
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

  async getTrialBalanceGrouped({ asOf }) {
    const flat = await this.getTrialBalance({ asOf });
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

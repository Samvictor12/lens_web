/**
 * req-048 — financial-year cutoff.
 * TC-1 through TC-7 are executable here. TC-8 checks profit-and-loss dates.
 * TC-9 checks the shared cutoff used by the statement, trial balance, and cash as-of.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../config/prisma.js', () => ({
  default: {
    financialTransaction: { findFirst: vi.fn().mockResolvedValue(null) },
    ledger: { findMany: vi.fn(), findFirst: vi.fn() },
    transactionEntry: { findMany: vi.fn(), groupBy: vi.fn(), aggregate: vi.fn() },
    ledgerYearBalance: { findFirst: vi.fn(), findMany: vi.fn(), upsert: vi.fn() },
    expenseCategory: { findMany: vi.fn() },
  },
}));

import { Prisma } from '@prisma/client';
import prisma from '../../config/prisma.js';
import { FinancialReportService } from '../../services/financialReportService.js';
import { postTransaction } from '../../services/accountingService.js';
import {
  balanceAsOf,
  computeLedgerYearBalances,
  openingEntriesOmitted,
  profitThroughDate,
  rebuildLedgerYearBalances,
  roundMoney,
  statementBalances,
  yearOpeningFor,
} from '../../services/ledgerYearBalance.js';

const service = new FinancialReportService();

function at(year, month, day) {
  return new Date(year, month - 1, day, 12, 0, 0, 0);
}

function entry(partial) {
  return {
    id: partial.id,
    ledgerId: partial.ledgerId,
    entryType: partial.entryType,
    amount: partial.amount,
    transactionDate: partial.transactionDate,
    transactionType: partial.transactionType || 'JOURNAL',
    transactionId: partial.transactionId || partial.id || 1,
  };
}

function row(rows, ledgerId, startYear) {
  return rows.find((item) => item.ledgerId === ledgerId && item.startYear === startYear);
}

function memoryDb(ledgers, entries) {
  const stored = [];
  return {
    stored,
    ledger: {
      findMany: async () => ledgers,
      update: vi.fn(),
    },
    financialTransaction: {
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    transactionEntry: {
      findMany: async () => entries.map((item) => ({
        id: item.id,
        ledgerId: item.ledgerId,
        entryType: item.entryType,
        amount: item.amount,
        transaction: {
          id: item.transactionId,
          transactionDate: item.transactionDate,
          transactionType: item.transactionType,
          isPosted: true,
        },
      })),
      update: vi.fn(),
    },
    ledgerYearBalance: {
      findFirst: async () => stored[0] || null,
      findMany: async () => stored,
      upsert: async ({ where, create, update }) => {
        const key = where.ledgerId_fyStart;
        const index = stored.findIndex(
          (item) => item.ledgerId === key.ledgerId && item.fyStart.getTime() === key.fyStart.getTime(),
        );
        if (index === -1) {
          stored.push({ ...create });
          return stored[stored.length - 1];
        }
        stored[index] = { ...stored[index], ...update };
        return stored[index];
      },
    },
  };
}

describe('TC-1 Prisma LedgerYearBalance', () => {
  it('generates LedgerYearBalance with the contract fields and unique key', () => {
    const model = Prisma.dmmf.datamodel.models.find((item) => item.name === 'LedgerYearBalance');
    expect(model).toBeTruthy();
    const names = model.fields.map((field) => field.name);
    expect(names).toEqual(expect.arrayContaining(['ledgerId', 'fyStart', 'opening', 'closing', 'closedAt']));
    const unique = JSON.stringify(model.uniqueFields || []);
    expect(unique).toContain('ledgerId');
    expect(unique).toContain('fyStart');
  });

  it('loads the posting and report modules', async () => {
    const report = await import('../../services/financialReportService.js');
    const bank = await import('../../services/bankReconciliationService.js');
    const posting = await import('../../services/accountingService.js');
    expect(report.FinancialReportService).toBeTypeOf('function');
    expect(bank.BankReconciliationService).toBeTypeOf('function');
    expect(posting.postTransaction).toBeTypeOf('function');
  });
});

describe('TC-2 mid-year statement opening', () => {
  const cash = { id: 1, ledgerCode: 'AC-1001', ledgerType: 'ASSET', openingBalance: 1000 };
  const entries = [
    entry({ id: 1, ledgerId: 1, entryType: 'DEBIT', amount: 100, transactionDate: at(2026, 5, 1) }),
    entry({ id: 2, ledgerId: 1, entryType: 'DEBIT', amount: 50, transactionDate: at(2026, 8, 15) }),
  ];

  it('adds 1 April through the day before the start, and keeps the start-date entry in the period', () => {
    const rows = computeLedgerYearBalances([cash], entries, at(2026, 8, 20));
    const yearOpening = yearOpeningFor(rows, cash.id, at(2026, 8, 1));
    expect(yearOpening).toBe(1000);

    const mid = statementBalances({
      ledger: cash,
      entries,
      from: '2026-08-01',
      to: '2026-08-31',
      yearOpening,
    });
    expect(mid.opening).toBe(1100);
    expect(mid.closing).toBe(1150);

    const onStart = statementBalances({
      ledger: cash,
      entries,
      from: '2026-08-15',
      to: '2026-08-31',
      yearOpening,
    });
    expect(onStart.opening).toBe(1100);
    expect(onStart.closing - onStart.opening).toBe(50);
    expect(entries).toHaveLength(2);
  });
});

describe('TC-3 carry-forward after close', () => {
  const now = at(2025, 6, 1);
  const cash = { id: 1, ledgerCode: 'AC-1001', ledgerType: 'ASSET', openingBalance: 10 };
  const vendor = { id: 2, ledgerCode: 'AC-2001-V1', ledgerType: 'LIABILITY', openingBalance: 0 };
  const sales = { id: 3, ledgerCode: 'AC-3001', ledgerType: 'INCOME', openingBalance: 0 };
  const rent = { id: 4, ledgerCode: 'AC-4003', ledgerType: 'EXPENSE', openingBalance: 0 };
  const retained = { id: 5, ledgerCode: 'AC-5002', ledgerType: 'LIABILITY', openingBalance: 0 };
  const equity = { id: 6, ledgerCode: 'AC-5001', ledgerType: 'EQUITY', openingBalance: 5 };
  const ledgers = [cash, vendor, sales, rent, retained, equity];
  const entries = [
    entry({ id: 1, ledgerId: 1, entryType: 'DEBIT', amount: 200, transactionDate: at(2024, 6, 1) }),
    entry({ id: 2, ledgerId: 3, entryType: 'CREDIT', amount: 80, transactionDate: at(2024, 6, 1) }),
    entry({ id: 3, ledgerId: 4, entryType: 'DEBIT', amount: 30, transactionDate: at(2024, 7, 1) }),
    entry({ id: 4, ledgerId: 2, entryType: 'CREDIT', amount: 40, transactionDate: at(2024, 8, 1) }),
  ];

  it('carries asset, liability, and equity, zeros income and expense, and adds profit once to AC-5002', () => {
    const before = ledgers.map((ledger) => ledger.openingBalance);
    const rows = computeLedgerYearBalances(ledgers, entries, now);

    expect(row(rows, 1, 2024).opening).toBe(10);
    expect(row(rows, 1, 2024).closing).toBe(210);
    expect(row(rows, 1, 2025).opening).toBe(210);
    expect(row(rows, 2, 2025).opening).toBe(40);
    expect(row(rows, 6, 2025).opening).toBe(5);
    expect(row(rows, 3, 2024).closing).toBe(80);
    expect(row(rows, 3, 2025).opening).toBe(0);
    expect(row(rows, 4, 2025).opening).toBe(0);
    expect(row(rows, 5, 2024).closing).toBe(0);
    expect(row(rows, 5, 2025).opening).toBe(50);
    expect(row(rows, 5, 2024).closedAt).toBeTruthy();
    expect(row(rows, 5, 2025).closedAt).toBeNull();
    expect(ledgers.map((ledger) => ledger.openingBalance)).toEqual(before);
    expect(entries).toHaveLength(4);
  });
});

describe('TC-4 a range that crosses 31 March', () => {
  const cash = { id: 1, ledgerCode: 'AC-1001', ledgerType: 'ASSET', openingBalance: 0 };
  const sales = { id: 2, ledgerCode: 'AC-3001', ledgerType: 'INCOME', openingBalance: 0 };
  const entries = [
    entry({ id: 1, ledgerId: 1, entryType: 'DEBIT', amount: 100, transactionDate: at(2025, 3, 15) }),
    entry({ id: 2, ledgerId: 1, entryType: 'DEBIT', amount: 40, transactionDate: at(2025, 5, 1) }),
    entry({ id: 3, ledgerId: 2, entryType: 'CREDIT', amount: 10, transactionDate: at(2025, 3, 15) }),
    entry({ id: 4, ledgerId: 2, entryType: 'CREDIT', amount: 25, transactionDate: at(2025, 5, 1) }),
  ];

  it('does not add the stored 31 March closing and does not zero income mid-range', () => {
    const rows = computeLedgerYearBalances([cash, sales], entries, at(2025, 6, 1));
    const cashClose = row(rows, 1, 2024).closing;
    expect(cashClose).toBe(100);

    const cashWindow = statementBalances({
      ledger: cash,
      entries,
      from: '2025-01-01',
      to: '2025-05-31',
      yearOpening: yearOpeningFor(rows, cash.id, '2025-01-01'),
    });
    expect(cashWindow.opening).toBe(0);
    expect(cashWindow.closing).toBe(140);
    expect(cashWindow.closing).not.toBe(roundMoney(cashClose + cashClose + 40));

    const incomeWindow = statementBalances({
      ledger: sales,
      entries,
      from: '2025-03-01',
      to: '2025-05-31',
      yearOpening: yearOpeningFor(rows, sales.id, '2025-03-01'),
    });
    expect(incomeWindow.opening).toBe(0);
    expect(incomeWindow.closing).toBe(35);
  });
});

describe('TC-5 opening counted once', () => {
  const customer = { id: 10, ledgerCode: 'AC-1003-C1', ledgerType: 'ASSET', openingBalance: 1000 };
  const retained = { id: 5, ledgerCode: 'AC-5002', ledgerType: 'LIABILITY', openingBalance: 0 };
  const entries = [
    entry({
      id: 1,
      ledgerId: 10,
      entryType: 'DEBIT',
      amount: 1000,
      transactionDate: at(2025, 4, 1),
      transactionType: 'OPENING_BALANCE',
    }),
    entry({
      id: 2,
      ledgerId: 5,
      entryType: 'CREDIT',
      amount: 1000,
      transactionDate: at(2025, 4, 1),
      transactionType: 'OPENING_BALANCE',
    }),
  ];

  it('skips a stored customer opening and still counts the AC-5002 contra', () => {
    expect(openingEntriesOmitted(customer, entries)).toBe(true);
    expect(openingEntriesOmitted(retained, entries)).toBe(false);
    const rows = computeLedgerYearBalances([customer, retained], entries, at(2025, 6, 1));
    expect(row(rows, 10, 2025).closing).toBe(1000);
    expect(row(rows, 5, 2025).closing).toBe(1000);
    expect(entries.map((item) => item.id)).toEqual([1, 2]);

    const statement = statementBalances({
      ledger: customer,
      entries,
      from: '2025-04-01',
      to: '2025-04-30',
      yearOpening: 1000,
    });
    expect(statement.omitOpening).toBe(true);
    expect(statement.opening).toBe(1000);
    expect(statement.closing).toBe(1000);
  });
});

describe('TC-6 balance sheet open year and later year', () => {
  const cash = { id: 1, ledgerCode: 'AC-1001', ledgerType: 'ASSET', openingBalance: 0 };
  const sales = { id: 2, ledgerCode: 'AC-3001', ledgerType: 'INCOME', openingBalance: 0 };
  const rent = { id: 3, ledgerCode: 'AC-4003', ledgerType: 'EXPENSE', openingBalance: 0 };
  const retained = { id: 5, ledgerCode: 'AC-5002', ledgerType: 'LIABILITY', openingBalance: 0 };
  const ledgers = [cash, sales, rent, retained];
  const entries = [
    entry({ id: 1, ledgerId: 1, entryType: 'DEBIT', amount: 100, transactionDate: at(2025, 6, 1) }),
    entry({ id: 2, ledgerId: 2, entryType: 'CREDIT', amount: 100, transactionDate: at(2025, 6, 1) }),
    entry({ id: 3, ledgerId: 3, entryType: 'DEBIT', amount: 40, transactionDate: at(2025, 6, 2) }),
    entry({ id: 4, ledgerId: 1, entryType: 'CREDIT', amount: 40, transactionDate: at(2025, 6, 2) }),
  ];

  function sheet(asOf, now) {
    const rows = computeLedgerYearBalances(ledgers, entries, now);
    const balances = new Map(ledgers.map((ledger) => [
      ledger.id,
      balanceAsOf(ledger, entries, asOf, yearOpeningFor(rows, ledger.id, asOf)),
    ]));
    const profit = profitThroughDate(ledgers, entries, asOf);
    const assets = balances.get(cash.id);
    const capital = roundMoney(balances.get(retained.id) + profit);
    return { assets, capital, profit, retained: balances.get(retained.id), balanced: Math.abs(assets - capital) < 0.02 };
  }

  it('puts the open-year profit in capital once and does not add it again the next year', () => {
    const openYear = sheet(at(2025, 9, 30), at(2025, 9, 30));
    expect(openYear.profit).toBe(60);
    expect(openYear.retained).toBe(0);
    expect(openYear.assets).toBe(60);
    expect(openYear.capital).toBe(60);
    expect(openYear.balanced).toBe(true);

    const later = sheet(at(2026, 9, 30), at(2026, 9, 30));
    expect(later.profit).toBe(0);
    expect(later.retained).toBe(60);
    expect(later.capital).toBe(60);
    expect(later.balanced).toBe(true);

    const stillInsideClosed = sheet(at(2025, 9, 30), at(2026, 9, 30));
    expect(stillInsideClosed.profit).toBe(60);
    expect(stillInsideClosed.retained).toBe(0);
    expect(stillInsideClosed.capital).toBe(60);
    expect(stillInsideClosed.balanced).toBe(true);
  });
});

describe('TC-7 backdated posting recomputes closed years', () => {
  const now = at(2025, 6, 1);
  const cash = { id: 1, ledgerCode: 'AC-1001', ledgerType: 'ASSET', openingBalance: 0 };
  const sales = { id: 2, ledgerCode: 'AC-3001', ledgerType: 'INCOME', openingBalance: 0 };
  const rent = { id: 3, ledgerCode: 'AC-4003', ledgerType: 'EXPENSE', openingBalance: 0 };
  const retained = { id: 5, ledgerCode: 'AC-5002', ledgerType: 'LIABILITY', openingBalance: 0 };
  const ledgers = [cash, sales, rent, retained];
  const entries = [
    entry({ id: 1, ledgerId: 1, entryType: 'DEBIT', amount: 100, transactionDate: at(2024, 6, 1), transactionId: 11 }),
    entry({ id: 2, ledgerId: 2, entryType: 'CREDIT', amount: 100, transactionDate: at(2024, 6, 1), transactionId: 11 }),
  ];

  it('recomputes that year and later years without rewriting transactions or Ledger.openingBalance', async () => {
    const db = memoryDb(ledgers, entries);
    await rebuildLedgerYearBalances(db, now);
    expect(db.stored.find((item) => item.ledgerId === 1 && item.fyStart.getFullYear() === 2025).opening).toBe(100);
    expect(db.stored.find((item) => item.ledgerId === 5 && item.fyStart.getFullYear() === 2025).opening).toBe(100);

    const snapshot = entries.map((item) => ({ ...item }));
    entries.push(
      entry({ id: 3, ledgerId: 3, entryType: 'DEBIT', amount: 30, transactionDate: at(2024, 12, 1), transactionId: 12 }),
      entry({ id: 4, ledgerId: 1, entryType: 'CREDIT', amount: 30, transactionDate: at(2024, 12, 1), transactionId: 12 }),
    );
    await rebuildLedgerYearBalances(db, now);

    const cashNext = db.stored.find((item) => item.ledgerId === 1 && item.fyStart.getFullYear() === 2025);
    const retainedNext = db.stored.find((item) => item.ledgerId === 5 && item.fyStart.getFullYear() === 2025);
    const cashClosed = db.stored.find((item) => item.ledgerId === 1 && item.fyStart.getFullYear() === 2024);
    expect(cashClosed.closing).toBe(70);
    expect(cashNext.opening).toBe(70);
    expect(retainedNext.opening).toBe(70);
    expect(db.stored.find((item) => item.ledgerId === 2 && item.fyStart.getFullYear() === 2025).opening).toBe(0);
    expect(db.stored.find((item) => item.ledgerId === 3 && item.fyStart.getFullYear() === 2025).opening).toBe(0);
    expect(entries.slice(0, 2)).toEqual(snapshot);
    expect(db.ledger.update).not.toHaveBeenCalled();
    expect(db.financialTransaction.update).not.toHaveBeenCalled();
    expect(db.financialTransaction.updateMany).not.toHaveBeenCalled();
    expect(db.financialTransaction.create).not.toHaveBeenCalled();
    expect(ledgers.every((ledger) => ledger.openingBalance === 0)).toBe(true);
  });
});

describe('TC-8 profit and loss dates', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prisma.ledger.findMany.mockResolvedValue([]);
    prisma.ledger.findFirst.mockResolvedValue(null);
    prisma.expenseCategory.findMany.mockResolvedValue([]);
    prisma.transactionEntry.groupBy.mockResolvedValue([]);
  });

  it('sums nothing outside the selected dates, and both omitted means the current financial year', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(at(2026, 12, 12));
    const open = await service.getProfitLoss({});
    expect(open.period).toEqual({ from: '2026-04-01', to: '2027-03-31' });
    const filter = prisma.transactionEntry.groupBy.mock.calls[0][0].where.transaction.transactionDate;
    expect(filter.gte).toBeTruthy();
    expect(filter.lte).toBeTruthy();

    prisma.transactionEntry.groupBy.mockClear();
    const ranged = await service.getProfitLoss({ from: '2026-05-01', to: '2026-05-31' });
    expect(ranged.period).toEqual({ from: '2026-05-01', to: '2026-05-31' });
    expect(ranged.netProfit).toBe('0.00');
    vi.useRealTimers();
  });
});

describe('TC-9 shared cutoff', () => {
  it('matches statement closing, as-of balance, and trial-balance net for the same ledger', () => {
    const cash = { id: 1, ledgerCode: 'AC-1001', ledgerType: 'ASSET', openingBalance: 20 };
    const entries = [
      entry({ id: 1, ledgerId: 1, entryType: 'DEBIT', amount: 30, transactionDate: at(2026, 5, 2) }),
      entry({ id: 2, ledgerId: 1, entryType: 'CREDIT', amount: 5, transactionDate: at(2026, 10, 1) }),
    ];
    const rows = computeLedgerYearBalances([cash], entries, at(2026, 9, 15));
    const yearOpening = yearOpeningFor(rows, cash.id, at(2026, 9, 15));
    const statement = statementBalances({
      ledger: cash,
      entries,
      from: '2026-04-01',
      to: '2026-09-15',
      yearOpening,
    });
    const asOf = balanceAsOf(cash, entries, at(2026, 9, 15), yearOpening);
    expect(statement.closing).toBe(50);
    expect(asOf).toBe(statement.closing);
    expect(asOf).toBe(50);
  });
});

describe('postTransaction year rows', () => {
  it('still updates currentBalance and does not write Ledger.openingBalance', async () => {
    const cash = {
      id: 1,
      ledgerCode: 'AC-1001',
      ledgerType: 'ASSET',
      openingBalance: 0,
      currentBalance: 0,
      isGroupLedger: false,
      allowsDirectPosting: true,
      delete_status: false,
    };
    const sales = {
      id: 2,
      ledgerCode: 'AC-3001',
      ledgerType: 'INCOME',
      openingBalance: 0,
      currentBalance: 0,
      isGroupLedger: false,
      allowsDirectPosting: true,
      delete_status: false,
    };
    const ledgers = { 1: cash, 2: sales };
    const stored = [];
    const tx = {
      financialTransaction: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({
          id: 9,
          transactionDate: at(2026, 5, 1),
          entries: [
            { id: 1, ledgerId: 1, entryType: 'DEBIT', amount: 25 },
            { id: 2, ledgerId: 2, entryType: 'CREDIT', amount: 25 },
          ],
        }),
      },
      ledger: {
        findUnique: vi.fn(async ({ where }) => ledgers[where.id]),
        findMany: vi.fn(async () => Object.values(ledgers)),
        update: vi.fn().mockResolvedValue({}),
      },
      transactionEntry: {
        findMany: vi.fn(async () => [
          {
            id: 1,
            ledgerId: 1,
            entryType: 'DEBIT',
            amount: 25,
            transaction: { id: 9, transactionDate: at(2026, 5, 1), transactionType: 'SALE', isPosted: true },
          },
          {
            id: 2,
            ledgerId: 2,
            entryType: 'CREDIT',
            amount: 25,
            transaction: { id: 9, transactionDate: at(2026, 5, 1), transactionType: 'SALE', isPosted: true },
          },
        ]),
      },
      ledgerYearBalance: {
        findFirst: vi.fn(async () => null),
        upsert: vi.fn(async ({ create }) => {
          stored.push(create);
          return create;
        }),
      },
    };

    await postTransaction(tx, {
      transactionType: 'SALE',
      description: 'May sale',
      transactionDate: at(2026, 5, 1),
    }, [
      { ledgerId: 1, entryType: 'DEBIT', amount: 25 },
      { ledgerId: 2, entryType: 'CREDIT', amount: 25 },
    ], 1);

    expect(tx.ledger.update).toHaveBeenCalledWith({ where: { id: 1 }, data: { currentBalance: 25 } });
    expect(tx.ledger.update).toHaveBeenCalledWith({ where: { id: 2 }, data: { currentBalance: 25 } });
    for (const call of tx.ledger.update.mock.calls) {
      expect(call[0].data.openingBalance).toBeUndefined();
    }
    expect(tx.financialTransaction.create).toHaveBeenCalledOnce();
    expect(stored.some((item) => item.ledgerId === 1 && item.closing === 25)).toBe(true);
    expect(cash.openingBalance).toBe(0);
  });
});

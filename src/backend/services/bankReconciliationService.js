import prisma from '../config/prisma.js';
import { APIError } from '../middleware/errorHandler.js';
import { localDayBounds, parseIsoDateOnly } from '../utils/calendarDate.js';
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
  roundMoney,
} from './ledgerYearBalance.js';

export class BankReconciliationService {

  async getStatement({ ledgerId, from, to, isReconciled }) {
    if (!ledgerId) throw new APIError('ledgerId is required', 400, 'VALIDATION_ERROR');
    const lid = parseInt(ledgerId);

    const ledger = await prisma.ledger.findFirst({ where: { id: lid, delete_status: false } });
    if (!ledger) throw new APIError('Ledger not found', 404, 'LEDGER_NOT_FOUND');
    if (ledger.ledgerType !== 'ASSET') throw new APIError('Bank reconciliation only applies to ASSET ledgers', 400, 'INVALID_LEDGER_TYPE');

    const fromDate = from ? parseIsoDateOnly(from) : null;
    const toDate = to ? parseIsoDateOnly(to) : null;
    const transaction = {
      ...(isReconciled !== undefined && { isReconciled: isReconciled === 'true' }),
      ...((fromDate || toDate) && {
        transactionDate: {
          ...(fromDate && { gte: localDayBounds(fromDate).start }),
          ...(toDate && { lte: localDayBounds(toDate).end }),
        },
      }),
    };
    const entryWhere = {
      ledgerId: lid,
      ...(Object.keys(transaction).length && { transaction }),
    };

    const entries = await prisma.transactionEntry.findMany({
      where: entryWhere,
      include: {
        transaction: {
          select: {
            id: true, transactionNumber: true, transactionDate: true,
            description: true, transactionType: true,
            isReconciled: true, reconciledDate: true, reconciledNote: true,
          },
        },
      },
      orderBy: { transaction: { transactionDate: 'asc' } },
    });

    await ensureLedgerYearBalances(prisma);
    const yearOpening = fromDate ? await storedYearOpening(prisma, ledger, fromDate) : roundMoney(ledger.openingBalance);
    const priorEntries = fromDate
      ? await prisma.transactionEntry.findMany({
          where: {
            ledgerId: lid,
            transaction: {
              isPosted: true,
              transactionDate: {
                gte: fyRangeKeys(fyOfDayKey(localDayKey(fromDate))).start,
                lt: localDayBounds(fromDate).start,
              },
            },
          },
          select: {
            entryType: true,
            amount: true,
            transaction: { select: { transactionType: true, transactionDate: true } },
          },
        })
      : [];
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
    const omitOpening = openingEntriesOmitted(ledger, openingFlat.length ? openingFlat : priorFlat);
    let opening = yearOpening;
    if (fromDate) {
      for (const entry of priorFlat) {
        if (!entryCountsInMovement(entry, omitOpening)) continue;
        opening = roundMoney(opening + signedAmount(ledger.ledgerType, entry.entryType, entry.amount));
      }
    }

    let running = opening;
    const rows = entries.map(e => {
      const amt = parseFloat(e.amount);
      if (entryCountsInMovement({ transactionType: e.transaction.transactionType }, omitOpening)) {
        running = roundMoney(running + signedAmount(ledger.ledgerType, e.entryType, amt));
      }
      return {
        transactionId: e.transaction.id,
        transactionNumber: e.transaction.transactionNumber,
        transactionDate: e.transaction.transactionDate,
        description: e.transaction.description,
        transactionType: e.transaction.transactionType,
        entryType: e.entryType,
        amount: amt.toFixed(2),
        balance: running.toFixed(2),
        isReconciled: e.transaction.isReconciled,
        reconciledDate: e.transaction.reconciledDate,
        reconciledNote: e.transaction.reconciledNote,
      };
    });

    let reconciledRunning = opening;
    for (const entry of entries) {
      if (!entry.transaction.isReconciled) continue;
      if (!entryCountsInMovement({ transactionType: entry.transaction.transactionType }, omitOpening)) continue;
      reconciledRunning = roundMoney(
        reconciledRunning + signedAmount(ledger.ledgerType, entry.entryType, entry.amount),
      );
    }

    const closing = roundMoney(running);
    return {
      ledger: { id: ledger.id, ledgerCode: ledger.ledgerCode, ledgerName: ledger.ledgerName },
      openingBalance: roundMoney(opening).toFixed(2),
      closingBalance: closing.toFixed(2),
      currentBalance: closing.toFixed(2),
      reconciledBalance: roundMoney(reconciledRunning).toFixed(2),
      unreconciledBalance: roundMoney(closing - reconciledRunning).toFixed(2),
      transactions: rows,
    };
  }

  async markReconciled({ transactionIds, isReconciled, reconciledNote }, userId) {
    if (!transactionIds?.length) throw new APIError('transactionIds[] required', 400, 'VALIDATION_ERROR');
    const result = await prisma.financialTransaction.updateMany({
      where: { id: { in: transactionIds.map(Number) } },
      data: {
        isReconciled: Boolean(isReconciled),
        reconciledDate: isReconciled ? new Date() : null,
        reconciledBy: userId,
        reconciledNote: reconciledNote || null,
      },
    });
    return { updated: result.count };
  }
}

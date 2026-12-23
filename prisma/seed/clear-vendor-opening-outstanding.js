/**
 * Reverse and soft-delete vendor opening outstanding bills created by the upload seed.
 * Run: npm run db:clear:vendor-opening-outstanding
 * Finds only deleteStatus false VendorInvoice rows whose notes contain vendorOpeningKey=.
 * Stops if any of those bills has paidAmount > 0.01.
 */

import { PrismaClient } from '@prisma/client';
import path from 'path';
import { fileURLToPath } from 'url';
import { postReversingTransaction } from '../../src/backend/services/accountingService.js';

const prisma = new PrismaClient();
const USER_ID = 1;

async function findVendorInvoiceAccrual(tx, vendorInvoiceId) {
  return tx.financialTransaction.findFirst({
    where: {
      referenceType: 'VENDOR_INVOICE',
      referenceId: vendorInvoiceId,
      isPosted: true,
    },
    orderBy: { createdAt: 'asc' },
  });
}

export async function clearVendorOpeningOutstanding(client = prisma) {
  const user = await client.user.findUnique({ where: { id: USER_ID } });
  if (!user) throw new Error('System user (id=1) not found. Run db:seed first.');

  const bills = await client.vendorInvoice.findMany({
    where: {
      deleteStatus: false,
      notes: { contains: 'vendorOpeningKey=' },
    },
    select: {
      id: true,
      invoiceNumber: true,
      paidAmount: true,
      notes: true,
    },
    orderBy: { id: 'asc' },
  });

  console.log(`\n🧹 Clear vendor opening outstanding — ${bills.length} uploaded bill(s)\n`);

  if (bills.length === 0) {
    console.log('   Nothing to clear.\n');
    return { cleared: 0, stopped: false };
  }

  const paid = bills.filter((b) => parseFloat(b.paidAmount) > 0.01);
  if (paid.length > 0) {
    const list = paid.map((b) => `${b.invoiceNumber} paid ${b.paidAmount}`).join(', ');
    throw new Error(
      `Cannot clear vendor opening outstanding: ${paid.length} bill(s) have payments (${list}). Reverse those payments first.`,
    );
  }

  let cleared = 0;
  for (const bill of bills) {
    await client.$transaction(async (tx) => {
      const originalTxn = await findVendorInvoiceAccrual(tx, bill.id);
      if (originalTxn) {
        await postReversingTransaction(
          tx,
          originalTxn.id,
          USER_ID,
          `Clear vendor opening outstanding ${bill.invoiceNumber}`,
        );
      }
      await tx.vendorInvoice.update({
        where: { id: bill.id },
        data: { deleteStatus: true, updatedBy: USER_ID },
      });
    });
    console.log(`   ✅ Cleared ${bill.invoiceNumber}`);
    cleared += 1;
  }

  console.log(`\n📊 Cleared ${cleared} uploaded vendor opening bill(s)\n`);
  return { cleared, stopped: false };
}

const isDirectRun = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);

async function main() {
  try {
    await clearVendorOpeningOutstanding(prisma);
  } catch (err) {
    console.error('❌ Clear vendor opening outstanding failed:', err.message);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

if (isDirectRun) {
  main();
}

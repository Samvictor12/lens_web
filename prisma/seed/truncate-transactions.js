/**
 * Truncate operational/transaction data only — keeps masters (products, COA, parties, users, etc.).
 *
 * Run: node prisma/seed/truncate-transactions.js
 * Optional: node prisma/seed/truncate-transactions.js --yes  (skip confirmation)
 */

import { PrismaClient } from '@prisma/client';
import readline from 'readline';

const prisma = new PrismaClient();

const TRANSACTION_TABLES = [
  'TransactionEntry',
  'FinancialTransaction',
  'CustomerPaymentVoucherItem',
  'CustomerPaymentVoucher',
  'VendorPaymentVoucherItem',
  'VendorPaymentVoucher',
  'VendorInvoiceItem',
  'VendorInvoice',
  'VendorCreditNote',
  'VendorDebitNote',
  'CreditNote',
  'DebitNote',
  'ExpenseLog',
  'Expense',
  'IndirectExpensePaymentVoucherItem',
  'IndirectExpensePaymentVoucher',
  'IncomeLog',
  'Income',
  'Payment',
  'Invoice',
  'SaleOrderStatusLog',
  'SaleOrderItem',
  'DispatchCopy',
  'PurchaseReceiptLog',
  'PurchaseOrderReceipt',
  'PurchaseOrder',
  'SaleOrder',
  'InventoryTransaction',
  'InventoryAlert',
  'InventoryCycleCountLine',
  'InventoryCycleCountSession',
  'InventoryQcReturn',
  'InventoryStock',
  'InventoryItem',
  'AuditLog',
  'ErrorLog',
  'refresh_tokens',
];

function question(prompt) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(prompt, (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

async function truncateTransactions(skipConfirm = false) {
  if (!skipConfirm) {
    console.log('⚠️  TRUNCATE TRANSACTION DATA (masters preserved)');
    console.log('This removes SOs, POs, inventory movements, GL postings, invoices, payments, logs, etc.\n');
    const confirmation = await question('Type "TRUNCATE TRANSACTIONS" to confirm: ');
    if (confirmation !== 'TRUNCATE TRANSACTIONS') {
      console.log('❌ Cancelled.');
      return;
    }
  }

  console.log('\n🗑️  Truncating transaction tables…\n');

  await prisma.$executeRaw`SET session_replication_role = 'replica'`;
  try {
    for (const table of TRANSACTION_TABLES) {
      await prisma.$executeRawUnsafe(
        `TRUNCATE TABLE "${table}" RESTART IDENTITY CASCADE`
      );
      console.log(`   ✓ ${table}`);
    }
  } finally {
    await prisma.$executeRaw`SET session_replication_role = 'origin'`;
  }

  console.log('\n📒 Resetting ledger balances to opening balances…');
  await prisma.$executeRaw`
    UPDATE "Ledger" SET "currentBalance" = "openingBalance"
  `;

  console.log('👥 Resetting customer/vendor credits and party ledger balances…');
  await prisma.$executeRaw`
    UPDATE "Customer"
    SET outstanding_credit = 0, advance_credit = 0, reserved_amount = 0
  `;
  await prisma.$executeRaw`
    UPDATE "Vendor" SET advance_credit = 0
  `;
  await prisma.$executeRaw`
    UPDATE "Ledger" AS l
    SET "currentBalance" = 0, "openingBalance" = 0
    FROM "Customer" AS c
    WHERE c."ledgerId" = l.id
  `;
  await prisma.$executeRaw`
    UPDATE "Ledger" AS l
    SET "currentBalance" = 0, "openingBalance" = 0
    FROM "Vendor" AS v
    WHERE v."ledgerId" = l.id
  `;

  const verify = {
    saleOrder: await prisma.saleOrder.count(),
    purchaseOrder: await prisma.purchaseOrder.count(),
    inventoryItem: await prisma.inventoryItem.count(),
    financialTransaction: await prisma.financialTransaction.count(),
    vendorInvoice: await prisma.vendorInvoice.count(),
    invoice: await prisma.invoice.count(),
    lensProductMaster: await prisma.lensProductMaster.count(),
    ledger: await prisma.ledger.count(),
    customer: await prisma.customer.count(),
    vendor: await prisma.vendor.count(),
    user: await prisma.user.count(),
  };

  console.log('\n✅ Done. Row counts after truncate:\n');
  console.log(JSON.stringify(verify, null, 2));
}

const skipConfirm = process.argv.includes('--yes');
truncateTransactions(skipConfirm)
  .catch((e) => {
    console.error('❌', e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

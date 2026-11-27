/**
 * Load customer/vendor opening outstanding from JSON.
 * Run: npm run db:seed:opening-outstanding
 * Data: prisma/seed/data/opening-outstanding.json (override with --file <path>)
 * Amounts: taxableAmount = GST-inclusive total; gstAmount = tax inside that total (not added again).
 * Prereqs: masters seeded, user id=1, AC-* ledgers; do not duplicate customer opening balance for same AR.
 */

import { PrismaClient } from '@prisma/client';
import path from 'path';
import { fileURLToPath } from 'url';
import { postInvoice, postVendorInvoice } from '../../src/backend/services/accountingService.js';
import { seedFinancialLedgers } from './financial-ledgers-seed.js';
import {
  loadOpeningOutstandingJson,
  splitInclusiveAmounts,
  parseCalendarDate,
  buildCustomerNotes,
  buildVendorNotes,
  migrationKeyMarker,
  round2,
} from './lib/opening-outstanding-loader.js';

const prisma = new PrismaClient();
const USER_ID = 1;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_JSON = path.join(__dirname, 'data', 'opening-outstanding.json');
const PLACEHOLDER_VENDOR_COPY = '/uploads/migration/placeholder.pdf';

function parseArgs(argv) {
  const args = { file: DEFAULT_JSON, dryRun: false };
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--file' && argv[i + 1]) {
      args.file = argv[++i];
    } else if (argv[i] === '--dry-run') {
      args.dryRun = true;
    }
  }
  return args;
}

async function ensureUserAndLedgers(client) {
  const user = await client.user.findUnique({ where: { id: USER_ID } });
  if (!user) throw new Error('System user (id=1) not found. Run db:seed first.');
  const cash = await client.ledger.findFirst({ where: { ledgerCode: 'AC-1001', delete_status: false } });
  if (!cash) {
    console.log('   ℹ️  AC-* ledgers missing — seeding Chart of Accounts…');
    await seedFinancialLedgers(client);
  }
}

async function resolveCustomer(client, row, partyKey) {
  const code = row.customerCode?.trim();
  const name = row.customerName?.trim();
  if (partyKey === 'code' && code) {
    const c = await client.customer.findFirst({
      where: { code, delete_status: false },
      select: { id: true, code: true, name: true, ledgerId: true },
    });
    if (c) return c;
  }
  if (name) {
    const c = await client.customer.findFirst({
      where: { name, delete_status: false },
      select: { id: true, code: true, name: true, ledgerId: true },
    });
    if (c) return c;
  }
  if (partyKey !== 'code' && code) {
    const c = await client.customer.findFirst({
      where: { code, delete_status: false },
      select: { id: true, code: true, name: true, ledgerId: true },
    });
    if (c) return c;
  }
  throw new Error(`Customer not found (code=${code || '-'}, name=${name || '-'})`);
}

async function resolveVendor(client, row, partyKey) {
  const code = row.vendorCode?.trim();
  const name = row.vendorName?.trim();
  if (partyKey === 'code' && code) {
    const v = await client.vendor.findFirst({
      where: { code, delete_status: false },
      select: { id: true, code: true, name: true, ledgerId: true },
    });
    if (v) return v;
  }
  if (name) {
    const v = await client.vendor.findFirst({
      where: { name, delete_status: false },
      select: { id: true, code: true, name: true, ledgerId: true },
    });
    if (v) return v;
  }
  if (partyKey !== 'code' && code) {
    const v = await client.vendor.findFirst({
      where: { code, delete_status: false },
      select: { id: true, code: true, name: true, ledgerId: true },
    });
    if (v) return v;
  }
  throw new Error(`Vendor not found (code=${code || '-'}, name=${name || '-'})`);
}

async function generateMigrationInvoiceNo(client) {
  const year = new Date().getFullYear();
  const prefix = `INV-MIG-${year}-`;
  const last = await client.invoice.findFirst({
    where: { invoiceNo: { startsWith: prefix } },
    orderBy: { invoiceNo: 'desc' },
  });
  const next = last ? parseInt(last.invoiceNo.split('-').pop(), 10) + 1 : 1;
  return `${prefix}${String(next).padStart(4, '0')}`;
}

async function generateMigrationVendorInvoiceNo(client) {
  const year = new Date().getFullYear();
  const prefix = `VINV-MIG-${year}-`;
  const last = await client.vendorInvoice.findFirst({
    where: { invoiceNumber: { startsWith: prefix } },
    orderBy: { invoiceNumber: 'desc' },
  });
  const next = last ? parseInt(last.invoiceNumber.split('-').pop(), 10) + 1 : 1;
  return `${prefix}${String(next).padStart(4, '0')}`;
}

async function getPoStubRefs(client) {
  const lensProduct = await client.lensProductMaster.findFirst({ where: { deleteStatus: false } });
  const category = await client.lensCategoryMaster.findFirst({ where: { deleteStatus: false } });
  const lensType = await client.lensTypeMaster.findFirst({ where: { deleteStatus: false } });
  const coating = await client.lensCoatingMaster.findFirst({ where: { deleteStatus: false } });
  if (!lensProduct) {
    throw new Error('No lens product in master data — run db:seed before opening outstanding seed.');
  }
  return { lensProduct, category, lensType, coating };
}

async function ensureMigrationPo(client, { poNumber, vendorId, subtotal, taxAmount, totalValue, supplierInvoiceNo, poRefs }) {
  const { lensProduct, category, lensType, coating } = poRefs;
  return client.purchaseOrder.upsert({
    where: { poNumber },
    update: {
      subtotal,
      taxAmount,
      totalValue,
      supplierInvoiceNo,
      status: 'INVOICE_RECEIVED',
    },
    create: {
      poNumber,
      vendorId,
      lens_id: lensProduct.id,
      category_id: category?.id,
      Type_id: lensType?.id,
      coating_id: coating?.id,
      rightEye: true,
      leftEye: false,
      rightSpherical: '0.00',
      quantity: 1,
      unitPrice: subtotal,
      subtotal,
      taxAmount,
      totalValue,
      receivedQty: 1,
      supplierInvoiceNo,
      status: 'INVOICE_RECEIVED',
      orderType: 'Single',
      itemDescription: 'Opening balance migration (no goods movement)',
      activeStatus: true,
      deleteStatus: false,
      createdBy: USER_ID,
    },
  });
}

async function customerInvoiceExists(client, migrationKey) {
  return client.invoice.findFirst({
    where: { deleteStatus: false, notes: { contains: migrationKeyMarker(migrationKey) } },
    select: { id: true, invoiceNo: true },
  });
}

async function vendorBillExists(client, migrationKey) {
  return client.vendorInvoice.findFirst({
    where: { deleteStatus: false, notes: { contains: migrationKeyMarker(migrationKey) } },
    select: { id: true, invoiceNumber: true },
  });
}

export async function seedOpeningOutstanding(client = prisma, jsonPath = DEFAULT_JSON, cliDryRun = false) {
  const { cutoverDate, options, customers, vendors } = loadOpeningOutstandingJson(jsonPath);
  const dryRun = cliDryRun || options.dryRun;
  const skipGl = options.skipGlPosting;

  await ensureUserAndLedgers(client);
  const poRefs = await getPoStubRefs(client);

  const summary = {
    customers: { created: 0, skipped: 0, errors: 0 },
    vendors: { created: 0, skipped: 0, errors: 0 },
  };

  console.log(`\n📂 Opening outstanding seed — cutover ${cutoverDate}${dryRun ? ' (dry run)' : ''}\n`);

  for (const custRow of customers) {
    try {
      const customer = await resolveCustomer(client, custRow, options.customerPartyKey);
      if (!customer.ledgerId) {
        throw new Error(`Customer ${customer.code} has no ledger`);
      }

      for (const line of custRow.lines) {
        const amounts = splitInclusiveAmounts(line.taxableAmount, line.gstAmount ?? 0);
        if (amounts.skip) continue;

        const migrationKey =
          line.migrationKey ||
          `${customer.code}|${line.bucket || 'line'}|${cutoverDate}|${amounts.totalAmount}`;
        const existing = await customerInvoiceExists(client, migrationKey);
        if (existing) {
          console.log(`   ⏭️  Customer ${customer.code}: skip ${migrationKey} (${existing.invoiceNo})`);
          summary.customers.skipped += 1;
          continue;
        }

        const dueDate = parseCalendarDate(line.dueDate, 'dueDate');
        if (!dueDate) throw new Error(`dueDate required for customer ${customer.code} line ${migrationKey}`);
        const billDate = parseCalendarDate(line.billDate, 'billDate') || parseCalendarDate(cutoverDate, 'cutoverDate');

        const notes = buildCustomerNotes({
          cutoverDate,
          bucket: line.bucket,
          referenceInvoiceNumbers: line.referenceInvoiceNumbers,
          migrationKey,
        });

        if (dryRun) {
          console.log(
            `   [dry-run] Would create customer invoice ${customer.code} ₹${amounts.totalAmount} due ${line.dueDate}`,
          );
          summary.customers.created += 1;
          continue;
        }

        const invoiceNo = await generateMigrationInvoiceNo(client);
        const invoice = await client.$transaction(async (tx) => {
          const created = await tx.invoice.create({
            data: {
              invoiceNo,
              status: 'ISSUED',
              customerId: customer.id,
              totalAmount: amounts.totalAmount,
              taxAmount: amounts.taxAmount,
              paidAmount: 0,
              billDate,
              dueDate,
              notes,
              createdBy: USER_ID,
              updatedBy: USER_ID,
            },
          });

          await tx.customer.update({
            where: { id: customer.id },
            data: { outstanding_credit: { increment: Math.round(amounts.totalAmount) } },
          });

          if (!skipGl) {
            await postInvoice(
              tx,
              {
                invoiceId: created.id,
                invoiceNo: created.invoiceNo,
                totalAmount: amounts.totalAmount,
                taxAmount: amounts.taxAmount,
                customer,
                transactionDate: billDate,
              },
              USER_ID,
            );
          }

          return created;
        });

        console.log(`   ✅ Customer ${customer.code}: ${invoice.invoiceNo} ₹${amounts.totalAmount}`);
        summary.customers.created += 1;
      }
    } catch (err) {
      console.error(`   ❌ Customer row error: ${err.message}`);
      summary.customers.errors += 1;
    }
  }

  for (const vendRow of vendors) {
    try {
      const vendor = await resolveVendor(client, vendRow, options.vendorPartyKey);
      if (!vendor.ledgerId) {
        throw new Error(`Vendor ${vendor.code} has no ledger`);
      }

      for (const line of vendRow.lines) {
        const amounts = splitInclusiveAmounts(line.taxableAmount, line.gstAmount ?? 0);
        if (amounts.skip) continue;

        const refs = line.referenceVendorInvoices || [];
        const migrationKey =
          line.migrationKey ||
          `${vendor.code}|${refs[0] || 'ob'}|${cutoverDate}|${amounts.totalAmount}`;
        const existing = await vendorBillExists(client, migrationKey);
        if (existing) {
          console.log(`   ⏭️  Vendor ${vendor.code}: skip ${migrationKey} (${existing.invoiceNumber})`);
          summary.vendors.skipped += 1;
          continue;
        }

        const invoiceDate =
          parseCalendarDate(line.invoiceDate, 'invoiceDate') || parseCalendarDate(cutoverDate, 'cutoverDate');
        const dueDate = parseCalendarDate(line.dueDate, 'dueDate');
        const supplierInvoiceNo =
          (refs[0] && String(refs[0]).trim()) ||
          `OB-${vendor.code}-${migrationKey.replace(/[^a-zA-Z0-9|_-]/g, '_').slice(0, 40)}`;

        const notes = buildVendorNotes({
          cutoverDate,
          referenceVendorInvoices: refs,
          migrationKey,
        });

        const subtotalAmount = amounts.netAmount;
        const poNumber = `MIG-PO-${vendor.code}-${migrationKey.replace(/[|]/g, '-').slice(0, 48)}`;

        if (dryRun) {
          console.log(
            `   [dry-run] Would create vendor bill ${vendor.code} ₹${amounts.totalAmount} due ${line.dueDate || 'n/a'}`,
          );
          summary.vendors.created += 1;
          continue;
        }

        const po = await ensureMigrationPo(client, {
          poNumber,
          vendorId: vendor.id,
          subtotal: subtotalAmount,
          taxAmount: amounts.taxAmount,
          totalValue: amounts.totalAmount,
          supplierInvoiceNo,
          poRefs,
        });

        const invoiceNumber = await generateMigrationVendorInvoiceNo(client);
        const vendorInvoice = await client.$transaction(async (tx) => {
          const created = await tx.vendorInvoice.create({
            data: {
              invoiceNumber,
              vendorId: vendor.id,
              supplierInvoiceNo,
              invoiceDate,
              dueDate,
              subtotalAmount,
              taxAmount: amounts.taxAmount,
              totalAmount: amounts.totalAmount,
              courierCharges: 0,
              invoiceCopyPath: PLACEHOLDER_VENDOR_COPY,
              notes,
              status: 'OUTSTANDING',
              createdBy: USER_ID,
              items: {
                create: [
                  {
                    purchaseOrderId: po.id,
                    subtotalAmount,
                    taxAmount: amounts.taxAmount,
                    amount: amounts.totalAmount,
                  },
                ],
              },
            },
          });

          if (!skipGl) {
            await postVendorInvoice(
              tx,
              {
                vendorInvoiceId: created.id,
                invoiceNumber: created.invoiceNumber,
                subtotal: subtotalAmount,
                taxAmount: amounts.taxAmount,
                totalAmount: amounts.totalAmount,
                vendor,
                transactionDate: invoiceDate,
              },
              USER_ID,
            );
          }

          return created;
        });

        console.log(`   ✅ Vendor ${vendor.code}: ${vendorInvoice.invoiceNumber} ₹${amounts.totalAmount}`);
        summary.vendors.created += 1;
      }
    } catch (err) {
      console.error(`   ❌ Vendor row error: ${err.message}`);
      summary.vendors.errors += 1;
    }
  }

  console.log('\n📊 Summary');
  console.log(`   Customers: created ${summary.customers.created}, skipped ${summary.customers.skipped}, errors ${summary.customers.errors}`);
  console.log(`   Vendors:   created ${summary.vendors.created}, skipped ${summary.vendors.skipped}, errors ${summary.vendors.errors}\n`);

  return summary;
}

const isDirectRun = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);

async function main() {
  const { file, dryRun } = parseArgs(process.argv);
  try {
    await seedOpeningOutstanding(prisma, file, dryRun);
  } catch (err) {
    console.error('❌ Opening outstanding seed failed:', err.message);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

if (isDirectRun) {
  main();
}

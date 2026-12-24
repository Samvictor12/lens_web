/**
 * Load vendor opening outstanding from JSON.
 * Run: npm run db:seed:vendor-opening-outstanding
 * Data: prisma/seed/data/vendor-opening-outstanding.json (override with --file <path>)
 * Creates outstanding VendorInvoice rows with no PO, no items, tax 0, and posts postVendorInvoice.
 * Prereqs: masters seeded, user id=1, AC-* ledgers, existing vendors with ledgerId.
 */

import { PrismaClient } from '@prisma/client';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { postVendorInvoice } from '../../src/backend/services/accountingService.js';
import { seedFinancialLedgers } from './financial-ledgers-seed.js';

const prisma = new PrismaClient();
const USER_ID = 1;
const BILL_YEAR = 2026;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_JSON = path.join(__dirname, 'data', 'vendor-opening-outstanding.json');

const MONTH_INDEX = {
  january: 0,
  jan: 0,
  february: 1,
  feb: 1,
  march: 2,
  mar: 2,
  april: 3,
  apr: 3,
  may: 4,
  june: 5,
  jun: 5,
  july: 6,
  jul: 6,
  august: 7,
  aug: 7,
  september: 8,
  sep: 8,
  sept: 8,
  october: 9,
  oct: 9,
  november: 10,
  nov: 10,
  december: 11,
  dec: 11,
};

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

function round2(n) {
  return Math.round(parseFloat(n || 0) * 100) / 100;
}

function parseCalendarDate(value, fieldName) {
  if (value == null || String(value).trim() === '') return null;
  const d = new Date(`${String(value).trim()}T12:00:00`);
  if (Number.isNaN(d.getTime())) {
    throw new Error(`Invalid date for ${fieldName}: ${value}`);
  }
  return d;
}

function lastDayOfMonth2026(monthIndex) {
  return new Date(BILL_YEAR, monthIndex + 1, 0, 12, 0, 0);
}

function normalizeMonthToken(month) {
  return String(month ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function resolveBillDate(month, cutoverDate) {
  const token = normalizeMonthToken(month);
  if (!token) {
    const cutover = parseCalendarDate(cutoverDate, 'cutoverDate');
    if (!cutover) throw new Error('cutoverDate is required');
    return cutover;
  }
  // "SEP OCT" (and similar) counts as September.
  if (/\bsep(t|tember)?\b/.test(token) && /\boct(ober)?\b/.test(token)) {
    return lastDayOfMonth2026(8);
  }
  const monthIndex = MONTH_INDEX[token];
  if (monthIndex == null) {
    throw new Error(`Unknown month: ${month}`);
  }
  return lastDayOfMonth2026(monthIndex);
}

function formatAmountForKey(amount) {
  const n = round2(amount);
  return Number.isInteger(n) ? String(n) : String(n);
}

function vendorOpeningKey(vendorName, month, amount, cutoverDate) {
  const monthPart = String(month ?? '').trim();
  return `${String(vendorName).trim()}|${monthPart}|${formatAmountForKey(amount)}|${cutoverDate}`;
}

function vendorOpeningKeyMarker(key) {
  return `vendorOpeningKey=${key}`;
}

function resolveDueDate(billDate, creditDays) {
  const days = parseInt(creditDays, 10);
  if (Number.isFinite(days) && days > 0) {
    const due = new Date(billDate);
    due.setDate(due.getDate() + days);
    return due;
  }
  return billDate;
}

function loadVendorOpeningJson(filePath) {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`JSON file not found: ${resolved}`);
  }
  const raw = JSON.parse(fs.readFileSync(resolved, 'utf8'));
  if (!raw || typeof raw !== 'object') {
    throw new Error('JSON root must be an object');
  }
  const cutoverDate = raw.cutoverDate || '2026-12-01';
  const rows = Array.isArray(raw.rows) ? raw.rows : [];
  return { cutoverDate, rows };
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

async function resolveVendorByName(client, vendorName) {
  const trimmed = String(vendorName || '').trim();
  if (!trimmed) throw new Error('vendorName is required');
  const vendors = await client.vendor.findMany({
    where: { delete_status: false },
    select: { id: true, code: true, name: true, ledgerId: true, credit_days: true },
  });
  const matches = vendors.filter(
    (v) => String(v.name || '').trim().toLowerCase() === trimmed.toLowerCase(),
  );
  if (matches.length === 0) {
    throw new Error(`Vendor not found (name=${trimmed})`);
  }
  if (matches.length > 1) {
    throw new Error(`Multiple vendors match name=${trimmed}`);
  }
  return matches[0];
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

async function vendorBillExists(client, key) {
  return client.vendorInvoice.findFirst({
    where: { deleteStatus: false, notes: { contains: vendorOpeningKeyMarker(key) } },
    select: { id: true, invoiceNumber: true },
  });
}

export async function seedVendorOpeningOutstanding(client = prisma, jsonPath = DEFAULT_JSON, cliDryRun = false) {
  const { cutoverDate, rows } = loadVendorOpeningJson(jsonPath);
  const dryRun = Boolean(cliDryRun);

  await ensureUserAndLedgers(client);

  const summary = { created: 0, skipped: 0, errors: 0 };

  console.log(`\n📂 Vendor opening outstanding seed — cutover ${cutoverDate}${dryRun ? ' (dry run)' : ''}\n`);

  for (const row of rows) {
    try {
      const vendorName = String(row.vendorName || '').trim();
      const amountRaw = row.amount;
      if (amountRaw == null || String(amountRaw).trim() === '' || round2(amountRaw) <= 0) {
        console.log(`   ⏭️  Skip ${vendorName || '(no vendor)'}: amount missing or <= 0`);
        summary.skipped += 1;
        continue;
      }

      const amount = round2(amountRaw);
      const vendor = await resolveVendorByName(client, vendorName);
      if (!vendor.ledgerId) {
        throw new Error(`Vendor ${vendor.name} has no ledger`);
      }

      const month = row.month;
      const key = vendorOpeningKey(vendorName, month, amount, cutoverDate);
      const existing = await vendorBillExists(client, key);
      if (existing) {
        console.log(`   ⏭️  ${vendorName}: skip ${key} (${existing.invoiceNumber})`);
        summary.skipped += 1;
        continue;
      }

      const billDate = resolveBillDate(month, cutoverDate);
      const dueDate = resolveDueDate(billDate, vendor.credit_days);
      const notes = [
        `Vendor opening outstanding (cutover ${cutoverDate}).`,
        vendorOpeningKeyMarker(key),
      ].join('\n');

      if (dryRun) {
        console.log(
          `   [dry-run] Would create vendor bill ${vendorName} ₹${amount} bill ${billDate.toISOString().slice(0, 10)} due ${dueDate.toISOString().slice(0, 10)}`,
        );
        summary.created += 1;
        continue;
      }

      const invoiceNumber = await generateMigrationVendorInvoiceNo(client);
      const vendorInvoice = await client.$transaction(async (tx) => {
        const created = await tx.vendorInvoice.create({
          data: {
            invoiceNumber,
            vendorId: vendor.id,
            supplierInvoiceNo: invoiceNumber,
            invoiceDate: billDate,
            dueDate,
            subtotalAmount: amount,
            taxAmount: 0,
            totalAmount: amount,
            courierCharges: 0,
            paidAmount: 0,
            invoiceCopyPath: null,
            notes,
            status: 'OUTSTANDING',
            createdBy: USER_ID,
          },
        });

        await postVendorInvoice(
          tx,
          {
            vendorInvoiceId: created.id,
            invoiceNumber: created.invoiceNumber,
            subtotal: amount,
            taxAmount: 0,
            totalAmount: amount,
            vendor,
            transactionDate: billDate,
          },
          USER_ID,
        );

        return created;
      });

      console.log(`   ✅ ${vendorName}: ${vendorInvoice.invoiceNumber} ₹${amount}`);
      summary.created += 1;
    } catch (err) {
      console.error(`   ❌ Row error (${row?.vendorName || '-'}): ${err.message}`);
      summary.errors += 1;
    }
  }

  console.log('\n📊 Summary');
  console.log(`   Vendors: created ${summary.created}, skipped ${summary.skipped}, errors ${summary.errors}\n`);

  return summary;
}

const isDirectRun = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);

async function main() {
  const { file, dryRun } = parseArgs(process.argv);
  try {
    const summary = await seedVendorOpeningOutstanding(prisma, file, dryRun);
    if (summary.errors > 0) process.exitCode = 1;
  } catch (err) {
    console.error('❌ Vendor opening outstanding seed failed:', err.message);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

if (isDirectRun) {
  main();
}

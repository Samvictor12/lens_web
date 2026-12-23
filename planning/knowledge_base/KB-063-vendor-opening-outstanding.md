# KB-063 — Vendor opening outstanding JSON upload and clear

## Pattern
Vendor bills still to pay are loaded like customer opening outstanding. The file is `prisma/seed/data/vendor-opening-outstanding.json`. `npm run db:seed:vendor-opening-outstanding` reads it (`--file` and `--dry-run` are supported) and can be run on the server. Each row with an amount creates an OUTSTANDING `VendorInvoice` with no items, no purchase order, tax 0, and `invoiceCopyPath` null, then posts `postVendorInvoice`. A month written SEP OCT is September. A named month uses the last day of that month in 2026. A blank month uses `cutoverDate`. The notes store `vendorOpeningKey=` so a second upload skips the same row.

`npm run db:clear:vendor-opening-outstanding` finds only unpaid bills whose notes contain `vendorOpeningKey=`, reverses the `VENDOR_INVOICE` accrual, and sets `deleteStatus` true. If any of those bills has `paidAmount` above 0.01, clear stops.

## Slice
PRD-4.43, PRD-4.4, DD-2.1.

## Reuse
Match the vendor by name and do not create a missing vendor. Do not create a migration purchase order for these bills. Do not clear customer opening invoices or ordinary vendor bills. Leave `db:seed:opening-outstanding` unchanged.

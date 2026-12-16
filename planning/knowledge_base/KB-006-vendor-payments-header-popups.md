# KB-006 — Vendor Payments tab-context header & popup flows

**Refs:** PRD-4.4, PRD-4.5, DD-2.1, KB-005, req-006 (2026-08-30)

## Header CTA map

Single primary action in `VendorPaymentsMain` header per tab:

| Tab | Button |
|-----|--------|
| Awaiting Bills | Register Bill |
| Vendor Bills | Record Payment |
| Expenses | Mark Expense |
| Debit Notes | New Debit Note |
| Payments / Target / Ledger | (none) |

Awaiting Bills also has Raise on each vendor group and each purchase-order row (PRD-4.36). Other tabs do not repeat the header action in the body.

## Dialogs

- **Record Payment** — `CreateVendorPaymentFromInvoicesDialog` in-page (75vw, two-column like Register Bill). Vendor change → `GET outstanding-invoices?vendorId&groupBy=flat`. Checkbox invoice picker + FIFO allocation.
- **Mark Expense** — `MarkIndirectExpenseDialog` (extracted from `IndirectExpensesTab`).
- **Register Bill** — `CreateVendorInvoiceDialog`. Header opens it with an empty vendor and no purchase orders, even when the page vendor filter is set (PRD-4.36). Awaiting Bills Raise passes that vendor and the selected purchase-order ids into the same dialog.

## Vendor Bills selection

Multi-select on outstanding invoices still pre-fills Record Payment when opened from header (vendor + invoice IDs + summed outstanding). Single-vendor guard + toast if mixed vendors.

## Awaiting Bills

PO list grouped by vendor; status badge via `getStatusLabel` (`PO_PARTIAL_RECEIVED` → Partial Received, `RECEIVED` → Full Received). Backend `listAwaitingBills` already filters eligible statuses.

## Legacy route

`/accounts/vendor-payments/record-payment` → redirect shim to `?tab=bills&openPayment=1` with query params preserved.

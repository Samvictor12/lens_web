# KB-047 — Shared dashboard financial-year range

## Pattern
Operation and Financial share one From / To range on the tab row, stored in the query and copied when switching tabs. Both dates omitted means the current Indian financial year, 1 April through 31 March. Period figures use the inclusive range. Cash and bank, receivables, payables, the balance sheet, the trial balance, day book, the ledger, and the 90-day watchlist use the end date. Live stock stays the current snapshot.

## Slice
PRD-4.26, DD-2.1, DD-2.2, FD-2.4, FD-2.6. Vendor invoice `invoiceDate` and expense `expenseDate` are required, so an as-of payable query filters those dates directly and does not test them for null.

## Reuse
Do not put a second As of date in the header. Do not subtract a live `paidAmount` when the balance must ignore receipts after the end date.

# KB-055 — Financial dashboard section filters

## Pattern
Financial Dashboard header has one Date field that picks a start date and an end date. It defaults to the current calendar month and is not written into the query. Operations still defaults to the current Indian financial year and keeps From and To. A range the user sets is copied on tab switch. The financial-year dropdown sits in the Sales, gross profit, and net profit chart header and drives only those cards and that chart. Do not call scrollIntoView from the dashboard query effect. Scroll to cash and bank only from the Cash and bank card click. Position cards and Receivables >90 days stay as of today. Collection — Target vs Actual stays the current month and uses the credit-day splits. Expense breakup is expense categories, each expanding to `ExpenseCategory.ledger_id`. Customer and Product narrow the commercial sections only. Cash and bank book rows use `_cutoffForLedgers` at the To date and sum to `cashBankAsOfTo`. The position card stays `_cashBankTotalAsOf(today)`. Payables as-of filters `VendorInvoice.invoiceDate` with `lte` only.

## Slice
PRD-4.32, DD-2.1, FD-2.4. Do not put `Ledger.currentBalance` on the cash and bank book when the caption is the dashboard To date. Do not query `invoiceDate: null` on vendor bills.

## Reuse
Do not send the financial-year, customer, or product filters to `GET /api/dashboard/summary`.

# KB-060 — Spot Expenses header on the Expenses tab

## Pattern
Spot Expenses is a header action on Vendor Bills & Expenses only while `activeTab` is `indirect` (label Expenses), beside Mark Expense and Pay Expense Bill. It mounts `SpotExpenseDialog`. A saved row also appears on the Expenses list as the Category spent by Expense for (Paid, outstanding zero) and on the Payments list as Expense for paid by the cash or bank account. Those rows are read from `GET /api/spot-expenses`. Clicking a Spot Expense row on the Expenses list opens `SpotExpenseDialog` from `GET /api/spot-expenses/:id` with every field read-only and no save. They are not copied into Expense or a payment voucher. Awaiting Bills, Vendor Bills, Payments, Debit Notes, Target, and Vendor Ledger do not show it.

## Slice
PRD-4.38, PRD-4.39, PRD-4.40, DD-2.1, FD-2.8.

## Reuse
Do not put the button back on `/accounts/expenses`. Leave Add Expense there. Do not change the two `SPOT_EXPENSE` journals.

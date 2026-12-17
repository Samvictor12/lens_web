# KB-059 — Spot expense two journals

## Pattern
Spot Expenses, opened from the Vendor Bills & Expenses Expenses tab, saves one `SpotExpense` and two `FinancialTransaction` rows with reference type `SPOT_EXPENSE` in one transaction. Movement 1 debits the category ledger and credits Expense for. Movement 2 debits Expense for and credits Paid through. The category increases, Paid through decreases, and Expense for nets to zero. Posting date is the server save day. Do not call `postExpense`, `postIndirectExpenseAccrual`, or `postIndirectExpensePayment`.

## Slice
PRD-4.37, DD-2.1, SD-2.3, FD-2.8.

## Reuse
Keep Add Expense on `POST /api/expenses` with debit category and credit cash or bank. Preview files before save and again from `GET /api/spot-expenses/:id`. Files live under `/uploads/spot-expenses`.

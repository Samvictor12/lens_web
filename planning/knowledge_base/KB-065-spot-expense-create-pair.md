# KB-065 — Spot expense create pair

## Pattern
Spot Expenses is create-only. The two-column form collects Mark Expense and Pay Expense Bill fields, then one save writes `SpotExpense`, a PAID `Expense`, and an `IndirectExpensePaymentVoucher` numbered `SPE-YYYY-NNNN`. Journals stay two `SPOT_EXPENSE` movements. Do not also call Mark or Pay posting. View and edit open the Expense and Payment forms for that pair in one modal, never the Spot create dialog. Linked SPE/SPX Expense rows stay off the Mark Expense list and Pay Expense Bill open expenses. Legacy `SPX-` rows keep their numbers; backfill the pair and do not re-post journals.

## Slice
PRD-4.45, DD-2.1, SD-2.3, FD-2.8.

## Reuse
Keep Mark Expense on `EXP-` and Pay Expense Bill on `IEPV-`. Edit a Spot pair through `PUT /api/spot-expenses/:id`, which reverse-and-reposts the two `SPOT_EXPENSE` journals.

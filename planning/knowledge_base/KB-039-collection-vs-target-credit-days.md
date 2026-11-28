# KB-039 — Collection vs Target against credit days

**Refs:** PRD-4.1, PRD-4.3, PRD-4.15, PRD-4.16, DD-2.1, FD-2.1, FD-2.4, req-035 (2026-11-27)

## Rule

One row per customer on Billing Collection and Finance Dashboard: Customer, Credit days, Target, Actual, Balance to collect.

- **Credit days** is current `Customer.credit_days`. Null stays blank. Do not rewrite `Invoice.dueDate` when terms change. Collection uses the due date stored at billing.
- **Balance** is unpaid on `ISSUED` / `PARTIALLY_PAID` with `dueDate` on or before the cap. No period-start cutoff, so prior-month overdue stays in.
- **Actual** is every non-cancelled receipt from period start through the cap, including early receipts.
- **Target** = Balance + Actual. A receipts-only customer has Target = Actual and Balance 0.

## Caps

- Billing: `min(today, filter endDate)`. Page every receipt; do not stop at 500.
- Finance Dashboard: the as-of day, not month-end. `position.collectionTarget` sums Balance, not Target.
- Customer 360 collection target: `dueDate <= today` (no month-start `gte`). The card amount is unpaid Balance. Collection actual stays the current-month receipt window. Credit days stays on the billing-cycle header.

## Gotcha

Do not set Balance = Target − Actual. A ₹1,000 invoice with ₹400 received is Target ₹1,000, Actual ₹400, Balance ₹600.

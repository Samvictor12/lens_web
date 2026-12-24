# KB-067 — Expense and payment edit journal numbering

## Pattern
Spot create uses one Reference No. and one Notes, copied onto the Expense and the payment voucher. After save, Expenses tab opens the Mark Expense form and Payments tab opens the Payment form. Marked EXP- and IEPV edits reverse the connected MANUAL journal and post a replacement. `generateTransactionNumber` must read the same Prisma transaction client as `postTransaction`. A global client lookup cannot see the reversal created in the open transaction, so the replacement reuses that TXN number and fails with UNIQUE_CONSTRAINT_VIOLATION.

## Slice
PRD-4.46, DD-2.1, FD-2.8.

## Reuse
Keep Spot journal numbering on the transaction client. Vendor Bills and vendor-bill payments have no expense Edit. Paid amount changes follow KB-068.

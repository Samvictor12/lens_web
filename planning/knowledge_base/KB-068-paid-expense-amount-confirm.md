# KB-068 — Paid expense amount confirm and payment-first save

## Pattern
Editing a paid, partially paid, or Spot expense and changing Amount must confirm. Cancel writes nothing. After confirm, one Prisma transaction updates the linked payment first (reverse-and-repost), then the expense. Marked `PUT` without `confirmAmountChange` returns 400. If the new marked Amount is at least `paidAmount`, payment totals stay and IEPV journals reverse-and-repost. If Amount drops below `paidAmount`, linked IEPV allocations reduce newest-first until paid equals the new Amount. The expense form Payment action stacks `PayExpenseBillDialog` for that Spot or latest linked IEPV and stays on the current tab.

## Slice
PRD-4.47, DD-2.1, FD-2.8.

## Reuse
Keep `generateTransactionNumber` on the transaction client (KB-067). Unpaid MARKED amount edits save with no confirm. Vendor Bills and vendor-bill payments stay unchanged.

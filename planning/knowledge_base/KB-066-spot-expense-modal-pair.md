# KB-066 — Spot expense modal pair

## Pattern
Do not open Spot view/edit as two stacked dialogs. Payment covers Expense, non-modal pair dialogs leave the page clickable, and closing one form can leave the other open. Show Expense and Payment in one modal pair. One close, Escape, or save clears the pair id and both open flags together. After close, body pointer-events return to auto so Spot Expenses and Pay Expense Bill can open again.

## Slice
PRD-4.45, DD-2.1, FD-2.8.

## Reuse
Keep SpotExpenseDialog create-only. Keep create Mark Expense and Pay Expense Bill as independent dialogs. Pair view/edit must not reuse those create instances.

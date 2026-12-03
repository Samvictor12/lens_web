# KB-046 — Finance dashboard statements and books

## Pattern
The Reports section opens Profit and loss for the dashboard as-of date. Balance sheet and Trial balance switch in the same section. Compact statements hide the extra date and Generate controls. Group totals show first. Child groups and ledger lines render only after that group is opened.

## Slice
PRD-4.25, DD-2.1, FD-2.4. Day book, Ledger, Cash and bank, and GST are cards under the statement. Cash and bank still scrolls to `#cash-bank`.

## Reuse
Do not add a second date field on the three statements. Do not render nested balance-sheet groups while the parent is closed.

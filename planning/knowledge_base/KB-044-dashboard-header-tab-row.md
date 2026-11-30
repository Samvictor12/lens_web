# KB-044 — Dashboard header and tab row

## Pattern
Both dashboard panes use the same two rows. Row 1 left is the heading and description. Row 1 right is As of, the date picker, then Refresh. Row 2 is the Operation | Financial switch.

## Slice
PRD-4.23, DD-2.2, FD-2.6. Operation Refresh refetches `["dashboard-summary", asOf]`. Finance Refresh calls the existing `load()`.

## Reuse
Do not put the switch beside the title. Do not add a dashboard service or API for Refresh.

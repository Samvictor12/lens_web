# KB-043 — Dashboard operation and financial tabs

## Pattern
The main Dashboard keeps one header row: title and description on the left, As of, the date, and Refresh on the right. The Inventory-style switch is on the next row. There is no second page title.

## Slice
PRD-4.22, DD-2.2, FD-2.4, FD-2.6. `Dashboard.jsx` composes `OperationsHome` or `FinanceDashboardMain`. `FinanceDashboardMain` takes `headerSwitch` only. `?tab=cash-bank` stays the finance report tab, not the outer switch.

## Reuse
Operation stays `/dashboard` and loads the operations summary only there. Financial stays `/accounts/finance-dashboard`. Sidebar has one Dashboard item.

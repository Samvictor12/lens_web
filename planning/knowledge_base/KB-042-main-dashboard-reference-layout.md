# KB-042 — Main dashboard reference layout

## Pattern
`/dashboard` is a light gray page of white cards. Color sits on rounded icon chips, not as a full-card fill. Section order is KPI row, sales chart with customers and the sales report, stock with shortages and open purchase orders and delivery, then lab cards joined by arrows.

## Slice
PRD-4.21, DD-2.2 visual line. `Dashboard.jsx` only. `GET /api/dashboard/summary?asOf=` is unchanged.

## Reuse
Keep the PRD-4.20 figures and links. Do not add the sample metrics that have no data.

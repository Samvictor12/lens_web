# KB-056 — Operations dashboard three clocks

## Pattern
The Operation Dashboard has three clocks. Header From–To drives the first row except the live stock-product count, customer analytics, the sales report, top product, top 5 invoices, and lab. Sales performance uses `perfMode`, `perfYear`, and `perfMonth` for the chart, the total, and the tiles only. Daily and weekly are a calendar year and month. Monthly `perfYear` is the financial-year start (1 April–31 March) and the chart is April through March. Powers under minimum, open purchase orders, delivery, and the 90-day watchlist use server today. `purchaseOrders.pendingInRange` is the first-row card. The open PO list ignores the header range. Expected this week is Monday–Sunday of server today.

## Slice
PRD-4.33, DD-2.2, FD-2.6. Customer and Product on the Operation header are PRD-4.34. Send them to `GET /api/dashboard/summary`.

## Reuse
Do not bind the sales-performance chart to From–To. Do not bind delivery or the 90-day watchlist to the range end date.

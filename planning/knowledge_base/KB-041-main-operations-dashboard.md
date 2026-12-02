# KB-041 — Main operations dashboard

## Pattern
`GET /api/dashboard/summary?asOf=` is the only payload for `/dashboard`. Collection percent is `sum(actual) / sum(target)` from the finance collection helpers after `isInvoiceCollectible`. It is not the collection-target balance KPI. Outstanding uses the unpaid remainder of Issued and Partially paid invoices. Stock low, out, and over are RX spec alerts plus STOCK spec alerts.

## Slice
PRD-4.20, DD-2.2, FD-2.6. No new Prisma models. Lab links for Draft, PO raised, and Dispatched need `?status=` on Sale Orders.

## Reuse
Leave visits, salesman targets, return orders, movement classes, PO priority, and sample lab steps off this page.

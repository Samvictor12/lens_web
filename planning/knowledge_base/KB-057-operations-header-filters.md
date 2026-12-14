# KB-057 — Operations header date, customer, and product

## Pattern
The Operation header uses the same Date, Customer, and Product controls as Financial, plus Refresh. Date is one field. Operations and Financial with no dates both open on the current calendar month and do not write that default into the query. A chosen from, to, customerId, and productId are copied on tab switch.

`customerId` and `productId` on `GET /api/dashboard/summary` narrow the header-range sections only: the first row except `stock.productCount`, customer analytics, the sales report, top product, top 5 invoices, lab, and `purchaseOrders.pendingInRange`. Blank means all. A non-integer or non-positive id is 400. Product matches `saleOrders.some.lens_id` on invoices and `PurchaseOrder.lens_id` on the pending-in-range count. Customer on that count matches `saleOrder.customerId`.

## Slice
PRD-4.34, DD-2.2, FD-2.6.

## Reuse
Do not apply customer or product to `sales.performance`, stock counts, powers under minimum, the open purchase-order list, delivery, or the 90-day watchlist.

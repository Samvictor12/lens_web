# KB-058 — Raise vendor outstanding from awaiting bills

## Pattern
Awaiting Bills Raise reuses `CreateVendorInvoiceDialog`. A vendor-group Raise passes `vendorId` and every `purchaseOrderId` in the group. A row Raise passes that same `vendorId` and only that `purchaseOrderId`. The button sits outside the expand control, and the click does not toggle the group. A non-empty `initialVendorId` locks the vendor and titles the dialog Raise Vendor Bill.

Header Register Bill on that tab passes an empty vendor and an empty purchase-order list, even when the page vendor filter is set. The title stays Register Vendor Invoice and the vendor stays selectable. Close clears both values.

## Slice
PRD-4.36, PRD-4.4, DD-2.1.

## Reuse
Do not add a second invoice dialog or a new vendor-invoice route. Do not prefill Register Bill from `filters.vendorId`. Leave Purchase Orders Raise Vendor Bill and Vendor Bills Record Payment on their existing paths.

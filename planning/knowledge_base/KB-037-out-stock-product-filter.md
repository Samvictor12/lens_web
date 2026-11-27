# KB-037 — Out stock product filter

## Pattern
Out-of-stock specs are already loaded in `InventoryAlertList` for the active godown. Filter those groups in memory. Do not call `getSpecAlerts` again and do not add a query param.

## Slice
Render the product select only when `alertType` is `out` and rows exist. Place it above the `max-h-80 overflow-y-auto` scroller so the specs scroll and the dropdown stays at the top. Options: All products plus each loaded product (`lens_name`, `String(lens_id)`).

## Reuse
Dashboard Out stock and the Audit Out of Stock card both use this list, so one control covers both. Low and Over stay without a dropdown. Changing the filter clears the Raise PO selection.

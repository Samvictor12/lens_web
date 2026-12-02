# KB-048 — Sale order price gates

## Pattern
Calculate Price on `SaleOrderForm.jsx` stays disabled until the mandatory order fields, a fitting selection, and one complete eye specification are present. Fitting is a fitting type, Free Fitting, or Only Lens. An eye counts only when it is selected and has spherical and cylindrical, plus axis when that cylinder requires it. Draft edit unlocks the order fields and leaves Customer disabled. Create and save await the existing client calculation and send that breakdown. A missing breakdown does not write the order.

## Slice
PRD-4.27, DD-2.3, FD-2.7. No new price API and no schema change.

## Reuse
Do not enable Calculate Price from the old mandatory-field check alone. Do not persist a sale order from create, update, or raise-PO before that calculation returns a breakdown.

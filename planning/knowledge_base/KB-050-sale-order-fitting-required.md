# KB-050 — Sale order fitting required for Calculate price

## Pattern
Calculate Price on `SaleOrderForm.jsx` waits for a fitting type or Free Fitting, in addition to a Draft edit, a customer who is not credit-blocked, the mandatory order fields, and one complete eye specification. The fitting type field may be empty only when Free Fitting is selected. Only Lens does not hide those controls, does not set Free Fitting, and does not clear `offer_id`. Save requires a fitting type or Free Fitting. `POST /api/v1/lens-products/calculate-cost` may omit `fitting_id` on the Free Fitting path. That call still returns the customer lens price-mapping `discountRate` and a fitting price of 0. A selected fitting keeps that rate and adds the fitting charge.

## Slice
PRD-4.29, DD-2.3, FD-2.7. This replaces the “do not wait for a fitting” gate in KB-049. Keep the part of KB-049 that a missing `fitting_id` is not a zero discount.

## Reuse
Do not enable Calculate Price from Only Lens alone. Do not hide Fitting Type or Free Fitting when Only Lens is checked. Do not map an omitted `fitting_id` to discount 0.

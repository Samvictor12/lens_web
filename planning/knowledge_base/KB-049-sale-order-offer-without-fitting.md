# KB-049 — Sale order offer without fitting

## Pattern
Calculate Price on `SaleOrderForm.jsx` does not wait for a fitting type, Free Fitting, or Only Lens. It still waits for a Draft edit, a customer who is not credit-blocked, the mandatory order fields, and one complete eye specification. `POST /api/v1/lens-products/calculate-cost` treats `fitting_id` as optional. When it is omitted, the customer lens price-mapping `discountRate` still returns and the fitting price is 0. A selected fitting keeps that rate and adds the fitting charge. Only Lens clears the fitting selection and leaves a selected lens or product offer in place. Save still requires a fitting type, Free Fitting, or Only Lens.

## Slice
PRD-4.28, DD-2.3, FD-2.7. This supersedes the fitting gate in KB-048. No schema change.

## Reuse
Do not put fitting back on `canCalculatePrice`. Do not treat a missing `fitting_id` as a zero discount. Do not clear `offer_id` because Only Lens is checked or no fitting is selected.

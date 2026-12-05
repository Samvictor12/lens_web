# KB-051 — Customer price mapping % vs ₹

**Refs:** PRD-4.30, req-047.

## Summary

`PriceMapping` stores per `(customer_id, lensPrice_id)` with `adjustmentType` (`PERCENTAGE` | `AMOUNT`), `adjustmentValue`, computed `discountPrice`, and legacy `discountRate` (percent display). Baseline is always `LensPriceMaster.price` at save/calculate time.

## Math

- `PERCENTAGE`: `discountPrice = max(0, standard × (1 − value/100))`.
- `AMOUNT`: `discountPrice = max(0, standard − value)`; `discountRate` = equivalent % for UI.

Use `src/backend/utils/priceMappingDiscount.js` (and `src/lib/priceMappingDiscount.js` on the client). Do not reimplement formulas in UI.

## Cascade

Brand/product bulk inputs expand to all coating `lensPrice_id` rows on save (`apply-discounts` / bulk upsert). Only coating rows are persisted; runtime lookup is `customer_id` + `lensPrice_id` → `discountPrice`.

## Pitfall

`discount-hierarchy` must overlay `customerPrice` from `mapping.discountPrice`, not a non-existent `discounted_price` field.

## Migration

`20261204120000_price_mapping_adjustment_type` backfills `adjustmentValue` from `discountRate`. If `migrate deploy` fails on an older migration, apply this SQL manually in the target DB.
# KB-052 — Discount Management AMOUNT price and inactive lens price

**Refs:** PRD-4.30, req-048.

## Summary

Customer Discount Management hid Deepam Eye Hospital prices and showed Aabas Opticals group percents. A ₹ custom price is stored as `discountPrice` with `adjustmentValue` 0. A percent group allocation stores `adjustmentValue` greater than 0 on the active lens price.

## Rule

- Paint a coating when the resolved mapping has a real `discountPrice`. A ₹ row with `adjustmentValue` 0 shows `discountPrice`. A percent row with `adjustmentValue` greater than 0 stays the percent display.
- Keep a `PriceMapping` already on the active lens price. If that id has none, use the newest mapping for the same customer, lens, and coating, including a soft-deleted or duplicate lens price. Set `customerPrice` from `discountPrice`. Calculate-cost uses that fallback only when the requested lens price has no mapping.
- Product and variant editors stay visible. Fill them when the coatings under that row share one adjustment. Do not mark that fill unsaved. Do not change percent-versus-rupee math or rewrite existing percent rows.

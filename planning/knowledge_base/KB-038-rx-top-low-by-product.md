# KB-038 — RX top and low sellers by product

## Pattern
`GET /api/inventory/reports/top-low-selling` stays one route. `aggregateSellingGrain` picks the grain: `godownType` RX uses `aggregateProductSales` (one row per `lens_id`, `unitsSold` = sum of abs `OUTWARD_SALE` quantity, no sph/cyl/add). STOCK, null, and unknown stay on `aggregateSpecSales`.

## Slice
`InventoryDashboard` sets product titles and `SellingList` `productGrain` only when `godownType` is RX. Bar width is still that row's units divided by the sum of the rendered list. Days remain 30/60/90.

## Reuse
Do not add a second endpoint. Rank with `rankTopLowSelling` for both grains. Stock Godown must keep the SPH · CYL · ADD line.

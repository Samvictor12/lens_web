---
v: 1
sections:
  - {id: DD-1.1, title: "Architecture overview", line: 14, end: 105}
  - {id: DD-2.1, title: "Financial accounting surfaces", line: 107, end: 127}
  - {id: DD-2.2, title: "Main operations dashboard", line: 128, end: 137}
  - {id: DD-2.3, title: "Sale order form", line: 138, end: 144}
---

# Lens Web — System Architecture

This document details the system architecture and architectural boundaries of the Lens Web application.

## 1. Architectural Overview

Lens Web is built on a standard three-tier architecture:

```mermaid
graph TD
    subgraph Presentation Layer
        UI[React / Vite SPA]
        Tailwind[Tailwind CSS & Shadcn UI]
    end

    subgraph Application Layer
        Express[Node.js / Express 5 API Server]
        Routes[Routes / Controllers]
        Services[Business Logic Services]
    end

    subgraph Persistence Layer
        Prisma[Prisma 6 Client]
        Postgres[(PostgreSQL Database)]
    end

    UI -->|REST HTTP Requests| Express
    Express --> Routes
    Routes --> Services
    Services --> Prisma
    Prisma --> Postgres
```

---

## 2. Key Modules & Interactions

### A. Procurement & Inventory Inward
* **Manual Inward Wizard:** Pre-calculates range specifications using increment cartesian logic. Generates lists grouped by Lens Coating, with quantity splits allocated to physical locations and trays.
* **PO Inward:** Receives purchase orders and allocates physical items into `TrayMaster` bins. Live tray occupancy is calculated client-side to dynamically prevent tray capacity overflows. Tray occupancy excludes RX-sourced stock (see note below).
* **Inward Queue filtering:** `getInventoryInwardQueue` only lists receipts for **stock-type** POs â€” direct POs (`saleOrderId` null) and POs raised from a `STOCK`-type Sale Order. Receipts for POs raised from an `RX`-type Sale Order are excluded (RX stock is auto-inwarded via Issue Stock FIFO). PO receive UI uses the same rule: `isStockPO = !po.saleOrderId || po.saleOrder?.procurementType === 'STOCK'`. **QC returns (2026-07-26):** pending `InventoryQcReturn` rows are filtered by `saleOrder.procurementType` only (RX godown queue â†” RX SOs; Stock â†” STOCK SOs) â€” not by item location `godownType`. Scrap rejects never create QcReturn rows.
* **Tray-to-tray TRANSFER:** Same-location transfers are allowed when source and destination trays differ. Full transfer relocates the existing `InventoryItem`; partial transfer decrements source quantity and creates a new item at the destination. Both source and destination `InventoryStock` buckets update inside the same Prisma transaction client. **Unit-cost ledger (req-001):** qty N → N `TRANSFER` rows copying source `unitPrice`; each tags one OPEN inward/transfer via `parentTransactionId`; source `remainingQty` 0 → CONSUMED. New transfer rows are OPEN sources (`remainingQty=1`). Operator Adjustment type removed; `POST /transactions` rejects `ADJUSTMENT`. QC reuse writes `INWARD_DIRECT` (not Adjustment).
* **Inward unit price (req-001):** Direct inward uses operator `costPrice` immediately. PO inward/`INWARD_PO` stays unpriced until vendor bill: `unitPrice = VendorInvoiceItem.subtotalAmount / sum(INWARD_PO.quantity for that PO)`. Helper: `src/backend/services/inventoryUnitCostLedger.js`.
* **DB Entry:** Uses bulk-inserts and updates database records inside atomic database transactions via Prisma `$transaction`.
* **RX-sourced stock exclusion:** An `InventoryItem` is "RX-sourced" (earmarked/reserved) iff its `purchaseOrder.saleOrderId` is non-null AND the linked `saleOrder.procurementType === 'RX'`. Items and receipts linked to a `STOCK`-type Sale Order are treated as general/resellable stock. The Stock Summary List/pivot and the Initialize Stock Grid's tray-capacity check exclude RX-sourced stock so these surfaces reflect general/resellable inventory only. FIFO picking, low-stock alerts, and the `InventoryStock` bucket table are unaffected â€” they continue to reflect true total physical stock including RX-sourced items.
* **Stock Summary grouping (2026-07-26 / power eye-awareness 2026-07-27):** List aggregation (`getInventoryStockWithGrouping`) keys by `lens_id|coating_id|location_id|tray_id|normalizedSph|normalizedCyl|normalizedAdd` (no `Type_id`/`category_id` splitters). Pivot (`getInventoryStockPivot`) keys by `lens_id|coating_id|normalizedSph|normalizedCyl|normalizedAdd` (no `lensType.id`). Shared `coalescePower`: left-only â†’ left powers (fallback right if left empty); right-only â†’ right (fallback left); else legacy `right || left`. `normalizePowerValue` treats null/empty as `0` with `toFixed(2)` so `"0"` â‰¡ `"0.00"`. Rows still return flat `sph`/`cyl`/`add` and compact power via `formatItemPowerRange`. List SPH/CYL/ADD filters use pivot-equivalent OR matching. `InventoryStock` bucket schema remains product/location-level (not power-level).
* **Inventory Audit tab (req-013, 2026-08-31; PRD-4.14, 2026-09-14):** `/inventory/{stock|rx}/audit` — Tray Transfer (`POST /transactions` type=`TRANSFER`, same godown, dest tray ≠ source), Cycle Count (`/api/inventory/cycle-counts*`), Manual Add Stock (`INWARD_DIRECT` single spec), Initialize Stock (bulk grid via `POST /items/bulk-grid` alias), Spec Threshold editor. UI: `InventoryAuditTab.jsx`, `InventoryTrayTransferForm.jsx`, `InventoryCycleCountSection.jsx`. Services: `inventoryCycleCount.service.js`, `inventoryCycleCount.helpers.js`. Godown-scoped dropdowns identical to other inventory tabs. Initialize Stock removed from Dashboard.
* **Spec-level stock thresholds (req-013):** `InventorySpecThreshold` rows keyed by `lens_id + godownType + sph/cyl/add` (normalized). `specQty` = sum `InventoryItem.quantity` grouped by lens + coalescePower within `inventoryItemGodownWhere`. Alerts computed at read time (no `InventoryAlert` writes): OUT (threshold exists, qty 0), LOW (qty > 0 and < min), OVER (max set and qty > max). High/Low/Out pie on the dashboard uses the same engine as `GET /spec-alerts` (High = OVER). Product-level `LensProductMaster.minThresholdQty`/`maxThresholdQty` no longer drive dashboard KPIs.
* **Inventory Dashboard (req-001 / PRD-4.13 / PRD-4.14):** Five KPI cards — Total Products, Total Stock units, Total Value, this-month qty as `inward / outward`, this-month value as `₹in / ₹out` — plus a cycle-count card from `GET /dashboard` `cycleCount` (`completionPct`, `accuracyPct`, matched / variance / pendingRecount, traysCounted / traysInScope). Click → `/inventory/{slug}/audit#cycle-count`. High/Low/Out pie + % bars (click → spec popup). Low/Out Raise PO hydrates `/masters/purchase-orders/add` Bulk `lensBulkSelection` with qty=`minQty` (single `lens_id`). Trend: `GET /reports/value` with 7/15/30/60/90 day windows. Top/Low 10 (PRD-4.19): `GET /reports/top-low-selling?days=30|60|90&godownType=RX|STOCK`. RX (`aggregateProductSales`) is one row per `lens_id` (name, product code, summed units; no SPH/CYL/ADD). STOCK and any non-RX godown stay spec-grain (`aggregateSpecSales`). Queue: donut + progress bars (`pendingInwardsCount` vs `soQueueCount`); click navigates to `/inventory/{stock|rx}/inward` or `.../request-queue` (no FIFO popup). Bottom row 60/40 Stock Summary lists only Products, Locations, Trays, Stock units, Total value (`locationCount`/`trayCount` distinct non-null ids). UI: `src/pages/Inventory/InventoryDashboard.jsx`. Display binds `specQty`/`totalStockUnits` — never `currentQty`. **Total Value** uses the same grouping cost×qty helper as Stock Summary (`aggregateStockSummaryTotals`); do not sum `InventoryStock.totalStock * avgCostPrice` (bucket table is often empty vs items). Finance Dashboard `position.inventoryValue` reuses this `totalValue` from `getInventoryDashboardEnhanced({})` (company-wide, RX-source exclusion on items).

### B. Sales & FIFO Stock Picking
* **Sale Order Queue:** Aggregates orders ready for QC/issue. Queue load runs **in-memory FIFO soft allocation** (oldest SO first via `softAllocationHelper` / `computeQueueSoftAllocation`): shared matching units are claimed per eye so later SOs show Out of Stock when scarce; API returns `softReservedQty`, `shortageRight` / `shortageLeft`, and soft-aware `isStockAvailable`. Soft claims do **not** write `InventoryStock.reservedStock` or flip item status. Inventory Dashboard Reserved card uses the same `softReservedQty` (merged in `inventoryController` alongside hard `reservedItems`).
* **Stock Allocation:** Performs a FIFO-matching inventory lookup using `getMatchingInventoryFIFO` to identify physical available items, **plus** pending `PurchaseOrderReceipt` rows (Inward Queue) whose spec matches the Sale Order â€” returned as a single list prefixed `inv_`/`rec_` to disambiguate the two sources. Match scope includes items/POs with no linked SO, items/POs linked to a `STOCK`-type SO (general stock pickable by any order), and items/POs linked to the current SO (RX reserved for that order only). For SPH / CYL / ADD, `null` / empty are treated as `0` at match time; an effective zero also matches SQL `NULL` on the inventory/PO column (Axis / Dia unchanged). Default `applySoftClaims: true` filters out units already soft-claimed by earlier waiting SOs (no double-claim on Issue).
* **Shortage Raise PO:** `raisePoFromSo` defaults PO eyes/qty to uncovered eyes from soft allocation; optional `rightEye` / `leftEye` overrides let the user procure Left, Right, or both before confirm. After partial per-eye QC reject, an accepted reserved eye counts as covered â€” defaults are missing/rejected eyes only. SO status gate remains `DRAFT` | `PO_CANCELLED`. **In-flight PO gate (2026-07-26):** `PO_EXISTS` only when a linked PO is `DRAFT` or `PO_PARTIAL_RECEIVED` (`IN_FLIGHT_PO_STATUSES`). A prior fully `RECEIVED` PO does not block Rx re-raise after QC reject â†’ Confirm Reset â†’ Draft. `ACTIVE_PO_STATUSES` (includes `RECEIVED`) remains for cancel-SO and related flows.
* **Per-eye QC reject / reprocess (2026-07-26):** Reject/scrap payloads include `rejectedEyes: { rightEye, leftEye }`. Only items whose `InventoryItem.issuedEye` is in the rejected set are released. Reusable â†’ `RETURNED` + PENDING `InventoryQcReturn` (`eyeSide`); scrap â†’ immediate `DAMAGED` / write-off (no queue). Accepted eyes stay SO-linked through Confirm Reset â†’ `DRAFT`. `issueToPreQc` stamps `issuedEye` on reserve (one unit per eye); `getIssueEyeReadiness` drives Stock Pick **Issue stock** vs **Already has lens**; picks required only for eyes needing issue. One-eye reject on an unstamped dual-eye reserved row fails closed (`PARTIAL_REJECT_UNSTAMPED_PAIR`).
* **Auto-Inward-on-Issue:** When `issueToPreQc` receives a `rec_<id>` selection, it auto-inwards that receipt's pending qty into a new `InventoryItem` (default Location/Tray) inside the same `prisma.$transaction` â€” creating the matching `InventoryTransaction` (`INWARD_PO`) and updating the `InventoryStock` bucket via `generateTransactionNumber(tx)`/`updateInventoryStock(..., tx)` before reserving â€” so the item is fully accounted for in Stock Summary, not just materialized as an orphan row. **(2026-07-27)** New unit stamps only the `issuedEye` powers/flags from the SO (not the full L+R pair).
* **Reuse optical canonicalize (2026-07-27):** `dispositionQcReturn` REUSE resolves eye from QcReturn `eyeSide` (fallback `issuedEye`), rewrites the item to that single-eye identity (FIFO left cross-match: copy rightâ†’left when left optical empty), clears the opposite eye, then AVAILABLE / location / tray / `isReused`.
* **Status Updates:** Invokes `reserveInventoryForSale` which performs a quantity-aware reserve inside transaction scopes. Hard reserve remains **only** on Issue & Pre-QC. **(2026-07-27)** Full consume flips the source row to `RESERVED` + SO link + optional `issuedEye`. Partial consume decrements the source (stays `AVAILABLE`, FIFO-visible) and creates one SO-linked `RESERVED` child per unit (`quantity: 0`, `issuedEye` when provided); `OUTWARD_SALE` references the child; `InventoryStock` RESERVE updates once against the source bucket identity.
* **Reservation Consumption:** When a sale order transitions to a finalized state (`DISPATCHED`, `DELIVERED`, `INVOICED`, or `COMPLETED`), the reserved inventory items are consumed (soft-deleted with `deleteStatus: true`) and decremented from `totalStock` and `reservedStock` in the summary table.
* **Reservation Reversion:** Confirm Reset â†’ `DRAFT` after QC reject/scrap does **not** unreserve accepted-eye items that remain linked to the SO after a partial reject. Only wrongly reserved / released eyes return to Available; `OUTWARD_SALE` cleanup is limited to released eyes. Full both-eye reject still leaves no accepted reserved stock.

### C. Financial Ledgers
* **Chart of Accounts (COA):** Three-level Tally-style hierarchy — **Primary Group → Account Group → Posting Ledger**. `AccountGroup` classifies ledgers for Balance Sheet sections and P&L (Direct/Indirect income/expense via `pnlClassification`). **req-003:** Liability parents are Capital (`GRP-CAPITAL`), Loans (`GRP-LOANS` + `AC-2004`), Current Liabilities. Capital ledgers are LIABILITY (not EQUITY). Balance Sheet roots: `GRP-ASSETS` + `GRP-LIABILITIES` only.
* **Control ledgers:** System codes `AC-1003` (Sundry Debtors) and `AC-2001` (Sundry Creditors) are group control ledgers (`isGroupLedger`, `allowsDirectPosting: false`); all AR/AP postings go to customer/vendor sub-ledgers.
* **Double-Entry Postings:** Transactions write debit/credit lines into posting ledgers; `postTransaction()` rejects non-posting control ledgers (`NON_POSTING_LEDGER`).
* **Cash/Bank picker:** `getCashBankLedgers()` filters by account groups `GRP-CASH` / `GRP-BANK` (not all ASSET ledgers).
* **Reporting:** Group Summary (recursive rollup), grouped Balance Sheet, P&L by account group classification; ledger statement rows include payment allocation breakdown for RECEIPT/PAYMENT transactions.
* **Payment traceability:** Customer/vendor payment history and detail views show expandable breakdown trees with navigation to Billing invoice detail or PO view.
* **Billing Tax Invoice (2026-07-14):** Preview/print HTML matches M.V.V Tax Invoice layout (`buildInvoiceHtml` / `printInvoice`); line **Ref No.** = `SaleOrder.customerRefNo`; seller extras (PAN, state code, bank/IFSC) from `CompanySettings.customAttributes` when set.
* **Invoice due date:** `Invoice.dueDate` = `billDate` + `Customer.credit_days` when client omits override. **req-002:** `Invoice.billDate` is the customer bill date (editable, default today) and the sale FT `transactionDate`. Vendor bill FT date = `VendorInvoice.invoiceDate`; payment FTs use voucher `paymentDate`.
* **Sale inventory credit (req-002):** On invoice issue, if sum of linked `OUTWARD_SALE.unitPrice` ≥ 0.01: Dr AC-4001 (COGS) / Cr AC-1004 (Inventory). Skip both lines when cost is under 0.01. Existing Dr Customer / Cr Sales / Cr GST unchanged. `reverseInvoice` reverses COGS+Inventory when those lines were posted.
* **Payment UX:** Vendor payments are **invoice-first** (`POST /api/vendor-payments/from-invoices`); Record Payment opens in-page dialog on Vendor Payments hub (tab-aware header CTA on Vendor Bills tab); legacy `/record-payment` route redirects to hub. Customer/Vendor Payment History are multi-column registers. Cancel payment reverses FT via `postReversingTransaction` and restores allocations (blocked if reconciled). Vendor payment GST % from Company Settings when registering invoices.
* **Vendor Invoice create:** Eligible PO list excludes POs already linked to a non-cancelled `VendorInvoice`. **GL accrual (req-014):** `postVendorInvoice` on bill registration — Dr AC-1004 (+ AC-1005 if tax), Cr vendor AP; `referenceType: VENDOR_INVOICE`. PO receipt is ops-only (no `postPurchaseReceipt`). Cancel/update reverse via `postReversingTransaction` when unpaid. **req-001:** bill create/update also syncs `INWARD_PO` unit prices (ops ledger; GL dates/COGS remain req-002).
* **Expenses:** Category from Expense Category (type auto-fills); optional `Expense.dueDate`; Payment Account from `getCashBankLedgers()` (service returns array — do not check `.success` on client). **req-003:** mark/cash reject `expenseDate` after `dueDate`; GL date = `expenseDate` or pay `paymentDate`.
* **Income & Bank Accounts (2026-07-25):** Income vouchers use **From + To** ledgers; posting **Dr To / Cr From**. **req-003:** Income From = `GET /api/ledgers/capital-posting`; Loan From = `GET /api/ledgers/loans-posting`; To = `GET /api/ledgers/cash-bank`. FT date = `incomeDate`. Bank Account manage CRUD for GRP-CASH/GRP-BANK. Permissions `income`, `income_categories`, `bank_accounts` must stay in `role.constants.js` + `role-seed.js` (KB-026/034).
* **Notes:** Customer Payments show **Credit Notes** only; Vendor Payments show **Debit Notes** only. New Customer CN / Vendor DN are document-only (no party AR/AP).
* **Vendor Invoice eligible POs:** Exclude already-invoiced POs (VI item link, or status INVOICE_RECEIVED/PAID, or supplierInvoiceNo set).
* **Billing / DC print:** Goods description specs exclude DIA (`formatEyeSpecs` in `Billing.constants.js`; DC reuses same helper).
* **Dispatch lists:** Ready-for-dispatch and dispatch-copy lists order by `createdAt` descending.

---

### D. Authentication & Session Continuity
* **Tokens:** Access JWT (`JWT_EXPIRES_IN`, default `15m`) + refresh JWT (`REFRESH_TOKEN_EXPIRES_IN`, default `7d`). Refresh string is reused on renew (no sliding refresh). One `RefreshToken` row per device (`User.refreshTokens` 1:n); login **inserts**, never upserts-by-userId. Logout / failed renew delete only the matching token row.
* **DB TTL:** `storeRefreshToken` sets `expiresAt` via `addDuration(REFRESH_TOKEN_EXPIRES_IN)` (`src/backend/utils/duration.js`) so JWT and DB agree when env TTLs change.
* **Frontend renew:** Axios interceptor on 401 silently refreshes (raw `axios.post`, not the interceptor stack), queues concurrent 401s, retries; `/auth/login` and `/auth/refresh` are excluded from the 401â†’refresh path. Lock always resets via `failRefreshAndForceLogout` on non-success or throw.
* **Proactive renew:** `AuthContext` / `auth.js` schedules refresh ~60s before access `exp`; failure uses the same forced-logout path.
* **Forced logout:** Clear local auth, best-effort `POST /api/auth/logout` with refresh body (public route; works when access is already dead), dispatch `auth:session-expired` â†’ toast + `/login`.

---

## 3. Transaction Threading & Concurrency

To prevent race conditions and inventory mismatches:
* All database lookups and updates within an allocation or reservation pipeline must accept a `dbClient` (Prisma Transaction Client) parameter.
* Database operations are executed inside `prisma.$transaction(...)` contexts, allowing rollbacks if any individual item allocation fails.

## DD-2.1 Financial accounting surfaces

Primary UI paths:
- **Billing and invoicing (shipped 2026-08-27; PRD-4.16 2026-09-16; Customer Ledger export PRD-4.17 2026-10-03):** `src/pages/Accounting/BillingAndInvoicing/` → `/accounts/billing-and-invoicing`; tab-aware header CTAs (Awaiting→Create Invoice, Invoices→Record Payment, Credit Notes→New Credit Note); Record Payment in-page dialog; legacy `/record-payment` redirects to hub. Stats `draftedInvoiceCount`; outstanding optional `status`; Collection tab Credit days / Target / Actual / Balance (Target = Balance + Actual; 30 or less includes every split, 31–60 includes 60 and 90+, above 60 includes 90+ only; `creditDays` null stays null and includes every split). Customer Ledger tab: `exportLedgerStatementExcel` / `exportLedgerStatementPdf` in `reportExport.jsx` after Generate (no export API).
- Legacy redirects: `/billing`, `/accounts/customer-payments` → merged workspace
- Income: `src/pages/Accounting/Income/` → `/accounts/income` (nav label **Income and loans**; Loan via category filter)
- **Vendor & payments (shipped 2026-08-30; Vendor Ledger export PRD-4.17 2026-10-03; Raise awaiting bills PRD-4.36 2026-12-14):** `src/pages/Accounting/VendorPayments/` → `/accounts/vendor-payments`; Record Payment in-page dialog (header on Vendor Bills tab); legacy `/record-payment` redirects to hub; nav **Vendor & payments**. Vendor Ledger tab: same client-side Excel/PDF export helpers as Customer Ledger. Awaiting Bills Raise opens the existing Create Vendor Invoice dialog with that vendor locked and the group's or row's purchase orders selected. Header Register Bill opens the same dialog with an empty vendor and no purchase orders, even when the vendor filter is set.
- Expenses: `src/pages/Accounting/Expenses/` → `/accounts/expenses` (non-vendor overhead only)
- **Finance Dashboard (shipped 2026-08-31; PRD-4.15 2026-09-14; KPI bind + local dates + Row-1 month-start 2026-09-15; PRD-4.24 2026-12-02; PRD-4.26 2026-12-02):** `src/pages/Accounting/FinanceDashboard/` → `/accounts/finance-dashboard`. Page chrome matches the Operation dashboard. Both dashboards share From, To, and Refresh on the tab row (PRD-4.32). Financial and Operations with no dates use the current calendar month (PRD-4.35). A user range is kept on tab switch. The Financial row has one Date field that picks a start date and an end date, plus Customer and Product (blank = all). The financial-year dropdown sits in the Sales, gross profit, and net profit chart header and drives those cards and the profit chart. Load, filters, and Refresh do not scroll; the Cash and bank card does. Cost of goods, Operating expenses, Collection, expense breakup, profit and loss, balance sheet, trial balance, ledger, and GST follow From/To. Position cards and Receivables >90 days are as of today. Customer and Product narrow the six first-row cards, Receivables >90 days, Collection still to collect, Receivable outstanding, the collection table, ledger, and GST. Cash and bank position uses the financial-year cutoff as of today (PRD-4.31). `GET /api/financial-reports/cash-bank-accounts` values each cash and bank row at the To date via the same cutoff, and those rows sum to `cashBankAsOfTo`. Receivable outstanding and payables stay document balances as of today. Inventory value stays the live stock snapshot. Month cards are `monthCards` from `getProfitLoss` (sales, cost of goods, gross profit + margin, operating expenses, net profit + margin, collection). Position cards stay `position.*`. FY chart is Sales, Gross profit, and Net profit; `fyTrend` still includes income and expenses. `today.*` remains on the payload. Visual blocks use `downloadReportPng`. List blocks use `downloadExcel`. Reports (PRD-4.25) are statements (Profit & loss for the range; Balance sheet and Trial balance as of the end date) and book cards (Day book and Ledger as of the end date, Cash & bank, GST for the range). Bind via `unwrapDashboardPayload`.
- Financial Reports: `/accounts/reports` redirects to Finance Dashboard
- Bank Accounts: `/accounts/bank-accounts` redirects to dashboard `#cash-bank`; sidebar item removed
- **Customer 360 (shipped 2026-08-30; Documents & ledger Excel 2026-09-16):** `src/pages/Accounting/Customer360/` → `/accounts/customer-360`. Section 4 exports loaded rows via `downloadExcel` (`reportExport.jsx`); no export API.
- Finance Dashboard statutory report tabs: Excel only (`ReportExportButtons` without `onPdf`).
- Nav: `src/components/layout/AppSidebar.jsx` — Accounting › Finance Dashboard (finance_dashboard key) first, then Billing, Customer 360, Vendor & payments (no Bank Accounts)

Key APIs: `/api/invoices` (+ filter-scoped stats including `draftedInvoiceCount`), `/api/customer-payments` (+ `outstanding` optional `status`, `applyAdvanceAmount`), `/api/incomes`, `/api/expenses`, `/api/vendor-payments` (+ `/stats`, `/outstanding-invoices` filters), `/api/vendor-indirect-expenses` (+ `/pay`), `/api/accounting/vendor-invoices/awaiting-bills`, `/api/financial-reports/*` (+ `/dashboard` `collectionByCustomer`, `/trial-balance-grouped`, `/profit-loss`, `/balance-sheet`), `/api/bank-accounts`, `/api/accounting/gst-reports/register`, `/api/ledgers/cash-bank`, `/api/ledgers/capital-posting`, `/api/ledgers/loans-posting`, `/api/ledgers/liability-posting`, `/api/customer-360/:customerId/overview`, `/api/customer-360/:customerId/cards/:cardKey`.

Allocation: `src/backend/utils/paymentAllocation.js`. Posting: `src/backend/services/accountingService.js` (+ `postIndirectExpenseAccrual`, `postIndirectExpensePayment`). Indirect expense pay UI: `PayExpenseBillDialog.jsx` (liability account + FIFO). Customer 360 aggregation: `src/backend/services/customer360Service.js` (read-only; reuses invoice/payment/SO/CN/ledger data).

**Target IA (PRD-4.x):** Held: BI (PRD-4.7).

## DD-2.2 Main operations dashboard

**Status:** shipped (`req-037`, `req-038`, 2026-11-30; `req-051`, `req-052`, 2026-12-13).

- UI: `src/pages/Dashboard.jsx` at `/dashboard` (Operation) and `/accounts/finance-dashboard` (Financial). The header row is the title and description. Date, Customer, Product, and Refresh sit on the tab row, to the right of Operation Dashboard and Financial Dashboard (`dashboardDateRange.jsx`). The Date control is one field. Start and End sit inside it. The range is stored in the query and copied when switching tabs. Operations and Financial both default to the current calendar month (PRD-4.35). `FinanceDashboardMain` accepts `headerSwitch` and does not add a second title. Client `src/services/dashboard.js`. Each summary card has a distinct color and a visible link. Remove `dummyData` from this page. `SaleOrderMain` reads `?status=` for Draft, PO raised, and Dispatched. Sidebar has one Dashboard item; Accounting has no Finance Dashboard item.
- API: existing `GET /api/dashboard/summary` (`dashboard.routes.js`, `dashboardController.js`, `DashboardService`). Query `from` and `to` (`YYYY-MM-DD`). Both omitted → current calendar month. One side only, a bad date, or from after to → 400. Period figures use the inclusive range. Outstanding is unpaid Issued and Partially paid as of `to`. The 90-day watchlist, powers under minimum, open purchase orders, and delivery use server today. Optional `perfMode`, `perfYear`, and `perfMonth` fill `sales.performance` only and ignore customer and product. Optional `customerId` and `productId` narrow the header-range sections only. Blank means all. A non-integer or non-positive id is 400. `purchaseOrders.pendingInRange` follows them. The open purchase-order list, stock, powers under minimum, delivery, and the watchlist ignore them. `export=lists` returns the uncapped lists for Excel. The default body stays capped. No new Prisma models.
- Links: customers `/sales/customers`; RX, orders, Draft, PO raised, Dispatched `/sales/orders?status=`; purchase orders `/masters/purchase-orders`; outstanding, collection, overdue, and the watchlist `/accounts/finance-dashboard`; stock and shortages `/inventory/stock/dashboard`; Pre-QC `/pre-qc/operator`; Fitting `/fitting/operator`; Post-QC `/quality/operator`; Dispatch ready `/dispatch`.
- Shortcuts: `/sales/orders/add`, `/sales/customers/add`, `/accounts/billing-and-invoicing`, `/masters/purchase-orders/add`, `/inventory/stock/dashboard`. Top five invoices and top product rank the From–To range. Row order (`req-051`): first-row KPIs, Customer analytics then Sales performance, Sales report KPI cards, Top product and Top 5 invoices, Stock Report, Powers under minimum and Open purchase orders, Delivery Report, 90-day watchlist, Lab.
- Visual (`req-038`): light gray page; white cards (~16px radius, soft shadow); color only on rounded icon chips (blue, violet, green, amber, red, teal). No full-card wash.

## DD-2.3 Sale order form

**Status:** shipped (`req-044`, 2026-12-03).

- UI: `src/pages/SaleOrder/SaleOrderForm.jsx`. Calculate Price stays disabled until customer, order date, a unique customer ref, type, category, lens, material, coating, one eye specification, and a fitting type are present. Free Fitting is the only case where the fitting type may be empty (PRD-4.29). Only Lens does not replace that choice. Save requires a fitting type or Free Fitting. An eye specification is a selected eye with spherical and cylindrical, plus axis when that cylinder requires it. The button also requires a Draft order open for edit and a customer who is not credit-blocked. Free Fitting with no fitting type still shows a qualifying lens discount or offer, with fitting price 0. A selected fitting adds fitting charges on that same discount or offer. `POST /api/v1/lens-products/calculate-cost` accepts an omitted `fitting_id` on that Free Fitting path.
- Draft edit opens customer ref, type, category, lens, fitting, tinting, coating, and eye specifications. Customer stays disabled. Status changes only through action buttons.
- Create, update, Create and Raise PO, and Raise PO confirm calculate price on the client and send that breakdown before `POST /api/sale-orders` or `PUT /api/sale-orders/:id`. A failed calculation does not write the order.


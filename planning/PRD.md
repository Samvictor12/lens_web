---
v: 1
modules: [accounting, billing, sales, crm, inventory, procurement, quality, admin]
requirements:
  - {id: PRD-4.1, title: "Billing and invoicing merge", status: shipped, module: accounting, line: 48, end: 65, tsd: [TSD-1.1], dd: [DD-1.1, DD-2.1], sd: [SD-1.1, SD-2.1], fd: [FD-2.1]}
  - {id: PRD-4.2, title: "Income and loans workspace", status: shipped, module: accounting, line: 66, end: 76, tsd: [TSD-1.1], dd: [DD-1.1, DD-2.1], sd: [SD-1.1, SD-2.2], fd: [FD-2.2]}
  - {id: PRD-4.3, title: "Customer 360 view", status: shipped, module: accounting, line: 77, end: 87, tsd: [TSD-1.1], dd: [DD-1.1, DD-2.1], sd: [SD-1.1], fd: [FD-2.3]}
  - {id: PRD-4.4, title: "Vendor and payments restructure", status: shipped, module: accounting, line: 112, end: 126, tsd: [TSD-1.1], dd: [DD-1.1, DD-2.1], sd: [SD-1.1], fd: [FD-2.1]}
  - {id: PRD-4.5, title: "Vendor indirect expenses accrual", status: shipped, module: accounting, line: 129, end: 140, tsd: [TSD-1.1], dd: [DD-1.1, DD-2.1], sd: [SD-1.1], fd: [FD-2.1]}
  - {id: PRD-4.6, title: "Finance dashboard", status: shipped, module: accounting, line: 129, end: 142, tsd: [TSD-1.1], dd: [DD-1.1, DD-2.1], sd: [SD-1.1], fd: [FD-2.4]}
  - {id: PRD-4.7, title: "Business intelligence Finance and Lab", status: draft, module: accounting, line: 164, end: 171, tsd: [], dd: [], sd: [], fd: [], note: "HOLD"}
  - {id: PRD-4.8, title: "Inventory Audit and dashboard overhaul", status: shipped, module: inventory, line: 172, end: 184, tsd: [TSD-1.1], dd: [DD-1.1], sd: [SD-1.1], fd: [FD-2.5]}
  - {id: PRD-4.9, title: "Inventory unit-cost transaction ledger", status: shipped, module: inventory, line: 141, end: 152, tsd: [TSD-1.1], dd: [DD-1.1], sd: [SD-1.1], fd: [FD-2.5]}
  - {id: PRD-4.10, title: "Document-dated GL and sale inventory credit", status: shipped, module: accounting, line: 142, end: 152, tsd: [TSD-1.1], dd: [DD-1.1, DD-2.1], sd: [SD-1.1, SD-2.1], fd: [FD-2.1]}
  - {id: PRD-4.11, title: "Capital Loans COA and expense dates", status: shipped, module: accounting, line: 153, end: 163, tsd: [TSD-1.1], dd: [DD-1.1, DD-2.1], sd: [SD-1.1, SD-2.2], fd: [FD-2.2]}
  - {id: PRD-4.12, title: "Inventory dashboard KPI and chart corrections", status: shipped, module: inventory, line: 185, end: 195, tsd: [TSD-1.1], dd: [DD-1.1], sd: [SD-1.1], fd: [FD-2.5]}
  - {id: PRD-4.13, title: "Inventory dashboard layout and navigation polish", status: shipped, module: inventory, line: 196, end: 205, tsd: [TSD-1.1], dd: [DD-1.1], sd: [SD-1.1], fd: [FD-2.5]}
  - {id: PRD-4.14, title: "Inventory tray transfer and cycle-count audit", status: shipped, module: inventory, line: 206, end: 213, tsd: [TSD-1.1], dd: [DD-1.1], sd: [SD-1.1], fd: [FD-2.5]}
  - {id: PRD-4.15, title: "Finance dashboard collection report and statutory reports", status: shipped, module: accounting, line: 228, end: 239, tsd: [TSD-1.1], dd: [DD-2.1], sd: [SD-1.1, SD-2.1], fd: [FD-2.4]}
  - {id: PRD-4.16, title: "Billing KPI draft count, invoice status filter, collection target list", status: shipped, module: accounting, line: 240, end: 250, tsd: [TSD-1.1], dd: [DD-1.1, DD-2.1], sd: [], fd: [FD-2.1]}
  - {id: PRD-5.1, title: "Authentication session continuity", status: shipped, module: admin, line: 237, end: 241, tsd: [TSD-1.1], dd: [DD-1.1], sd: [SD-1.1], fd: []}
  - {id: PRD-4.17, title: "Customer and vendor ledger report export", status: shipped, module: accounting, line: 243, end: 254, tsd: [], dd: [DD-2.1], sd: [SD-1.1], fd: [], note: "req-032"}
  - {id: PRD-4.18, title: "Out stock product filter", status: shipped, module: inventory, line: 256, end: 269, tsd: [], dd: [], sd: [], fd: [FD-2.5], note: "req-033"}
  - {id: PRD-4.19, title: "RX Godown top and low sellers by product", status: shipped, module: inventory, line: 270, end: 281, tsd: [], dd: [DD-1.1], sd: [], fd: [FD-2.5], note: "req-034"}
  - {id: PRD-4.20, title: "Main operations dashboard", status: shipped, module: sales, line: 298, end: 340, tsd: [TSD-1.1], dd: [DD-2.2], sd: [], fd: [FD-2.6], note: "req-037"}
  - {id: PRD-4.21, title: "Main dashboard reference layout", status: shipped, module: sales, line: 341, end: 362, tsd: [], dd: [DD-2.2], sd: [], fd: [FD-2.6], note: "req-038"}
  - {id: PRD-4.22, title: "Dashboard operation and financial tabs", status: shipped, module: sales, line: 351, end: 370, tsd: [], dd: [DD-2.2], sd: [], fd: [FD-2.4, FD-2.6], note: "req-039"}
  - {id: PRD-4.23, title: "Dashboard header and tab row", status: shipped, module: sales, line: 374, end: 395, tsd: [], dd: [DD-2.2], sd: [], fd: [FD-2.4, FD-2.6], note: "req-040"}
  - {id: PRD-4.24, title: "Financial dashboard clarity and report downloads", status: shipped, module: accounting, line: 406, end: 453, tsd: [], dd: [DD-2.1, DD-2.2], sd: [], fd: [FD-2.4, FD-2.6], note: "req-041"}
  - {id: PRD-4.25, title: "Financial dashboard statements and books", status: shipped, module: accounting, line: 454, end: 476, tsd: [], dd: [DD-2.1], sd: [], fd: [FD-2.4], note: "req-042"}
  - {id: PRD-4.26, title: "Shared dashboard financial-year range", status: shipped, module: sales, line: 478, end: 495, tsd: [], dd: [DD-2.1, DD-2.2], sd: [], fd: [FD-2.4, FD-2.6], note: "req-043"}
  - {id: PRD-4.27, title: "Sale order calculate price gates and edit lock", status: shipped, module: sales, line: 491, end: 507, tsd: [], dd: [DD-2.3], sd: [], fd: [FD-2.7], note: "req-044"}
  - {id: PRD-4.28, title: "Sale order offer price without fitting", status: shipped, module: sales, line: 509, end: 523, tsd: [], dd: [DD-2.3], sd: [], fd: [FD-2.7], note: "req-045"}
  - {id: PRD-4.29, title: "Sale order fitting required for Calculate price", status: shipped, module: sales, line: 525, end: 541, tsd: [], dd: [DD-2.3], sd: [], fd: [FD-2.7], note: "req-046"}
  - {id: PRD-4.30, title: "Customer price mapping percent and rupee", status: shipped, module: sales, line: 544, end: 561, tsd: [], dd: [], sd: [SD-1.1], fd: [], note: "req-047"}
  - {id: PRD-4.31, title: "Financial-year opening and closing cutoff", status: shipped, module: accounting, line: 564, end: 581, tsd: [TSD-1.1], dd: [DD-2.1, DD-2.2], sd: [SD-1.1], fd: [FD-2.1, FD-2.3, FD-2.4, FD-2.6], note: "req-048"}
  - {id: PRD-4.32, title: "Financial dashboard month, year, and customer filters", status: shipped, module: accounting, line: 585, end: 610, tsd: [], dd: [DD-2.1, DD-2.2], sd: [], fd: [FD-2.4, FD-2.6], note: "req-049"}
  - {id: PRD-4.33, title: "Operations dashboard section filters and layout", status: shipped, module: sales, line: 610, end: 687, tsd: [], dd: [DD-2.2], sd: [], fd: [FD-2.6], note: "req-051"}
  - {id: PRD-4.34, title: "Operations header date, customer, and product", status: shipped, module: sales, line: 689, end: 709, tsd: [], dd: [DD-2.2], sd: [], fd: [FD-2.6], note: "req-052"}
  - {id: PRD-4.35, title: "Operations date defaults to the current month", status: shipped, module: sales, line: 711, end: 728, tsd: [], dd: [DD-2.2], sd: [], fd: [FD-2.6], note: "req-053"}
  - {id: PRD-4.36, title: "Raise vendor outstanding from awaiting bills", status: shipped, module: accounting, line: 729, end: 747, tsd: [], dd: [DD-2.1], sd: [], fd: [], note: "req-054"}
  - {id: PRD-4.37, title: "Spot expenses", status: shipped, module: accounting, line: 756, end: 780, tsd: [], dd: [DD-2.1], sd: [SD-2.3], fd: [FD-2.8], note: "req-055"}
  - {id: PRD-4.38, title: "Spot expenses on the Expenses tab", status: shipped, module: accounting, line: 782, end: 795, tsd: [], dd: [DD-2.1], sd: [], fd: [FD-2.8], note: "req-056"}
  - {id: PRD-4.39, title: "Spot expenses on Expenses and Payments lists", status: shipped, module: accounting, line: 795, end: 810, tsd: [], dd: [DD-2.1], sd: [], fd: [FD-2.8], note: "req-057"}
  - {id: PRD-4.40, title: "Spot expense read-only view", status: shipped, module: accounting, line: 812, end: 825, tsd: [], dd: [DD-2.1], sd: [], fd: [FD-2.8], note: "req-058"}
  - {id: PRD-4.41, title: "Financial dashboard day book date", status: shipped, module: accounting, line: 825, end: 838, tsd: [], dd: [DD-2.1], sd: [], fd: [FD-2.4], note: "req-059"}
  - {id: PRD-4.42, title: "Expense breakup credit accounts", status: shipped, module: accounting, line: 839, end: 851, tsd: [], dd: [DD-2.1], sd: [], fd: [FD-2.4], note: "req-060"}
  - {id: PRD-4.43, title: "Vendor opening outstanding from JSON", status: shipped, module: accounting, line: 852, end: 872, tsd: [], dd: [DD-2.1], sd: [], fd: [], note: "req-061"}
  - {id: PRD-4.44, title: "Vendor master Other Vendor flag and PO Lens-supplier filter", status: shipped, module: procurement, line: 873, end: 890, tsd: [TSD-1.1], dd: [DD-1.1], sd: [SD-1.1], fd: [FD-1.1], note: "req-062"}
  - {id: PRD-4.45, title: "Spot expense create shortcut; view and edit via Expense and Payment", status: shipped, module: accounting, line: 894, end: 907, tsd: [], dd: [DD-2.1], sd: [SD-2.3], fd: [FD-2.8], note: "req-063, req-064"}
  - {id: PRD-4.46, title: "Shared Spot reference and notes; tab-specific expense and payment edit", status: shipped, module: accounting, line: 909, end: 922, tsd: [], dd: [DD-2.1], sd: [SD-2.3], fd: [FD-2.8], note: "req-065"}
  - {id: PRD-4.47, title: "Paid expense amount confirm and payment popup from the expense form", status: shipped, module: accounting, line: 924, end: 937, tsd: [], dd: [DD-2.1], sd: [SD-2.3], fd: [FD-2.8], note: "req-066"}
---

# Project Requirements Document

## Triage

| Class | Criteria | Route |
|-------|----------|-------|
| **Trivial** | ≤3 lines, one file, no SD/schema/API change | Main thread; no skill/agent load |
| **Just answer** | Question / why / diagnose | Answer only; no state, no agents |
| **No pipeline** | User said so | Direct work; no request |
| **Standard bug** | Incorrect behaviour | `execution_state` request `type: bug`; agents only after `approve` |
| **New feature** | New capability | New request `type: feature`; agents only after `approve` |
| **Modification** | Extends shipped PRD section | New request; check `status: shipped` |

## PRD-0.1 Project summary

Lens Web is an ERP for an optical lens laboratory/warehouse: catalog, CRM, procurement, sales/dispatch, inventory, quality/shop floor, and financial accounting (COA, billing, customer/vendor payments, income, expenses, reports). Users: Accounts, Admin, sales, lab operators.

## PRD-0.2 Module inventory (shipped baseline)

Migrated from lean `Project_docs.md`. Shipped modules include Catalog, CRM, Procurement, Sales/Billing, Inventory, Accounting (COA, payments, income, expenses, bank rec, reports), Quality, Production, Admin. Legacy detail: `docs/planning-archive/`.

## PRD-4.1 Billing and invoicing merge

**Status:** shipped (`req-001`, 2026-08-27).

Merged top-level Billing and Accounting Customer Payments into **Billing and invoicing** under Accounting.

### Shipped
- Canonical UI: `/accounts/billing-and-invoicing`; Record Payment: `/accounts/billing-and-invoicing/record-payment`
- Redirects: `/billing`, `/accounts/customer-payments` (incl. `openForm=1`)
- Shared filters (default current month, customer, product) → KPIs + tabs
- KPIs: Total Billing, Outstanding, Awaiting Bills, Drafted Invoice count (PRD-4.16), Target Collection (cumulative collectible: unpaid on `ISSUED`/`PARTIALLY_PAID` in the 30 / 60 / 90+ splits as of `LEAST(today, filter.endDate)`; credit days of 30 or less include every split, 31–60 include 60 and 90+, above 60 include 90+ only — includes prior-month overdue; no `startDate` lower bound), Total/Today Collection
- Tabs: Awaiting Invoices | Invoices (customer-grouped + multi-select + Status filter) | Payments | Credit Notes | Collection (Customer, Credit days, Target, Actual, Balance to collect; Target = Balance + Actual; Balance is the unpaid amount in the credit-day splits (30 or less: all; 31–60: 60 and 90+; above 60: 90+ only) as of min(today, filter end), including earlier months) | Customer Ledger
- Record Payment page: 5 sections; apply prior `advance_credit` + FIFO; POST `/api/customer-payments`
- CN remains document-only

### Note
Invoices tab lists all outstanding (customer/product filtered); month filter emphasizes KPIs / Payments / Collection more than hiding overdue outside the month. **Awaiting tab (req-009):** lists all delivered un-billed SOs — customer/product filter only, not date. **DRAFT invoices** appear on Invoices tab; issue before Record Payment.

## PRD-4.2 Income and loans workspace

**Status:** shipped (`req-002`, 2026-08-27).

- Sidebar: **Income and loans** (`/accounts/income`)
- Cards: Total Income, Total Loans, Total Income this Month, Total Loans this Month (Loan = `IncomeCategory.name === 'Loan'`)
- Tabs: Income (exclude Loan) | Loans (Loan only) + Add
- Form: From/To, amount, date, description, Reference No.; posting unchanged Dr To / Cr From
- Category auto-assigned internally (Income: Bank Transfer else first non-loan; Loans: Loan category) — not shown in UI
- No ledger deep-link header buttons (req-017)

## PRD-4.3 Customer 360 view

**Status:** shipped (`req-003`, 2026-08-30).

- Route: `/accounts/customer-360` (Accounting sidebar).
- Customer dropdown.
- Section 1: Two columns — left: customer identity (name, shop, email, phone, sales person, delivery person, address); right: billing cycle, credit limit, outstanding, open credit notes (ISSUED), last payment, discount total (₹ sum).
- Section 2: Clickable KPI cards with inline list below (5 rows + pagination, no side drawer): Orders this month, in Production, in Dispatch, Delivered, Collection target (unpaid in the 30 / 60 / 90+ splits kept by the customer's credit days, as of today; no month-start cutoff), Collection actual (receipts in the current month).
- Section 3: Top lens orders by product + SPH/CYL/ADD spec; Credit Analysis (30/60/90 days due count + amount).
- Section 4 tabs: Invoices (outstanding), Payments, Credit Notes, Customer Ledger. Each tab exports the currently loaded rows/statement to Excel (client SpreadsheetML; no extra fetch).

## PRD-4.4 Vendor and payments restructure

**Status:** shipped (`req-004`, 2026-08-30). Option A hub — all vendor-linked payables.

### Shipped
- Canonical UI: `/accounts/vendor-payments` (sidebar **Vendor & payments**); Record Payment: `/accounts/vendor-payments/record-payment`
- Shared filters (default current month, vendor, product) → KPIs + tabs
- KPIs: Total Purchases, Outstanding, Awaiting Bills, Total Indirect Expenses, Target Payment (KB-004 cumulative cap), Total Payment
- Tabs: Awaiting Vendor Bills | Vendor Bills (vendor-grouped + multi-select) | Indirect Expenses | Payments | Debit Notes | Target Payment | Vendor Ledger
- Direct track: M5 PO → VendorInvoice → VendorPaymentVoucher; GL accrual on Vendor Bill (`postVendorInvoice`, KB-015), payment closes AP (req-014)
- `GET /api/vendor-payments/stats`, extended `outstanding-invoices` (groupBy, collectible, productId)

### Follow-up
- Record Payment UI: indirect allocation toggle + advance apply (backend ready)

## PRD-4.5 Vendor indirect expenses accrual

**Status:** shipped (`req-004`, 2026-08-30; liability-ledger refactor `req-007`, 2026-08-31). Lives inside Vendor & payments hub (Option A).

### Shipped
- Mark-first: `POST /api/vendor-indirect-expenses` — **Expense for** = liability posting ledger (`liabilityLedgerId`); Dr expense category / Cr liability (`postIndirectExpenseAccrual`)
- `Expense.liabilityLedgerId` + `vendorExpenseStatus` (MARKED / PARTIALLY_PAID / PAID); `vendorId` null on indirect track
- Pay via **Pay Expense Bill** dialog: `POST /api/vendor-indirect-expenses/pay` — Dr liability / Cr bank; `IndirectExpensePaymentVoucher` + items (FIFO by due date)
- `GET /api/ledgers/liability-posting` — picker for all active LIABILITY posting ledgers
- Indirect Expenses tab: Mark Expense + Pay Expense Bill header actions; optional liability filter
- Vendor bill payment unchanged (`POST /api/vendor-payments/from-invoices` invoice-only)
- Legacy `/accounts/expenses` for non-vendor overhead only

## PRD-4.6 Finance dashboard

**Status:** shipped (`req-006`, 2026-08-31; KPI zeros / calendar-day 2026-09-15; Row-1 month-start→As-of 2026-09-15).

- Route: `/accounts/finance-dashboard` (first item under Accounting sidebar).
- Row 1 KPIs (month start → As-of): Sales, Collection, Purchases, Expenses, Gross Profit, Net Profit. Window = **1st of As-of month 00:00 local** through **As-of 23:59:59.999** (not FY 1 Apr). Sales = non-cancelled invoice `totalAmount` where `billDate` **or** `createdAt` in window. Purchases = vendor `invoiceDate` **or** `createdAt`. JSON keys remain `today.*`.
- Row 2 KPIs (position): Cash & Bank Total, Collection Target (month), Receivable Outstanding, Payables Pending, Inventory Value — snapshots as of As-of, not FYTD (`inventoryValue` = stock-summary cost×qty / specQty).
- UI binds `unwrapDashboardPayload` (`{ success, data }` → inner `{ today, position }`); KPI numbers `parseFloat` Prisma Decimal/`_sum`.
- FY income vs expense trend chart (India Apr–Mar); portfolio receivables >90d risk table.
- Expense breakup (month, 40%) + collection Target vs Actual table (60%) — PRD-4.15 replaced MTD P&L snapshot.
- Report sub-tabs: see PRD-4.15 (TB, BS, P&L, Day Book, General Ledger, Cash & Bank, GST register).
- `GET /api/financial-reports/dashboard` (`collectionByCustomer`), `GET /api/financial-reports/trial-balance-grouped`.
- Legacy `/accounts/reports` redirects to Finance Dashboard.

## PRD-4.9 Inventory unit-cost transaction ledger

**Status:** shipped (`req-001`, 2026-09-08).

Close the gap between operational stock and unit-cost traceability. Inward (PO / Direct) and transfer transactions carry unit price and remain OPEN until fully tagged by outward/damage/transfer. Outward (Sale / Return / Damage) and transfer consume source inward/transfer rows one unit at a time (qty N → N rows), each tagged to one source. Fully tagged source rows become Consumed. Remove Adjustment as a user type. Inward unit price is finalized when the vendor bill is generated (not at PO receipt).

### Acceptance
- PO Inward and Direct Inward create tray-level transactions with value; bulk and single PO both persist per tray.
- Sale Outward / Return Outward / Damage must tag one or more OPEN inward/transfer rows for unit price; qty N splits into N transactions.
- Transfer between trays/racks/godowns consumes the tagged source (same unit price on the new transfer row); qty N → N transfer rows. Adjustment type removed from operator UI.
- Source inward/transfer status becomes Consumed when remaining qty is zero.
- Inventory transaction numbers are `IT-YYYY-MM-` plus the next integer after the highest numeric suffix for that month, so 1000 follows 999. Existing numbers are not renumbered (`req-049`, 2026-12-10).

## PRD-4.10 Document-dated GL and sale inventory credit

**Status:** shipped (`req-002`, 2026-09-08).

Finance transactions use the document date the operator sets (vendor invoice date, customer bill date, payment date, expense date, income date), defaulting to today. Customer Create Invoice / Bill gains an editable Bill Date. On customer bill, Inventory / Stock (AC-1004) is credited from Sale Outward unit cost connected to that sale order, in addition to existing Customer Dr / Sales + GST Cr.

### Acceptance
- Vendor bill GL remains Dr Inventory / Cr Vendor; FT date = invoice date (editable, default today). Vendor payment FT date = payment date.
- Customer invoice has Bill Date (editable, default today); FT date = bill date. Payment FT date = payment date.
- Sale bill also Cr Inventory / Stock from connected Sale Outward unit cost (Customer Dr, Sales Revenue + GST Cr unchanged).

## PRD-4.11 Capital Loans COA and expense dates

**Status:** shipped (`req-003`, 2026-09-08).

Reclassify Capital from Equity to Liability. Liability parent groups are Capital, Loans, and Current Liability. Income From is Capital → Bank (asset); Loan From is Loans → Bank. Mark expense records against Expense for (liability) and Expense Category; pay expense bill records Expense for and Bank. Expense Date auto-fills today, is editable, is the GL transaction date, and must be on or before due date.

### Acceptance
- Capital ledgers/groups are LIABILITY (not EQUITY). Liability has three parent groups: Capital, Loans, Current Liability.
- Income picker From = Capital group; Loan picker From = Loans group; To = Bank/Cash (asset). GL posts Dr To / Cr From.
- Mark expense: Expense Date field (default today, before due date); GL date = expense date. Pay expense: Dr liability / Cr bank using payment date.

## PRD-4.7 Held

| ID | Title | Reason |
|----|-------|--------|
| PRD-4.7 | Business intelligence | User will brief later + diagrams |

Do not create active `execution_state` work for PRD-4.7 until briefed.

## PRD-4.8 Inventory Audit and dashboard overhaul

**Status:** shipped (`req-013`, 2026-08-31).

- Routes: `/inventory/{stock|rx}/audit` (new Audit tab); Dashboard tab updated for both godowns.
- **Audit tab:** Manual Add Stock (single-spec `INWARD_DIRECT`), Initialize Stock (bulk SPH/CYL/ADD grid), Spec Threshold editor (range/step generate + per-cell min/max), spec alert summary.
- **Spec thresholds:** `InventorySpecThreshold` per `lens_id` + `godownType` + normalized `sph/cyl/add`; min/max qty; godown-scoped (RX vs STOCK).
- **Alerts (computed-only):** OUT = threshold row + `specQty===0`; LOW = `0 < specQty < minQty`; OVER = `maxQty` set and `specQty > maxQty`. `InventoryAlert` table unchanged/unused for threshold alerts. Product-level `LensProductMaster.minThresholdQty`/`maxThresholdQty` deprecated for dashboard KPIs.
- **Dashboard KPIs:** Total Products, Total Stock (units), Total Value, Low Stock, Out of Stock, Over Stock — godown-scoped.
- **Dashboard sections:** Clickable Low/Out/Over KPI cards → filtered spec alert list (50%); no selection → inward/outward quantity trend (100%). Top 10 / Least 10 selling products side-by-side (50/50).
- Initialize Stock removed from Dashboard; accessible only via Audit tab.
- APIs: `GET /api/inventory/spec-alerts`, `GET|POST|DELETE /api/inventory/spec-thresholds`, `POST /api/inventory/spec-thresholds/generate`, enhanced `GET /api/inventory/dashboard`.

## PRD-4.12 Inventory dashboard KPI and chart corrections

**Status:** shipped (`req-001`, 2026-09-09). Extends PRD-4.8.

- **KPIs:** Total Products, Total Stock (units = specQty sum), Total Value (₹ = stock-summary grouping cost×qty, not `InventoryStock` bucket), calendar-month Inward/Outward qty and value. Low/Out/Over are not KPI cards.
- **Stock status:** Pie of High / Low / Out (High = OVER: `specQty > maxQty`) plus progress bars sorted by share of (High+Low+Out). Click bar → spec popup grouped by product; selecting a product selects all its specs. Low and Out: Raise PO → bulk PO qty = each spec’s `minQty` (same `lens_id` only).
- **Trend:** inward/outward quantity chart (godown-scoped).
- **Top 10 / Low 10:** `OUTWARD_SALE` by product + SPH/CYL/ADD; 30/60/90 days; bar % = unitsSold / sum of those 10.
- **Donut:** pending Inward vs SO Request Queue counts; click slice → 10 oldest FIFO rows.
- APIs: enhanced `GET /api/inventory/dashboard`, spec-grain `GET /api/inventory/reports/top-low-selling`, reuse `GET /spec-alerts` and `GET /reports/value`.

## PRD-4.13 Inventory dashboard layout and navigation polish

**Status:** shipped (`req-001`, 2026-09-09). Extends PRD-4.12.

- **KPIs:** five cards — Total Products, Total Stock, Total Value, this-month Inward/Outward qty as one card (`inward / outward`), this-month Inward/Outward value as one card (`₹in / ₹out`).
- **Stock status / trend row:** Stock status (High / Low / Out) **40%** + Inward / Outward Quantity Trend **60%**.
- **Inward vs SO Queue:** donut + Stock-status-style progress bars (share of Inward+SO). Click Inward → Inward Queue tab; click SO Queue → SO Request Queue tab. No FIFO popup.
- **Bottom row:** Inward vs SO Queue 60% + Stock Summary 40% (Products, Locations, Trays, Stock units, Total value only).
- Dashboard payload adds `locationCount` and `trayCount` (distinct non-null ids). No schema change.

## PRD-4.14 Inventory tray transfer and cycle-count audit

**Status:** shipped (`req-001`, 2026-09-14). Extends PRD-4.8 (Audit tab) and PRD-4.13 (Dashboard).

- **Audit — tray transfer:** On `/inventory/{stock|rx}/audit`, operators move items from one tray to another (same godown). Full or partial qty. Each move writes `TRANSFER` `InventoryTransaction` rows (source tray → destination tray), updates `InventoryItem` location/tray, and updates stock buckets in one transaction. Godown isolation unchanged.
- **Audit — physical cycle count:** Cycle-count sessions scoped by godown, location (rack), and tray. Operator compares book quantity (system) to counted physical quantity per spec in the tray. Record match / variance / recount. Session lifecycle: planned → in progress → pending review (if variance over threshold) → posted. Cycle count is verification-only (no ADJUSTMENT/DAMAGE/INWARD writes). Accuracy and completion metrics come from the open session if any, else the latest POSTED session in the calendar month.
- **Dashboard:** One card showing cycle-count **completion** (trays counted vs in-scope), **accuracy** (matched lines vs counted), and **outcomes** (matched / variance / pending recount). Click-through to Audit cycle-count section. Godown-scoped.

## PRD-4.15 Finance dashboard collection report and statutory reports

**Status:** shipped (`req-001`, 2026-09-14). Extends PRD-4.6 / FD-2.4.

Replace the MTD P&L snapshot with a customer Target vs Actual collection table (Customer, Credit days, Target, Actual, Balance to collect) through the as-of day. Target = Balance + Actual. Balance is the unpaid amount in the credit-day splits (30 or less: all; 31–60: 60 and 90+; above 60: 90+ only) as of the as-of day, including earlier months. The collectionTarget KPI sums Balance. Cash & Bank KPI scrolls to an embedded Cash & Bank accounts list with current balances and Add; Accounting sidebar Bank Accounts removed (`/accounts/bank-accounts` redirects). Report tabs: Trial Balance, two-column detailed Balance Sheet, industrial MTD P&L, Day Book, General Ledger, Cash & Bank, GST invoice register (Excel template). Export Excel on all report tabs (no Export PDF).

### Acceptance
- Dashboard P&L Snapshot (MTD) is replaced by customer collection Credit days / Target / Actual / Balance to collect through the as-of day. collectionTarget sums Balance.
- Cash & Bank Total is clickable and scrolls to Cash & Bank report; operators can add cash/bank ledgers there; sidebar Bank Accounts is removed.
- Reports tab set: Trial Balance, Balance Sheet (assets left / liabilities right, detailed), Profit & Loss (current month, detailed), Day Book, General Ledger, Cash & Bank, GST Report (Excel template columns).
- Every report tab exports Excel only (no PDF). GST Excel layout matches `GST Report Format.xlsx` (SlNo through Postage).

## PRD-4.16 Billing KPI draft count, invoice status filter, collection target list

**Status:** shipped (`req-031`, 2026-09-16). Extends PRD-4.1.

On `/accounts/billing-and-invoicing`: Drafted Invoice count KPI; Invoices-tab Status dropdown next to Group by; Collection tab list of collection target vs actual (Customer, Credit days, Target, Actual, Balance to collect). Target = Balance + Actual. Balance is the unpaid amount in the credit-day splits (30 or less: all; 31–60: 60 and 90+; above 60: 90+ only) as of min(today, filter end). Actual includes every non-cancelled receipt in that window.

### Acceptance
- KPI row includes Drafted Invoice count (number of `DRAFT` invoices in filter scope).
- Invoices tab has a Status dropdown beside Group by.
- Collection tab is a list (Customer, Credit days, Target, Actual, Balance to collect). Null credit days stays blank. Target Collection KPI stays the unpaid Balance.

## PRD-5.1 Authentication session continuity

**Status:** shipped (`req-001`, 2026-09-06).

Operators stay signed in for the configured access + refresh TTL while they are using the app. A login on another browser or machine does not instantly evict an existing valid session or present it as a session timeout. Session-expired UI is reserved for a truly expired or revoked token on that device. One `RefreshToken` row per device (`User.refreshTokens` 1:n).

## PRD-4.17 Customer and vendor ledger report export

**Status:** shipped (`req-032`, 2026-10-03). Extends PRD-4.1 (Customer Ledger) and PRD-4.4 (Vendor Ledger).

After Generate on the Customer Ledger tab (`/accounts/billing-and-invoicing`) and the Vendor Ledger tab (Vendor and expenses), operators can download the generated ledger statement as Excel and as PDF. Export uses the statement already on screen (party, date range, opening, closing, and line rows). No new API.

### Acceptance
- Customer Ledger shows Export Excel and Export PDF, enabled only after a statement is generated.
- Vendor Ledger shows the same two actions with the same enablement rule.
- Both files include party name, from/to dates, opening balance, closing balance, and each entry: date, transaction number, reference, narration, debit, credit, running balance.
- When a row has an invoice/document breakdown or advance, that detail is included in the export.
- Amounts match the on-screen statement for the same Generate result.

## PRD-4.18 Out stock product filter

**Status:** shipped (`req-033`, 2026-11-25). Extends PRD-4.8 and PRD-4.12.

Dashboard **Out stock** dialog and the Audit tab **Out of Stock** card show a product dropdown above the spec list. Options are **All products** and each product that has at least one out-of-stock spec in the active godown. A product shows only that product's specs. The spec list scrolls; the dropdown stays at the top. Low stock and Over stock have no dropdown. Raise PO is unchanged. The filter uses specs already loaded. No API change.

### Acceptance
- Out stock dialog shows a product dropdown above the spec list.
- Dropdown options are All products and each product with an out-of-stock spec in the current godown.
- Selecting a product hides other products; All products shows every out-of-stock spec.
- The spec list scrolls; the dropdown remains at the top.
- Raise PO still uses the visible selected specs of one product.
- Low stock and Over stock dialogs and cards have no product dropdown.

## PRD-4.19 RX Godown top and low sellers by product

**Status:** shipped (`req-034`, 2026-11-25). Extends PRD-4.12.

On the Inventory dashboard for RX Godown, Top 10 and Low 10 rank and display products only. Each row is a product (name, and product code when present) with units sold summed across that product's specs in the selected window. SPH, CYL, and ADD are not shown. Stock Godown is unchanged: still ranked and shown by product plus SPH/CYL/ADD.

### Acceptance
- RX Godown Top 10 and Low 10 show the product only — no SPH, CYL, or ADD.
- RX units sold are the sum of OUTWARD_SALE quantity for that product in the 30/60/90 day window.
- RX section titles say products, not specs.
- Stock Godown still shows product plus SPH/CYL/ADD and ranks by spec.
- Day window and bar share of the listed 10 stay the same on both godowns.

## PRD-4.20 Main operations dashboard

**Status:** shipped (`req-037`, 2026-11-30).

Replace the `/dashboard` dummy outstanding, low-stock, and pending purchase-order cards with a live operations home. Each metric has its own color and opens the screen that already owns the detail. Finance, inventory, and purchase dashboards stay the source of those figures. This page summarizes and links. Collection, outstanding, and stock alerts use those existing rules.

Included:

- Active customer count.
- RX sale orders this month (`procurementType` RX only).
- Pending purchase orders: Draft and Partially received.
- Receivable outstanding from unpaid Issued and Partially paid invoices.
- Sales today and this month from non-cancelled invoices, with change versus yesterday and versus last month.
- Sales chart for the selected date: daily, weekly, and monthly.
- Orders this month, average order value, and cancelled orders.
- Collection percent: month receipts divided by month collectible, using the finance-dashboard collection rules.
- Overdue amount and customer count.
- Watchlist of invoices more than 90 days past due.
- New versus returning customers from the first invoice date.
- Top customers by billed amount this month.
- Stock snapshot from the live inventory summary: product count, stock units, low, out of stock, and over stock.
- Shortage list of powers under minimum quantity, with a link into inventory.
- Open purchase orders: number, supplier, amount, expected date, and the real PO status. Pending value and expected this week sit with the list.
- Delivery timing from the sale-order delivery schedule: due today, overdue, and urgent.
- Lab counts for Draft, PO raised, Pre-QC, Fitting (fitting ready, in fitting, on hold), Post-QC, Dispatch ready, and Dispatched. Each count links to that queue.
- One header date drives sales, outstanding, and overdue.
- Shortcuts: new sale order, customer, invoice, purchase order, and inventory.
- Today's top five invoices and top product stay.

Excluded: sales visits, salesman targets, a credit-risk score, return-order counts, fast/slow/dead stock classes, one reorder level per product, PO priority, an Approved PO status, sample lab steps (design, blocking, edging, polishing, coating, packing), and Normal / Late / Expected delivery as statuses.

### Acceptance

- No dummy customer, stock, or purchase-order figures remain on `/dashboard`.
- RX count excludes stock procurement orders.
- Pending purchase orders are Draft and Partially received only.
- Outstanding, collection percent, and the 90-day watchlist match the finance-dashboard rules for the selected date.
- Stock low, out-of-stock, and over-stock counts match the inventory summary.
- Purchase-order rows use real statuses. Priority and Approved are absent.
- The lab strip uses this app's queues, and each count navigates to that queue.
- A selected header date changes sales, outstanding, and overdue together.
- Each summary card uses a distinct color and a visible link to its detail screen.

## PRD-4.21 Main dashboard reference layout

**Status:** shipped (`req-038`, 2026-11-30). Extends PRD-4.20.

Restyle `/dashboard` to the reference operations home: a light page, white rounded cards, soft shadow, and a colored icon chip on each metric. The same live summary stays. No new API fields and none of the excluded sample metrics (visits, salesman targets, risk scores, returns, fast/slow/dead stock, PO priority, or sample lab steps).

Layout:

- Top row: white KPI cards. Colored rounded icon, large value, short label, and a text link. Cards stay white. Color sits on the icon, not as a full-card wash.
- Middle row: sales chart on the left (area chart, daily / weekly / monthly), customer tiles in the center, sales report rows on the right with up and down changes.
- Lower row: stock summary, shortage table, open purchase-order table, and delivery counts as three soft status cards.
- Bottom: lab counts as a horizontal flow of white cards joined by arrows.
- Header date and shortcuts stay. Today's top invoices and top product stay inside white cards.

### Acceptance

- The page background is light and the metric cards are white with a soft shadow and a colored icon chip.
- Full-card color fills are gone.
- The section order matches the reference: KPI row, chart plus customer plus sales report, stock plus shortage plus purchase orders plus delivery, then the lab flow.
- Every figure and link from PRD-4.20 is still present.
- No new metrics are added.

## PRD-4.22 Dashboard operation and financial tabs

**Status:** shipped (`req-039`, 2026-11-30). Extends PRD-4.20, PRD-4.21, and the shipped finance dashboard.

The main Dashboard uses the same tab switch as Inventory Management’s godown tabs, placed in the existing header beside the title. The title reads Operation Dashboard or Financial Dashboard. One sidebar item, **Dashboard**, opens this page. Accounting no longer lists a separate Finance Dashboard item.

Tabs:

- **Operation Dashboard** — the existing operations home (PRD-4.20, PRD-4.21).
- **Financial Dashboard** — the existing finance dashboard, shown on this page.

Selecting a tab shows that dashboard. Operation is the default. The finance dashboard address still opens the Financial tab. Existing figures, filters, and links on both dashboards stay as they are.

### Acceptance

- The header stays. Operation Dashboard and Financial Dashboard tabs sit beside the title. The title text matches the selected tab.
- Operation is the default and shows the current operations home unchanged.
- Financial shows the current finance dashboard content.
- Sidebar has one Dashboard item. Finance Dashboard is not under Accounting.
- Opening the existing finance dashboard address shows the Financial tab.

## PRD-4.23 Dashboard header and tab row

**Status:** shipped (`req-040`, 2026-11-30). Extends PRD-4.22.

Both dashboards use the same header, then the tab switch on the next row.

Header row:

- Left: the dashboard heading and its description. The heading is Operation Dashboard or Financial Dashboard for the selected tab.
- Right: the words As of, the date picker, then a Refresh button. Refresh reloads the dashboard that is showing.

Next row: Operation Dashboard and Financial Dashboard tabs, in the Inventory godown-tab style. The tabs are not beside the title.

Figures, filters, and links stay as they are. The sidebar still has one Dashboard item.

### Acceptance

- The heading and description are on the left. As of, the date picker, and Refresh are on the right, in that order.
- Operation and Financial both use this header. Refresh reloads the pane that is showing.
- The tab switch is on the row under the header.
- Selecting a tab changes the heading and shows that dashboard.
- The sidebar and the finance address behavior from PRD-4.22 stay.

## PRD-4.24 Financial dashboard clarity and report downloads

**Status:** shipped (`req-041`, 2026-12-02). Extends PRD-4.6, PRD-4.15, PRD-4.20, PRD-4.21, and PRD-4.23.

The Financial tab uses the same page, cards, and section chrome as the Operation tab. Profit is shown as sales, gross profit, and net profit. Each visual report can be saved as an image. Each list report can be saved as Excel for every matching row.

### Visual

Match the Operation Dashboard: light gray page, white section cards, pale tinted number cards, white icon chips, bold dark titles, icon on the right, title then number then description, equal card height in a row, no resting shadow, stronger shadow and a slight scale only on hover, skeleton while loading, and extra space below the last section. Six month cards stay on one row. Five position cards stay on one row.

### Profit story

Month cards, from the profit and loss already calculated for the month through the as-of date:

- Sales this month — income total, with the change against the previous month through the same day
- Cost of goods — direct expenses
- Gross profit — amount and gross margin percent
- Operating expenses — indirect expenses
- Net profit — amount and net margin percent
- Collection this month — customer receipts

Position cards stay: Cash and bank, Collection still to collect, Receivable outstanding, Payables pending, Inventory value.

Vendor purchases leave this profit row. A purchase bill is not the cost used in gross profit.

The year chart plots Sales, Gross profit, and Net profit for each month of the financial year through the as-of date. Each month uses the same profit and loss split. Gross margin and net margin stay on the cards.

When the earlier month amount is zero, the card shows “No earlier amount to compare” at the bottom in light orange.

### Downloads

A download icon sits on every report block of both dashboards.

- Charts and number sections save a PNG of that block, using the as-of date in the file name. The icon is not part of the picture.
- Tables save Excel through the existing spreadsheet download. The file contains every row for the same filters. The on-screen cap of seven rows stays on the page only.
- Trial balance, balance sheet, profit and loss, day book, general ledger, cash and bank, and GST keep their current figures and gain the same icon. A paged table still exports the full filtered set.

### Acceptance

- The Financial tab matches the Operation tab’s page background, section cards, tints, type, spacing, hover, and skeleton.
- The month row is Sales, Cost of goods, Gross profit, Operating expenses, Net profit, and Collection. Gross and net profit show margin percent.
- Vendor purchases are not a card on that row.
- The year chart shows Sales, Gross profit, and Net profit. It does not show income against total expenses.
- A zero prior month shows the light-orange comparison note at the bottom of the card.
- Cash and bank, collection still to collect, receivables, payables, and inventory value remain.
- Every chart or number report block downloads a PNG. Every list downloads Excel for all matching rows, not the on-screen page.
- Existing report totals and the as-of filter stay the same.

## PRD-4.25 Financial dashboard statements and books

**Status:** shipped (`req-042`, 2026-12-02). Extends PRD-4.6, PRD-4.15, and PRD-4.24.

The Reports area on the Financial tab splits into statements and books. Statements use the dashboard as-of date. Books stay one step below the open statement.

### Statements

One white section. Three choices: Profit & loss (open by default), Balance sheet, and Trial balance. The open statement uses the dashboard as-of date. Profit & loss shows sales, cost of goods, gross profit, operating expenses, and net profit, with margins on the profit lines. Balance sheet shows Assets beside Liabilities and capital, group totals first. Trial balance shows one line per account group and a Balanced or Out of balance chip. Ledger lines open only when that group is expanded. A floating download saves a PNG of the open statement and Excel of every line. These three do not show a second date field or a Generate button.

### Books

Four cards under the statement: Day book (voucher count for its own date, default today; PRD-4.41), Ledger (choose a ledger), Cash and bank (the position total, opening the account list), and GST (output and input for the month). Opening a card shows that book in the same section. The Cash and bank position card still scrolls here. Two cards per row on a narrow screen, four on a wide screen.

### Acceptance

- Profit & loss opens first and follows the dashboard as-of date. Balance sheet and Trial balance switch in the same section.
- Profit & loss, Balance sheet, and Trial balance have no second date field and no Generate button.
- Group totals show first. Ledger lines show after that group is opened. Trial balance and Balance sheet show whether the books balance.
- The statement download floats on the section and saves a PNG and an Excel of the full lines.
- Day book, Ledger, Cash and bank, and GST sit under the statement, each with one figure, and open in the same section.
- Existing statement and book figures stay the same. Narrow screens show two choices per row.

## PRD-4.26 Shared dashboard financial-year range

**Status:** shipped (`req-043`, 2026-12-02). Extends PRD-4.20, PRD-4.23, PRD-4.24, and PRD-4.25.

Both dashboards share one filter on the same row as the Operation Dashboard and Financial Dashboard switch. The tabs stay on the left. On the right of that row: a from date, a to date, and Refresh. The header no longer has its own As of date.

The default range is the current financial year, 1 April through 31 March. On 2 December 2026 that is 1 April 2026 through 31 March 2027. When today is before 1 April, the year starts on 1 April of the previous calendar year. Changing either date reloads the dashboard that is open. Switching tabs keeps the same range. Refresh reloads the visible dashboard for that range.

Sales, orders, collections, invoices, and lab counts on the operations dashboard use the range. Profit, expenses, collections, the year chart, profit and loss, and GST on the financial dashboard use the range. Stock, outstanding, payables, cash and bank, receivables, inventory value, the balance sheet, and the trial balance use the end date. The ledger statement uses the end date. Day book uses its own date, default today (PRD-4.41). The 90-day watchlist uses the end date.

### Acceptance

- The from date, to date, and Refresh sit on the same row as the dashboard tabs, to the right of the tabs.
- Operation and Financial use this one range. The header As of date is gone.
- Either dashboard opens on the current financial year, 1 April through 31 March.
- Switching tabs keeps the range the user set.
- Period figures follow the range. Balances, the balance sheet, and the trial balance follow the end date.

## PRD-4.27 Sale order calculate price gates and edit lock

**Status:** shipped (`req-044`, 2026-12-03).

On the sale order form, Calculate price stays disabled until the mandatory fields are filled and at least one eye has a specification. A fitting type is required unless Free Fitting is selected (PRD-4.29). Save requires a fitting type or Free Fitting.

Edit opens every field on the order. The customer field stays locked.

Create and save run the price calculation before the order is stored.

### Acceptance

- Calculate price stays disabled when the fitting type is empty and Free Fitting is not selected.
- Calculate price is disabled when no eye specification is entered.
- Calculate price enables only after the mandatory fields, an eye specification, and a fitting type or Free Fitting are present.
- Edit opens all order fields. The customer field stays closed.
- Create and save calculate the price before the order is written.

## PRD-4.28 Sale order offer price without fitting

**Status:** shipped (`req-045`, 2026-12-03).

On the sale order form, Calculate price shows the applicable discount or offer only when a fitting type is selected. When fitting is not selected, that discount or offer is missing from the calculated price.

The offer must appear when it applies to the lenses or products on the order. With no fitting type, that path is Free Fitting only (PRD-4.29), and the fitting charge is 0. Selecting a fitting type still includes fitting charges and any fitting-specific offer.

This adjusts PRD-4.27 for the offer on the Free Fitting path. Calculate price still requires the other mandatory fields, a fitting type or Free Fitting, and at least one eye specification.

### Acceptance

- With a qualifying discount or offer and no fitting selected, Calculate price shows that discount or offer on the price.
- With the same order and a fitting selected, Calculate price still shows the discount or offer, plus fitting charges.
- An order with no qualifying offer shows no discount line in either case.

## PRD-4.29 Sale order fitting required for Calculate price

**Status:** shipped (`req-046`, 2026-12-03).

Fitting type is mandatory on the sale order. The fitting type field may be left empty only when Free Fitting is selected. Calculate Price stays disabled until every mandatory field is filled. That includes a fitting type, unless Free Fitting is selected.

When Free Fitting is selected and the fitting type is empty, a qualifying discount or offer still shows and the fitting charge is 0. When a fitting type is selected, that discount or offer still shows and fitting charges are added.

This restores the fitting gate that PRD-4.28 removed from Calculate Price. The discount still applies on the Free Fitting path when no fitting type is selected.

### Acceptance

- Calculate Price stays disabled when the fitting type is empty and Free Fitting is not selected, even if the other fields are filled.
- Calculate Price enables when every mandatory field is filled, including a fitting type.
- Calculate Price enables when Free Fitting is selected and the other mandatory fields are filled, with the fitting type left empty.
- With Free Fitting and no fitting type, a qualifying discount or offer still shows and the fitting price is 0.
- With a fitting type selected, the same discount or offer shows and fitting charges are included.

## PRD-4.30 Customer price mapping percent and rupee

**Status:** shipped (`req-047`, 2026-12-04).

Customer price mapping supports %- or ₹-based adjustments from standard list price (`LensPriceMaster.price`) via a symbol selector and value at brand/product (variant)/coating entry points. Saves expand to per-coating `PriceMapping` rows; sale order costing uses resolved customer price.

### Acceptance

- User chooses % or ₹ and enters a value at product bulk, per-product bulk, and per-coating cells on customer price mapping and discount management.
- Backend persists adjustment type and value; `discountPrice` reflects PERCENTAGE (% off list) or AMOUNT (fixed customer coating price, not rupees off list); legacy rows default to PERCENTAGE.
- `POST calculate-cost` and `apply-discounts` use customer `discountPrice` for mapped coatings.
- Prisma migration adds fields; APIs validate type and value ranges.

### Display (req-048, 2026-12-07)

Discount Management shows a stored ₹ custom price from `discountPrice` when `adjustmentValue` is 0, including a mapping on a non-active lens price for the same lens and coating. Product and variant group editors stay visible and show a shared allocation. Percent group allocation is unchanged.

## PRD-4.31 Financial-year opening and closing cutoff

**Status:** shipped (`req-048`, 2026-12-12).

Ledger reports cut opening and closing at the financial year that contains the selected start date. Every posted transaction stays. `Ledger.openingBalance` stays the original master opening. Each ledger has one `LedgerYearBalance` row per financial year.

Opening for a selected start is that year's stored opening plus posted entries from 1 April through the day before the start. Closing is that opening plus entries from the start through the end. Asset, liability, and equity carry the 31 March closing into the next 1 April. Income and expense open the next year at zero, and that year's profit is added once to the next opening of Retained Earnings (`AC-5002`). A range that crosses 31 March does not add the middle years' stored closings.

Profit and loss stays the sum of entries in the selected dates. With no dates, it uses the current financial year. Invoice outstanding, vendor-bill outstanding, stock, GST, the day book, and the operations dashboard summary are unchanged.

### Acceptance

- A mid-year ledger opening is that year's stored opening plus entries from 1 April through the day before the start. Entries on the start date are in the period.
- After year end, balance-sheet ledgers open at the previous closing. Income and expense open at zero. Profit is added once to the next `AC-5002` opening.
- A range across more than one financial year does not add stored closings for the years in the middle.
- Trial balance, balance sheet, cash and bank, dated summary balances, and bank reconciliation use the same cutoff.
- An opening stored on the ledger and also posted as `OPENING_BALANCE` is counted once.

## PRD-4.32 Financial dashboard month, year, and customer filters

**Status:** shipped (`req-049`, 2026-12-12; `req-050`, 2026-12-13). Extends PRD-4.6, PRD-4.15, PRD-4.16, PRD-4.24, PRD-4.25, and PRD-4.26.

The Financial Dashboard header has one Date field with a fixed width. In that field the user picks a start date and an end date. With no dates chosen it selects the current calendar month, first day through last day, in both the closed field and the start and end pickers, and that default is not written into the query. Customer and Product keep a fixed width. Opening the dashboard selects Day book. The Operations Dashboard also opens on the current calendar month (PRD-4.35). A range the user sets is kept when switching tabs.

The financial-year dropdown sits in the header of the second-row chart, Sales, gross profit, and net profit. It is not on the first-row cards and not on the page header. Opening the dashboard, changing Date, Customer, or Product, and Refresh stay at the top. The page scrolls to cash and bank only when that card is clicked. It opens on the current Indian financial year and drives those three cards and the monthly profit chart. Cost of goods, Operating expenses, and Collection follow the Date month. The position cards and Receivables >90 days stay as of today. Payables pending filters vendor `invoiceDate` with an upper bound only, because that column is required.

Collection — Target vs Actual stays on the current calendar month. The column header and the total footer stay fixed while the customer rows scroll. Target uses the billing credit-day splits as of today, including earlier months: 30 or less includes 30, 60, and 90+; 31–60 includes 60 and 90+; above 60 includes 90+ only. Target is that balance plus receipts in the current month.

Expense breakup follows the date range. It lists expense categories. Expanding a category shows the ledger marked on that category and that ledger’s amount in the range.

Profit and loss, the balance sheet, the trial balance, the ledger, and GST follow the date range. The cash and bank book uses the range end date. Day book uses its own date, default today (PRD-4.41). Each cash and bank row uses that same cutoff and the rows sum to the book tile. The Cash and bank position card stays as of today.

Customer and Product sit on the filter row. Blank means all. They narrow the six first-row cards, Receivables >90 days, Collection still to collect, Receivable outstanding, Collection — Target vs Actual, the ledger, and GST. They do not change Cash and bank, Payables pending, Inventory value, the expense breakup, profit and loss, the balance sheet, the trial balance, the day book, or the Operations summary.

### Acceptance

- Financial Dashboard and Operations Dashboard with no dates are the current calendar month (PRD-4.35). A chosen range survives a tab switch.
- The header Date field is one month control. The year dropdown sits with Sales, Gross profit, and Net profit and changes only those cards and the profit chart.
- Position cards and Receivables >90 days stay as of today.
- The collection table is the current month, with a fixed header and total, and target from credit days plus this month’s receipts.
- Expense categories expand to the marked ledger for the date range.
- Statements and GST follow the date range. The cash and bank book matches the range end date.
- Customer and Product narrow only the commercial sections named above.

## PRD-4.33 Operations dashboard section filters and layout

**Status:** shipped (`req-051`, 2026-12-13). Extends PRD-4.20, PRD-4.21, and PRD-4.26.

The Operation Dashboard keeps From, To, and Refresh in the header. Customer and Product stay on the Financial tab. On this tab the top filter is that From–To range. The Financial Dashboard stays as PRD-4.32.

Section order:

1. First-row KPI cards.
2. Customer analytics and Sales performance, side by side.
3. Sales report.
4. Top product and Top 5 invoices.
5. Stock Report.
6. Powers under minimum and Open purchase orders.
7. Delivery Report.
8. 90-day watchlist.
9. Lab.

### First row

The six cards reload when From or To changes.

- Active customers: distinct customers with a non-cancelled invoice in the range.
- Stock products: the live product count. This card does not change with the range. Stock Report owns the stock figures.
- Pending purchase orders: Draft and Partially received purchase orders whose order date falls in the range.
- RX orders: non-cancelled prescription sale orders whose order date falls in the range.
- Outstanding: unpaid Issued and Partially paid invoices as of the end date.
- Sales: non-cancelled invoice total in the range, with the previous period beside it.

### Sales performance

This section has its own period and does not use From–To. Daily, Weekly, and Monthly stay. The header adds year and month dropdowns.

- Daily and Weekly show a calendar year and a month. The chart is that month: one point per day, or one point per Monday–Sunday week that overlaps the month.
- Monthly shows a financial year only, 1 April through 31 March. The chart is the twelve months of that year, April through March.
- Opening the page selects the current calendar month for Daily and Weekly, and the current financial year for Monthly.
- The total beside the title and the summary tiles under the chart use that same selection. Daily and Weekly compare the selected month with the previous month. Monthly compares the selected financial year with the previous financial year.
- Download stays on this header.

### Customer analytics

Overdue, collection, new versus returning, and the customer ranking use From–To. The sales-performance year and month do not change this section.

### Sales report

Sales report is the row under customer analytics and sales performance. Its metrics are KPI cards in the same style as the first row. The header has the title Sales report, a download icon, and View more. The cards are Sales on the end date, Sales, Orders, Average order value, and Cancelled orders. They use From–To. View more opens sale orders.

### Top product and top 5 invoices

Both lists rank non-cancelled invoices in From–To. They cover the whole range.

### Stock Report

The stock KPI cards sit under a header titled Stock Report, with a download icon. The counts stay the live inventory snapshot: products, units, low, out of stock, and over stock.

### Current date

These sections use today. Changing From or To does not change them.

- Powers under minimum: current quantity against the minimum.
- Open purchase orders: Draft and Partially received orders that are open today. Expected this week is Monday through Sunday of the current week.
- Delivery Report: a header titled Delivery Report and a download icon. Due today means the delivery date is today. Overdue means the delivery date is before today. Urgent stays open orders marked urgent.
- 90-day watchlist: open bills whose due date is more than 90 days before today. Days past due are counted from today.

### Lab

Lab counts are orders in each step whose order date falls in From–To.

### Acceptance

- From or To changes the first row, customer analytics, the sales report, top product, top 5 invoices, and lab.
- From or To does not change sales performance, stock counts, powers under minimum, open purchase orders, delivery, or the 90-day watchlist.
- The second row is Customer analytics and Sales performance. Sales report is the next row, as first-row KPI cards, with title, download, and View more.
- Daily and Weekly offer a calendar year and a month. Monthly offers a financial year and plots April through March.
- Stock Report and Delivery Report show those titles and a download icon.
- Powers under minimum, open purchase orders, delivery, and the 90-day watchlist stay on today. Expected this week is the current week. Delivery due and overdue use today.
- The Financial Dashboard is unchanged.

## PRD-4.34 Operations header date, customer, and product

**Status:** shipped (`req-052`, 2026-12-13). Extends PRD-4.32 and PRD-4.33.

The Operation Dashboard header uses the same filters as the Financial Dashboard: one Date field, Customer, Product, and Refresh. The separate From and To fields leave this header. Customer and Product use the same dropdowns. Blank means all.

Operations and Financial both open on the current calendar month when no dates are chosen (PRD-4.35). A date range, customer, and product the user sets are kept when switching tabs.

Customer and Product narrow the sections that follow the header range: the first row except the live stock-product count, customer analytics, the sales report, top product, top 5 invoices, and lab. A customer limits invoices, sale orders, lab counts, collection, overdue, and the customer ranking to that customer. Pending purchase orders on the first row are those linked to that customer's sale order. A product limits those same figures to that product. Top product and top 5 invoices are ranked inside the selected customer and product.

Sales performance keeps its own year and month. Stock counts, powers under minimum, open purchase orders, delivery, and the 90-day watchlist stay on their current clocks and ignore Customer and Product.

### Acceptance

- The Operation header shows Date, Customer, Product, and Refresh, using the same controls as the Financial header.
- With no dates chosen, Operations and Financial both show the current calendar month (PRD-4.35).
- A chosen date, customer, and product survive a tab switch.
- Customer and Product narrow the first row except the live stock-product count, customer analytics, the sales report, top product, top 5 invoices, and lab.
- Customer and Product do not change sales performance, stock counts, powers under minimum, open purchase orders, delivery, or the 90-day watchlist.
- Blank Customer and blank Product mean all.

## PRD-4.35 Operations date defaults to the current month

**Status:** shipped (`req-053`, 2026-12-13). Extends PRD-4.32 and PRD-4.34.

With no dates chosen, the Operation Dashboard date filter selects the current calendar month, first day through last day, in the date field. That default is not written into the query. This is the same default the Financial Dashboard already uses.

A date range the user sets is still kept when switching tabs. Customer, Product, and Refresh stay as they are. Sales performance keeps its own year and month. Stock counts, powers under minimum, open purchase orders, delivery, and the 90-day watchlist stay on their current clocks.

When the summary is asked for with both dates omitted, it uses that same current calendar month.

### Acceptance

- With no dates chosen, Operations shows the current calendar month, first day through last day, and that default is not written into the query.
- Financial still shows the current calendar month when no dates are chosen.
- A chosen date range survives a tab switch.
- A summary with both dates omitted uses the current calendar month.
- Customer, Product, sales performance, stock, and the today sections stay as they are.

## PRD-4.36 Raise vendor outstanding from awaiting bills

**Status:** shipped (`req-054`, 2026-12-14). Extends PRD-4.4.

Vendor & payments → Awaiting Bills can raise a vendor bill the same way Billing raises a customer invoice from an awaiting order, and the same way Purchase Orders raises a vendor bill.

Each awaiting vendor group and each purchase order in that group has a Raise action. Raise opens the existing Create Vendor Invoice dialog with the vendor locked and those purchase orders preselected (dialog title Raise Vendor Bill). Saving registers the vendor invoice and that amount becomes vendor outstanding.

The Awaiting Bills header Register Bill still opens the dialog with no vendor or purchase orders locked. Vendor Bills Record Payment is unchanged. Purchase Orders Raise Vendor Bill is unchanged.

### Acceptance

- Awaiting Bills shows Raise on each vendor group and on each purchase order row.
- Raise on a purchase order opens Create Vendor Invoice with that vendor locked and that purchase order selected.
- Raise on a vendor group opens Create Vendor Invoice with that vendor locked and every awaiting purchase order in the group selected.
- Saving the bill creates a vendor invoice that shows as outstanding on Vendor Bills, and billed purchase orders leave Awaiting Bills.
- Register Bill on the Awaiting Bills header still opens an unlocked dialog.
- Vendor Bills Record Payment and Purchase Orders Raise Vendor Bill stay as they are.

## PRD-4.37 Spot expenses

**Status:** shipped (`req-055`, 2026-12-16). Expenses page (`/accounts/expenses`).

The Expenses page gains a Spot Expenses action next to Add Expense. The action opens a popup. Saving stores one Spot Expense record and posts both ledger movements in that same save.

Mandatory fields: Amount (greater than zero), Category (an Expense Category), Expense for (any liability posting ledger), and Paid through (a cash or bank account).

Optional fields: Notes, and Attachments. The operator can add more than one attachment and preview each attachment.

On save, for that amount:
1. Debit the Category ledger and credit the Expense for ledger.
2. Debit the Expense for ledger and credit the Paid through ledger.

The posting date is the day the record is saved. Add Expense is unchanged.

### Acceptance

- The Expenses page shows Spot Expenses, and it opens this popup.
- Save is blocked until Amount, Category, Expense for, and Paid through are set, and Amount is greater than zero.
- Notes may be empty. The operator can attach multiple files and preview each one.
- Saving creates one Spot Expense record and posts both movements above for the same amount.
- Attachments saved with the record can be previewed later.
- Add Expense still records an expense the way it does today.

## PRD-4.38 Spot expenses on the Expenses tab

**Status:** shipped (`req-056`, 2026-12-16). Extends shipped PRD-4.37.

Vendor Bills & Expenses, on the Expenses tab, shows Spot Expenses in the page header with Mark Expense and Pay Expense Bill. It opens the same Spot Expenses popup. The standalone Expenses page no longer shows Spot Expenses. Fields, attachments, and both ledger movements stay as in PRD-4.37. Mark Expense, Pay Expense Bill, and Add Expense stay as they are. Other tabs do not show Spot Expenses.

### Acceptance

- On Vendor Bills & Expenses, the Expenses tab header shows Spot Expenses with Mark Expense and Pay Expense Bill.
- Spot Expenses opens the existing popup. Amount, Category, Expense for, Paid through, Notes, and attachments behave as in PRD-4.37, including both ledger movements on save.
- Other tabs do not show Spot Expenses.
- The standalone Expenses page does not show Spot Expenses. Add Expense on that page is unchanged.
- Mark Expense and Pay Expense Bill on the Expenses tab stay as they are.

## PRD-4.39 Spot expenses on Expenses and Payments lists

**Status:** shipped (`req-057`, 2026-12-16). Extends shipped PRD-4.37 and PRD-4.38.

A saved Spot Expense appears on Vendor Bills & Expenses in both lists. The Expenses list shows the Category spent by Expense for. The Payments list shows that Expense for paid by the cash or bank account. The two ledger movements stay as in PRD-4.37. Mark Expense, Pay Expense Bill, and vendor bill payments stay as they are.

The Expenses list already shows Mark Expense rows (Expense for and Category). Spot Expense is a separate record, so it does not appear there. The Payments list shows vendor bill payments only. Pay Expense Bill does not add a row to that Payments list.

### Acceptance

- A saved Spot Expense appears on the Expenses tab with Expense for, Category, the amount, status Paid, and outstanding zero.
- The same Spot Expense appears on the Payments tab as Expense for paid by the Paid through cash or bank account, with the amount and the save date.
- Spot Expenses already saved appear in both lists.
- The two journals stay debit Category and credit Expense for, then debit Expense for and credit Paid through.
- Mark Expense rows, Pay Expense Bill, and vendor bill payment rows stay as they are.

## PRD-4.40 Spot expense read-only view

**Status:** shipped (`req-058`, 2026-12-16). Extends shipped PRD-4.39.

Clicking a Spot Expense row on the Expenses tab opens the Spot Expense form with the saved values, and every field is read-only. Amount, Category, Expense for, Paid through, Notes, and attachments are shown. Attachments can be previewed. The operator cannot change or save the record from this view. Mark Expense rows and the Payments list stay as they are.

### Acceptance

- Clicking a Spot Expense row on the Expenses tab opens the saved form.
- Amount, Category, Expense for, Paid through, Notes, and attachments match the saved record and cannot be edited.
- Attachments can be previewed.
- This view has no save action.
- Mark Expense rows and Payments rows stay as they are.

## PRD-4.41 Financial dashboard day book date

**Status:** shipped (`req-059`, 2026-12-16). Extends shipped PRD-4.25 and PRD-4.32.

The Day book on the Financial Dashboard has its own date filter. The default is today, even when the dashboard range ends on a later day such as month-end. Changing the date loads posted transactions for that calendar day. The Day book tile count is the transaction count for that same date. The dashboard From/To range still drives Profit & loss, Balance sheet, Trial balance, Ledger, Cash and bank, and GST, and does not change the Day book date. Cash and bank still uses the range end. Customer and Product do not filter the day book. The standalone Day Book report still defaults to today.

### Acceptance

- The Day book section shows a date filter that defaults to today.
- Changing that date reloads posted transactions for the selected day.
- The Day book tile count matches the selected day and updates with it.
- Changing the dashboard range does not reset the Day book date.
- The standalone Day Book report still defaults to today.

## PRD-4.42 Expense breakup credit accounts

**Status:** shipped (`req-060`, 2026-12-16). Extends shipped PRD-4.6 and PRD-4.24.

Opening an expense category on the Financial Dashboard lists the accounts credited for that expense in the dashboard date range. Each account appears once with the summed amount. Ten payments of ₹1,000 to the same liability are one line totaling ₹10,000. This applies to every category in the breakup. Zero-amount categories stay hidden, and the list fills the section.

### Acceptance

- Expanding a shown category lists the credit ledgers on posted transactions that debited that category ledger in From/To.
- Those lines are grouped by ledger, not one row per payment.
- Every category in the breakup uses the same grouping.
- Categories with a zero amount stay hidden, and the list fills the section.

## PRD-4.43 Vendor opening outstanding from JSON

**Status:** shipped (`req-061`, 2026-12-23). Extends PRD-4.4.

Vendor outstanding still to pay is loaded the same way as customer opening outstanding: a JSON file and an npm command that can run on the server in the background. The file is filled from the pending list: Vendor, Amount, Month.

Upload reads that JSON and creates one outstanding vendor bill per row that has a vendor and an amount. The bill needs no purchase order and no invoice copy. It posts the liability on the vendor ledger so Record Payment can close it later. The amount is the bill total and tax is zero. A month written as SEP OCT is marked as September, and the bill date is the last day of September 2026. A single month uses the last day of that month in 2026. A blank month uses the cutover date. A row with no amount is skipped. A second upload of the same row does not create a second bill.

A separate npm command clears only the vendor outstanding bills created by that upload and reverses their ledger posting, so a corrected file can be uploaded again. Customer opening outstanding and ordinary vendor bills are left in place.

### Acceptance

- A JSON file holds the vendor pending rows: Bonzer 455708 September, Parekh Opticals 76020 October, Sri Jain Optics & Daughters 40298.31 September, Sri Jain Optics & Daughters 7875 November, GKB Vision PVT Ltd 239358 with a blank month. Matha ji has no amount and is not loaded.
- An npm upload command reads that JSON and can be run on the server the same way as customer opening outstanding.
- Upload creates an outstanding vendor bill for each row with an amount, with no purchase order and no invoice copy, and the vendor ledger shows the liability.
- Record Payment can allocate against those bills.
- Two rows for Sri Jain Optics & Daughters create two bills.
- A second upload of the same file does not duplicate a bill.
- An npm clear command removes only those uploaded vendor outstanding bills and reverses their ledger posting.
- Customer opening outstanding, Register Bill, Raise from a purchase order, and Record Payment stay as they are.

## PRD-4.44 Vendor master Other Vendor flag and PO Lens-supplier filter

**Status:** shipped (`req-062`, 2026-12-24). Extends vendor master and purchase-order vendor selection.

Vendor Master gets an **Other Vendor** option. It is checked by default on create, and existing vendors without the flag are treated as Other Vendor until someone unchecks them. Unchecking Other Vendor saves the vendor as a Lens Supplier. Checking it again saves the vendor as an Other Vendor.

Purchase Order vendor selection lists only Lens Suppliers: vendors whose Other Vendor flag is unchecked. Other Vendors stay in Vendor Master and on other screens that already list vendors, but they do not appear in the PO vendor picker.

### Acceptance

- Vendor Master create and edit include an Other Vendor option.
- Other Vendor is selected/checked by default when creating a vendor.
- Existing vendors without the flag are treated as Other Vendor (checked) until explicitly unchecked.
- Unchecking Other Vendor saves the vendor as a Lens Supplier.
- Re-checking Other Vendor saves the vendor as an Other Vendor again.
- PO vendor selection shows only vendors with Other Vendor unchecked.
- Vendors with Other Vendor checked do not appear in the PO vendor picker.

## PRD-4.45 Spot expense create shortcut; view and edit via Expense and Payment

**Status:** shipped (`req-063`, 2026-12-24; dialog restore `req-064`, 2026-12-25). Extends shipped PRD-4.37, PRD-4.38, PRD-4.39, and PRD-4.40.

Spot Expenses is a create-only shortcut for mark-then-pay. The create form is two columns: Mark expense fields (Expense for, Category, Amount, Bill date, Due date, Description, Reference No., Notes) and Pay expense fields (Total Payment Amount locked to Amount, Payment Date, Payment Method, Payment Account, Reference No., Notes). Attachments stay optional. Save writes one Spot Expense, a PAID Expense, and a payment voucher, all numbered `SPE-YYYY-NNNN`, and posts the two `SPOT_EXPENSE` journals. Existing `SPX-` records keep their numbers. Viewing or editing a Spot Expense opens the Expense form and the Payment form for that pair. The Spot Expenses create screen is not used for view or edit. Mark Expense, Pay Expense Bill, and Add Expense stay as they are.

### Acceptance

- Spot Expenses on the Expenses tab opens a create-only two-column Mark and Pay form.
- Save is blocked until the required Mark and Pay fields are set and Amount is greater than zero.
- A new save numbers the Spot Expense, Expense, and payment voucher `SPE-YYYY-NNNN`.
- The saved Spot Expense appears on the Expenses list as Paid with outstanding zero, and on the Payments list. The linked Expense is not a second Expenses-list row.
- Clicking a Spot Expense on Expenses or Payments opens one modal with the Expense form and the Payment form, not the Spot Expenses create screen. Close or Escape dismisses both forms.
- Mark Expense still uses `EXP-`, Pay Expense Bill still uses `IEPV-`, and Add Expense is unchanged.

## PRD-4.46 Shared Spot reference and notes; tab-specific expense and payment edit

**Status:** shipped (`req-065`, 2026-12-25). Extends shipped PRD-4.5, PRD-4.38, PRD-4.40, and PRD-4.45.

Spot Expenses create uses one Reference No. and one Notes field. Save writes those values onto both the Expense and the Payment. After save, clicking a Spot expense or a marked expense on the Expenses tab opens the Mark Expense form. Clicking a Spot payment or an expense payment on the Payments tab opens the Payment form. View is read-only. Edit saves the document and reverse-and-reposts the connected ledger transactions. PO / vendor-bill expenses and vendor-bill payments do not get this expense Edit.

### Acceptance

- Spot Expenses create form has one Reference No. and one Notes field; save writes those values to both the Expense and the Payment.
- Clicking a Spot expense or another marked expense on the Expenses tab opens the Mark Expense form, not the Spot create form and not both forms together.
- Clicking a Spot expense payment or another expense payment on the Payments tab opens the Payment form.
- A marked expense on the Expenses tab can be edited, and save updates the ledger transactions connected to that expense.
- An expense payment on the Payments tab can be edited, and save updates the ledger transactions connected to that payment.
- PO / vendor-bill expenses do not get this expense Edit action.

## PRD-4.47 Paid expense amount confirm and payment popup from the expense form

**Status:** shipped (`req-066`, 2026-12-25). Extends shipped PRD-4.5, PRD-4.45, and PRD-4.46.

When a paid, partially paid, or Spot expense is edited and Amount changes, save asks the user to confirm. Cancel writes neither the payment nor the expense. After confirm, the linked payment is updated first, then the expense. The expense form has a Payment action that opens the payment popup for that same Spot or latest linked IEPV, so payment and expense can be updated without switching to the Payments tab. Unpaid marked expenses still save an amount change with no confirm. Vendor Bills and vendor-bill payments stay unchanged.

### Acceptance

- Editing a paid or partially paid expense and changing the amount asks the user to confirm before save.
- After the user confirms, the linked payment is updated first, then the expense is saved.
- If the user cancels the confirmation, neither the payment nor the expense is changed.
- The expense form has an action that opens the payment popup for that same expense.
- From that payment popup the user can update the payment, then continue editing the expense, without switching to the Payments tab.
- Vendor Bills and vendor-bill payments stay unchanged.

## Shipped index (legacy)

See `docs/planning-archive/Project_docs.md` and `docs/planning-archive/features/` for historical feature files. Do not treat archive as live contract.

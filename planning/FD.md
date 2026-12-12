---
v: 1
sections:
  - {id: FD-1.1, title: "Primary operator journey", line: 16, end: 18}
  - {id: FD-2.1, title: "Billing and invoicing operator flow", line: 20, end: 30}
  - {id: FD-2.2, title: "Income and loans operator flow", line: 32, end: 40}
  - {id: FD-2.3, title: "Customer 360 operator flow", line: 42, end: 48}
  - {id: FD-2.4, title: "Finance dashboard operator flow", line: 50, end: 59}
  - {id: FD-2.5, title: "Inventory Audit and dashboard operator flow", line: 61, end: 69}
  - {id: FD-2.6, title: "Operations home operator flow", line: 71, end: 80}
  - {id: FD-2.7, title: "Sale order price and edit", line: 82, end: 90}
---

# Flow Document

## FD-1.1 Primary operator journey

Lab ERP path: Sale Order → Production/QC → Dispatch → Billing → Customer Payment → Ledger. Procurement: PO → Inward → Vendor Invoice → Vendor Payment.

## FD-2.1 Billing and invoicing operator flow

1. Open **Billing and invoicing** (Accounting sidebar).
2. Set filters (default current month; optional customer / product).
3. Review KPI cards (billing, outstanding, awaiting, drafted invoice count, target/total/today collection).
4. **Awaiting Invoices:** select delivered unbilled SOs → Create Invoice. Set **Bill Date** (default today); Due Date defaults to bill date + customer credit days. GL posts on Issue using bill date; inventory cost credits AC-1004 when Sale Outward unit cost exists.
5. **Invoices:** Group by + Status filter → select invoices → Record Payment.
6. **Record Payment page:** choose customer → review dues → enter payment (+ optional advance apply) → FIFO allocate → confirm summary → save voucher.
7. **Payments / Credit Notes / Collection** (Customer, Credit days, Target, Actual, Balance to collect; Target = Balance + Actual; 30 / 60 / 90+ splits kept by credit days as of min(today, filter end)) **/ Customer Ledger** tabs for history and analysis.

Legacy deep-link `/accounts/customer-payments?...` should redirect or open the merged Record Payment flow.

## FD-2.2 Income and loans operator flow

**Status:** shipped (req-003 update 2026-09-08).

1. Open **Income and loans**.
2. Review total / this-month income and loan cards.
3. Tab Income → Add → From (Capital) / To (Cash or Bank), amount, date, description, reference → save (Dr To / Cr From).
4. Tab Loans → Add → From (Loans) / To (Cash or Bank) → save.
5. Mark Expense (Vendor & payments): set Expense Date (default today, on or before due date) — that date is the GL date. Pay Expense Bill uses payment date vs Expense-for and Bank.

## FD-2.3 Customer 360 operator flow

**Status:** shipped (`req-003`, 2026-08-30).

1. Open **Customer 360** (Accounting sidebar → `/accounts/customer-360`).
2. Select customer.
3. Review Section 1 two-column details (identity left, financial right, billing cycle = credit days); click Section 2 KPI cards to load inline 5-row lists below. Collection target is unpaid in the 30 / 60 / 90+ splits kept by the customer's credit days (as of today; no month-start cutoff); Collection actual is this month's receipts. Review the spec-grouped top lens chart (Section 3); scroll to Section 4 tabs for invoices/payments/CN/ledger. Use **Export Excel** on the active Documents & ledger tab for the currently loaded rows.

## FD-2.4 Finance dashboard operator flow

**Status:** shipped (`req-006`, 2026-08-31; PRD-4.15 collection + reports, 2026-09-14).

1. Open **Dashboard**, then **Financial Dashboard** (or open `/accounts/finance-dashboard`). Accounting has no separate Finance Dashboard item. From, To, and Refresh are on the tab row. The default range is the current financial year, 1 April through 31 March.
2. Review the profit cards (Sales, Cost of goods, Gross profit, Operating expenses, Net profit, Collection) for that range, and the position cards (Cash and bank, Collection still to collect, Receivable outstanding, Payables pending, Inventory value) as of the end date. Click **Cash & Bank** to scroll to Reports Cash & Bank (`#cash-bank`). Inventory Value should match Inventory Stock Summary total value (spec qty × cost).
3. Scan the financial-year Sales, Gross profit, and Net profit chart and the receivables >90d risk table; drill to Customer 360 or invoice from risk rows. Download a PNG of a chart block or Excel of a list.
4. Review month expense breakup and **Collection — Target vs Actual** (Customer, Credit days, Target, Actual, Balance to collect) through the as-of day (30 / 60 / 90+ splits kept by credit days). Target = Balance + Actual. The collectionTarget KPI sums Balance.
5. Reports opens Profit & loss for the selected range. Switch to Balance sheet or Trial balance in the same section (as of the end date). Ledger opening and closing use the financial year that contains the start date. Group totals show first; open a group for its lines. Download a PNG or Excel from the statement. Under it, open Day book, Ledger, Cash & bank, or GST. Day book is the end date. Cash & bank from the position card still scrolls here.
6. Bookmarks to `/accounts/reports` and `/accounts/bank-accounts` redirect to Finance Dashboard (Cash & Bank hash for the latter). Sidebar has no Bank Accounts item.

## FD-2.5 Inventory Audit and dashboard operator flow

**Status:** shipped (`req-013`, 2026-08-31; PRD-4.14 tray transfer + cycle count, 2026-09-14; PRD-4.18 out-stock product filter, 2026-11-25; PRD-4.19 RX top/low by product, 2026-11-25).

1. Open **Inventory** → select **RX Godown** or **STOCK Godown** (left switcher).
2. **Dashboard tab:** review five KPI cards (Total Products, Total Stock, Total Value, this-month Inward/Outward qty as `inward / outward`, this-month value as `₹in / ₹out`) and the **cycle count** card (completion, accuracy, matched/variance/pending recount). Click the cycle-count card to open Audit `#cycle-count`. Use the High/Low/Out pie and sorted progress bars; click a bar for the spec popup. On Low or Out of Stock, select a product (all specs) and Raise PO (bulk grid qty = min). On Out stock, a product dropdown stays at the top of the scrolling spec list and filters to one out-of-stock product or All products. Review inward/outward trend (7/15/30/60/90 days). Top/Low 10 (30/60/90): RX Godown ranks and shows products only (name and product code, units summed across specs); STOCK Godown still shows product plus SPH/CYL/ADD. Click Inward vs SO Queue bars or donut to open Inward Queue or SO Request Queue (no FIFO popup). Stock Summary sits in the 40% column (Products, Locations, Trays, Stock units, Total value).
3. **Audit tab:** **Tray Transfer** — pick source tray, destination tray (same godown, different trays), item, qty; submit writes TRANSFER ledger rows. **Cycle Count** — start/continue a session, pick rack/tray, enter physical qty vs book, recount or accept variance, post when counted trays have no pending recount/uncounted lines. Also configure spec thresholds (product, SPH/CYL/ADD range + step, generate grid, save). Use **Manual Add Stock** for single-spec inward or **Initialize Stock** for bulk grid inward. For **Progressive** products, Initialize Stock lists each power twice (Eye=R, Eye=L) with its own bin / qty / price; **Copy R → L** fills unallocated L rows from R. Stock Summary shows an **Eye** column for Progressive so R and L stay separate. The Out of Stock list has the same product dropdown above its scrolling specs; Low Stock and Over Stock do not.
4. After inward or threshold changes, return to Dashboard to verify alert counts and drill-down lists.
5. **Unit-cost movements (req-001):** Transactions tab — Sale/Return/Damage/Transfer consume OPEN inward/transfer sources (qty N splits to N tagged rows). Adjustment is not offered. PO inward stays unpriced until the vendor bill is registered.

## FD-2.6 Operations home

**Status:** shipped (`req-037`, 2026-11-30).

1. Open **Dashboard** (`/dashboard`). The header title is Operation Dashboard, with the description under it. The Financial Dashboard tab is on the next row, with From, To, and Refresh on the right of that row. The range defaults to the current financial year. Refresh reloads this summary and does not change the dates.
2. Each summary card has its own color and a visible link to the screen that owns that figure.
3. Changing the range reloads sales, orders, collections, invoices, and lab counts for that range. Outstanding and the 90-day watchlist use the end date.
4. Lab counts open their queues: Draft, PO raised, and Dispatched open Sale Orders on that status; Pre-QC, Fitting, Post-QC, and Dispatch ready open those operator screens.
5. Shortcuts create a sale order or customer, or open invoices, purchase orders, and inventory.
6. Download a PNG of a number or chart block, or Excel of a list. The page still shows the short lists. Excel uses the full filtered set for that as-of date.

## FD-2.7 Sale order price and edit

**Status:** shipped (`req-044`, 2026-12-03).

1. Open Add Sale Order, or edit a Draft order.
2. Fill customer, order date, customer ref, type, category, lens, material, and coating. Select an eye and enter spherical and cylindrical, plus axis when the cylinder requires it. Select a fitting type, or check Free Fitting to leave the fitting type empty. Only Lens does not replace that choice.
3. Calculate Price stays disabled until those fields are present. With Free Fitting and no fitting type, a qualifying lens discount or offer still shows and the fitting price is 0. A selected fitting adds fitting charges.
4. Edit opens the order fields. Customer stays locked.
5. Create or save calculates the price first. The order is stored only after that calculation succeeds.

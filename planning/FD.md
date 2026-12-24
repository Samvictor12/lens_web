---
v: 1
sections:
  - {id: FD-1.1, title: "Primary operator journey", line: 17, end: 19}
  - {id: FD-2.1, title: "Billing and invoicing operator flow", line: 21, end: 32}
  - {id: FD-2.2, title: "Income and loans operator flow", line: 33, end: 41}
  - {id: FD-2.3, title: "Customer 360 operator flow", line: 43, end: 49}
  - {id: FD-2.4, title: "Finance dashboard operator flow", line: 51, end: 61}
  - {id: FD-2.5, title: "Inventory Audit and dashboard operator flow", line: 62, end: 70}
  - {id: FD-2.6, title: "Operations home operator flow", line: 72, end: 82}
  - {id: FD-2.7, title: "Sale order price and edit", line: 83, end: 91}
  - {id: FD-2.8, title: "Spot expenses", line: 93, end: 104}
---

# Flow Document

## FD-1.1 Primary operator journey

Lab ERP path: Sale Order → Production/QC → Dispatch → Billing → Customer Payment → Ledger. Procurement: PO → Inward → Vendor Invoice → Vendor Payment. Vendor Master **Other Vendor** is checked by default; uncheck to mark a Lens Supplier. PO and Raise PO vendor pickers list only Lens Suppliers.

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

**Status:** shipped (`req-006`, 2026-08-31; PRD-4.32 filters, 2026-12-12; PRD-4.41 day book date, 2026-12-16; PRD-4.42 expense credits, 2026-12-16).

1. Open **Financial Dashboard**. The header has one fixed-width Date field that picks a start date and an end date. With no dates chosen it selects the first and last day of the current month. Customer and Product keep a fixed width. The books section opens on Day book. The year dropdown sits in the header of the Sales, gross profit, and net profit chart. Load, filters, and Refresh stay at the top. The Cash and bank card is what scrolls to the books. A month the user sets is kept when switching to Operations. Operations also defaults to the current month.
2. Sales, Gross profit, Net profit, and the profit chart follow the year dropdown. Cost of goods, Operating expenses, and Collection follow the Date month. Position cards and Receivables >90 days stay as of today. Customer and Product narrow the first-row cards, Receivables >90 days, Collection still to collect, Receivable outstanding, the collection table, the ledger, and GST.
3. Collection — Target vs Actual is the current month. Its header and total stay fixed while the rows scroll. Target uses credit-day splits as of today (30 or less: all; 31–60: 60 and 90+; above 60: 90+ only) plus this month’s receipts.
4. Expense breakup lists expense categories for From/To. Open a category to see each account credited for that expense in the range, once per account with the summed amount (PRD-4.42). Customer and Product do not change it.
5. Profit and loss, balance sheet, trial balance, ledger, and GST follow From/To. The cash and bank book uses the To date. Day book uses its own date, default today (PRD-4.41). Opened cash and bank rows use that cutoff and sum to the book tile. The Cash and bank position card stays as of today.
6. Bookmarks to `/accounts/reports` and `/accounts/bank-accounts` redirect to Finance Dashboard (Cash & Bank hash for the latter). Sidebar has no Bank Accounts item.

## FD-2.5 Inventory Audit and dashboard operator flow

**Status:** shipped (`req-013`, 2026-08-31; PRD-4.14 tray transfer + cycle count, 2026-09-14; PRD-4.18 out-stock product filter, 2026-11-25; PRD-4.19 RX top/low by product, 2026-11-25).

1. Open **Inventory** → select **RX Godown** or **STOCK Godown** (left switcher).
2. **Dashboard tab:** review five KPI cards (Total Products, Total Stock, Total Value, this-month Inward/Outward qty as `inward / outward`, this-month value as `₹in / ₹out`) and the **cycle count** card (completion, accuracy, matched/variance/pending recount). Click the cycle-count card to open Audit `#cycle-count`. Use the High/Low/Out pie and sorted progress bars; click a bar for the spec popup. On Low or Out of Stock, select a product (all specs) and Raise PO (bulk grid qty = min). On Out stock, a product dropdown stays at the top of the scrolling spec list and filters to one out-of-stock product or All products. Review inward/outward trend (7/15/30/60/90 days). Top/Low 10 (30/60/90): RX Godown ranks and shows products only (name and product code, units summed across specs); STOCK Godown still shows product plus SPH/CYL/ADD. Click Inward vs SO Queue bars or donut to open Inward Queue or SO Request Queue (no FIFO popup). Stock Summary sits in the 40% column (Products, Locations, Trays, Stock units, Total value).
3. **Audit tab:** **Tray Transfer** — pick source tray, destination tray (same godown, different trays), item, qty; submit writes TRANSFER ledger rows. **Cycle Count** — start/continue a session, pick rack/tray, enter physical qty vs book, recount or accept variance, post when counted trays have no pending recount/uncounted lines. Also configure spec thresholds (product, SPH/CYL/ADD range + step, generate grid, save). Use **Manual Add Stock** for single-spec inward or **Initialize Stock** for bulk grid inward. For **Progressive** products, Initialize Stock lists each power twice (Eye=R, Eye=L) with its own bin / qty / price; **Copy R → L** fills unallocated L rows from R. Stock Summary shows an **Eye** column for Progressive so R and L stay separate. The Out of Stock list has the same product dropdown above its scrolling specs; Low Stock and Over Stock do not.
4. After inward or threshold changes, return to Dashboard to verify alert counts and drill-down lists.
5. **Unit-cost movements (req-001):** Transactions tab — Sale/Return/Damage/Transfer consume OPEN inward/transfer sources (qty N splits to N tagged rows). Adjustment is not offered. PO inward stays unpriced until the vendor bill is registered.

## FD-2.6 Operations home

**Status:** shipped (`req-037`, 2026-11-30; `req-051`, `req-052`, 2026-12-13).

1. Open **Dashboard** (`/dashboard`). The header title is Operation Dashboard, with the description under it. The Financial Dashboard tab is on the next row, with Date, Customer, Product, and Refresh on the right of that row. Date is one field. The range defaults to the current calendar month and is not written into the query until a date is chosen. Blank Customer and Product mean all. A chosen date, customer, and product stay when switching to Financial. Refresh reloads this summary and does not change those values.
2. Each summary card has its own color and a visible link to the screen that owns that figure.
3. Changing the date, customer, or product reloads the first row except the live stock-product count, plus customer analytics, the sales report, top product, top 5 invoices, and lab. Sales performance uses its own year and month: daily and weekly are a calendar month, and monthly is the financial year April through March. Powers under minimum, open purchase orders, delivery, and the 90-day watchlist stay on today. The second row is Customer analytics then Sales performance. Sales report is the next row of KPI cards. Stock Report and Delivery Report have those titles and a download.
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

## FD-2.8 Spot expenses

**Status:** shipped (`req-055`, 2026-12-16; header `req-056`; lists `req-057`; view `req-058`; create shortcut `req-063`, 2026-12-24; dialog restore `req-064`, 2026-12-25; shared reference and tab edit `req-065`, 2026-12-25; paid amount confirm and payment popup `req-066`, 2026-12-25).

1. Open Vendor Bills & Expenses and select the Expenses tab.
2. Spot Expenses in that tab header opens the create-only form, with Mark Expense and Pay Expense Bill. Other tabs do not show it.
3. The form is two columns. Mark: Expense for, Category, Amount, Bill date, Due date, Description. Pay: Total Payment Amount locked to Amount, Payment Date, Payment Method, Payment Account. One Reference No. and one Notes apply to both records. Attachments are optional.
4. Save stores a Spot Expense, a PAID Expense, and a payment voucher numbered `SPE-YYYY-NNNN`, copies the shared Reference No. and Notes onto both sides, and posts both journals.
5. Add Expense still records a normal expense. Mark Expense and Pay Expense Bill stay as they are.
6. The Expenses list shows that Category spent by Expense for (Paid, outstanding zero). The Payments list shows that Expense for paid by the cash or bank account, and also lists IEPV expense payments.
7. Click a Spot Expense or a marked expense on the Expenses tab to open the Mark Expense form. Click a Spot payment or an IEPV payment on the Payments tab to open the Payment form. View is read-only. Edit saves that document and updates the connected ledger transactions. The Spot Expenses create form is not used for view or edit. Vendor Bills and vendor-bill payments have no expense Edit.
8. Editing a paid, partially paid, or Spot expense and changing Amount asks for confirm. Cancel leaves payment and expense unchanged. Confirm updates the linked payment first, then the expense. Payment on the expense form opens that same payment popup without leaving the Expenses tab, then returns to the expense form.

# Lens Web — Application workflow

How every screen connects, from login through a sale order’s life into inventory, fitting, dispatch, billing, and the books.

This file describes the **running application** (`src/App.jsx` routes, sidebar, and `src/backend/constants/saleOrderStatus.js`). Older notes such as `TASK_SO_WORKFLOW.md` still say `PRODUCTION_READY` / `IN_PRODUCTION`. The live statuses are **`FITTING_READY` / `IN_FITTING`**, and dispatch now has an extra step, **`READY_FOR_PICKUP`**.

Related docs (deeper than this map):

| Doc | What it covers |
|---|---|
| `TASK_SO_WORKFLOW.md` | Original sale-order phase plan (status names are partly outdated) |
| `FINANCIAL_ACCOUNTING_GUIDE.md` | Double-entry ledgers, transaction types, seed accounts |
| `PRINT_FEATURE_GUIDE.md` | Print jobs from the web app |
| `print_service/README.md` | Local Windows print service on port 9333 |
| `src/pages/Inventory/README.md` | Inventory module layout (some URLs there are the old ones) |
| `src/copilotdocs/codebase-documentation.md` | Early architecture notes; several sections still describe dummy data |
| `planning/knowledge_base/index.md` | Feature-level decisions (billing, finance dashboard, customer 360, dispatch cards) |

---

## 1. What the system is

Lens is an optical-lab operations and accounts app.

| Layer | Role |
|---|---|
| React + Vite (`src/`) | Screens, sidebar, forms |
| Express + Prisma (`src/backend/`, `prisma/`) | APIs under `/api/...`, PostgreSQL |
| Local print service (`print_service/`) | Job cards, barcode labels, DC customer cards on `localhost:9333` |

A logged-in user works inside `AppLayout` (sidebar + header). Permissions come from the user’s role (`RolePermissionsContext`). A menu item appears only when that role has the matching screen key. `/` sends the user to the first screen they are allowed to open (`src/constants/homeRoutes.js`). If they have none, they land on `/no-access`.

Public routes (no staff login):

- `/login`
- `/portal/:token` and `/portal/:token/dashboard` — customer portal shell. The dashboard still uses **sample orders, dispatches, and invoices**, not live API data.

---

## 2. How a person moves through the app

```mermaid
flowchart TD
  Login["/login"] --> Home["/  HomeRedirect"]
  Home --> Dash["/dashboard"]
  Home --> FirstAllowed["First permitted screen"]
  Home --> NoAccess["/no-access"]

  Sidebar["Sidebar"] --> Ops["Operations"]
  Sidebar --> Acct["Accounting"]
  Sidebar --> Masters["Masters"]
  Sidebar --> Settings["Settings modal"]

  Ops --> SO["Sale Orders"]
  Ops --> PO["Purchase Orders"]
  Ops --> Inv["Inventory STOCK or RX"]
  Ops --> Live["Live Tracking"]
  Ops --> Pre["Pre-QC"]
  Ops --> Fit["Fitting"]
  Ops --> Post["Post-QC"]
  Ops --> Disp["Dispatch"]
  Ops --> Win["Dispatch Window"]

  Acct --> Fin["Finance Dashboard"]
  Acct --> C360["Customer 360"]
  Acct --> Bill["Billing and invoicing"]
  Acct --> Vend["Vendor Bill and Expenses"]
  Acct --> Inc["Income and loans"]
  Acct --> CoA["Chart of Accounts"]
  Acct --> Bank["Bank Reconciliation"]

  Settings --> Profile["Profile / Credentials"]
  Settings --> Company["Company + GST"]
  Settings --> Print["Print Service"]
```

Logout is in the sidebar and the header. Both return to `/login` and clear the session. An expired session is sent to `/login` by `SessionExpiryHandler`.

Settings is a modal, not a route. Tabs: **Profile**, **Login Credentials**, and (admin only) **Company Details** and **Print Service**.

---

## 3. Screen map

Every path below is registered in `src/App.jsx`. List screens use the same pattern: list → `/:mode` (`add`) → `/:mode/:id` (`view` or `edit`).

### Operations

| Screen | Route | What it does | Hands work to |
|---|---|---|---|
| Dashboard | `/dashboard` | Today’s sales and top product from `/api/dashboard`. Outstanding, low stock, and pending POs on this page still use sample figures. | Nowhere; it is a snapshot. |
| Sale Orders | `/sales/orders` | Order list. **New** opens `/sales/orders/add` (new window on desktop, same window on tablet). Row opens `/sales/orders/view/:id`. | Inventory SO Request Query, Purchase Orders, later Pre-QC. |
| Sale order form | `/sales/orders/:mode` and `/:mode/:id` | Create, view, edit. RX orders also use `/sales/orders/dif/:mode`. View shows the status bar, raise-PO, and confirm-reset. Child orders link to their own view. | Back to the list, or to a new order’s view. |
| Purchase Orders | `/masters/purchase-orders` | Tabs: **Purchase Orders List**, **Vendor Bill**. | Receive, inward, vendor bills. |
| PO form | `/masters/purchase-orders/:mode` and `/:id` | Create / view / edit a PO. View can open receive. | Receive screen. |
| PO receive | `/masters/purchase-orders/receive/:id` and `.../edit/:receiptId` | Record goods received (partial or full). | Inward-to-inventory. |
| PO inward | `/masters/purchase-orders/receive/:id/inward/:receiptId` | Post received qty into a godown. Same screen also lives under inventory: `/inventory/{stock\|rx}/inward/:id/:receiptId`. | Inventory stock. |
| Inventory | `/inventory/stock/...` and `/inventory/rx/...` | Two godowns, same tabs. See section 5. | Pre-QC (issue), PO (raise), audit, transactions. |
| Live Tracking | `/live-tracking` | Kanban of orders sitting in Pre-QC, Fitting, Post-QC, and Ready for Dispatch. Opens the fitting or QC detail sheet. WebSocket refresh. | Operator detail, read-only. |
| Pre-QC | `/pre-qc/operator` then `/:id` | Queue of `PRE_QC`. Pass, reject to inventory, or scrap. | Fitting, or back to Sale Orders as a reset. |
| Fitting | `/fitting/operator` then `/:id` | Queue of `FITTING_READY`, `IN_FITTING`, `ON_HOLD`. | Post-QC. |
| Post-QC | `/quality/operator` then `/:id` | Queue of `AWAITING_QUALITY`. Pass, reject, or scrap. | Dispatch, or back to Sale Orders as a reset. |
| Dispatch | `/dispatch` | Tabs: **Ready for Dispatch**, **Dispatch List**. Prints labels and customer cards. | Dispatch Window, then Billing. |
| Dispatch Window | `/dispatch/window` | Field view grouped by customer. Tabs: **Pickup**, **Delivery**. Signature capture. | Marks dispatch delivered, which moves the sale order toward billing. |

`/production/operator` redirects to the fitting operator routes.

### Accounting

| Screen | Route | Tabs / contents | Connected from |
|---|---|---|---|
| Finance Dashboard | `/accounts/finance-dashboard` | KPIs, FY trend, receivables risk, expense breakup, collection by customer, then report tabs: Trial Balance, Balance Sheet, Profit & Loss, Day Book, General Ledger, Cash & Bank, GST Report. `?tab=cash-bank` scrolls to cash and bank. | Sidebar. Receivable rows open Customer 360 or an invoice. `/accounts/reports` and `/accounts/bank-accounts` redirect here. |
| GST Reports | `/accounts/gst-reports` | Monthly Sales Report, GST Collection Report. Back button returns to Finance Dashboard. | Finance Dashboard GST area. |
| Customer 360 | `/accounts/customer-360?customerId=` | Picker, metrics, cards, charts. Detail tabs: Outstanding invoices, Payments, Credit notes, Customer ledger. | Finance Dashboard collection and risk tables. |
| Billing and invoicing | `/accounts/billing-and-invoicing` | Awaiting, Invoices, Payments, Credit Notes, Collection, Customer Ledger. | Dispatch (delivered orders appear in Awaiting). |
| Record customer payment | `/accounts/billing-and-invoicing/record-payment` | Payment entry, then returns to billing with the same query string. | Billing header action. |
| Vendor Bill & Expenses | `/accounts/vendor-payments` | Awaiting Bills, Vendor Bills, Expenses, Payments, Debit Notes, Target, Ledger. | Purchase order receipts. |
| Record vendor payment | `/accounts/vendor-payments/record-payment` | Same pattern as customer payment. | Vendor payments header. |
| Income and loans | `/accounts/income` | Tabs: income vs loans. Posts to cash/bank and capital or loan ledgers. | Income Categories master. |
| Expenses (legacy screen) | `/accounts/expenses` | Still routed. Sidebar entry is commented out; day-to-day expenses live on Vendor Bill & Expenses → Expenses. | Expense Categories master. |
| Chart of Accounts | `/accounts/ledgers` | Account groups and ledgers (ASSET, LIABILITY, EQUITY, INCOME, EXPENSE). | Every posting screen. Links back to Finance Dashboard. |
| Bank Reconciliation | `/accounts/bank-reconciliation` | Pick a bank ledger, mark statement lines reconciled. | Cash & Bank ledgers. |

`/billing` and `/accounts/customer-payments` redirect into Billing and invoicing.

### Masters

Masters do not move an order. They supply the dropdowns and rules the operational screens use.

| Group | Screens | Routes |
|---|---|---|
| Parties | Customers, Vendors, Business Categories | `/sales/customers`, `/masters/vendors`, `/masters/business-categories` |
| Customer prices | Price mapping (global and per customer) | `/masters/price-mapping`, `/sales/customers/:customerId/price-mapping` |
| Money categories | Expense Categories, Income Categories | `/masters/expense-categories`, `/masters/income-categories` |
| People | Departments, Users, Roles | `/masters/departments`, `/masters/users`, `/masters/roles` |
| Shop-floor checks | Check Sheets | `/masters/check-sheets` |
| Lens catalog | Index, Diameter, Category, Material, Coating, Tinting, Fitting, Brand, Type, Product, Offers | `/masters/lens-index`, `lens-dia`, `lens-category`, `lens-material`, `lens-coating`, `lens-tinting`, `lens-fitting`, `lens-brand`, `lens-type`, `lens-product`, `lens-offers` |
| Stores | Locations, Bins (`/masters/tray`), Tray (`/masters/location-tray`) | Locations hold stock; trays sit on a location. |
| System | Logs | `/system/logs` |

Lens Product is the SKU sale orders, purchase orders, and inventory all point at. Price mapping applies that product’s price to a customer. Locations, bins, and trays are where stock is counted and issued.

### Reports and other

| Screen | Route | Notes |
|---|---|---|
| Reports | `/reports` | Cards for Sales, Inventory, Stock Value, Financial Summary. **Stock Value Report** calls the inventory API. The other three are placeholders. Financial statements that are live sit on Finance Dashboard. |
| Not found | `*` | Unknown URL. |

---

## 4. Sale order — the spine of the app

A sale order is either **STOCK** (finished lens from the Stock godown) or **RX** (surfaced / Rx godown). Creating it pulls customer, price mapping, lens product, and check-sheet masters. Saving leaves it in **`DRAFT`**.

From draft the order is visible on **Inventory → SO Request Query** for that godown.

```mermaid
flowchart TD
  Create["Sale Order add / view"] --> Draft["DRAFT"]
  Draft --> Queue["Inventory SO Request Query"]

  Queue -->|Stock available: Issue and Pre-QC| Pre["PRE_QC"]
  Queue -->|No stock: Raise PO| PoRaised["PO_RAISED"]
  Queue -->|Reset states| Draft

  PoRaised -->|Goods in, full RE+LE qty| PoRecv["PO_RECEIVED"]
  PoRaised -->|Cancel with nothing received| PoCan["PO_CANCELLED"]
  PoRecv --> Queue
  PoCan --> Queue
  PoCan --> PoRaised

  Pre -->|Pass| FitReady["FITTING_READY"]
  Pre -->|Reject, lens reusable| PreRej["PRE_QC_REJECTED"]
  Pre -->|Reject, scrap| PreScr["PRE_QC_SCRAPPED"]
  PreRej -->|Sale order confirm reset| Draft
  PreScr -->|Sale order confirm reset| Draft

  FitReady --> InFit["IN_FITTING"]
  FitReady --> Hold["ON_HOLD"]
  InFit --> Hold
  FitReady --> Post["AWAITING_QUALITY"]
  InFit --> Post
  Hold --> Post

  Post -->|Pass| Ready["READY_FOR_DISPATCH"]
  Post -->|Reject, reusable| PostRej["POST_QC_REJECTED"]
  Post -->|Reject, scrap| PostScr["POST_QC_SCRAPPED"]
  PostRej -->|Confirm reset| Draft
  PostScr -->|Confirm reset| Draft

  Ready -->|Pickup run| Pickup["READY_FOR_PICKUP"]
  Ready -->|Direct dispatch| Disp["DISPATCHED"]
  Pickup --> Disp
  Disp --> Del["DELIVERED"]
  Del --> Inv["INVOICED"]
  Inv -->|Paid in full| Done["COMPLETED"]
```

Allowed moves are exactly the table in `ALLOWED_TRANSITIONS` (`src/backend/constants/saleOrderStatus.js`). `COMPLETED` and `CANCELLED` have no next status. Draft can also be cancelled.

Once a purchase order has ever been linked, or the status has left a pure draft, the sale order is locked (`isSoLocked`). Rejected and scrapped orders return to draft only after someone confirms the reset on the sale order.

**Live Tracking** does not change status. It shows the four active columns: Pre-QC, Fitting (`FITTING_READY` + `IN_FITTING` + `ON_HOLD`), Post-QC, Ready for Dispatch. Opening a card loads the same detail component the operator screens use.

Operator lists refresh over the websocket events used by dispatch and sale orders (`SALE_ORDER_UPDATED`, and dispatch’s `DISPATCH_UPDATED`).

### Which screen owns which status

| Status | Label on screen | Where the user acts |
|---|---|---|
| `DRAFT` | Draft | Sale Orders; Inventory SO Request Query |
| `PO_RAISED` | PO Raised | Purchase Orders (receive / cancel) |
| `PO_RECEIVED` | PO Received | Inventory SO Request Query — issue still pending |
| `PO_CANCELLED` | PO Canceled | Sale Orders or queue: raise PO again, return to draft, issue, or cancel |
| `PRE_QC` | Pre-QC | Pre-QC operator |
| `PRE_QC_REJECTED` / `PRE_QC_SCRAPPED` | Return or scrap | Sale Orders — confirm reset → draft |
| `FITTING_READY` / `IN_FITTING` / `ON_HOLD` | Fitting | Fitting operator |
| `AWAITING_QUALITY` | Post-QC | Post-QC operator |
| `POST_QC_REJECTED` / `POST_QC_SCRAPPED` | Return or scrap | Sale Orders — confirm reset → draft |
| `READY_FOR_DISPATCH` | Dispatch Ready | Dispatch → Ready for Dispatch |
| `READY_FOR_PICKUP` | Ready for Pickup | Dispatch Window → Pickup |
| `DISPATCHED` | Dispatched | Dispatch Window → Delivery |
| `DELIVERED` | Delivered | Billing → Awaiting |
| `INVOICED` | Invoice Generated | Billing → Invoices / Payments |
| `COMPLETED` | Completed | Billing, after the invoice is fully paid |
| `CANCELLED` | Cancelled | Terminal |

`STOCK_ISSUED` is written to the status log when inventory issues lenses. It is not a stored order status.

---

## 5. Inventory — two godowns, one screen

`/inventory/stock` and `/inventory/rx` both open `InventoryMain`. The URL picks the godown (`STOCK` or `RX`). Tabs are routes, not local state:

| Tab | URL segment | Job | Leaves to |
|---|---|---|---|
| Dashboard | `/dashboard` | KPIs and charts for that godown | Transactions (inward PO / outward sale filters), Audit cycle count |
| Inward Queue | `/inward` | Receipts waiting to be posted into stock | `/inventory/{godown}/inward/:poId/:receiptId` |
| SO Request Query | `/request-queue` | Draft and returned sale orders for this godown | Issue & Pre-QC, Raise PO, confirm reset |
| Transactions | `/transactions` | Ledger of movements | `/inventory/{godown}/transactions/add` |
| Stock Summary | `/stock` | On-hand by product, location, tray, eye | — |
| Audit | `/audit` | Cycle count | Adjusts stock |

Old URLs (`/inventory/items`, `/inventory/inward`, `/inventory/transactions`, `/inventory/reports`, `/inventory/dashboard`) redirect into the Stock godown. Item add/edit/view still exist at `/inventory/items/add|edit|view`.

**Issue & Pre-QC** (queue, or the stock-pick dialog on the inventory page) hard-reserves FIFO stock and moves the order to `PRE_QC`. If the exact lens is short but an alternate exists, the queue offers an alternate issue. If nothing can be issued, **Raise PO** creates or links a purchase order and sets `PO_RAISED`.

Low-stock alerts on the inventory dashboard can open **Purchase Orders → add**, carrying the short product into the new PO.

Transaction types posted from this module: `INWARD_PO`, `INWARD_DIRECT`, `OUTWARD_SALE`, `OUTWARD_RETURN`, `TRANSFER`, `ADJUSTMENT`, `DAMAGE`.

---

## 6. Purchase order → stock → vendor bill

```mermaid
flowchart LR
  SO["Sale order Raise PO"] --> POList["Purchase Orders list"]
  Alert["Inventory low-stock alert"] --> POAdd["PO add"]
  POAdd --> POList
  POList --> POView["PO view"]
  POView --> Recv["Receive"]
  Recv --> Inward["Inward to STOCK or RX"]
  Inward --> Stock["Stock Summary"]
  Inward --> Queue["SO Request Query can Issue"]
  Recv --> VB["PO screen Vendor Bill tab"]
  VB --> Await["Vendor payments Awaiting Bills"]
  Await --> Bills["Vendor Bills"]
  Bills --> Pay["Record vendor payment"]
  Bills --> Exp["Indirect expenses"]
  Bills --> DN["Debit notes"]
```

Receive allows a partial receipt. The sale order stays `PO_RAISED` until both eyes’ quantities are fully received, then becomes `PO_RECEIVED` and returns to the SO Request Query with the badge “PO received — issue pending”. Cancelling a PO that has received nothing sets `PO_CANCELLED`.

The purchase-order **Vendor Bill** tab and **Vendor Bill & Expenses → Awaiting Bills** are the accounts side of the same receipts. Recording a vendor bill accrues the creditor. Paying it posts cash or bank against that bill. Indirect expenses and debit notes post on the same hub. **Target** is the payment-target view. **Ledger** is the vendor statement.

---

## 7. Dispatch → invoice → cash

```mermaid
flowchart LR
  Ready["Dispatch: Ready for Dispatch"] --> Create["Create dispatch"]
  Create --> List["Dispatch List"]
  Create --> WinP["Dispatch Window: Pickup"]
  WinP --> WinD["Dispatch Window: Delivery + signature"]
  WinD --> Await["Billing: Awaiting"]
  Await --> Inv["Invoice issued → INVOICED"]
  Inv --> Pay["Record payment"]
  Pay --> Done["Invoice fully paid → COMPLETED"]
  Inv --> CN["Credit notes"]
  Inv --> C360["Customer 360"]
  Pay --> Coll["Collection tab"]
  Pay --> Led["Customer ledger"]
  Coll --> Fin["Finance Dashboard"]
```

**Dispatch** (`/dispatch`)

- **Ready for Dispatch** — orders in `READY_FOR_DISPATCH`. Creating a dispatch can move them to pickup or straight to dispatched, and prints the dispatch set (job card, barcode, customer card) through the local print service when that printer is configured.
- **Dispatch List** — existing dispatch records. Statuses on the record: `PENDING` (shown as Ready for Pickup), `IN_TRANSIT`, `DELIVERED`, `ON_HOLD`.

**Dispatch Window** (`/dispatch/window`) is the phone/tablet view for the same records, grouped by customer:

- **Pickup** — confirm the parcels leave the lab (`READY_FOR_PICKUP` → dispatched / in transit).
- **Delivery** — mark delivered and capture a signature. The sale order becomes `DELIVERED`.

**Billing and invoicing**

| Tab | Connection |
|---|---|
| Awaiting | Delivered sale orders that do not yet have an invoice. Issuing the invoice sets the order to `INVOICED` and posts the sale (debtor, GST, revenue). |
| Invoices | Issued invoices. Open one to edit details. KPI chips jump between these queues. |
| Payments | Receipts already recorded. |
| Credit Notes | Reduce what the customer owes. |
| Collection | Target collection and credit-day view for the same customers. |
| Customer Ledger | Statement for one customer. |

**Record payment** is its own page, then returns to billing. Paying an invoice in full moves the sale order to `COMPLETED`.

Customer 360 is the read-across of one customer: orders, outstanding invoices, payments, credit notes, and ledger. Finance Dashboard risk and collection tables deep-link here with `?customerId=`.

---

## 8. Books — where the postings land

Operational screens do not keep a separate cash balance. They post ledgers.

| Business event | Typical effect |
|---|---|
| Invoice issued | Debit customer (receivable), credit sales and GST |
| Customer payment | Debit cash or bank, credit customer |
| Credit note | Reverse part of the sale / receivable |
| Vendor bill | Debit purchase or expense and input GST, credit vendor |
| Vendor payment | Debit vendor, credit cash or bank |
| Indirect expense | Expense and liability or cash, from the vendor hub |
| Income | Debit cash or bank, credit an income category |
| Loan | Debit cash or bank, credit a loan or capital ledger |
| Inventory inward / issue | Stock quantity; unit cost feeds COGS when the sale is recognised |
| Bank reconciliation | Marks cash/bank lines cleared; does not create a new voucher by itself |

**Chart of Accounts** is where those ledger heads are maintained. **Finance Dashboard** reads them: KPIs for the chosen “as of” date, then Trial Balance, Balance Sheet, Profit & Loss, Day Book, General Ledger, Cash & Bank, and GST. **GST Reports** (`/accounts/gst-reports`) is the filing-oriented monthly sales and GST collection pair; its back link returns to the finance dashboard.

**Income and loans** uses Income Categories. The Loan category is separated onto the Loans tab. Deleting an income row reverses the ledger posting.

**Bank Reconciliation** lists movements on a selected bank ledger and lets the user mark them reconciled.

---

## 9. Masters feeding the operational path

```mermaid
flowchart TD
  Cust["Customers"] --> SO["Sale Order"]
  Price["Price mapping"] --> SO
  Product["Lens Product"] --> SO
  Product --> PO["Purchase Order"]
  Product --> Stock["Inventory stock"]
  LensBits["Index, dia, category, material, coating, tint, brand, type, fitting, offers"] --> Product
  Check["Check sheets"] --> SO
  Vend["Vendors + business category"] --> PO
  Loc["Locations"] --> Stock
  Bin["Bins"] --> Tray["Location trays"]
  Tray --> Stock
  Users["Users, roles, departments"] --> Login["Who sees which sidebar item"]
  ExpCat["Expense categories"] --> VExp["Vendor expenses"]
  IncCat["Income categories"] --> Income["Income and loans"]
  CoA["Chart of Accounts"] --> AllPost["Every voucher"]
```

Customer form (`/sales/customers/add|view|edit/:id`) can open that customer’s price mapping. Vendor, user, and every lens master follow the same add / view / edit routes.

Roles decide sidebar keys (`dashboard`, `sale_orders`, `inventory`, `purchase_orders`, `live_tracking`, `pre_qc`, `fitting`, `post_qc`, `dispatch`, `dispatch_window`, accounting keys, and each master key). Users and Roles both require the `users` permission.

---

## 10. Print path

Settings → **Print Service** stores which Windows printer and paper size to use. The browser talks to the local service (`print_service`, port 9333), not to the cloud API, for the actual print.

| Config key | Printed from | Physical job |
|---|---|---|
| `JOB_CARD` | Dispatch / sale paperwork | Job card, about 80 mm |
| `BARCODE_LABEL` | Dispatch | Right eye then left eye barcode |
| `AUTHENTICITY_CARD` | Dispatch | DC customer card |

Dispatch shows a device-health indicator so the user can see whether that local service is up before they print. Company logo and GST on the company settings tab are what those layouts print.

---

## 11. API surface each area calls

Mounted in `src/backend/server.js`:

| Area | Prefix |
|---|---|
| Login and session | `/api/auth` |
| Sale orders and workflow | `/api/sale-orders` |
| Customers, vendors, users | `/api/customer-master`, `/api/vendor-master`, `/api/user-master` |
| Lens catalog | `/api/v1/lens-*`, `/api/lens-fittings`, `/api/lens-dias` |
| Price mapping | `/api/price-mappings` |
| Locations and trays | `/api/v1/location-master`, `tray-master`, `location-tray-master` |
| Purchase orders | `/api/purchase-orders` |
| Inventory | `/api/inventory` |
| Dispatch | `/api/v1/dispatch` |
| Invoices and customer cash | `/api/invoices`, `/api/customer-payments`, `/api/customer-360` |
| Vendor bills, payments, expenses, notes | `/api/accounting/vendor-invoices`, `/api/vendor-payments`, `/api/vendor-indirect-expenses`, `/api/accounting/vendor-notes` |
| Customer credit notes | `/api/accounting/customer-notes` |
| Ledgers and groups | `/api/ledgers`, `/api/account-groups` |
| Income, expenses, categories | `/api/incomes`, `/api/expenses`, `/api/income-categories`, `/api/expense-categories` |
| Bank and reports | `/api/bank-accounts`, `/api/bank-reconciliation`, `/api/financial-reports`, `/api/accounting/gst-reports` |
| Home dashboard | `/api/dashboard` |
| Roles, settings, printers, check sheets, logs | `/api/roles`, `/api/settings`, `/api/printer-config`, `/api/check-sheets`, `/api/logs` |

Swagger UI is at `/api-docs`. Uploaded files are served from `/uploads`.

---

## 12. Redirects and screens that are not the main path

| URL | Goes to |
|---|---|
| `/` | First permitted screen, else `/no-access` |
| `/billing`, `/accounts/customer-payments` | Billing and invoicing |
| `/accounts/reports` | Finance Dashboard |
| `/accounts/bank-accounts` | Finance Dashboard `?tab=cash-bank` |
| `/inventory/stock`, `/inventory/rx` | That godown’s dashboard |
| `/inventory/dashboard`, `/items`, `/inward`, `/transactions`, `/reports`, `/request-queue` | Stock godown equivalent |
| `/production/operator` | Fitting operator |

Still present, but not the path day-to-day users follow:

- **Home Dashboard** mixes one live summary with sample outstanding, low-stock, and pending-PO numbers.
- **Reports** (`/reports`) only Stock Value Report is wired; sales, inventory, and financial summary cards do not open a report. Use Finance Dashboard and Inventory for those numbers.
- **Customer portal** renders sample rows.
- **Expenses** (`/accounts/expenses`) remains a route; the sidebar points vendor expenses at Vendor Bill & Expenses.
- `src/copilotdocs/codebase-documentation.md` and `src/pages/Inventory/README.md` still describe earlier URLs and dummy data. Prefer this file and `src/App.jsx` when they disagree.

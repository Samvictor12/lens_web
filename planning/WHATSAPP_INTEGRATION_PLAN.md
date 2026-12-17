# WhatsApp Integration & PDF Sharing — Discussion & Architecture Plan

**Date:** 2026-12-16  
**Scope:** Replacing manual `wa.me` / Chrome Print sharing with direct PDF delivery and planning a unified WhatsApp automation platform across Billing, Dispatch, Customer Portal, Reminders, and future Inbound Ordering.

---

## 1. Current Behavior & Problem Statement

### What happens today on **Share → Invoice PDF**
1. Clicking **Share → Invoice PDF** in `src/pages/Billing/InvoiceDetailDialog.jsx` calls `whatsappShareInvoicePdf(invoice, companyForPrint)` in `src/pages/Billing/Billing.constants.js`.
2. `whatsappShareInvoicePdf` runs two steps:
   - Calls `printInvoice(invoice, company)` → `printHtmlDocument(html, ...)` (`src/utils/printHtmlDocument.js`), which creates a hidden `<iframe>` and calls `window.print()`. This triggers **Chrome's Print dialog** (because no PDF generator library is installed in `package.json`, so Chrome Print `"Save as PDF"` is currently relied upon).
   - After `500ms`, calls `openWhatsApp(phone, buildInvoicePdfNote(invoice))`, opening `https://wa.me/91<phone>?text=...` with `"Invoice PDF ready; please find attached."`
3. **Why the PDF does not attach in WhatsApp:**
   - WhatsApp's `wa.me` URL scheme only accepts plain text via `?text=`.
   - Web browsers cannot inject local files or binaries into `web.whatsapp.com` or the WhatsApp app through a URL link, so the user has to manually save the PDF in Chrome Print and attach it in WhatsApp.

### Current `wa.me` & Print Touchpoints in the Codebase
| Area | Current Implementation | Files |
|---|---|---|
| **Invoice Share (Message & PDF)** | `wa.me` URL + Chrome `window.print()` via hidden iframe | `src/pages/Billing/InvoiceDetailDialog.jsx`, `src/pages/Billing/Billing.constants.js`, `src/utils/printHtmlDocument.js` |
| **Invoice Preview** | HTML preview + Print trigger | `src/pages/Billing/InvoicePreviewDialog.jsx` |
| **Dispatch Challan (DC)** | HTML A4 print layout (`printHtmlDocument`) | `src/pages/Dispatch/Dispatch.constants.js`, `src/pages/Dispatch/components/DispatchPreviewDialog.jsx` |
| **Customer Portal Invite & PIN** | `wa.me` link opening browser tab with URL + PIN text | `src/pages/Customer/CustomerActionsModal.jsx`, `src/backend/routes/customerMaster.routes.js` |

### Related Observation: Migrated Opening-Balance Invoices (`Sale Orders (0)`)
For migrated invoices such as `INV-MIG-2026-0004` (`taxAmount = 0`, `saleOrders = []`, migration details in `notes`):
- `buildInvoiceHtml` in `src/pages/Billing/Billing.constants.js` currently prints `"No sale orders"` in the goods table and `Taxable: ₹0.00` (since `goodsTaxable` is `0` when `invoiceTax === 0`), while `Net Total` displays `₹63,308.00`.
- When updating Invoice PDF generation, handle empty `saleOrders` cleanly by falling back to an Opening Balance / Legacy Reference line using `notes` and `totalAmount`.

---

## 2. Browser vs. API Constraints (What Is Actually Possible)

| Capability | `wa.me` Link (Current) | Direct PDF Download + `wa.me` | Mobile Share Sheet (`navigator.share`) | Tokenized Invoice Link in `wa.me` | **Direct Meta WhatsApp Cloud API** |
|---|---|---|---|---|---|
| Skips Chrome Print popup | No | Yes | Yes | Yes | **Yes** |
| Auto-targets customer `+91` phone | Yes | Yes | No (user picks contact manually in WhatsApp) | Yes | **Yes** |
| Attaches `.pdf` directly to chat | No | No (auto-downloads PDF for quick manual drag/attach) | Yes (on mobile/supported OS share sheets) | N/A (customer taps link to open/download PDF) | **Yes (100% automated)** |
| Background auto-send on invoice create | No | No | No | No | **Yes** |
| Scheduled payment reminders | No | No | No | No | **Yes** |
| Receive inbound WhatsApp orders → SO | No | No | No | No | **Yes** |

**Key takeaway:** It is **not possible** to attach a `.pdf` automatically using `wa.me` links the way `Invoice Message` works. True background automation, direct PDF attachment to `+91` numbers, scheduled reminders, and inbound order webhooks require the **WhatsApp Business API**.

---

## 3. WhatsApp Business API Pricing (India `+91`)

Meta bills per **delivered** message based on recipient country (`+91` India) and message category:

### Option A — Direct Meta WhatsApp Cloud API *(Recommended)*
Call Meta's Cloud API directly from your Express backend (**no third-party BSP software fee**):
- **Monthly SaaS subscription:** **₹0**
- **Utility Templates** (Invoices, DCs, Portal invites, Payment reminders): **₹0.115** + 18% GST (**≈ ₹0.136 per delivered message**)
  - 100 messages/month ≈ **₹14**
  - 1,000 messages/month ≈ **₹136**
  - 5,000 messages/month ≈ **₹679**
- **Inbound messages from customers:** **₹0**
- **Service replies (within 24h of a customer message):** **First 1,000 messages/month free**, then ₹0.115 + GST
- **Prerequisites (Meta side):**
  - Verified Meta Business Manager + GST/business documents
  - Dedicated WhatsApp Business phone number (cannot remain active on the regular WhatsApp mobile app simultaneously)
  - Pre-approved Utility message templates

### Option B — Developer Pay-As-You-Go API (e.g., Twilio)
- **Monthly SaaS fee:** **₹0**
- **Per message:** Meta rate (₹0.115) + Twilio fee (\$0.005 USD, ~₹0.42) + GST ≈ **₹0.55–₹0.60 per message**

### Option C — BSP / CRM SaaS Platforms (AiSensy, Interakt, Wati)
- Add a monthly subscription on top of Meta per-message fees (primarily useful if you also want their shared inbox / broadcast CRM UI):
  - **AiSensy Basic:** ~₹1,500/month (~₹1,350/mo billed annually) + Meta fees
  - **Interakt:** Starter ~₹999/mo (WhatsApp requires quarterly/annual commitment; Growth ~₹2,799/mo or ~₹2,200/mo billed annually) + Meta fees
  - **Wati Growth:** ~₹2,999/mo (~₹2,199/mo billed annually) + Meta fees

---

## 4. Target Architecture (All 6 Business Flows)

```mermaid
flowchart LR
  subgraph Triggers["Application Triggers"]
    T1["1. Manual Invoice Share"]
    T2["2. DC Share / Dispatch"]
    T3["3. Portal Invite & PIN"]
    T4["4. Auto-Send on Invoice Issue"]
    T5["5. Reminder Scheduler (Cron)"]
    T6["6. Inbound Webhook (Future SO)"]
  end

  subgraph Core["Backend Shared Layer (Express + Prisma)"]
    PDF["Server PDF Renderer"]
    WA["Meta Cloud API Client (Media Upload + Template Send)"]
    CFG["Company Settings Config & Log Table"]
    SO["SaleOrderService (Inbound Order Create)"]
  end

  T1 --> PDF
  T2 --> PDF
  T3 --> WA
  T4 --> PDF
  T5 --> PDF
  PDF --> WA
  CFG --> WA
  CFG --> T5
  T6 --> SO
  SO --> WA
```

### Flow-by-Flow Mapping
1. **Manual Invoice PDF Share:** `Share → Invoice PDF` calls backend endpoint → renders A4 PDF buffer → uploads PDF to Meta Media API (`media_id`) → sends approved Invoice Utility template with PDF attachment to customer phone → logs status in DB.
2. **Dispatch Challan (DC):** Same server PDF + Meta Cloud sender triggered from Dispatch screen or automatically when DC is dispatched.
3. **Customer Portal Invite & PIN Reset:** Replaces `wa.me` opens in `src/pages/Customer/CustomerActionsModal.jsx` with a backend Utility/Auth template call containing the secure portal URL and PIN.
4. **Auto-Send Invoice When Generated:** Hooked asynchronously into invoice creation/issue (gated by a toggle in Company Settings) so issuing an invoice automatically sends the PDF without blocking the UI.
5. **Configurable Payment Reminders:** Scheduled backend job (daily/configurable IST time) inspects `ISSUED` and `PARTIALLY_PAID` invoices against reminder offsets in Company Settings (e.g., `before due`, `on due`, `+3d`, `+7d`, `+15d`), skips any `(invoiceId, ruleKey)` already recorded in `WhatsAppMessageLog`, and sends the reminder template (+ optional PDF).
6. **Future Inbound Order Creation via WhatsApp:**
   - Public verified endpoint `POST /api/webhooks/whatsapp` (plus `GET` verification challenge).
   - Matches sender phone against `Customer.phone` / `Customer.alternatephone`.
   - Uses **WhatsApp Flows** (structured in-chat form for R/L SPH, CYL, AXIS, ADD, Lens Product, Coating, Ref No) or structured command parsing.
   - Calls `SaleOrderService` to create the SO and immediately replies inside the free 24-hour Service window with the new `SO-YYYY-MM-NNNN` tracking number and Customer Portal link.

---

## 5. Recommended Phased Implementation Plan

### Phase 1 — Immediate Improvement *(₹0 Cost, No Meta Verification Required)*
Can be implemented immediately without waiting for Meta Business Manager / dedicated phone setup:
- **Stop Chrome Print on Share:** Replace `printInvoice()` inside `whatsappShareInvoicePdf` with direct `.pdf` file generation + automatic download (using a shared PDF builder or `navigator.share({ files })` on mobile with desktop download + `wa.me` fallback).
- **Or Tokenized Link option:** Add a signed public invoice PDF/view URL (`wa.me` sends a clickable link instead of requiring manual file attachment).
- **Fix Migrated Invoices (`Sale Orders (0)`):** Ensure `buildInvoiceHtml` and PDF output render an Opening Balance / Legacy Invoices line and proper taxable summary from `notes` / `totalAmount`.

### Phase 2 — Direct Meta Cloud API Backend *(Enables Flows #1–#5)*
1. Complete Meta Business verification + register dedicated WhatsApp phone number + approve Utility templates (Invoice, DC, Portal Invite, Payment Reminder).
2. Add server-side HTML-to-PDF rendering and a shared `whatsappCloudService.js` (upload media + send template + webhook delivery status updates).
3. Add `WhatsAppMessageLog` and configuration fields in Company Settings (API credentials / toggles / reminder schedule offsets).
4. Wire manual + auto Invoice/DC/Portal sends and the daily payment reminder scheduler.

### Phase 3 — Inbound WhatsApp Ordering *(Flow #6)*
1. Expose Meta webhook (`GET` + signed `POST /api/webhooks/whatsapp`).
2. Configure WhatsApp Flow / order intake parser mapped to active Lens Products, Coatings, Categories, and Customer Master lookup.
3. Auto-create `SaleOrder` and send back the `SO-YYYY-MM-NNNN` confirmation + portal tracking URL.

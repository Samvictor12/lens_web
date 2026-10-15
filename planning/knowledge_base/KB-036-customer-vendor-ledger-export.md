# KB-036 Customer and vendor ledger Excel/PDF export

**Refs:** PRD-4.17, DD-2.1, req-032

## Pattern

After **Generate** on Customer Ledger (`CustomerLedgerTab.jsx`) or Vendor Ledger (`VendorLedgerTab.jsx`), **Export Excel** and **Export PDF** use the in-memory `getLedgerStatement` payload only — no second API call.

Shared helpers in `src/pages/Accounting/FinancialReports/reportExport.jsx`:

- `exportLedgerStatementExcel` — meta rows (title, party, period, opening/closing) + `ledgerEntryExcelRows` with breakdown sub-lines
- `exportLedgerStatementPdf` — `exportPdf` + `tableHtml`; amounts via `ledgerFmtDisplay` (matches on-screen `fmt`)

Breakdown text matches expanded UI: `ledgerBreakdownLine` from `breakdown.items` and `advanceAmount`.

Finance Dashboard statutory tabs remain Excel-only; ledger tabs include PDF via `ReportExportButtons` `onPdf`.

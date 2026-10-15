import { Download, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { printReport } from "../GstReports/gstReportUtils";

function escapeXml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeHtml(value) {
  return escapeXml(value);
}

function cellXml(value) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return `<Cell><Data ss:Type="Number">${value}</Data></Cell>`;
  }
  return `<Cell><Data ss:Type="String">${escapeXml(value)}</Data></Cell>`;
}

/** Client-side Excel download (SpreadsheetML .xls that Excel opens with exact header row). */
export async function downloadExcel({ filename, sheetName = "Report", headers, rows }) {
  const safeSheet = String(sheetName || "Report").replace(/[\\/*?:\[\]]/g, " ").slice(0, 31);
  const headerRow = headers?.length
    ? `<Row>${headers.map((h) => cellXml(h)).join("")}</Row>`
    : "";
  const body = (rows || []).map((row) => `<Row>${row.map((c) => cellXml(c)).join("")}</Row>`).join("");
  const xml = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Worksheet ss:Name="${escapeXml(safeSheet)}">
    <Table>${headerRow}${body}</Table>
  </Worksheet>
</Workbook>`;
  const blob = new Blob([xml], { type: "application/vnd.ms-excel" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  const base = filename.endsWith(".xls") || filename.endsWith(".xlsx") ? filename.replace(/\.xlsx$/i, ".xls") : `${filename}.xls`;
  link.download = base;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportPdf(title, html) {
  printReport(title, html);
}

export function ReportExportButtons({ disabled, onExcel, onPdf }) {
  return (
    <>
      <Button size="sm" variant="outline" className="gap-1.5" disabled={disabled} onClick={onExcel}>
        <Download className="h-3.5 w-3.5" /> Export Excel
      </Button>
      {onPdf ? (
        <Button size="sm" variant="outline" className="gap-1.5" disabled={disabled} onClick={onPdf}>
          <Printer className="h-3.5 w-3.5" /> Export PDF
        </Button>
      ) : null}
    </>
  );
}

export function tableHtml(headers, rows, title) {
  const head = headers.map((h) => `<th>${escapeHtml(h)}</th>`).join("");
  const body = (rows || [])
    .map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join("")}</tr>`)
    .join("");
  return `<h1>${escapeHtml(title)}</h1><table><thead><tr>${head}</tr></thead><tbody>${body || `<tr><td colspan="${headers.length}">No data</td></tr>`}</tbody></table>`;
}

export function excelNum(n) {
  const v = parseFloat(n);
  return Number.isFinite(v) ? v : 0;
}

function ledgerFmtDate(d) {
  if (!d) return "";
  return new Date(d).toLocaleDateString("en-IN");
}

function ledgerFmtDisplay(n) {
  return `₹${parseFloat(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`;
}

function ledgerBreakdownLine(breakdown) {
  if (!breakdown) return "";
  const parts = (breakdown.items || []).map(
    (it) => `${it.invoiceNo || it.documentNo}: ${ledgerFmtDisplay(it.amount)}`
  );
  if (parseFloat(breakdown.advanceAmount || 0) > 0) {
    parts.push(`Advance ${ledgerFmtDisplay(breakdown.advanceAmount)}`);
  }
  return parts.join(" · ");
}

const LEDGER_HEADERS = ["Date", "Txn No", "Ref", "Narration", "Debit", "Credit", "Balance"];

function ledgerEntryExcelRows(entries) {
  const rows = [];
  for (const e of entries || []) {
    rows.push([
      ledgerFmtDate(e.date),
      e.transactionNumber,
      e.referenceNumber || "",
      e.narration,
      excelNum(e.debit),
      excelNum(e.credit),
      excelNum(e.balance),
    ]);
    const detail = ledgerBreakdownLine(e.breakdown);
    if (detail) {
      rows.push(["", "", "", detail, "", "", ""]);
    }
  }
  return rows;
}

function ledgerEntryPdfRows(entries) {
  const rows = [];
  for (const e of entries || []) {
    rows.push([
      ledgerFmtDate(e.date),
      e.transactionNumber,
      e.referenceNumber || "",
      e.narration,
      parseFloat(e.debit) > 0 ? ledgerFmtDisplay(e.debit) : "",
      parseFloat(e.credit) > 0 ? ledgerFmtDisplay(e.credit) : "",
      ledgerFmtDisplay(e.balance),
    ]);
    const detail = ledgerBreakdownLine(e.breakdown);
    if (detail) {
      rows.push(["", "", "", detail, "", "", ""]);
    }
  }
  return rows;
}

/** Excel/PDF export for in-memory ledger statement (Customer/Vendor ledger tabs). */
export function exportLedgerStatementExcel({
  filenamePrefix,
  sheetName,
  reportTitle,
  partyName,
  from,
  to,
  data,
}) {
  const meta = [
    [reportTitle],
    [partyName],
    [`From: ${from || "—"}`, `To: ${to || "—"}`],
    ["Opening balance", excelNum(data.openingBalance)],
    ["Closing balance", excelNum(data.closingBalance)],
    [],
  ];
  downloadExcel({
    filename: `${filenamePrefix}_${from}_${to}`,
    sheetName,
    headers: LEDGER_HEADERS,
    rows: [...meta, ...ledgerEntryExcelRows(data.entries)],
  });
}

export function exportLedgerStatementPdf({ reportTitle, partyName, from, to, data }) {
  if (!data) return;
  const meta = `<p><strong>Party:</strong> ${escapeHtml(partyName || "—")}</p>
<p><strong>Period:</strong> ${escapeHtml(from || "—")} to ${escapeHtml(to || "—")}</p>
<p><strong>Opening:</strong> ${escapeHtml(ledgerFmtDisplay(data.openingBalance))} &nbsp; <strong>Closing:</strong> ${escapeHtml(ledgerFmtDisplay(data.closingBalance))}</p>`;
  const tablePart = tableHtml(LEDGER_HEADERS, ledgerEntryPdfRows(data.entries), reportTitle);
  exportPdf(reportTitle, meta + tablePart);
}

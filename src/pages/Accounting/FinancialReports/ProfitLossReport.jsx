import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { getProfitLoss } from "@/services/financialReport";
import { fmt, todayInputDate } from "./reportUtils";
import { ReportExportButtons, downloadExcel } from "./reportExport";
import { ReportDownloadButton, downloadReportPng } from "./reportPng";

function monthStartFrom(dateStr) {
  if (!dateStr) return "";
  const [y, m] = dateStr.split("-");
  return `${y}-${m}-01`;
}

function oneDecimalMargin(profit, income) {
  const inc = Number(income);
  if (!inc) return null;
  const pct = (Number(profit) / inc) * 100;
  if (!Number.isFinite(pct)) return null;
  return `${pct.toFixed(1)}%`;
}

function Breakdown({ title, total, rows, compact, open, onToggle }) {
  const showRows = !compact || open;
  return (
    <div className="space-y-1">
      <div
        className={`flex justify-between font-semibold ${compact ? "cursor-pointer text-xs" : "text-sm"}`}
        onClick={compact ? onToggle : undefined}
        role={compact ? "button" : undefined}
        aria-expanded={compact ? Boolean(open) : undefined}
      >
        <span className="inline-flex items-center gap-1">
          {compact ? open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" /> : null}
          {title}
        </span>
        <span>{fmt(total)}</span>
      </div>
      {showRows &&
        (rows || []).map((r) => (
          <div
            key={r.ledgerCode}
            className={`flex justify-between pl-4 text-muted-foreground ${compact ? "text-xs" : "text-sm"}`}
          >
            <span>
              <span className="font-mono mr-2">{r.ledgerCode}</span>
              {r.ledgerName}
            </span>
            <span>{fmt(r.amount)}</span>
          </div>
        ))}
    </div>
  );
}

export default function ProfitLossReport({ defaultAsOf, defaultFrom, defaultTo, compact = false }) {
  const { toast } = useToast();
  const asOf = defaultTo || defaultAsOf || todayInputDate();
  const [from, setFrom] = useState(monthStartFrom(asOf));
  const [to, setTo] = useState(asOf);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [expanded, setExpanded] = useState({ income: true, cogs: true, opex: true });
  const bodyRef = useRef(null);

  const loadRange = async (fromDate, toDate) => {
    setLoading(true);
    try {
      const res = await getProfitLoss({ from: fromDate || undefined, to: toDate || undefined });
      setData(res.data);
    } catch {
      toast({ variant: "destructive", title: "Failed to load profit & loss" });
    } finally {
      setLoading(false);
    }
  };

  const load = () => loadRange(from, to);

  useEffect(() => {
    if (compact) return;
    setFrom(monthStartFrom(asOf));
    setTo(asOf);
  }, [asOf, compact]);

  useEffect(() => {
    if (compact) return;
    loadRange(monthStartFrom(asOf), asOf);
    // Non-compact still loads once; Generate reloads the chosen dates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!compact) return;
    const nextTo = defaultTo || defaultAsOf || todayInputDate();
    const nextFrom = defaultFrom || monthStartFrom(nextTo);
    setFrom(nextFrom);
    setTo(nextTo);
    loadRange(nextFrom, nextTo);
    // Compact reloads when the dashboard range changes. No second date field.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compact, defaultAsOf, defaultFrom, defaultTo]);

  const excelRows = () => {
    if (!data) return [];
    const rows = [];
    rows.push(["Income", "", ""]);
    for (const r of data.income?.breakdown || []) rows.push([r.ledgerCode, r.ledgerName, r.amount]);
    rows.push(["Total Income", "", data.income?.total]);
    rows.push(["Cost of Goods Sold", "", ""]);
    for (const r of data.costOfGoodsSold?.breakdown || []) rows.push([r.ledgerCode, r.ledgerName, r.amount]);
    rows.push(["Total COGS", "", data.costOfGoodsSold?.total]);
    rows.push(["Gross Profit", "", data.grossProfit]);
    rows.push(["Operating Expenses", "", ""]);
    for (const r of data.operatingExpenses?.breakdown || []) rows.push([r.ledgerCode, r.ledgerName, r.amount]);
    rows.push(["Total Operating Expenses", "", data.operatingExpenses?.total]);
    rows.push([data.isProfit ? "Net Profit" : "Net Loss", "", data.netProfit]);
    return rows;
  };

  const handleExcel = () =>
    downloadExcel({
      filename: `profit-loss_${from}_${to}`,
      sheetName: "Profit and Loss",
      headers: ["Code", "Particulars", "Amount"],
      rows: excelRows(),
    });

  const toggle = (key) => setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
  const grossMargin = compact ? oneDecimalMargin(data?.grossProfit, data?.income?.total) : null;
  const netMargin = compact ? oneDecimalMargin(data?.netProfit, data?.income?.total) : null;

  return (
    <div className={compact ? "group relative overflow-visible space-y-4" : "space-y-4"}>
      {compact && (
        <ReportDownloadButton
          floating
          label="Download profit and loss"
          onClick={() => {
            downloadReportPng(bodyRef.current, { filename: "profit-loss", asOf: to || defaultAsOf });
            if (data) handleExcel();
          }}
        />
      )}
      {!compact && (
        <div className="flex flex-wrap gap-2 items-end">
          <div className="space-y-1">
            <Label className="text-xs">From</Label>
            <Input type="date" className="h-8 w-36 text-sm" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">To</Label>
            <Input type="date" className="h-8 w-36 text-sm" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          <Button size="sm" onClick={load} disabled={loading}>
            {loading ? "Loading..." : "Generate"}
          </Button>
          <ReportExportButtons disabled={!data} onExcel={handleExcel} />
        </div>
      )}

      <div ref={bodyRef}>
        {data && (
          <div className={compact ? "w-full space-y-3 rounded-md border p-4 text-xs" : "max-w-2xl space-y-3 rounded-md border p-4 text-sm"}>
            <Breakdown
              title="Income"
              total={data.income?.total}
              rows={data.income?.breakdown}
              compact={compact}
              open={expanded.income}
              onToggle={() => toggle("income")}
            />
            <Breakdown
              title={compact ? "Cost of goods sold" : "Cost of Goods Sold"}
              total={data.costOfGoodsSold?.total}
              rows={data.costOfGoodsSold?.breakdown}
              compact={compact}
              open={expanded.cogs}
              onToggle={() => toggle("cogs")}
            />
            <div className="flex justify-between rounded bg-blue-50 px-2 py-1 font-bold">
              <span>{compact ? "Gross profit" : "Gross Profit"}</span>
              <span>
                {fmt(data.grossProfit)}
                {grossMargin ? <span className="ml-2 font-medium">{grossMargin}</span> : null}
              </span>
            </div>
            <Breakdown
              title={compact ? "Operating expenses" : "Operating Expenses"}
              total={data.operatingExpenses?.total}
              rows={data.operatingExpenses?.breakdown}
              compact={compact}
              open={expanded.opex}
              onToggle={() => toggle("opex")}
            />
            <div
              className={`flex justify-between rounded px-2 py-1 font-bold ${
                data.isProfit ? "bg-green-50 text-green-800" : "bg-red-50 text-red-800"
              }`}
            >
              <span>
                {data.isProfit ? (compact ? "Net profit" : "Net Profit") : compact ? "Net loss" : "Net Loss"}
              </span>
              <span>
                {fmt(data.netProfit)}
                {netMargin ? <span className="ml-2 font-medium">{netMargin}</span> : null}
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

import { Fragment, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { downloadReportPng, ReportDownloadButton } from "../FinancialReports/reportPng";

function fmtMoney(n) {
  const amount = Number.isFinite(Number(n)) ? Number(n) : 0;
  return `₹${amount.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}

function fmtPct(n) {
  if (!Number.isFinite(n)) return "0%";
  return `${n.toFixed(1)}%`;
}

export default function ExpenseBreakupChart({ expenseBreakup, loading, asOf }) {
  const [openKey, setOpenKey] = useState(null);
  const rows = useMemo(() => {
    const items = (expenseBreakup?.items || []).filter((item) => {
      const amount = Number(item.amount);
      return Number.isFinite(amount) && amount !== 0;
    });
    const total = Number(expenseBreakup?.total) || items.reduce((s, i) => s + (Number(i.amount) || 0), 0);
    let cumulative = 0;

    return items.map((item) => {
      const amount = Number(item.amount) || 0;
      const share = total > 0 ? (amount / total) * 100 : 0;
      cumulative += share;
      const categoryName = item.categoryName || item.category || item.ledgerName;
      return {
        key: String(item.categoryId ?? item.ledgerCode ?? categoryName),
        categoryName,
        amount,
        share,
        cumulative,
        credits: Array.isArray(item.credits) ? item.credits : [],
      };
    });
  }, [expenseBreakup]);

  const ref = useRef(null);

  return (
    <Card ref={ref} className="shadow-none flex h-full flex-col rounded-2xl border-slate-200/80 bg-white">
      <CardHeader className="shrink-0 pb-1 pt-3 px-4">
        <CardTitle className="text-sm font-bold text-slate-900 flex w-full items-center justify-between gap-2">
          <span>
            Expense breakup
            {expenseBreakup?.total != null && (
              <span className="ml-2 text-xs font-normal text-slate-500">
                {fmtMoney(expenseBreakup.total)}
              </span>
            )}
          </span>
          <ReportDownloadButton
            label="Download expense breakup"
            onClick={() => downloadReportPng(ref.current, { filename: "expense-breakup", asOf })}
          />
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col px-2 pb-3">
        {loading ? (
          <div className="flex min-h-56 flex-1 items-center justify-center text-sm text-muted-foreground">Loading…</div>
        ) : rows.length === 0 ? (
          <div className="flex min-h-56 flex-1 items-center justify-center text-sm text-muted-foreground">
            No expenses in this range
          </div>
        ) : (
          <div className="flex-1 overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-background">
                <tr className="bg-muted/80 text-left">
                  <th className="p-2">Category</th>
                  <th className="p-2 text-right">Amount</th>
                  <th className="p-2 text-right">Share</th>
                  <th className="p-2 text-right">Cumulative</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const open = openKey === row.key;
                  return (
                    <Fragment key={row.key}>
                      <tr className="border-b hover:bg-muted/40">
                        <td className="p-2">
                          <button
                            type="button"
                            className="inline-flex items-center gap-1 text-left font-medium"
                            aria-expanded={open}
                            onClick={() => setOpenKey(open ? null : row.key)}
                          >
                            {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                            {row.categoryName}
                          </button>
                        </td>
                        <td className="p-2 text-right font-medium whitespace-nowrap">{fmtMoney(row.amount)}</td>
                        <td className="p-2 text-right text-muted-foreground whitespace-nowrap">{fmtPct(row.share)}</td>
                        <td className="p-2 text-right whitespace-nowrap">
                          <span className="font-medium">{fmtPct(row.cumulative)}</span>
                          <div className="mt-1 h-1 rounded-full bg-muted overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[hsl(var(--chart-3))]"
                              style={{ width: `${Math.min(row.cumulative, 100)}%` }}
                            />
                          </div>
                        </td>
                      </tr>
                      {open ? (
                        <tr className="border-b bg-muted/20">
                          <td colSpan={4} className="px-2 py-1.5 text-[11px]">
                            {row.credits.length === 0 ? (
                              <p className="text-muted-foreground">No credited accounts in this range</p>
                            ) : (
                              <ul>
                                {row.credits.map((line) => (
                                  <li key={line.ledgerId}>
                                    {line.ledgerName}
                                    {line.ledgerCode ? ` (${line.ledgerCode})` : ""}
                                    {" — "}
                                    {fmtMoney(line.amount)}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

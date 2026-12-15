import { useRef } from "react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  Legend,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FinancialYearSelect } from "@/pages/dashboardDateRange";
import { downloadReportPng, ReportDownloadButton } from "../FinancialReports/reportPng";

function fmtMoney(n) {
  const amount = Number.isFinite(Number(n)) ? Number(n) : 0;
  return `₹${amount.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}

export default function FyTrendChart({ fyTrend = [], financialYear, loading, asOf }) {
  const ref = useRef(null);
  const chartData = (fyTrend || []).map((p) => ({
    name: p.monthLabel?.replace(/\s\d{4}$/, "") || p.month,
    sales: Number(p.sales) || 0,
    grossProfit: Number(p.grossProfit) || 0,
    netProfit: Number(p.netProfit) || 0,
  }));

  return (
    <Card ref={ref} className="shadow-none h-full min-w-0 overflow-hidden rounded-2xl border-slate-200/80 bg-white">
      <CardHeader className="w-full flex-row flex-wrap items-center justify-between gap-2 pb-1 pt-3 px-3 sm:px-4">
        <CardTitle className="text-sm font-bold text-slate-900 flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
          <span>
            Sales, gross profit, and net profit
            {financialYear?.label && (
              <span className="ml-2 text-xs font-normal text-slate-500">{financialYear.label}</span>
            )}
          </span>
          <FinancialYearSelect />
        </CardTitle>
        <ReportDownloadButton
          label="Download chart"
          onClick={() => downloadReportPng(ref.current, { filename: "fy-profit", asOf })}
        />
      </CardHeader>
      <CardContent className="px-2 pb-3">
        {loading ? (
          <div className="h-56 flex items-center justify-center text-sm text-muted-foreground">Loading…</div>
        ) : chartData.length === 0 ? (
          <div className="h-56 flex items-center justify-center text-sm text-muted-foreground">No FY data</div>
        ) : (
          <ResponsiveContainer width="100%" height={224}>
            <LineChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" className="stroke-muted" vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `${(v / 1000).toFixed(0)}k`} />
              <Tooltip formatter={(v) => fmtMoney(v)} />
              <Legend wrapperStyle={{ fontSize: 12 }} iconType="line" />
              <Line
                type="monotone"
                dataKey="sales"
                name="Sales"
                stroke="#2563eb"
                strokeWidth={2}
                dot={{ r: 3, fill: "#2563eb", strokeWidth: 0 }}
                activeDot={{ r: 5 }}
              />
              <Line
                type="monotone"
                dataKey="grossProfit"
                name="Gross profit"
                stroke="#0d9488"
                strokeWidth={2}
                dot={{ r: 3, fill: "#0d9488", strokeWidth: 0 }}
                activeDot={{ r: 5 }}
              />
              <Line
                type="monotone"
                dataKey="netProfit"
                name="Net profit"
                stroke="#16a34a"
                strokeWidth={2}
                dot={{ r: 3, fill: "#16a34a", strokeWidth: 0 }}
                activeDot={{ r: 5 }}
              />
            </LineChart>
          </ResponsiveContainer>
        )}
      </CardContent>
    </Card>
  );
}

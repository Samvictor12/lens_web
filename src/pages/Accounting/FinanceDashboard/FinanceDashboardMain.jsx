import { useState, useEffect, useCallback, useRef } from "react";
import { LayoutDashboard } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { getDashboard, unwrapDashboardPayload } from "@/services/financialReport";
import FinanceDashboardKpis from "./FinanceDashboardKpis";
import FyTrendChart from "./FyTrendChart";
import ReceivablesRiskTable from "./ReceivablesRiskTable";
import ExpenseBreakupChart from "./ExpenseBreakupChart";
import CollectionByCustomerTable from "./CollectionByCustomerTable";
import FinanceDashboardReportsTabs from "./FinanceDashboardReportsTabs";
import { todayInputDate } from "../FinancialReports/reportUtils";
import { downloadReportPng, ReportDownloadButton } from "../FinancialReports/reportPng";

export default function FinanceDashboardMain({ headerSwitch = null }) {
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = searchParams.get("tab") === "cash-bank" ? "cash-bank" : "trial";
  const [asOf, setAsOf] = useState(todayInputDate());
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [reportsTab, setReportsTab] = useState(initialTab);
  const kpiRef = useRef(null);
  const positionRef = useRef(null);
  const asOfLabel = dashboard?.asOf || asOf;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getDashboard({ asOf: asOf || undefined });
      if (res.success) setDashboard(unwrapDashboardPayload(res));
    } catch {
      toast({ variant: "destructive", title: "Failed to load finance dashboard" });
    } finally {
      setLoading(false);
    }
  }, [asOf, toast]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (searchParams.get("tab") === "cash-bank") {
      setReportsTab("cash-bank");
      requestAnimationFrame(() => {
        document.getElementById("cash-bank")?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
  }, [searchParams]);

  const scrollToCashBank = () => {
    setReportsTab("cash-bank");
    setSearchParams({ tab: "cash-bank" }, { replace: true });
    setTimeout(() => {
      document.getElementById("cash-bank")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  };

  return (
    <div className="flex-1 space-y-3 bg-[#f3f5f9] px-3 pb-16 pt-3 sm:px-4 sm:pb-24 sm:pt-3">
      <div className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl flex items-center gap-2">
              <LayoutDashboard className="h-5 w-5" />
              Financial Dashboard
            </h1>
            <p className="mt-0.5 text-xs text-slate-500">
              Accounting overview — KPIs, trends, receivables risk, and embedded reports
              {dashboard?.financialYear?.label && (
                <span className="ml-1">· {dashboard.financialYear.label}</span>
              )}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Label className="text-xs">As of</Label>
            <Input
              type="date"
              className="h-9 w-36 rounded-xl text-sm"
              value={asOf}
              onChange={(e) => setAsOf(e.target.value)}
            />
            <Button size="sm" onClick={load} disabled={loading}>
              {loading ? "Loading…" : "Refresh"}
            </Button>
          </div>
        </div>
        {headerSwitch}
      </div>

      <div className="group relative overflow-visible rounded-2xl border border-slate-200/80 bg-white p-3 shadow-[0_8px_24px_rgba(15,23,42,0.06)]">
        <ReportDownloadButton
          floating
          label="Download KPI strip"
          onClick={() => downloadReportPng(kpiRef.current, { filename: "finance-kpis", asOf: asOfLabel })}
        />
        <div ref={kpiRef} className="py-2">
          <FinanceDashboardKpis dashboard={dashboard} loading={loading} onCashBankClick={scrollToCashBank} />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 [&>*]:min-w-0">
        <FyTrendChart
          fyTrend={dashboard?.fyTrend}
          financialYear={dashboard?.financialYear}
          loading={loading}
          asOf={asOfLabel}
        />
        <ReceivablesRiskTable rows={dashboard?.receivablesRisk} loading={loading} asOf={asOfLabel} />
      </div>

      <div className="group relative overflow-visible rounded-2xl border border-slate-200/80 bg-white p-3 shadow-[0_8px_24px_rgba(15,23,42,0.06)]">
        <ReportDownloadButton
          floating
          label="Download position cards"
          onClick={() => downloadReportPng(positionRef.current, { filename: "finance-position", asOf: asOfLabel })}
        />
        <div ref={positionRef} className="py-2">
          <FinanceDashboardKpis
            part="position"
            dashboard={dashboard}
            loading={loading}
            onCashBankClick={scrollToCashBank}
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 lg:grid-cols-5 [&>*]:min-w-0">
        <div className="col-span-1 lg:col-span-2">
          <ExpenseBreakupChart expenseBreakup={dashboard?.expenseBreakup} loading={loading} asOf={asOfLabel} />
        </div>
        <div className="col-span-1 lg:col-span-3">
          <CollectionByCustomerTable rows={dashboard?.collectionByCustomer} loading={loading} asOf={asOfLabel} />
        </div>
      </div>

      <div id="cash-bank" className="rounded-2xl border border-slate-200/80 bg-white p-3 shadow-[0_8px_24px_rgba(15,23,42,0.06)]">
        <h2 className="text-sm font-bold text-slate-900 mb-2">Reports</h2>
        <FinanceDashboardReportsTabs
          asOf={dashboard?.asOf || asOf}
          tab={reportsTab}
          onTabChange={setReportsTab}
        />
      </div>
    </div>
  );
}

import { useState, useEffect, useCallback } from "react";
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

export default function FinanceDashboardMain({ headerSwitch = null }) {
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = searchParams.get("tab") === "cash-bank" ? "cash-bank" : "trial";
  const [asOf, setAsOf] = useState(todayInputDate());
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [reportsTab, setReportsTab] = useState(initialTab);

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
    <div className="p-2 sm:p-4 space-y-3">
      <div className="space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <h1 className="text-xl font-bold flex items-center gap-2">
              <LayoutDashboard className="h-5 w-5" />
              Financial Dashboard
            </h1>
            <p className="text-xs text-muted-foreground">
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
              className="h-8 w-36 text-sm"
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

      <FinanceDashboardKpis dashboard={dashboard} loading={loading} onCashBankClick={scrollToCashBank} />

      <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
        <FyTrendChart
          fyTrend={dashboard?.fyTrend}
          financialYear={dashboard?.financialYear}
          loading={loading}
        />
        <ReceivablesRiskTable rows={dashboard?.receivablesRisk} loading={loading} />
      </div>

      <div className="grid grid-cols-1 gap-2 lg:grid-cols-5">
        <div className="lg:col-span-2">
          <ExpenseBreakupChart expenseBreakup={dashboard?.expenseBreakup} loading={loading} />
        </div>
        <div className="lg:col-span-3">
          <CollectionByCustomerTable rows={dashboard?.collectionByCustomer} loading={loading} />
        </div>
      </div>

      <div id="cash-bank">
        <h2 className="text-sm font-semibold text-muted-foreground mb-2">Reports</h2>
        <FinanceDashboardReportsTabs
          asOf={dashboard?.asOf || asOf}
          tab={reportsTab}
          onTabChange={setReportsTab}
        />
      </div>
    </div>
  );
}

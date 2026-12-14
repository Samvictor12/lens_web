import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useToast } from "@/hooks/use-toast";
import { getInventoryDashboard } from "@/services/inventory";
import { DASHBOARD_CANVAS_CLASS, DashboardWhiteCard } from "@/pages/dashboardTheme";
import { switchTabClass } from "@/pages/dashboardDateRange";
import InventoryDashboard from "./InventoryDashboard";
import {
  DASHBOARD_GODOWN_OPTIONS,
  godownDisplayLabel,
  resolveInventoryDashboardGodown,
} from "./inventoryGodown";

export default function InventoryDashboardPane({ headerSwitch = null }) {
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const godownType = resolveInventoryDashboardGodown(searchParams.get("godown"));

  const [stats, setStats] = useState({});
  const [isLoading, setIsLoading] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const selectGodown = (nextOption) => {
    if (nextOption.value === godownType) return;
    const next = new URLSearchParams(searchParams);
    next.set("godown", nextOption.slug);
    setSearchParams(next, { replace: true });
  };

  const loadDashboardStats = useCallback(async () => {
    try {
      setIsLoading(true);
      const res = await getInventoryDashboard({ godownType });
      if (res.success) setStats(res.data || {});
    } catch (error) {
      toast({
        title: "Error",
        description: error.message || "Failed to load inventory dashboard stats",
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  }, [godownType, toast]);

  useEffect(() => {
    loadDashboardStats();
  }, [loadDashboardStats, refreshKey]);

  const handleRefresh = () => {
    setRefreshKey((prev) => prev + 1);
  };

  return (
    <div className={DASHBOARD_CANVAS_CLASS}>
      <div className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
              Inventory Dashboard
            </h1>
            <p className="mt-0.5 text-xs text-slate-500">
              Stock levels, alerts, movement trends, and cycle count for {godownDisplayLabel(godownType)}.
            </p>
          </div>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          {headerSwitch}
          <button
            type="button"
            onClick={handleRefresh}
            disabled={isLoading}
            className="h-9 self-start rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-800 shadow-sm hover:bg-slate-50 disabled:opacity-60 sm:self-auto"
          >
            {isLoading ? "Loading…" : "Refresh"}
          </button>
        </div>
      </div>

      <DashboardWhiteCard className="flex flex-wrap items-center justify-between gap-2 p-3">
        <div>
          <p className="text-xs font-bold text-slate-900">Godown View</p>
          <p className="text-[11px] text-slate-500">
            Choose Stock or RX to view that godown&apos;s inventory dashboard.
          </p>
        </div>
        <div
          className="inline-flex h-9 w-full shrink-0 items-center rounded-lg bg-gray-100 p-1 text-gray-500 sm:w-auto"
          role="tablist"
          aria-label="Inventory Godown"
        >
          {DASHBOARD_GODOWN_OPTIONS.map((option) => {
            const selected = option.value === godownType;
            return (
              <button
                key={option.value}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => selectGodown(option)}
                className={switchTabClass(selected)}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </DashboardWhiteCard>

      <InventoryDashboard
        key={`inv-dash-${godownType}`}
        stats={stats}
        isLoading={isLoading}
        refreshKey={refreshKey}
        onRefresh={handleRefresh}
        godownType={godownType}
      />
    </div>
  );
}

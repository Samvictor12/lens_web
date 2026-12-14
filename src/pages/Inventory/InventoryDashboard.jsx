import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useNavigate } from "react-router-dom";
import {
  Package, IndianRupee, Layers,
  ArrowUpRight, ArrowDownRight, RefreshCw, ClipboardList,
} from "lucide-react";
import {
  ResponsiveContainer,
  AreaChart, Area,
  PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend,
} from "recharts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { formatCurrency } from "./Inventory.constants";
import InventoryAlertList from "./InventoryAlertList";
import { godownTypeToSlug, inventoryTabPath } from "./inventoryGodown";
import { dateRangeToParams, queueShareBars, toLocalDateStr } from "./inventoryDashboardUtils";
import { getStockValueReport, getTopLowSellingProducts } from "@/services/inventory";
import { downloadReportPng, ReportDownloadButton } from "@/pages/Accounting/FinancialReports/reportPng";
import {
  DASHBOARD_CARD,
  DASHBOARD_CARD_INTERACTIVE,
  DashboardIconChip,
  DashboardWhiteCard,
} from "@/pages/dashboardTheme";
import { cn } from "@/lib/utils";

const fmtDate = (d) =>
  d ? new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short" }) : d;

const CUSTOM_TOOLTIP = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 text-xs shadow-lg">
      <p className="mb-1 font-semibold text-slate-900">{label}</p>
      {payload.map((p, i) => (
        <p key={i} style={{ color: p.color }}>
          {p.name}: <strong>{p.value}</strong>
        </p>
      ))}
    </div>
  );
};

const KPI_DEFS = [
  { key: "products", label: "Total Products", field: "productCount", icon: Package, tone: "blue" },
  {
    key: "stock",
    label: "Total Stock",
    field: "totalStockUnits",
    icon: Layers,
    tone: "violet",
    subtitle: "Units (spec aggregate)",
  },
  {
    key: "value",
    label: "Total Value",
    field: "totalValue",
    icon: IndianRupee,
    tone: "teal",
    isCurrency: true,
  },
  {
    key: "monthQty",
    label: "This month qty",
    icon: ArrowUpRight,
    tone: "green",
    subtitle: "Inward / Outward",
    splitFields: ["monthInwardQty", "monthOutwardQty"],
    splitColors: ["text-emerald-700", "text-red-600"],
  },
  {
    key: "monthVal",
    label: "This month value",
    icon: IndianRupee,
    tone: "amber",
    subtitle: "Inward ₹ / Outward ₹",
    isCurrency: true,
    splitFields: ["monthInwardValue", "monthOutwardValue"],
    splitColors: ["text-emerald-700", "text-red-600"],
  },
];

const PIE_COLORS = {
  High: "#8b5cf6",
  Low: "#f59e0b",
  Out: "#ef4444",
};

const DONUT_COLORS = {
  inward: "#3b82f6",
  so: "#f59e0b",
};

function formatKpiValue(raw, isCurrency) {
  return isCurrency ? formatCurrency(raw ?? 0) : (raw ?? 0);
}

function KpiCard({ def, stats, isLoading }) {
  let display;

  if (def.splitFields) {
    const [leftField, rightField] = def.splitFields;
    const [leftColor, rightColor] = def.splitColors || ["text-emerald-700", "text-red-600"];
    if (isLoading) {
      display = "—";
    } else {
      display = (
        <span className="inline-flex flex-wrap items-baseline gap-1">
          <span className={leftColor}>{formatKpiValue(stats[leftField], def.isCurrency)}</span>
          <span className="font-normal text-slate-300">/</span>
          <span className={rightColor}>{formatKpiValue(stats[rightField], def.isCurrency)}</span>
        </span>
      );
    }
  } else {
    display = isLoading ? "—" : formatKpiValue(stats[def.field], def.isCurrency);
  }

  return (
    <div
      className={cn(
        "flex h-full flex-col rounded-2xl border p-4 shadow-none",
        DASHBOARD_CARD[def.tone],
        DASHBOARD_CARD_INTERACTIVE
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-bold leading-tight text-slate-900">{def.label}</p>
        <DashboardIconChip icon={def.icon} tone={def.tone} />
      </div>
      <p className="mt-1 text-lg font-semibold leading-tight tracking-tight text-slate-900">
        {display}
      </p>
      {def.subtitle ? (
        <p className="mt-1 text-[11px] leading-tight text-slate-500">{def.subtitle}</p>
      ) : null}
    </div>
  );
}

function SummaryRow({ label, value }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-slate-100 py-2 text-xs last:border-0">
      <span className="text-slate-500">{label}</span>
      <span className="text-right font-semibold tabular-nums text-slate-900">{value}</span>
    </div>
  );
}

function Section({ title, children, actions, cardRef, className = "" }) {
  return (
    <DashboardWhiteCard ref={cardRef} className={cn("flex h-full flex-col p-3", className)}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-slate-900">{title}</h2>
        {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
      </div>
      <div className="flex-1">{children}</div>
    </DashboardWhiteCard>
  );
}

function SellingList({ rows, barClass, emptyLabel, loading, productGrain = false }) {
  const sum = rows.reduce((s, r) => s + (Number(r.unitsSold) || 0), 0);
  if (loading) {
    return (
      <div className="flex h-40 items-center justify-center text-xs text-slate-400">
        Loading…
      </div>
    );
  }
  if (!rows.length) {
    return (
      <div className="py-6 text-center text-xs text-slate-400">
        {emptyLabel}
      </div>
    );
  }
  return (
    <div className="max-h-72 space-y-2 overflow-y-auto pr-0.5">
      {rows.map((prod, idx) => {
        const pct = sum > 0 ? Math.round(((Number(prod.unitsSold) || 0) / sum) * 100) : 0;
        const rowKey = productGrain
          ? String(prod.lens_id)
          : `${prod.lens_id}-${prod.sph}-${prod.cyl}-${prod.add}`;
        return (
          <div key={rowKey} className="flex items-center gap-3 text-xs">
            <span className="w-5 shrink-0 text-right font-mono text-slate-400">{idx + 1}</span>
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium text-slate-800">{prod.lens_name}</p>
              {productGrain ? (
                prod.product_code ? (
                  <p className="text-[11px] text-slate-400">{prod.product_code}</p>
                ) : null
              ) : (
                <p className="text-[11px] text-slate-400">
                  SPH {prod.sph} · CYL {prod.cyl} · ADD {prod.add}
                  {prod.product_code ? ` · ${prod.product_code}` : ""}
                </p>
              )}
              <div className="mt-1 h-1.5 w-full rounded-full bg-slate-100">
                <div className={cn("h-full rounded-full", barClass)} style={{ width: `${pct}%` }} />
              </div>
            </div>
            <Badge
              variant="outline"
              className="shrink-0 border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800"
            >
              {prod.unitsSold} · {pct}%
            </Badge>
          </div>
        );
      })}
    </div>
  );
}

export default function InventoryDashboard({
  stats = {},
  isLoading = false,
  refreshKey = 0,
  godownType,
}) {
  const navigate = useNavigate();
  const godownSlug = godownTypeToSlug(godownType);
  const transactionsPath = inventoryTabPath(godownSlug, "transactions");
  const todayStr = toLocalDateStr(new Date());

  const kpiRef = useRef(null);
  const statusRef = useRef(null);
  const trendRef = useRef(null);
  const topSellingRef = useRef(null);
  const lowSellingRef = useRef(null);
  const queueRef = useRef(null);
  const summaryRef = useRef(null);
  const cycleRef = useRef(null);
  const prevRefreshKeyRef = useRef(refreshKey);

  const [valueRange, setValueRange] = useState("30d");
  const [valueData, setValueData] = useState([]);
  const [valueSummary, setValueSummary] = useState({});
  const [valueLoading, setValueLoading] = useState(false);
  const [salesDays, setSalesDays] = useState("60");
  const [topLowData, setTopLowData] = useState({ top10: [], low10: [] });
  const [topLowLoading, setTopLowLoading] = useState(false);
  const [alertPopup, setAlertPopup] = useState(null);

  const png = (nodeRef, filename) =>
    downloadReportPng(nodeRef.current, { filename, asOf: todayStr });

  const loadValueTrend = useCallback(async () => {
    setValueLoading(true);
    try {
      const params = {
        ...dateRangeToParams(valueRange),
        ...(godownType ? { godownType } : {}),
      };
      const res = await getStockValueReport(params);
      if (res.success) {
        setValueData(res.trend || []);
        setValueSummary(res.summary || {});
      }
    } catch { /* silent */ }
    finally { setValueLoading(false); }
  }, [valueRange, godownType]);

  const loadTopLow = useCallback(async () => {
    setTopLowLoading(true);
    try {
      const res = await getTopLowSellingProducts({
        days: salesDays,
        ...(godownType ? { godownType } : {}),
      });
      if (res.success) setTopLowData(res.data || { top10: [], low10: [] });
    } catch { /* silent */ }
    finally { setTopLowLoading(false); }
  }, [salesDays, godownType]);

  useEffect(() => { loadValueTrend(); }, [loadValueTrend]);
  useEffect(() => { loadTopLow(); }, [loadTopLow]);

  useEffect(() => {
    if (prevRefreshKeyRef.current === refreshKey) return;
    prevRefreshKeyRef.current = refreshKey;
    loadValueTrend();
    loadTopLow();
  }, [refreshKey, loadValueTrend, loadTopLow]);

  const pieData = useMemo(() => {
    const high = Number(stats.overStockCount) || 0;
    const low = Number(stats.lowStockCount) || 0;
    const out = Number(stats.outOfStockCount) || 0;
    return [
      { name: "High", alertType: "over", value: high },
      { name: "Low", alertType: "low", value: low },
      { name: "Out", alertType: "out", value: out },
    ];
  }, [stats.overStockCount, stats.lowStockCount, stats.outOfStockCount]);

  const pieTotal = pieData.reduce((s, d) => s + d.value, 0);
  const statusBars = useMemo(() => {
    if (!pieTotal) return [];
    return [...pieData]
      .map((d) => ({ ...d, pct: d.value / pieTotal }))
      .sort((a, b) => b.pct - a.pct);
  }, [pieData, pieTotal]);

  const donutData = useMemo(() => ([
    { key: "inward", name: "Inward Queue", tab: "inward", value: Number(stats.pendingInwardsCount) || 0 },
    { key: "so", name: "SO Queue", tab: "requestQueue", value: Number(stats.soQueueCount) || 0 },
  ]), [stats.pendingInwardsCount, stats.soQueueCount]);
  const donutTotal = donutData.reduce((s, d) => s + d.value, 0);
  const queueBars = useMemo(
    () => queueShareBars(stats.pendingInwardsCount, stats.soQueueCount),
    [stats.pendingInwardsCount, stats.soQueueCount]
  );

  const openQueueTab = (tab) => {
    if (tab === "inward" || tab === "requestQueue") {
      navigate(inventoryTabPath(godownSlug, tab));
    }
  };

  const openAlert = (alertType, title) => {
    setAlertPopup({ alertType, title });
  };

  const sellingByProduct = String(godownType || "").trim().toUpperCase() === "RX";
  const topSellingTitle = sellingByProduct ? "Top 10 Selling Products" : "Top 10 Selling Specs";
  const lowSellingTitle = sellingByProduct ? "Low 10 Selling Products" : "Low 10 Selling Specs";

  const renderSellingControls = (targetRef, filename, label) => (
    <div className="flex items-center gap-1.5">
      <Select value={salesDays} onValueChange={setSalesDays}>
        <SelectTrigger className="h-7 w-24 rounded-lg border-slate-200 bg-white text-xs text-slate-700">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="30">Last 30d</SelectItem>
          <SelectItem value="60">Last 60d</SelectItem>
          <SelectItem value="90">Last 90d</SelectItem>
        </SelectContent>
      </Select>
      <Button
        variant="ghost"
        size="icon"
        data-export-ignore
        className="h-7 w-7 text-slate-500 hover:text-slate-800"
        onClick={loadTopLow}
      >
        <RefreshCw className={`h-3.5 w-3.5 ${topLowLoading ? "animate-spin" : ""}`} />
      </Button>
      <ReportDownloadButton label={label} onClick={() => png(targetRef, filename)} />
    </div>
  );

  return (
    <div className="space-y-3">
      <DashboardWhiteCard className="group relative overflow-visible p-3">
        <ReportDownloadButton
          floating
          label="Download inventory KPIs"
          onClick={() => png(kpiRef, `inventory-${godownSlug}-kpis`)}
        />
        <div
          ref={kpiRef}
          className="grid grid-cols-2 items-stretch gap-2 py-2 md:grid-cols-3 xl:grid-cols-5"
        >
          {KPI_DEFS.map((def) => (
            <KpiCard key={def.key} def={def} stats={stats} isLoading={isLoading} />
          ))}
        </div>
      </DashboardWhiteCard>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-5 [&>*]:min-w-0">
        <div className="min-w-0 lg:col-span-2">
          <Section
            cardRef={statusRef}
            title="Stock status (High / Low / Out)"
            actions={
              <ReportDownloadButton
                label="Download stock status"
                onClick={() => png(statusRef, `inventory-${godownSlug}-stock-status`)}
              />
            }
          >
            {isLoading ? (
              <div className="flex h-48 items-center justify-center text-xs text-slate-400">
                Loading…
              </div>
            ) : pieTotal === 0 ? (
              <div className="flex h-48 items-center justify-center text-xs text-slate-400">
                No High / Low / Out specs
              </div>
            ) : (
              <div className="grid grid-cols-1 items-center gap-3 sm:grid-cols-2">
                <ResponsiveContainer width="100%" height={180}>
                  <PieChart>
                    <Pie
                      data={pieData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      outerRadius={70}
                      onClick={(entry) => {
                        const payload = entry?.payload || entry;
                        if (payload?.alertType) openAlert(payload.alertType, `${payload.name} stock`);
                      }}
                    >
                      {pieData.map((d) => (
                        <Cell key={d.name} fill={PIE_COLORS[d.name]} className="cursor-pointer" />
                      ))}
                    </Pie>
                    <Tooltip />
                    <Legend iconSize={10} wrapperStyle={{ fontSize: 11 }} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="space-y-2.5">
                  {statusBars.map((bar) => (
                    <button
                      key={bar.alertType}
                      type="button"
                      className="w-full text-left"
                      onClick={() => openAlert(bar.alertType, `${bar.name} stock`)}
                    >
                      <div className="mb-1 flex justify-between text-xs">
                        <span className="font-medium text-slate-800">{bar.name}</span>
                        <span className="text-slate-500">
                          {bar.value} · {Math.round(bar.pct * 100)}%
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.round(bar.pct * 100)}%`,
                            backgroundColor: PIE_COLORS[bar.name],
                          }}
                        />
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </Section>
        </div>

        <div className="min-w-0 lg:col-span-3">
          <Section
            cardRef={trendRef}
            title="Inward / Outward Quantity Trend"
            actions={
              <>
                {valueSummary.totalInwardValue != null && (
                  <div className="mr-1 flex gap-3 text-xs">
                    <button
                      type="button"
                      className="inline-flex cursor-pointer items-center gap-1 font-medium text-emerald-600 hover:underline"
                      onClick={() => navigate(transactionsPath, { state: { filterType: "INWARD_PO" } })}
                    >
                      <ArrowUpRight className="h-3 w-3" />
                      {formatCurrency(valueSummary.totalInwardValue)}
                    </button>
                    <button
                      type="button"
                      className="inline-flex cursor-pointer items-center gap-1 font-medium text-red-600 hover:underline"
                      onClick={() => navigate(transactionsPath, { state: { filterType: "OUTWARD_SALE" } })}
                    >
                      <ArrowDownRight className="h-3 w-3" />
                      {formatCurrency(valueSummary.totalOutwardValue)}
                    </button>
                  </div>
                )}
                <Select value={valueRange} onValueChange={setValueRange}>
                  <SelectTrigger className="h-7 w-32 rounded-lg border-slate-200 bg-white text-xs text-slate-700">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="7d">Last 7 Days</SelectItem>
                    <SelectItem value="15d">Last 15 Days</SelectItem>
                    <SelectItem value="30d">Last 30 Days</SelectItem>
                    <SelectItem value="60d">Last 60 Days</SelectItem>
                    <SelectItem value="90d">Last 90 Days</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  variant="ghost"
                  size="icon"
                  data-export-ignore
                  className="h-7 w-7 text-slate-500 hover:text-slate-800"
                  onClick={loadValueTrend}
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${valueLoading ? "animate-spin" : ""}`} />
                </Button>
                <ReportDownloadButton
                  label="Download inward/outward trend"
                  onClick={() => png(trendRef, `inventory-${godownSlug}-movement-trend`)}
                />
              </>
            }
          >
            {valueLoading ? (
              <div className="flex h-48 items-center justify-center text-xs text-slate-400">
                Loading chart…
              </div>
            ) : valueData.length === 0 ? (
              <div className="flex h-48 items-center justify-center text-xs text-slate-400">
                No transactions in this period
              </div>
            ) : (
              <ResponsiveContainer width="100%" height={200}>
                <AreaChart data={valueData} margin={{ top: 6, right: 8, left: -10, bottom: 0 }}>
                  <defs>
                    <linearGradient id="inGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="outGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#ef4444" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#ef4444" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="#eef2f6" vertical={false} />
                  <XAxis
                    dataKey="date"
                    tickFormatter={fmtDate}
                    tick={{ fontSize: 11, fill: "#94a3b8" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: "#94a3b8" }}
                    tickFormatter={(v) => v.toFixed(1)}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip content={<CUSTOM_TOOLTIP />} />
                  <Legend iconSize={10} wrapperStyle={{ fontSize: 11 }} />
                  <Area
                    type="monotone"
                    dataKey="inward"
                    name="Inward Qty"
                    stroke="#10b981"
                    fill="url(#inGrad)"
                    strokeWidth={2}
                    dot={false}
                  />
                  <Area
                    type="monotone"
                    dataKey="outward"
                    name="Outward Qty"
                    stroke="#ef4444"
                    fill="url(#outGrad)"
                    strokeWidth={2}
                    dot={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </Section>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 [&>*]:min-w-0">
        <Section
          cardRef={topSellingRef}
          title={topSellingTitle}
          actions={renderSellingControls(
            topSellingRef,
            `inventory-${godownSlug}-top-selling`,
            "Download top selling"
          )}
        >
          <SellingList
            rows={topLowData.top10 || []}
            barClass="bg-emerald-500"
            emptyLabel="No sales data for this period"
            loading={topLowLoading}
            productGrain={sellingByProduct}
          />
        </Section>

        <Section
          cardRef={lowSellingRef}
          title={lowSellingTitle}
          actions={renderSellingControls(
            lowSellingRef,
            `inventory-${godownSlug}-low-selling`,
            "Download low selling"
          )}
        >
          <SellingList
            rows={topLowData.low10 || []}
            barClass="bg-red-400"
            emptyLabel="No sales data for this period"
            loading={topLowLoading}
            productGrain={sellingByProduct}
          />
        </Section>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-5 [&>*]:min-w-0">
        <div className="min-w-0 lg:col-span-3">
          <Section
            cardRef={queueRef}
            title="Inward vs SO Queue"
            actions={
              <ReportDownloadButton
                label="Download queue split"
                onClick={() => png(queueRef, `inventory-${godownSlug}-queue-split`)}
              />
            }
          >
            {isLoading ? (
              <div className="flex h-40 items-center justify-center text-xs text-slate-400">
                Loading…
              </div>
            ) : donutTotal === 0 ? (
              <div className="flex h-40 items-center justify-center text-xs text-slate-400">
                No pending inwards or SO queue items
              </div>
            ) : (
              <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-2">
                <ResponsiveContainer width="100%" height={200}>
                  <PieChart>
                    <Pie
                      data={donutData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={50}
                      outerRadius={75}
                      onClick={(entry) => {
                        const payload = entry?.payload || entry;
                        if (payload?.tab) openQueueTab(payload.tab);
                      }}
                    >
                      {donutData.map((d) => (
                        <Cell key={d.key} fill={DONUT_COLORS[d.key]} className="cursor-pointer" />
                      ))}
                    </Pie>
                    <Tooltip />
                    <Legend iconSize={10} wrapperStyle={{ fontSize: 11 }} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="space-y-2.5">
                  {queueBars.map((bar) => (
                    <button
                      key={bar.key}
                      type="button"
                      className="w-full text-left"
                      onClick={() => openQueueTab(bar.tab)}
                    >
                      <div className="mb-1 flex justify-between text-xs">
                        <span className="font-medium text-slate-800">{bar.name}</span>
                        <span className="text-slate-500">
                          {bar.value} · {Math.round(bar.pct * 100)}%
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.round(bar.pct * 100)}%`,
                            backgroundColor: DONUT_COLORS[bar.key],
                          }}
                        />
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </Section>
        </div>

        <div className="min-w-0 lg:col-span-2">
          <Section
            cardRef={summaryRef}
            title="Stock Summary"
            actions={
              <ReportDownloadButton
                label="Download stock summary"
                onClick={() => png(summaryRef, `inventory-${godownSlug}-stock-summary`)}
              />
            }
          >
            {isLoading ? (
              <div className="flex h-40 items-center justify-center text-xs text-slate-400">
                Loading…
              </div>
            ) : (
              <div>
                <SummaryRow label="Products" value={stats.productCount ?? 0} />
                <SummaryRow label="Locations" value={stats.locationCount ?? 0} />
                <SummaryRow label="Trays" value={stats.trayCount ?? 0} />
                <SummaryRow label="Stock units" value={stats.totalStockUnits ?? stats.specQty ?? 0} />
                <SummaryRow label="Total value" value={formatCurrency(stats.totalValue ?? 0)} />
              </div>
            )}
          </Section>
        </div>
      </div>

      <DashboardWhiteCard className="group relative overflow-visible p-3">
        <ReportDownloadButton
          floating
          label="Download cycle count"
          onClick={() => png(cycleRef, `inventory-${godownSlug}-cycle-count`)}
        />
        <div ref={cycleRef}>
          <button
            type="button"
            className={cn(
              "w-full rounded-2xl border p-4 text-left shadow-none",
              DASHBOARD_CARD.blue,
              DASHBOARD_CARD_INTERACTIVE
            )}
            onClick={() => navigate(`${inventoryTabPath(godownSlug, "audit")}#cycle-count`)}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900">Cycle count</p>
                {isLoading ? (
                  <p className="mt-1 text-lg font-semibold text-slate-900">—</p>
                ) : (
                  <>
                    <p className="mt-1 text-lg font-semibold text-slate-900">
                      {stats.cycleCount?.completionPct ?? 0}% complete
                      <span className="ml-2 text-xs font-normal text-slate-500">
                        {stats.cycleCount?.accuracyPct == null
                          ? "Accuracy —"
                          : `${stats.cycleCount.accuracyPct}% accuracy`}
                      </span>
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500">
                      Matched {stats.cycleCount?.matched ?? 0} · Variance {stats.cycleCount?.variance ?? 0} · Pending
                      recount {stats.cycleCount?.pendingRecount ?? 0}
                      {stats.cycleCount?.sessionNo ? ` · ${stats.cycleCount.sessionNo}` : ""}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Trays {stats.cycleCount?.traysCounted ?? 0}/{stats.cycleCount?.traysInScope ?? 0}
                    </p>
                  </>
                )}
              </div>
              <DashboardIconChip icon={ClipboardList} tone="blue" />
            </div>
          </button>
        </div>
      </DashboardWhiteCard>

      <Dialog open={Boolean(alertPopup)} onOpenChange={(open) => { if (!open) setAlertPopup(null); }}>
        <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{alertPopup?.title || "Spec alerts"}</DialogTitle>
            <DialogDescription>
              Product, SPH / CYL / ADD, and spec quantity
              {alertPopup?.alertType === "low" || alertPopup?.alertType === "out"
                ? ". Grouped by product — select a product to include all its specs, then Raise PO at min qty."
                : "."}
            </DialogDescription>
          </DialogHeader>
          {alertPopup && (
            <InventoryAlertList
              godownType={godownType}
              alertType={alertPopup.alertType}
              title={alertPopup.title}
              limit={50}
              compact
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

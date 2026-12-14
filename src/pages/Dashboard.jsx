import { useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Ban,
  Boxes,
  CheckCircle2,
  ChevronRight,
  CircleDollarSign,
  ClipboardList,
  Clock,
  FileText,
  Package,
  PackageCheck,
  Percent,
  ShieldCheck,
  ShoppingCart,
  TrendingUp,
  Truck,
  UserPlus,
  Users,
  Wallet,
  Wrench,
  Zap,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { getDashboardSummary } from "@/services/dashboard";
import { downloadExcel } from "@/pages/Accounting/FinancialReports/reportExport";
import { downloadReportPng, ReportDownloadButton } from "@/pages/Accounting/FinancialReports/reportPng";
import { InvoiceStatusBadge } from "@/pages/Billing/InvoiceCard";
import FinanceDashboardMain from "@/pages/Accounting/FinanceDashboard/FinanceDashboardMain";
import {
  appliedDashboardRange,
  currentFinancialYear,
  DashboardPaneSwitch,
  DashboardRangeControls,
  financialYearChoices,
  financialYearFromStart,
} from "@/pages/dashboardDateRange";

const LINKS = {
  customers: "/sales/customers",
  orders: "/sales/orders",
  draft: "/sales/orders?status=DRAFT",
  poRaised: "/sales/orders?status=PO_RAISED",
  dispatched: "/sales/orders?status=DISPATCHED",
  purchaseOrders: "/masters/purchase-orders",
  finance: "/accounts/finance-dashboard",
  inventory: "/inventory/stock/dashboard",
  preQc: "/pre-qc/operator",
  fitting: "/fitting/operator",
  postQc: "/quality/operator",
  dispatch: "/dispatch",
  invoices: "/accounts/billing-and-invoicing",
};

const CHIP = {
  blue: "bg-white text-blue-600",
  violet: "bg-white text-violet-600",
  green: "bg-white text-emerald-600",
  amber: "bg-white text-amber-600",
  red: "bg-white text-red-600",
  teal: "bg-white text-teal-600",
};

const CARD = {
  blue: "border-blue-100 bg-blue-50",
  violet: "border-violet-100 bg-violet-50",
  green: "border-emerald-100 bg-emerald-50",
  amber: "border-amber-100 bg-amber-50",
  red: "border-red-100 bg-red-50",
  teal: "border-teal-100 bg-teal-50",
};

const LIST_MAX = 7;
const MONTH_LABELS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const PERF_SELECT = "h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-800";

function calendarYearChoices(today = new Date()) {
  const current = today.getFullYear();
  const years = [];
  for (let year = current - 4; year <= current + 1; year += 1) years.push(year);
  return years;
}

function localIsoToday(today = new Date()) {
  const month = String(today.getMonth() + 1).padStart(2, "0");
  const day = String(today.getDate()).padStart(2, "0");
  return `${today.getFullYear()}-${month}-${day}`;
}

const LAB_STEPS = [
  { key: "draft", title: "Draft", field: "draft", href: LINKS.draft, icon: FileText, tone: "blue" },
  { key: "poRaised", title: "PO raised", field: "poRaised", href: LINKS.poRaised, icon: ShoppingCart, tone: "violet" },
  { key: "preQc", title: "Pre-QC", field: "preQc", href: LINKS.preQc, icon: ShieldCheck, tone: "teal" },
  { key: "fitting", title: "Fitting", field: "fitting", href: LINKS.fitting, icon: Wrench, tone: "amber" },
  { key: "postQc", title: "Post-QC", field: "postQc", href: LINKS.postQc, icon: CheckCircle2, tone: "green" },
  { key: "dispatchReady", title: "Dispatch ready", field: "dispatchReady", href: LINKS.dispatch, icon: PackageCheck, tone: "blue" },
  { key: "dispatched", title: "Dispatched", field: "dispatched", href: LINKS.dispatched, icon: Truck, tone: "teal" },
];

function formatInr(value) {
  return `₹${Number(value || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

function formatCount(value) {
  return Number(value || 0).toLocaleString("en-IN");
}

function formatRatio(ratio) {
  const n = Number(ratio);
  if (!Number.isFinite(n)) return "0%";
  return `${(n * 100).toLocaleString("en-IN", { maximumFractionDigits: 1 })}%`;
}

function IconChip({ icon: Icon, tone = "blue", onColor = false }) {
  return (
    <span className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${onColor ? "bg-white/25 text-white" : CHIP[tone]}`}>
      <Icon className="h-4 w-4" strokeWidth={1.75} />
    </span>
  );
}

function WhiteCard({ className = "", children }) {
  return (
    <div className={`rounded-2xl border border-slate-200/80 bg-white shadow-[0_8px_24px_rgba(15,23,42,0.06)] ${className}`}>
      {children}
    </div>
  );
}

function TextLink({ to, children = "View details", onColor = false }) {
  return (
    <Link
      to={to}
      className={`inline-flex items-center gap-0.5 text-xs font-medium ${onColor ? "text-white/90 hover:text-white" : "text-blue-600 hover:text-blue-700"}`}
    >
      {children}
      <span aria-hidden="true">›</span>
    </Link>
  );
}

function Delta({ value }) {
  if (value == null) {
    return <p className="mt-auto pt-2 text-right text-[11px] font-medium text-orange-300">No earlier amount to compare</p>;
  }
  const up = Number(value) >= 0;
  const Icon = up ? ArrowUp : ArrowDown;
  return (
    <p className={`inline-flex items-center justify-end gap-0.5 text-[11px] font-medium ${up ? "text-emerald-600" : "text-red-500"}`}>
      <Icon className="h-3 w-3" />
      {Math.abs(Number(value)).toFixed(1)}%
    </p>
  );
}

function KpiCard({ icon, tone, value, label, hint, href }) {
  return (
    <Link to={href} className={`flex h-full flex-col rounded-2xl border p-4 shadow-none relative transition duration-200 hover:z-10 hover:scale-[1.03] hover:shadow-[0_14px_32px_rgba(15,23,42,0.28)] ${CARD[tone]}`}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-bold leading-tight text-slate-900">{label}</p>
        <IconChip icon={icon} tone={tone} />
      </div>
      <p className="mt-1 text-lg font-semibold leading-tight tracking-tight text-slate-900">{value}</p>
      {hint ? <p className="mt-1 text-[11px] leading-tight text-slate-500">{hint}</p> : null}
    </Link>
  );
}

function FlowCard({ icon, tone, title, value, description, href }) {
  return (
    <Link to={href} className={`flex h-full min-h-[112px] flex-col rounded-2xl border p-4 shadow-none relative transition duration-200 hover:z-10 hover:scale-[1.03] hover:shadow-[0_14px_32px_rgba(15,23,42,0.28)] ${CARD[tone]}`}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-bold leading-tight text-slate-900">{title}</p>
        <IconChip icon={icon} tone={tone} />
      </div>
      <p className="flex flex-1 items-center text-xl font-semibold leading-none text-slate-900">{value}</p>
      {description ? <p className="text-[11px] leading-tight text-slate-500">{description}</p> : null}
    </Link>
  );
}

function PanelTitle({ title, to, extra }) {
  return (
    <div className="mb-2 flex items-center justify-between gap-2">
      <h2 className="text-sm font-bold text-slate-900">{title}</h2>
      <div className="flex items-center gap-2">
        {extra}
        {to ? <TextLink to={to}>View more</TextLink> : null}
      </div>
    </div>
  );
}

function OperationsHome() {
  const [searchParams] = useSearchParams();
  const range = appliedDashboardRange(searchParams);
  const [chartMode, setChartMode] = useState("daily");
  const [calYear, setCalYear] = useState(() => new Date().getFullYear());
  const [calMonth, setCalMonth] = useState(() => new Date().getMonth() + 1);
  const [fyStart, setFyStart] = useState(() => currentFinancialYear().startYear);
  const perfParams = chartMode === "monthly"
    ? { perfMode: "monthly", perfYear: fyStart }
    : { perfMode: chartMode, perfYear: calYear, perfMonth: calMonth };
  const periodCaption = chartMode === "monthly"
    ? financialYearFromStart(Number(fyStart)).label
    : new Date(calYear, calMonth - 1, 1).toLocaleDateString("en-IN", { month: "long", year: "numeric" });
  const previousPeriodLabel = chartMode === "monthly" ? "Previous financial year" : "Previous month";
  const selectedPeriodLabel = chartMode === "monthly" ? "This financial year" : "This month";
  const customerId = searchParams.get("customerId") || "";
  const productId = searchParams.get("productId") || "";
  const selection = {
    ...(customerId ? { customerId } : {}),
    ...(productId ? { productId } : {}),
  };

  const { data: summaryRes, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ["dashboard-summary", range.from, range.to, customerId, productId, perfParams.perfMode, perfParams.perfYear, perfParams.perfMonth ?? null],
    queryFn: () => getDashboardSummary({ from: range.from, to: range.to, ...selection, ...perfParams }),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

  const summary = summaryRes?.data;
  const sales = summary?.sales;
  const performance = sales?.performance;
  const chartRows = performance?.points || [];
  const loading = isLoading && !summary;
  const dash = (value) => (loading ? "—" : value);
  const kpiRef = useRef(null);
  const salesPerfRef = useRef(null);
  const analyticsRef = useRef(null);
  const salesReportRef = useRef(null);
  const stockKpiRef = useRef(null);
  const deliveryRef = useRef(null);
  const labRef = useRef(null);

  const exportList = async (kind) => {
    const res = await getDashboardSummary({ from: range.from, to: range.to, ...selection, ...perfParams }, { exportLists: true });
    const data = res?.data;
    if (!data) return;
    const daySales = data.sales || {};
    if (kind === "customers") {
      downloadExcel({
        filename: `customer-ranking-${range.from}_${range.to}`,
        sheetName: "Customer ranking",
        headers: ["Customer", "Amount"],
        rows: (data.customers?.top || []).map((row) => [row.customerName, row.amount]),
      });
    } else if (kind === "products") {
      downloadExcel({
        filename: `top-products-${range.from}_${range.to}`,
        sheetName: "Top products",
        headers: ["Product", "Revenue"],
        rows: (daySales.products || []).map((row) => [row.name, row.revenue]),
      });
    } else if (kind === "invoices") {
      downloadExcel({
        filename: `top-invoices-${range.from}_${range.to}`,
        sheetName: "Invoices",
        headers: ["Invoice", "Customer", "Amount", "Status"],
        rows: (daySales.top5 || []).map((row) => [row.invoiceNo, row.customerName || "", row.totalAmount, row.status]),
      });
    } else if (kind === "shortages") {
      downloadExcel({
        filename: `powers-under-minimum-${localIsoToday()}`,
        sheetName: "Shortages",
        headers: ["Product", "Godown", "Sph", "Cyl", "Add", "Qty", "Min", "State"],
        rows: (data.stock?.shortages || []).map((row) => [
          row.lensName,
          row.godownType,
          row.sph,
          row.cyl,
          row.add,
          row.specQty,
          row.minQty,
          row.type === "out" ? "Out" : "Low",
        ]),
      });
    } else if (kind === "pos") {
      downloadExcel({
        filename: `open-purchase-orders-${localIsoToday()}`,
        sheetName: "Open POs",
        headers: ["Number", "Supplier", "Value", "Expected", "Status"],
        rows: (data.purchaseOrders?.rows || []).map((row) => [
          row.number,
          row.supplier,
          row.totalValue,
          row.expectedDeliveryDate || "",
          row.statusLabel,
        ]),
      });
    } else if (kind === "watchlist") {
      downloadExcel({
        filename: `watchlist-90-day-${localIsoToday()}`,
        sheetName: "Watchlist",
        headers: ["Customer", "Invoice", "Due", "Days", "Balance"],
        rows: (data.watchlist?.rows || []).map((row) => [
          row.customerName,
          row.invoiceNo,
          row.dueDate,
          row.daysPastDue,
          row.balance,
        ]),
      });
    }
  };

  const png = (nodeRef, filename, asOf = range.to) => downloadReportPng(nodeRef.current, { filename, asOf });

  return (
    <div className="flex-1 space-y-3 bg-[#f3f5f9] px-3 pb-16 pt-3 sm:px-4 sm:pb-24 sm:pt-3">
      <div className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">Operation Dashboard</h1>
            <p className="mt-0.5 text-xs text-slate-500">
              Sales, collections, stock, purchase orders, and the lab for the selected range.
            </p>
          </div>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <DashboardPaneSwitch />
          <DashboardRangeControls onRefresh={() => refetch()} refreshing={isFetching} />
        </div>
      </div>

      {isError ? (
        <p className="text-sm text-red-600">The operations summary could not be loaded.</p>
      ) : null}
      {isFetching && summary ? (
        <p className="text-[11px] text-slate-400">Refreshing {range.from} to {range.to}…</p>
      ) : null}

      {loading ? <OpsSkeleton /> : (
      <>
      <WhiteCard className="group relative overflow-visible p-3">
      <ReportDownloadButton floating label="Download KPI strip" onClick={() => png(kpiRef, "operation-kpis")} />
      <div ref={kpiRef} className="grid grid-cols-2 items-stretch gap-2 py-2 lg:grid-cols-6">
        <KpiCard
          icon={Users}
          tone="blue"
          value={dash(formatCount(summary?.customers?.active))}
          label="Active customers"
          href={LINKS.customers}
        />
        <KpiCard
          icon={Package}
          tone="violet"
          value={dash(formatCount(summary?.stock?.productCount))}
          label="Stock products"
          href={LINKS.inventory}
        />
        <KpiCard
          icon={ShoppingCart}
          tone="amber"
          value={dash(formatCount(summary?.purchaseOrders?.pendingInRange))}
          label="Pending purchase orders"
          hint="Draft and partially received in this range"
          href={LINKS.purchaseOrders}
        />
        <KpiCard
          icon={FileText}
          tone="green"
          value={dash(formatCount(summary?.rxThisMonth))}
          label="RX orders"
          hint="Prescription orders"
          href={LINKS.orders}
        />
        <KpiCard
          icon={Wallet}
          tone="red"
          value={dash(formatInr(summary?.outstanding?.amount))}
          label="Outstanding"
          hint="Unpaid on issued and partly paid bills"
          href={LINKS.finance}
        />
        <KpiCard
          icon={TrendingUp}
          tone="teal"
          value={dash(formatInr(sales?.thisMonth))}
          label="Sales"
          hint={loading ? null : `Previous period ${formatInr(sales?.lastMonth)}`}
          href={LINKS.invoices}
        />
      </div>
      </WhiteCard>

      <div className="grid grid-cols-1 items-stretch gap-2 xl:grid-cols-12 [&>*]:min-w-0">
        <WhiteCard className="flex h-full flex-col p-3 xl:col-span-5">
          <div ref={analyticsRef}>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900">Customer analytics</h2>
            <div className="flex items-center gap-2">
              <ReportDownloadButton label="Download customer analytics" onClick={() => png(analyticsRef, "customer-analytics")} />
              <TextLink to={LINKS.customers}>View more</TextLink>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Link to={LINKS.finance} className={`flex flex-col rounded-lg border p-3 relative transition duration-200 hover:z-10 hover:scale-[1.03] hover:shadow-[0_14px_32px_rgba(15,23,42,0.28)] ${CARD.amber}`}>
              <div className="flex items-start justify-between gap-2">
                <p className="text-xs font-bold text-slate-900">Overdue</p>
                <IconChip icon={AlertTriangle} tone="amber" />
              </div>
              <p className="mt-1 text-base font-semibold leading-tight text-slate-900">{dash(formatInr(summary?.overdue?.amount))}</p>
              <p className="text-[11px] text-slate-500">
                {loading ? "Customers" : `${formatCount(summary?.overdue?.customers)} customers`}
              </p>
            </Link>
            <Link to={LINKS.finance} className={`flex flex-col rounded-lg border p-3 relative transition duration-200 hover:z-10 hover:scale-[1.03] hover:shadow-[0_14px_32px_rgba(15,23,42,0.28)] ${CARD.teal}`}>
              <div className="flex items-start justify-between gap-2">
                <p className="text-xs font-bold text-slate-900">Collection</p>
                <IconChip icon={Percent} tone="teal" />
              </div>
              <p className="mt-1 text-base font-semibold leading-tight text-slate-900">{dash(formatRatio(summary?.collection?.percent))}</p>
              <p className="text-[11px] text-slate-500">
                {loading
                  ? "Received of target"
                  : `${formatInr(summary?.collection?.actual)} of ${formatInr(summary?.collection?.target)}`}
              </p>
            </Link>
            <Link to={LINKS.customers} className={`flex flex-col rounded-lg border p-3 relative transition duration-200 hover:z-10 hover:scale-[1.03] hover:shadow-[0_14px_32px_rgba(15,23,42,0.28)] sm:col-span-2 ${CARD.blue}`}>
              <div className="flex items-start justify-between gap-2">
                <p className="text-xs font-bold text-slate-900">New / returning</p>
                <IconChip icon={UserPlus} tone="blue" />
              </div>
              <p className="mt-1 text-base font-semibold leading-tight text-slate-900">
                {dash(formatCount(summary?.customers?.new))}
                <span className="mx-1 font-normal text-slate-300">/</span>
                {dash(formatCount(summary?.customers?.returning))}
              </p>
            </Link>
          </div>
          </div>
          <div className="mt-2">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">Customer ranking</h3>
              <div className="flex items-center gap-2">
                <ReportDownloadButton label="Download customer ranking" onClick={() => exportList("customers")} />
                <TextLink to={LINKS.customers} />
              </div>
            </div>
            {loading ? (
              <p className="text-xs text-slate-400">Loading…</p>
            ) : (summary?.customers?.top || []).length === 0 ? (
              <p className="text-xs text-slate-400">No billed customers in this range</p>
            ) : (
              <div className="space-y-2">
                {summary.customers.top.slice(0, 5).map((customer, index) => (
                  <div key={customer.customerId} className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2 last:border-0">
                    <p className="min-w-0 truncate text-xs text-slate-700">
                      <span className="mr-2 text-slate-400">{index + 1}.</span>
                      {customer.customerName}
                    </p>
                    <p className="shrink-0 text-xs font-semibold text-slate-900">{formatInr(customer.amount)}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </WhiteCard>

        <WhiteCard className="flex h-full flex-col p-3 xl:col-span-7">
          <div ref={salesPerfRef} className="flex h-full flex-col">
          <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Sales performance</h2>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-full bg-slate-100 p-0.5">
                  {[
                    ["daily", "Daily"],
                    ["weekly", "Weekly"],
                    ["monthly", "Monthly"],
                  ].map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={chartMode === key}
                      onClick={() => setChartMode(key)}
                      className={`rounded-full px-3 py-1 text-xs font-medium ${
                        chartMode === key ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {chartMode === "monthly" ? (
                  <label className="flex items-center gap-1 text-[11px] font-medium text-slate-500">
                    Financial year
                    <select
                      aria-label="Sales financial year"
                      value={fyStart}
                      onChange={(event) => setFyStart(Number(event.target.value))}
                      className={PERF_SELECT}
                    >
                      {financialYearChoices().map((year) => (
                        <option key={year} value={year}>{financialYearFromStart(year).label}</option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <>
                    <label className="flex items-center gap-1 text-[11px] font-medium text-slate-500">
                      Year
                      <select
                        aria-label="Sales year"
                        value={calYear}
                        onChange={(event) => setCalYear(Number(event.target.value))}
                        className={PERF_SELECT}
                      >
                        {calendarYearChoices().map((year) => (
                          <option key={year} value={year}>{year}</option>
                        ))}
                      </select>
                    </label>
                    <label className="flex items-center gap-1 text-[11px] font-medium text-slate-500">
                      Month
                      <select
                        aria-label="Sales month"
                        value={calMonth}
                        onChange={(event) => setCalMonth(Number(event.target.value))}
                        className={PERF_SELECT}
                      >
                        {MONTH_LABELS.map((label, index) => (
                          <option key={label} value={index + 1}>{label}</option>
                        ))}
                      </select>
                    </label>
                  </>
                )}
              </div>
            </div>
            <div className="flex items-start gap-2">
            <div className="text-right">
              <p className="text-[11px] text-slate-400">{periodCaption}</p>
              <p className="text-sm font-semibold text-slate-900">{dash(formatInr(performance?.total))}</p>
            </div>
            <ReportDownloadButton label="Download sales performance" onClick={() => png(salesPerfRef, "sales-performance", performance?.to)} />
            </div>
          </div>
          {loading ? (
            <Skeleton className="mt-2 min-h-36 flex-1 rounded-xl" />
          ) : (
            <div className="mt-2 min-h-36 flex-1">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartRows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="dashboardSalesFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#3b82f6" stopOpacity={0.28} />
                      <stop offset="100%" stopColor="#3b82f6" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="#eef2f6" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} interval="preserveStartEnd" />
                  <YAxis
                    tick={{ fontSize: 11, fill: "#94a3b8" }}
                    axisLine={false}
                    tickLine={false}
                    width={44}
                    tickFormatter={(value) => {
                      const n = Number(value) || 0;
                      if (Math.abs(n) >= 100000) return `${Math.round(n / 1000)}k`;
                      return n;
                    }}
                  />
                  <Tooltip formatter={(value) => formatInr(value)} />
                  <Area type="monotone" dataKey="amount" stroke="#3b82f6" strokeWidth={2} fill="url(#dashboardSalesFill)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
          <div className="mt-auto grid grid-cols-1 gap-2 pt-2 sm:grid-cols-2">
            <Link to={LINKS.invoices} className={`flex h-full flex-col rounded-xl border p-3 relative transition duration-200 hover:z-10 hover:scale-[1.03] hover:shadow-[0_14px_32px_rgba(15,23,42,0.28)] ${CARD.teal}`}>
              <p className="text-xs font-bold text-slate-900">{selectedPeriodLabel}</p>
              <p className="text-base font-semibold leading-tight text-slate-900">{dash(formatInr(performance?.total))}</p>
              <p className="text-[11px] text-slate-500">
                {loading ? previousPeriodLabel : `${previousPeriodLabel} ${formatInr(performance?.previousTotal)}`}
              </p>
              {loading ? null : <Delta value={performance?.changePercent} />}
            </Link>
            <Link to={LINKS.invoices} className={`flex h-full flex-col rounded-xl border p-3 relative transition duration-200 hover:z-10 hover:scale-[1.03] hover:shadow-[0_14px_32px_rgba(15,23,42,0.28)] ${CARD.green}`}>
              <p className="text-xs font-bold text-slate-900">{previousPeriodLabel}</p>
              <p className="text-base font-semibold leading-tight text-slate-900">{dash(formatInr(performance?.previousTotal))}</p>
              <p className="text-[11px] text-slate-500">Compared with {selectedPeriodLabel.toLowerCase()}</p>
            </Link>
          </div>
          </div>
        </WhiteCard>
      </div>

      <WhiteCard className="p-3">
        <div ref={salesReportRef}>
          <PanelTitle
            title="Sales report"
            to={LINKS.orders}
            extra={<ReportDownloadButton label="Download sales report" onClick={() => png(salesReportRef, "sales-report")} />}
          />
          <div className="grid grid-cols-2 items-stretch gap-2 lg:grid-cols-5">
            <KpiCard
              icon={TrendingUp}
              tone="teal"
              value={dash(formatInr(sales?.today))}
              label="Sales on the end date"
              hint={loading ? null : `Previous day ${formatInr(sales?.yesterday)}`}
              href={LINKS.invoices}
            />
            <KpiCard
              icon={CircleDollarSign}
              tone="green"
              value={dash(formatInr(sales?.thisMonth))}
              label="Sales"
              hint={loading ? null : `Previous period ${formatInr(sales?.lastMonth)}`}
              href={LINKS.invoices}
            />
            <KpiCard
              icon={ClipboardList}
              tone="blue"
              value={dash(formatCount(summary?.ordersThisMonth))}
              label="Orders"
              href={LINKS.orders}
            />
            <KpiCard
              icon={Wallet}
              tone="violet"
              value={dash(formatInr(summary?.averageOrderValue))}
              label="Average order value"
              hint="Range sales ÷ orders"
              href={LINKS.orders}
            />
            <KpiCard
              icon={Ban}
              tone="red"
              value={dash(formatCount(summary?.cancelledOrders))}
              label="Cancelled orders"
              href={LINKS.orders}
            />
          </div>
        </div>
      </WhiteCard>

      <div className="grid grid-cols-2 items-stretch gap-2 [&>*]:min-w-0">
        <WhiteCard className="h-full min-w-0 p-3">
          <PanelTitle
            title="Top product"
            to={LINKS.inventory}
            extra={<ReportDownloadButton label="Download top products" onClick={() => exportList("products")} />}
          />
          {loading ? (
            <p className="text-xs text-slate-400">Loading…</p>
          ) : sales?.topProduct ? (
            <div className="flex items-start gap-3">
              <IconChip icon={Package} tone="violet" />
              <div>
                <p className="text-sm font-semibold text-slate-900">{sales.topProduct.name}</p>
                <p className="text-lg font-semibold leading-tight text-slate-900">{formatInr(sales.topProduct.revenue)}</p>
                <p className="text-[11px] text-slate-400">Selected range</p>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-400">No product sales in this range</p>
          )}
        </WhiteCard>

        <WhiteCard className="h-full p-3">
          <PanelTitle
            title="Top 5 invoices"
            to={LINKS.invoices}
            extra={<ReportDownloadButton label="Download invoices" onClick={() => exportList("invoices")} />}
          />
          {loading ? (
            <p className="text-xs text-slate-400">Loading…</p>
          ) : (sales?.top5 || []).length === 0 ? (
            <p className="text-xs text-slate-400">No invoices in this range</p>
          ) : (
            <div className="space-y-2">
              {sales.top5.map((sale) => (
                <div key={sale.invoiceNo} className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2 last:border-0">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-800">{sale.invoiceNo}</p>
                    <p className="text-[11px] text-slate-400">{sale.customerName || "—"}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-slate-900">{formatInr(sale.totalAmount)}</span>
                    <InvoiceStatusBadge status={sale.status} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </WhiteCard>
      </div>

      <WhiteCard className="p-3">
      <div ref={stockKpiRef}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-slate-900">Stock Report</h2>
        <ReportDownloadButton label="Download stock report" onClick={() => png(stockKpiRef, "stock-report", localIsoToday())} />
      </div>
      <div className="grid grid-cols-2 items-stretch gap-2 py-2 lg:grid-cols-5">
        <KpiCard icon={Boxes} tone="blue" value={dash(formatCount(summary?.stock?.productCount))} label="Stock products" href={LINKS.inventory} />
        <KpiCard icon={Package} tone="violet" value={dash(formatCount(summary?.stock?.units))} label="Stock units" href={LINKS.inventory} />
        <KpiCard icon={AlertTriangle} tone="amber" value={dash(formatCount(summary?.stock?.low))} label="Low stock" hint="Under minimum" href={LINKS.inventory} />
        <KpiCard icon={Ban} tone="red" value={dash(formatCount(summary?.stock?.out))} label="Out of stock" hint="Quantity zero" href={LINKS.inventory} />
        <KpiCard icon={TrendingUp} tone="teal" value={dash(formatCount(summary?.stock?.over))} label="Over stock" hint="Over maximum" href={LINKS.inventory} />
      </div>
      </div>
      </WhiteCard>

      <div className="grid grid-cols-2 items-stretch gap-2 [&>*]:min-w-0">
        <WhiteCard className="h-full min-w-0 p-3">
          <PanelTitle
            title="Powers under minimum"
            to={LINKS.inventory}
            extra={<ReportDownloadButton label="Download powers under minimum" onClick={() => exportList("shortages")} />}
          />
          {loading ? (
            <p className="text-xs text-slate-400">Loading…</p>
          ) : (summary?.stock?.shortages || []).length === 0 ? (
            <p className="text-xs text-slate-400">No powers are under minimum</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-slate-400">
                    <th className="py-1 pr-2 font-medium">Product</th>
                    <th className="py-1 pr-2 font-medium">Godown</th>
                    <th className="py-1 pr-2 font-medium">Sph</th>
                    <th className="py-1 pr-2 font-medium">Cyl</th>
                    <th className="py-1 pr-2 font-medium">Add</th>
                    <th className="py-1 pr-2 font-medium">Qty</th>
                    <th className="py-1 pr-2 font-medium">Min</th>
                    <th className="py-1 font-medium">State</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.stock.shortages.map((row) => (
                    <tr key={row.id} className="border-t border-slate-100">
                      <td className="py-1.5 pr-2">
                        <Link to={LINKS.inventory} className="font-medium text-blue-600 hover:text-blue-700">
                          {row.lensName}
                        </Link>
                      </td>
                      <td className="py-1.5 pr-2 text-slate-700">{row.godownType}</td>
                      <td className="py-1.5 pr-2 text-slate-700">{row.sph}</td>
                      <td className="py-1.5 pr-2 text-slate-700">{row.cyl}</td>
                      <td className="py-1.5 pr-2 text-slate-700">{row.add}</td>
                      <td className="py-1.5 pr-2 text-slate-700">{formatCount(row.specQty)}</td>
                      <td className="py-1.5 pr-2 text-slate-700">{formatCount(row.minQty)}</td>
                      <td className="py-1.5 text-slate-700">{row.type === "out" ? "Out" : "Low"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </WhiteCard>

        <WhiteCard className="h-full min-w-0 p-3">
          <PanelTitle
            title="Open purchase orders"
            to={LINKS.purchaseOrders}
            extra={<ReportDownloadButton label="Download open purchase orders" onClick={() => exportList("pos")} />}
          />
          {loading ? (
            <p className="text-xs text-slate-400">Loading…</p>
          ) : (summary?.purchaseOrders?.rows || []).length === 0 ? (
            <p className="text-xs text-slate-400">No draft or partially received purchase orders</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-slate-400">
                    <th className="py-1 pr-2 font-medium">Number</th>
                    <th className="py-1 pr-2 font-medium">Supplier</th>
                    <th className="py-1 pr-2 font-medium">Value</th>
                    <th className="py-1 pr-2 font-medium">Expected</th>
                    <th className="py-1 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.purchaseOrders.rows.map((row) => (
                    <tr key={row.id} className="border-t border-slate-100">
                      <td className="py-1.5 pr-2 font-medium text-slate-800">{row.number}</td>
                      <td className="py-1.5 pr-2 text-slate-700">{row.supplier}</td>
                      <td className="py-1.5 pr-2 text-slate-700">{formatInr(row.totalValue)}</td>
                      <td className="py-1.5 pr-2 text-slate-700">{row.expectedDeliveryDate || "—"}</td>
                      <td className="py-1.5 text-slate-700">{row.statusLabel}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="mt-2 grid grid-cols-3 gap-2 border-t border-slate-100 pt-2">
            <Link to={LINKS.purchaseOrders} className="block">
              <p className="text-sm font-semibold text-slate-900">{dash(formatCount(summary?.purchaseOrders?.count))}</p>
              <p className="text-[11px] text-slate-400">Open orders</p>
            </Link>
            <Link to={LINKS.purchaseOrders} className="block">
              <p className="text-sm font-semibold text-slate-900">{dash(formatInr(summary?.purchaseOrders?.pendingValue))}</p>
              <p className="text-[11px] text-slate-400">Pending value</p>
            </Link>
            <Link to={LINKS.purchaseOrders} className="block">
              <p className="text-sm font-semibold text-slate-900">{dash(formatCount(summary?.purchaseOrders?.expectedThisWeek))}</p>
              <p className="text-[11px] text-slate-400">Expected this week</p>
            </Link>
          </div>
          <p className="mt-2 text-[11px] text-slate-400">Open as of today. Expected this week is Monday to Sunday of the current week.</p>
        </WhiteCard>

      </div>

      <WhiteCard className="p-3">
      <div ref={deliveryRef}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-slate-900">Delivery Report</h2>
        <ReportDownloadButton label="Download delivery report" onClick={() => png(deliveryRef, "delivery-report", localIsoToday())} />
      </div>
      <div className="grid grid-cols-2 items-stretch gap-2 py-2 lg:grid-cols-3">
        <FlowCard
          icon={CheckCircle2}
          tone="green"
          title="Due today"
          value={dash(formatCount(summary?.delivery?.dueToday))}
          description="Delivery date is today"
          href={LINKS.orders}
        />
        <FlowCard
          icon={Clock}
          tone="amber"
          title="Overdue deliveries"
          value={dash(formatCount(summary?.delivery?.overdue))}
          description="Delivery date before today"
          href={LINKS.orders}
        />
        <FlowCard
          icon={Zap}
          tone="blue"
          title="Urgent orders"
          value={dash(formatCount(summary?.delivery?.urgent))}
          description="Marked urgent and still open"
          href={LINKS.orders}
        />
      </div>
      </div>
      </WhiteCard>

      <WhiteCard className="p-3">
        <PanelTitle
          title="90-day watchlist"
          to={LINKS.finance}
          extra={<ReportDownloadButton label="Download watchlist" onClick={() => exportList("watchlist")} />}
        />
        {loading ? (
          <p className="text-xs text-slate-400">Loading…</p>
        ) : (
          <>
            <p className="mb-2 text-[11px] text-slate-400">
              {formatCount(summary?.watchlist?.total)} open bills due more than 90 days before today
            </p>
            {(summary?.watchlist?.rows || []).length === 0 ? (
              <p className="text-xs text-slate-400">No bills are on the watchlist</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-slate-400">
                      <th className="py-1 pr-2 font-medium">Customer</th>
                      <th className="py-1 pr-2 font-medium">Invoice</th>
                      <th className="py-1 pr-2 font-medium">Due</th>
                      <th className="py-1 pr-2 font-medium">Days</th>
                      <th className="py-1 font-medium">Balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.watchlist.rows.map((row) => (
                      <tr key={row.invoiceId} className="border-t border-slate-100">
                        <td className="py-1.5 pr-2 text-slate-700">{row.customerName}</td>
                        <td className="py-1.5 pr-2 text-slate-700">{row.invoiceNo}</td>
                        <td className="py-1.5 pr-2 text-slate-700">{row.dueDate}</td>
                        <td className="py-1.5 pr-2 text-slate-700">{formatCount(row.daysPastDue)}</td>
                        <td className="py-1.5 text-slate-700">{formatInr(row.balance)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </WhiteCard>

      <WhiteCard className="overflow-visible p-3">
        <div ref={labRef}>
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900">Lab</h2>
          <ReportDownloadButton label="Download lab" onClick={() => png(labRef, "lab")} />
        </div>
        <div className="grid grid-cols-2 items-stretch gap-2 py-2 lg:grid-cols-4">
          {LAB_STEPS.map((step, index) => (
            <div key={step.key} className="flex min-w-0 items-center">
              <div className="min-w-0 flex-1">
                <FlowCard
                  icon={step.icon}
                  tone={step.tone}
                  title={step.title}
                  value={dash(formatCount(summary?.lab?.[step.field]))}
                  description="Orders in this step"
                  href={step.href}
                />
              </div>
              {index < LAB_STEPS.length - 1 ? (
                <ChevronRight className="mx-1 h-4 w-4 shrink-0 text-slate-300" aria-hidden="true" />
              ) : (
                <span className="mx-1 h-4 w-4 shrink-0" aria-hidden="true" />
              )}
            </div>
          ))}
        </div>
        </div>
      </WhiteCard>
      </>
      )}
    </div>
  );
}

function OpsSkeleton() {
  return (
    <>
      <div className="rounded-2xl border border-slate-200/80 bg-white p-3 shadow-[0_8px_24px_rgba(15,23,42,0.06)]">
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-6">
          {Array.from({ length: 6 }, (_, index) => (
            <Skeleton key={index} className="h-24 rounded-2xl" />
          ))}
        </div>
      </div>
      <div className="grid grid-cols-1 gap-2 xl:grid-cols-12">
        <Skeleton className="h-80 rounded-2xl xl:col-span-5" />
        <Skeleton className="h-80 rounded-2xl xl:col-span-7" />
      </div>
      <div className="rounded-2xl border border-slate-200/80 bg-white p-3 shadow-[0_8px_24px_rgba(15,23,42,0.06)]">
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-5">
          {Array.from({ length: 5 }, (_, index) => (
            <Skeleton key={index} className="h-24 rounded-2xl" />
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Skeleton className="h-28 rounded-2xl" />
        <Skeleton className="h-28 rounded-2xl" />
      </div>
      <div className="rounded-2xl border border-slate-200/80 bg-white p-3 shadow-[0_8px_24px_rgba(15,23,42,0.06)]">
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-5">
          {Array.from({ length: 5 }, (_, index) => (
            <Skeleton key={index} className="h-24 rounded-2xl" />
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Skeleton className="h-40 rounded-2xl" />
        <Skeleton className="h-40 rounded-2xl" />
      </div>
      <div className="rounded-2xl border border-slate-200/80 bg-white p-3 shadow-[0_8px_24px_rgba(15,23,42,0.06)]">
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-3">
          <Skeleton className="h-28 rounded-2xl" />
          <Skeleton className="h-28 rounded-2xl" />
          <Skeleton className="h-28 rounded-2xl" />
        </div>
      </div>
      <div className="rounded-2xl border border-slate-200/80 bg-white p-3 shadow-[0_8px_24px_rgba(15,23,42,0.06)]">
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          {Array.from({ length: 7 }, (_, index) => (
            <Skeleton key={index} className="h-24 rounded-2xl" />
          ))}
        </div>
      </div>
      <Skeleton className="h-36 rounded-2xl" />
    </>
  );
}

export default function Dashboard() {
  const { pathname } = useLocation();
  const financial = pathname.startsWith("/accounts/finance-dashboard");

  return financial
    ? <FinanceDashboardMain headerSwitch={<DashboardPaneSwitch />} />
    : <OperationsHome />;
}


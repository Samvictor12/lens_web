import { useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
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

const LAB_STEPS = [
  { key: "draft", title: "Draft", field: "draft", href: LINKS.draft, icon: FileText, tone: "blue" },
  { key: "poRaised", title: "PO raised", field: "poRaised", href: LINKS.poRaised, icon: ShoppingCart, tone: "violet" },
  { key: "preQc", title: "Pre-QC", field: "preQc", href: LINKS.preQc, icon: ShieldCheck, tone: "teal" },
  { key: "fitting", title: "Fitting", field: "fitting", href: LINKS.fitting, icon: Wrench, tone: "amber" },
  { key: "postQc", title: "Post-QC", field: "postQc", href: LINKS.postQc, icon: CheckCircle2, tone: "green" },
  { key: "dispatchReady", title: "Dispatch ready", field: "dispatchReady", href: LINKS.dispatch, icon: PackageCheck, tone: "blue" },
  { key: "dispatched", title: "Dispatched", field: "dispatched", href: LINKS.dispatched, icon: Truck, tone: "teal" },
];

function todayIso() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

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
  const [asOf, setAsOf] = useState(todayIso);
  const [chartMode, setChartMode] = useState("daily");

  const { data: summaryRes, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ["dashboard-summary", asOf],
    queryFn: () => getDashboardSummary(asOf),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

  const summary = summaryRes?.data;
  const sales = summary?.sales;
  const chartRows = sales?.chart?.[chartMode] || [];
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
    const res = await getDashboardSummary(asOf, { exportLists: true });
    const data = res?.data;
    if (!data) return;
    const daySales = data.sales || {};
    if (kind === "customers") {
      downloadExcel({
        filename: `customer-ranking-${asOf}`,
        sheetName: "Customer ranking",
        headers: ["Customer", "Amount"],
        rows: (data.customers?.top || []).map((row) => [row.customerName, row.amount]),
      });
    } else if (kind === "products") {
      downloadExcel({
        filename: `top-products-${asOf}`,
        sheetName: "Top products",
        headers: ["Product", "Revenue"],
        rows: (daySales.products || []).map((row) => [row.name, row.revenue]),
      });
    } else if (kind === "invoices") {
      downloadExcel({
        filename: `top-invoices-${asOf}`,
        sheetName: "Invoices",
        headers: ["Invoice", "Customer", "Amount", "Status"],
        rows: (daySales.top5 || []).map((row) => [row.invoiceNo, row.customerName || "", row.totalAmount, row.status]),
      });
    } else if (kind === "shortages") {
      downloadExcel({
        filename: `powers-under-minimum-${asOf}`,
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
        filename: `open-purchase-orders-${asOf}`,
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
        filename: `watchlist-90-day-${asOf}`,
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

  const png = (nodeRef, filename) => downloadReportPng(nodeRef.current, { filename, asOf });

  return (
    <div className="flex-1 space-y-3 bg-[#f3f5f9] px-3 pb-16 pt-3 sm:px-4 sm:pb-24 sm:pt-3">
      <div className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">Operation Dashboard</h1>
            <p className="mt-0.5 text-xs text-slate-500">
              Sales, collections, stock, purchase orders, and the lab for the selected day.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-slate-600">As of</span>
            <input
              type="date"
              value={asOf}
              onChange={(event) => event.target.value && setAsOf(event.target.value)}
              className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 shadow-sm"
            />
            <button
              type="button"
              onClick={() => refetch()}
              className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-800 shadow-sm hover:bg-slate-50"
            >
              Refresh
            </button>
          </div>
        </div>
        <DashboardPaneSwitch />
      </div>

      {isError ? (
        <p className="text-sm text-red-600">The operations summary could not be loaded.</p>
      ) : null}
      {isFetching && summary ? (
        <p className="text-[11px] text-slate-400">Refreshing {asOf}…</p>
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
          value={dash(formatCount(summary?.purchaseOrders?.count))}
          label="Pending purchase orders"
          hint="Draft and partially received"
          href={LINKS.purchaseOrders}
        />
        <KpiCard
          icon={FileText}
          tone="green"
          value={dash(formatCount(summary?.rxThisMonth))}
          label="RX this month"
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
          label="Sales this month"
          hint={loading ? null : `Previous month to same day ${formatInr(sales?.lastMonth)}`}
          href={LINKS.invoices}
        />
      </div>
      </WhiteCard>

      <div className="grid grid-cols-2 items-stretch gap-2 xl:grid-cols-12 [&>*]:min-w-0">
        <WhiteCard className="flex h-full flex-col p-3 xl:col-span-5">
          <div ref={salesPerfRef} className="flex h-full flex-col">
          <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Sales performance</h2>
              <div className="mt-2 inline-flex rounded-full bg-slate-100 p-0.5">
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
            </div>
            <div className="flex items-start gap-2">
            <div className="text-right">
              <p className="text-[11px] text-slate-400">{asOf}</p>
              <p className="text-sm font-semibold text-slate-900">{dash(formatInr(sales?.today))}</p>
            </div>
            <ReportDownloadButton label="Download sales performance" onClick={() => png(salesPerfRef, "sales-performance")} />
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
          <div className="mt-auto grid grid-cols-1 gap-2 pt-2 xl:grid-cols-2">
            <Link to={LINKS.invoices} className={`flex h-full flex-col rounded-xl border p-3 relative transition duration-200 hover:z-10 hover:scale-[1.03] hover:shadow-[0_14px_32px_rgba(15,23,42,0.28)] ${CARD.teal}`}>
              <p className="text-xs font-bold text-slate-900">Sales today</p>
              <p className="text-base font-semibold leading-tight text-slate-900">{dash(formatInr(sales?.today))}</p>
              <p className="text-[11px] text-slate-500">
                {loading ? "Previous day" : `Previous day ${formatInr(sales?.yesterday)}`}
              </p>
              {loading ? null : <Delta value={sales?.todayChangePercent} />}
            </Link>
            <Link to={LINKS.invoices} className={`flex h-full flex-col rounded-xl border p-3 relative transition duration-200 hover:z-10 hover:scale-[1.03] hover:shadow-[0_14px_32px_rgba(15,23,42,0.28)] ${CARD.green}`}>
              <p className="text-xs font-bold text-slate-900">Sales this month</p>
              <p className="text-base font-semibold leading-tight text-slate-900">{dash(formatInr(sales?.thisMonth))}</p>
              <p className="text-[11px] text-slate-500">
                {loading ? "Previous month" : `Previous month to same day ${formatInr(sales?.lastMonth)}`}
              </p>
              {loading ? null : <Delta value={sales?.monthChangePercent} />}
            </Link>
          </div>
          </div>
        </WhiteCard>

        <WhiteCard className="flex h-full flex-col p-3 xl:col-span-4">
          <div ref={analyticsRef}>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900">Customer analytics</h2>
            <div className="flex items-center gap-2">
              <ReportDownloadButton label="Download customer analytics" onClick={() => png(analyticsRef, "customer-analytics")} />
              <TextLink to={LINKS.customers}>View more</TextLink>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-2 xl:grid-cols-2">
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
            <Link to={LINKS.customers} className={`flex flex-col rounded-lg border p-3 relative transition duration-200 hover:z-10 hover:scale-[1.03] hover:shadow-[0_14px_32px_rgba(15,23,42,0.28)] col-span-2 ${CARD.blue}`}>
              <div className="flex items-start justify-between gap-2">
                <p className="text-xs font-bold text-slate-900">New / returning this month</p>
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
              <p className="text-xs text-slate-400">No billed customers this month</p>
            ) : (
              <div className="space-y-2">
                {summary.customers.top.map((customer, index) => (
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

        <WhiteCard className="flex h-full flex-col p-3 xl:col-span-3">
          <div ref={salesReportRef}>
          <PanelTitle
            title="Sales report"
            to={LINKS.orders}
            extra={
              <>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500">This month</span>
                <ReportDownloadButton label="Download sales report" onClick={() => png(salesReportRef, "sales-report")} />
              </>
            }
          />
          <ReportRow
            icon={TrendingUp}
            tone="teal"
            href={LINKS.invoices}
            label="Sales today"
            value={dash(formatInr(sales?.today))}
            hint={loading ? null : `Previous day ${formatInr(sales?.yesterday)}`}
            change={loading ? undefined : sales?.todayChangePercent}
          />
          <ReportRow
            icon={CircleDollarSign}
            tone="green"
            href={LINKS.invoices}
            label="Sales this month"
            value={dash(formatInr(sales?.thisMonth))}
            hint={loading ? null : `Previous month to same day ${formatInr(sales?.lastMonth)}`}
            change={loading ? undefined : sales?.monthChangePercent}
          />
          <ReportRow
            icon={ClipboardList}
            tone="blue"
            href={LINKS.orders}
            label="Orders this month"
            value={dash(formatCount(summary?.ordersThisMonth))}
          />
          <ReportRow
            icon={Wallet}
            tone="violet"
            href={LINKS.orders}
            label="Average order value"
            value={dash(formatInr(summary?.averageOrderValue))}
            hint="Month sales ÷ orders"
          />
          <ReportRow
            icon={Ban}
            tone="red"
            href={LINKS.orders}
            label="Cancelled orders"
            value={dash(formatCount(summary?.cancelledOrders))}
          />
          </div>
        </WhiteCard>
      </div>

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
                <p className="text-[11px] text-slate-400">Selected day</p>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-400">No product sales on this day</p>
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
            <p className="text-xs text-slate-400">No invoices on this day</p>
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

      <WhiteCard className="group relative overflow-visible p-3">
      <ReportDownloadButton floating label="Download stock summary" onClick={() => png(stockKpiRef, "stock-summary")} />
      <div ref={stockKpiRef} className="grid grid-cols-2 items-stretch gap-2 py-2 lg:grid-cols-5">
        <KpiCard icon={Boxes} tone="blue" value={dash(formatCount(summary?.stock?.productCount))} label="Stock products" href={LINKS.inventory} />
        <KpiCard icon={Package} tone="violet" value={dash(formatCount(summary?.stock?.units))} label="Stock units" href={LINKS.inventory} />
        <KpiCard icon={AlertTriangle} tone="amber" value={dash(formatCount(summary?.stock?.low))} label="Low stock" hint="Under minimum" href={LINKS.inventory} />
        <KpiCard icon={Ban} tone="red" value={dash(formatCount(summary?.stock?.out))} label="Out of stock" hint="Quantity zero" href={LINKS.inventory} />
        <KpiCard icon={TrendingUp} tone="teal" value={dash(formatCount(summary?.stock?.over))} label="Over stock" hint="Over maximum" href={LINKS.inventory} />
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
          <p className="mt-2 text-[11px] text-slate-400">Still to receive. Expected dates are Monday to Sunday of the selected day.</p>
        </WhiteCard>

      </div>

      <WhiteCard className="group relative overflow-visible p-3">
      <ReportDownloadButton floating label="Download delivery counts" onClick={() => png(deliveryRef, "delivery-counts")} />
      <div ref={deliveryRef} className="grid grid-cols-2 items-stretch gap-2 py-2 lg:grid-cols-3">
        <FlowCard
          icon={CheckCircle2}
          tone="green"
          title="Due today"
          value={dash(formatCount(summary?.delivery?.dueToday))}
          description="Delivery date is the selected day"
          href={LINKS.orders}
        />
        <FlowCard
          icon={Clock}
          tone="amber"
          title="Overdue deliveries"
          value={dash(formatCount(summary?.delivery?.overdue))}
          description="Delivery date before the selected day"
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
              {formatCount(summary?.watchlist?.total)} open bills due more than 90 days before {asOf}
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
        <div className="grid grid-cols-2 items-stretch gap-2 py-2 lg:flex lg:flex-wrap">
          {LAB_STEPS.map((step, index) => (
            <div key={step.key} className="flex min-w-0 items-center lg:min-w-[168px] lg:flex-[1_1_168px]">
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
      <div className="grid grid-cols-2 gap-2 xl:grid-cols-12">
        <Skeleton className="h-80 rounded-2xl xl:col-span-5" />
        <Skeleton className="h-80 rounded-2xl xl:col-span-4" />
        <Skeleton className="h-80 rounded-2xl xl:col-span-3" />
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
      <Skeleton className="h-24 rounded-2xl" />
      <Skeleton className="h-36 rounded-2xl" />
    </>
  );
}

function switchTabClass(selected) {
  return `inline-flex flex-1 items-center justify-center whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-semibold transition-all sm:flex-none sm:px-3 ${
    selected
      ? "bg-white text-gray-900 shadow-sm border border-gray-200"
      : "text-gray-600 hover:text-gray-900 hover:bg-gray-50"
  }`;
}

function DashboardPaneSwitch() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const financial = pathname.startsWith("/accounts/finance-dashboard");

  return (
    <div
      className="inline-flex h-9 w-full shrink-0 items-center rounded-lg bg-gray-100 p-1 text-gray-500 sm:w-auto"
      role="tablist"
      aria-label="Dashboard"
    >
      <button
        type="button"
        role="tab"
        aria-selected={!financial}
        onClick={() => {
          if (!financial) return;
          navigate("/dashboard");
        }}
        className={switchTabClass(!financial)}
      >
        Operation Dashboard
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={financial}
        onClick={() => {
          if (financial) return;
          navigate("/accounts/finance-dashboard");
        }}
        className={switchTabClass(financial)}
      >
        Financial Dashboard
      </button>
    </div>
  );
}

export default function Dashboard() {
  const { pathname } = useLocation();
  const financial = pathname.startsWith("/accounts/finance-dashboard");

  return financial
    ? <FinanceDashboardMain headerSwitch={<DashboardPaneSwitch />} />
    : <OperationsHome />;
}

function ReportRow({ icon, tone, label, value, hint, change, href }) {
  return (
    <Link to={href} className={`relative mb-2 flex flex-col rounded-xl border p-3 transition duration-200 last:mb-0 hover:z-10 hover:scale-[1.03] hover:shadow-[0_14px_32px_rgba(15,23,42,0.28)] ${CARD[tone]}`}>
      <div className="flex items-center gap-2">
        <IconChip icon={icon} tone={tone} />
        <div className="min-w-0">
          <p className="text-sm font-bold text-slate-900">{label}</p>
          {hint ? <p className="text-[11px] text-slate-500">{hint}</p> : null}
        </div>
        <p className="ml-auto text-sm font-semibold text-slate-900">{value}</p>
      </div>
      {change !== undefined && change != null ? (
        <div className="mt-1 text-right"><Delta value={change} /></div>
      ) : null}
      {change === null ? <Delta value={null} /> : null}
    </Link>
  );
}


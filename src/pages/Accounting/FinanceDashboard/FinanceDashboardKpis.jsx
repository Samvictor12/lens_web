import {
  TrendingUp,
  Wallet,
  Receipt,
  Target,
  Landmark,
  AlertCircle,
  CreditCard,
  Package,
  CalendarCheck,
  ArrowDown,
  ArrowUp,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";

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

function fmtMoney(n) {
  const amount = Number.isFinite(Number(n)) ? Number(n) : 0;
  return `₹${amount.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}

function formatMargin(ratio) {
  if (ratio == null || !Number.isFinite(Number(ratio))) return null;
  return `${(Number(ratio) * 100).toLocaleString("en-IN", { maximumFractionDigits: 1 })}%`;
}

function IconChip({ icon: Icon, tone = "blue" }) {
  return (
    <span className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${CHIP[tone]}`}>
      <Icon className="h-4 w-4" strokeWidth={1.75} />
    </span>
  );
}

function Compare({ amount, priorAmount, loading }) {
  if (loading) return null;
  if (!Number(priorAmount)) {
    return <p className="mt-auto pt-2 text-right text-[11px] font-medium text-orange-300">No earlier amount to compare</p>;
  }
  const change = ((Number(amount) - Number(priorAmount)) / Number(priorAmount)) * 100;
  const up = change >= 0;
  const Icon = up ? ArrowUp : ArrowDown;
  return (
    <p className={`mt-auto inline-flex items-center justify-end gap-0.5 pt-2 text-[11px] font-medium ${up ? "text-emerald-600" : "text-red-500"}`}>
      <Icon className="h-3 w-3" />
      {Math.abs(change).toFixed(1)}%
    </p>
  );
}

function KpiCard({ label, value, description, icon, tone, loading, onClick, amount, priorAmount, compared }) {
  const body = (
    <>
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-bold leading-tight text-slate-900">{label}</p>
        <IconChip icon={icon} tone={tone} />
      </div>
      <p className="mt-1 text-lg font-semibold leading-tight tracking-tight text-slate-900">
        {loading ? <Skeleton className="h-7 w-24" /> : value}
      </p>
      {description ? <p className="mt-1 text-[11px] leading-tight text-slate-500">{description}</p> : <span className="mt-1 block text-[11px] leading-tight text-transparent">.</span>}
      {compared ? <Compare amount={amount} priorAmount={priorAmount} loading={loading} /> : null}
    </>
  );
  const className = `flex h-full min-h-[128px] flex-col rounded-2xl border p-4 shadow-none relative transition duration-200 hover:z-10 hover:scale-[1.03] hover:shadow-[0_14px_32px_rgba(15,23,42,0.28)] ${CARD[tone]}`;
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={`${className} text-left`}>
        {body}
      </button>
    );
  }
  return <div className={className}>{body}</div>;
}

export default function FinanceDashboardKpis({ dashboard, loading, onCashBankClick, part = "month" }) {
  const cards = dashboard?.monthCards || {};
  const position = dashboard?.position || {};
  const grossMargin = formatMargin(cards.grossProfit?.marginPct);
  const netMargin = formatMargin(cards.netProfit?.marginPct);

  const month = [
    {
      key: "sales",
      label: "Sales this month",
      amount: cards.sales?.amount,
      priorAmount: cards.sales?.priorAmount,
      icon: TrendingUp,
      tone: "teal",
      description: "Month start through the as-of day",
    },
    {
      key: "costOfGoods",
      label: "Cost of goods",
      amount: cards.costOfGoods?.amount,
      priorAmount: cards.costOfGoods?.priorAmount,
      icon: Receipt,
      tone: "amber",
      description: "Direct expenses",
    },
    {
      key: "grossProfit",
      label: "Gross profit",
      amount: cards.grossProfit?.amount,
      priorAmount: cards.grossProfit?.priorAmount,
      icon: Target,
      tone: "blue",
      description: grossMargin ? `${grossMargin} margin` : null,
    },
    {
      key: "operatingExpenses",
      label: "Operating expenses",
      amount: cards.operatingExpenses?.amount,
      priorAmount: cards.operatingExpenses?.priorAmount,
      icon: Wallet,
      tone: "violet",
      description: "Indirect expenses",
    },
    {
      key: "netProfit",
      label: "Net profit",
      amount: cards.netProfit?.amount,
      priorAmount: cards.netProfit?.priorAmount,
      icon: TrendingUp,
      tone: "green",
      description: netMargin ? `${netMargin} margin` : null,
    },
    {
      key: "collection",
      label: "Collection this month",
      amount: cards.collection?.amount,
      priorAmount: cards.collection?.priorAmount,
      icon: CalendarCheck,
      tone: "green",
      description: "Customer receipts",
    },
  ];

  const positionRow = [
    { key: "cashBankTotal", label: "Cash & bank", value: fmtMoney(position.cashBankTotal), icon: Landmark, tone: "blue", onClick: onCashBankClick, description: "Cash and bank balances" },
    { key: "collectionTarget", label: "Collection still to collect", value: fmtMoney(position.collectionTarget), icon: Target, tone: "violet", description: "Balance still to collect" },
    { key: "receivableOutstanding", label: "Receivable outstanding", value: fmtMoney(position.receivableOutstanding), icon: AlertCircle, tone: "amber", description: "Issued and partly paid" },
    { key: "payablesPending", label: "Payables pending", value: fmtMoney(position.payablesPending), icon: CreditCard, tone: "red", description: "Vendor outstanding" },
    { key: "inventoryValue", label: "Inventory value", value: fmtMoney(position.inventoryValue), icon: Package, tone: "teal", description: "Stock on hand" },
  ];

  if (part === "position") {
    return (
      <div className="grid grid-cols-2 items-stretch gap-2 lg:grid-cols-5">
        {positionRow.map((card) => (
          <KpiCard key={card.key} {...card} loading={loading} />
        ))}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 items-stretch gap-2 lg:grid-cols-6">
      {month.map((card) => (
        <KpiCard
          key={card.key}
          label={card.label}
          value={fmtMoney(card.amount)}
          description={loading ? null : card.description}
          icon={card.icon}
          tone={card.tone}
          loading={loading}
          amount={card.amount}
          priorAmount={card.priorAmount}
          compared
        />
      ))}
    </div>
  );
}

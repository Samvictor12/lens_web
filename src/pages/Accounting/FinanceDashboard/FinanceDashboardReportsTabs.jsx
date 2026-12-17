import { useEffect, useRef, useState } from "react";
import { BookOpen, CalendarDays, Landmark, Receipt, Scale, Wallet } from "lucide-react";
import { getDayBook } from "@/services/financialReport";
import { getGstCollectionReport } from "@/services/gstReport";
import { fmt, todayInputDate } from "../FinancialReports/reportUtils";
import GroupedTrialBalanceReport from "../FinancialReports/GroupedTrialBalanceReport";
import BalanceSheetReport from "../FinancialReports/BalanceSheetReport";
import ProfitLossReport from "../FinancialReports/ProfitLossReport";
import DayBookReport from "../FinancialReports/DayBookReport";
import LedgerStatementReport from "../FinancialReports/LedgerStatementReport";
import CashBankAccountsTab from "./CashBankAccountsTab";
import GstInvoiceRegisterReport from "../GstReports/GstInvoiceRegisterReport";

const STATEMENTS = [
  { id: "pnl", label: "Profit & loss", icon: Wallet },
  { id: "bs", label: "Balance sheet", icon: Scale },
  { id: "trial", label: "Trial balance", icon: Scale },
];

function playPanel(node) {
  if (!node) return;
  node.style.animation = "none";
  void node.offsetWidth;
  node.style.animation = "finance-panel-in 260ms ease";
}

export default function FinanceDashboardReportsTabs({
  from,
  to,
  cashBankTotal,
  customerId,
  productId,
  tab,
  onTabChange,
}) {
  const [statement, setStatement] = useState("pnl");
  const statementPanel = useRef(null);
  const bookPanel = useRef(null);
  const [dayCount, setDayCount] = useState(null);
  const [dayBookDate, setDayBookDate] = useState(todayInputDate());
  const [gst, setGst] = useState(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await getDayBook({ date: dayBookDate });
        if (!cancelled) setDayCount(res.data?.totalTransactions ?? 0);
      } catch {
        if (!cancelled) setDayCount(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [dayBookDate]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await getGstCollectionReport({
          from: from || undefined,
          to: to || undefined,
          ...(customerId ? { customerId } : {}),
          ...(productId ? { productId } : {}),
        });
        if (!cancelled) setGst(res.data || null);
      } catch {
        if (!cancelled) setGst(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [from, to, customerId, productId]);

  const openBook = (id) => {
    onTabChange(tab === id ? null : id);
  };

  useEffect(() => {
    playPanel(statementPanel.current);
  }, [statement]);

  useEffect(() => {
    playPanel(bookPanel.current);
  }, [tab]);

  const books = [
    {
      id: "daybook",
      label: "Day book",
      icon: CalendarDays,
      figure: dayCount == null ? "—" : String(dayCount),
      tone: "border-teal-100 bg-teal-50",
      iconTone: "text-teal-600",
    },
    {
      id: "ledger",
      label: "Ledger",
      icon: BookOpen,
      figure: "Choose a ledger",
      tone: "border-violet-100 bg-violet-50",
      iconTone: "text-violet-600",
    },
    {
      id: "cash-bank",
      label: "Cash & bank",
      icon: Landmark,
      figure: cashBankTotal == null ? "—" : fmt(cashBankTotal),
      tone: "border-blue-100 bg-blue-50",
      iconTone: "text-blue-600",
    },
    {
      id: "gst",
      label: "GST",
      icon: Receipt,
      figure: gst
        ? `${fmt(gst.output?.total)} output · ${fmt(gst.input?.total)} input`
        : "—",
      tone: "border-amber-100 bg-amber-50",
      iconTone: "text-amber-600",
    },
  ];

  const sectionClass = "overflow-visible rounded-2xl border border-slate-200/80 bg-white p-3 shadow-[0_8px_24px_rgba(15,23,42,0.06)]";

  return (
    <>
    <section className={`${sectionClass} space-y-3`}>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-3">
        {STATEMENTS.map((item) => {
          const Icon = item.icon;
          const active = statement === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={active}
              onClick={() => setStatement(item.id)}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors duration-200 ${
                active ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white text-slate-700"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      <div ref={statementPanel} className="w-full">
        <div className={statement === "pnl" ? "" : "hidden"}>
          <ProfitLossReport defaultFrom={from} defaultTo={to} compact />
        </div>
        <div className={statement === "bs" ? "" : "hidden"}>
          <BalanceSheetReport defaultFrom={from} defaultTo={to} defaultAsOf={to} compact />
        </div>
        <div className={statement === "trial" ? "" : "hidden"}>
          <GroupedTrialBalanceReport defaultFrom={from} defaultTo={to} defaultAsOf={to} compact />
        </div>
      </div>
    </section>

    <section id="cash-bank" className={`${sectionClass} space-y-3`}>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {books.map((book) => {
          const Icon = book.icon;
          const active = tab === book.id;
          return (
            <button
              key={book.id}
              type="button"
              aria-pressed={active}
              onClick={() => openBook(book.id)}
              className={`rounded-2xl border p-3 text-left transition-shadow duration-200 ${book.tone} ${
                active ? "ring-2 ring-slate-900" : ""
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-xs font-bold text-slate-900">{book.label}</span>
                <span className={`inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white ${book.iconTone}`}>
                  <Icon className="h-4 w-4" />
                </span>
              </div>
              <p className="mt-2 text-sm font-semibold leading-snug text-slate-900">{book.figure}</p>
            </button>
          );
        })}
      </div>

      <div ref={bookPanel}>
        <div className={tab === "daybook" ? "" : "hidden"}>
          <DayBookReport defaultDate={dayBookDate} onDateChange={setDayBookDate} compact />
        </div>
        <div className={tab === "ledger" ? "" : "hidden"}>
          <LedgerStatementReport
            defaultFrom={from}
            defaultTo={to}
            defaultAsOf={to}
            customerId={customerId}
            productId={productId}
            compact
          />
        </div>
        <div className={tab === "cash-bank" ? "" : "hidden"}>
          <CashBankAccountsTab asOf={to} />
        </div>
        <div className={tab === "gst" ? "" : "hidden"}>
          <GstInvoiceRegisterReport
            fromDate={from}
            toDate={to}
            customerId={customerId}
            productId={productId}
            locked
          />
        </div>
      </div>
    </section>
    </>
  );
}

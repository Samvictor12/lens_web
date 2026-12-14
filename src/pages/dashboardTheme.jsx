import { forwardRef } from "react";

export const DASHBOARD_CANVAS_CLASS =
  "flex-1 space-y-3 bg-[#f3f5f9] px-3 pb-16 pt-3 sm:px-4 sm:pb-24 sm:pt-3";

export const DASHBOARD_CHIP = {
  blue: "bg-white text-blue-600",
  violet: "bg-white text-violet-600",
  green: "bg-white text-emerald-600",
  amber: "bg-white text-amber-600",
  red: "bg-white text-red-600",
  teal: "bg-white text-teal-600",
};

export const DASHBOARD_CARD = {
  blue: "border-blue-100 bg-blue-50",
  violet: "border-violet-100 bg-violet-50",
  green: "border-emerald-100 bg-emerald-50",
  amber: "border-amber-100 bg-amber-50",
  red: "border-red-100 bg-red-50",
  teal: "border-teal-100 bg-teal-50",
};

export const DASHBOARD_CARD_INTERACTIVE =
  "relative transition duration-200 hover:z-10 hover:scale-[1.03] hover:shadow-[0_14px_32px_rgba(15,23,42,0.28)]";

export function DashboardIconChip({ icon: Icon, tone = "blue", onColor = false }) {
  return (
    <span
      className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
        onColor ? "bg-white/25 text-white" : DASHBOARD_CHIP[tone]
      }`}
    >
      <Icon className="h-4 w-4" strokeWidth={1.75} />
    </span>
  );
}

export const DashboardWhiteCard = forwardRef(function DashboardWhiteCard(
  { className = "", children },
  ref
) {
  return (
    <div
      ref={ref}
      className={`rounded-2xl border border-slate-200/80 bg-white shadow-[0_8px_24px_rgba(15,23,42,0.06)] ${className}`}
    >
      {children}
    </div>
  );
});

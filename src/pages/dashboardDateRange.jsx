import { useEffect, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useRolePermissionsContextOptional } from "@/contexts/RolePermissionsContext";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value) {
  if (!ISO_DATE.test(String(value || ""))) return false;
  const [year, month, day] = String(value).split("-").map((part) => Number(part));
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

/** Indian financial year containing `today`: 1 April through 31 March. */
export function currentFinancialYear(today = new Date()) {
  const year = today.getFullYear();
  const startYear = today.getMonth() >= 3 ? year : year - 1;
  return {
    from: `${startYear}-04-01`,
    to: `${startYear + 1}-03-31`,
  };
}

/** URL range when it is valid. Missing or rejected values stay on the current financial year. */
export function appliedDashboardRange(searchParams, today = new Date()) {
  const from = searchParams.get("from") || "";
  const to = searchParams.get("to") || "";
  const fy = currentFinancialYear(today);
  if (!from && !to) return { ...fy, rejected: false };
  if (isIsoDate(from) && isIsoDate(to) && from <= to) return { from, to, rejected: false };
  return { ...fy, rejected: true };
}

export function switchTabClass(selected) {
  return `inline-flex flex-1 items-center justify-center whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-semibold transition-all sm:flex-none sm:px-3 ${
    selected
      ? "bg-white text-gray-900 shadow-sm border border-gray-200"
      : "text-gray-600 hover:text-gray-900 hover:bg-gray-50"
  }`;
}

export function DashboardPaneSwitch() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [searchParams] = useSearchParams();
  const roleCtx = useRolePermissionsContextOptional();
  const canViewInventory = roleCtx ? roleCtx.has("inventory", "Screen") : true;
  const financial = pathname.startsWith("/accounts/finance-dashboard");
  const inventory = pathname.startsWith("/inventory-dashboard");
  const operations = !financial && !inventory;

  const go = (path) => {
    const next = new URLSearchParams();
    const from = searchParams.get("from");
    const to = searchParams.get("to");
    const tab = searchParams.get("tab");
    if (from) next.set("from", from);
    if (to) next.set("to", to);
    if (tab) next.set("tab", tab);
    const query = next.toString();
    navigate(query ? `${path}?${query}` : path);
  };

  return (
    <div
      className="inline-flex h-9 w-full shrink-0 items-center rounded-lg bg-gray-100 p-1 text-gray-500 sm:w-auto"
      role="tablist"
      aria-label="Dashboard"
    >
      <button
        type="button"
        role="tab"
        aria-selected={operations}
        onClick={() => {
          if (operations) return;
          go("/dashboard");
        }}
        className={switchTabClass(operations)}
      >
        Operation Dashboard
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={financial}
        onClick={() => {
          if (financial) return;
          go("/accounts/finance-dashboard");
        }}
        className={switchTabClass(financial)}
      >
        Financial Dashboard
      </button>
      {canViewInventory ? (
        <button
          type="button"
          role="tab"
          aria-selected={inventory}
          onClick={() => {
            if (inventory) return;
            go("/inventory-dashboard");
          }}
          className={switchTabClass(inventory)}
        >
          Inventory Dashboard
        </button>
      ) : null}
    </div>
  );
}

const dateInputClass = "h-9 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 shadow-sm";

export function DashboardRangeControls({ onRefresh, refreshing = false }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const applied = appliedDashboardRange(searchParams);
  const [from, setFrom] = useState(applied.from);
  const [to, setTo] = useState(applied.to);
  const [error, setError] = useState("");

  useEffect(() => {
    setFrom(applied.from);
    setTo(applied.to);
    setError("");
  }, [applied.from, applied.to, applied.rejected]);

  const commit = (nextFrom, nextTo) => {
    if (!isIsoDate(nextFrom) || !isIsoDate(nextTo) || nextFrom > nextTo) {
      setError("Enter a start date on or before the end date.");
      return;
    }
    setError("");
    const next = new URLSearchParams(searchParams);
    next.set("from", nextFrom);
    next.set("to", nextTo);
    setSearchParams(next, { replace: true });
  };

  return (
    <div className="flex flex-col items-stretch gap-1 sm:items-end">
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1 text-xs font-medium text-slate-600">
          From
          <input
            type="date"
            aria-label="From"
            value={from}
            onChange={(event) => {
              const value = event.target.value;
              setFrom(value);
              if (value) commit(value, to);
            }}
            className={dateInputClass}
          />
        </label>
        <label className="flex items-center gap-1 text-xs font-medium text-slate-600">
          To
          <input
            type="date"
            aria-label="To"
            value={to}
            onChange={(event) => {
              const value = event.target.value;
              setTo(value);
              if (value) commit(from, value);
            }}
            className={dateInputClass}
          />
        </label>
        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-800 shadow-sm hover:bg-slate-50 disabled:opacity-60"
        >
          {refreshing ? "Loading…" : "Refresh"}
        </button>
      </div>
      {error ? <p className="text-[11px] text-red-600">{error}</p> : null}
      {applied.rejected ? <p className="text-[11px] text-red-600">That range was not applied.</p> : null}
    </div>
  );
}

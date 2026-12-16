import { useEffect, useId, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { SlidersHorizontal, ChevronDown, ChevronUp } from "lucide-react";
import { useRolePermissionsContextOptional } from "@/contexts/RolePermissionsContext";
import { FormSelect } from "@/components/ui/form-select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { getCustomersDropdown, getLensProductsDropdown } from "@/services/saleOrder";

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
    startYear,
    label: `FY ${startYear}-${String(startYear + 1).slice(-2)}`,
  };
}

/** First day through last day of the calendar month containing `today`. */
export function currentCalendarMonth(today = new Date()) {
  const year = today.getFullYear();
  const month = today.getMonth();
  const last = new Date(year, month + 1, 0).getDate();
  const mm = String(month + 1).padStart(2, "0");
  return {
    from: `${year}-${mm}-01`,
    to: `${year}-${mm}-${String(last).padStart(2, "0")}`,
  };
}

export function financialYearFromStart(startYear) {
  return {
    from: `${startYear}-04-01`,
    to: `${startYear + 1}-03-31`,
    startYear,
    label: `FY ${startYear}-${String(startYear + 1).slice(-2)}`,
  };
}

/** Query `fy` when it is a start year. Blank or invalid stays on the current Indian FY. */
export function appliedFinancialYear(searchParams, today = new Date()) {
  const current = currentFinancialYear(today);
  const raw = searchParams.get("fy");
  if (!raw) return current;
  const year = Number(raw);
  if (!Number.isInteger(year) || year < 1990 || year > 2100) return current;
  return financialYearFromStart(year);
}

export function financialYearChoices(today = new Date()) {
  const current = currentFinancialYear(today).startYear;
  const years = [];
  for (let year = current - 4; year <= current + 1; year += 1) years.push(year);
  return years;
}

/**
 * URL range when it is valid. Missing or rejected values stay on the current
 * calendar month and are not written into the query. Operations and Financial
 * both use that month.
 */
export function appliedDashboardRange(searchParams, today = new Date(), _pane = "operations") {
  const from = searchParams.get("from") || "";
  const to = searchParams.get("to") || "";
  const fallback = currentCalendarMonth(today);
  if (!from && !to) return { from: fallback.from, to: fallback.to, rejected: false };
  if (isIsoDate(from) && isIsoDate(to) && from <= to) return { from, to, rejected: false };
  return { from: fallback.from, to: fallback.to, rejected: true };
}

export function switchTabClass(selected) {
  return `inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-semibold transition-all sm:px-3 ${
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
    const fy = searchParams.get("fy");
    const customerId = searchParams.get("customerId");
    const productId = searchParams.get("productId");
    if (from) next.set("from", from);
    if (to) next.set("to", to);
    if (tab) next.set("tab", tab);
    if (fy) next.set("fy", fy);
    if (customerId) next.set("customerId", customerId);
    if (productId) next.set("productId", productId);
    const query = next.toString();
    navigate(query ? `${path}?${query}` : path);
  };

  return (
    <div
      className="flex h-9 w-full shrink-0 items-center gap-1 overflow-x-auto no-scrollbar rounded-lg bg-gray-100 p-1 text-gray-500 sm:inline-flex sm:w-auto"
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
const financialFilterWidthClass = "w-full sm:w-[12rem] sm:max-w-[12rem] shrink-0 overflow-hidden";
const financialFilterSelectClass =
  "w-0 min-w-0 flex-1 [&_.react-select__control]:!min-w-0 [&_.react-select__value-container]:!min-w-0 [&_.react-select__single-value]:!max-w-full [&_.react-select__single-value]:!overflow-hidden [&_.react-select__single-value]:!text-ellipsis [&_.react-select__single-value]:!whitespace-nowrap";
const financialFilterLabelClass = "w-16 sm:w-auto shrink-0 text-xs font-medium text-slate-600";

function FinancialDateControl({ from, to, displayFrom, displayTo, onFromChange, onToChange, error }) {
  const fieldId = useId();
  const span = `${displayFrom} – ${displayTo}`;

  return (
    <Popover>
      <div className="flex w-full sm:w-auto items-center gap-1 text-xs font-medium text-slate-600">
        <label htmlFor={fieldId} className="w-16 sm:w-auto shrink-0">Date</label>
        <PopoverTrigger asChild>
          <button
            id={fieldId}
            type="button"
            aria-label={`Date, ${span}`}
            className={`${dateInputClass} inline-flex flex-1 sm:flex-none sm:w-[15.5rem] sm:max-w-[15.5rem] min-w-0 shrink-0 items-center overflow-hidden text-left`}
          >
            <span className="min-w-0 truncate">{span}</span>
          </button>
        </PopoverTrigger>
      </div>
      <PopoverContent align="start" className="w-[calc(100vw-2rem)] sm:w-auto space-y-2 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1 text-xs font-medium text-slate-600">
            Start
            <input
              type="date"
              aria-label="Start date"
              value={from}
              onChange={(event) => onFromChange(event.target.value)}
              className={dateInputClass}
            />
          </label>
          <label className="flex items-center gap-1 text-xs font-medium text-slate-600">
            End
            <input
              type="date"
              aria-label="End date"
              value={to}
              onChange={(event) => onToChange(event.target.value)}
              className={dateInputClass}
            />
          </label>
        </div>
        {error ? <p className="text-[11px] text-red-600">{error}</p> : null}
      </PopoverContent>
    </Popover>
  );
}

export function FinancialYearSelect({ className = dateInputClass }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const fy = appliedFinancialYear(searchParams);

  const selectFy = (year) => {
    const next = new URLSearchParams(searchParams);
    if (Number(year) === currentFinancialYear().startYear) next.delete("fy");
    else next.set("fy", String(year));
    setSearchParams(next, { replace: true });
  };

  return (
    <label className="flex items-center gap-1 text-xs font-medium text-slate-600">
      FY
      <select
        aria-label="Financial year"
        value={fy.startYear}
        onChange={(event) => selectFy(event.target.value)}
        className={className}
      >
        {financialYearChoices().map((year) => (
          <option key={year} value={year}>
            {financialYearFromStart(year).label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function DashboardRangeControls({ onRefresh, refreshing = false, pane = "operations" }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const applied = appliedDashboardRange(searchParams, new Date(), pane);
  const [from, setFrom] = useState(applied.from);
  const [to, setTo] = useState(applied.to);
  const [error, setError] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [customers, setCustomers] = useState([]);
  const [products, setProducts] = useState([]);

  useEffect(() => {
    setFrom(applied.from);
    setTo(applied.to);
    setError("");
  }, [applied.from, applied.to, applied.rejected]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [custRes, prodRes] = await Promise.all([getCustomersDropdown(), getLensProductsDropdown()]);
        if (cancelled) return;
        if (custRes?.success) setCustomers(custRes.data || []);
        if (prodRes?.success) setProducts(prodRes.data || []);
      } catch {
        if (!cancelled) {
          setCustomers([]);
          setProducts([]);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const setQuery = (key, value) => {
    const next = new URLSearchParams(searchParams);
    if (value == null || value === "") next.delete(key);
    else next.set(key, String(value));
    setSearchParams(next, { replace: true });
  };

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

  const selectedCustomer = searchParams.get("customerId");
  const selectedProduct = searchParams.get("productId");
  const activeCount = (selectedCustomer ? 1 : 0) + (selectedProduct ? 1 : 0);

  return (
    <div className="flex flex-col items-stretch gap-1.5 sm:items-end">
      <div className="flex items-center justify-between gap-2 md:hidden">
        <button
          type="button"
          onClick={() => setFiltersOpen((prev) => !prev)}
          aria-expanded={filtersOpen}
          className="inline-flex h-9 min-w-0 flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 shadow-sm"
        >
          <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
          <span className="font-semibold shrink-0">Filters</span>
          {activeCount > 0 && (
            <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
              {activeCount}
            </span>
          )}
          <span className="min-w-0 flex-1 truncate text-[11px] text-slate-500 text-left">
            {applied.from} – {applied.to}
          </span>
          {filtersOpen ? (
            <ChevronUp className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          )}
        </button>
        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          className="h-9 shrink-0 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-800 shadow-sm hover:bg-slate-50 disabled:opacity-60"
        >
          {refreshing ? "Loading…" : "Refresh"}
        </button>
      </div>

      <div
        className={`${
          filtersOpen ? "flex" : "hidden md:flex"
        } flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2 rounded-xl border border-slate-200/80 bg-white p-2.5 shadow-sm md:border-0 md:bg-transparent md:p-0 md:shadow-none`}
      >
        <FinancialDateControl
          from={from}
          to={to}
          displayFrom={applied.from}
          displayTo={applied.to}
          error={error}
          onFromChange={(value) => {
            setFrom(value);
            if (value) commit(value, to);
          }}
          onToChange={(value) => {
            setTo(value);
            if (value) commit(from, value);
          }}
        />
        <FormSelect
          label="Customer"
          name="customerId"
          singleLine
          options={customers}
          value={searchParams.get("customerId") || null}
          onChange={(value) => setQuery("customerId", value)}
          placeholder="All"
          isClearable
          containerClassName={financialFilterWidthClass}
          className={financialFilterSelectClass}
          labelClassName={financialFilterLabelClass}
        />
        <FormSelect
          label="Product"
          name="productId"
          singleLine
          options={products}
          value={searchParams.get("productId") || null}
          onChange={(value) => setQuery("productId", value)}
          placeholder="All"
          isClearable
          containerClassName={financialFilterWidthClass}
          className={financialFilterSelectClass}
          labelClassName={financialFilterLabelClass}
        />
        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          className="hidden md:inline-flex h-9 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-800 shadow-sm hover:bg-slate-50 disabled:opacity-60"
        >
          {refreshing ? "Loading…" : "Refresh"}
        </button>
      </div>
      {error ? <p className="text-[11px] text-red-600">{error}</p> : null}
      {applied.rejected ? <p className="text-[11px] text-red-600">That range was not applied.</p> : null}
    </div>
  );
}

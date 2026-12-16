import { useState } from "react";
import { ChevronDown, ChevronUp, SlidersHorizontal } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/**
 * Formats a compact 1-line summary of active filters for collapsed mobile bars.
 */
export function buildFilterSummaryText(parts = [], fallback = "All records") {
  const clean = (parts || []).map((p) => String(p || "").trim()).filter(Boolean);
  return clean.length ? clean.join(" · ") : fallback;
}

/**
 * Collapsible filter card on mobile (< md) that stays always-expanded on md+ screens.
 * Keeps mobile landing views focused on KPIs, tabs, and data until Filters is tapped.
 */
export function MobileFilterBar({
  title = "Filters",
  summary = "",
  activeCount = 0,
  defaultOpen = false,
  actions = null,
  className,
  children,
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <Card className={cn("p-2 flex-shrink-0", className)}>
      <div className="flex items-center justify-between gap-2 md:hidden">
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-2 py-0.5 text-left"
        >
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border bg-muted/50 text-foreground">
            <SlidersHorizontal className="h-3.5 w-3.5" />
          </span>
          <span className="text-xs font-semibold shrink-0">{title}</span>
          {activeCount > 0 && (
            <Badge
              variant="secondary"
              className="h-5 px-1.5 text-[10px] font-semibold shrink-0"
            >
              {activeCount}
            </Badge>
          )}
          {summary ? (
            <span className="min-w-0 flex-1 truncate text-[11px] text-muted-foreground">
              {summary}
            </span>
          ) : null}
          {open ? (
            <ChevronUp className="h-4 w-4 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
          )}
        </button>
        {actions ? <div className="flex items-center gap-1 shrink-0">{actions}</div> : null}
      </div>

      <div className={cn(open ? "mt-2 pt-2 border-t md:mt-0 md:pt-0 md:border-t-0" : "hidden md:block")}>
        {children}
      </div>
    </Card>
  );
}

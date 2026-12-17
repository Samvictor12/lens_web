import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import {
  INVENTORY_QUEUE_STATUSES,
  INVENTORY_QUEUE_STATUS_OPTIONS,
  areAllSoQueueStatusesSelected,
  formatSoQueueStatusLabel,
  normalizeSoQueueStatuses,
} from "./InventoryRequestQueue.constants";

/**
 * Multi-select checkbox dropdown for SO Request Query status filtering.
 * Stays open while toggling items; supports Select All and Clear actions.
 */
export default function QueueStatusMultiSelect({ value = [], onChange, className = "" }) {
  const normalized = normalizeSoQueueStatuses(value);
  const selectedSet = new Set(normalized);
  const allSelected = areAllSoQueueStatusesSelected(normalized);

  const toggleStatus = (status) => {
    const next = selectedSet.has(status)
      ? normalized.filter((s) => s !== status)
      : [...normalized, status];
    onChange?.(normalizeSoQueueStatuses(next));
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="xs"
          className={cn(
            "h-8 gap-1.5 justify-between min-w-[148px] text-xs font-medium",
            className
          )}
        >
          <span className="truncate">{formatSoQueueStatusLabel(normalized)}</span>
          <ChevronDown className="h-3.5 w-3.5 opacity-60 shrink-0" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-56 p-2">
        <div className="flex items-center justify-between px-1.5 pb-1.5 mb-1 border-b">
          <span className="text-xs font-semibold text-foreground">Filter by Status</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={allSelected}
              onClick={() => onChange?.([...INVENTORY_QUEUE_STATUSES])}
              className="text-[11px] font-medium text-primary hover:underline disabled:opacity-40 disabled:no-underline"
            >
              Select All
            </button>
            <button
              type="button"
              disabled={normalized.length === 0}
              onClick={() => onChange?.([])}
              className="text-[11px] font-medium text-muted-foreground hover:text-foreground hover:underline disabled:opacity-40 disabled:no-underline"
            >
              Clear
            </button>
          </div>
        </div>
        <div className="space-y-0.5 max-h-64 overflow-y-auto">
          {INVENTORY_QUEUE_STATUS_OPTIONS.map((opt) => {
            const checked = selectedSet.has(opt.value);
            return (
              <label
                key={opt.value}
                className="flex items-center gap-2 px-1.5 py-1.5 rounded-sm text-xs cursor-pointer hover:bg-accent hover:text-accent-foreground select-none"
              >
                <Checkbox
                  checked={checked}
                  onCheckedChange={() => toggleStatus(opt.value)}
                />
                <span>{opt.label}</span>
              </label>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}

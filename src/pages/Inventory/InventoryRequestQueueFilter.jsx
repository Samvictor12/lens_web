import { useEffect, useState } from "react";
import { Filter } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormSelect } from "@/components/ui/form-select";
import { FormInput } from "@/components/ui/form-input";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  getCustomersDropdown,
  getLensProductsDropdown,
} from "@/services/saleOrder";

function formatDateRangeSummary(startDate, endDate) {
  if (startDate && endDate) return `SO Date: ${startDate} → ${endDate}`;
  if (startDate) return `SO From: ${startDate}`;
  if (endDate) return `SO To: ${endDate}`;
  return "";
}

export default function InventoryRequestQueueFilter({
  open,
  onOpenChange,
  filters,
  onFilterChange,
  onApply,
  onCancel,
  hasActiveFilters,
  triggerClassName = "",
}) {
  const [customers, setCustomers] = useState([]);
  const [products, setProducts] = useState([]);

  useEffect(() => {
    async function loadDropdowns() {
      try {
        const [custRes, prodRes] = await Promise.all([
          getCustomersDropdown(),
          getLensProductsDropdown(),
        ]);
        if (custRes.success) setCustomers(custRes.data || []);
        if (prodRes.success) setProducts(prodRes.data || []);
      } catch (err) {
        console.error("Failed to load filter dropdowns", err);
      }
    }
    loadDropdowns();
  }, []);

  const ignoreSelectPortalEvent = (event) => {
    if (event?.target?.closest?.(".react-select__menu-portal, .react-select__menu")) {
      event.preventDefault();
    }
  };

  return (
    <div className={cn("flex items-center gap-1.5", triggerClassName)}>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetTrigger asChild>
          <Button variant="outline" size="xs" className={cn("gap-1.5 h-8 relative", triggerClassName)}>
            <Filter className="h-3.5 w-3.5" />
            <span className="text-sm">Filters</span>
            {hasActiveFilters && (
              <Badge variant="default" className="ml-1 h-4 px-1 text-xs">
                •
              </Badge>
            )}
          </Button>
        </SheetTrigger>
        <SheetContent
          className="w-[calc(100vw-2rem)] sm:max-w-md overflow-y-auto"
          onPointerDownOutside={ignoreSelectPortalEvent}
          onInteractOutside={ignoreSelectPortalEvent}
        >
          <SheetHeader>
            <SheetTitle>Filter SO Request Queue</SheetTitle>
            <SheetDescription>
              Apply filters to refine the sales order request list
            </SheetDescription>
          </SheetHeader>

          <div className="space-y-4 py-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="so-start-date-filter" className="text-sm font-medium">
                  SO Date From
                </Label>
                <FormInput
                  id="so-start-date-filter"
                  name="startDate"
                  type="date"
                  value={filters.startDate || ""}
                  max={filters.endDate || undefined}
                  onChange={(e) =>
                    onFilterChange({ ...filters, startDate: e.target.value || "" })
                  }
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="so-end-date-filter" className="text-sm font-medium">
                  SO Date To
                </Label>
                <FormInput
                  id="so-end-date-filter"
                  name="endDate"
                  type="date"
                  value={filters.endDate || ""}
                  min={filters.startDate || undefined}
                  onChange={(e) =>
                    onFilterChange({ ...filters, endDate: e.target.value || "" })
                  }
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="customerId" className="text-sm font-medium">
                Customer
              </Label>
              <FormSelect
                inputId="customerId"
                name="customerId"
                options={[
                  { id: null, name: "All Customers" },
                  ...customers.map((c) => ({
                    id: c.id,
                    name: c.label || c.name,
                  })),
                ]}
                value={filters.customerId}
                onChange={(value) =>
                  onFilterChange({ ...filters, customerId: value })
                }
                placeholder="Select customer"
                isSearchable
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="lensProductId" className="text-sm font-medium">
                Lens Product
              </Label>
              <FormSelect
                inputId="lensProductId"
                name="lensProductId"
                options={[
                  { id: null, name: "All Products" },
                  ...products.map((p) => ({
                    id: p.id,
                    name: p.label || p.lens_name || p.name,
                  })),
                ]}
                value={filters.lensProductId}
                onChange={(value) =>
                  onFilterChange({ ...filters, lensProductId: value })
                }
                placeholder="Select product"
                isSearchable
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="customerRefNo" className="text-sm font-medium">
                Customer Ref No
              </Label>
              <FormInput
                id="customerRefNo"
                name="customerRefNo"
                value={filters.customerRefNo || ""}
                onChange={(e) =>
                  onFilterChange({ ...filters, customerRefNo: e.target.value })
                }
                placeholder="Ref number..."
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="orderNo" className="text-sm font-medium">
                SO Number
              </Label>
              <FormInput
                id="orderNo"
                name="orderNo"
                value={filters.orderNo || ""}
                onChange={(e) =>
                  onFilterChange({ ...filters, orderNo: e.target.value })
                }
                placeholder="SO-XXXX..."
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="po-number-filter" className="text-sm font-medium">
                PO Number
              </Label>
              <FormInput
                id="po-number-filter"
                name="poNumber"
                value={filters.poNumber || ""}
                onChange={(e) =>
                  onFilterChange({ ...filters, poNumber: e.target.value })
                }
                placeholder="PO-XXXX..."
              />
            </div>
          </div>

          <SheetFooter className="flex flex-row gap-2">
            <Button variant="outline" size="xs" onClick={onCancel} className="flex-1">
              Cancel
            </Button>
            <Button size="xs" onClick={onApply} className="flex-1">
              Apply Filters
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </div>
  );
}
export { formatDateRangeSummary };

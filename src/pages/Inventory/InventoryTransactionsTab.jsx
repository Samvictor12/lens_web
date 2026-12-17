import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table } from "@/components/ui/table";
import { Refresh } from "@/components/ui/Refresh";
import { useToast } from "@/hooks/use-toast";
import { inventoryService } from "@/services/inventory";
import { transactionTypeDisplayOptions, formatCurrency, formatDate } from "./Inventory.constants";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MobileFilterBar, buildFilterSummaryText } from "@/components/ui/mobile-filter-bar";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { useLocation, useNavigate } from "react-router-dom";
import { isMobileOrTablet, handleAppLinkClick } from "@/utils/openAppWindow";
import InventoryPaginationFooter from "./InventoryPaginationFooter";

import { useState, useEffect, useMemo } from "react";

function resolveTransactionDocs(item) {
  const po =
    item?.purchaseOrder ||
    item?.inventoryItem?.purchaseOrder ||
    item?.parentTransaction?.purchaseOrder ||
    null;
  const so = item?.saleOrder || po?.saleOrder || null;
  return { so, po };
}

function TransactionDocBadge({ prefix, number, path, toneClass, navigate }) {
  return (
    <a
      href={path}
      target={isMobileOrTablet() ? "_self" : "_blank"}
      rel="opener"
      onClick={(e) => {
        e.stopPropagation();
        handleAppLinkClick(e, path, navigate);
      }}
      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap transition-colors ${toneClass}`}
    >
      <span className="opacity-70">{prefix}:</span>
      <span>{number}</span>
    </a>
  );
}

/**
 * Self-contained Transactions tab — manages its own loading, pagination and search.
 * Accepts a `refreshKey` prop: increment it from the parent to trigger a reload.
 */
export default function InventoryTransactionsTab({ refreshKey = 0, godownType }) {
  const { toast } = useToast();
  const isMobile = useIsMobile();
  const location = useLocation();
  const navigate = useNavigate();
  
  const [transactions, setTransactions] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [transactionType, setTransactionType] = useState("all");
  const [pageIndex, setPageIndex] = useState(0);
  const [pageSize, setPageSize] = useState(10);
  const [totalCount, setTotalCount] = useState(0);
  const [sorting, setSorting] = useState([]);
  const [localRefreshKey, setLocalRefreshKey] = useState(0);

  // Sync with router state if navigated from dashboard
  useEffect(() => {
    if (location.state?.filterType) {
      setTransactionType(location.state.filterType);
      setPageIndex(0);
    }
  }, [location.state]);

  useEffect(() => {
    loadTransactions();
  }, [pageIndex, pageSize, searchQuery, sorting, refreshKey, localRefreshKey, transactionType, godownType]);

  const loadTransactions = async () => {
    try {
      setIsLoading(true);
      const response = await inventoryService.getInventoryTransactions({
        page: pageIndex + 1,
        limit: pageSize,
        search: searchQuery,
        type: transactionType !== "all" ? transactionType : undefined,
        godownType: godownType || undefined,
      });
      if (response.success) {
        setTransactions(response.data || []);
        setTotalCount(response.pagination?.totalItems || response.pagination?.total || 0);
      }
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to load transactions",
        variant: "destructive",
      });
      setTransactions([]);
      setTotalCount(0);
    } finally {
      setIsLoading(false);
    }
  };

  const getTypeBadge = (type) => {
    const opt = transactionTypeDisplayOptions.find((o) => o.value === type);
    return opt ? { label: opt.label, color: opt.color } : { label: type, color: "bg-gray-100 text-gray-800" };
  };

  const renderDocBadges = (item) => {
    const { so, po } = resolveTransactionDocs(item);
    if (!so?.orderNo && !po?.poNumber) return null;
    return (
      <div className="flex flex-wrap items-center gap-1">
        {so?.id && so?.orderNo && (
          <TransactionDocBadge
            prefix="SO"
            number={so.orderNo}
            path={`/sales/orders/view/${so.id}`}
            toneClass="bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100"
            navigate={navigate}
          />
        )}
        {po?.id && po?.poNumber && (
          <TransactionDocBadge
            prefix="PO"
            number={po.poNumber}
            path={`/masters/purchase-orders/view/${po.id}`}
            toneClass="bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100"
            navigate={navigate}
          />
        )}
      </div>
    );
  };

  // Define columns for standard Table component
  const columns = [
    {
      accessorKey: "id",
      header: "ID",
      cell: (item) => <span className="text-xs font-medium">#{item.id}</span>,
    },
    {
      accessorKey: "transactionNo",
      header: "Transaction No",
      cell: (item) => <span className="text-xs font-mono">{item.transactionNo || "-"}</span>,
    },
    {
      accessorKey: "type",
      header: "Type",
      cell: (item) => {
        const badge = getTypeBadge(item.type);
        return <Badge className={`${badge.color} text-xs`}>{badge.label}</Badge>;
      },
    },
    {
      accessorKey: "referenceDocs",
      header: "SO / PO Ref",
      cell: (item) => renderDocBadges(item) || <span className="text-xs text-muted-foreground">-</span>,
    },
    {
      accessorKey: "lensProduct",
      header: "Lens Product",
      cell: (item) => <span className="text-xs">{item.lensProduct?.lens_name || "-"}</span>,
    },
    {
      accessorKey: "quantity",
      header: "Quantity",
      cell: (item) => <span className="text-xs font-semibold">{item.quantity}</span>,
    },
    {
      accessorKey: "unitPrice",
      header: "Unit Price",
      cell: (item) => <span className="text-xs">{formatCurrency(item.unitPrice)}</span>,
    },
    {
      accessorKey: "totalValue",
      header: "Total Value",
      cell: (item) => <span className="text-xs font-semibold">{formatCurrency(item.totalValue)}</span>,
    },
    {
      accessorKey: "reason",
      header: "Reason",
      cell: (item) => <span className="text-xs text-muted-foreground max-w-[140px] truncate">{item.reason || "-"}</span>,
    },
    {
      accessorKey: "transactionDate",
      header: "Date",
      sortable: true,
      cell: (item) => <span className="text-xs">{formatDate(item.transactionDate || item.createdAt)}</span>,
    },
    {
      accessorKey: "createdByUser",
      header: "Created By",
      cell: (item) => <span className="text-xs text-muted-foreground">{item.createdByUser?.name || "-"}</span>,
    },
  ];

  const activeFilterCount = useMemo(
    () => [Boolean(searchQuery.trim()), transactionType !== "all"].filter(Boolean).length,
    [searchQuery, transactionType]
  );

  const filterSummary = useMemo(() => {
    const typeLabel =
      transactionType !== "all"
        ? transactionTypeDisplayOptions.find((o) => o.value === transactionType)?.label || transactionType
        : "";
    return buildFilterSummaryText(
      [typeLabel, searchQuery.trim() ? `Search: ${searchQuery.trim()}` : ""],
      "All transactions"
    );
  }, [transactionType, searchQuery]);

  const handleRefresh = () => {
    setLocalRefreshKey((prev) => prev + 1);
    setPageIndex(0);
  };

  return (
    <div className={cn("flex flex-col gap-3", !isMobile && "h-full min-h-0 overflow-hidden")}>
      {/* Search & Type Filters */}
      <MobileFilterBar
        title="Search & Filters"
        summary={filterSummary}
        activeCount={activeFilterCount}
        actions={<Refresh onClick={handleRefresh} />}
      >
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              placeholder="Search tx no, SO no, PO no, reason..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPageIndex(0);
              }}
              className="pl-8 h-8 text-sm"
            />
          </div>
          <div className="w-full sm:w-48">
            <Select
              value={transactionType}
              onValueChange={(val) => {
                setTransactionType(val);
                setPageIndex(0);
              }}
            >
              <SelectTrigger className="h-8 text-xs bg-white border">
                <SelectValue placeholder="All Types" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Types</SelectItem>
                {transactionTypeDisplayOptions.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="hidden md:flex items-center gap-1.5">
            <Refresh onClick={handleRefresh} />
          </div>
        </div>
      </MobileFilterBar>

      {/* Data Display */}
      <div className={cn(!isMobile && "flex-1 min-h-0")}>
        <div className="md:hidden space-y-2">
          {isLoading ? (
            <Card className="p-6 text-center text-xs text-muted-foreground bg-white">
              Loading transactions...
            </Card>
          ) : transactions.length === 0 ? (
            <Card className="p-8 text-center text-xs text-muted-foreground bg-white">
              No transactions found
            </Card>
          ) : (
            transactions.map((item) => {
              const badge = getTypeBadge(item.type);
              const docs = renderDocBadges(item);
              return (
                <Card key={item.id} className="p-3 space-y-2 bg-white shadow-sm">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-medium text-muted-foreground">#{item.id}</span>
                        <span className="text-xs font-mono font-semibold text-foreground break-all">
                          {item.transactionNo || "-"}
                        </span>
                      </div>
                      <div className="text-xs font-medium text-foreground mt-0.5">
                        {item.lensProduct?.lens_name || "-"}
                      </div>
                    </div>
                    <Badge className={`${badge.color} text-[11px] shrink-0`}>{badge.label}</Badge>
                  </div>

                  {docs}

                  <div className="grid grid-cols-3 gap-1.5 pt-1 text-[11px] bg-slate-50/70 rounded p-2">
                    <div>
                      <span className="block text-[10px] text-muted-foreground">Qty</span>
                      <span className="font-semibold">{item.quantity}</span>
                    </div>
                    <div>
                      <span className="block text-[10px] text-muted-foreground">Unit Price</span>
                      <span className="font-medium">{formatCurrency(item.unitPrice)}</span>
                    </div>
                    <div className="text-right">
                      <span className="block text-[10px] text-muted-foreground">Total</span>
                      <span className="font-semibold text-foreground">{formatCurrency(item.totalValue)}</span>
                    </div>
                  </div>

                  {(item.reason || item.createdByUser?.name || item.transactionDate || item.createdAt) && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground pt-1 border-t">
                      <span className="min-w-0 truncate">{item.reason || "-"}</span>
                      <span className="shrink-0">
                        {formatDate(item.transactionDate || item.createdAt)}
                        {item.createdByUser?.name ? ` · ${item.createdByUser.name}` : ""}
                      </span>
                    </div>
                  )}
                </Card>
              );
            })
          )}
          <InventoryPaginationFooter
            pageIndex={pageIndex}
            pageSize={pageSize}
            totalCount={totalCount}
            onPageChange={setPageIndex}
            onPageSizeChange={(newSize) => {
              setPageSize(newSize);
              setPageIndex(0);
            }}
          />
        </div>

        <div className={cn("hidden md:block", !isMobile && "h-full min-h-0")}>
          <Table
            columns={columns}
            data={transactions}
            totalCount={totalCount}
            pageIndex={pageIndex}
            pageSize={pageSize}
            onPageChange={setPageIndex}
            onPageSizeChange={(newSize) => {
              setPageSize(newSize);
              setPageIndex(0);
            }}
            setSorting={setSorting}
            sorting={sorting}
            loading={isLoading}
            fillHeight={!isMobile}
            emptyMessage="No transactions found"
          />
        </div>
      </div>
    </div>
  );
}

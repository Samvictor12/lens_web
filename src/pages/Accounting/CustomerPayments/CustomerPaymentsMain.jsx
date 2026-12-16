import { useState, useEffect, useCallback, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { Plus, Search, CreditCard, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Table } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FormSelect } from "@/components/ui/form-select";
import { useToast } from "@/hooks/use-toast";
import { Refresh } from "@/components/ui/Refresh";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import {
  getCustomerPayments,
  getCustomerPaymentById,
  getOutstandingInvoices,
} from "@/services/customerPayment";
import { getCashBankLedgers } from "@/services/ledger";
import { getCustomerDropdown } from "@/services/customer";
import { useCustomerPaymentColumns } from "./useCustomerPaymentColumns";
import CreateCustomerPaymentDialog from "./CreateCustomerPaymentDialog";
import CustomerPaymentDetailDialog from "./CustomerPaymentDetailDialog";
import OutstandingInvoicesQueue from "./OutstandingInvoicesQueue";
import PaymentHistoryExpandRow from "@/components/accounting/PaymentHistoryExpandRow";
import CreditDebitNotesTab from "./CreditDebitNotesTab";

const OUTSTANDING_GROUP_OPTIONS = [
  { id: null, name: "No Grouping" },
  { id: "customer", name: "Customer" },
];

function matchesInvoiceSearch(inv, q, group) {
  if (!q) return true;
  const hay = [
    inv.invoiceNo,
    group?.customerName,
    group?.customerCode,
    group?.shopname,
    group?.city,
    group?.phone,
    inv.customer?.name,
    inv.customer?.code,
    inv.customer?.shopname,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return hay.includes(q);
}

export default function CustomerPaymentsMain() {
  const { toast } = useToast();
  const isMobile = useIsMobile();
  const [searchParams, setSearchParams] = useSearchParams();

  const [activeTab, setActiveTab] = useState("outstanding");
  const [payments, setPayments] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [historyFrom, setHistoryFrom] = useState("");
  const [historyTo, setHistoryTo] = useState("");
  const [outstandingSearch, setOutstandingSearch] = useState("");
  const [outstandingCustomerId, setOutstandingCustomerId] = useState(null);
  const [groupBy, setGroupBy] = useState("customer");
  const [pageIndex, setPageIndex] = useState(0);
  const [pageSize, setPageSize] = useState(20);
  const [totalCount, setTotalCount] = useState(0);
  const [sorting, setSorting] = useState([]);

  const [outstandingGroups, setOutstandingGroups] = useState([]);
  const [flatInvoices, setFlatInvoices] = useState([]);
  const [loadingOutstanding, setLoadingOutstanding] = useState(false);
  const [selectedInvoiceIds, setSelectedInvoiceIds] = useState([]);

  const [createOpen, setCreateOpen] = useState(false);
  const [paymentDialogMode, setPaymentDialogMode] = useState("new");
  const [customers, setCustomers] = useState([]);
  const [bankLedgers, setBankLedgers] = useState([]);

  const [detailOpen, setDetailOpen] = useState(false);
  const [selectedPayment, setSelectedPayment] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [expandedPaymentIds, setExpandedPaymentIds] = useState([]);

  const urlCustomerId = searchParams.get("customerId");
  const urlInvoiceId = searchParams.get("invoiceId");
  const urlOpenForm = searchParams.get("openForm");
  const urlAmount = searchParams.get("amount");

  const allInvoices = useMemo(
    () => outstandingGroups.flatMap((g) => g.invoices),
    [outstandingGroups]
  );

  const filteredGroups = useMemo(() => {
    const q = outstandingSearch.trim().toLowerCase();
    return outstandingGroups
      .filter((g) => {
        if (outstandingCustomerId != null && String(g.customerId) !== String(outstandingCustomerId)) {
          return false;
        }
        return true;
      })
      .map((g) => ({
        ...g,
        invoices: g.invoices.filter((inv) => matchesInvoiceSearch(inv, q, g)),
      }))
      .filter((g) => g.invoices.length > 0);
  }, [outstandingGroups, outstandingSearch, outstandingCustomerId]);

  const filteredFlatInvoices = useMemo(() => {
    const q = outstandingSearch.trim().toLowerCase();
    return flatInvoices.filter((inv) => {
      if (outstandingCustomerId != null && String(inv.customerId) !== String(outstandingCustomerId)) {
        return false;
      }
      const group = outstandingGroups.find((g) => g.customerId === inv.customerId);
      return matchesInvoiceSearch(inv, q, group);
    });
  }, [flatInvoices, outstandingSearch, outstandingCustomerId, outstandingGroups]);

  const preselectedInvoices = useMemo(() => {
    const ids = urlInvoiceId
      ? [parseInt(urlInvoiceId)]
      : selectedInvoiceIds;
    return allInvoices.filter((inv) => ids.includes(inv.id));
  }, [allInvoices, selectedInvoiceIds, urlInvoiceId]);

  const hasInvoiceSelection = selectedInvoiceIds.length > 0 || !!urlInvoiceId;

  const recordModeCustomerId =
    urlCustomerId ||
    (preselectedInvoices[0]?.customerId ? String(preselectedInvoices[0].customerId) : "");

  const handleView = async (p) => {
    setLoadingDetail(true);
    setDetailOpen(true);
    try {
      const res = await getCustomerPaymentById(p.id);
      setSelectedPayment(res.data);
    } catch {
      toast({ variant: "destructive", title: "Failed to load payment details" });
      setDetailOpen(false);
    } finally {
      setLoadingDetail(false);
    }
  };

  const toggleExpand = (id) => {
    setExpandedPaymentIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const columns = useCustomerPaymentColumns(handleView, {
    expandedIds: expandedPaymentIds,
    onToggleExpand: toggleExpand,
  });

  const fetchOutstanding = useCallback(async () => {
    setLoadingOutstanding(true);
    try {
      const [groupedRes, flatRes] = await Promise.all([
        getOutstandingInvoices({ groupBy: "customer" }),
        getOutstandingInvoices({ groupBy: "flat" }),
      ]);
      setOutstandingGroups(groupedRes.data?.groups || []);
      setFlatInvoices(flatRes.data?.invoices || []);
    } catch {
      toast({ variant: "destructive", title: "Failed to load outstanding invoices" });
    } finally {
      setLoadingOutstanding(false);
    }
  }, [refreshKey]);

  const fetchPayments = useCallback(async () => {
    setIsLoading(true);
    try {
      const params = { page: pageIndex + 1, limit: pageSize };
      if (searchQuery) params.search = searchQuery;
      if (historyFrom) params.from = historyFrom;
      if (historyTo) params.to = historyTo;
      const res = await getCustomerPayments(params);
      setPayments(res.data || []);
      setTotalCount(res.pagination?.total ?? (res.data?.length || 0));
    } catch {
      toast({ variant: "destructive", title: "Failed to load payments" });
    } finally {
      setIsLoading(false);
    }
  }, [pageIndex, pageSize, searchQuery, historyFrom, historyTo, refreshKey]);

  const fetchDropdownData = useCallback(async () => {
    try {
      const [custRes, ledgers] = await Promise.all([
        getCustomerDropdown(),
        getCashBankLedgers(),
      ]);
      if (custRes.success) setCustomers(custRes.data || []);
      setBankLedgers(Array.isArray(ledgers) ? ledgers : []);
    } catch {
      // Non-critical
    }
  }, []);

  useEffect(() => {
    fetchDropdownData();
  }, []);

  useEffect(() => {
    if (activeTab === "outstanding") fetchOutstanding();
    else if (activeTab === "history") fetchPayments();
  }, [activeTab, fetchOutstanding, fetchPayments]);

  useEffect(() => {
    if (urlInvoiceId) {
      setSelectedInvoiceIds([parseInt(urlInvoiceId)]);
      setPaymentDialogMode("record");
    }
    if (urlCustomerId) {
      setOutstandingCustomerId(urlCustomerId);
    }
    if (urlOpenForm === "1") {
      setPaymentDialogMode("new");
      setCreateOpen(true);
      setActiveTab("outstanding");
    }
  }, [urlInvoiceId, urlOpenForm, urlCustomerId]);

  const handleRefresh = () => {
    setRefreshKey((k) => k + 1);
    toast({ title: "Refreshed" });
  };

  const handleRecordPayment = () => {
    if (!hasInvoiceSelection) {
      toast({ variant: "destructive", title: "Select at least one invoice" });
      return;
    }
    setPaymentDialogMode("record");
    setCreateOpen(true);
  };

  const handleNewPayment = () => {
    setPaymentDialogMode("new");
    setCreateOpen(true);
  };

  const clearDeepLink = () => {
    if (urlCustomerId || urlInvoiceId || urlOpenForm) {
      setSearchParams({});
    }
  };

  return (
    <div
      className={cn(
        "flex flex-col gap-2 p-2 sm:p-2 md:p-3",
        isMobile ? "min-h-0 pb-6" : "h-full min-h-0 overflow-hidden"
      )}
    >
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <h1 className="text-lg sm:text-xl md:text-2xl font-bold">Customer Payments</h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Record receipts against outstanding invoices
          </p>
        </div>
        <div className="flex gap-1.5">
          {hasInvoiceSelection && (
            <Button
              size="xs"
              variant="outline"
              className="gap-1.5 h-8 px-2.5"
              onClick={handleRecordPayment}
            >
              <CreditCard className="h-3.5 w-3.5" />
              <span>Record Payment</span>
            </Button>
          )}
          {!hasInvoiceSelection && (
            <Button size="xs" className="gap-1.5 h-8 px-2.5" onClick={handleNewPayment}>
              <Plus className="h-3.5 w-3.5" />
              <span>New Payment</span>
            </Button>
          )}
        </div>
      </div>

      <Tabs
        value={activeTab}
        onValueChange={setActiveTab}
        className={cn("flex flex-col", !isMobile && "min-h-0 flex-1 overflow-hidden")}
      >
        <TabsList
          scrollable
          className="flex w-full overflow-x-auto no-scrollbar sm:grid sm:grid-cols-3 mb-3 flex-shrink-0"
        >
          <TabsTrigger value="outstanding">Outstanding Invoices</TabsTrigger>
          <TabsTrigger value="history">Payment History</TabsTrigger>
          <TabsTrigger value="creditNotes">Credit Notes</TabsTrigger>
        </TabsList>

        <TabsContent
          value="outstanding"
          className={cn(
            "mt-0 flex flex-col gap-2",
            !isMobile && "min-h-0 flex-1 overflow-hidden"
          )}
        >
          <Card className="p-2 flex-shrink-0">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  placeholder="Search invoice, customer..."
                  value={outstandingSearch}
                  onChange={(e) => setOutstandingSearch(e.target.value)}
                  className="pl-9 h-8 text-sm"
                />
              </div>
              <div className="flex items-center gap-2 shrink-0 min-w-0">
                <span className="text-xs font-medium text-muted-foreground whitespace-nowrap">
                  Group by:
                </span>
                <div className="min-w-0 flex-1 sm:w-40 sm:flex-none">
                  <FormSelect
                    name="groupBy"
                    options={OUTSTANDING_GROUP_OPTIONS}
                    value={groupBy}
                    onChange={(value) => setGroupBy(value ?? null)}
                    placeholder="None"
                    isSearchable={false}
                    isClearable={false}
                  />
                </div>
              </div>
              <div className="w-full sm:w-48 shrink-0">
                <FormSelect
                  name="customerFilter"
                  options={customers}
                  value={outstandingCustomerId}
                  onChange={(value) => setOutstandingCustomerId(value ?? null)}
                  placeholder="All customers"
                  isSearchable={true}
                  isClearable={true}
                />
              </div>
              <Refresh onClick={handleRefresh} />
            </div>
          </Card>

          <Card className={cn("p-2 flex flex-col", !isMobile && "min-h-0 flex-1 overflow-hidden")}>
            {loadingOutstanding ? (
              <p className="text-xs text-muted-foreground py-4 text-center">Loading...</p>
            ) : (
              <div className={cn(!isMobile && "min-h-0 flex-1 overflow-y-auto")}>
                <OutstandingInvoicesQueue
                  groups={filteredGroups}
                  flatInvoices={filteredFlatInvoices}
                  grouped={groupBy === "customer"}
                  selectedIds={selectedInvoiceIds}
                  onSelectionChange={setSelectedInvoiceIds}
                />
              </div>
            )}
          </Card>
        </TabsContent>

        <TabsContent
          value="history"
          className={cn("mt-0 flex flex-col gap-2", !isMobile && "flex-1 min-h-0")}
        >
          <Card className="p-2 flex-shrink-0">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  placeholder="Search by receipt, customer..."
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPageIndex(0);
                  }}
                  className="pl-9 h-8 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 sm:flex items-center gap-1.5 shrink-0">
                <Input
                  type="date"
                  aria-label="From"
                  className="h-8 w-full sm:w-36 text-sm"
                  value={historyFrom}
                  onChange={(e) => {
                    setHistoryFrom(e.target.value);
                    setPageIndex(0);
                  }}
                />
                <Input
                  type="date"
                  aria-label="To"
                  className="h-8 w-full sm:w-36 text-sm"
                  value={historyTo}
                  onChange={(e) => {
                    setHistoryTo(e.target.value);
                    setPageIndex(0);
                  }}
                />
                {(historyFrom || historyTo) && (
                  <Button
                    variant="ghost"
                    size="xs"
                    className="h-8 px-2"
                    onClick={() => {
                      setHistoryFrom("");
                      setHistoryTo("");
                      setPageIndex(0);
                    }}
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
              <Refresh onClick={handleRefresh} />
            </div>
          </Card>
          <div className={cn(!isMobile && "flex-1 min-h-0")}>
            <Table
              data={payments}
              columns={columns}
              pageIndex={pageIndex}
              pageSize={pageSize}
              totalCount={totalCount}
              onPageChange={setPageIndex}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPageIndex(0);
              }}
              loading={isLoading}
              sorting={sorting}
              setSorting={setSorting}
              pagination
              fillHeight={!isMobile}
              emptyMessage="No customer payments found"
              expandedRowIds={expandedPaymentIds}
              renderExpandedRow={(p) => (
                <PaymentHistoryExpandRow type="customer" payment={p} />
              )}
            />
          </div>
        </TabsContent>

        <TabsContent
          value="creditNotes"
          className={cn("mt-0 flex flex-col gap-2", !isMobile && "flex-1 min-h-0")}
        >
          <CreditDebitNotesTab type="credit" customers={customers} />
        </TabsContent>
      </Tabs>

      <CreateCustomerPaymentDialog
        open={createOpen}
        onOpenChange={(open) => {
          setCreateOpen(open);
          if (!open) clearDeepLink();
        }}
        mode={paymentDialogMode}
        customers={customers}
        bankLedgers={bankLedgers}
        preselectedCustomerId={
          paymentDialogMode === "record" ? recordModeCustomerId : urlCustomerId || ""
        }
        preselectedInvoiceIds={
          paymentDialogMode === "record"
            ? urlInvoiceId
              ? [parseInt(urlInvoiceId)]
              : selectedInvoiceIds
            : []
        }
        preselectedInvoices={allInvoices}
        prefillAmount={urlAmount || ""}
        onCreated={() => {
          fetchPayments();
          fetchOutstanding();
          setSelectedInvoiceIds([]);
          clearDeepLink();
        }}
      />

      <CustomerPaymentDetailDialog
        open={detailOpen}
        onOpenChange={setDetailOpen}
        payment={loadingDetail ? null : selectedPayment}
        onCancelled={() => setRefreshKey((k) => k + 1)}
      />
    </div>
  );
}

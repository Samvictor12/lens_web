import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Plus,
  CreditCard,
  PackageCheck,
  Receipt,
  History,
  FileText,
  Wallet,
  BookOpen,
  Search,
  X,
  Banknote,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Table } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FormSelect } from "@/components/ui/form-select";
import { Refresh } from "@/components/ui/Refresh";
import { MobileFilterBar, buildFilterSummaryText } from "@/components/ui/mobile-filter-bar";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import {
  getVendorPayments,
  getVendorPaymentById,
  getOutstandingVendorInvoices,
  getVendorPaymentStats,
} from "@/services/vendorPayment";
import { getCashBankLedgers } from "@/services/ledger";
import { getVendorDropdown } from "@/services/vendor";
import { getLensProductsDropdown } from "@/services/saleOrder";
import { currentMonthRange } from "@/constants/accountingPaths";
import { useVendorPaymentColumns } from "./useVendorPaymentColumns";
import CreateVendorInvoiceDialog from "./CreateVendorInvoiceDialog";
import CreateVendorPaymentFromInvoicesDialog from "./CreateVendorPaymentFromInvoicesDialog";
import MarkIndirectExpenseDialog from "./MarkIndirectExpenseDialog";
import PayExpenseBillDialog from "./PayExpenseBillDialog";
import VendorPaymentDetailDialog from "./VendorPaymentDetailDialog";
import OutstandingVendorInvoicesQueue from "./OutstandingVendorInvoicesQueue";
import PaymentHistoryExpandRow from "@/components/accounting/PaymentHistoryExpandRow";
import VendorCreditDebitNotesTab from "./VendorCreditDebitNotesTab";
import VendorPaymentsKpis from "./VendorPaymentsKpis";
import AwaitingVendorBillsTab from "./AwaitingVendorBillsTab";
import TargetPaymentTab from "./TargetPaymentTab";
import VendorLedgerTab from "./VendorLedgerTab";
import IndirectExpensesTab from "./IndirectExpensesTab";
import SpotExpenseDialog from "../Expenses/SpotExpenseDialog";
import { listSpotExpenses } from "@/services/spotExpense";
import { listVendorIndirectExpensePayments } from "@/services/vendorIndirectExpense";
import { VENDOR_INVOICE_LIST_STATUS_FILTER_OPTIONS } from "./VendorPayments.constants";

function ledgerCodeName(ledger) {
  if (!ledger) return "";
  if (ledger.ledgerCode && ledger.ledgerName) return `${ledger.ledgerCode} — ${ledger.ledgerName}`;
  return ledger.ledgerCode || ledger.ledgerName || "";
}

function spotPaymentRow(spot) {
  const expenseFor = ledgerCodeName(spot.expenseForLedger);
  const paidThrough = ledgerCodeName(spot.paidThroughLedger);
  return {
    rowKind: "spot",
    id: spot.id,
    voucherNumber: spot.spotExpenseNumber || "",
    postingDate: spot.postingDate,
    paymentDate: spot.paymentDate || spot.postingDate,
    vendorLabel: `${expenseFor} paid by ${paidThrough}`,
    amount: spot.amount,
  };
}

function iepvPaymentRow(voucher) {
  const expenseFor = ledgerCodeName(voucher.liabilityLedger);
  const paidThrough = ledgerCodeName(voucher.bankLedger);
  return {
    rowKind: "iepv",
    id: voucher.id,
    voucherNumber: voucher.voucherNumber || "",
    paymentDate: voucher.paymentDate,
    vendorLabel: `${expenseFor} paid by ${paidThrough}`,
    amount: voucher.totalAmount,
    totalAmount: voucher.totalAmount,
    paymentMethod: voucher.paymentMethod,
    referenceNo: voucher.referenceNo,
  };
}

function matchesInvoiceSearch(inv, q, group) {
  if (!q) return true;
  const hay = [
    inv.invoiceNumber,
    inv.supplierInvoiceNo,
    group?.vendorName,
    group?.vendorCode,
    inv.status,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return hay.includes(q);
}

export default function VendorPaymentsMain() {
  const { toast } = useToast();
  const isMobile = useIsMobile();
  const [searchParams, setSearchParams] = useSearchParams();
  const monthDefaults = useMemo(() => currentMonthRange(), []);

  const [activeTab, setActiveTab] = useState(
    () => searchParams.get("tab") || "awaiting"
  );
  const [filters, setFilters] = useState({
    startDate: monthDefaults.startDate,
    endDate: monthDefaults.endDate,
    vendorId: searchParams.get("vendorId") || "",
    productId: "",
  });
  const [refreshKey, setRefreshKey] = useState(0);

  const [createInvoiceOpen, setCreateInvoiceOpen] = useState(false);
  const [createForVendor, setCreateForVendor] = useState("");
  const [createForPoIds, setCreateForPoIds] = useState([]);
  const [recordPaymentOpen, setRecordPaymentOpen] = useState(false);
  const [paymentPreselectedVendorId, setPaymentPreselectedVendorId] = useState("");
  const [paymentPreselectedInvoiceIds, setPaymentPreselectedInvoiceIds] = useState([]);
  const [paymentPrefillAmount, setPaymentPrefillAmount] = useState("");
  const [markExpenseOpen, setMarkExpenseOpen] = useState(false);
  const [payExpenseBillOpen, setPayExpenseBillOpen] = useState(false);
  const [spotExpenseOpen, setSpotExpenseOpen] = useState(false);
  const [expenseView, setExpenseView] = useState(null);
  const [paymentView, setPaymentView] = useState(null);
  const [expensePaymentPopup, setExpensePaymentPopup] = useState(null);
  const [expensePaidRefreshKey, setExpensePaidRefreshKey] = useState(0);
  const [debitNoteCreateOpen, setDebitNoteCreateOpen] = useState(false);
  const [vendors, setVendors] = useState([]);
  const [products, setProducts] = useState([]);
  const [bankLedgers, setBankLedgers] = useState([]);

  const [outstandingGroups, setOutstandingGroups] = useState([]);
  const [flatInvoices, setFlatInvoices] = useState([]);
  const [loadingOutstanding, setLoadingOutstanding] = useState(false);
  const [selectedInvoiceIds, setSelectedInvoiceIds] = useState([]);
  const [outstandingSearch, setOutstandingSearch] = useState("");
  const [billsTabVendorId, setBillsTabVendorId] = useState("");
  const [billInvoiceStatus, setBillInvoiceStatus] = useState("OPEN");

  const [payments, setPayments] = useState([]);
  const [isLoadingPayments, setIsLoadingPayments] = useState(false);
  const [paymentSearch, setPaymentSearch] = useState("");
  const [pageIndex, setPageIndex] = useState(0);
  const [pageSize, setPageSize] = useState(20);
  const [totalCount, setTotalCount] = useState(0);
  const [sorting, setSorting] = useState([]);
  const [expandedPaymentIds, setExpandedPaymentIds] = useState([]);
  const [detailOpen, setDetailOpen] = useState(false);
  const [selectedPayment, setSelectedPayment] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  useEffect(() => {
    const tab = searchParams.get("tab");
    if (tab) setActiveTab(tab);
  }, [searchParams]);

  useEffect(() => {
    if (searchParams.get("openPayment") !== "1") return;
    const vendorId = searchParams.get("vendorId") || filters.vendorId || "";
    const invoiceIdsParam = searchParams.get("invoiceIds") || searchParams.get("invoiceId") || "";
    const ids = invoiceIdsParam
      ? invoiceIdsParam
          .split(",")
          .map((x) => parseInt(x, 10))
          .filter((n) => !Number.isNaN(n))
      : [];
    setPaymentPreselectedVendorId(vendorId ? String(vendorId) : "");
    setPaymentPreselectedInvoiceIds(ids);
    setPaymentPrefillAmount(searchParams.get("amount") || "");
    setRecordPaymentOpen(true);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete("openPayment");
      return next;
    });
  }, [searchParams, filters.vendorId, setSearchParams]);

  useEffect(() => {
    (async () => {
      try {
        const [vendorRes, prodRes, ledgers] = await Promise.all([
          getVendorDropdown(),
          getLensProductsDropdown(),
          getCashBankLedgers(),
        ]);
        if (vendorRes.success) setVendors(vendorRes.data || []);
        setBankLedgers(Array.isArray(ledgers) ? ledgers : []);
        const prodList = prodRes?.data || prodRes || [];
        setProducts(
          (Array.isArray(prodList) ? prodList : []).map((p) => ({
            id: p.id ?? p.value,
            name: p.lens_name || p.name || p.label || `Product #${p.id}`,
          }))
        );
      } catch {
        // non-critical
      }
    })();
  }, []);

  const statsParams = useMemo(
    () => ({
      startDate: filters.startDate || undefined,
      endDate: filters.endDate || undefined,
      vendorId: filters.vendorId || undefined,
      productId: filters.productId || undefined,
    }),
    [filters]
  );

  const { data: statsRes, isLoading: statsLoading } = useQuery({
    queryKey: ["vendor-payments-stats", statsParams, refreshKey],
    queryFn: () => getVendorPaymentStats(statsParams),
    staleTime: 30_000,
  });

  const stats = statsRes?.data || {};

  const effectiveBillsVendorId = billsTabVendorId || filters.vendorId;

  const fetchOutstanding = useCallback(async () => {
    setLoadingOutstanding(true);
    try {
      const params = {
        ...(effectiveBillsVendorId && { vendorId: effectiveBillsVendorId }),
        ...(filters.productId && { productId: filters.productId }),
        status: billInvoiceStatus,
      };
      const [groupedRes, flatRes] = await Promise.all([
        getOutstandingVendorInvoices({ groupBy: "vendor", ...params }),
        getOutstandingVendorInvoices({ groupBy: "flat", ...params }),
      ]);
      setOutstandingGroups(groupedRes.data?.groups || []);
      setFlatInvoices(flatRes.data?.invoices || []);
    } catch {
      toast({ variant: "destructive", title: "Failed to load vendor bills" });
    } finally {
      setLoadingOutstanding(false);
    }
  }, [
    effectiveBillsVendorId,
    filters.productId,
    billInvoiceStatus,
    refreshKey,
    toast,
  ]);

  const fetchPayments = useCallback(async () => {
    setIsLoadingPayments(true);
    try {
      const params = {
        page: pageIndex + 1,
        limit: pageSize,
        ...(paymentSearch && { search: paymentSearch }),
        ...(filters.vendorId && { vendorId: filters.vendorId }),
        ...(filters.startDate && { from: filters.startDate }),
        ...(filters.endDate && { to: filters.endDate }),
      };
      const spotParams = {
        ...(filters.startDate && { from: filters.startDate }),
        ...(filters.endDate && { to: filters.endDate }),
      };
      const [res, spotRes, iepvRes] = await Promise.all([
        getVendorPayments(params),
        filters.vendorId ? Promise.resolve({ data: [] }) : listSpotExpenses(spotParams),
        filters.vendorId ? Promise.resolve({ data: [] }) : listVendorIndirectExpensePayments(spotParams),
      ]);
      const voucherRows = res.data || [];
      const spotRows = (Array.isArray(spotRes?.data) ? spotRes.data : []).map(spotPaymentRow);
      const iepvRows = (Array.isArray(iepvRes?.data) ? iepvRes.data : []).map(iepvPaymentRow);
      setPayments([...spotRows, ...iepvRows, ...voucherRows]);
      setTotalCount((res.pagination?.total ?? voucherRows.length) + spotRows.length + iepvRows.length);
    } catch {
      toast({ variant: "destructive", title: "Failed to load payments" });
    } finally {
      setIsLoadingPayments(false);
    }
  }, [
    pageIndex,
    pageSize,
    paymentSearch,
    filters.vendorId,
    filters.startDate,
    filters.endDate,
    refreshKey,
    toast,
  ]);

  useEffect(() => {
    fetchOutstanding();
  }, [fetchOutstanding]);

  useEffect(() => {
    if (activeTab === "payments") fetchPayments();
  }, [activeTab, fetchPayments]);

  const allInvoices = useMemo(
    () => outstandingGroups.flatMap((g) => g.invoices),
    [outstandingGroups]
  );

  const filteredGroups = useMemo(() => {
    const q = outstandingSearch.trim().toLowerCase();
    return outstandingGroups
      .map((g) => ({
        ...g,
        invoices: g.invoices.filter((inv) => matchesInvoiceSearch(inv, q, g)),
      }))
      .filter((g) => g.invoices.length > 0);
  }, [outstandingGroups, outstandingSearch]);

  const filteredFlatInvoices = useMemo(() => {
    const q = outstandingSearch.trim().toLowerCase();
    return flatInvoices.filter((inv) => {
      const group = outstandingGroups.find((g) => g.vendorId === inv.vendorId);
      return matchesInvoiceSearch(inv, q, group);
    });
  }, [flatInvoices, outstandingSearch, outstandingGroups]);

  const hasInvoiceSelection = selectedInvoiceIds.length > 0;

  const openRecordPayment = useCallback((opts = {}) => {
    if (opts.invoice) {
      const inv = opts.invoice;
      setPaymentPreselectedVendorId(String(inv.vendorId));
      setPaymentPreselectedInvoiceIds([inv.id]);
      setPaymentPrefillAmount(String(Math.max(0, inv.outstanding || 0).toFixed(2)));
      setRecordPaymentOpen(true);
      return;
    }
    if (hasInvoiceSelection) {
      const selected = allInvoices.filter((inv) => selectedInvoiceIds.includes(inv.id));
      const vendorId = selected[0]?.vendorId;
      if (!vendorId) {
        toast({ variant: "destructive", title: "Selected bills must belong to one vendor" });
        return;
      }
      const sameVendor = selected.every((inv) => inv.vendorId === vendorId);
      if (!sameVendor) {
        toast({ variant: "destructive", title: "Select bills from a single vendor" });
        return;
      }
      const prefill = selected.reduce((sum, inv) => sum + (parseFloat(inv.outstanding) || 0), 0);
      setPaymentPreselectedVendorId(String(vendorId));
      setPaymentPreselectedInvoiceIds([...selectedInvoiceIds]);
      setPaymentPrefillAmount(prefill > 0 ? String(prefill.toFixed(2)) : "");
      setRecordPaymentOpen(true);
      return;
    }
    setPaymentPreselectedVendorId(filters.vendorId ? String(filters.vendorId) : "");
    setPaymentPreselectedInvoiceIds([]);
    setPaymentPrefillAmount("");
    setRecordPaymentOpen(true);
  }, [
    hasInvoiceSelection,
    allInvoices,
    selectedInvoiceIds,
    filters.vendorId,
    toast,
  ]);

  const openCreateInvoice = useCallback((vendorId = "", poIds = []) => {
    setCreateForVendor(vendorId ? String(vendorId) : "");
    setCreateForPoIds(
      Array.isArray(poIds) ? poIds.filter((id) => id != null && id !== "") : []
    );
    setCreateInvoiceOpen(true);
  }, []);

  const closeCreateInvoice = useCallback((open) => {
    setCreateInvoiceOpen(open);
    if (!open) {
      setCreateForVendor("");
      setCreateForPoIds([]);
    }
  }, []);

  const closeExpenseForms = useCallback(() => {
    setMarkExpenseOpen(false);
    setExpenseView(null);
    setExpensePaymentPopup(null);
  }, []);

  const closePaymentForms = useCallback(() => {
    setPayExpenseBillOpen(false);
    setPaymentView(null);
    setExpensePaymentPopup(null);
  }, []);

  const closeExpensePaymentPopup = useCallback(() => {
    setExpensePaymentPopup(null);
    setExpensePaidRefreshKey((key) => key + 1);
    setRefreshKey((k) => k + 1);
  }, []);

  const openPaymentFromExpense = useCallback((target) => {
    if (!target?.kind || target.id == null || target.id === "") return;
    setExpensePaymentPopup({ kind: target.kind, id: target.id, mode: "edit" });
  }, []);

  const openExpenseView = (kind, id) => {
    setSpotExpenseOpen(false);
    setPayExpenseBillOpen(false);
    setPaymentView(null);
    setMarkExpenseOpen(false);
    setExpenseView({ kind, id, mode: "view" });
  };

  const openPaymentView = (kind, id) => {
    setSpotExpenseOpen(false);
    setMarkExpenseOpen(false);
    setExpenseView(null);
    setPayExpenseBillOpen(false);
    setPaymentView({ kind, id, mode: "view" });
  };

  const headerActions = useMemo(() => {
    switch (activeTab) {
      case "awaiting":
        return [
          {
            label: "Register Bill",
            icon: Plus,
            onClick: () => openCreateInvoice("", []),
          },
        ];
      case "bills":
        return [
          {
            label: "Record Payment",
            icon: CreditCard,
            onClick: () => openRecordPayment(),
          },
        ];
      case "indirect":
        return [
          {
            label: "Spot Expenses",
            icon: Wallet,
            testId: "spot-expenses-open",
            onClick: () => {
              closeExpenseForms();
              closePaymentForms();
              setSpotExpenseOpen(true);
            },
          },
          {
            label: "Mark Expense",
            icon: Banknote,
            onClick: () => {
              closeExpenseForms();
              closePaymentForms();
              setSpotExpenseOpen(false);
              setMarkExpenseOpen(true);
            },
          },
          {
            label: "Pay Expense Bill",
            icon: CreditCard,
            onClick: () => {
              closeExpenseForms();
              closePaymentForms();
              setSpotExpenseOpen(false);
              setPayExpenseBillOpen(true);
            },
          },
        ];
      case "debitNotes":
        return [
          {
            label: "New Debit Note",
            icon: FileText,
            onClick: () => setDebitNoteCreateOpen(true),
          },
        ];
      default:
        return [];
    }
  }, [activeTab, openCreateInvoice, openRecordPayment, closeExpenseForms, closePaymentForms]);

  const handleViewPayment = async (p) => {
    if (p?.rowKind === "spot") {
      openPaymentView("spot", p.id);
      return;
    }
    if (p?.rowKind === "iepv") {
      openPaymentView("iepv", p.id);
      return;
    }
    setLoadingDetail(true);
    setDetailOpen(true);
    try {
      const res = await getVendorPaymentById(p.id);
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

  const columns = useVendorPaymentColumns(handleViewPayment, {
    expandedIds: expandedPaymentIds,
    onToggleExpand: toggleExpand,
  });

  const handleRefresh = () => {
    setRefreshKey((k) => k + 1);
    toast({ title: "Refreshed" });
  };

  const syncActiveTab = useCallback(
    (tab) => {
      setActiveTab(tab);
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.set("tab", tab);
        return next;
      });
    },
    [setSearchParams]
  );

  const handleKpiNavigate = useCallback(
    (key) => {
      if (key === "awaitingBills") {
        syncActiveTab("awaiting");
        return;
      }
      if (key === "outstanding") {
        setBillInvoiceStatus("OPEN");
        syncActiveTab("bills");
        return;
      }
      if (key === "totalIndirectExpenses") {
        syncActiveTab("indirect");
        return;
      }
      if (key === "targetPayment") {
        syncActiveTab("target");
        return;
      }
      if (key === "totalPayment") {
        syncActiveTab("payments");
      }
    },
    [syncActiveTab]
  );

  const handleTabChange = useCallback(
    (tab) => {
      if (tab === "bills") {
        setBillInvoiceStatus("OPEN");
      }
      syncActiveTab(tab);
    },
    [syncActiveTab]
  );

  const productOptions = useMemo(
    () => products.map((p) => ({ id: p.id, name: p.name })),
    [products]
  );

  const collectibleParams = useMemo(
    () => ({
      endDate: filters.endDate,
      vendorId: filters.vendorId,
      productId: filters.productId,
    }),
    [filters.endDate, filters.vendorId, filters.productId]
  );

  const selectedVendorName = useMemo(
    () => vendors.find((v) => String(v.id ?? v.value) === String(filters.vendorId))?.name,
    [vendors, filters.vendorId]
  );
  const selectedProductName = useMemo(
    () => productOptions.find((p) => String(p.id) === String(filters.productId))?.name,
    [productOptions, filters.productId]
  );
  const hasCustomDates =
    filters.startDate !== monthDefaults.startDate || filters.endDate !== monthDefaults.endDate;
  const activeFilterCount =
    (filters.vendorId ? 1 : 0) + (filters.productId ? 1 : 0) + (hasCustomDates ? 1 : 0);
  const filterSummary = buildFilterSummaryText([
    filters.startDate && filters.endDate ? `${filters.startDate} – ${filters.endDate}` : "",
    selectedVendorName,
    selectedProductName,
  ]);

  return (
    <div
      className={cn(
        "flex flex-col gap-2 p-2 sm:p-2 md:p-3",
        isMobile ? "min-h-0 pb-6" : "h-full min-h-0 overflow-hidden"
      )}
    >
      <div className="flex items-center justify-between flex-wrap gap-2 flex-shrink-0">
        <div className="min-w-0">
          <h1 className="text-lg sm:text-xl md:text-2xl font-bold">Vendor Bills & Expenses</h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Direct bills · expenses · payments · vendor ledger
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {headerActions.map((action) => (
            <Button
              key={action.label}
              size="xs"
              className="gap-1.5 h-8 px-2.5"
              data-testid={action.testId}
              onClick={action.onClick}
            >
              <action.icon className="h-3.5 w-3.5" />
              <span>{action.label}</span>
            </Button>
          ))}
        </div>
      </div>

      <MobileFilterBar
        title="Filters"
        summary={filterSummary}
        activeCount={activeFilterCount}
        actions={<Refresh onClick={handleRefresh} />}
      >
        <div className="grid grid-cols-2 sm:flex sm:flex-row flex-wrap items-stretch sm:items-end gap-2">
          <div className="space-y-1">
            <Label className="text-xs">From</Label>
            <Input
              type="date"
              className="h-8 w-full sm:w-36 text-sm"
              value={filters.startDate}
              onChange={(e) => setFilters((f) => ({ ...f, startDate: e.target.value }))}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">To</Label>
            <Input
              type="date"
              className="h-8 w-full sm:w-36 text-sm"
              value={filters.endDate}
              onChange={(e) => setFilters((f) => ({ ...f, endDate: e.target.value }))}
            />
          </div>
          <div className="col-span-2 space-y-1 w-full sm:w-48">
            <Label className="text-xs">Vendor</Label>
            <FormSelect
              options={vendors}
              value={filters.vendorId || null}
              onChange={(v) =>
                setFilters((f) => ({ ...f, vendorId: v != null ? String(v) : "" }))
              }
              placeholder="All vendors"
              isSearchable
              isClearable
            />
          </div>
          <div className="col-span-2 space-y-1 w-full sm:w-48">
            <Label className="text-xs">Product</Label>
            <FormSelect
              options={productOptions}
              value={filters.productId || null}
              onChange={(v) =>
                setFilters((f) => ({ ...f, productId: v != null ? String(v) : "" }))
              }
              placeholder="All products"
              isSearchable
              isClearable
            />
          </div>
          <div className="col-span-2 flex items-center justify-end sm:justify-start gap-1.5">
            <Button
              variant="ghost"
              size="xs"
              className="h-8 px-2"
              onClick={() =>
                setFilters({
                  startDate: monthDefaults.startDate,
                  endDate: monthDefaults.endDate,
                  vendorId: "",
                  productId: "",
                })
              }
            >
              <X className="h-3.5 w-3.5" />
              Reset
            </Button>
            <span className="hidden md:inline-flex">
              <Refresh onClick={handleRefresh} />
            </span>
          </div>
        </div>
      </MobileFilterBar>

      <VendorPaymentsKpis
        stats={stats}
        loading={statsLoading}
        onKpiNavigate={handleKpiNavigate}
      />

      <Tabs
        value={activeTab}
        onValueChange={handleTabChange}
        className={cn(
          "flex flex-col",
          !isMobile && "min-h-0 flex-1 overflow-hidden"
        )}
      >
        <TabsList
          scrollable
          className="flex w-full overflow-x-auto no-scrollbar lg:grid lg:grid-cols-7 mb-2 flex-shrink-0 h-auto gap-1"
        >
          <TabsTrigger value="awaiting" className="gap-1.5 text-xs sm:text-sm px-3">
            <PackageCheck className="h-3.5 w-3.5 shrink-0" />
            <span>Awaiting Bills</span>
          </TabsTrigger>
          <TabsTrigger value="bills" className="gap-1.5 text-xs sm:text-sm px-3">
            <Receipt className="h-3.5 w-3.5 shrink-0" />
            <span>Vendor Bills</span>
          </TabsTrigger>
          <TabsTrigger value="indirect" className="gap-1.5 text-xs sm:text-sm px-3">
            <Banknote className="h-3.5 w-3.5 shrink-0" />
            <span>Expenses</span>
          </TabsTrigger>
          <TabsTrigger value="payments" className="gap-1.5 text-xs sm:text-sm px-3">
            <History className="h-3.5 w-3.5 shrink-0" />
            <span>Payments</span>
          </TabsTrigger>
          <TabsTrigger value="debitNotes" className="gap-1.5 text-xs sm:text-sm px-3">
            <FileText className="h-3.5 w-3.5 shrink-0" />
            <span>Debit Notes</span>
          </TabsTrigger>
          <TabsTrigger value="target" className="gap-1.5 text-xs sm:text-sm px-3">
            <Wallet className="h-3.5 w-3.5 shrink-0" />
            <span>Target</span>
          </TabsTrigger>
          <TabsTrigger value="ledger" className="gap-1.5 text-xs sm:text-sm px-3">
            <BookOpen className="h-3.5 w-3.5 shrink-0" />
            <span>Ledger</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent
          value="awaiting"
          className={cn(
            "mt-0 flex flex-col",
            !isMobile && "min-h-0 flex-1 overflow-hidden"
          )}
        >
          <div className={cn(!isMobile && "overflow-y-auto flex-1", "pb-4")}>
            <AwaitingVendorBillsTab filters={filters} refreshKey={refreshKey} />
          </div>
        </TabsContent>

        <TabsContent
          value="bills"
          className={cn(
            "mt-0 flex flex-col gap-2",
            !isMobile && "min-h-0 flex-1 overflow-hidden"
          )}
        >
          <Card className="p-2 flex-shrink-0">
            <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-2 flex-wrap">
              <div className="relative flex-1 min-w-0 lg:min-w-[12rem]">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  placeholder="Invoice number or supplier invoice no…"
                  value={outstandingSearch}
                  onChange={(e) => setOutstandingSearch(e.target.value)}
                  className="pl-9 h-8 text-sm"
                />
              </div>
              <div className="space-y-1 w-full lg:w-48 shrink-0">
                <Label className="text-xs sr-only">Vendor</Label>
                <FormSelect
                  options={vendors}
                  value={billsTabVendorId || null}
                  onChange={(v) => setBillsTabVendorId(v != null ? String(v) : "")}
                  placeholder={filters.vendorId ? "Tab vendor (optional)" : "All vendors"}
                  isSearchable
                  isClearable
                />
              </div>
              <div className="flex items-center gap-2 w-full lg:w-auto shrink-0">
                <span className="text-xs font-medium text-muted-foreground whitespace-nowrap">
                  Status:
                </span>
                <div className="flex-1 lg:w-44">
                  <FormSelect
                    name="billInvoiceStatus"
                    options={VENDOR_INVOICE_LIST_STATUS_FILTER_OPTIONS}
                    value={billInvoiceStatus}
                    onChange={(value) => setBillInvoiceStatus(value ?? "OPEN")}
                    placeholder="Status"
                    isSearchable={false}
                    isClearable={false}
                  />
                </div>
              </div>
            </div>
          </Card>
          <Card
            className={cn(
              "p-2 flex flex-col",
              !isMobile && "min-h-0 flex-1 overflow-hidden"
            )}
          >
            {loadingOutstanding ? (
              <p className="text-xs text-muted-foreground py-4 text-center">Loading…</p>
            ) : (
              <div className={cn(!isMobile && "min-h-0 flex-1 overflow-y-auto")}>
                <OutstandingVendorInvoicesQueue
                  groups={filteredGroups}
                  flatInvoices={filteredFlatInvoices}
                  grouped
                  selectedIds={selectedInvoiceIds}
                  onSelectionChange={setSelectedInvoiceIds}
                />
              </div>
            )}
          </Card>
        </TabsContent>

        <TabsContent
          value="indirect"
          className={cn(
            "mt-0 flex flex-col",
            !isMobile && "min-h-0 flex-1 overflow-hidden"
          )}
        >
          <IndirectExpensesTab
            filters={filters}
            refreshKey={refreshKey}
            onExpenseRowClick={({ kind, id }) => openExpenseView(kind, id)}
          />
        </TabsContent>

        <TabsContent
          value="payments"
          className={cn("mt-0 flex flex-col gap-2", !isMobile && "min-h-0 flex-1")}
        >
          <Card className="p-2 flex-shrink-0">
            <div className="relative flex-1 min-w-0">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                placeholder="Search voucher, vendor..."
                value={paymentSearch}
                onChange={(e) => {
                  setPaymentSearch(e.target.value);
                  setPageIndex(0);
                }}
                className="pl-9 h-8 text-sm"
              />
            </div>
          </Card>
          <div className={cn(!isMobile && "flex-1 min-h-0")}>
            <Table
              data={payments}
              columns={columns}
              getRowId={(row) => (
                row.rowKind === "spot"
                  ? `spot-expense-${row.id}`
                  : row.rowKind === "iepv"
                    ? `iepv-${row.id}`
                    : row.id
              )}
              pageIndex={pageIndex}
              pageSize={pageSize}
              totalCount={totalCount}
              onPageChange={setPageIndex}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPageIndex(0);
              }}
              loading={isLoadingPayments}
              onRowClick={(row) => {
                if (row?.rowKind === "spot") openPaymentView("spot", row.id);
                if (row?.rowKind === "iepv") openPaymentView("iepv", row.id);
              }}
              isRowClickable={(row) => row.rowKind === "spot" || row.rowKind === "iepv"}
              sorting={sorting}
              setSorting={setSorting}
              pagination
              fillHeight={!isMobile}
              emptyMessage="No vendor payments found"
              expandedRowIds={expandedPaymentIds}
              renderExpandedRow={(p) => (
                <PaymentHistoryExpandRow type="vendor" payment={p} />
              )}
            />
          </div>
        </TabsContent>

        <TabsContent
          value="debitNotes"
          className={cn("mt-0 flex flex-col", !isMobile && "min-h-0 flex-1")}
        >
          <VendorCreditDebitNotesTab
            type="debit"
            vendors={vendors}
            createOpen={debitNoteCreateOpen}
            onCreateOpenChange={setDebitNoteCreateOpen}
          />
        </TabsContent>

        <TabsContent
          value="target"
          className={cn(
            "mt-0 flex flex-col",
            !isMobile && "min-h-0 flex-1 overflow-hidden"
          )}
        >
          <div className={cn(!isMobile && "overflow-y-auto flex-1")}>
            <TargetPaymentTab
              filters={filters}
              collectibleParams={collectibleParams}
              refreshKey={refreshKey}
            />
          </div>
        </TabsContent>

        <TabsContent
          value="ledger"
          className={cn(
            "mt-0 flex flex-col",
            !isMobile && "min-h-0 flex-1 overflow-hidden"
          )}
        >
          <VendorLedgerTab vendors={vendors} filters={filters} />
        </TabsContent>
      </Tabs>

      <CreateVendorInvoiceDialog
        open={createInvoiceOpen}
        onOpenChange={closeCreateInvoice}
        vendors={vendors}
        initialVendorId={createForVendor}
        initialPoIds={createForPoIds}
        onCreated={() => {
          setRefreshKey((k) => k + 1);
          fetchOutstanding();
        }}
      />

      <CreateVendorPaymentFromInvoicesDialog
        open={recordPaymentOpen}
        onOpenChange={setRecordPaymentOpen}
        vendors={vendors}
        bankLedgers={bankLedgers}
        preselectedVendorId={paymentPreselectedVendorId}
        preselectedInvoiceIds={paymentPreselectedInvoiceIds}
        prefillAmount={paymentPrefillAmount}
        onCreated={() => {
          setRefreshKey((k) => k + 1);
          setSelectedInvoiceIds([]);
          fetchOutstanding();
          if (activeTab === "payments") fetchPayments();
        }}
      />

      <SpotExpenseDialog
        open={spotExpenseOpen}
        onOpenChange={setSpotExpenseOpen}
        onSaved={() => setRefreshKey((k) => k + 1)}
      />

      <MarkIndirectExpenseDialog
        open={markExpenseOpen || Boolean(expenseView)}
        onOpenChange={(next) => {
          if (!next) closeExpenseForms();
        }}
        spotExpenseId={expenseView?.kind === "spot" ? expenseView.id : null}
        expenseId={expenseView?.kind === "marked" ? expenseView.id : null}
        mode={expenseView ? expenseView.mode : "create"}
        onRequestEdit={() => setExpenseView((current) => (current ? { ...current, mode: "edit" } : current))}
        onOpenPayment={openPaymentFromExpense}
        paidAmountRefreshKey={expensePaidRefreshKey}
        onCreated={() => {
          setRefreshKey((k) => k + 1);
          closeExpenseForms();
        }}
      />

      <PayExpenseBillDialog
        open={payExpenseBillOpen || Boolean(paymentView) || Boolean(expensePaymentPopup)}
        onOpenChange={(next) => {
          if (next) return;
          if (expensePaymentPopup) {
            closeExpensePaymentPopup();
            return;
          }
          closePaymentForms();
        }}
        bankLedgers={bankLedgers}
        spotExpenseId={
          expensePaymentPopup?.kind === "spot"
            ? expensePaymentPopup.id
            : paymentView?.kind === "spot"
              ? paymentView.id
              : null
        }
        paymentVoucherId={
          expensePaymentPopup?.kind === "iepv"
            ? expensePaymentPopup.id
            : paymentView?.kind === "iepv"
              ? paymentView.id
              : null
        }
        mode={expensePaymentPopup ? expensePaymentPopup.mode : paymentView ? paymentView.mode : "create"}
        stacked={Boolean(expensePaymentPopup)}
        onRequestEdit={() => {
          if (expensePaymentPopup) {
            setExpensePaymentPopup((current) => (current ? { ...current, mode: "edit" } : current));
            return;
          }
          setPaymentView((current) => (current ? { ...current, mode: "edit" } : current));
        }}
        onCreated={() => {
          if (expensePaymentPopup) {
            if (activeTab === "payments") fetchPayments();
            return;
          }
          setRefreshKey((k) => k + 1);
          closePaymentForms();
          if (activeTab === "payments") fetchPayments();
        }}
      />

      <VendorPaymentDetailDialog
        open={detailOpen}
        onOpenChange={setDetailOpen}
        payment={loadingDetail ? null : selectedPayment}
        onCancelled={() => setRefreshKey((k) => k + 1)}
      />
    </div>
  );
}

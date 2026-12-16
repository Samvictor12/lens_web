import { useEffect, useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Table } from "@/components/ui/table";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { getCustomerPayments, getOutstandingInvoices } from "@/services/customerPayment";

function fmt(n) {
  return `₹${parseFloat(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`;
}

function round2(n) {
  return Math.round((parseFloat(n) || 0) * 100) / 100;
}

function localIsoDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function parseFilterDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ""));
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  date.setHours(0, 0, 0, 0);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Receipt window ends at min(today, filter endDate). */
function receiptCapDate(endDate) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const filterEnd = parseFilterDate(endDate);
  if (!filterEnd || filterEnd > today) return localIsoDate(today);
  return localIsoDate(filterEnd);
}

function asCreditDays(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

const RECEIPT_PAGE_SIZE = 200;

/**
 * Collection tab — Customer, Credit days, Target, Actual, Balance to collect.
 * Balance is unpaid due on or before min(today, filter end). Actual is every
 * non-cancelled receipt from the period start through that cap. Target = Balance + Actual.
 */
export default function CollectionTab({ filters, collectibleParams, refreshKey = 0 }) {
  const isMobile = useIsMobile();
  const [payments, setPayments] = useState([]);
  const [collectGroups, setCollectGroups] = useState([]);
  const [loadingPayments, setLoadingPayments] = useState(false);
  const [loadingCollect, setLoadingCollect] = useState(false);

  const targetParams = collectibleParams ?? {
    endDate: filters.endDate,
    customerId: filters.customerId,
    productId: filters.productId,
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoadingCollect(true);
      try {
        const params = {
          groupBy: "customer",
          collectible: true,
          ...(targetParams.endDate && { endDate: targetParams.endDate }),
          ...(targetParams.customerId && { customerId: targetParams.customerId }),
          ...(targetParams.productId && { productId: targetParams.productId }),
        };
        const res = await getOutstandingInvoices(params);
        if (!cancelled) setCollectGroups(res.data?.groups || []);
      } catch {
        if (!cancelled) setCollectGroups([]);
      } finally {
        if (!cancelled) setLoadingCollect(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    targetParams.endDate,
    targetParams.customerId,
    targetParams.productId,
    refreshKey,
  ]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoadingPayments(true);
      try {
        const collected = [];
        let page = 1;
        let totalPages = 1;
        const to = receiptCapDate(filters.endDate);
        do {
          const params = {
            page,
            limit: RECEIPT_PAGE_SIZE,
            cancelledStatus: false,
            to,
            ...(filters.customerId && { customerId: filters.customerId }),
            ...(filters.productId && { productId: filters.productId }),
            ...(filters.startDate && { from: filters.startDate }),
          };
          const res = await getCustomerPayments(params);
          const batch = Array.isArray(res?.data) ? res.data : [];
          collected.push(...batch);
          const reported = Number(res?.pagination?.totalPages);
          totalPages = Number.isFinite(reported) && reported > 0 ? reported : 1;
          if (batch.length === 0) break;
          page += 1;
        } while (page <= totalPages);
        if (!cancelled) setPayments(collected);
      } catch {
        if (!cancelled) setPayments([]);
      } finally {
        if (!cancelled) setLoadingPayments(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [filters.customerId, filters.productId, filters.startDate, filters.endDate, refreshKey]);

  const remainingByCustomer = useMemo(() => {
    return collectGroups
      .map((g) => {
        const remaining = (g.invoices || []).reduce(
          (s, inv) => s + parseFloat(inv.outstanding || 0),
          0
        );
        return {
          customerId: g.customerId,
          name: g.customerName || g.shopname || `Customer #${g.customerId}`,
          code: g.customerCode || "",
          creditDays: asCreditDays(g.creditDays),
          remaining,
        };
      })
      .filter((r) => r.remaining > 0.01);
  }, [collectGroups]);

  const actualByCustomer = useMemo(() => {
    const map = new Map();
    for (const p of payments) {
      if (p.cancelledStatus) continue;
      const key = p.customerId;
      if (!map.has(key)) {
        map.set(key, {
          customerId: key,
          name: p.customer?.name || p.customer?.shopname || `Customer #${key}`,
          code: p.customer?.code || "",
          creditDays: asCreditDays(p.customer?.credit_days),
          actual: 0,
        });
      }
      const row = map.get(key);
      row.actual += parseFloat(p.totalAmount || 0);
      if (row.creditDays == null) row.creditDays = asCreditDays(p.customer?.credit_days);
    }
    return map;
  }, [payments]);

  const rows = useMemo(() => {
    const map = new Map();
    for (const r of remainingByCustomer) {
      map.set(r.customerId, {
        customerId: r.customerId,
        name: r.name,
        code: r.code,
        creditDays: r.creditDays,
        remaining: r.remaining,
        actual: 0,
      });
    }
    for (const r of actualByCustomer.values()) {
      if (!map.has(r.customerId)) {
        map.set(r.customerId, {
          customerId: r.customerId,
          name: r.name,
          code: r.code,
          creditDays: r.creditDays,
          remaining: 0,
          actual: 0,
        });
      }
      const row = map.get(r.customerId);
      row.actual += r.actual;
      if (row.creditDays == null) row.creditDays = r.creditDays;
    }
    return Array.from(map.values())
      .map((r) => ({
        ...r,
        id: r.customerId,
        actual: round2(r.actual),
        target: round2(r.remaining + r.actual),
        balance: round2(r.remaining),
      }))
      .filter((r) => r.balance > 0.005 || r.actual > 0.005)
      .sort((a, b) => b.balance - a.balance);
  }, [remainingByCustomer, actualByCustomer]);

  const loading = loadingCollect || loadingPayments;

  const columns = useMemo(
    () => [
      {
        accessorKey: "name",
        header: "Customer",
        cell: (row) => (
          <div>
            <div className="font-medium truncate">{row.name}</div>
            {row.code ? (
              <div className="text-xs text-muted-foreground">{row.code}</div>
            ) : null}
          </div>
        ),
      },
      {
        accessorKey: "creditDays",
        header: "Credit days",
        align: "right",
        cell: (row) => (
          <span className="font-mono">{row.creditDays == null ? "" : row.creditDays}</span>
        ),
      },
      {
        accessorKey: "target",
        header: "Target",
        align: "right",
        cell: (row) => <span className="font-mono">{fmt(row.target)}</span>,
      },
      {
        accessorKey: "actual",
        header: "Actual",
        align: "right",
        cell: (row) => (
          <span className="font-mono text-green-600">{fmt(row.actual)}</span>
        ),
      },
      {
        accessorKey: "balance",
        header: "Balance to collect",
        align: "right",
        cell: (row) => (
          <span className="font-mono font-semibold text-violet-600">{fmt(row.balance)}</span>
        ),
      },
    ],
    []
  );

  if (loading && !rows.length) {
    return <p className="text-sm text-muted-foreground text-center py-8">Loading collection…</p>;
  }

  if (!loading && !rows.length) {
    return (
      <Card className="p-6 text-center text-sm text-muted-foreground">
        No collection targets for the selected period.
      </Card>
    );
  }

  return (
    <div className={cn("pb-4", !isMobile && "min-h-0 flex-1")}>
      <Table
        data={rows}
        columns={columns}
        loading={loading}
        pagination={false}
        fillHeight={!isMobile}
        emptyMessage="No collection targets for the selected period."
      />
    </div>
  );
}

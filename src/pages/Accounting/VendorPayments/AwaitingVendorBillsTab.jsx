import { useEffect, useState } from "react";
import { Building2, ChevronDown, ChevronRight } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getAwaitingVendorBills } from "@/services/vendorInvoice";
import { getStatusLabel } from "@/pages/PurchaseOrder/PurchaseOrder.constants";

function fmt(n) {
  return `₹${parseFloat(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`;
}

function PoStatusBadge({ status }) {
  const label = getStatusLabel(status);
  const isPartial = status === "PO_PARTIAL_RECEIVED";
  return (
    <Badge
      variant="secondary"
      className={
        isPartial
          ? "text-[10px] bg-amber-100 text-amber-800 border-amber-200 hover:bg-amber-100"
          : "text-[10px] bg-emerald-100 text-emerald-800 border-emerald-200 hover:bg-emerald-100"
      }
    >
      {label}
    </Badge>
  );
}

function VendorAwaitingGroup({ group, onRaise }) {
  const [expanded, setExpanded] = useState(false);
  const poList = group.purchaseOrders || [];
  const totalValue = poList.reduce((s, po) => s + parseFloat(po.totalValue || 0), 0);

  const raiseGroup = (event) => {
    event.stopPropagation();
    onRaise?.({
      vendorId: group.vendorId,
      poIds: poList.map((po) => po.purchaseOrderId),
    });
  };

  const raiseRow = (event, purchaseOrderId) => {
    event.stopPropagation();
    onRaise?.({
      vendorId: group.vendorId,
      poIds: [purchaseOrderId],
    });
  };

  return (
    <Card className="overflow-hidden">
      <div className="flex items-center gap-2 bg-muted/40 px-3 py-2">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center justify-between gap-3 py-0.5 text-left transition-colors hover:bg-muted/70"
          onClick={() => setExpanded((v) => !v)}
        >
          <div className="flex items-center gap-2 min-w-0">
            {expanded ? (
              <ChevronDown className="h-4 w-4 text-muted-foreground shrink-0" />
            ) : (
              <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
            )}
            <Building2 className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
            <span className="text-sm font-semibold truncate">{group.vendorName}</span>
            {group.vendorCode && (
              <span className="text-xs text-muted-foreground font-normal">({group.vendorCode})</span>
            )}
            <Badge variant="secondary" className="text-[10px] h-4 px-1.5 shrink-0">
              {poList.length} PO(s)
            </Badge>
          </div>
          <span className="text-sm font-semibold shrink-0">{fmt(totalValue)}</span>
        </button>
        <Button type="button" size="xs" className="shrink-0" onClick={raiseGroup}>
          Raise
        </Button>
      </div>
      {expanded && (
        <div className="border-t p-2 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-muted-foreground border-b">
                <th className="text-left py-1 pr-2">PO</th>
                <th className="text-left py-1 pr-2">Status</th>
                <th className="text-left py-1 pr-2">Order date</th>
                <th className="text-right py-1">Value</th>
                <th className="text-right py-1 pl-2">Action</th>
              </tr>
            </thead>
            <tbody>
              {poList.map((po) => (
                <tr key={po.purchaseOrderId} className="border-b border-muted/40">
                  <td className="py-1.5 pr-2 font-medium">{po.poNumber}</td>
                  <td className="py-1.5 pr-2">
                    <PoStatusBadge status={po.status} />
                  </td>
                  <td className="py-1.5 pr-2 text-muted-foreground">
                    {po.orderDate
                      ? new Date(po.orderDate).toLocaleDateString("en-IN")
                      : "—"}
                  </td>
                  <td className="py-1.5 text-right font-mono">{fmt(po.totalValue)}</td>
                  <td className="py-1.5 pl-2 text-right">
                    <Button
                      type="button"
                      size="xs"
                      className="h-6"
                      onClick={(event) => raiseRow(event, po.purchaseOrderId)}
                    >
                      Raise
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export default function AwaitingVendorBillsTab({ filters, refreshKey = 0, onRaise }) {
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const params = {
          ...(filters.vendorId && { vendorId: filters.vendorId }),
          ...(filters.productId && { productId: filters.productId }),
        };
        const res = await getAwaitingVendorBills(params);
        if (!cancelled) setGroups(res.data?.groups || []);
      } catch {
        if (!cancelled) setGroups([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [filters.vendorId, filters.productId, refreshKey]);

  if (loading) {
    return <p className="text-sm text-muted-foreground text-center py-8">Loading awaiting bills…</p>;
  }

  if (!groups.length) {
    return (
      <Card className="p-8 text-center text-sm text-muted-foreground">
        No POs awaiting vendor bill registration for the selected filters.
      </Card>
    );
  }

  return (
    <div className="space-y-3 pb-4">
      {groups.map((g) => (
        <VendorAwaitingGroup key={g.vendorId} group={g} onRaise={onRaise} />
      ))}
    </div>
  );
}

import { useState, useEffect, useCallback } from "react";
import { Plus, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  TablePrimitive as RawTable,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Refresh } from "@/components/ui/Refresh";
import { useToast } from "@/hooks/use-toast";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { useCompany } from "@/contexts/CompanyContext";
import { getCreditDebitNotes, cancelCreditDebitNote } from "@/services/creditDebitNote";
import { printCreditDebitNote } from "@/utils/creditDebitNotePrint";
import CreateCreditDebitNoteDialog from "./CreateCreditDebitNoteDialog";

function fmt(n) {
  return `₹${parseFloat(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`;
}

/**
 * Customer Credit Note / Debit Note tab (M4).
 * type: 'credit' | 'debit'
 */
export default function CreditDebitNotesTab({
  type = "credit",
  customers = [],
  createOpen: controlledCreateOpen,
  onCreateOpenChange,
}) {
  const { toast } = useToast();
  const isMobile = useIsMobile();
  const { company } = useCompany();
  const isCredit = type === "credit";
  const label = isCredit ? "Credit Note" : "Debit Note";
  const isControlled = controlledCreateOpen !== undefined;

  const [notes, setNotes] = useState([]);
  const [loading, setLoading] = useState(false);
  const [internalCreateOpen, setInternalCreateOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const createOpen = isControlled ? controlledCreateOpen : internalCreateOpen;
  const setCreateOpen = isControlled ? onCreateOpenChange : setInternalCreateOpen;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getCreditDebitNotes({ type, limit: 100 });
      if (res.success) setNotes(res.data || []);
    } catch (e) {
      toast({ variant: "destructive", title: `Failed to load ${label.toLowerCase()}s`, description: e.message });
    } finally {
      setLoading(false);
    }
  }, [type, refreshKey, toast, label]);

  useEffect(() => {
    load();
  }, [load]);

  const handleCancel = async (note) => {
    const confirmMsg = isCredit
      ? `Cancel ${label} ${note.noteNumber}? This reverses ledger/outstanding${note.invoice ? " and invoice allocation" : ""}.`
      : `Cancel ${label} ${note.noteNumber}? This will reverse its balance effect.`;
    if (!window.confirm(confirmMsg)) return;
    try {
      const res = await cancelCreditDebitNote(note.id, type);
      if (res.success) {
        toast({ title: `${label} cancelled` });
        setRefreshKey((k) => k + 1);
      }
    } catch (e) {
      toast({ variant: "destructive", title: "Cancel failed", description: e.message });
    }
  };

  return (
    <div className={cn("flex flex-col gap-2", !isMobile && "min-h-0 flex-1")}>
      <div className="flex items-center justify-between flex-wrap gap-2">
        <p className="text-xs text-muted-foreground">
          {isCredit
            ? "Apply to an open invoice when available, or leave unlinked for pending CN on the customer (reduces outstanding)."
            : "Increases the customer's outstanding AR balance."}
        </p>
        <div className="flex items-center gap-1.5">
          <Refresh onClick={() => setRefreshKey((k) => k + 1)} />
          {!isControlled && (
            <Button size="xs" className="gap-1.5 h-8" onClick={() => setCreateOpen(true)}>
              <Plus className="h-3.5 w-3.5" />
              New {label}
            </Button>
          )}
        </div>
      </div>

      <Card className={cn("p-2", !isMobile && "flex-1 min-h-0 overflow-y-auto")}>
        {loading ? (
          <p className="text-xs text-muted-foreground py-4 text-center">Loading...</p>
        ) : notes.length === 0 ? (
          <p className="text-xs text-muted-foreground py-8 text-center">No {label.toLowerCase()}s recorded</p>
        ) : (
          <RawTable className="min-w-[42rem]">
            <TableHeader>
              <TableRow>
                <TableHead>Note No.</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Invoice</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead className="text-right">Tax</TableHead>
                <TableHead>Reason</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-10" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {notes.map((n) => (
                <TableRow key={n.id}>
                  <TableCell className="font-medium">{n.noteNumber}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {new Date(n.noteDate).toLocaleDateString("en-IN")}
                  </TableCell>
                  <TableCell>{n.customer?.name || n.customer?.code || "—"}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {n.invoice?.invoiceNo || (n.status !== "CANCELLED" ? "Pending CN" : "—")}
                  </TableCell>
                  <TableCell className="text-right font-mono">{fmt(n.amount)}</TableCell>
                  <TableCell className="text-right font-mono text-muted-foreground">{fmt(n.taxAmount)}</TableCell>
                  <TableCell className="text-muted-foreground truncate max-w-[200px]">{n.reason || "—"}</TableCell>
                  <TableCell>
                    <Badge
                      className={
                        n.status === "CANCELLED"
                          ? "bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-100"
                          : "bg-emerald-100 text-emerald-800 border-emerald-200 hover:bg-emerald-100"
                      }
                    >
                      {n.status}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="xs"
                        title="Print"
                        onClick={() => printCreditDebitNote(n, type, company, "customer")}
                      >
                        <Printer className="h-3.5 w-3.5" />
                      </Button>
                      {n.status !== "CANCELLED" && (
                        <Button variant="ghost" size="xs" onClick={() => handleCancel(n)}>
                          Cancel
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </RawTable>
        )}
      </Card>

      <CreateCreditDebitNoteDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        type={type}
        customers={customers}
        onCreated={() => setRefreshKey((k) => k + 1)}
      />
    </div>
  );
}

import { useState, useEffect, useMemo, useRef } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  RESPONSIVE_PANE_DIALOG_CLASS,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { FormSelect } from "@/components/ui/form-select";
import { useToast } from "@/hooks/use-toast";
import {
  getVendorIndirectExpenses,
  payVendorIndirectExpenses,
  getVendorIndirectExpensePayment,
  updateVendorIndirectExpensePayment,
} from "@/services/vendorIndirectExpense";
import { getSpotExpense, updateSpotExpense } from "@/services/spotExpense";
import { getLiabilityPostingLedgers } from "@/services/ledger";
import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS, previewIndirectAllocations } from "./VendorPayments.constants";
import { formatCashBankLedgerLabel } from "@/utils/cashBankLedgerLabel";

function fmt(n) {
  return `₹${parseFloat(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`;
}

function round2(n) {
  return Math.round(parseFloat(n || 0) * 100) / 100;
}

function formatLiabilityLabel(ledger) {
  if (!ledger) return "";
  return `${ledger.ledgerCode} — ${ledger.ledgerName}`;
}

const paymentMethodOptions = PAYMENT_METHODS.map((m) => ({
  id: m,
  name: PAYMENT_METHOD_LABELS[m],
}));

const emptyForm = {
  liabilityLedgerId: "",
  paymentDate: new Date().toISOString().split("T")[0],
  paymentMethod: PAYMENT_METHODS[0],
  bankLedgerId: "",
  referenceNumber: "",
  notes: "",
  totalAmount: "",
};

function toDateInput(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 10);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function pairPayloadFromRecord(record, payForm) {
  const expense = record?.expense || {};
  return {
    amount: parseFloat(payForm.totalAmount || record?.amount || 0),
    categoryId: expense.categoryId || record.categoryId,
    expenseForLedgerId: parseInt(payForm.liabilityLedgerId, 10),
    paidThroughLedgerId: parseInt(payForm.bankLedgerId, 10),
    description: expense.description || "",
    expenseDate: toDateInput(expense.expenseDate || record.expenseDate || record.postingDate),
    dueDate: toDateInput(expense.dueDate),
    referenceNo: expense.referenceNo || "",
    notes: expense.notes || record.notes || "",
    paymentDate: payForm.paymentDate,
    paymentMethod: payForm.paymentMethod,
    paymentReferenceNo: payForm.referenceNumber,
    paymentNotes: payForm.notes,
  };
}

export default function PayExpenseBillDialog({
  open,
  onOpenChange,
  bankLedgers = [],
  preselectedLiabilityLedgerId = "",
  onCreated,
  spotExpenseId = null,
  paymentVoucherId = null,
  mode = "create",
  onRequestEdit,
  stacked = false,
}) {
  const { toast } = useToast();
  const ignoreSaveUntil = useRef(0);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [allocations, setAllocations] = useState({});
  const [manualOverrides, setManualOverrides] = useState({});
  const [openExpenses, setOpenExpenses] = useState([]);
  const [loadingExpenses, setLoadingExpenses] = useState(false);
  const [selectedExpenseIds, setSelectedExpenseIds] = useState([]);
  const [liabilityLedgers, setLiabilityLedgers] = useState([]);
  const [spotRecord, setSpotRecord] = useState(null);
  const [iepvRecord, setIepvRecord] = useState(null);
  const isSpot = spotExpenseId != null && spotExpenseId !== "";
  const isIepv = !isSpot && paymentVoucherId != null && paymentVoucherId !== "";
  const isExisting = isSpot || isIepv;
  const viewMode = isExisting && mode === "view";
  const fieldsDisabled = viewMode;

  const set = (key, val) => setForm((f) => ({ ...f, [key]: val }));

  useEffect(() => {
    if (!open) return;
    if (isExisting) return;
    setSpotRecord(null);
    setIepvRecord(null);
    setForm({
      ...emptyForm,
      liabilityLedgerId: preselectedLiabilityLedgerId ? String(preselectedLiabilityLedgerId) : "",
      paymentDate: new Date().toISOString().split("T")[0],
    });
    setAllocations({});
    setManualOverrides({});
    setSelectedExpenseIds([]);
    setOpenExpenses([]);
  }, [open, preselectedLiabilityLedgerId, isExisting]);

  useEffect(() => {
    if (!open || !isSpot) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const loaded = await getSpotExpense(spotExpenseId);
        if (cancelled) return;
        const record = loaded?.data ?? {};
        const voucher = record.paymentVoucher || {};
        setSpotRecord(record);
        setIepvRecord(null);
        setForm({
          liabilityLedgerId: String(voucher.liabilityLedgerId || record.expenseForLedgerId || ""),
          paymentDate: toDateInput(voucher.paymentDate || record.paymentDate || record.postingDate),
          paymentMethod: voucher.paymentMethod || PAYMENT_METHODS[0],
          bankLedgerId: String(voucher.bankLedgerId || record.paidThroughLedgerId || ""),
          referenceNumber: voucher.referenceNo || "",
          notes: voucher.notes || "",
          totalAmount: voucher.totalAmount != null ? String(voucher.totalAmount) : String(record.amount || ""),
        });
        setOpenExpenses([]);
        setSelectedExpenseIds([]);
      } catch {
        if (!cancelled) {
          toast({ variant: "destructive", title: "Failed to load spot payment" });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, isSpot, spotExpenseId, toast]);

  useEffect(() => {
    if (!open || !isIepv) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const loaded = await getVendorIndirectExpensePayment(paymentVoucherId);
        if (cancelled) return;
        const voucher = loaded?.data ?? {};
        setIepvRecord(voucher);
        setSpotRecord(null);
        setForm({
          liabilityLedgerId: String(voucher.liabilityLedgerId || ""),
          paymentDate: toDateInput(voucher.paymentDate),
          paymentMethod: voucher.paymentMethod || PAYMENT_METHODS[0],
          bankLedgerId: String(voucher.bankLedgerId || ""),
          referenceNumber: voucher.referenceNo || "",
          notes: voucher.notes || "",
          totalAmount: voucher.totalAmount != null ? String(voucher.totalAmount) : "",
        });
        setOpenExpenses([]);
        setSelectedExpenseIds([]);
      } catch {
        if (!cancelled) {
          toast({ variant: "destructive", title: "Failed to load expense payment" });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, isIepv, paymentVoucherId, toast]);

  useEffect(() => {
    if (!open) return;
    (async () => {
      try {
        const list = await getLiabilityPostingLedgers();
        setLiabilityLedgers(
          (Array.isArray(list) ? list : []).map((l) => ({
            id: l.id,
            name: formatLiabilityLabel(l),
          }))
        );
      } catch {
        // non-critical
      }
    })();
  }, [open]);

  useEffect(() => {
    if (isExisting) return undefined;
    if (!open || !form.liabilityLedgerId) {
      if (!form.liabilityLedgerId) setOpenExpenses([]);
      return;
    }
    let cancelled = false;
    setLoadingExpenses(true);
    getVendorIndirectExpenses({
      liabilityLedgerId: form.liabilityLedgerId,
      limit: 500,
    })
      .then((res) => {
        if (cancelled) return;
        const expenses = (res.data || []).filter((e) =>
          ["MARKED", "PARTIALLY_PAID"].includes(e.vendorExpenseStatus)
        );
        setOpenExpenses(expenses);
        setSelectedExpenseIds((prev) =>
          prev.filter((id) => expenses.some((e) => e.id === id))
        );
      })
      .catch(() => {
        if (!cancelled) {
          toast({ variant: "destructive", title: "Failed to load open expenses" });
          setOpenExpenses([]);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingExpenses(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, form.liabilityLedgerId, toast, isExisting]);

  const selectedExpenses = useMemo(
    () => openExpenses.filter((exp) => selectedExpenseIds.includes(exp.id)),
    [openExpenses, selectedExpenseIds]
  );

  const totalOutstanding = useMemo(
    () => round2(selectedExpenses.reduce((s, exp) => s + (parseFloat(exp.outstanding) || 0), 0)),
    [selectedExpenses]
  );

  const paymentAmount = parseFloat(form.totalAmount) || 0;

  const { allocations: preview, remaining: excess } = useMemo(() => {
    if (!paymentAmount || !selectedExpenses.length) {
      return { allocations: {}, remaining: 0 };
    }
    return previewIndirectAllocations(selectedExpenses, paymentAmount, manualOverrides);
  }, [selectedExpenses, paymentAmount, manualOverrides]);

  useEffect(() => {
    setAllocations(preview);
  }, [preview]);

  const totalAllocated = useMemo(
    () => round2(selectedExpenses.reduce((s, exp) => s + (parseFloat(allocations[exp.id]) || 0), 0)),
    [selectedExpenses, allocations]
  );

  const toggleExpense = (id) => {
    setSelectedExpenseIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
    setManualOverrides({});
  };

  const canSave = isExisting
    ? Boolean(form.liabilityLedgerId && form.bankLedgerId && form.paymentDate && form.paymentMethod && paymentAmount > 0)
    : Boolean(
        form.liabilityLedgerId &&
        form.bankLedgerId &&
        paymentAmount > 0 &&
        selectedExpenses.length > 0 &&
        totalAllocated > 0 &&
        excess <= 0.01 &&
        Math.abs(totalAllocated - paymentAmount) <= 0.01
      );

  const handleSave = async () => {
    if (viewMode || Date.now() < ignoreSaveUntil.current) return;
    if (isSpot) {
      if (!canSave) {
        toast({ variant: "destructive", title: "Please complete all required fields" });
        return;
      }
      setSaving(true);
      try {
        await updateSpotExpense(spotExpenseId, pairPayloadFromRecord(spotRecord, form));
        toast({ title: "Spot expense updated" });
        onOpenChange(false);
        onCreated?.();
      } catch (e) {
        toast({
          variant: "destructive",
          title: e?.message || e?.error?.message || "Failed to update spot expense",
        });
      } finally {
        setSaving(false);
      }
      return;
    }
    if (isIepv) {
      if (!canSave) {
        toast({ variant: "destructive", title: "Please complete all required fields" });
        return;
      }
      setSaving(true);
      try {
        await updateVendorIndirectExpensePayment(paymentVoucherId, {
          liabilityLedgerId: parseInt(form.liabilityLedgerId, 10),
          bankLedgerId: parseInt(form.bankLedgerId, 10),
          paymentDate: form.paymentDate,
          paymentMethod: form.paymentMethod,
          referenceNo: form.referenceNumber || undefined,
          notes: form.notes || undefined,
          totalAmount: paymentAmount,
        });
        toast({ title: "Expense payment updated" });
        onOpenChange(false);
        onCreated?.();
      } catch (e) {
        toast({
          variant: "destructive",
          title: e?.message || e?.error?.message || "Failed to update expense payment",
        });
      } finally {
        setSaving(false);
      }
      return;
    }
    if (!canSave) {
      if (excess > 0.01) {
        toast({
          variant: "destructive",
          title: `Payment exceeds selected expense outstanding by ${fmt(excess)}`,
        });
      } else {
        toast({ variant: "destructive", title: "Please complete all required fields" });
      }
      return;
    }

    const items = selectedExpenses
      .filter((exp) => (allocations[exp.id] || 0) > 0)
      .map((exp) => ({
        expenseId: exp.id,
        allocatedAmount: round2(allocations[exp.id]),
      }));

    setSaving(true);
    try {
      await payVendorIndirectExpenses({
        liabilityLedgerId: parseInt(form.liabilityLedgerId, 10),
        bankLedgerId: parseInt(form.bankLedgerId, 10),
        paymentDate: form.paymentDate,
        paymentMethod: form.paymentMethod,
        referenceNo: form.referenceNumber || undefined,
        notes: form.notes || undefined,
        totalAmount: paymentAmount,
        items,
      });
      toast({ title: "Expense bill payment recorded" });
      onOpenChange(false);
      onCreated?.();
    } catch (e) {
      toast({
        variant: "destructive",
        title: e?.message || e?.error?.message || "Failed to record payment",
      });
    } finally {
      setSaving(false);
    }
  };

  const bankLedgerOptions = bankLedgers.map((l) => ({
    id: l.id,
    name: formatCashBankLedgerLabel(l),
  }));

  const documentNumber = isSpot
    ? spotRecord?.spotExpenseNumber
    : iepvRecord?.voucherNumber;
  const title = isExisting
    ? `${viewMode ? "View" : "Edit"} Payment ${documentNumber || ""}`.trim()
    : "Pay Expense Bill";
  const reconciled = Boolean(
    spotRecord?.journals?.some((txn) => txn.isReconciled) || iepvRecord?.isReconciled
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={`${RESPONSIVE_PANE_DIALOG_CLASS}${stacked ? " z-[60]" : ""}`}>
        <DialogHeader className="shrink-0 px-4 sm:px-6 pt-4 sm:pt-6 pb-3 pr-12">
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>

        <div
          className={`min-h-0 flex-1 flex flex-col overflow-y-auto gap-0 border-t ${
            isExisting ? "" : "lg:grid lg:grid-cols-[minmax(0,17.5rem)_minmax(0,1fr)] lg:overflow-hidden"
          }`}
          data-testid={isSpot ? "spot-expense-pay-form" : isIepv ? "iepv-pay-form" : undefined}
          data-mode={isExisting ? mode : "create"}
        >
          <div className="shrink-0 lg:min-h-0 lg:h-full lg:overflow-y-auto space-y-4 px-4 py-4 border-b lg:border-b-0 lg:border-r">
            <FormSelect
              label="Expense for"
              name="liabilityLedgerId"
              options={liabilityLedgers}
              value={form.liabilityLedgerId}
              onChange={(value) => {
                set("liabilityLedgerId", value != null && value !== "" ? String(value) : "");
                setSelectedExpenseIds([]);
                setManualOverrides({});
              }}
              placeholder="Select liability account"
              isSearchable
              isClearable
              required
              disabled={fieldsDisabled || isIepv}
              menuPortalTarget={typeof document !== "undefined" ? document.body : undefined}
              menuPosition="fixed"
            />

            <div className="space-y-1">
              <Label>
                Total Payment Amount <span className="text-red-500">*</span>
              </Label>
              <Input
                type="number"
                min="0"
                step="0.01"
                value={form.totalAmount}
                onChange={(e) => set("totalAmount", e.target.value)}
                placeholder="Amount to pay"
                disabled={fieldsDisabled}
              />
              {selectedExpenses.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  Selected outstanding: {fmt(totalOutstanding)}
                </p>
              )}
            </div>

            <div className="space-y-1">
              <Label>
                Payment Date <span className="text-red-500">*</span>
              </Label>
              <Input
                type="date"
                value={form.paymentDate}
                onChange={(e) => set("paymentDate", e.target.value)}
                disabled={fieldsDisabled}
              />
            </div>

            <FormSelect
              label="Payment Method"
              name="paymentMethod"
              options={paymentMethodOptions}
              value={form.paymentMethod}
              onChange={(val) => set("paymentMethod", val ?? "")}
              placeholder="Select payment method"
              isSearchable={false}
              isClearable
              required
              disabled={fieldsDisabled}
              menuPortalTarget={typeof document !== "undefined" ? document.body : undefined}
              menuPosition="fixed"
            />

            <FormSelect
              label="Payment Account"
              name="bankLedgerId"
              options={bankLedgerOptions}
              value={form.bankLedgerId}
              onChange={(val) => set("bankLedgerId", val != null && val !== "" ? String(val) : "")}
              placeholder="Cash / Bank account"
              isSearchable
              isClearable
              required
              disabled={fieldsDisabled}
              menuPortalTarget={typeof document !== "undefined" ? document.body : undefined}
              menuPosition="fixed"
            />

            <div className="space-y-1">
              <Label>Reference No.</Label>
              <Input
                value={form.referenceNumber}
                onChange={(e) => set("referenceNumber", e.target.value)}
                placeholder="Cheque / transaction ref"
                disabled={fieldsDisabled}
              />
            </div>

            <div className="space-y-1">
              <Label>Notes</Label>
              <Textarea
                value={form.notes}
                onChange={(e) => set("notes", e.target.value)}
                rows={2}
                placeholder="Optional notes"
                disabled={fieldsDisabled}
              />
            </div>

            {isIepv && (iepvRecord?.items || []).length > 0 && (
              <div className="space-y-2">
                <Label className="text-sm font-medium">Allocated expenses</Label>
                <div className="border rounded-md divide-y text-xs">
                  {iepvRecord.items.map((item) => (
                    <div key={item.id || item.expenseId} className="flex justify-between gap-2 px-3 py-2">
                      <span>{item.expense?.expenseNumber || `Expense #${item.expenseId}`}</span>
                      <span className="font-mono">{fmt(item.allocatedAmount)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {!isExisting && (
          <div className="shrink-0 lg:min-h-0 lg:h-full flex flex-col lg:overflow-hidden">
            <div className="shrink-0 px-4 py-3 border-b">
              <Label className="text-sm font-medium">
                Open Expenses <span className="text-red-500">*</span>
              </Label>
              <p className="text-xs text-muted-foreground mt-0.5">
                Select expenses to allocate payment (FIFO by due date)
              </p>
            </div>

            <div className="lg:min-h-0 lg:flex-1 lg:overflow-y-auto px-4 py-3 space-y-3">
              {!form.liabilityLedgerId ? (
                <p className="text-xs text-muted-foreground py-4 text-center">
                  Select a liability account to load open expenses.
                </p>
              ) : loadingExpenses ? (
                <p className="text-xs text-muted-foreground py-4 text-center">Loading expenses…</p>
              ) : openExpenses.length === 0 ? (
                <p className="text-xs text-muted-foreground py-4 text-center">
                  No open expenses for this liability account.
                </p>
              ) : (
                <>
                  <div className="border rounded-md divide-y text-xs overflow-x-auto">
                    <div className="grid grid-cols-[2rem_1fr_5.5rem_5.5rem_7rem] gap-2 px-3 py-2 bg-muted/40 font-medium text-muted-foreground min-w-[32rem]">
                      <span />
                      <span>Expense</span>
                      <span className="text-right">Amount</span>
                      <span className="text-right">Outstanding</span>
                      <span className="text-right">Pay Now</span>
                    </div>
                    {openExpenses.map((exp) => {
                      const selected = selectedExpenseIds.includes(exp.id);
                      return (
                        <div
                          key={exp.id}
                          className="grid grid-cols-[2rem_1fr_5.5rem_5.5rem_7rem] gap-2 items-center px-3 py-2 min-w-[32rem]"
                        >
                          <Checkbox
                            checked={selected}
                            onCheckedChange={() => toggleExpense(exp.id)}
                          />
                          <div>
                            <p className="font-medium">{exp.expenseNumber}</p>
                            <p className="text-muted-foreground">{exp.description}</p>
                          </div>
                          <span className="text-right font-mono">{fmt(exp.amount)}</span>
                          <span className="text-right font-mono text-orange-600">{fmt(exp.outstanding)}</span>
                          {selected ? (
                            <Input
                              type="number"
                              min="0"
                              step="0.01"
                              max={exp.outstanding}
                              className="h-7 text-xs text-right"
                              value={allocations[exp.id] ?? ""}
                              onChange={(e) =>
                                setManualOverrides((prev) => ({
                                  ...prev,
                                  [exp.id]: e.target.value,
                                }))
                              }
                            />
                          ) : (
                            <span className="text-right text-muted-foreground">—</span>
                          )}
                        </div>
                      );
                    })}
                    {selectedExpenses.length > 0 && (
                      <div className="grid grid-cols-[2rem_1fr_5.5rem_5.5rem_7rem] gap-2 px-3 py-2 bg-muted/20 font-semibold min-w-[32rem]">
                        <span />
                        <span>Allocated Total</span>
                        <span />
                        <span />
                        <span className="text-right font-mono">{fmt(totalAllocated)}</span>
                      </div>
                    )}
                  </div>

                  {excess > 0.01 && (
                    <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
                      Payment exceeds selected expense outstanding by <strong>{fmt(excess)}</strong>.
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
          )}
        </div>

        <DialogFooter className="shrink-0 px-4 sm:px-6 py-3 sm:py-4 border-t !flex-row justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            {viewMode ? "Close" : "Cancel"}
          </Button>
          {viewMode ? (
            <Button
              type="button"
              data-testid="payment-edit"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                ignoreSaveUntil.current = Date.now() + 500;
                onRequestEdit?.();
              }}
              disabled={reconciled}
            >
              Edit
            </Button>
          ) : (
            <Button onClick={handleSave} disabled={saving || !canSave}>
              {saving ? "Saving…" : isExisting ? "Save" : "Record Payment"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

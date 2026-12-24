import { useEffect, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FormSelect } from "@/components/ui/form-select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import {
  createVendorIndirectExpense,
  getVendorIndirectExpense,
  updateVendorIndirectExpense,
} from "@/services/vendorIndirectExpense";
import { getSpotExpense, updateSpotExpense } from "@/services/spotExpense";
import { getExpenseCategories } from "@/services/expense";
import { getLiabilityPostingLedgers } from "@/services/ledger";

const emptyForm = {
  liabilityLedgerId: "",
  categoryId: "",
  amount: "",
  expenseDate: new Date().toISOString().split("T")[0],
  dueDate: "",
  description: "",
  referenceNo: "",
  notes: "",
};

function formatLiabilityLabel(ledger) {
  if (!ledger) return "";
  return `${ledger.ledgerCode} — ${ledger.ledgerName}`;
}

function toDateInput(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 10);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function pairPayloadFromRecord(record, markForm) {
  const voucher = record?.paymentVoucher || {};
  return {
    amount: parseFloat(markForm.amount),
    categoryId: parseInt(markForm.categoryId, 10),
    expenseForLedgerId: parseInt(markForm.liabilityLedgerId, 10),
    paidThroughLedgerId: voucher.bankLedgerId || record.paidThroughLedgerId,
    description: markForm.description,
    expenseDate: markForm.expenseDate,
    dueDate: markForm.dueDate,
    referenceNo: markForm.referenceNo,
    notes: markForm.notes,
    paymentDate: toDateInput(voucher.paymentDate || record.paymentDate),
    paymentMethod: voucher.paymentMethod || "CASH",
    paymentReferenceNo: voucher.referenceNo || "",
    paymentNotes: voucher.notes || "",
  };
}

export default function MarkIndirectExpenseDialog({
  open,
  onOpenChange,
  initialLiabilityLedgerId = "",
  onCreated,
  spotExpenseId = null,
  expenseId = null,
  mode = "create",
  onRequestEdit,
  onOpenPayment,
  paidAmountRefreshKey = 0,
}) {
  const { toast } = useToast();
  const [categories, setCategories] = useState([]);
  const [liabilityLedgers, setLiabilityLedgers] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [spotRecord, setSpotRecord] = useState(null);
  const [markedRecord, setMarkedRecord] = useState(null);
  const [confirmAmountOpen, setConfirmAmountOpen] = useState(false);
  const ignoreSaveUntil = useRef(0);
  const isSpot = spotExpenseId != null && spotExpenseId !== "";
  const isMarked = !isSpot && expenseId != null && expenseId !== "";
  const isExisting = isSpot || isMarked;
  const viewMode = isExisting && mode === "view";
  const fieldsDisabled = viewMode;
  const paidAmount = parseFloat(
    isSpot
      ? (spotRecord?.expense?.paidAmount ?? spotRecord?.amount ?? 0)
      : (markedRecord?.paidAmount || 0)
  );
  const liabilityLocked = isMarked && paidAmount > 0.01;
  const originalAmount = parseFloat(
    isSpot
      ? (spotRecord?.expense?.amount ?? spotRecord?.amount ?? 0)
      : (markedRecord?.amount ?? 0)
  );
  const amountChanged =
    isExisting &&
    Number.isFinite(originalAmount) &&
    Math.abs(parseFloat(form.amount || 0) - originalAmount) > 0.01;
  const needsAmountConfirm =
    isExisting &&
    amountChanged &&
    (isSpot ||
      paidAmount > 0.01 ||
      markedRecord?.vendorExpenseStatus === "PAID" ||
      markedRecord?.vendorExpenseStatus === "PARTIALLY_PAID");
  const linkedPayments = Array.isArray(markedRecord?.linkedPayments) ? markedRecord.linkedPayments : [];
  const canOpenPayment = isSpot || (isMarked && (paidAmount > 0.01 || linkedPayments.length > 0));

  useEffect(() => {
    if (!open) return;
    if (!isExisting) {
      setSpotRecord(null);
      setMarkedRecord(null);
      setForm({
        ...emptyForm,
        liabilityLedgerId: initialLiabilityLedgerId ? String(initialLiabilityLedgerId) : "",
        expenseDate: new Date().toISOString().split("T")[0],
      });
    }
  }, [open, initialLiabilityLedgerId, isExisting]);

  useEffect(() => {
    if (!open) return;
    (async () => {
      try {
        const [catRes, ledgerList] = await Promise.all([
          getExpenseCategories(),
          getLiabilityPostingLedgers(),
        ]);
        const list = catRes?.data || catRes || [];
        setCategories(
          (Array.isArray(list) ? list : []).filter(
            (c) =>
              c.active_status !== false &&
              c.delete_status !== true &&
              (c.expenseType === "INDIRECT" || !c.expenseType)
          )
        );
        setLiabilityLedgers(
          (Array.isArray(ledgerList) ? ledgerList : []).map((l) => ({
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
    if (!open || !isSpot) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const loaded = await getSpotExpense(spotExpenseId);
        if (cancelled) return;
        const record = loaded?.data ?? {};
        const expense = record.expense || {};
        setSpotRecord(record);
        setMarkedRecord(null);
        setForm({
          liabilityLedgerId: String(expense.liabilityLedgerId || record.expenseForLedgerId || ""),
          categoryId: String(expense.categoryId || record.categoryId || ""),
          amount: expense.amount != null ? String(expense.amount) : String(record.amount || ""),
          expenseDate: toDateInput(expense.expenseDate || record.expenseDate || record.postingDate),
          dueDate: toDateInput(expense.dueDate),
          description: expense.description || "",
          referenceNo: expense.referenceNo || "",
          notes: expense.notes || record.notes || "",
        });
      } catch {
        if (!cancelled) {
          toast({ variant: "destructive", title: "Failed to load spot expense" });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, isSpot, spotExpenseId, toast]);

  useEffect(() => {
    if (!open || !isMarked) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const loaded = await getVendorIndirectExpense(expenseId);
        if (cancelled) return;
        const expense = loaded?.data ?? {};
        setMarkedRecord(expense);
        setSpotRecord(null);
        setForm({
          liabilityLedgerId: String(expense.liabilityLedgerId || ""),
          categoryId: String(expense.categoryId || ""),
          amount: expense.amount != null ? String(expense.amount) : "",
          expenseDate: toDateInput(expense.expenseDate),
          dueDate: toDateInput(expense.dueDate),
          description: expense.description || "",
          referenceNo: expense.referenceNo || "",
          notes: expense.notes || "",
        });
      } catch {
        if (!cancelled) {
          toast({ variant: "destructive", title: "Failed to load expense" });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, isMarked, expenseId, toast]);

  useEffect(() => {
    if (!open || !paidAmountRefreshKey || !isExisting) return undefined;
    let cancelled = false;
    (async () => {
      try {
        if (isSpot) {
          const loaded = await getSpotExpense(spotExpenseId);
          if (cancelled) return;
          setSpotRecord(loaded?.data ?? {});
        } else if (isMarked) {
          const loaded = await getVendorIndirectExpense(expenseId);
          if (cancelled) return;
          setMarkedRecord(loaded?.data ?? {});
        }
      } catch {
        if (!cancelled) {
          toast({ variant: "destructive", title: "Failed to refresh paid amount" });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, paidAmountRefreshKey, isExisting, isSpot, isMarked, spotExpenseId, expenseId, toast]);

  const persistExpense = async (confirmAmountChange = false) => {
    setSaving(true);
    try {
      if (isSpot) {
        await updateSpotExpense(spotExpenseId, pairPayloadFromRecord(spotRecord, form));
        toast({ title: "Spot expense updated" });
      } else if (isMarked) {
        await updateVendorIndirectExpense(expenseId, {
          liabilityLedgerId: parseInt(form.liabilityLedgerId, 10),
          categoryId: parseInt(form.categoryId, 10),
          amount: parseFloat(form.amount),
          expenseDate: form.expenseDate || undefined,
          dueDate: form.dueDate || undefined,
          description: form.description,
          referenceNo: form.referenceNo || undefined,
          notes: form.notes || undefined,
          ...(confirmAmountChange ? { confirmAmountChange: true } : {}),
        });
        toast({ title: "Expense updated" });
      } else {
        await createVendorIndirectExpense({
          liabilityLedgerId: parseInt(form.liabilityLedgerId, 10),
          categoryId: parseInt(form.categoryId, 10),
          amount: parseFloat(form.amount),
          expenseDate: form.expenseDate || undefined,
          dueDate: form.dueDate || undefined,
          description: form.description,
          referenceNo: form.referenceNo || undefined,
          notes: form.notes || undefined,
        });
        toast({ title: "Indirect expense marked" });
      }
      onOpenChange(false);
      onCreated?.();
    } catch (err) {
      toast({
        variant: "destructive",
        title: err?.message || err?.response?.data?.message || "Failed to save expense",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (viewMode || Date.now() < ignoreSaveUntil.current) return;
    if (!categories.length) {
      toast({
        variant: "destructive",
        title: "No expense categories found. Add categories under Masters → Expense Categories.",
      });
      return;
    }
    if (!liabilityLedgers.length) {
      toast({
        variant: "destructive",
        title: "No liability posting ledgers found in Chart of Accounts.",
      });
      return;
    }
    if (
      !form.liabilityLedgerId ||
      !form.categoryId ||
      !form.amount ||
      !form.description ||
      !form.expenseDate
    ) {
      toast({
        variant: "destructive",
        title: "Expense for, category, amount, bill date, and description are required",
      });
      return;
    }
    if (form.dueDate && form.expenseDate && form.expenseDate > form.dueDate) {
      toast({
        variant: "destructive",
        title: "Bill date cannot be after due date",
      });
      return;
    }
    if (needsAmountConfirm) {
      setConfirmAmountOpen(true);
      return;
    }
    await persistExpense(false);
  };

  const handleConfirmAmountChange = async () => {
    setConfirmAmountOpen(false);
    await persistExpense(true);
  };

  const handleOpenPayment = () => {
    if (!canOpenPayment) return;
    if (isSpot) {
      onOpenPayment?.({ kind: "spot", id: spotExpenseId });
      return;
    }
    const latest = linkedPayments[0];
    if (latest?.id) onOpenPayment?.({ kind: "iepv", id: latest.id });
  };

  const documentNumber = isSpot
    ? spotRecord?.spotExpenseNumber
    : markedRecord?.expenseNumber;
  const title = isExisting
    ? `${viewMode ? "View" : "Edit"} Expense ${documentNumber || ""}`.trim()
    : "Mark Indirect Expense";
  const reconciled = Boolean(spotRecord?.journals?.some((txn) => txn.isReconciled) || markedRecord?.isReconciled);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-0.75rem)] sm:w-[92vw] lg:w-[75vw] max-w-[1100px] max-h-[92dvh] overflow-y-auto p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <form
          onSubmit={handleSubmit}
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 py-2"
          data-testid={isSpot ? "spot-expense-mark-form" : isMarked ? "marked-expense-form" : undefined}
          data-mode={isExisting ? mode : "create"}
        >
          <div className="space-y-1">
            <Label className="text-xs">
              Expense for <span className="text-red-500">*</span>
            </Label>
            <FormSelect
              options={liabilityLedgers}
              value={form.liabilityLedgerId || null}
              onChange={(v) =>
                setForm((f) => ({ ...f, liabilityLedgerId: v != null ? String(v) : "" }))
              }
              placeholder="Select liability account"
              isSearchable
              disabled={fieldsDisabled || liabilityLocked}
              menuPortalTarget={typeof document !== "undefined" ? document.body : undefined}
              menuPosition="fixed"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">
              Expense Category <span className="text-red-500">*</span>
            </Label>
            <FormSelect
              options={categories}
              value={form.categoryId || null}
              onChange={(v) => setForm((f) => ({ ...f, categoryId: v != null ? String(v) : "" }))}
              placeholder="Select expense category"
              isSearchable
              disabled={fieldsDisabled}
              menuPortalTarget={typeof document !== "undefined" ? document.body : undefined}
              menuPosition="fixed"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">
              Amount <span className="text-red-500">*</span>
            </Label>
            <Input
              type="number"
              step="0.01"
              className="h-8"
              value={form.amount}
              onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
              disabled={fieldsDisabled}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">
              Bill date <span className="text-red-500">*</span>
            </Label>
            <Input
              type="date"
              className="h-8"
              required={!isExisting}
              value={form.expenseDate}
              onChange={(e) => setForm((f) => ({ ...f, expenseDate: e.target.value }))}
              disabled={fieldsDisabled}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Due date</Label>
            <Input
              type="date"
              className="h-8"
              value={form.dueDate}
              onChange={(e) => setForm((f) => ({ ...f, dueDate: e.target.value }))}
              disabled={fieldsDisabled}
            />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label className="text-xs">
              Description <span className="text-red-500">*</span>
            </Label>
            <Input
              className="h-8"
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              disabled={fieldsDisabled}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Reference No.</Label>
            <Input
              className="h-8"
              value={form.referenceNo}
              onChange={(e) => setForm((f) => ({ ...f, referenceNo: e.target.value }))}
              disabled={fieldsDisabled}
            />
          </div>
          <div className="space-y-1 sm:col-span-2 lg:col-span-3">
            <Label className="text-xs">Notes</Label>
            <Textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              disabled={fieldsDisabled}
            />
          </div>
          <DialogFooter className="sm:col-span-2 lg:col-span-3 pt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
              {viewMode ? "Close" : "Cancel"}
            </Button>
            {canOpenPayment ? (
              <Button
                type="button"
                variant="outline"
                data-testid="expense-open-payment"
                onClick={handleOpenPayment}
                disabled={saving}
              >
                Payment
              </Button>
            ) : null}
            {viewMode ? (
              <Button
                type="button"
                data-testid="expense-edit"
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
              <Button type="button" onClick={handleSubmit} disabled={saving}>
                {saving ? "Submitting…" : isExisting ? "Save" : "Submit"}
              </Button>
            )}
          </DialogFooter>
        </form>
        <AlertDialog open={confirmAmountOpen} onOpenChange={setConfirmAmountOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Update linked payment?</AlertDialogTitle>
              <AlertDialogDescription>
                This expense is paid or partially paid. Changing the amount will update the linked payment first, then save the expense.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel data-testid="expense-amount-confirm-cancel">Cancel</AlertDialogCancel>
              <AlertDialogAction
                data-testid="expense-amount-confirm"
                onClick={handleConfirmAmountChange}
              >
                Confirm
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  );
}

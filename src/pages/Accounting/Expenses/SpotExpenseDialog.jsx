import { useEffect, useMemo, useRef, useState } from "react";
import { Upload, X } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FormSelect } from "@/components/ui/form-select";
import { useToast } from "@/hooks/use-toast";
import { getExpenseCategories } from "@/services/expense";
import { getCashBankLedgers, getLiabilityPostingLedgers } from "@/services/ledger";
import { createSpotExpense } from "@/services/spotExpense";
import { formatCashBankLedgerLabel } from "@/utils/cashBankLedgerLabel";
import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS } from "../VendorPayments/VendorPayments.constants";

const today = () => new Date().toISOString().split("T")[0];

const emptyForm = {
  liabilityLedgerId: "",
  categoryId: "",
  amount: "",
  expenseDate: today(),
  dueDate: "",
  description: "",
  referenceNo: "",
  notes: "",
  paymentDate: today(),
  paymentMethod: PAYMENT_METHODS[0],
  bankLedgerId: "",
};

const paymentMethodOptions = PAYMENT_METHODS.map((m) => ({
  id: m,
  name: PAYMENT_METHOD_LABELS[m],
}));

function formatLiabilityLabel(ledger) {
  if (!ledger) return "";
  return `${ledger.ledgerCode} — ${ledger.ledgerName}`;
}

function isImage(mimeType, name) {
  return (mimeType || "").startsWith("image/") || /\.(png|jpe?g|webp|gif)$/i.test(name || "");
}

function isPdf(mimeType, name) {
  return mimeType === "application/pdf" || /\.pdf$/i.test(name || "");
}

function FilePreview({ name, mimeType, url }) {
  const image = isImage(mimeType, name);
  const pdf = isPdf(mimeType, name);
  return (
    <div className="rounded-md border p-2 space-y-1" data-testid="spot-expense-file-preview">
      <p className="text-xs truncate" title={name}>{name}</p>
      {image && (
        <img src={url} alt={name} className="max-h-40 w-full object-contain rounded bg-muted" />
      )}
      {pdf && (
        <iframe title={name} src={url} className="h-40 w-full rounded border bg-muted" />
      )}
      {!image && !pdf && (
        <a href={url} target="_blank" rel="noopener noreferrer" className="text-xs underline">
          Open file
        </a>
      )}
    </div>
  );
}

export default function SpotExpenseDialog({ open, onOpenChange, onSaved }) {
  const { toast } = useToast();
  const fileInputRef = useRef(null);
  const [form, setForm] = useState(emptyForm);
  const [categories, setCategories] = useState([]);
  const [expenseForOptions, setExpenseForOptions] = useState([]);
  const [paidThroughOptions, setPaidThroughOptions] = useState([]);
  const [localFiles, setLocalFiles] = useState([]);
  const [saving, setSaving] = useState(false);

  const set = (key, val) => setForm((current) => ({ ...current, [key]: val }));

  const revokeAll = (items) => {
    for (const item of items || []) {
      if (item?.url) URL.revokeObjectURL(item.url);
    }
  };

  useEffect(() => {
    if (!open) {
      setForm({ ...emptyForm, expenseDate: today(), paymentDate: today() });
      setLocalFiles((current) => {
        revokeAll(current);
        return [];
      });
      return undefined;
    }
    setForm({ ...emptyForm, expenseDate: today(), paymentDate: today() });
    if (fileInputRef.current) fileInputRef.current.value = "";

    let cancelled = false;
    (async () => {
      try {
        const [catRes, liabilityLedgers, cashBankLedgers] = await Promise.all([
          getExpenseCategories(),
          getLiabilityPostingLedgers(),
          getCashBankLedgers(),
        ]);
        if (cancelled) return;
        const list = catRes?.success ? catRes.data : catRes?.data || catRes;
        setCategories(
          (Array.isArray(list) ? list : []).filter(
            (category) =>
              category.active_status !== false &&
              category.delete_status !== true &&
              (category.expenseType === "INDIRECT" || !category.expenseType)
          )
        );
        setExpenseForOptions(
          (Array.isArray(liabilityLedgers) ? liabilityLedgers : []).map((ledger) => ({
            id: ledger.id,
            name: formatLiabilityLabel(ledger),
          }))
        );
        setPaidThroughOptions(
          (Array.isArray(cashBankLedgers) ? cashBankLedgers : []).map((ledger) => ({
            id: ledger.id,
            name: formatCashBankLedgerLabel(ledger),
          }))
        );
      } catch {
        if (!cancelled) {
          toast({ variant: "destructive", title: "Failed to load spot expense options" });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, toast]);

  const amountValue = Math.round(parseFloat(form.amount) * 100) / 100;
  const canSave = useMemo(
    () =>
      Number.isFinite(amountValue) &&
      amountValue > 0 &&
      Boolean(form.liabilityLedgerId) &&
      Boolean(form.categoryId) &&
      Boolean(form.expenseDate) &&
      Boolean(form.description.trim()) &&
      Boolean(form.paymentDate) &&
      Boolean(form.paymentMethod) &&
      Boolean(form.bankLedgerId),
    [
      amountValue,
      form.liabilityLedgerId,
      form.categoryId,
      form.expenseDate,
      form.description,
      form.paymentDate,
      form.paymentMethod,
      form.bankLedgerId,
    ]
  );

  const addFiles = (fileList) => {
    const next = Array.from(fileList || []).map((file) => ({
      key: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2, 8)}`,
      file,
      name: file.name,
      mimeType: file.type,
      url: URL.createObjectURL(file),
    }));
    if (next.length) setLocalFiles((current) => [...current, ...next]);
  };

  const removeLocalFile = (key) => {
    setLocalFiles((current) => {
      const target = current.find((item) => item.key === key);
      if (target?.url) URL.revokeObjectURL(target.url);
      return current.filter((item) => item.key !== key);
    });
  };

  const handleSave = async () => {
    if (!canSave) {
      toast({
        variant: "destructive",
        title: "Complete the required Mark and Pay fields",
      });
      return;
    }
    if (form.dueDate && form.expenseDate && form.expenseDate > form.dueDate) {
      toast({ variant: "destructive", title: "Bill date cannot be after due date" });
      return;
    }
    setSaving(true);
    try {
      await createSpotExpense({
        amount: amountValue,
        categoryId: parseInt(form.categoryId, 10),
        expenseForLedgerId: parseInt(form.liabilityLedgerId, 10),
        paidThroughLedgerId: parseInt(form.bankLedgerId, 10),
        description: form.description.trim(),
        expenseDate: form.expenseDate,
        dueDate: form.dueDate,
        referenceNo: form.referenceNo,
        notes: form.notes,
        paymentDate: form.paymentDate,
        paymentMethod: form.paymentMethod,
        files: localFiles.map((item) => item.file),
      });
      onSaved?.();
      toast({ title: "Spot expense saved" });
      onOpenChange(false);
    } catch (error) {
      toast({ variant: "destructive", title: error?.message || "Failed to save spot expense" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-0.75rem)] sm:w-[92vw] max-w-5xl max-h-[92dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Spot Expenses</DialogTitle>
        </DialogHeader>
        <div
          className="grid gap-4 py-2 md:grid-cols-2"
          data-testid="spot-expense-form"
          data-mode="create"
        >
          <div className="space-y-3" data-testid="spot-expense-mark-column">
            <p className="text-sm font-medium">Mark expense</p>
            <div className="space-y-1">
              <Label>
                Expense for <span className="text-red-500">*</span>
              </Label>
              <FormSelect
                options={expenseForOptions}
                value={form.liabilityLedgerId || null}
                onChange={(value) => set("liabilityLedgerId", value != null ? String(value) : "")}
                placeholder={expenseForOptions.length ? "Select liability account" : "No liability ledgers"}
                isSearchable
              />
            </div>
            <div className="space-y-1">
              <Label>
                Category <span className="text-red-500">*</span>
              </Label>
              <FormSelect
                options={categories}
                value={form.categoryId || null}
                onChange={(value) => set("categoryId", value != null ? String(value) : "")}
                placeholder={categories.length ? "Select expense category" : "No expense categories"}
                isSearchable
              />
            </div>
            <div className="space-y-1">
              <Label>
                Amount <span className="text-red-500">*</span>
              </Label>
              <Input
                data-testid="spot-expense-amount"
                type="number"
                min="0"
                step="0.01"
                value={form.amount}
                onChange={(e) => set("amount", e.target.value)}
                placeholder="0.00"
              />
            </div>
            <div className="space-y-1">
              <Label>
                Bill date <span className="text-red-500">*</span>
              </Label>
              <Input
                data-testid="spot-expense-bill-date"
                type="date"
                value={form.expenseDate}
                onChange={(e) => set("expenseDate", e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label>Due date</Label>
              <Input
                type="date"
                value={form.dueDate}
                onChange={(e) => set("dueDate", e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label>
                Description <span className="text-red-500">*</span>
              </Label>
              <Input
                data-testid="spot-expense-description"
                value={form.description}
                onChange={(e) => set("description", e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-3" data-testid="spot-expense-pay-column">
            <p className="text-sm font-medium">Pay expense</p>
            <div className="space-y-1">
              <Label>
                Total Payment Amount <span className="text-red-500">*</span>
              </Label>
              <Input
                data-testid="spot-expense-payment-amount"
                type="number"
                min="0"
                step="0.01"
                value={form.amount}
                readOnly
                disabled
              />
            </div>
            <div className="space-y-1">
              <Label>
                Payment Date <span className="text-red-500">*</span>
              </Label>
              <Input
                data-testid="spot-expense-payment-date"
                type="date"
                value={form.paymentDate}
                onChange={(e) => set("paymentDate", e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label>
                Payment Method <span className="text-red-500">*</span>
              </Label>
              <FormSelect
                options={paymentMethodOptions}
                value={form.paymentMethod || null}
                onChange={(value) => set("paymentMethod", value ?? "")}
                placeholder="Select payment method"
                isSearchable={false}
              />
            </div>
            <div className="space-y-1">
              <Label>
                Payment Account <span className="text-red-500">*</span>
              </Label>
              <FormSelect
                options={paidThroughOptions}
                value={form.bankLedgerId || null}
                onChange={(value) => set("bankLedgerId", value != null ? String(value) : "")}
                placeholder={paidThroughOptions.length ? "Cash / Bank account" : "No cash/bank ledgers"}
                isSearchable
              />
            </div>
          </div>

          <div className="space-y-1 md:col-span-2">
            <Label>Reference No.</Label>
            <Input
              data-testid="spot-expense-reference"
              value={form.referenceNo}
              onChange={(e) => set("referenceNo", e.target.value)}
            />
          </div>
          <div className="space-y-1 md:col-span-2">
            <Label>Notes</Label>
            <Textarea
              data-testid="spot-expense-notes"
              value={form.notes}
              onChange={(e) => set("notes", e.target.value)}
              rows={2}
              placeholder="Optional notes"
            />
          </div>

          <div className="space-y-2 md:col-span-2">
            <Label>Attachments</Label>
            <input
              ref={fileInputRef}
              data-testid="spot-expense-attachments"
              type="file"
              multiple
              accept=".pdf,image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => {
                addFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <Button
              type="button"
              variant="outline"
              className="w-full gap-2"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="h-4 w-4" /> Add files
            </Button>
            {localFiles.length > 0 && (
              <div className="space-y-2" data-testid="spot-expense-local-previews">
                {localFiles.map((item) => (
                  <div key={item.key} className="relative">
                    <FilePreview name={item.name} mimeType={item.mimeType} url={item.url} />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="absolute right-1 top-1 h-7 w-7"
                      onClick={() => removeLocalFile(item.key)}
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button data-testid="spot-expense-save" onClick={handleSave} disabled={!canSave || saving}>
            {saving ? "Saving..." : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

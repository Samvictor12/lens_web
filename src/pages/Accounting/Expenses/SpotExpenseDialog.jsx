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
import { createSpotExpense, getSpotExpense, spotExpenseFileUrl } from "@/services/spotExpense";
import { formatCashBankLedgerLabel } from "@/utils/cashBankLedgerLabel";

const emptyForm = {
  amount: "",
  categoryId: "",
  expenseForLedgerId: "",
  paidThroughLedgerId: "",
  notes: "",
};

function formatLiabilityLabel(ledger) {
  if (!ledger) return "";
  return `${ledger.ledgerCode} — ${ledger.ledgerName}`;
}

function withSavedOption(options, id, label) {
  if (id == null || id === "") return options;
  const key = String(id);
  if ((options || []).some((option) => String(option.id ?? option.value) === key)) return options;
  return [...(options || []), { id: key, name: label || key }];
}

async function attachmentPreviews(attachments) {
  const previews = [];
  for (const file of attachments || []) {
    const remote = spotExpenseFileUrl(file.previewUrl || file.url);
    const name = file.fileName || "attachment";
    try {
      const response = await fetch(remote);
      if (!response.ok) throw new Error("preview failed");
      const blob = await response.blob();
      previews.push({
        key: remote,
        name,
        mimeType: file.mimeType || blob.type,
        url: URL.createObjectURL(blob),
      });
    } catch {
      previews.push({ key: remote || name, name, mimeType: file.mimeType, url: remote });
    }
  }
  return previews;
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

export default function SpotExpenseDialog({ open, onOpenChange, onSaved, spotExpenseId = null }) {
  const { toast } = useToast();
  const fileInputRef = useRef(null);
  const viewMode = spotExpenseId != null && spotExpenseId !== "";
  const [form, setForm] = useState(emptyForm);
  const [categories, setCategories] = useState([]);
  const [expenseForOptions, setExpenseForOptions] = useState([]);
  const [paidThroughOptions, setPaidThroughOptions] = useState([]);
  const [localFiles, setLocalFiles] = useState([]);
  const [savedPreviews, setSavedPreviews] = useState([]);
  const [saving, setSaving] = useState(false);
  const fieldsDisabled = viewMode || savedPreviews.length > 0;

  const revokeAll = (items) => {
    for (const item of items || []) {
      if (item?.url) URL.revokeObjectURL(item.url);
    }
  };

  useEffect(() => {
    if (!open) {
      setForm(emptyForm);
      setLocalFiles((current) => {
        revokeAll(current);
        return [];
      });
      setSavedPreviews((current) => {
        revokeAll(current);
        return [];
      });
      return undefined;
    }
    setForm(emptyForm);
    if (fileInputRef.current) fileInputRef.current.value = "";

    let cancelled = false;
    (async () => {
      let nextCategories = [];
      let nextExpenseFor = [];
      let nextPaidThrough = [];
      let optionsLoaded = false;
      try {
        const [catRes, liabilityLedgers, cashBankLedgers] = await Promise.all([
          getExpenseCategories(),
          getLiabilityPostingLedgers(),
          getCashBankLedgers(),
        ]);
        if (cancelled) return;
        const list = catRes?.success ? catRes.data : catRes?.data || catRes;
        nextCategories = (Array.isArray(list) ? list : []).filter(
          (category) => category.active_status !== false && category.delete_status !== true
        );
        nextExpenseFor = (Array.isArray(liabilityLedgers) ? liabilityLedgers : []).map((ledger) => ({
          id: ledger.id,
          name: formatLiabilityLabel(ledger),
        }));
        nextPaidThrough = (Array.isArray(cashBankLedgers) ? cashBankLedgers : []).map((ledger) => ({
          id: ledger.id,
          name: formatCashBankLedgerLabel(ledger),
        }));
        optionsLoaded = true;
      } catch {
        if (!cancelled) {
          toast({ variant: "destructive", title: "Failed to load spot expense options" });
        }
      }
      if (cancelled) return;
      if (!viewMode) {
        if (optionsLoaded) {
          setCategories(nextCategories);
          setExpenseForOptions(nextExpenseFor);
          setPaidThroughOptions(nextPaidThrough);
        }
        return;
      }
      try {
        const loaded = await getSpotExpense(spotExpenseId);
        if (cancelled) return;
        const record = loaded?.data ?? {};
        const categoryId = record.categoryId != null ? String(record.categoryId) : "";
        const expenseForLedgerId = record.expenseForLedgerId != null ? String(record.expenseForLedgerId) : "";
        const paidThroughLedgerId = record.paidThroughLedgerId != null ? String(record.paidThroughLedgerId) : "";
        setCategories(withSavedOption(nextCategories, categoryId, record.category?.name));
        setExpenseForOptions(
          withSavedOption(nextExpenseFor, expenseForLedgerId, formatLiabilityLabel(record.expenseForLedger))
        );
        setPaidThroughOptions(
          withSavedOption(nextPaidThrough, paidThroughLedgerId, formatLiabilityLabel(record.paidThroughLedger))
        );
        setForm({
          amount: record.amount != null && record.amount !== "" ? String(record.amount) : "",
          categoryId,
          expenseForLedgerId,
          paidThroughLedgerId,
          notes: record.notes ?? "",
        });
        const previews = await attachmentPreviews(record.attachments);
        if (cancelled) {
          revokeAll(previews);
          return;
        }
        setSavedPreviews(previews);
      } catch {
        if (!cancelled) {
          setCategories(nextCategories);
          setExpenseForOptions(nextExpenseFor);
          setPaidThroughOptions(nextPaidThrough);
          toast({ variant: "destructive", title: "Failed to load spot expense" });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, spotExpenseId, viewMode]);

  const amountValue = Math.round(parseFloat(form.amount) * 100) / 100;
  const canSave = useMemo(
    () =>
      Number.isFinite(amountValue) &&
      amountValue > 0 &&
      Boolean(form.categoryId) &&
      Boolean(form.expenseForLedgerId) &&
      Boolean(form.paidThroughLedgerId) &&
      savedPreviews.length === 0,
    [amountValue, form.categoryId, form.expenseForLedgerId, form.paidThroughLedgerId, savedPreviews.length]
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
    if (viewMode) return;
    if (!canSave) {
      toast({
        variant: "destructive",
        title: "Amount, Category, Expense for, and Paid through are required",
      });
      return;
    }
    setSaving(true);
    try {
      const created = await createSpotExpense({
        amount: amountValue,
        categoryId: parseInt(form.categoryId, 10),
        expenseForLedgerId: parseInt(form.expenseForLedgerId, 10),
        paidThroughLedgerId: parseInt(form.paidThroughLedgerId, 10),
        notes: form.notes,
        files: localFiles.map((item) => item.file),
      });
      onSaved?.();
      const id = created?.data?.id;
      const loaded = id ? await getSpotExpense(id) : created;
      const attachments = loaded?.data?.attachments || created?.data?.attachments || [];
      const previews = await attachmentPreviews(attachments);
      setSavedPreviews(previews);
      setLocalFiles((current) => {
        revokeAll(current);
        return [];
      });
      toast({ title: "Spot expense saved" });
    } catch (error) {
      toast({ variant: "destructive", title: error?.message || "Failed to save spot expense" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Spot Expenses</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 py-2" data-testid="spot-expense-form" data-mode={viewMode ? "view" : "create"}>
          <div className="space-y-1">
            <Label>
              Amount (₹) <span className="text-red-500">*</span>
            </Label>
            <Input
              data-testid="spot-expense-amount"
              type="number"
              min="0"
              step="0.01"
              value={form.amount}
              onChange={(e) => setForm((current) => ({ ...current, amount: e.target.value }))}
              placeholder="0.00"
              disabled={fieldsDisabled}
            />
          </div>

          <div className="space-y-1">
            <Label>
              Category <span className="text-red-500">*</span>
            </Label>
            <FormSelect
              options={categories}
              value={form.categoryId || null}
              onChange={(value) =>
                setForm((current) => ({ ...current, categoryId: value != null ? String(value) : "" }))
              }
              placeholder={categories.length ? "Select expense category" : "No expense categories"}
              isSearchable
              disabled={fieldsDisabled}
            />
          </div>

          <div className="space-y-1">
            <Label>
              Expense for <span className="text-red-500">*</span>
            </Label>
            <FormSelect
              options={expenseForOptions}
              value={form.expenseForLedgerId || null}
              onChange={(value) =>
                setForm((current) => ({
                  ...current,
                  expenseForLedgerId: value != null ? String(value) : "",
                }))
              }
              placeholder={expenseForOptions.length ? "Select liability account" : "No liability ledgers"}
              isSearchable
              disabled={fieldsDisabled}
            />
          </div>

          <div className="space-y-1">
            <Label>
              Paid through <span className="text-red-500">*</span>
            </Label>
            <FormSelect
              options={paidThroughOptions}
              value={form.paidThroughLedgerId || null}
              onChange={(value) =>
                setForm((current) => ({
                  ...current,
                  paidThroughLedgerId: value != null ? String(value) : "",
                }))
              }
              placeholder={paidThroughOptions.length ? "Cash / Bank account" : "No cash/bank ledgers"}
              isSearchable
              disabled={fieldsDisabled}
            />
          </div>

          <div className="space-y-1">
            <Label>Notes</Label>
            <Textarea
              data-testid="spot-expense-notes"
              value={form.notes}
              onChange={(e) => setForm((current) => ({ ...current, notes: e.target.value }))}
              rows={2}
              placeholder="Optional notes"
              disabled={fieldsDisabled}
            />
          </div>

          <div className="space-y-2">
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
              disabled={fieldsDisabled}
            />
            {!viewMode && savedPreviews.length === 0 && (
              <Button
                type="button"
                variant="outline"
                className="w-full gap-2"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload className="h-4 w-4" /> Add files
              </Button>
            )}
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
            {savedPreviews.length > 0 && (
              <div className="space-y-2" data-testid="spot-expense-saved-previews">
                <p className="text-xs text-muted-foreground">Saved files</p>
                {savedPreviews.map((item) => (
                  <FilePreview key={item.key} name={item.name} mimeType={item.mimeType} url={item.url} />
                ))}
              </div>
            )}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {viewMode || savedPreviews.length > 0 ? "Close" : "Cancel"}
          </Button>
          {!viewMode && (
            <Button data-testid="spot-expense-save" onClick={handleSave} disabled={!canSave || saving}>
              {saving ? "Saving..." : "Save"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

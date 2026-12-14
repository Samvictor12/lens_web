import { useEffect, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { FormInput } from "@/components/ui/form-input";
import { FormSelect } from "@/components/ui/form-select";
import { useToast } from "@/hooks/use-toast";
import { createInventoryItem, getInventoryDropdowns } from "@/services/inventory";
import { getTraysByLocation } from "@/services/tray";
import { naturalNameCompare } from "@/backend/services/inventoryCycleCount.helpers.js";
import {
  buildManualAddInventoryPayload,
  getInitialManualPowersForProduct,
  getManualPowerConfig,
  validateManualPowerFields,
} from "./inventoryProductPowers";

const EYE_OPTIONS = [
  { value: "R", label: "Right Eye (R)" },
  { value: "L", label: "Left Eye (L)" },
];

const formatRangeHint = (label, min, max) => {
  if (min == null && max == null) return null;
  if (min != null && max != null) return `${label}: ${min} to ${max}`;
  if (min != null) return `${label}: ≥ ${min}`;
  return `${label}: ≤ ${max}`;
};

const emptyForm = {
  lens_id: "",
  coating_id: "",
  location_id: "",
  tray_id: "",
  eye: "R",
  quantity: "1",
  costPrice: "",
  spherical: "0",
  cylindrical: "0",
  add: "",
  notes: "",
};

export default function InventoryManualAddForm({ godownType, onSuccess }) {
  const { toast } = useToast();
  const [form, setForm] = useState(emptyForm);
  const [dropdowns, setDropdowns] = useState({ lensProducts: [], coatings: [], locations: [] });
  const [trays, setTrays] = useState([]);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const res = await getInventoryDropdowns(godownType ? { godownType } : {});
        if (res.success) setDropdowns(res.data || {});
      } catch {
        toast({ title: "Error", description: "Failed to load dropdowns", variant: "destructive" });
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [godownType, toast]);

  useEffect(() => {
    if (!form.location_id) {
      setTrays([]);
      return;
    }
    getTraysByLocation(form.location_id)
      .then((res) => setTrays(res.data || res || []))
      .catch(() => setTrays([]));
  }, [form.location_id]);

  const selectedProduct = useMemo(
    () => (dropdowns.lensProducts || []).find((p) => String(p.id) === String(form.lens_id)) || null,
    [dropdowns.lensProducts, form.lens_id]
  );

  const powerConfig = useMemo(() => getManualPowerConfig(selectedProduct), [selectedProduct]);

  const handleProductChange = (value) => {
    const nextLensId = value ? String(value) : "";
    const nextProduct = (dropdowns.lensProducts || []).find(
      (p) => String(p.id) === nextLensId
    ) || null;
    const defaults = getInitialManualPowersForProduct(nextProduct);
    setForm((prev) => ({
      ...prev,
      lens_id: nextLensId,
      ...defaults,
    }));
  };

  const handleLocationChange = (value) => {
    const nextLocationId = value ? String(value) : "";
    setForm((prev) => ({
      ...prev,
      location_id: nextLocationId,
      tray_id: "",
    }));
  };

  const handleChange = (field, value) => {
    setForm((prev) => ({ ...prev, [field]: value ?? "" }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const qtyNum = parseFloat(form.quantity);
    const costNum = parseFloat(form.costPrice);
    if (!form.lens_id || !form.location_id || form.costPrice === "" || Number.isNaN(costNum) || costNum < 0) {
      toast({
        title: "Validation",
        description: "Product, location, and valid cost price are required",
        variant: "destructive",
      });
      return;
    }
    if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
      toast({ title: "Validation", description: "Quantity must be greater than 0", variant: "destructive" });
      return;
    }
    const powerErr = validateManualPowerFields({
      product: selectedProduct,
      spherical: form.spherical,
      cylindrical: form.cylindrical,
      add: form.add,
    });
    if (powerErr) {
      toast({ title: "Validation", description: powerErr, variant: "destructive" });
      return;
    }

    setSaving(true);
    try {
      const payload = buildManualAddInventoryPayload({
        form,
        product: selectedProduct,
      });
      const res = await createInventoryItem(payload);
      if (res.success) {
        toast({ title: "Success", description: "Stock added via INWARD_DIRECT" });
        setForm(emptyForm);
        onSuccess?.();
      }
    } catch (err) {
      toast({
        title: "Error",
        description: err.message || "Failed to add stock",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const productOptions = useMemo(
    () =>
      (dropdowns.lensProducts || []).map((p) => ({
        value: String(p.id),
        label: `${p.lens_name}${p.product_code ? ` (${p.product_code})` : ""}`,
      })),
    [dropdowns.lensProducts]
  );

  const coatingOptions = useMemo(
    () =>
      (dropdowns.coatings || []).map((c) => ({
        value: String(c.id),
        label: c.name,
      })),
    [dropdowns.coatings]
  );

  const locationOptions = useMemo(
    () =>
      (dropdowns.locations || [])
        .slice()
        .sort((a, b) => naturalNameCompare(a.name, b.name))
        .map((l) => ({
          value: String(l.id),
          label: l.name,
        })),
    [dropdowns.locations]
  );

  const trayOptions = useMemo(
    () =>
      trays
        .slice()
        .sort((a, b) => naturalNameCompare(a.name, b.name))
        .map((t) => ({
          value: String(t.id),
          label: t.name,
        })),
    [trays]
  );

  const powerModeLabel = !selectedProduct
    ? null
    : `${powerConfig.categoryName || "Lens"} · ${
        powerConfig.showAdd
          ? powerConfig.isProgressive
            ? "SPH × ADD (R / L)"
            : "SPH × ADD"
          : "SPH × CYL"
      }`;

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-sm flex items-center gap-2">
            <Plus className="h-4 w-4" />
            Manual Add Stock (INWARD_DIRECT)
          </CardTitle>
          {powerModeLabel && (
            <Badge variant="outline" className="text-[11px] font-medium">
              {powerModeLabel}
            </Badge>
          )}
        </div>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <FormSelect
            label="Product"
            value={form.lens_id}
            onChange={handleProductChange}
            options={productOptions}
            placeholder="Select product"
            disabled={loading}
            required
          />
          <FormSelect
            label="Coating"
            value={form.coating_id}
            onChange={(v) => handleChange("coating_id", v)}
            options={coatingOptions}
            placeholder="Optional"
            disabled={loading}
          />
          <FormSelect
            label="Rack / Location"
            value={form.location_id}
            onChange={handleLocationChange}
            options={locationOptions}
            placeholder="Select location"
            disabled={loading}
            required
          />
          <FormSelect
            label="Bin / Tray"
            value={form.tray_id}
            onChange={(v) => handleChange("tray_id", v)}
            options={trayOptions}
            placeholder={form.location_id ? "Select bin (optional)" : "Select location first"}
            disabled={!form.location_id}
          />

          {!selectedProduct ? (
            <div className="sm:col-span-2 lg:col-span-3 text-xs text-muted-foreground rounded-md border border-dashed px-3 py-2">
              Select a product above to adjust SPH, CYL, ADD, and Eye inputs for its category.
            </div>
          ) : (
            <>
              {powerConfig.showEyeSelector && (
                <FormSelect
                  label="Eye (R / L)"
                  value={form.eye}
                  onChange={(v) => handleChange("eye", v || "R")}
                  options={EYE_OPTIONS}
                  isClearable={false}
                  required
                />
              )}
              <FormInput
                label="SPH"
                type="number"
                step="0.25"
                min={powerConfig.sphMin ?? undefined}
                max={powerConfig.sphMax ?? undefined}
                value={form.spherical}
                onChange={(e) => handleChange("spherical", e.target.value)}
                helperText={formatRangeHint("Allowed", powerConfig.sphMin, powerConfig.sphMax)}
                required
              />
              {powerConfig.showCyl && (
                <FormInput
                  label="CYL"
                  type="number"
                  step="0.25"
                  min={powerConfig.cylMin ?? undefined}
                  max={powerConfig.cylMax ?? undefined}
                  value={form.cylindrical}
                  onChange={(e) => handleChange("cylindrical", e.target.value)}
                  helperText={formatRangeHint("Allowed", powerConfig.cylMin, powerConfig.cylMax)}
                />
              )}
              {powerConfig.showAdd && (
                <FormInput
                  label="ADD"
                  type="number"
                  step="0.25"
                  min={powerConfig.addMin ?? undefined}
                  max={powerConfig.addMax ?? undefined}
                  value={form.add}
                  onChange={(e) => handleChange("add", e.target.value)}
                  helperText={formatRangeHint("Allowed", powerConfig.addMin, powerConfig.addMax)}
                  required
                />
              )}
            </>
          )}

          <FormInput
            label="Quantity"
            type="number"
            min="0.1"
            step="0.1"
            value={form.quantity}
            onChange={(e) => handleChange("quantity", e.target.value)}
            required
          />
          <FormInput
            label="Cost Price"
            type="number"
            min="0"
            step="0.01"
            value={form.costPrice}
            onChange={(e) => handleChange("costPrice", e.target.value)}
            required
          />
          <FormInput
            label="Notes"
            placeholder="Optional remark"
            value={form.notes}
            onChange={(e) => handleChange("notes", e.target.value)}
          />
          <div className="sm:col-span-2 lg:col-span-3 flex justify-end">
            <Button type="submit" disabled={saving || loading || !selectedProduct} className="gap-2">
              <Plus className="h-4 w-4" />
              {saving ? "Adding…" : "Add Stock"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

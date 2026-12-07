import { Fragment, useState, useEffect, useMemo, useCallback } from "react";
import { X, ChevronRight, ChevronLeft, MapPin, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { FormSelect } from "@/components/ui/form-select";
import { FormInput } from "@/components/ui/form-input";
import { useToast } from "@/hooks/use-toast";
import { getInventoryDropdowns, bulkInwardFromGrid, getTrayOccupancy } from "@/services/inventory";
import { getTraysByLocation } from "@/services/tray";

const fmtPower = (v) => {
  const n = parseFloat(v);
  if (Number.isNaN(n)) return String(v ?? "");
  if (n === 0) return "0.00";
  return n > 0 ? `+${n.toFixed(2)}` : n.toFixed(2);
};

const getProductCategoryName = (product) =>
  String(product?.categoryName || product?.category?.name || "").trim();

// Progressive is the only per-eye category (matches BulkLensSelection / PO inward).
const isProgressiveProduct = (product) =>
  getProductCategoryName(product).toLowerCase().includes("prog");

const isBifocalProduct = (product) => {
  const lower = getProductCategoryName(product).toLowerCase();
  return lower.includes("bifocal") || lower.includes("bi-focal");
};

/** Generate 0.25-step power sequence from `fromVal` toward `toVal` in either direction. */
const generateRange = (fromVal, toVal, defaultVal = 0) => {
  const from = fromVal === "" || fromVal == null ? defaultVal : parseFloat(fromVal);
  const to = toVal === "" || toVal == null ? defaultVal : parseFloat(toVal);
  if (Number.isNaN(from) || Number.isNaN(to)) return [defaultVal];
  const step = from <= to ? 0.25 : -0.25;
  const count = Math.floor(Math.abs(to - from) / 0.25 + 0.001);
  const result = [];
  for (let i = 0; i <= count; i++) {
    const val = parseFloat((from + i * step).toFixed(2));
    result.push(Object.is(val, -0) ? 0 : val);
  }
  return result;
};

const buildPairKey = (sph, cyl, add) => `sph_${sph}_cyl_${cyl}_add_${add}`;
const buildCellKey = (sph, cyl, add, eye) => {
  const base = buildPairKey(sph, cyl, add);
  return eye ? `${base}_${eye}` : base;
};

export default function InventoryInitializationForm({ isOpen, onClose, onSuccess, godownType }) {
  const { toast } = useToast();
  const [step, setStep] = useState(1);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [showSubmitWarnings, setShowSubmitWarnings] = useState(false);

  const [locations, setLocations] = useState([]);
  const [lensProducts, setLensProducts] = useState([]);
  const [coatings, setCoatings] = useState([]);

  const [lens_id, setLensId] = useState("");
  const [coating_id, setCoatingId] = useState("");
  const [costPrice, setCostPrice] = useState("");

  const [cylFrom, setCylFrom] = useState("0");
  const [cylTo, setCylTo] = useState("0");
  const [sphFrom, setSphFrom] = useState("0");
  const [sphTo, setSphTo] = useState("2");
  const [addFrom, setAddFrom] = useState("");
  const [addTo, setAddTo] = useState("");

  // Step 2 grid definition & cell allocations keyed by spec cell key
  const [gridConfig, setGridConfig] = useState({
    sphAxis: [],
    colAxis: [],
    useAddAxis: false,
    isProgressive: false,
  });
  const [allocations, setAllocations] = useState({});
  const [selectedCellKey, setSelectedCellKey] = useState(null);

  // Quick-assign default Location + Bin bar in Step 2 right pane
  const [defaultLocationId, setDefaultLocationId] = useState("");
  const [defaultTrayId, setDefaultTrayId] = useState("");

  const [trayOccupancyData, setTrayOccupancyData] = useState({});
  const [locationTrays, setLocationTrays] = useState({}); // locationId -> list of trays

  const resetForm = () => {
    setStep(1);
    setLensId("");
    setCoatingId("");
    setCostPrice("");
    setCylFrom("0");
    setCylTo("0");
    setSphFrom("0");
    setSphTo("2");
    setAddFrom("");
    setAddTo("");
    setGridConfig({ sphAxis: [], colAxis: [], useAddAxis: false, isProgressive: false });
    setAllocations({});
    setSelectedCellKey(null);
    setDefaultLocationId("");
    setDefaultTrayId("");
    setTrayOccupancyData({});
    setLocationTrays({});
    setShowSubmitWarnings(false);
  };

  useEffect(() => {
    if (isOpen) {
      loadDropdownData();
      resetForm();
    }
  }, [isOpen, godownType]);

  const loadDropdownData = async () => {
    try {
      setIsLoading(true);
      // Godown-scoped dropdowns: Stock Godown -> STOCK products only; Rx -> RX only
      const invRes = await getInventoryDropdowns(godownType ? { godownType } : {});
      if (invRes.success) {
        setLocations(invRes.data?.locations || []);
        setCoatings(invRes.data?.coatings || []);
        setLensProducts(invRes.data?.lensProducts || []);
      }
    } catch {
      toast({ title: "Error", description: "Failed to load dropdown data", variant: "destructive" });
    } finally {
      setIsLoading(false);
    }
  };

  const fetchTrayOccupancy = useCallback(async (trayId) => {
    if (trayOccupancyData[trayId]) return;
    try {
      const response = await getTrayOccupancy(trayId);
      if (response.success && response.data) {
        setTrayOccupancyData((prev) => ({ ...prev, [trayId]: response.data }));
      }
    } catch (error) {
      console.error("Failed to fetch tray occupancy:", error);
    }
  }, [trayOccupancyData]);

  const preloadTrayOccupancies = useCallback(async (trayList) => {
    await Promise.all((trayList || []).map((t) => fetchTrayOccupancy(t.id)));
  }, [fetchTrayOccupancy]);

  const ensureLocationTraysLoaded = useCallback(async (locId) => {
    if (!locId || locationTrays[locId]) return;
    try {
      const response = await getTraysByLocation(locId);
      if (response.success) {
        const list = response.data || [];
        setLocationTrays((prev) => ({ ...prev, [locId]: list }));
        await preloadTrayOccupancies(list);
      }
    } catch (error) {
      console.error("Failed to load trays for location:", error);
    }
  }, [locationTrays, preloadTrayOccupancies]);

  const selectedProduct = lensProducts.find((p) => String(p.id) === String(lens_id));
  const selectedCategoryName = getProductCategoryName(selectedProduct);
  const isProgressive = isProgressiveProduct(selectedProduct);
  const isBifocal = isBifocalProduct(selectedProduct);
  const isAddCategory = isProgressive || isBifocal;
  const selectedCoatingName =
    coatings.find((c) => String(c.id) === String(coating_id))?.name ||
    coatings.find((c) => String(c.id) === String(coating_id))?.label;

  const locationOptions = useMemo(
    () => locations.map((loc) => ({ value: String(loc.id), label: loc.name })),
    [locations]
  );

  const getTrayOptionsForLocation = useCallback((locId) => {
    const list = locationTrays[locId] || [];
    return list.map((tray) => {
      const occ = trayOccupancyData[tray.id];
      if (!occ) return { value: String(tray.id), label: tray.name };
      if (!occ.capacity) return { value: String(tray.id), label: `${tray.name} (no capacity set)` };
      return {
        value: String(tray.id),
        label: `${tray.name} — ${occ.availableQty}/${occ.capacity} avail`,
      };
    });
  }, [locationTrays, trayOccupancyData]);

  // Entered spec rows ordered Cyl/Add outer -> Sph inner -> Eye (R, L)
  const allocatedRows = useMemo(() => {
    const { sphAxis, colAxis, useAddAxis, isProgressive: gridProgressive } = gridConfig;
    const eyes = gridProgressive ? ["R", "L"] : [null];
    const list = [];

    colAxis.forEach((colVal) => {
      const cylVal = useAddAxis ? 0 : colVal;
      const addVal = useAddAxis ? colVal : 0;
      sphAxis.forEach((sphVal) => {
        eyes.forEach((eye) => {
          const key = buildCellKey(sphVal, cylVal, addVal, eye);
          const entry = allocations[key];
          const qtyNum = parseFloat(entry?.qty);
          if (entry && Number.isFinite(qtyNum) && qtyNum > 0) {
            list.push({
              ...entry,
              key,
              pairKey: buildPairKey(sphVal, cylVal, addVal),
              eye,
              spherical: String(sphVal),
              cylindrical: String(cylVal),
              add: String(addVal),
              useAddAxis,
            });
          }
        });
      });
    });

    return list;
  }, [gridConfig, allocations]);

  const totalEnteredUnits = useMemo(
    () => allocatedRows.reduce((sum, r) => sum + (parseFloat(r.qty) || 0), 0),
    [allocatedRows]
  );

  const getTrayAvailableGap = useCallback((trayId, currentRowKey) => {
    if (!trayId) return 0;
    const occ = trayOccupancyData[parseInt(trayId, 10)];
    if (!occ) return 0;
    if (occ.capacity == null) return 999999;

    let allocatedElsewhere = 0;
    allocatedRows.forEach((row) => {
      if (row.key !== currentRowKey && String(row.tray_id) === String(trayId)) {
        allocatedElsewhere += parseFloat(row.qty) || 0;
      }
    });

    return Math.max(0, occ.availableQty - allocatedElsewhere);
  }, [trayOccupancyData, allocatedRows]);

  const handleGridQtyChange = (sph, colVal, eye, rawValue) => {
    const { useAddAxis } = gridConfig;
    const cylVal = useAddAxis ? 0 : colVal;
    const addVal = useAddAxis ? colVal : 0;
    const key = buildCellKey(sph, cylVal, addVal, eye);
    const pairKey = buildPairKey(sph, cylVal, addVal);

    setAllocations((prev) => {
      const existing = prev[key];
      const cleaned = rawValue === "" ? "" : rawValue;
      const num = parseFloat(cleaned);

      if (cleaned === "" || Number.isNaN(num) || num <= 0) {
        if (!existing) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      }

      return {
        ...prev,
        [key]: {
          key,
          pairKey,
          eye,
          spherical: String(sph),
          cylindrical: String(cylVal),
          add: String(addVal),
          location_id: existing?.location_id || "",
          tray_id: existing?.tray_id || "",
          costPrice: existing?.costPrice ?? costPrice,
          qty: String(cleaned),
        },
      };
    });
  };

  const handleRowLocationChange = async (rowKey, value) => {
    const locId = value ? String(value) : "";
    setAllocations((prev) => {
      const existing = prev[rowKey];
      if (!existing) return prev;
      return {
        ...prev,
        [rowKey]: {
          ...existing,
          location_id: locId,
          tray_id: "",
        },
      };
    });
    if (locId) await ensureLocationTraysLoaded(locId);
  };

  const handleRowFieldChange = (rowKey, field, value) => {
    setAllocations((prev) => {
      const existing = prev[rowKey];
      if (!existing) return prev;
      const nextEntry = { ...existing, [field]: value };
      if (field === "qty") {
        const num = parseFloat(value);
        if (value === "" || Number.isNaN(num) || num <= 0) {
          const next = { ...prev };
          delete next[rowKey];
          return next;
        }
      }
      if (field === "tray_id" && value && nextEntry.costPrice === "") {
        nextEntry.costPrice = costPrice;
      }
      return { ...prev, [rowKey]: nextEntry };
    });
  };

  const handleRemoveRow = (rowKey) => {
    setAllocations((prev) => {
      const next = { ...prev };
      delete next[rowKey];
      return next;
    });
  };

  const handleDefaultLocationChange = async (value) => {
    const locId = value ? String(value) : "";
    setDefaultLocationId(locId);
    setDefaultTrayId("");
    if (locId) await ensureLocationTraysLoaded(locId);
  };

  const handleApplyDefaultToUnassigned = () => {
    if (!defaultLocationId) {
      toast({ title: "Select Location", description: "Choose a default Location first.", variant: "destructive" });
      return;
    }
    let updatedCount = 0;
    setAllocations((prev) => {
      const next = { ...prev };
      allocatedRows.forEach((row) => {
        const current = next[row.key];
        if (!current || (current.location_id && current.tray_id)) return;
        const canApplyDefaultTray =
          Boolean(defaultTrayId) && (!current.location_id || current.location_id === defaultLocationId);
        next[row.key] = {
          ...current,
          location_id: current.location_id || defaultLocationId,
          tray_id: current.tray_id || (canApplyDefaultTray ? defaultTrayId : ""),
          costPrice: current.costPrice === "" ? costPrice : current.costPrice,
        };
        updatedCount += 1;
      });
      return next;
    });
    toast({
      title: updatedCount ? "Applied defaults" : "No unassigned rows",
      description: updatedCount
        ? `Updated ${updatedCount} spec row(s).`
        : "All entered spec rows already have a Location and Bin assigned.",
    });
  };

  /** Copy location / bin / price from each assigned R row to its unassigned L counterpart. */
  const handleCopyRightToLeft = () => {
    let copied = 0;
    const rightByPair = Object.fromEntries(
      allocatedRows.filter((r) => r.eye === "R").map((r) => [r.pairKey, r])
    );

    setAllocations((prev) => {
      const next = { ...prev };
      allocatedRows.forEach((row) => {
        if (row.eye !== "L" || row.tray_id) return;
        const right = rightByPair[row.pairKey];
        if (!right?.tray_id) return;
        next[row.key] = {
          ...next[row.key],
          location_id: right.location_id,
          tray_id: right.tray_id,
          costPrice: right.costPrice,
        };
        copied += 1;
      });
      return next;
    });

    toast({
      title: copied ? "Copied R to L" : "Nothing to copy",
      description: copied
        ? `${copied} L row(s) filled from R. Check bin capacity before saving.`
        : "Assign R rows first; L rows that already have a bin are left untouched.",
    });
  };

  const validateStep1 = () => {
    if (!lens_id) {
      toast({ title: "Error", description: "Please select a product", variant: "destructive" });
      return false;
    }
    if (sphFrom === "" || sphTo === "") {
      toast({ title: "Error", description: "Please specify both Spherical range limits", variant: "destructive" });
      return false;
    }
    if (isAddCategory && (addFrom === "" || addTo === "")) {
      toast({ title: "Error", description: "Please specify both Add range limits", variant: "destructive" });
      return false;
    }
    return true;
  };

  const validateStep2 = () => {
    if (allocatedRows.length === 0) {
      toast({
        title: "No quantities entered",
        description: "Enter at least one quantity in the power grid on the left.",
        variant: "destructive",
      });
      return false;
    }

    const trayAllocations = {};
    for (const row of allocatedRows) {
      const label = row.useAddAxis
        ? `Add ${fmtPower(row.add)} / Sph ${fmtPower(row.spherical)}${row.eye ? ` (${row.eye})` : ""}`
        : `Cyl ${fmtPower(row.cylindrical)} / Sph ${fmtPower(row.spherical)}${row.eye ? ` (${row.eye})` : ""}`;

      if (!row.location_id || !row.tray_id) {
        toast({
          title: "Location & Bin required",
          description: `Select both Location and Bin for ${label}.`,
          variant: "destructive",
        });
        return false;
      }

      const qty = parseFloat(row.qty);
      if (Number.isNaN(qty) || qty <= 0) {
        toast({ title: "Error", description: `Enter a valid quantity for ${label}.`, variant: "destructive" });
        return false;
      }

      const price = parseFloat(row.costPrice !== "" ? row.costPrice : costPrice);
      if (Number.isNaN(price) || price < 0) {
        toast({ title: "Error", description: `Enter a valid price for ${label}.`, variant: "destructive" });
        return false;
      }

      const tId = parseInt(row.tray_id, 10);
      trayAllocations[tId] = (trayAllocations[tId] || 0) + qty;
    }

    for (const [tIdStr, allocated] of Object.entries(trayAllocations)) {
      const tId = parseInt(tIdStr, 10);
      const occ = trayOccupancyData[tId];
      if (!occ?.capacity) {
        toast({
          title: "Bin capacity not set",
          description: `Set capacity for bin "${occ?.trayName || tId}" in Bin Master before inwarding.`,
          variant: "destructive",
        });
        return false;
      }
      if (allocated > occ.availableQty + 0.001) {
        toast({
          title: "Bin capacity exceeded",
          description: `Bin "${occ.trayName}" only has ${occ.availableQty} available, but this batch allocates ${allocated}.`,
          variant: "destructive",
        });
        return false;
      }
    }

    return true;
  };

  const handleNext = () => {
    if (step !== 1 || !validateStep1()) return;

    const sphAxis = generateRange(sphFrom, sphTo, 0);
    // Matches PO Bulk: Bifocal/Progressive use ADD columns; Single Vision/other use CYL columns.
    const useAddAxis = isAddCategory;
    const colAxis = useAddAxis
      ? generateRange(addFrom, addTo, 0)
      : generateRange(cylFrom, cylTo, 0);

    setGridConfig({
      sphAxis,
      colAxis,
      useAddAxis,
      isProgressive,
    });
    setShowSubmitWarnings(false);
    setStep(2);
  };

  const handleBack = () => {
    if (step > 1) setStep(step - 1);
  };

  const handleSubmit = async () => {
    setShowSubmitWarnings(true);
    if (!validateStep2()) return;

    const rows = allocatedRows.map((row) => ({
      spherical: row.spherical,
      cylindrical: row.cylindrical,
      add: row.add === "0" ? null : row.add,
      eye: row.eye || null,
      splits: [
        {
          location_id: parseInt(row.location_id, 10),
          tray_id: parseInt(row.tray_id, 10),
          qty: parseFloat(row.qty),
          costPrice: row.costPrice !== "" ? parseFloat(row.costPrice) : parseFloat(costPrice) || 0,
        },
      ],
    }));

    try {
      setIsSaving(true);
      const res = await bulkInwardFromGrid({
        lens_id: parseInt(lens_id, 10),
        coating_id: coating_id ? parseInt(coating_id, 10) : null,
        costPrice: parseFloat(costPrice) || 0,
        defaultDia: "70",
        godownType: godownType || undefined,
        rows,
      });
      if (res.success) {
        toast({
          title: "Stock initialized",
          description: `${res.data.createdCount} item(s) · ${res.data.totalQuantity} units added`,
        });
        onSuccess?.();
        onClose();
      } else {
        throw new Error(res.message || "Failed to create stock");
      }
    } catch (error) {
      toast({ title: "Error", description: error.message || "Failed to create inventory items", variant: "destructive" });
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen) return null;

  const colLabel = gridConfig.useAddAxis ? "ADD" : "CYL";

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-3 sm:p-4">
      <Card
        className={`w-full max-h-[92vh] flex flex-col overflow-hidden ${
          step === 2 ? "max-w-[96vw] xl:max-w-[1440px]" : "max-w-4xl"
        }`}
      >
        <CardHeader className="flex flex-row items-center justify-between space-y-0 p-4 sm:p-5 border-b flex-shrink-0">
          <div>
            <CardTitle>
              Initialize Stock (Grid)
              {godownType ? ` · ${godownType === "RX" ? "Rx" : "Stock"} Godown` : ""}
            </CardTitle>
            <p className="text-xs text-muted-foreground mt-1">
              Step {step} of 2 ·{" "}
              {step === 1
                ? `${godownType || "All"} lens products only → Configure product & power ranges`
                : "Enter quantities in the grid, then assign Location & Bin on the right"}
            </p>
          </div>
          <Button variant="ghost" size="sm" onClick={onClose} className="h-8 w-8 p-0" disabled={isSaving}>
            <X className="h-4 w-4" />
          </Button>
        </CardHeader>

        <CardContent className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 min-h-0">
          <div className="flex gap-2">
            {[1, 2].map((s) => (
              <div key={s} className={`flex-1 h-2 rounded-full ${s <= step ? "bg-primary" : "bg-gray-300"}`} />
            ))}
          </div>

          {step === 1 && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormSelect
                  label="Product"
                  name="product"
                  value={lens_id || null}
                  onChange={(v) => {
                    const nextId = v ? String(v) : "";
                    const nextProduct = lensProducts.find((p) => String(p.id) === nextId);
                    const nextUsesAdd = isProgressiveProduct(nextProduct) || isBifocalProduct(nextProduct);
                    setLensId(nextId);
                    setAllocations({});
                    if (nextUsesAdd) {
                      setCylFrom("0");
                      setCylTo("0");
                    } else {
                      setAddFrom("");
                      setAddTo("");
                    }
                  }}
                  options={lensProducts.map((p) => ({ value: p.id, label: p.label || p.lens_name }))}
                  placeholder="Choose product..."
                  isSearchable
                  isLoading={isLoading}
                  required
                />

                <FormSelect
                  label="Coating"
                  name="coating"
                  value={coating_id || null}
                  onChange={(v) => { setCoatingId(v ? String(v) : ""); }}
                  options={coatings.map((c) => ({ value: c.id, label: c.name || c.label }))}
                  placeholder="Choose coating..."
                  isSearchable
                  isClearable
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormInput
                  label="Global Cost Price (per unit)"
                  name="costPrice"
                  type="number"
                  step="0.01"
                  min="0"
                  value={costPrice}
                  onChange={(e) => setCostPrice(e.target.value)}
                  clearZeroOnFocus
                />
              </div>

              {isProgressive && (
                <Alert>
                  <AlertDescription className="text-xs">
                    Progressive lens: next step loads an <span className="font-semibold">SPH × ADD</span> grid with separate{" "}
                    <span className="font-semibold">R</span> and <span className="font-semibold">L</span> columns.
                  </AlertDescription>
                </Alert>
              )}

              <Card className="border border-muted p-4">
                <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm font-semibold">Power Ranges (0.25 steps)</h3>
                    {selectedProduct && (
                      <Badge variant="outline" className="text-[11px] font-medium">
                        {selectedCategoryName || "Lens"} · {isAddCategory ? (isProgressive ? "SPH × ADD (R / L)" : "SPH × ADD") : "SPH × CYL"}
                      </Badge>
                    )}
                  </div>
                  <span className="text-[11px] text-muted-foreground">
                    Supports positive or negative ranges in either direction (e.g. 0 to -2.00)
                  </span>
                </div>

                {!selectedProduct ? (
                  <p className="text-xs text-muted-foreground py-2">
                    Select a product above to configure power ranges for its category.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {!isAddCategory ? (
                      <div className="space-y-2 md:border-r md:pr-4">
                        <label className="text-xs font-semibold text-muted-foreground">Cylinder</label>
                        <div className="flex gap-2">
                          <input
                            type="number"
                            step="0.25"
                            placeholder="From"
                            value={cylFrom}
                            onChange={(e) => setCylFrom(e.target.value)}
                            className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                          />
                          <input
                            type="number"
                            step="0.25"
                            placeholder="To"
                            value={cylTo}
                            onChange={(e) => setCylTo(e.target.value)}
                            className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2 md:border-r md:pr-4">
                        <label className="text-xs font-semibold text-muted-foreground">
                          Add <span className="text-red-500">*</span>
                        </label>
                        <div className="flex gap-2">
                          <input
                            type="number"
                            step="0.25"
                            placeholder="e.g. 0.75"
                            value={addFrom}
                            onChange={(e) => setAddFrom(e.target.value)}
                            className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                          />
                          <input
                            type="number"
                            step="0.25"
                            placeholder="e.g. 3.00"
                            value={addTo}
                            onChange={(e) => setAddTo(e.target.value)}
                            className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                          />
                        </div>
                      </div>
                    )}

                    <div className="space-y-2">
                      <label className="text-xs font-semibold text-muted-foreground">
                        Spherical <span className="text-red-500">*</span>
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="number"
                          step="0.25"
                          placeholder="From"
                          value={sphFrom}
                          onChange={(e) => setSphFrom(e.target.value)}
                          className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                        />
                        <input
                          type="number"
                          step="0.25"
                          placeholder="To"
                          value={sphTo}
                          onChange={(e) => setSphTo(e.target.value)}
                          className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </Card>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-3">
              {/* Summary Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/30 px-3 py-2 text-xs">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span>
                    Product: <span className="font-semibold text-foreground">{selectedProduct?.label || selectedProduct?.lens_name}</span>
                  </span>
                  <span>
                    Coating: <span className="font-semibold text-primary">{selectedCoatingName || "No Coating"}</span>
                  </span>
                  <span>
                    Grid: <span className="font-semibold">{gridConfig.sphAxis.length} SPH × {gridConfig.colAxis.length} {colLabel}</span>
                    {gridConfig.isProgressive ? " (R / L)" : ""}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="secondary" className="text-xs">
                    {allocatedRows.length} spec{allocatedRows.length !== 1 ? "s" : ""} · {totalEnteredUnits} units
                  </Badge>
                  {allocatedRows.length > 0 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="h-7 text-xs text-muted-foreground"
                      onClick={() => setAllocations({})}
                      disabled={isSaving}
                    >
                      Clear Qty
                    </Button>
                  )}
                </div>
              </div>

              {/* Design 1 Side-by-Side: Left 2D Qty Grid | Right Location & Bin Allocation */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
                {/* LEFT: PO Bulk-Style 2D Matrix Grid (SPH rows × CYL/ADD cols) */}
                <Card className="xl:col-span-5 overflow-hidden">
                  <CardHeader className="px-3 py-2.5 border-b bg-muted/20">
                    <CardTitle className="text-xs font-semibold flex items-center justify-between">
                      <span>Power Quantity Grid (SPH × {colLabel})</span>
                      <span className="text-[11px] font-normal text-muted-foreground">Type Qty in cells</span>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="p-2">
                    <div className="border rounded-md overflow-auto max-h-[54vh]">
                      <table className="border-collapse min-w-max w-full">
                        <thead className="sticky top-0 z-20 bg-slate-100 dark:bg-slate-800">
                          <tr>
                            <th
                              rowSpan={gridConfig.isProgressive ? 3 : 2}
                              className="w-16 bg-slate-100 dark:bg-slate-800 border-b border-r p-1.5 text-[11px] font-semibold text-center sticky left-0 z-30"
                            >
                              SPH \ {colLabel}
                            </th>
                            <th
                              colSpan={gridConfig.colAxis.length * (gridConfig.isProgressive ? 2 : 1)}
                              className="bg-slate-100 dark:bg-slate-800 border-b px-2 py-1 text-xs font-semibold text-center text-primary"
                            >
                              {colLabel}
                            </th>
                          </tr>
                          <tr>
                            {gridConfig.colAxis.map((col) =>
                              gridConfig.isProgressive ? (
                                <th
                                  key={col}
                                  colSpan={2}
                                  className="bg-slate-100 dark:bg-slate-800 border-b border-r px-1.5 py-1.5 text-xs font-semibold text-center"
                                >
                                  {fmtPower(col)}
                                </th>
                              ) : (
                                <th
                                  key={col}
                                  className="bg-slate-100 dark:bg-slate-800 border-b border-r px-1.5 py-1.5 text-xs font-semibold text-center min-w-[54px]"
                                >
                                  {fmtPower(col)}
                                </th>
                              )
                            )}
                          </tr>
                          {gridConfig.isProgressive && (
                            <tr>
                              {gridConfig.colAxis.map((col) => (
                                <Fragment key={`rl-${col}`}>
                                  <th className="bg-slate-50 dark:bg-slate-900 border-b border-r p-1 text-[11px] font-medium text-center min-w-[44px]">
                                    R
                                  </th>
                                  <th className="bg-slate-50 dark:bg-slate-900 border-b border-r p-1 text-[11px] font-medium text-center min-w-[44px]">
                                    L
                                  </th>
                                </Fragment>
                              ))}
                            </tr>
                          )}
                        </thead>
                        <tbody>
                          {gridConfig.sphAxis.map((sph) => (
                            <tr key={sph}>
                              <td className="bg-slate-100 dark:bg-slate-800 border-r border-b px-2 py-1 text-xs font-mono font-semibold text-center sticky left-0 z-10">
                                {fmtPower(sph)}
                              </td>
                              {gridConfig.colAxis.map((col) => {
                                const eyes = gridConfig.isProgressive ? ["R", "L"] : [null];
                                return (
                                  <Fragment key={`${sph}-${col}`}>
                                    {eyes.map((eye) => {
                                      const cylVal = gridConfig.useAddAxis ? 0 : col;
                                      const addVal = gridConfig.useAddAxis ? col : 0;
                                      const cellKey = buildCellKey(sph, cylVal, addVal, eye);
                                      const val = allocations[cellKey]?.qty || "";
                                      const hasVal = parseFloat(val) > 0;
                                      const isActive = selectedCellKey === cellKey;
                                      return (
                                        <td
                                          key={eye || "single"}
                                          className={`border-r border-b p-0 text-center ${
                                            isActive
                                              ? "bg-blue-100/70"
                                              : hasVal
                                                ? "bg-primary/10"
                                                : "hover:bg-muted/30"
                                          }`}
                                        >
                                          <input
                                            type="number"
                                            min="0"
                                            step="1"
                                            value={val}
                                            placeholder="0"
                                            disabled={isSaving}
                                            onFocus={() => setSelectedCellKey(cellKey)}
                                            onBlur={() => setSelectedCellKey(null)}
                                            onChange={(e) => handleGridQtyChange(sph, col, eye, e.target.value)}
                                            className="w-full h-8 text-xs text-center border-0 bg-transparent focus:outline-none focus:ring-1 focus:ring-primary px-1 font-medium placeholder:text-muted-foreground/35"
                                          />
                                        </td>
                                      );
                                    })}
                                  </Fragment>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </CardContent>
                </Card>

                {/* RIGHT: Entered Specs Ordered Cyl -> Sph -> Add -> Eye + Location & Bin Dropdowns */}
                <Card className="xl:col-span-7 overflow-hidden">
                  <CardHeader className="px-3 py-2.5 border-b bg-muted/20 space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <CardTitle className="text-xs font-semibold flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 text-primary" />
                        Location & Bin Allocation ({allocatedRows.length})
                      </CardTitle>
                      {gridConfig.isProgressive && allocatedRows.length > 0 && (
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          className="h-7 text-xs"
                          onClick={handleCopyRightToLeft}
                          disabled={isSaving}
                        >
                          Copy R → L
                        </Button>
                      )}
                    </div>

                    {/* Default Location & Bin helper */}
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center pt-1">
                      <div className="sm:col-span-4">
                        <FormSelect
                          name="default_location"
                          value={defaultLocationId || null}
                          onChange={handleDefaultLocationChange}
                          options={locationOptions}
                          placeholder="Default Location..."
                          isClearable
                        />
                      </div>
                      <div className="sm:col-span-4">
                        <FormSelect
                          name="default_tray"
                          value={defaultTrayId || null}
                          onChange={(v) => setDefaultTrayId(v ? String(v) : "")}
                          options={getTrayOptionsForLocation(defaultLocationId)}
                          placeholder="Default Bin..."
                          disabled={!defaultLocationId}
                          isClearable
                        />
                      </div>
                      <div className="sm:col-span-4">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          className="w-full h-8 text-xs"
                          onClick={handleApplyDefaultToUnassigned}
                          disabled={!defaultLocationId || allocatedRows.length === 0 || isSaving}
                        >
                          Apply to Unassigned
                        </Button>
                      </div>
                    </div>
                  </CardHeader>

                  <CardContent className="p-0">
                    {allocatedRows.length === 0 ? (
                      <div className="py-12 px-4 text-center text-xs text-muted-foreground">
                        Enter quantities in the power grid on the left. Each entered spec will appear here ordered by{" "}
                        <span className="font-semibold text-foreground">{colLabel} → Sph</span> to select its Location and Bin.
                      </div>
                    ) : (
                      <div className="max-h-[50vh] overflow-y-auto">
                        <table className="w-full text-xs text-left border-collapse">
                          <thead className="text-[11px] text-foreground uppercase bg-muted sticky top-0 z-10">
                            <tr>
                              <th className="px-3 py-2 min-w-[150px]">{colLabel} / Sph Spec</th>
                              <th className="px-2 py-2 w-16 text-center">Qty</th>
                              <th className="px-2 py-2 min-w-[140px]">Location</th>
                              <th className="px-2 py-2 min-w-[155px]">Bin</th>
                              <th className="px-2 py-2 w-24">Price</th>
                              <th className="px-2 py-2 w-8"></th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border">
                            {allocatedRows.map((row) => {
                              const hasLocationSelected = !!row.location_id;
                              const hasTraySelected = !!row.tray_id;
                              const availableGap = getTrayAvailableGap(row.tray_id, row.key);
                              const qtyNum = parseFloat(row.qty) || 0;
                              const exceedsGap = hasTraySelected && qtyNum > availableGap + 0.001;
                              const missingAlloc = showSubmitWarnings && (!hasLocationSelected || !hasTraySelected);

                              return (
                                <tr
                                  key={row.key}
                                  className={`align-top ${
                                    missingAlloc || exceedsGap
                                      ? "bg-destructive/5"
                                      : "hover:bg-muted/40"
                                  }`}
                                >
                                  <td className="px-3 py-2 font-mono">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      {row.useAddAxis ? (
                                        <span className="px-1.5 py-0.5 rounded bg-muted font-semibold text-foreground">
                                          Add {fmtPower(row.add)}
                                        </span>
                                      ) : (
                                        <span className="px-1.5 py-0.5 rounded bg-muted font-semibold text-foreground">
                                          Cyl {fmtPower(row.cylindrical)}
                                        </span>
                                      )}
                                      <span className="text-foreground font-medium">
                                        Sph {fmtPower(row.spherical)}
                                      </span>
                                      {!row.useAddAxis && row.add !== "0" && (
                                        <span className="text-muted-foreground">Add {fmtPower(row.add)}</span>
                                      )}
                                      {row.eye && (
                                        <Badge variant="outline" className="text-[10px] h-4 px-1">
                                          {row.eye}
                                        </Badge>
                                      )}
                                    </div>
                                    {missingAlloc && (
                                      <div className="text-[10px] text-destructive font-sans mt-1">
                                        Select Location & Bin
                                      </div>
                                    )}
                                  </td>

                                  <td className="px-2 py-1.5">
                                    <input
                                      type="number"
                                      min="1"
                                      step="1"
                                      value={row.qty}
                                      disabled={isSaving}
                                      onChange={(e) => handleRowFieldChange(row.key, "qty", e.target.value)}
                                      className="flex h-8 w-full rounded-md border border-input bg-background px-1.5 py-1 text-xs text-center font-semibold focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                    />
                                  </td>

                                  <td className="px-2 py-1.5">
                                    <FormSelect
                                      name={`location_${row.key}`}
                                      value={row.location_id || null}
                                      onChange={(v) => handleRowLocationChange(row.key, v)}
                                      options={locationOptions}
                                      placeholder="Location..."
                                      isClearable
                                    />
                                  </td>

                                  <td className="px-2 py-1.5">
                                    <FormSelect
                                      name={`tray_${row.key}`}
                                      value={row.tray_id || null}
                                      onChange={(v) => handleRowFieldChange(row.key, "tray_id", v ? String(v) : "")}
                                      options={getTrayOptionsForLocation(row.location_id)}
                                      placeholder="Bin..."
                                      disabled={!hasLocationSelected}
                                      isClearable
                                    />
                                    {hasTraySelected && (
                                      <div
                                        className={`text-[10px] mt-0.5 font-medium ${
                                          exceedsGap ? "text-destructive" : "text-muted-foreground"
                                        }`}
                                      >
                                        Gap: {availableGap}{exceedsGap ? ` (need ${qtyNum})` : ""}
                                      </div>
                                    )}
                                  </td>

                                  <td className="px-2 py-1.5">
                                    <input
                                      type="number"
                                      min="0"
                                      step="0.01"
                                      value={row.costPrice}
                                      disabled={isSaving}
                                      onChange={(e) => handleRowFieldChange(row.key, "costPrice", e.target.value)}
                                      className="flex h-8 w-full rounded-md border border-input bg-background px-2 py-1 text-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                      placeholder={`${costPrice || 0}`}
                                    />
                                  </td>

                                  <td className="px-1 py-1.5">
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon"
                                      className="h-8 w-7 text-muted-foreground hover:text-destructive"
                                      onClick={() => handleRemoveRow(row.key)}
                                      disabled={isSaving}
                                      title="Remove spec"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </Button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>
            </div>
          )}
        </CardContent>

        <div className="flex gap-2 justify-end p-4 border-t bg-background flex-shrink-0">
          <Button type="button" variant="outline" onClick={onClose} disabled={isSaving}>
            Cancel
          </Button>
          {step > 1 && (
            <Button type="button" variant="outline" onClick={handleBack} disabled={isSaving} className="gap-1">
              <ChevronLeft className="h-4 w-4" /> Back
            </Button>
          )}
          {step < 2 ? (
            <Button onClick={handleNext} disabled={isSaving} className="gap-1">
              Next <ChevronRight className="h-4 w-4" />
            </Button>
          ) : (
            <Button onClick={handleSubmit} disabled={isSaving || allocatedRows.length === 0}>
              {isSaving ? "Saving..." : "Create Stock Items"}
            </Button>
          )}
        </div>
      </Card>
    </div>
  );
}

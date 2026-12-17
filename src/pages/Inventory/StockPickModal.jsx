import { useEffect, useState, useMemo, useCallback } from "react";
import { Package, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  RESPONSIVE_PANE_DIALOG_CLASS,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { FormSelect } from "@/components/ui/form-select";
import { useToast } from "@/hooks/use-toast";
import { getMatchingInventoryFIFO, getAlternateMatchingInventory } from "@/services/saleOrder";
import { getLocationTrayDropdown } from "@/services/locationTray";
import {
  computeInitialEyePicks,
  selectEyePick,
  isHeldByOtherEye,
} from "./stockPickHelpers.js";
import LinkedPoBadges from "./LinkedPoBadges";

/**
 * Standalone "Inventory Stock Pick (FIFO Allocation)" modal.
 *
 * Props:
 *  - saleOrderId: number
 *  - requiredEyes: { rightEye: boolean, leftEye: boolean }
 *  - issueReadiness: optional { right: { needsIssue, alreadyHasLens, ... }, left: {...} }
 *  - isAlternate: boolean
 *  - onConfirm({ itemIds, rightItemId, leftItemId, locationTrayId }): called with selected picks
 *  - onCancel(): dismissed without confirming
 */
export default function StockPickModal({
  saleOrderId,
  requiredEyes = {},
  issueReadiness = null,
  isAlternate = false,
  isPartialReserve = false,
  onConfirm,
  onCancel,
}) {
  const { toast } = useToast();
  const [isLoading, setIsLoading] = useState(true);
  const [isConfirming, setIsConfirming] = useState(false);
  const [saleOrder, setSaleOrder] = useState(null);
  const [fifoMatches, setFifoMatches] = useState({ rightEyeMatches: [], leftEyeMatches: [] });
  const [selectedFifoItems, setSelectedFifoItems] = useState({});
  const [locationTrayId, setLocationTrayId] = useState(null);
  const [locationTrays, setLocationTrays] = useState([]);
  const [allLocationTrays, setAllLocationTrays] = useState([]);

  const soWantsRight = Boolean(requiredEyes.rightEye);
  const soWantsLeft = Boolean(requiredEyes.leftEye);

  const needsRight =
    soWantsRight &&
    (issueReadiness?.right?.needsIssue !== undefined
      ? Boolean(issueReadiness.right.needsIssue)
      : true);
  const needsLeft =
    soWantsLeft &&
    (issueReadiness?.left?.needsIssue !== undefined
      ? Boolean(issueReadiness.left.needsIssue)
      : true);
  const alreadyRight = soWantsRight && !needsRight;
  const alreadyLeft = soWantsLeft && !needsLeft;

  useEffect(() => {
    let isMounted = true;
    const load = async () => {
      try {
        setIsLoading(true);
        const response = isAlternate
          ? await getAlternateMatchingInventory(saleOrderId)
          : await getMatchingInventoryFIFO(saleOrderId);
        if (!isMounted) return;
        if (response.success) {
          const matches = response.data || {};
          setSaleOrder(matches.saleOrder || null);

          const rightMatches = matches.rightEyeMatches || [];
          const leftMatches = matches.leftEyeMatches || [];
          setFifoMatches({ rightEyeMatches: rightMatches, leftEyeMatches: leftMatches });

          setSelectedFifoItems(
            computeInitialEyePicks({
              needsRight,
              needsLeft,
              rightMatches,
              leftMatches,
            })
          );
        }
      } catch (error) {
        toast({
          title: "Error finding matching stock",
          description: error.message || "Failed to search inventory on FIFO basis.",
          variant: "destructive",
        });
      } finally {
        if (isMounted) setIsLoading(false);
      }
    };
    if (saleOrderId) load();
    return () => {
      isMounted = false;
    };
  }, [saleOrderId, needsRight, needsLeft, isAlternate, toast]);

  const findMatchById = useCallback(
    (id) => {
      if (!id) return null;
      return (
        fifoMatches.rightEyeMatches.find((m) => m.id === id) ||
        fifoMatches.leftEyeMatches.find((m) => m.id === id) ||
        null
      );
    },
    [fifoMatches]
  );

  const selectedStockLocationIds = useMemo(() => {
    const ids = new Set();
    if (needsRight && selectedFifoItems.rightEyeItemId) {
      const locId = findMatchById(selectedFifoItems.rightEyeItemId)?.location?.id;
      if (locId != null) ids.add(locId);
    }
    if (needsLeft && selectedFifoItems.leftEyeItemId) {
      const locId = findMatchById(selectedFifoItems.leftEyeItemId)?.location?.id;
      if (locId != null) ids.add(locId);
    }
    return ids;
  }, [
    needsRight,
    needsLeft,
    selectedFifoItems.rightEyeItemId,
    selectedFifoItems.leftEyeItemId,
    findMatchById,
  ]);

  useEffect(() => {
    let isMounted = true;
    const loadTrays = async () => {
      try {
        const response = await getLocationTrayDropdown(null);
        if (!isMounted) return;
        if (response.success) {
          setAllLocationTrays(response.data || []);
        }
      } catch (error) {
        console.error("Error loading trays:", error);
        if (isMounted) setAllLocationTrays([]);
      }
    };
    if (isPartialReserve) return;
    loadTrays();
    return () => {
      isMounted = false;
    };
  }, [isPartialReserve]);

  useEffect(() => {
    if (isPartialReserve) return;
    let isMounted = true;
    const filterTraysForSelection = async () => {
      if (selectedStockLocationIds.size === 0) {
        setLocationTrays(allLocationTrays);
        return;
      }
      try {
        const locationIds = [...selectedStockLocationIds];
        const responses = await Promise.all(
          locationIds.map((location_id) => getLocationTrayDropdown(location_id))
        );
        if (!isMounted) return;
        const merged = [];
        const seen = new Set();
        for (const res of responses) {
          if (!res.success) continue;
          for (const tray of res.data || []) {
            const key = tray.value ?? tray.id ?? tray.label;
            if (seen.has(key)) continue;
            seen.add(key);
            merged.push(tray);
          }
        }
        setLocationTrays(merged.length > 0 ? merged : allLocationTrays);
      } catch (error) {
        console.error("Error loading location trays:", error);
        if (isMounted) setLocationTrays(allLocationTrays);
      }
    };
    if (allLocationTrays.length > 0 || selectedStockLocationIds.size > 0) {
      filterTraysForSelection();
    }
    return () => {
      isMounted = false;
    };
  }, [allLocationTrays, selectedStockLocationIds, isPartialReserve]);

  useEffect(() => {
    if (!locationTrayId) return;
    const stillValid = locationTrays.some(
      (t) => String(t.value ?? t.id) === String(locationTrayId)
    );
    if (!stillValid) setLocationTrayId(null);
  }, [locationTrays, locationTrayId]);

  const handleConfirm = async () => {
    if (!isPartialReserve && !locationTrayId) {
      toast({
        title: "Tray required",
        description: "Select a destination Tray before issuing to Pre-QC.",
        variant: "destructive",
      });
      return;
    }

    const rightItemId = needsRight ? selectedFifoItems.rightEyeItemId || null : null;
    const leftItemId = needsLeft ? selectedFifoItems.leftEyeItemId || null : null;
    if (isPartialReserve && !rightItemId && !leftItemId) {
      toast({
        title: "Select available stock",
        description: "Select stock for at least one available eye to reserve.",
        variant: "destructive",
      });
      return;
    }
    const itemIds = [];
    if (rightItemId) itemIds.push(rightItemId);
    if (leftItemId) itemIds.push(leftItemId);

    if (
      needsRight &&
      needsLeft &&
      rightItemId &&
      leftItemId &&
      rightItemId === leftItemId
    ) {
      const match =
        fifoMatches.rightEyeMatches.find((m) => m.id === rightItemId) ||
        fifoMatches.leftEyeMatches.find((m) => m.id === rightItemId);
      const available = Number(match?.quantity) || 0;
      if (available < 2) {
        toast({
          title: "Select different stock for each eye",
          description:
            "The selected line only has 1 unit. Pick a separate RE and LE stock row (or a line with qty ≥ 2).",
          variant: "destructive",
        });
        return;
      }
    }

    try {
      setIsConfirming(true);
      await onConfirm?.({ itemIds, rightItemId, leftItemId, locationTrayId });
    } finally {
      setIsConfirming(false);
    }
  };

  const renderAlreadyHas = (label, badgeColor, readiness) => (
    <div className="space-y-2 bg-emerald-50/60 p-4 rounded-xl border border-emerald-100">
      <div className="flex justify-between items-center flex-wrap gap-2">
        <h3 className="font-semibold text-sm text-slate-800 flex items-center gap-2">
          <Badge className={`${badgeColor} hover:${badgeColor} border`}>{label[0]}</Badge>
          {label} Eye
        </h3>
        <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 hover:bg-emerald-100">
          Already has lens
        </Badge>
      </div>
      <p className="text-sm text-emerald-900">
        This eye stays reserved on the SO
        {readiness?.serialNo
          ? ` (serial ${readiness.serialNo})`
          : readiness?.reservedItemId
            ? ` (item #${readiness.reservedItemId})`
            : ""}
        . No pick required.
      </p>
    </div>
  );

  const handleSelectEye = (eyeKey) => (itemId) =>
    setSelectedFifoItems((prev) =>
      selectEyePick(prev, {
        eyeKey,
        itemId,
        rightMatches: fifoMatches.rightEyeMatches,
        leftMatches: fifoMatches.leftEyeMatches,
        isPartialReserve,
      })
    );

  const renderMatchStatusBadges = (item, idx, otherSelectedId, otherLabel) => (
    <>
      {idx === 0 && !item.isReceipt && (
        <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100 border border-amber-200 text-[10px] py-0 px-1.5 uppercase font-bold">
          Oldest / FIFO
        </Badge>
      )}
      {isHeldByOtherEye(item, otherSelectedId) && (
        <Badge className="bg-slate-100 text-slate-700 hover:bg-slate-100 border border-slate-300 text-[10px] py-0 px-1.5 font-medium">
          Held by {otherLabel} Eye — select to swap
        </Badge>
      )}
      {item.isReceipt && (
        <Badge className="bg-purple-100 text-purple-800 hover:bg-purple-100 border border-purple-200 text-[10px] py-0 px-1.5 uppercase font-bold">
          Inward Queue
        </Badge>
      )}
      {item.isReused && (
        <Badge className="bg-violet-100 text-violet-800 hover:bg-violet-100 border border-violet-200 text-[10px] py-0 px-1.5 uppercase font-bold">
          REUSED
        </Badge>
      )}
    </>
  );

  const renderSourceBadge = (item) =>
    item.sourceType === "RX" ? (
      <Badge className="bg-green-100 text-green-800 hover:bg-green-100 border border-green-200 text-[10px] py-0 px-1.5 font-bold uppercase">
        RX {item.poNumber ? `(${item.poNumber})` : ""}
      </Badge>
    ) : (
      <Badge className="bg-blue-100 text-blue-800 hover:bg-blue-100 border border-blue-200 text-[10px] py-0 px-1.5 font-bold uppercase">
        Stock {item.poNumber ? `(${item.poNumber})` : ""}
      </Badge>
    );

  const formatMatchDate = (inwardDate) =>
    inwardDate
      ? new Date(inwardDate).toLocaleDateString("en-IN", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        })
      : "—";

  const renderTrayPicker = (eyeKey, item, containerClassName = "min-w-[160px]") => (
    <FormSelect
      name={`locationTrayId-${eyeKey}-${item.id}`}
      options={locationTrays}
      value={locationTrayId}
      onChange={(value) => setLocationTrayId(value)}
      placeholder="Select tray *"
      isSearchable={true}
      isClearable={false}
      menuPlacement="auto"
      menuShouldScrollIntoView={false}
      menuPortalTarget={typeof document !== "undefined" ? document.body : null}
      containerClassName={containerClassName}
    />
  );

  const renderEyeSection = (
    label,
    badgeColor,
    matches,
    eyeKey,
    selectedId,
    otherSelectedId,
    otherLabel,
    onSelect
  ) => {
    const allHeldByOther =
      isPartialReserve &&
      !selectedId &&
      matches.length > 0 &&
      matches.every((m) => isHeldByOtherEye(m, otherSelectedId));

    return (
    <div className="space-y-3 bg-slate-50/50 p-3 sm:p-4 rounded-xl border border-slate-100">
      <div className="flex justify-between items-center flex-wrap gap-2">
        <h3 className="font-semibold text-sm text-slate-800 flex items-center gap-2">
          <Badge className={`${badgeColor} hover:${badgeColor} border`}>{label[0]}</Badge>
          {label} Eye
        </h3>
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <Badge variant="outline" className="border-amber-200 text-amber-800 bg-amber-50">
            {matches.length === 0 && isPartialReserve
              ? "Short eye"
              : allHeldByOther
                ? `1 pc held by ${otherLabel} (click row to swap)`
                : isPartialReserve
                  ? selectedId
                    ? "Reserve eye"
                    : "Optional / not selected"
                  : "Issue stock"}
          </Badge>
          {matches.length === 0 ? (
            <Badge variant="destructive">
              {isPartialReserve ? "Short Eye (Will Remain Open)" : "No Stock Available"}
            </Badge>
          ) : isAlternate ? (
            matches.some((m) => m.isExactMatch) ? (
              <Badge className="bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-50">
                Exact Match Available ({matches.length})
              </Badge>
            ) : (
              <Badge className="bg-violet-50 text-violet-700 border border-violet-200 hover:bg-violet-50">
                Alternate Stock ({matches.length})
              </Badge>
            )
          ) : (
            <Badge
              variant="secondary"
              className="bg-emerald-50 text-emerald-700 border-emerald-100 hover:bg-emerald-50"
            >
              {matches.length} matching item(s) found
            </Badge>
          )}
        </div>
      </div>

      {matches.length === 0 ? (
        <div
          className={`text-center py-6 px-3 text-sm rounded-lg border border-dashed ${
            isPartialReserve
              ? "text-amber-800 bg-amber-50/50 border-amber-200"
              : "text-red-500 bg-red-50/50 border-red-100"
          }`}
        >
          {isPartialReserve
            ? `No exact stock available for ${label} Eye. You can Raise PO or pick Alternate for this eye after reserving.`
            : `No matching items found in inventory or inward queue for ${label} Eye specifications.`}
        </div>
      ) : (
        <>
          {/* Mobile (< md) touch-friendly Eye Pick cards */}
          <div className="space-y-2 md:hidden">
            {matches.map((item, idx) => {
              const isSelected = selectedId === item.id;
              return (
                <div
                  key={item.id}
                  onClick={() => onSelect(item.id)}
                  className={`rounded-lg border p-3 bg-white shadow-sm space-y-2 cursor-pointer transition-colors ${
                    isSelected
                      ? item.isReceipt
                        ? "border-purple-400 bg-purple-50/40 ring-1 ring-purple-200"
                        : "border-blue-400 bg-blue-50/40 ring-1 ring-blue-200"
                      : item.isReceipt
                        ? "border-purple-200/70 bg-purple-50/10"
                        : "hover:bg-slate-50/60"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <input
                        type="radio"
                        name={`${eyeKey}ItemMobile`}
                        checked={isSelected}
                        onChange={() => onSelect(item.id)}
                        onClick={(e) => e.stopPropagation()}
                        className="mt-0.5 h-4 w-4 shrink-0 text-blue-600 border-slate-300 focus:ring-blue-500"
                      />
                      <div className="min-w-0 space-y-1">
                        {isAlternate && (
                          <div>
                            <div className="flex flex-wrap items-center gap-1">
                              <span className="text-xs font-semibold text-slate-900">
                                {item.lensProduct?.brand?.name || "—"}
                              </span>
                              {item.isExactMatch ? (
                                <Badge className="bg-emerald-100 text-emerald-800 border border-emerald-200 text-[10px] py-0 px-1.5 uppercase font-bold">
                                  Exact Match
                                </Badge>
                              ) : (
                                <Badge className="bg-violet-100 text-violet-800 border border-violet-200 text-[10px] py-0 px-1.5 uppercase font-bold">
                                  Alternate
                                </Badge>
                              )}
                            </div>
                            <div className="text-xs text-slate-700 font-medium">
                              {item.lensProduct?.lens_name || "—"}
                              {item.coating?.name ? ` · ${item.coating.name}` : " · No Coating"}
                            </div>
                          </div>
                        )}
                        <div className="flex flex-wrap items-center gap-1">
                          {renderMatchStatusBadges(item, idx, otherSelectedId, otherLabel)}
                          <span className="text-xs text-slate-700 font-medium">
                            {formatMatchDate(item.inwardDate)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      <div className="text-[10px] uppercase text-muted-foreground">Avail Qty</div>
                      <div className="text-sm font-bold text-slate-900">{item.quantity}</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs pt-1 border-t border-slate-100">
                    <div>
                      <span className="text-muted-foreground block text-[10px] uppercase">Source</span>
                      <div className="mt-0.5">{renderSourceBadge(item)}</div>
                    </div>
                    <div>
                      <span className="text-muted-foreground block text-[10px] uppercase">Location</span>
                      <span className="font-medium text-slate-700">
                        {item.isReceipt ? (
                          <span className="text-purple-600 font-semibold">Inward Queue</span>
                        ) : (
                          item.location?.name || "N/A"
                        )}
                      </span>
                    </div>
                    <div className="col-span-2">
                      <span className="text-muted-foreground block text-[10px] uppercase">Bin</span>
                      <span className="font-semibold text-slate-800">
                        {item.isReceipt
                          ? "Pending Inward"
                          : item.tray
                            ? `${item.tray.name} (Cap: ${item.tray.capacity})`
                            : "N/A"}
                      </span>
                    </div>
                  </div>

                  {!isPartialReserve && isSelected && (
                    <div className="pt-2 border-t border-slate-200/70" onClick={(e) => e.stopPropagation()}>
                      <span className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Destination Tray * <span className="font-normal text-muted-foreground">(suggested trays)</span>
                      </span>
                      {renderTrayPicker(eyeKey, item, "w-full")}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Desktop (md+) FIFO allocation table */}
          <div className="hidden md:block border rounded-lg overflow-x-auto bg-white shadow-sm">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-500 font-semibold border-b text-xs uppercase">
                <tr>
                  <th className="p-3 w-12 text-center">Select</th>
                  {isAlternate && <th className="p-3">Product</th>}
                  <th className="p-3">Inward Date / Receipt Date</th>
                  <th className="p-3">Source</th>
                  <th className="p-3">Bin</th>
                  <th className="p-3">Location</th>
                  <th className="p-3 text-right">Available Qty</th>
                  {!isPartialReserve && (
                    <th className="p-3 min-w-[180px]">
                      Destination Tray
                      <span className="block font-normal normal-case text-[10px] text-slate-400 mt-0.5">
                        Suggested trays at stock location
                      </span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y">
                {matches.map((item, idx) => (
                  <tr
                    key={item.id}
                    onClick={() => {
                      onSelect(item.id);
                    }}
                    className={`hover:bg-slate-50/50 cursor-pointer transition-colors ${
                      selectedId === item.id
                        ? item.isReceipt
                          ? "bg-purple-50/40 border-purple-200 font-medium"
                          : "bg-blue-50/30 border-blue-200 font-medium"
                        : item.isReceipt
                          ? "bg-purple-50/10 hover:bg-purple-50/20"
                          : ""
                    }`}
                  >
                    <td className="p-3 text-center" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="radio"
                        name={`${eyeKey}Item`}
                        checked={selectedId === item.id}
                        onChange={() => {
                          onSelect(item.id);
                        }}
                        className="h-4 w-4 text-blue-600 border-slate-300 focus:ring-blue-500"
                      />
                    </td>
                    {isAlternate && (
                      <td className="p-3">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-slate-800 font-semibold">
                            {item.lensProduct?.brand?.name || "—"}
                          </span>
                          {item.isExactMatch ? (
                            <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100 border border-emerald-200 text-[10px] py-0 px-1.5 uppercase font-bold">
                              Exact Match
                            </Badge>
                          ) : (
                            <Badge className="bg-violet-100 text-violet-800 hover:bg-violet-100 border border-violet-200 text-[10px] py-0 px-1.5 uppercase font-bold">
                              Alternate
                            </Badge>
                          )}
                        </div>
                        <div className="text-slate-600 text-xs">
                          {item.lensProduct?.lens_name || "—"}
                        </div>
                        <div className="text-slate-500 text-xs">
                          {item.coating?.name || "No Coating"}
                        </div>
                      </td>
                    )}
                    <td className="p-3 text-slate-700 flex items-center gap-2 flex-wrap">
                      {renderMatchStatusBadges(item, idx, otherSelectedId, otherLabel)}
                      {formatMatchDate(item.inwardDate)}
                    </td>
                    <td className="p-3">{renderSourceBadge(item)}</td>
                    <td className="p-3 font-semibold text-slate-800">
                      {item.isReceipt ? (
                        <span className="text-purple-700 bg-purple-50/70 px-2 py-0.5 rounded border border-purple-100 text-[11px] font-medium">
                          Pending Inward
                        </span>
                      ) : item.tray ? (
                        `${item.tray.name} (Cap: ${item.tray.capacity})`
                      ) : (
                        "N/A"
                      )}
                    </td>
                    <td className="p-3 text-slate-600">
                      {item.isReceipt ? (
                        <span className="text-purple-600 font-semibold">Inward Queue</span>
                      ) : item.location ? (
                        item.location.name
                      ) : (
                        "N/A"
                      )}
                    </td>
                    <td className="p-3 text-right font-medium text-slate-700">{item.quantity}</td>
                    {!isPartialReserve && (
                      <td className="p-3" onClick={(e) => e.stopPropagation()}>
                        {selectedId === item.id ? (
                          renderTrayPicker(eyeKey, item)
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
    );
  };

  return (
    <Dialog open size="wide" onOpenChange={(open) => { if (!open) onCancel?.(); }}>
      <DialogContent className={RESPONSIVE_PANE_DIALOG_CLASS}>
        <DialogHeader className="shrink-0 px-4 sm:px-6 pt-4 sm:pt-5 pb-3 border-b bg-background">
          <DialogTitle className="text-base sm:text-lg font-bold flex items-center gap-2">
            <Package className="h-5 w-5 shrink-0 text-blue-600" />
            <span className="min-w-0">
              {isPartialReserve
                ? "Reserve Available Eye Stock (Hold on Order)"
                : isAlternate
                  ? "Alternate Lens Pick (Same Category, Type & Power)"
                  : "Inventory Stock Pick (FIFO Allocation)"}
            </span>
          </DialogTitle>
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-3 space-y-4">
          {saleOrder && (
            <div className="bg-slate-50 p-3 sm:p-4 rounded-xl border border-slate-200 grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4 text-xs shadow-sm">
              <div>
                <h4 className="font-bold text-slate-700 mb-1.5 uppercase tracking-wider text-[10px]">
                  Order & Product Details
                </h4>
                <div className="space-y-1 text-slate-600">
                  {saleOrder.orderNo && (
                    <div>
                      <span className="font-semibold text-slate-800">SO #:</span>{" "}
                      {saleOrder.orderNo}
                      {saleOrder.customerRefNo ? ` · Ref: ${saleOrder.customerRefNo}` : ""}
                    </div>
                  )}
                  {saleOrder.customer?.name && (
                    <div>
                      <span className="font-semibold text-slate-800">Customer:</span>{" "}
                      {saleOrder.customer.name}
                    </div>
                  )}
                  <LinkedPoBadges purchaseOrders={saleOrder.purchaseOrders} label="PO #:" />
                  <div>
                    <span className="font-semibold text-slate-800">Name:</span>{" "}
                    {saleOrder.lensProduct?.lens_name || "—"}
                  </div>
                  <div>
                    <span className="font-semibold text-slate-800">Category:</span>{" "}
                    {saleOrder.category?.name || "—"}
                  </div>
                  <div>
                    <span className="font-semibold text-slate-800">Coating:</span>{" "}
                    {saleOrder.coating?.name || "—"}
                  </div>
                  {saleOrder.lensType?.name && (
                    <div>
                      <span className="font-semibold text-slate-800">Type:</span>{" "}
                      {saleOrder.lensType.name}
                    </div>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:gap-3">
                {soWantsRight && (
                  <div className="bg-blue-50/50 p-2.5 border border-blue-100 rounded-lg">
                    <span className="font-bold text-blue-800 block mb-1 text-[11px]">
                      Right Eye Specs
                    </span>
                    <div className="space-y-0.5 text-slate-600">
                      <div>
                        SPH:{" "}
                        <span className="font-bold text-slate-800">
                          {saleOrder.rightSpherical || "0.00"}
                        </span>
                      </div>
                      <div>
                        CYL:{" "}
                        <span className="font-bold text-slate-800">
                          {saleOrder.rightCylindrical || "0.00"}
                        </span>
                      </div>
                      {saleOrder.rightAdd && (
                        <div>
                          ADD:{" "}
                          <span className="font-bold text-slate-800">{saleOrder.rightAdd}</span>
                        </div>
                      )}
                    </div>
                  </div>
                )}
                {soWantsLeft && (
                  <div className="bg-purple-50/50 p-2.5 border border-purple-100 rounded-lg">
                    <span className="font-bold text-purple-800 block mb-1 text-[11px]">
                      Left Eye Specs
                    </span>
                    <div className="space-y-0.5 text-slate-600">
                      <div>
                        SPH:{" "}
                        <span className="font-bold text-slate-800">
                          {saleOrder.leftSpherical || "0.00"}
                        </span>
                      </div>
                      <div>
                        CYL:{" "}
                        <span className="font-bold text-slate-800">
                          {saleOrder.leftCylindrical || "0.00"}
                        </span>
                      </div>
                      {saleOrder.leftAdd && (
                        <div>
                          ADD:{" "}
                          <span className="font-bold text-slate-800">{saleOrder.leftAdd}</span>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          <p className="text-sm text-slate-500">
            {isPartialReserve
              ? "Lock in-stock eye(s) on this SO while keeping it in the queue so you can Raise PO or pick an alternate lens for the missing eye."
              : isAlternate
                ? "Exact product/coating matches appear first (when in stock); alternate lenses match same Category, Type, Godown & Power (Product/Coating may vary). Original order pricing is unchanged."
                : "Select matching lenses only for eyes that need issue. Accepted eyes already reserved on the SO do not require a pick."}
          </p>

          {isLoading ? (
            <div className="text-center py-8 text-sm text-muted-foreground flex flex-col items-center gap-2">
              <RefreshCw className="h-5 w-5 animate-spin text-blue-600" />
              Loading matching stock...
            </div>
          ) : (
            <>
              {alreadyRight &&
                renderAlreadyHas(
                  "Right",
                  "bg-blue-100 text-blue-800 border-blue-200",
                  issueReadiness?.right
                )}
              {needsRight &&
                renderEyeSection(
                  "Right",
                  "bg-blue-100 text-blue-800 border-blue-200",
                  fifoMatches.rightEyeMatches,
                  "rightEye",
                  selectedFifoItems.rightEyeItemId,
                  selectedFifoItems.leftEyeItemId,
                  "Left",
                  handleSelectEye("rightEyeItemId")
                )}
              {alreadyLeft &&
                renderAlreadyHas(
                  "Left",
                  "bg-purple-100 text-purple-800 border-purple-200",
                  issueReadiness?.left
                )}
              {needsLeft &&
                renderEyeSection(
                  "Left",
                  "bg-purple-100 text-purple-800 border-purple-200",
                  fifoMatches.leftEyeMatches,
                  "leftEye",
                  selectedFifoItems.leftEyeItemId,
                  selectedFifoItems.rightEyeItemId,
                  "Right",
                  handleSelectEye("leftEyeItemId")
                )}
            </>
          )}
        </div>

        <DialogFooter className="shrink-0 px-4 sm:px-6 py-3 gap-2 sm:gap-0 border-t bg-background">
          <Button variant="outline" onClick={onCancel} disabled={isConfirming}>
            Cancel
          </Button>
          <Button
            className="bg-blue-600 hover:bg-blue-700 text-white"
            disabled={
              isLoading ||
              isConfirming ||
              (!isPartialReserve && !locationTrayId) ||
              (isPartialReserve
                ? !((needsRight && selectedFifoItems.rightEyeItemId) || (needsLeft && selectedFifoItems.leftEyeItemId))
                : (needsRight && !selectedFifoItems.rightEyeItemId) ||
                  (needsLeft && !selectedFifoItems.leftEyeItemId) ||
                  (!needsRight && !needsLeft))
            }
            onClick={handleConfirm}
          >
            {isConfirming
              ? "Processing..."
              : isPartialReserve
                ? needsRight && selectedFifoItems.rightEyeItemId && !(needsLeft && selectedFifoItems.leftEyeItemId)
                  ? "Reserve Right Eye"
                  : needsLeft && selectedFifoItems.leftEyeItemId && !(needsRight && selectedFifoItems.rightEyeItemId)
                    ? "Reserve Left Eye"
                    : "Reserve Available Stock"
                : isAlternate
                  ? "Confirm Alternate & Issue to Pre-QC"
                  : "Confirm & Issue to Pre-QC"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

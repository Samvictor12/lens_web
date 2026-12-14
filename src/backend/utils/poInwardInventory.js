/**
 * Helpers for PO receipt → inventory inward.
 * Progressive R/L + ADD must round-trip the same way BulkLensSelection / Receive store them.
 */

/** Parse receipt / bulk keys: sph_X_cyl_Y | sph_X_add_Z | sph_X_add_Z_R */
export function parseReceiptItemKey(key) {
  if (!key || typeof key !== "string") {
    return { spherical: "0", cylindrical: "0", add: null, eye: null };
  }
  const parts = key.split("_");
  const sphIdx = parts.indexOf("sph");
  const cylIdx = parts.indexOf("cyl");
  const addIdx = parts.indexOf("add");
  const lastPart = parts[parts.length - 1];
  const eye = lastPart === "L" || lastPart === "R" ? lastPart : null;
  return {
    spherical: sphIdx !== -1 ? parts[sphIdx + 1] : "0",
    cylindrical: cylIdx !== -1 ? parts[cylIdx + 1] : "0",
    add: addIdx !== -1 ? parts[addIdx + 1] : null,
    eye,
  };
}

export function normalizePower(value, fallback = "0") {
  if (value == null || value === "") return fallback;
  return String(value);
}

export function normalizeAdd(value) {
  if (value == null || value === "") return null;
  return String(value);
}

const numEq = (a, b) => {
  const nA = parseFloat(a == null || a === "" ? "0" : String(a));
  const nB = parseFloat(b == null || b === "" ? "0" : String(b));
  return !Number.isNaN(nA) && !Number.isNaN(nB) && Math.abs(nA - nB) < 0.0001;
};

/** Select fields required to compute per-key INWARD_PO consumption from receipt-linked items. */
export const RECEIPT_INWARD_ITEM_SELECT = {
  id: true,
  quantity: true,
  deleteStatus: true,
  rightEye: true,
  leftEye: true,
  rightSpherical: true,
  rightCylindrical: true,
  rightAdd: true,
  leftSpherical: true,
  leftCylindrical: true,
  leftAdd: true,
  transactions: {
    where: { type: "INWARD_PO" },
    select: { type: true, quantity: true },
  },
};

/**
 * Originally inwarded qty for a receipt-created inventory item.
 * Uses immutable INWARD_PO tx qty when transactions are loaded so auto-inwarded
 * RESERVED (qty=0) and dispatched (deleteStatus=true) rows still count toward the
 * receipt, while split-child rows without INWARD_PO txns do not double-count.
 */
export function getItemInwardedQty(item) {
  if (Array.isArray(item?.transactions)) {
    return item.transactions.reduce((sum, tx) => {
      if (tx?.type && tx.type !== "INWARD_PO") return sum;
      return sum + (parseFloat(tx?.quantity) || 0);
    }, 0);
  }
  return parseFloat(item?.quantity) || 0;
}

/** Parse "rec_<id>" or "rec_<id>:<rowKey>" into { receiptId, receiptKey }. */
export function parseReceiptMatchId(itemId) {
  if (typeof itemId !== "string" || !itemId.startsWith("rec_")) {
    return { receiptId: parseInt(itemId, 10), receiptKey: null };
  }
  const rest = itemId.slice(4);
  const colonIdx = rest.indexOf(":");
  if (colonIdx === -1) {
    return { receiptId: parseInt(rest, 10), receiptKey: null };
  }
  const receiptId = parseInt(rest.slice(0, colonIdx), 10);
  const receiptKey = rest.slice(colonIdx + 1) || null;
  return { receiptId, receiptKey };
}

/** Resolve powers + eye from a receipt receivedItem row. */
export function resolveReceivedItemPowers(ri) {
  const parsed = parseReceiptItemKey(ri?.key);
  const eye =
    ri?.eye === "R" || ri?.eye === "L"
      ? ri.eye
      : parsed.eye;
  const add =
    ri?.add != null && ri.add !== ""
      ? String(ri.add)
      : parsed.add;
  return {
    key: ri?.key || null,
    spherical: normalizePower(ri?.spherical ?? parsed.spherical),
    cylindrical: normalizePower(ri?.cylindrical ?? parsed.cylindrical),
    add: normalizeAdd(add),
    eye: eye === "R" || eye === "L" ? eye : null,
  };
}

/**
 * Build inventory eye fields for one inward split.
 * Per-eye (Progressive R/L, single_R/single_L): one eye only + ADD on that eye.
 * No eye (Single / Bifocal bulk): store on right slot (same as Initialize Stock).
 */
export function buildInventoryEyeFields({
  eye,
  spherical,
  cylindrical,
  add,
  po = {},
  isBulk = true,
}) {
  const sph = normalizePower(spherical);
  const cyl = normalizePower(cylindrical);
  const addVal = normalizeAdd(add);

  let resolvedEye = eye === "R" || eye === "L" ? eye : null;
  if (!resolvedEye && !isBulk) {
    if (po.rightEye && !po.leftEye) resolvedEye = "R";
    else if (po.leftEye && !po.rightEye) resolvedEye = "L";
  }

  if (resolvedEye === "R") {
    return {
      rightEye: true,
      leftEye: false,
      rightSpherical: isBulk ? sph : (po.rightSpherical ?? sph),
      rightCylindrical: isBulk ? cyl : (po.rightCylindrical ?? cyl),
      rightAdd: isBulk ? addVal : (po.rightAdd ?? addVal),
      leftSpherical: null,
      leftCylindrical: null,
      leftAdd: null,
      rightAxis: isBulk ? null : (po.rightAxis ?? null),
      leftAxis: null,
    };
  }

  if (resolvedEye === "L") {
    return {
      rightEye: false,
      leftEye: true,
      rightSpherical: null,
      rightCylindrical: null,
      rightAdd: null,
      leftSpherical: isBulk ? sph : (po.leftSpherical ?? sph),
      leftCylindrical: isBulk ? cyl : (po.leftCylindrical ?? cyl),
      leftAdd: isBulk ? addVal : (po.leftAdd ?? addVal),
      rightAxis: null,
      leftAxis: isBulk ? null : (po.leftAxis ?? null),
    };
  }

  return {
    rightEye: true,
    leftEye: false,
    rightSpherical: isBulk ? sph : (po.rightSpherical ?? sph),
    rightCylindrical: isBulk ? cyl : (po.rightCylindrical ?? cyl),
    rightAdd: isBulk ? addVal : (po.rightAdd ?? addVal),
    leftSpherical: null,
    leftCylindrical: null,
    leftAdd: null,
    rightAxis: isBulk ? null : (po.rightAxis ?? null),
    leftAxis: null,
  };
}

/** Read canonical powers from an inventory item created by inward. */
export function inventoryItemPowers(item) {
  const isRightOnly = Boolean(item.rightEye) && !item.leftEye;
  const isLeftOnly = Boolean(item.leftEye) && !item.rightEye;
  const eye = isRightOnly ? "R" : isLeftOnly ? "L" : null;
  const sph = normalizePower(
    isLeftOnly ? item.leftSpherical : item.rightSpherical
  );
  const cyl = normalizePower(
    isLeftOnly ? item.leftCylindrical : item.rightCylindrical
  );
  const add = normalizeAdd(isLeftOnly ? item.leftAdd : item.rightAdd);
  return { eye, sph, cyl, add };
}

/** Rebuild bulk-style receipt key from inventory powers (not single_*). */
export function buildBulkStyleKey({ sph, cyl, add, eye }) {
  if (add != null) {
    return `sph_${sph}_add_${add}${eye ? `_${eye}` : ""}`;
  }
  return `sph_${sph}_cyl_${cyl}${eye ? `_${eye}` : ""}`;
}

/**
 * Map an inventory item back to a receipt receivedItems[].key
 * so already-inwarded qty can be tracked per Progressive R/L row.
 */
export function matchInventoryToReceiptKey(item, receivedItems = []) {
  const keys = new Set(
    (receivedItems || []).map((ri) => ri.key).filter(Boolean)
  );
  const inv = inventoryItemPowers(item);
  const rebuilt = buildBulkStyleKey(inv);

  if (keys.has(rebuilt)) return rebuilt;

  if (inv.eye === "R" && keys.has("single_R")) return "single_R";
  if (inv.eye === "L" && keys.has("single_L")) return "single_L";
  if (!inv.eye && keys.has("single")) return "single";

  for (const ri of receivedItems || []) {
    if (!ri?.key) continue;
    const p = resolveReceivedItemPowers(ri);
    const sameSph = numEq(p.spherical, inv.sph);
    const sameCyl = numEq(p.cylindrical, inv.cyl);
    const sameAdd =
      p.add == null && inv.add == null
        ? true
        : p.add != null && inv.add != null && numEq(p.add, inv.add);
    const sameEye = String(p.eye ?? "") === String(inv.eye ?? "");
    if (sameSph && sameCyl && sameAdd && sameEye) return ri.key;
  }

  // Fallback for Single Vision / Bifocal bulk auto-inwards stamped with eye R or L
  // onto an InventoryItem when the receipt row itself has no eye suffix (p.eye == null).
  for (const ri of receivedItems || []) {
    if (!ri?.key) continue;
    const p = resolveReceivedItemPowers(ri);
    if (p.eye) continue;
    const sameSph = numEq(p.spherical, inv.sph);
    const sameCyl = numEq(p.cylindrical, inv.cyl);
    const sameAdd =
      p.add == null && inv.add == null
        ? true
        : p.add != null && inv.add != null && numEq(p.add, inv.add);
    if (sameSph && sameCyl && sameAdd) return ri.key;
  }

  return rebuilt;
}

/** Aggregate originally-inwarded quantities by receipt item key. */
export function buildInwardedByReceiptKey(existingItems, receivedItems) {
  const inwardedByRow = {};
  for (const item of existingItems || []) {
    const key = matchInventoryToReceiptKey(item, receivedItems);
    if (!key) continue;
    const qty = getItemInwardedQty(item);
    if (qty <= 0) continue;
    inwardedByRow[key] = (inwardedByRow[key] || 0) + qty;
  }
  return inwardedByRow;
}

/**
 * Resolve pending un-inwarded receipt rows matching one SO eye ('right' | 'left'),
 * computing qty from matching rows in receipt.receivedItems rather than the combined header total.
 */
export function resolvePendingReceiptMatchesForEye({
  receipt,
  saleOrder,
  eyeType,
  useAdd = false,
}) {
  const headerPending = Math.max(
    0,
    (Number(receipt?.totalReceivedQty) || 0) - (Number(receipt?.inwardedQty) || 0)
  );
  if (headerPending <= 0) return [];

  const receivedItems = Array.isArray(receipt?.receivedItems)
    ? receipt.receivedItems
    : [];
  if (receivedItems.length === 0) {
    return [{ id: `rec_${receipt.id}`, receiptKey: null, quantity: headerPending }];
  }

  const inwardedByRow = buildInwardedByReceiptKey(
    receipt.inventoryItems || [],
    receivedItems
  );
  const isBulk = receipt.purchaseOrder?.orderType === "Bulk";
  const isProgressive = String(saleOrder?.category?.name || "")
    .toLowerCase()
    .includes("prog");
  const targetSph =
    eyeType === "right" ? saleOrder?.rightSpherical : saleOrder?.leftSpherical;
  const targetCyl =
    eyeType === "right" ? saleOrder?.rightCylindrical : saleOrder?.leftCylindrical;
  const targetAdd =
    eyeType === "right" ? saleOrder?.rightAdd : saleOrder?.leftAdd;

  // Fallback for legacy/test receipts with header inwardedQty set but no InventoryItem rows linked
  const hasItemTracking =
    (receipt.inventoryItems || []).length > 0 ||
    Object.keys(inwardedByRow).length > 0;
  const fallbackDeduction =
    !hasItemTracking &&
    (Number(receipt?.inwardedQty) || 0) > 0 &&
    receivedItems.length === 1
      ? Number(receipt.inwardedQty) || 0
      : 0;

  const matches = [];
  for (const ri of receivedItems) {
    const key = ri?.key || `sph_${ri?.spherical}_cyl_${ri?.cylindrical}`;
    const receivedQty = parseFloat(ri?.receivedQty) || 0;
    const deducted = (inwardedByRow[key] || 0) + fallbackDeduction;
    const pendingQty = Math.min(headerPending, Math.max(0, receivedQty - deducted));
    if (pendingQty <= 0) continue;

    const p = resolveReceivedItemPowers(ri);
    if (key === "single_R") {
      if (eyeType !== "right") continue;
    } else if (key === "single_L") {
      if (eyeType !== "left") continue;
    } else if (key === "single") {
      // Legacy single-row receipt without R/L split matches whichever eye matched on the PO
    } else {
      if (p.eye === "L" && eyeType === "right") continue;
      if (p.eye === "R" && eyeType === "left" && (isProgressive || !isBulk)) {
        continue;
      }
      if (!numEq(p.spherical, targetSph)) continue;
      if (!numEq(p.cylindrical, targetCyl)) continue;
      if (useAdd && !numEq(p.add ?? 0, targetAdd ?? 0)) continue;
    }

    matches.push({
      id: key === "single" ? `rec_${receipt.id}` : `rec_${receipt.id}:${key}`,
      receiptKey: key,
      quantity: pendingQty,
    });
  }

  return matches;
}

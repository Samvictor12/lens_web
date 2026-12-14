/**
 * Pure selection helpers for StockPickModal:
 * - Always allocates Right Eye first (default R preference on shared 1-pc stock).
 * - Never double-selects an exhausted single-unit row onto both eyes.
 * - Swaps or shifts the opposing eye cleanly when picking an item with qty < 2.
 */

export function computeInitialEyePicks({
  needsRight = false,
  needsLeft = false,
  rightMatches = [],
  leftMatches = [],
}) {
  const usedCount = {};
  const takeNext = (matches) => {
    for (const m of matches) {
      if (!m?.id) continue;
      const available = Number(m.quantity) || 0;
      const used = usedCount[m.id] || 0;
      if (used < available) {
        usedCount[m.id] = used + 1;
        return m.id;
      }
    }
    return null;
  };

  const selections = {};
  if (needsRight && rightMatches.length > 0) {
    const pickedRight = takeNext(rightMatches);
    if (pickedRight) selections.rightEyeItemId = pickedRight;
  }
  if (needsLeft && leftMatches.length > 0) {
    const pickedLeft = takeNext(leftMatches);
    if (pickedLeft) selections.leftEyeItemId = pickedLeft;
  }
  return selections;
}

export function selectEyePick(
  prevSelections = {},
  {
    eyeKey,
    itemId,
    rightMatches = [],
    leftMatches = [],
    isPartialReserve = false,
  }
) {
  const otherKey = eyeKey === "rightEyeItemId" ? "leftEyeItemId" : "rightEyeItemId";
  const currentMatches = eyeKey === "rightEyeItemId" ? rightMatches : leftMatches;
  const otherMatches = eyeKey === "rightEyeItemId" ? leftMatches : rightMatches;
  const pickedRow = currentMatches.find((m) => m?.id === itemId);
  const available = Number(pickedRow?.quantity) || 0;

  const next = { ...prevSelections, [eyeKey]: itemId };

  // When the opposing eye currently holds this exact row and qty < 2:
  // - Partial reserve: transfer that 1 unit cleanly to the clicked eye (unselect opposing eye)
  // - Full/Alternate issue: shift opposing eye to the next spare row (or clear if none)
  if (prevSelections[otherKey] === itemId && available < 2) {
    if (isPartialReserve) {
      next[otherKey] = null;
    } else {
      const replacement = otherMatches.find(
        (m) => m?.id && m.id !== itemId && (Number(m.quantity) || 0) > 0
      );
      next[otherKey] = replacement?.id ?? null;
    }
  }

  return next;
}

export function isHeldByOtherEye(item, otherSelectedId) {
  if (!item?.id || !otherSelectedId) return false;
  return otherSelectedId === item.id && (Number(item.quantity) || 0) < 2;
}

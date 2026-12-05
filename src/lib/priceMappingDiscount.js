export const priceMappingAdjustmentTypeOptions = [
  { id: "PERCENTAGE", name: "%" },
  { id: "AMOUNT", name: "₹" },
];

export function getStandardListPrice(priceEntry) {
  return priceEntry?.standardPrice ?? priceEntry?.price ?? 0;
}

export function computeDiscountedPrice(standard, adjustmentType, adjustmentValue) {
  const baseline = Number(standard) || 0;
  const value = Number(adjustmentValue) || 0;

  if (adjustmentType === "AMOUNT") {
    return Math.max(0, value);
  }

  const pct = Math.min(100, Math.max(0, value));
  return Math.max(0, baseline * (1 - pct / 100));
}

export function isAdjustmentValueValid(standard, adjustmentType, adjustmentValue) {
  const value = Number(adjustmentValue);
  if (Number.isNaN(value) || value < 0) return false;
  if (adjustmentType === "PERCENTAGE") return value <= 100;
  if (adjustmentType === "AMOUNT") return true;
  return false;
}

export function adjustmentSymbol(adjustmentType) {
  return adjustmentType === "AMOUNT" ? "₹" : "%";
}

/** Customer coating price for display (fixed price mode returns the entered value). */
export function customerCoatingPrice(standard, adjustmentType, adjustmentValue) {
  if (adjustmentType === "AMOUNT") {
    const value = Number(adjustmentValue) || 0;
    return value > 0 ? value : Number(standard) || 0;
  }
  return computeDiscountedPrice(standard, adjustmentType, adjustmentValue);
}
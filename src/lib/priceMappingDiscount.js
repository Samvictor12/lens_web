export const priceMappingAdjustmentTypeOptions = [
  { id: "PERCENTAGE", name: "Percentage (%)" },
  { id: "AMOUNT", name: "Flat Amount (₹)" },
];

export function getStandardListPrice(priceEntry) {
  return priceEntry?.standardPrice ?? priceEntry?.price ?? 0;
}

export function computeDiscountedPrice(standard, adjustmentType, adjustmentValue) {
  const baseline = Number(standard) || 0;
  const value = Number(adjustmentValue) || 0;

  if (adjustmentType === "AMOUNT") {
    return Math.max(0, baseline - value);
  }

  const pct = Math.min(100, Math.max(0, value));
  return Math.max(0, baseline * (1 - pct / 100));
}

export function isAdjustmentValueValid(standard, adjustmentType, adjustmentValue) {
  const value = Number(adjustmentValue);
  if (Number.isNaN(value) || value < 0) return false;
  if (adjustmentType === "PERCENTAGE") return value <= 100;
  if (adjustmentType === "AMOUNT") return value <= (Number(standard) || 0);
  return false;
}

export function adjustmentSymbol(adjustmentType) {
  return adjustmentType === "AMOUNT" ? "₹" : "%";
}
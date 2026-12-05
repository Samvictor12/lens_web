/**
 * Shared price-mapping adjustment (PERCENTAGE | AMOUNT).
 * PERCENTAGE: adjustmentValue is percent off standard list price.
 * AMOUNT: adjustmentValue is the customer's fixed coating price (not a rupee discount).
 */

export const PRICE_MAPPING_ADJUSTMENT_TYPES = ['PERCENTAGE', 'AMOUNT'];

/**
 * Normalize API payload to adjustment type + value (legacy discountRate / discount => PERCENTAGE).
 */
export function resolveMappingAdjustment(mapping = {}) {
  const { adjustmentType, adjustmentValue, discountRate, discount } = mapping;

  if (adjustmentType && PRICE_MAPPING_ADJUSTMENT_TYPES.includes(adjustmentType)) {
    const value =
      adjustmentValue !== undefined && adjustmentValue !== null
        ? Number(adjustmentValue)
        : discountRate !== undefined && discountRate !== null
          ? Number(discountRate)
          : discount !== undefined && discount !== null
            ? Number(discount)
            : 0;
    return { adjustmentType, adjustmentValue: value };
  }

  if (discountRate !== undefined && discountRate !== null) {
    return { adjustmentType: 'PERCENTAGE', adjustmentValue: Number(discountRate) };
  }

  if (discount !== undefined && discount !== null) {
    return { adjustmentType: 'PERCENTAGE', adjustmentValue: Number(discount) };
  }

  return { adjustmentType: 'PERCENTAGE', adjustmentValue: 0 };
}

/**
 * @returns {{ discountPrice: number, discountRate: number }}
 */
export function computePriceMappingDiscount(standard, adjustmentType, adjustmentValue) {
  const baseline = Number(standard) || 0;
  const value = Number(adjustmentValue) || 0;

  if (adjustmentType === 'AMOUNT') {
    const discountPrice = Math.max(0, value);
    return { discountPrice, discountRate: 0 };
  }

  const pct = Math.min(100, Math.max(0, value));
  const discountPrice = Math.max(0, baseline * (1 - pct / 100));
  return { discountPrice, discountRate: pct };
}

export function validateMappingAdjustment(standard, adjustmentType, adjustmentValue) {
  if (!PRICE_MAPPING_ADJUSTMENT_TYPES.includes(adjustmentType)) {
    return 'adjustmentType must be PERCENTAGE or AMOUNT';
  }

  const value = Number(adjustmentValue);
  if (Number.isNaN(value) || value < 0) {
    return 'adjustmentValue must be a non-negative number';
  }

  if (adjustmentType === 'PERCENTAGE' && value > 100) {
    return 'PERCENTAGE adjustmentValue must be between 0 and 100';
  }

  return null;
}

/**
 * Resolve + validate + compute persisted mapping fields for one coating row.
 */
export function buildPriceMappingFields(standardPrice, mappingPayload) {
  const { adjustmentType, adjustmentValue } = resolveMappingAdjustment(mappingPayload);
  const validationError = validateMappingAdjustment(standardPrice, adjustmentType, adjustmentValue);
  if (validationError) {
    const err = new Error(validationError);
    err.code = 'INVALID_ADJUSTMENT';
    throw err;
  }
  const { discountPrice, discountRate } = computePriceMappingDiscount(
    standardPrice,
    adjustmentType,
    adjustmentValue
  );
  return {
    adjustmentType,
    adjustmentValue,
    discountRate,
    discountPrice,
  };
}
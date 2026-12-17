export const DEFAULT_COURIER_GST_PERCENT = "18";

export function round2(n) {
  return Math.round(parseFloat(n || 0) * 100) / 100;
}

export function getDefaultCourierGstPercent(gstRateOptions = []) {
  if (!Array.isArray(gstRateOptions) || gstRateOptions.length === 0) {
    return DEFAULT_COURIER_GST_PERCENT;
  }
  return gstRateOptions.some((o) => String(o.id) === DEFAULT_COURIER_GST_PERCENT)
    ? DEFAULT_COURIER_GST_PERCENT
    : "";
}

/**
 * Restore saved Courier GST % when editing an existing bill.
 * Pre-existing bills with courierCharges > 0 and no stored GST keep "0" so legacy totals do not shift.
 */
export function resolveInitialCourierGstPercent(inv, fallback = DEFAULT_COURIER_GST_PERCENT) {
  if (!inv) return fallback;
  if (inv.courierGstPercent != null && inv.courierGstPercent !== "") {
    const parsed = parseFloat(inv.courierGstPercent);
    if (Number.isFinite(parsed) && parsed >= 0) return String(round2(parsed));
  }
  const base = parseFloat(inv.courierCharges) || 0;
  const tax = parseFloat(inv.courierTaxAmount) || 0;
  if (base > 0 && tax > 0) {
    return String(Math.round((tax / base) * 10000) / 100);
  }
  if (base > 0) return "0";
  return fallback;
}

export function computeVendorInvoiceTotals({
  selectedPOs = [],
  poLines = {},
  courierCharges = "",
  courierGstPercent = DEFAULT_COURIER_GST_PERCENT,
} = {}) {
  let subtotal = 0;
  let tax = 0;
  for (const po of selectedPOs) {
    const line = poLines[po.id] || {};
    subtotal += parseFloat(line.subtotalAmount) || 0;
    tax += parseFloat(line.taxAmount) || 0;
  }
  const courier = round2(parseFloat(courierCharges) || 0);
  const hasCourierGst = courierGstPercent !== "" && courierGstPercent != null;
  const parsedPct = hasCourierGst ? parseFloat(courierGstPercent) : 0;
  const courierGstPct =
    Number.isFinite(parsedPct) && parsedPct >= 0 ? round2(parsedPct) : 0;
  const courierTax =
    courier > 0 && courierGstPct > 0 ? round2((courier * courierGstPct) / 100) : 0;
  const courierTotal = round2(courier + courierTax);
  const linesTotal = round2(subtotal + tax);

  return {
    subtotal: round2(subtotal),
    tax: round2(tax),
    courier,
    courierGstPercent: hasCourierGst ? courierGstPct : null,
    courierTax,
    courierTotal,
    linesTotal,
    total: round2(linesTotal + courierTotal),
  };
}

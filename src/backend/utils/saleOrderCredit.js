/** Compute un-invoiced reserved credit total for a SaleOrder. */
export const computeSaleOrderReservedTotal = (order) => {
  const lensPrice = Number(order?.lensPrice) || 0;
  const discountPct = Number(order?.discount) || 0;
  const lensDiscount = lensPrice * (discountPct / 100);
  const additionalTotal = Array.isArray(order?.additionalPrice)
    ? order.additionalPrice.reduce((sum, item) => sum + (parseFloat(item?.value) || 0), 0)
    : 0;
  return Math.max(
    0,
    lensPrice -
      lensDiscount +
      (Number(order?.rightEyeExtra) || 0) +
      (Number(order?.leftEyeExtra) || 0) +
      (Number(order?.fittingPrice) || 0) +
      (Number(order?.tintingPrice) || 0) +
      additionalTotal
  );
};

/**
 * Safely release un-invoiced customer reserved_amount when an active SO is
 * cancelled or deleted, clamped so reserved_amount never becomes negative.
 */
export async function releaseCustomerReservedAmount(db, order) {
  if (!order || order.invoiceId || !order.customerId) return 0;
  if (!db?.customer?.update) return 0;

  const soTotal = computeSaleOrderReservedTotal(order);
  if (soTotal <= 0) return 0;

  let decrementAmount = soTotal;
  if (db.customer.findUnique) {
    const customer = await db.customer.findUnique({
      where: { id: order.customerId },
      select: { reserved_amount: true },
    });
    if (!customer) return 0;
    const currentReserved = Math.max(0, Number(customer.reserved_amount) || 0);
    decrementAmount = Math.min(soTotal, currentReserved);
  }

  if (decrementAmount <= 0) return 0;
  await db.customer.update({
    where: { id: order.customerId },
    data: { reserved_amount: { decrement: decrementAmount } },
  });
  return decrementAmount;
}

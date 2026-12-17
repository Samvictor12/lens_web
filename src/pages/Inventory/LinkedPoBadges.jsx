/**
 * Shared read-only display of linked PO number(s) on one line for SO queue cards and StockPickModal.
 */
export default function LinkedPoBadges({ purchaseOrders = [], label = "PO:" }) {
  const poNumbers = Array.isArray(purchaseOrders)
    ? [...new Set(purchaseOrders.map((po) => po?.poNumber).filter(Boolean))]
    : [];
  if (poNumbers.length === 0) return null;

  const text = poNumbers.join(", ");

  return (
    <div className="text-xs text-muted-foreground truncate" title={text}>
      <span className="font-semibold text-foreground">{label}</span> {text}
    </div>
  );
}

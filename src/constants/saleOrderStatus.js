/** Frontend labels — keep in sync with src/backend/constants/saleOrderStatus.js */

export const STATUS_LABELS = {
  DRAFT: 'Draft',
  PO_RAISED: 'PO Raised',
  PO_RECEIVED: 'PO Received',
  PO_CANCELLED: 'PO Canceled',
  PRE_QC: 'Pre-QC',
  PRE_QC_REJECTED: 'Pre-QC Rejected',
  PRE_QC_SCRAPPED: 'Pre-QC Scrapped',
  FITTING_READY: 'Fitting In',
  IN_FITTING: 'In Fitting',
  ON_HOLD: 'Fitting (On Hold)',
  AWAITING_QUALITY: 'Post-QC',
  POST_QC_REJECTED: 'Post-QC Rejected',
  POST_QC_SCRAPPED: 'Post-QC Scrapped',
  READY_FOR_DISPATCH: 'Dispatch Ready',
  READY_FOR_PICKUP: 'Ready for Pickup',
  DISPATCHED: 'Dispatched',
  DELIVERED: 'Delivered',
  INVOICED: 'Invoice Generated',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
  STOCK_ISSUED: 'Stock Issued',
};

export const STATUS_BAR_STEPS = [
  'DRAFT',
  'PO_RAISED',
  'PO_RECEIVED',
  'PRE_QC',
  'FITTING_READY',
  'IN_FITTING',
  'AWAITING_QUALITY',
  'READY_FOR_DISPATCH',
  'READY_FOR_PICKUP',
  'DISPATCHED',
  'DELIVERED',
  'INVOICED',
  'COMPLETED',
];

export const INVENTORY_QUEUE_STATUSES = [
  'DRAFT',
  'PO_RAISED',
  'PO_RECEIVED',
  'PO_CANCELLED',
  'PRE_QC_REJECTED',
  'POST_QC_REJECTED',
  'PRE_QC_SCRAPPED',
  'POST_QC_SCRAPPED',
];

export const RESET_ELIGIBLE = [
  'PRE_QC_REJECTED',
  'POST_QC_REJECTED',
  'PRE_QC_SCRAPPED',
  'POST_QC_SCRAPPED',
];

export function queueBadge(status) {
  switch (status) {
    case 'PO_RAISED':
      return 'PO raised — awaiting receive';
    case 'PO_RECEIVED':
      return 'PO received — issue pending';
    case 'PRE_QC_REJECTED':
      return 'Rejected — confirm reset to reprocess';
    case 'POST_QC_REJECTED':
      return 'Rejected — confirm reset to reprocess';
    case 'PRE_QC_SCRAPPED':
      return 'Scrapped — confirm reset to reprocess';
    case 'POST_QC_SCRAPPED':
      return 'Scrapped — confirm reset to reprocess';
    case 'PO_CANCELLED':
      return 'PO canceled';
    default:
      return null;
  }
}

/** RX / STOCK procurement badges — shared across SO list & inventory queue */
export const procurementBadgeStyles = {
  RX: 'bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950 dark:text-blue-300 dark:border-blue-800',
  STOCK: 'bg-teal-100 text-teal-800 border-teal-200 dark:bg-teal-950 dark:text-teal-300 dark:border-teal-800',
};

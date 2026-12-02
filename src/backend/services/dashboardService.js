import prisma from '../config/prisma.js';
import { APIError } from '../middleware/errorHandler.js';
import { localDayBounds } from '../utils/calendarDate.js';
import {
  aggregateCollectionByCustomer,
  isInvoiceCollectible,
} from './collectionByCustomer.js';
import InventoryService from './inventory.service.js';
import { getPoStageLabel } from '../../constants/purchaseOrderStatus.js';

const OPEN_INVOICE_STATUSES = ['ISSUED', 'PARTIALLY_PAID'];
const DELIVERY_EXCLUDED = ['CANCELLED', 'DISPATCHED', 'DELIVERED', 'COMPLETED', 'INVOICED'];
const LAB_STATUSES = [
  'DRAFT',
  'PO_RAISED',
  'PRE_QC',
  'FITTING_READY',
  'IN_FITTING',
  'ON_HOLD',
  'AWAITING_QUALITY',
  'READY_FOR_DISPATCH',
  'DISPATCHED',
];
const LIST_CAP = 7;
const WATCHLIST_CAP = 7;

function coerceNumber(n) {
  if (n == null || n === '') return 0;
  if (typeof n === 'object') {
    if (typeof n.toNumber === 'function') {
      const v = n.toNumber();
      return Number.isFinite(v) ? v : 0;
    }
    if (typeof n.toString === 'function') {
      const v = parseFloat(n.toString());
      return Number.isFinite(v) ? v : 0;
    }
  }
  const v = parseFloat(n);
  return Number.isFinite(v) ? v : 0;
}

function round2(n) {
  return Math.round(coerceNumber(n) * 100) / 100;
}

function round4(n) {
  return Math.round(coerceNumber(n) * 10000) / 10000;
}

function toIsoDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function dayLabel(d) {
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

function monthLabel(d) {
  return d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
}

/** Selected day, or today when asOf is omitted. Invalid calendar dates are 400. */
export function parseDashboardAsOf(asOf) {
  if (asOf == null || String(asOf).trim() === '') {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0, 0);
  }
  const s = String(Array.isArray(asOf) ? asOf[0] : asOf).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    throw new APIError('Invalid asOf date', 400, 'VALIDATION_ERROR');
  }
  const [y, m, d] = s.split('-').map((n) => Number(n));
  const date = new Date(y, m - 1, d, 12, 0, 0, 0);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) {
    throw new APIError('Invalid asOf date', 400, 'VALIDATION_ERROR');
  }
  return date;
}

/** Same OR rule as finance documentDayFilter: billDate or createdAt falls in the window. */
function matchesWindow(inv, start, end) {
  const startMs = start.getTime();
  const endMs = end.getTime();
  const inRange = (value) => {
    if (!value) return false;
    const t = new Date(value).getTime();
    return t >= startMs && t <= endMs;
  };
  return inRange(inv.billDate) || inRange(inv.createdAt);
}

function sumInvoices(rows, start, end) {
  let total = 0;
  for (const inv of rows) {
    if (matchesWindow(inv, start, end)) total += coerceNumber(inv.totalAmount);
  }
  return round2(total);
}

function percentChange(current, prior) {
  if (!prior) return null;
  return round2(((current - prior) / prior) * 100);
}

/** Previous calendar month, from the 1st through the same day-of-month, clamped. */
function lastMonthWindow(asOfDate) {
  const start = new Date(asOfDate.getFullYear(), asOfDate.getMonth() - 1, 1, 0, 0, 0, 0);
  const lastDay = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
  const day = Math.min(asOfDate.getDate(), lastDay);
  const end = new Date(start.getFullYear(), start.getMonth(), day, 23, 59, 59, 999);
  return { start, end };
}

function mondayOf(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = d.getDay();
  const offset = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + offset);
  d.setHours(0, 0, 0, 0);
  return d;
}

function weekBounds(asOfDate) {
  const monday = mondayOf(asOfDate);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  sunday.setHours(23, 59, 59, 999);
  return { monday, sunday };
}

function balanceOf(inv) {
  return Math.max(0, coerceNumber(inv.totalAmount) - coerceNumber(inv.paidAmount));
}

function outstandingFromRows(rows) {
  return round2(rows.reduce((sum, row) => sum + balanceOf(row), 0));
}

function poPendingValue(po) {
  const qty = coerceNumber(po.quantity);
  const received = coerceNumber(po.receivedQty);
  const remaining = Math.max(0, qty - received);
  if (qty <= 0 || remaining <= 0) return 0;
  return (coerceNumber(po.totalValue) * remaining) / qty;
}

function noteEarliest(map, customerId, value) {
  if (value == null) return;
  const t = new Date(value).getTime();
  if (Number.isNaN(t)) return;
  const prev = map.get(customerId);
  if (prev == null || t < prev) map.set(customerId, t);
}

/**
 * Dashboard Service
 * Operations home for the selected as-of day.
 * Sales are non-cancelled, not-deleted invoices.
 */
export class DashboardService {

  _saleOrderRevenue(o) {
    const lensPrice = o.lensPrice || 0;
    const extras = (o.fittingPrice || 0) + (o.tintingPrice || 0)
      + (o.rightEyeExtra || 0) + (o.leftEyeExtra || 0);
    const discountAmt = lensPrice * ((o.discount || 0) / 100);
    const additional = Array.isArray(o.additionalPrice)
      ? o.additionalPrice.reduce((a, x) => a + (parseFloat(x?.value ?? x?.amount) || 0), 0)
      : 0;
    return lensPrice - discountAmt + extras + additional;
  }

  async _shortages(inventoryService, godownType) {
    const rows = [];
    let page = 1;
    let totalPages = 1;
    do {
      const res = await inventoryService.getSpecAlerts({ godownType, page, limit: 100 });
      rows.push(...(res.data || []));
      totalPages = res.pagination?.totalPages || 1;
      page += 1;
    } while (page <= totalPages && page <= 30);
    return rows
      .filter((row) => row.type === 'low' || row.type === 'out')
      .map((row) => ({
        id: `${godownType}-${row.id}-${row.sph}-${row.cyl}-${row.add}`,
        lensName: row.lensProduct?.lens_name || 'Power',
        godownType,
        sph: row.sph,
        cyl: row.cyl,
        add: row.add,
        specQty: row.specQty,
        minQty: row.minQty,
        type: row.type,
        gap: row.gap,
      }));
  }

  async _productRevenues(invoiceIds) {
    if (!invoiceIds.length) return new Map();
    const orders = await prisma.saleOrder.findMany({
      where: { invoiceId: { in: invoiceIds }, deleteStatus: false },
      select: {
        lensPrice: true,
        fittingPrice: true,
        tintingPrice: true,
        rightEyeExtra: true,
        leftEyeExtra: true,
        discount: true,
        additionalPrice: true,
        lensProduct: { select: { lens_name: true } },
      },
    });
    const revenueByProduct = new Map();
    for (const order of orders) {
      const name = order.lensProduct?.lens_name;
      if (!name) continue;
      revenueByProduct.set(name, (revenueByProduct.get(name) || 0) + this._saleOrderRevenue(order));
    }
    return revenueByProduct;
  }

  async _topProduct(invoiceIds) {
    const revenueByProduct = await this._productRevenues(invoiceIds);
    let topProduct = null;
    for (const [name, revenue] of revenueByProduct.entries()) {
      if (!topProduct || revenue > topProduct.revenue) {
        topProduct = { name, revenue: round2(revenue) };
      }
    }
    return topProduct;
  }

  async _rankedProducts(invoiceIds) {
    const revenueByProduct = await this._productRevenues(invoiceIds);
    return [...revenueByProduct.entries()]
      .map(([name, revenue]) => ({ name, revenue: round2(revenue) }))
      .sort((a, b) => b.revenue - a.revenue || a.name.localeCompare(b.name));
  }

  async getSummary(asOfRaw, { exportLists = false } = {}) {
    const asOfDate = parseDashboardAsOf(asOfRaw);
    const asOfStr = toIsoDate(asOfDate);
    const { start: asOfStart, end: asOfEnd } = localDayBounds(asOfDate);
    const monthStart = new Date(asOfDate.getFullYear(), asOfDate.getMonth(), 1, 0, 0, 0, 0);
    const yesterday = new Date(asOfDate.getFullYear(), asOfDate.getMonth(), asOfDate.getDate() - 1, 12, 0, 0);
    const { start: yesterdayStart, end: yesterdayEnd } = localDayBounds(yesterday);
    const lastMonth = lastMonthWindow(asOfDate);
    const chartStart = new Date(asOfDate.getFullYear(), asOfDate.getMonth() - 5, 1, 0, 0, 0, 0);
    const week = weekBounds(asOfDate);
    const riskCutoff = new Date(asOfStart);
    riskCutoff.setDate(riskCutoff.getDate() - 90);

    const orderWindow = { gte: monthStart, lte: asOfEnd };
    const openOrderWhere = { deleteStatus: false, status: { not: 'CANCELLED' }, orderDate: orderWindow };
    const inventoryService = new InventoryService();

    const [
      salesInvoices,
      openInvoices,
      paymentVouchers,
      billFirst,
      createdFirst,
      activeCustomers,
      ordersThisMonth,
      rxThisMonth,
      cancelledOrders,
      inventoryDash,
      rxAlertCounts,
      stockAlertCounts,
      rxShortages,
      stockShortages,
      purchaseOrders,
      dueToday,
      deliveryOverdue,
      urgentOrders,
      labGroups,
    ] = await Promise.all([
      prisma.invoice.findMany({
        where: {
          deleteStatus: false,
          status: { not: 'CANCELLED' },
          OR: [
            { billDate: { gte: chartStart, lte: asOfEnd } },
            { createdAt: { gte: chartStart, lte: asOfEnd } },
          ],
        },
        select: {
          id: true,
          invoiceNo: true,
          status: true,
          customerId: true,
          totalAmount: true,
          billDate: true,
          createdAt: true,
          customer: { select: { name: true } },
        },
      }),
      prisma.invoice.findMany({
        where: { deleteStatus: false, status: { in: OPEN_INVOICE_STATUSES } },
        select: {
          id: true,
          invoiceNo: true,
          customerId: true,
          totalAmount: true,
          paidAmount: true,
          billDate: true,
          createdAt: true,
          dueDate: true,
          customer: { select: { name: true, credit_days: true } },
        },
      }),
      prisma.customerPaymentVoucher.findMany({
        where: {
          delete_status: false,
          cancelledStatus: false,
          paymentDate: { gte: monthStart, lte: asOfEnd },
        },
        select: {
          customerId: true,
          totalAmount: true,
          customer: { select: { name: true, credit_days: true } },
        },
      }),
      prisma.invoice.groupBy({
        by: ['customerId'],
        where: { deleteStatus: false, status: { not: 'CANCELLED' }, billDate: { not: null } },
        _min: { billDate: true },
      }),
      prisma.invoice.groupBy({
        by: ['customerId'],
        where: { deleteStatus: false, status: { not: 'CANCELLED' } },
        _min: { createdAt: true },
      }),
      prisma.customer.count({ where: { active_status: true, delete_status: false } }),
      prisma.saleOrder.count({ where: openOrderWhere }),
      prisma.saleOrder.count({ where: { ...openOrderWhere, procurementType: 'RX' } }),
      prisma.saleOrder.count({
        where: { deleteStatus: false, status: 'CANCELLED', orderDate: orderWindow },
      }),
      inventoryService.getInventoryDashboardEnhanced({}),
      inventoryService.getSpecAlertCounts('RX'),
      inventoryService.getSpecAlertCounts('STOCK'),
      this._shortages(inventoryService, 'RX'),
      this._shortages(inventoryService, 'STOCK'),
      prisma.purchaseOrder.findMany({
        where: { deleteStatus: false, status: { in: ['DRAFT', 'PO_PARTIAL_RECEIVED'] } },
        select: {
          id: true,
          poNumber: true,
          totalValue: true,
          quantity: true,
          receivedQty: true,
          expectedDeliveryDate: true,
          status: true,
          vendor: { select: { name: true } },
        },
        orderBy: [{ expectedDeliveryDate: 'asc' }, { poNumber: 'asc' }],
      }),
      prisma.saleOrder.count({
        where: {
          deleteStatus: false,
          status: { notIn: DELIVERY_EXCLUDED },
          deliverySchedule: { gte: asOfStart, lte: asOfEnd },
        },
      }),
      prisma.saleOrder.count({
        where: {
          deleteStatus: false,
          status: { notIn: DELIVERY_EXCLUDED },
          deliverySchedule: { lt: asOfStart },
        },
      }),
      prisma.saleOrder.count({
        where: {
          deleteStatus: false,
          status: { notIn: DELIVERY_EXCLUDED },
          urgentOrder: true,
        },
      }),
      prisma.saleOrder.groupBy({
        by: ['status'],
        where: { deleteStatus: false, status: { in: LAB_STATUSES } },
        _count: true,
      }),
    ]);

    const today = sumInvoices(salesInvoices, asOfStart, asOfEnd);
    const yesterdaySales = sumInvoices(salesInvoices, yesterdayStart, yesterdayEnd);
    const thisMonth = sumInvoices(salesInvoices, monthStart, asOfEnd);
    const lastMonthSales = sumInvoices(salesInvoices, lastMonth.start, lastMonth.end);

    const daily = [];
    const cursor = new Date(monthStart);
    const lastDay = new Date(asOfDate.getFullYear(), asOfDate.getMonth(), asOfDate.getDate());
    while (cursor <= lastDay) {
      const bounds = localDayBounds(cursor);
      daily.push({
        date: toIsoDate(cursor),
        label: dayLabel(cursor),
        amount: sumInvoices(salesInvoices, bounds.start, bounds.end),
      });
      cursor.setDate(cursor.getDate() + 1);
    }

    const weekly = [];
    let weekCursor = mondayOf(monthStart);
    while (weekCursor <= lastDay) {
      const weekEnd = new Date(weekCursor);
      weekEnd.setDate(weekCursor.getDate() + 6);
      weekEnd.setHours(23, 59, 59, 999);
      const from = weekCursor < monthStart ? monthStart : weekCursor;
      const to = weekEnd > asOfEnd ? asOfEnd : weekEnd;
      weekly.push({
        start: toIsoDate(from),
        end: toIsoDate(to),
        label: `${dayLabel(from)} – ${dayLabel(to)}`,
        amount: sumInvoices(salesInvoices, from, to),
      });
      weekCursor = new Date(weekCursor);
      weekCursor.setDate(weekCursor.getDate() + 7);
    }

    const monthly = [];
    for (let i = 5; i >= 0; i -= 1) {
      const start = new Date(asOfDate.getFullYear(), asOfDate.getMonth() - i, 1, 0, 0, 0, 0);
      const monthLast = new Date(start.getFullYear(), start.getMonth() + 1, 0, 23, 59, 59, 999);
      const end = monthLast.getTime() > asOfEnd.getTime() ? asOfEnd : monthLast;
      monthly.push({
        month: `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}`,
        label: monthLabel(start),
        amount: sumInvoices(salesInvoices, start, end),
      });
    }

    const dayInvoices = salesInvoices.filter((inv) => matchesWindow(inv, asOfStart, asOfEnd));
    const rankedInvoices = [...dayInvoices]
      .sort((a, b) => coerceNumber(b.totalAmount) - coerceNumber(a.totalAmount))
      .map((inv) => ({
        invoiceNo: inv.invoiceNo,
        customerName: inv.customer?.name || null,
        totalAmount: round2(inv.totalAmount),
        status: inv.status,
      }));
    const top5 = rankedInvoices.slice(0, 5);
    const dayInvoiceIds = dayInvoices.map((inv) => inv.id);
    const topProduct = exportLists ? null : await this._topProduct(dayInvoiceIds);
    const rankedProducts = exportLists ? await this._rankedProducts(dayInvoiceIds) : null;

    const outstandingRows = openInvoices.filter((inv) => matchesWindow(inv, new Date(0), asOfEnd));
    const overdueRows = outstandingRows.filter((inv) => {
      if (!inv.dueDate || new Date(inv.dueDate) >= asOfStart) return false;
      return balanceOf(inv) > 0;
    });
    const overdueCustomers = new Set(overdueRows.map((inv) => inv.customerId));

    const collectible = openInvoices.filter((inv) => isInvoiceCollectible(inv, asOfEnd));
    const collectionRows = aggregateCollectionByCustomer(
      collectible,
      paymentVouchers.map((voucher) => ({
        ...voucher,
        totalAmount: coerceNumber(voucher.totalAmount),
      })),
    );
    const collectionActual = collectionRows.reduce((sum, row) => sum + coerceNumber(row.actual), 0);
    const collectionTarget = collectionRows.reduce((sum, row) => sum + coerceNumber(row.target), 0);
    const collectionPercent = collectionTarget === 0 ? 0 : collectionActual / collectionTarget;

    const asOfMs = asOfStart.getTime();
    const watchRows = openInvoices
      .filter((inv) => inv.dueDate && new Date(inv.dueDate) < riskCutoff)
      .map((inv) => {
        const balance = balanceOf(inv);
        const dueMs = new Date(inv.dueDate).setHours(0, 0, 0, 0);
        return {
          customerId: inv.customerId,
          customerName: inv.customer?.name || '—',
          invoiceId: inv.id,
          invoiceNo: inv.invoiceNo,
          dueDate: toIsoDate(new Date(inv.dueDate)),
          daysPastDue: Math.max(0, Math.floor((asOfMs - dueMs) / 86400000)),
          balance: round2(balance),
        };
      })
      .filter((row) => row.balance > 0)
      .sort((a, b) => b.balance - a.balance || String(a.invoiceNo).localeCompare(String(b.invoiceNo)));

    const firstAt = new Map();
    for (const row of billFirst) noteEarliest(firstAt, row.customerId, row._min?.billDate);
    for (const row of createdFirst) noteEarliest(firstAt, row.customerId, row._min?.createdAt);

    const monthCustomerIds = new Set();
    const billedByCustomer = new Map();
    for (const inv of salesInvoices) {
      if (!matchesWindow(inv, monthStart, asOfEnd)) continue;
      monthCustomerIds.add(inv.customerId);
      const current = billedByCustomer.get(inv.customerId) || {
        customerId: inv.customerId,
        customerName: inv.customer?.name || '—',
        amount: 0,
      };
      if (inv.customer?.name) current.customerName = inv.customer.name;
      current.amount += coerceNumber(inv.totalAmount);
      billedByCustomer.set(inv.customerId, current);
    }

    let newCustomers = 0;
    let returningCustomers = 0;
    for (const customerId of monthCustomerIds) {
      const first = firstAt.get(customerId);
      if (first == null) continue;
      if (first >= monthStart.getTime() && first <= asOfEnd.getTime()) newCustomers += 1;
      else if (first < monthStart.getTime()) returningCustomers += 1;
    }

    const rankedCustomers = [...billedByCustomer.values()]
      .map((row) => ({ ...row, amount: round2(row.amount) }))
      .sort((a, b) => b.amount - a.amount || a.customerName.localeCompare(b.customerName));
    const topCustomers = rankedCustomers.slice(0, LIST_CAP);

    const poRows = purchaseOrders.map((po) => ({
      id: po.id,
      number: po.poNumber,
      supplier: po.vendor?.name || '—',
      totalValue: round2(po.totalValue),
      pendingValue: round2(poPendingValue(po)),
      expectedDeliveryDate: po.expectedDeliveryDate ? toIsoDate(new Date(po.expectedDeliveryDate)) : null,
      status: po.status,
      statusLabel: getPoStageLabel(po.status),
    }));
    const expectedThisWeek = purchaseOrders.filter((po) => {
      if (!po.expectedDeliveryDate) return false;
      const when = new Date(po.expectedDeliveryDate);
      return when >= week.monday && when <= week.sunday;
    }).length;

    const shortageSorted = [...rxShortages, ...stockShortages]
      .sort((a, b) => coerceNumber(b.gap) - coerceNumber(a.gap) || coerceNumber(a.specQty) - coerceNumber(b.specQty));
    const shortages = shortageSorted.slice(0, LIST_CAP);

    const labMap = Object.fromEntries(labGroups.map((group) => {
      const raw = group._count;
      const count = typeof raw === 'number' ? raw : (raw?._all || 0);
      return [group.status, count];
    }));
    const labCount = (status) => labMap[status] || 0;

    const sales = {
      today,
      yesterday: yesterdaySales,
      todayChangePercent: percentChange(today, yesterdaySales),
      thisMonth,
      lastMonth: lastMonthSales,
      monthChangePercent: percentChange(thisMonth, lastMonthSales),
      chart: { daily, weekly, monthly },
      top5: exportLists ? rankedInvoices : top5,
      topProduct: exportLists ? (rankedProducts[0] || null) : topProduct,
      ...(exportLists ? { products: rankedProducts } : {}),
    };

    return {
      asOf: asOfStr,
      sales,
      todaySales: today,
      top5Sales: top5,
      topProduct,
      outstanding: { amount: outstandingFromRows(outstandingRows) },
      collection: {
        actual: round2(collectionActual),
        target: round2(collectionTarget),
        percent: round4(collectionPercent),
      },
      overdue: {
        amount: round2(overdueRows.reduce((sum, inv) => sum + balanceOf(inv), 0)),
        customers: overdueCustomers.size,
      },
      watchlist: {
        total: watchRows.length,
        rows: exportLists ? watchRows : watchRows.slice(0, WATCHLIST_CAP),
      },
      customers: {
        active: activeCustomers,
        new: newCustomers,
        returning: returningCustomers,
        top: exportLists ? rankedCustomers : topCustomers,
        topTotal: rankedCustomers.length,
      },
      rxThisMonth,
      ordersThisMonth,
      averageOrderValue: ordersThisMonth > 0 ? round2(thisMonth / ordersThisMonth) : 0,
      cancelledOrders,
      stock: {
        productCount: inventoryDash?.productCount || 0,
        units: inventoryDash?.totalStockUnits || 0,
        low: (rxAlertCounts?.lowStockCount || 0) + (stockAlertCounts?.lowStockCount || 0),
        out: (rxAlertCounts?.outOfStockCount || 0) + (stockAlertCounts?.outOfStockCount || 0),
        over: (rxAlertCounts?.overStockCount || 0) + (stockAlertCounts?.overStockCount || 0),
        shortages: exportLists ? shortageSorted : shortages,
        shortageTotal: shortageSorted.length,
      },
      purchaseOrders: {
        count: purchaseOrders.length,
        pendingValue: round2(purchaseOrders.reduce((sum, po) => sum + poPendingValue(po), 0)),
        expectedThisWeek,
        rows: exportLists ? poRows : poRows.slice(0, LIST_CAP),
      },
      delivery: {
        dueToday,
        overdue: deliveryOverdue,
        urgent: urgentOrders,
      },
      lab: {
        draft: labCount('DRAFT'),
        poRaised: labCount('PO_RAISED'),
        preQc: labCount('PRE_QC'),
        fitting: labCount('FITTING_READY') + labCount('IN_FITTING') + labCount('ON_HOLD'),
        postQc: labCount('AWAITING_QUALITY'),
        dispatchReady: labCount('READY_FOR_DISPATCH'),
        dispatched: labCount('DISPATCHED'),
      },
    };
  }
}

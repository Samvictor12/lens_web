import prisma from '../config/prisma.js';
import { APIError } from '../middleware/errorHandler.js';
import { logCreate, logUpdate, logDelete } from '../utils/auditLogger.js';
import { logDatabaseError, logNotFoundError, logBusinessError } from '../utils/errorLogger.js';
import { postInvoice, reverseInvoice } from './accountingService.js';
import { parseInvoiceCalendarDate, todayLocalNoon } from '../utils/calendarDate.js';
import { isInvoiceCollectible } from './collectionByCustomer.js';

export { parseInvoiceCalendarDate };

function parseTaxPercent(value) {
  const n = parseFloat(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100) / 100;
}

/** Sum additional charges — sale orders store `{ name, value }`; tolerate legacy `amount`. */
function sumAdditionalPrice(additionalPrice) {
  if (!Array.isArray(additionalPrice)) return 0;
  return additionalPrice.reduce(
    (sum, x) => sum + (parseFloat(x?.value ?? x?.amount) || 0),
    0
  );
}

/** Taxable line total for one sale order (matches SaleOrderForm & Billing.constants orderTotal). */
function saleOrderTaxableTotal(o) {
  const lensPrice = o.lensPrice || 0;
  const extras =
    (o.fittingPrice || 0) +
    (o.tintingPrice || 0) +
    (o.rightEyeExtra || 0) +
    (o.leftEyeExtra || 0);
  const discountAmt = lensPrice * ((o.discount || 0) / 100);
  return lensPrice - discountAmt + extras + sumAdditionalPrice(o.additionalPrice);
}

function calcInvoiceTaxFromCompany(taxableAmount, companySettings) {
  const attrs =
    companySettings?.customAttributes && typeof companySettings.customAttributes === 'object'
      ? companySettings.customAttributes
      : {};
  const gstPercent = parseTaxPercent(attrs.gstPercent ?? attrs.invoiceGstPercent ?? 0);
  const sgstPercent = parseTaxPercent(attrs.sgstPercent ?? attrs.invoiceSgstPercent ?? 0);
  const taxable = Math.round((Number(taxableAmount) || 0) * 100) / 100;
  const gstAmount = Math.round(taxable * (gstPercent / 100) * 100) / 100;
  const sgstAmount = Math.round(taxable * (sgstPercent / 100) * 100) / 100;
  const taxAmount = Math.round((gstAmount + sgstAmount) * 100) / 100;
  const totalAmount = Math.round((taxable + taxAmount) * 100) / 100;
  return {
    taxableAmount: taxable,
    gstPercent,
    sgstPercent,
    gstAmount,
    sgstAmount,
    taxAmount,
    totalAmount,
  };
}

/** Bill date: parsed value, else today at local noon. Throws on an unparseable non-empty value. */
export function resolveInvoiceBillDate(billDate) {
  const parsed = parseInvoiceCalendarDate(billDate);
  if (billDate !== undefined && billDate !== null && String(billDate).trim() !== '' && !parsed) {
    throw new APIError('Invalid bill date', 400, 'INVALID_BILL_DATE');
  }
  if (parsed) return parsed;
  return todayLocalNoon();
}

/** Due date: parsed override, else billDate + credit_days. Throws on an unparseable non-empty value. */
export function resolveInvoiceDueDate(dueDate, billDate, creditDays) {
  const parsed = parseInvoiceCalendarDate(dueDate);
  if (dueDate !== undefined && dueDate !== null && String(dueDate).trim() !== '' && !parsed) {
    throw new APIError('Invalid due date', 400, 'INVALID_DUE_DATE');
  }
  if (parsed) return parsed;
  const due = new Date(billDate);
  const days = Number.isFinite(Number(creditDays)) ? Number(creditDays) : 0;
  due.setDate(due.getDate() + days);
  return due;
}

/** Delivered SOs not yet on an issued invoice — shown on Awaiting tab. */
const AWAITING_TAB_INVOICE_OR = [
  { invoiceId: null },
  { invoice: { status: 'CANCELLED' } },
  { invoice: { status: 'DRAFT' } },
];

/** Delivered SOs with no active bill — used when creating a new invoice. */
const UNBILLED_SO_INVOICE_OR = [
  { invoiceId: null },
  { invoice: { status: 'CANCELLED' } },
];

/** Prisma where for invoices billed in a calendar window (billDate, else createdAt). */
function invoiceBillDateRangeFilter(dateWindow) {
  if (!dateWindow || !Object.keys(dateWindow).length) return {};
  return {
    OR: [
      { billDate: dateWindow },
      { AND: [{ billDate: null }, { createdAt: dateWindow }] },
    ],
  };
}

/**
 * Invoice Service
 * Handles business logic for combining delivered sale orders into invoices/bills.
 *
 * Flow:
 *   SaleOrder(DELIVERED) ─── grouped into ──► Invoice(DRAFT → ISSUED → PARTIALLY_PAID → PAID)
 *                                                              │
 *                                                              ▼
 *                                                    SaleOrder(INVOICED → COMPLETED on full payment)
 */
export class InvoiceService {

  // ──────────────────────────────────────────────────────────
  // Auto-number generation
  // ──────────────────────────────────────────────────────────
  async generateInvoiceNo(db = prisma) {
    const year = new Date().getFullYear();
    const prefix = `INV-${year}-`;
    const last = await db.invoice.findFirst({
      where: { invoiceNo: { startsWith: prefix } },
      orderBy: { invoiceNo: 'desc' },
    });
    const next = last ? parseInt(last.invoiceNo.split('-')[2]) + 1 : 1;
    return `${prefix}${String(next).padStart(4, '0')}`;
  }

  // ──────────────────────────────────────────────────────────
  // Create invoice from delivered sale orders
  // ──────────────────────────────────────────────────────────
  async createInvoice({ saleOrderIds, dueDate, notes, billDate }, userId, req = null) {
    try {
      if (!saleOrderIds?.length) {
        throw new APIError('At least one sale order is required', 400, 'NO_ORDERS');
      }

      const uniqueIds = [...new Set(saleOrderIds.map(Number))];

      // All validation + writes happen in one transaction so a concurrent/duplicate
      // create cannot commit an invoice and then return ALREADY_INVOICED (or leave orphans).
      const invoice = await prisma.$transaction(async (tx) => {
        const orders = await tx.saleOrder.findMany({
          where: { id: { in: uniqueIds }, deleteStatus: false },
          include: {
            customer: { select: { id: true, name: true, code: true } },
            invoice: { select: { status: true } },
          },
        });

        if (orders.length !== uniqueIds.length) {
          throw new APIError('One or more sale orders not found', 404, 'ORDERS_NOT_FOUND');
        }

        const nonDelivered = orders.filter((o) => o.status !== 'DELIVERED');
        if (nonDelivered.length) {
          throw new APIError(
            `Sale orders must be DELIVERED before billing. Not ready: ${nonDelivered.map((o) => `${o.orderNo} (${o.status})`).join(', ')}`,
            400,
            'ORDERS_NOT_DELIVERED'
          );
        }

        const customerIds = [...new Set(orders.map((o) => o.customerId))];
        if (customerIds.length > 1) {
          throw new APIError(
            'All sale orders in an invoice must belong to the same customer',
            400,
            'MULTIPLE_CUSTOMERS'
          );
        }

        const alreadyBilled = orders.filter(
          (o) => o.invoiceId !== null && o.invoice?.status !== 'CANCELLED'
        );
        if (alreadyBilled.length) {
          throw new APIError(
            `Some orders are already on an invoice: ${alreadyBilled.map((o) => o.orderNo).join(', ')}`,
            400,
            'ALREADY_INVOICED'
          );
        }

        const customerId = customerIds[0];
        const customer = await tx.customer.findUnique({
          where: { id: customerId },
          select: { id: true, code: true, ledgerId: true, credit_days: true },
        });
        if (!customer) throw new APIError('Customer not found', 404, 'CUSTOMER_NOT_FOUND');

        const taxableSubtotal = orders.reduce(
          (sum, o) => sum + saleOrderTaxableTotal(o),
          0
        );

        const companySettings = await tx.companySettings.findFirst();
        const taxBreakdown = calcInvoiceTaxFromCompany(taxableSubtotal, companySettings);
        const invoicedTotal = taxBreakdown.totalAmount;
        const taxAmount = taxBreakdown.taxAmount;
        const invoiceNo = await this.generateInvoiceNo(tx);

        const resolvedBillDate = resolveInvoiceBillDate(billDate);
        const resolvedDueDate = resolveInvoiceDueDate(dueDate, resolvedBillDate, customer.credit_days ?? 0);

        const taxNoteParts = [];
        if (taxBreakdown.gstPercent > 0 || taxBreakdown.sgstPercent > 0) {
          taxNoteParts.push(
            `Tax: GST ${taxBreakdown.gstPercent}% = ${taxBreakdown.gstAmount.toFixed(2)}, SGST ${taxBreakdown.sgstPercent}% = ${taxBreakdown.sgstAmount.toFixed(2)}`
          );
        }
        const mergedNotes = [notes || null, ...taxNoteParts].filter(Boolean).join('\n') || null;

        const created = await tx.invoice.create({
          data: {
            invoiceNo,
            customerId,
            totalAmount: invoicedTotal,
            taxAmount,
            paidAmount: 0,
            billDate: resolvedBillDate,
            dueDate: resolvedDueDate,
            status: 'DRAFT',
            notes: mergedNotes,
            createdBy: userId,
            updatedBy: userId,
          },
        });

        // Only claim orders that are still unbilled / on a cancelled invoice.
        // If another request already claimed them, count < expected → rollback this invoice.
        const linked = await tx.saleOrder.updateMany({
          where: {
            id: { in: uniqueIds },
            deleteStatus: false,
            OR: [
              { invoiceId: null },
              { invoice: { status: 'CANCELLED' } },
            ],
          },
          data: { invoiceId: created.id, updatedBy: userId },
        });

        if (linked.count !== uniqueIds.length) {
          throw new APIError(
            `Some orders are already on an invoice: ${orders.map((o) => o.orderNo).join(', ')}`,
            400,
            'ALREADY_INVOICED'
          );
        }

        await tx.customer.update({
          where: { id: customerId },
          data: {
            reserved_amount: { decrement: invoicedTotal },
            outstanding_credit: { increment: invoicedTotal },
          },
        });

        return { created, invoiceNo, customerId, totalAmount: invoicedTotal };
      });

      await logCreate({
        userId,
        entity: 'Invoice',
        entityId: invoice.created.id,
        newValues: { invoiceNo: invoice.invoiceNo, customerId: invoice.customerId, totalAmount: invoice.totalAmount, saleOrderIds: uniqueIds },
        req,
        metadata: { operation: 'createInvoice' },
      }).catch(() => {});

      return this.getInvoiceById(invoice.created.id);
    } catch (error) {
      if (error instanceof APIError) throw error;
      await logDatabaseError({ error, userId, req, metadata: { operation: 'createInvoice' } }).catch(() => {});
      throw new APIError('Failed to create invoice', 500, 'CREATE_INVOICE_ERROR');
    }
  }

  // ──────────────────────────────────────────────────────────
  // Get single invoice by ID
  // ──────────────────────────────────────────────────────────
  async getInvoiceById(id) {
    const invoice = await prisma.invoice.findUnique({
      where: { id },
      include: {
        customer: {
          select: {
            id: true, code: true, name: true, shopname: true, phone: true, alternatephone: true,
            address: true, city: true, state: true, pincode: true, gstin: true,
            credit_days: true, credit_limit: true,
          },
        },
        saleOrders: {
          where: { deleteStatus: false },
          select: {
            id: true, orderNo: true, status: true, orderDate: true, customerRefNo: true, mrdRefNo: true,
            rightEye: true, leftEye: true,
            rightSpherical: true, rightCylindrical: true, rightAxis: true, rightAdd: true, rightDia: true,
            leftSpherical: true, leftCylindrical: true, leftAxis: true, leftAdd: true, leftDia: true,
            lensPrice: true, fittingPrice: true, tintingPrice: true,
            rightEyeExtra: true, leftEyeExtra: true, discount: true, additionalPrice: true,
            lensProduct: {
              select: {
                lens_name: true,
                product_code: true,
                range_text: true,
                brand: { select: { name: true } },
              },
            },
            coating: { select: { name: true } },
            category: { select: { name: true } },
            fitting: { select: { name: true } },
            tinting: { select: { name: true } },
            dia: { select: { name: true } },
          },
        },
        payments: { orderBy: { createdAt: 'asc' } },
        createdByUser: { select: { id: true, name: true } },
        updatedByUser: { select: { id: true, name: true } },
      },
    });

    if (!invoice || invoice.deleteStatus) {
      throw new APIError('Invoice not found', 404, 'INVOICE_NOT_FOUND');
    }

    // Attach company settings for Tax Invoice print/preview (PAN/bank via customAttributes)
    const company = await prisma.companySettings.findFirst();
    return { ...invoice, company: company || null };
  }

  // ──────────────────────────────────────────────────────────
  // List invoices with filters + pagination
  // ──────────────────────────────────────────────────────────
  async getInvoices({ page = 1, limit = 20, customerId, status, search, startDate, endDate, productId } = {}) {
    const skip = (page - 1) * limit;
    const statusFilter =
      status === 'outstanding'
        ? { status: { in: ['ISSUED', 'PARTIALLY_PAID'] } }
        : status
          ? { status }
          : {};
    const where = {
      deleteStatus: false,
      ...(customerId && { customerId: parseInt(customerId) }),
      ...statusFilter,
      ...(productId && {
        saleOrders: { some: { lens_id: parseInt(productId) } },
      }),
      ...(search && {
        OR: [
          { invoiceNo: { contains: search, mode: 'insensitive' } },
          { customer: { name: { contains: search, mode: 'insensitive' } } },
          { customer: { code: { contains: search, mode: 'insensitive' } } },
        ],
      }),
      ...(startDate || endDate ? {
        createdAt: {
          ...(startDate && { gte: new Date(startDate) }),
          ...(endDate && { lte: new Date(new Date(endDate).setHours(23, 59, 59, 999)) }),
        },
      } : {}),
    };

    const [data, total] = await Promise.all([
      prisma.invoice.findMany({
        where,
        skip,
        take: parseInt(limit),
        orderBy: { createdAt: 'desc' },
        include: {
          customer: { select: { id: true, code: true, name: true } },
          _count: { select: { saleOrders: true, payments: true } },
        },
      }),
      prisma.invoice.count({ where }),
    ]);

    return { data, pagination: { page: parseInt(page), limit: parseInt(limit), total, totalPages: Math.ceil(total / limit) } };
  }

  // ──────────────────────────────────────────────────────────
  // Record a payment against an invoice
  // ──────────────────────────────────────────────────────────
  async recordPayment() {
    throw new APIError(
      'Per-invoice payment API is deprecated. Use POST /api/customer-payments instead.',
      410,
      'DEPRECATED_USE_CUSTOMER_PAYMENTS'
    );
  }

  // ──────────────────────────────────────────────────────────
  // Update DRAFT invoice — due date, notes, sale order lines
  // ──────────────────────────────────────────────────────────
  async updateInvoice(invoiceId, { dueDate, notes, saleOrderIds, billDate }, userId, req = null) {
    try {
      if (!saleOrderIds?.length) {
        throw new APIError('At least one sale order is required', 400, 'NO_ORDERS');
      }

      const uniqueIds = [...new Set(saleOrderIds.map(Number))];

      await prisma.$transaction(async (tx) => {
        const invoice = await tx.invoice.findUnique({
          where: { id: invoiceId },
          include: {
            saleOrders: {
              where: { deleteStatus: false },
              select: {
                id: true,
                orderNo: true,
                status: true,
                customerId: true,
                lensPrice: true,
                fittingPrice: true,
                tintingPrice: true,
                rightEyeExtra: true,
                leftEyeExtra: true,
                discount: true,
                additionalPrice: true,
              },
            },
          },
        });

        if (!invoice || invoice.deleteStatus) {
          throw new APIError('Invoice not found', 404, 'INVOICE_NOT_FOUND');
        }
        if (invoice.status !== 'DRAFT') {
          throw new APIError('Only DRAFT invoices can be edited', 400, 'NOT_EDITABLE');
        }
        if ((invoice.paidAmount || 0) > 0.01) {
          throw new APIError('Cannot edit an invoice with recorded payments', 400, 'HAS_PAYMENTS');
        }

        const currentIds = new Set(invoice.saleOrders.map((o) => o.id));
        const newIdSet = new Set(uniqueIds);
        const addedIds = uniqueIds.filter((id) => !currentIds.has(id));
        const removedIds = [...currentIds].filter((id) => !newIdSet.has(id));

        const orders = await tx.saleOrder.findMany({
          where: { id: { in: uniqueIds }, deleteStatus: false },
          include: { invoice: { select: { id: true, status: true } } },
        });

        if (orders.length !== uniqueIds.length) {
          throw new APIError('One or more sale orders not found', 404, 'ORDERS_NOT_FOUND');
        }

        const wrongCustomer = orders.filter((o) => o.customerId !== invoice.customerId);
        if (wrongCustomer.length) {
          throw new APIError('All sale orders must belong to the invoice customer', 400, 'MULTIPLE_CUSTOMERS');
        }

        const nonDelivered = orders.filter((o) => o.status !== 'DELIVERED' && !currentIds.has(o.id));
        if (nonDelivered.length) {
          throw new APIError(
            `Sale orders must be DELIVERED before billing: ${nonDelivered.map((o) => o.orderNo).join(', ')}`,
            400,
            'ORDERS_NOT_DELIVERED'
          );
        }

        const alreadyBilled = orders.filter(
          (o) =>
            addedIds.includes(o.id) &&
            o.invoiceId !== null &&
            o.invoiceId !== invoiceId &&
            o.invoice?.status !== 'CANCELLED'
        );
        if (alreadyBilled.length) {
          throw new APIError(
            `Some orders are already on another invoice: ${alreadyBilled.map((o) => o.orderNo).join(', ')}`,
            400,
            'ALREADY_INVOICED'
          );
        }

        if (removedIds.length) {
          await tx.saleOrder.updateMany({
            where: { id: { in: removedIds }, invoiceId },
            data: { invoiceId: null, status: 'DELIVERED', updatedBy: userId },
          });
        }

        if (addedIds.length) {
          const linked = await tx.saleOrder.updateMany({
            where: {
              id: { in: addedIds },
              deleteStatus: false,
              OR: [{ invoiceId: null }, { invoice: { status: 'CANCELLED' } }],
            },
            data: { invoiceId, updatedBy: userId },
          });
          if (linked.count !== addedIds.length) {
            throw new APIError('Some orders could not be added to this invoice', 400, 'ALREADY_INVOICED');
          }
        }

        const taxableSubtotal = orders.reduce((sum, o) => sum + saleOrderTaxableTotal(o), 0);
        const companySettings = await tx.companySettings.findFirst();
        const taxBreakdown = calcInvoiceTaxFromCompany(taxableSubtotal, companySettings);
        const newTotal = taxBreakdown.totalAmount;
        const oldTotal = parseFloat(invoice.totalAmount) || 0;
        const delta = Math.round((newTotal - oldTotal) * 100) / 100;

        const customer = await tx.customer.findUnique({
          where: { id: invoice.customerId },
          select: { credit_days: true },
        });
        const resolvedBillDate = billDate !== undefined && billDate !== null && String(billDate).trim() !== ''
          ? resolveInvoiceBillDate(billDate)
          : (invoice.billDate || resolveInvoiceBillDate());
        const resolvedDueDate = resolveInvoiceDueDate(dueDate, resolvedBillDate, customer?.credit_days ?? 0);

        const taxNoteParts = [];
        if (taxBreakdown.gstPercent > 0 || taxBreakdown.sgstPercent > 0) {
          taxNoteParts.push(
            `Tax: GST ${taxBreakdown.gstPercent}% = ${taxBreakdown.gstAmount.toFixed(2)}, SGST ${taxBreakdown.sgstPercent}% = ${taxBreakdown.sgstAmount.toFixed(2)}`
          );
        }
        const mergedNotes = [notes || null, ...taxNoteParts].filter(Boolean).join('\n') || null;

        await tx.invoice.update({
          where: { id: invoiceId },
          data: {
            billDate: resolvedBillDate,
            dueDate: resolvedDueDate,
            notes: mergedNotes,
            totalAmount: newTotal,
            taxAmount: taxBreakdown.taxAmount,
            updatedBy: userId,
          },
        });

        if (Math.abs(delta) > 0.01) {
          await tx.customer.update({
            where: { id: invoice.customerId },
            data: {
              reserved_amount: { decrement: delta },
              outstanding_credit: { increment: delta },
            },
          });
        }
      });

      await logUpdate({
        userId,
        entity: 'Invoice',
        entityId: invoiceId,
        oldValues: {},
        newValues: { saleOrderIds: uniqueIds, billDate, dueDate, notes },
        req,
        metadata: { operation: 'updateInvoice' },
      }).catch(() => {});

      return this.getInvoiceById(invoiceId);
    } catch (error) {
      if (error instanceof APIError) throw error;
      await logDatabaseError({ error, userId, req, metadata: { operation: 'updateInvoice', invoiceId } }).catch(() => {});
      throw new APIError('Failed to update invoice', 500, 'UPDATE_INVOICE_ERROR');
    }
  }

  // ──────────────────────────────────────────────────────────
  // Cancel invoice — unlinks sale orders (returns them to DELIVERED)
  // ──────────────────────────────────────────────────────────
  async cancelInvoice(invoiceId, userId, req = null) {
    try {
      const invoice = await prisma.invoice.findUnique({
        where: { id: invoiceId },
        include: {
          saleOrders: { select: { id: true } },
          customer: { select: { id: true, code: true, ledgerId: true } },
        },
      });

      if (!invoice || invoice.deleteStatus) {
        throw new APIError('Invoice not found', 404, 'INVOICE_NOT_FOUND');
      }

      if (invoice.status === 'PAID') {
        throw new APIError('Cannot cancel a fully paid invoice', 400, 'INVOICE_PAID');
      }

      if ((invoice.paidAmount || 0) > 0) {
        throw new APIError(
          'Cannot cancel an invoice with recorded payments. Reverse payments in Accounting first.',
          400,
          'INVOICE_HAS_PAYMENTS'
        );
      }

      if (invoice.status === 'CANCELLED') {
        throw new APIError('Invoice is already cancelled', 400, 'ALREADY_CANCELLED');
      }

      const saleOrderIds = invoice.saleOrders.map(s => s.id);

      await prisma.$transaction(async (tx) => {
        // Return SOs to DELIVERED status so they can be re-invoiced,
        // but keep invoiceId intact so the cancelled invoice retains its SO history for review.
        if (saleOrderIds.length) {
          await tx.saleOrder.updateMany({
            where: { id: { in: saleOrderIds } },
            data: { status: 'DELIVERED', updatedBy: userId },
          });
        }

        await tx.invoice.update({
          where: { id: invoiceId },
          data: { status: 'CANCELLED', updatedBy: userId },
        });

        // Reverse the reserve→outstanding move: move unpaid amount back to reserved_amount
        const unpaidAmount = Math.max(0, invoice.totalAmount - (invoice.paidAmount || 0));
        if (unpaidAmount > 0) {
          await tx.customer.update({
            where: { id: invoice.customerId },
            data: {
              outstanding_credit: { decrement: unpaidAmount },
              reserved_amount: { increment: unpaidAmount },
            },
          });
        }

        // Reverse accounting if invoice was already posted (ISSUED or PARTIALLY_PAID)
        if (['ISSUED', 'PARTIALLY_PAID'].includes(invoice.status)) {
          await reverseInvoice(tx, {
            invoiceId,
            invoiceNo: invoice.invoiceNo,
            totalAmount: invoice.totalAmount,
            taxAmount: invoice.taxAmount,
            customer: invoice.customer,
          }, userId);
        }
      });

      await logUpdate({
        userId,
        entity: 'Invoice',
        entityId: invoiceId,
        oldValues: { status: invoice.status },
        newValues: { status: 'CANCELLED' },
        req,
        metadata: { operation: 'cancelInvoice', releasedOrders: saleOrderIds },
      });

      return this.getInvoiceById(invoiceId);
    } catch (error) {
      if (error instanceof APIError) throw error;
      await logDatabaseError({ error, userId, req, metadata: { operation: 'cancelInvoice', invoiceId } }).catch(() => {});
      throw new APIError('Failed to cancel invoice', 500, 'CANCEL_INVOICE_ERROR');
    }
  }

  // ──────────────────────────────────────────────────────────
  // Issue invoice (DRAFT → ISSUED)
  // ──────────────────────────────────────────────────────────
  async issueInvoice(invoiceId, userId, req = null) {
    try {
      const invoice = await prisma.invoice.findUnique({ where: { id: invoiceId } });

      if (!invoice || invoice.deleteStatus) {
        throw new APIError('Invoice not found', 404, 'INVOICE_NOT_FOUND');
      }

      if (invoice.status !== 'DRAFT') {
        throw new APIError(`Invoice is already ${invoice.status}`, 400, 'INVALID_STATUS_TRANSITION');
      }

      const customer = await prisma.customer.findUnique({
        where: { id: invoice.customerId },
        select: { id: true, code: true, ledgerId: true },
      });
      if (!customer) throw new APIError('Customer not found', 404, 'CUSTOMER_NOT_FOUND');

      const updated = await prisma.$transaction(async (tx) => {
        const issued = await tx.invoice.update({
          where: { id: invoiceId },
          data: { status: 'ISSUED', updatedBy: userId },
        });

        await tx.saleOrder.updateMany({
          where: { invoiceId, deleteStatus: false },
          data: { status: 'INVOICED', updatedBy: userId },
        });

        await postInvoice(tx, {
          invoiceId,
          invoiceNo: invoice.invoiceNo,
          totalAmount: invoice.totalAmount,
          taxAmount: invoice.taxAmount,
          customer,
          transactionDate: invoice.billDate || invoice.createdAt,
        }, userId);

        return issued;
      });

      await logUpdate({
        userId, entity: 'Invoice', entityId: invoiceId,
        oldValues: { status: 'DRAFT' }, newValues: { status: 'ISSUED' },
        req, metadata: { operation: 'issueInvoice' },
      });

      return this.getInvoiceById(updated.id);
    } catch (error) {
      if (error instanceof APIError) throw error;
      throw new APIError('Failed to issue invoice', 500, 'ISSUE_INVOICE_ERROR');
    }
  }

  // ──────────────────────────────────────────────────────────
  // Get ALL delivered, un-billed orders — for the billing screen
  // ──────────────────────────────────────────────────────────
  async getAllDispatchedOrders({ page = 1, limit = 20, search, customerId, productId } = {}) {
    const skip = (page - 1) * limit;

    const where = {
      status: 'DELIVERED',
      deleteStatus: false,
      AND: [
        {
          OR: AWAITING_TAB_INVOICE_OR,
        },
      ],
      ...(customerId && { customerId: parseInt(customerId) }),
      ...(productId && { lens_id: parseInt(productId) }),
    };

    if (search) {
      where.AND.push({
        OR: [
          { orderNo: { contains: search, mode: 'insensitive' } },
          { customerRefNo: { contains: search, mode: 'insensitive' } },
          { customer: { name: { contains: search, mode: 'insensitive' } } },
          { customer: { code: { contains: search, mode: 'insensitive' } } },
        ],
      });
    }

    const [data, total] = await Promise.all([
      prisma.saleOrder.findMany({
        where,
        skip,
        take: parseInt(limit),
        orderBy: { orderDate: 'desc' },
        select: {
          id: true, orderNo: true, orderDate: true, status: true, customerRefNo: true,
          lensPrice: true, fittingPrice: true, tintingPrice: true,
          rightEyeExtra: true, leftEyeExtra: true, discount: true, additionalPrice: true,
          customer: { select: { id: true, name: true, code: true, phone: true } },
          lensProduct: { select: { lens_name: true } },
          coating: { select: { name: true } },
          category: { select: { name: true } },
        },
      }),
      prisma.saleOrder.count({ where }),
    ]);

    return {
      data,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  // ──────────────────────────────────────────────────────────
  // Aggregated stats for Billing and invoicing KPIs (filter-scoped)
  // ──────────────────────────────────────────────────────────
  async getStats({ startDate, endDate, customerId, productId } = {}) {
    const cid = customerId ? parseInt(customerId) : null;
    const pid = productId ? parseInt(productId) : null;

    const createdAt = {};
    if (startDate) {
      const from = new Date(startDate);
      from.setHours(0, 0, 0, 0);
      createdAt.gte = from;
    }
    if (endDate) {
      const to = new Date(endDate);
      to.setHours(23, 59, 59, 999);
      createdAt.lte = to;
    }

    const productInvoiceFilter = pid
      ? { saleOrders: { some: { lens_id: pid } } }
      : {};
    const productSoFilter = pid ? { lens_id: pid } : {};

    const invoiceBase = {
      deleteStatus: false,
      ...(cid && { customerId: cid }),
      ...productInvoiceFilter,
    };

    const billedWhere = {
      ...invoiceBase,
      status: { not: 'CANCELLED' },
      ...invoiceBillDateRangeFilter(createdAt),
    };

    const outstandingWhere = {
      ...invoiceBase,
      status: { in: ['ISSUED', 'PARTIALLY_PAID'] },
    };

    const targetDueCap = new Date();
    targetDueCap.setHours(23, 59, 59, 999);
    if (endDate) {
      const filterEnd = new Date(endDate);
      filterEnd.setHours(23, 59, 59, 999);
      if (filterEnd < targetDueCap) targetDueCap.setTime(filterEnd.getTime());
    }

    const targetWhere = {
      ...invoiceBase,
      status: { in: ['ISSUED', 'PARTIALLY_PAID'] },
    };

    const awaitingWhere = {
      status: 'DELIVERED',
      deleteStatus: false,
      ...(cid && { customerId: cid }),
      ...productSoFilter,
      OR: AWAITING_TAB_INVOICE_OR,
    };

    const paymentDateFilter = Object.keys(createdAt).length
      ? { paymentDate: createdAt }
      : {};
    const paymentBase = {
      delete_status: false,
      cancelledStatus: false,
      ...(cid && { customerId: cid }),
      ...paymentDateFilter,
      ...(pid
        ? {
            items: {
              some: {
                invoice: { saleOrders: { some: { lens_id: pid } } },
              },
            },
          }
        : {}),
    };

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayEnd = new Date();
    todayEnd.setHours(23, 59, 59, 999);
    const todayPaymentWhere = {
      delete_status: false,
      cancelledStatus: false,
      ...(cid && { customerId: cid }),
      paymentDate: { gte: todayStart, lte: todayEnd },
      ...(pid
        ? {
            items: {
              some: {
                invoice: { saleOrders: { some: { lens_id: pid } } },
              },
            },
          }
        : {}),
    };

    const [
      total,
      grouped,
      outstandingRows,
      targetRows,
      awaitingBills,
      billingAgg,
      collectionAgg,
      todayCollectionAgg,
    ] = await Promise.all([
      prisma.invoice.count({ where: invoiceBase }),
      prisma.invoice.groupBy({
        by: ['status'],
        where: invoiceBase,
        _count: { id: true },
      }),
      prisma.invoice.findMany({
        where: outstandingWhere,
        select: { totalAmount: true, paidAmount: true },
      }),
      prisma.invoice.findMany({
        where: targetWhere,
        select: {
          totalAmount: true,
          paidAmount: true,
          billDate: true,
          dueDate: true,
          customer: { select: { credit_days: true } },
        },
      }),
      prisma.saleOrder.count({ where: awaitingWhere }),
      prisma.invoice.aggregate({
        where: billedWhere,
        _sum: { totalAmount: true },
      }),
      prisma.customerPaymentVoucher.aggregate({
        where: paymentBase,
        _sum: { totalAmount: true },
      }),
      prisma.customerPaymentVoucher.aggregate({
        where: todayPaymentWhere,
        _sum: { totalAmount: true },
      }),
    ]);

    const byStatus = {};
    for (const g of grouped) byStatus[g.status] = g._count.id;

    const outstanding = outstandingRows.reduce(
      (s, inv) => s + Math.max(0, (inv.totalAmount || 0) - (inv.paidAmount || 0)),
      0
    );
    const targetCollection = targetRows
      .filter((inv) => isInvoiceCollectible(inv, targetDueCap))
      .reduce(
        (s, inv) => s + Math.max(0, (inv.totalAmount || 0) - (inv.paidAmount || 0)),
        0
      );

    const pending =
      (byStatus['DRAFT'] || 0) +
      (byStatus['ISSUED'] || 0) +
      (byStatus['PARTIALLY_PAID'] || 0);
    const paid = byStatus['PAID'] || 0;

    const totalBilling = billingAgg._sum.totalAmount || 0;
    const totalCollection = parseFloat(collectionAgg._sum.totalAmount || 0);
    const todayCollection = parseFloat(todayCollectionAgg._sum.totalAmount || 0);
    const draftedInvoiceCount = byStatus['DRAFT'] || 0;

    return {
      total,
      pending,
      paid,
      outstanding: Math.round(outstanding * 100) / 100,
      byStatus,
      draftedInvoiceCount,
      totalBilling: Math.round(totalBilling * 100) / 100,
      awaitingBills,
      targetCollection: Math.round(targetCollection * 100) / 100,
      totalCollection: Math.round(totalCollection * 100) / 100,
      todayCollection: Math.round(todayCollection * 100) / 100,
    };
  }

  // ──────────────────────────────────────────────────────────
  // Distinct customers who have DELIVERED un-billed orders
  // ──────────────────────────────────────────────────────────
  async getAwaitingInvoiceCustomers() {
    const rows = await prisma.saleOrder.findMany({
      where: {
        status: 'DELIVERED',
        deleteStatus: false,
        OR: AWAITING_TAB_INVOICE_OR,
      },
      select: {
        customerId: true,
        customer: {
          select: { id: true, name: true, shopname: true, code: true, credit_days: true },
        },
      },
      distinct: ['customerId'],
      orderBy: { customerId: 'asc' },
    });

    return rows
      .filter((r) => r.customer)
      .map((r) => ({
        id: r.customer.id,
        name: r.customer.name,
        shopname: r.customer.shopname || null,
        code: r.customer.code || null,
        creditDays: r.customer.credit_days ?? 0,
        credit_days: r.customer.credit_days ?? 0,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  // ──────────────────────────────────────────────────────────
  // Get delivered (unbilled) orders for a specific customer
  // Optional startDate/endDate filter on SaleOrder.createdAt
  // ──────────────────────────────────────────────────────────
  async getDeliveredOrders(customerId, { startDate, endDate } = {}) {
    const createdAt = {};
    if (startDate) {
      const from = new Date(startDate);
      from.setHours(0, 0, 0, 0);
      createdAt.gte = from;
    }
    if (endDate) {
      const to = new Date(endDate);
      to.setHours(23, 59, 59, 999);
      createdAt.lte = to;
    }

    return prisma.saleOrder.findMany({
      where: {
        customerId: parseInt(customerId),
        status: 'DELIVERED',
        deleteStatus: false,
        // Include SOs with no invoice OR SOs from a cancelled invoice (available for re-invoicing)
        OR: UNBILLED_SO_INVOICE_OR,
        ...(Object.keys(createdAt).length ? { createdAt } : {}),
      },
      select: {
        id: true, orderNo: true, orderDate: true, createdAt: true, status: true, customerRefNo: true,
        lensPrice: true, fittingPrice: true, tintingPrice: true,
        rightEyeExtra: true, leftEyeExtra: true, discount: true, additionalPrice: true,
        lensProduct: { select: { lens_name: true } },
        coating: { select: { name: true } },
        category: { select: { name: true } },
        fitting: { select: { name: true } },
      },
      orderBy: { orderDate: 'asc' },
    });
  }
}

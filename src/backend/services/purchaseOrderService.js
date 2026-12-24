import prisma from "../config/prisma.js";
import { APIError } from "../middleware/errorHandler.js";
import InventoryService from "./inventory.service.js";
import ExcelJS from "exceljs";
import {
  PO_UNBILLED_LIST_STATUSES,
  PO_VENDOR_INVOICE_ELIGIBLE_STATUSES,
  RECEIPT_EDIT_BLOCKED_STATUSES,
  round2,
  summarizeReceiptsPricing,
  hasActiveVendorInvoice,
  requiredReceiveQty,
  isPoReceiptComplete,
} from "../utils/poPayable.js";
import { isAdminUser } from "../utils/freeLensApproval.js";
import {
  resolveReceivedItemPowers,
  buildInventoryEyeFields,
  buildInwardedByReceiptKey,
  parseReceiptItemKey,
  RECEIPT_INWARD_ITEM_SELECT,
} from "../utils/poInwardInventory.js";
import { generateNextPurchaseOrderNumber } from "../utils/orderNumberGenerator.js";

async function assertLensSupplierVendor(vendorId, { currentVendorId } = {}) {
  if (vendorId == null || vendorId === "") return;
  const id = parseInt(vendorId, 10);
  if (!id) return;
  if (currentVendorId != null && id === parseInt(currentVendorId, 10)) return;

  const vendor = await prisma.vendor.findFirst({
    where: { id, delete_status: false },
    select: { id: true, other_vendor: true },
  });
  if (!vendor) {
    throw new APIError("Vendor not found", 400, "VENDOR_NOT_FOUND");
  }
  if (vendor.other_vendor) {
    throw new APIError(
      "Other Vendors cannot be used on purchase orders",
      400,
      "OTHER_VENDOR_NOT_ALLOWED"
    );
  }
}

function istDayStart(dateStr) {
  return new Date(`${dateStr}T00:00:00+05:30`);
}

function istDayEnd(dateStr) {
  return new Date(`${dateStr}T23:59:59.999+05:30`);
}

function istDateRange(startDate, endDate) {
  if (!startDate && !endDate) return null;
  const range = {};
  if (startDate) range.gte = istDayStart(startDate);
  if (endDate) range.lte = istDayEnd(endDate);
  return range;
}

function receiptReceiveDateWhere(startDate, endDate) {
  const range = istDateRange(startDate, endDate);
  if (!range) return {};
  return {
    OR: [
      { actualDeliveryDate: range },
      { AND: [{ actualDeliveryDate: null }, { receivedDate: range }] },
    ],
  };
}

function receiptValue(receipt) {
  const total = parseFloat(receipt.totalValue);
  if (!Number.isNaN(total) && total > 0) return total;
  return (parseFloat(receipt.subtotal) || 0) + (parseFloat(receipt.taxAmount) || 0);
}

function receiptReceiveInstant(receipt) {
  return receipt.actualDeliveryDate || receipt.receivedDate;
}

class PurchaseOrderService {
  /**
   * Generate next PO number (e.g., PO-2026-12-0071, resetting to 0001 monthly).
   * @returns {Promise<string>} Next PO number
   */
  async generatePONumber() {
    try {
      return await generateNextPurchaseOrderNumber(prisma);
    } catch (error) {
      console.error("Error generating PO number:", error);
      throw new APIError(
        "Failed to generate PO number",
        500,
        "GENERATE_PO_NUMBER_ERROR"
      );
    }
  }

  /**
   * Process bulk lens selection and calculate totals
   * @param {Array} bulkSelection - Array of bulk lens items
   * @returns {Object} Calculated totals for bulk order
   */
  async processBulkLensSelection(bulkSelection) {
    try {
      let totalQuantity = 0;
      let totalSubtotal = 0;
      
      // Process each bulk item
      for (const item of bulkSelection) {
        const quantity = parseFloat(item.quantity) || 0;
        const unitPrice = parseFloat(item.unitPrice) || 0;
        const subtotal = quantity * unitPrice;
        
        totalQuantity += quantity;
        totalSubtotal += subtotal;
        
        // Add calculated subtotal to the item
        item.subtotal = subtotal;
      }
      
      return {
        totalQuantity,
        totalSubtotal,
        processedItems: bulkSelection
      };
    } catch (error) {
      console.error("Error processing bulk lens selection:", error);
      throw new APIError(
        "Failed to process bulk lens selection",
        500,
        "PROCESS_BULK_ERROR"
      );
    }
  }

  /**
   * Create a new purchase order
   * @param {Object} poData - Purchase order data
   * @returns {Promise<Object>} Created purchase order
   */
  async createPurchaseOrder(poData) {
    try {
      // reference_id is optional and intentionally not globally unique
      // (same customer ref may be reused across different customers / POs)

      // Handle bulk order processing
      if (poData.orderType === 'Bulk' && poData.lensBulkSelection) {
        const bulkProcessing = await this.processBulkLensSelection(poData.lensBulkSelection);
        
        // Update totals based on bulk calculation
        poData.quantity = bulkProcessing.totalQuantity;
        poData.subtotal = bulkProcessing.totalSubtotal;
        
        // Calculate total with discount and tax
        const discountAmount = (bulkProcessing.totalSubtotal * (poData.discountPercentage || 0)) / 100;
        const afterDiscount = bulkProcessing.totalSubtotal - discountAmount;
        const taxAmount = poData.taxAmount || 0;
        const roundOff = poData.roundOff || 0;
        
        poData.totalValue = afterDiscount + taxAmount + roundOff;
        poData.lensBulkSelection = bulkProcessing.processedItems;
      }

      await assertLensSupplierVendor(poData.vendorId);

      const purchaseOrder = await prisma.purchaseOrder.create({
        data: poData,
        include: {
          vendor: {
            select: {
              id: true,
              code: true,
              name: true,
              shopname: true,
              email: true,
              phone: true,
            },
          },
          saleOrder: {
            select: {
              id: true,
              orderNo: true,
            },
          },
          lensProduct: {
            select: {
              id: true,
              lens_name: true,
              product_code: true,
            },
          },
          category: {
            select: {
              id: true,
              name: true,
            },
          },
          lensType: {
            select: {
              id: true,
              name: true,
            },
          },
          dia: {
            select: {
              id: true,
              name: true,
            },
          },
          fitting: {
            select: {
              id: true,
              name: true,
            },
          },
          coating: {
            select: {
              id: true,
              name: true,
            },
          },
          tinting: {
            select: {
              id: true,
              name: true,
            },
          },
          createdByUser: {
            select: {
              id: true,
              name: true,
              usercode: true,
            },
          },
        },
      });

      return purchaseOrder;
    } catch (error) {
      if (error instanceof APIError) {
        throw error;
      }
      console.error("Error creating purchase order:", error);
      throw new APIError(
        "Failed to create purchase order",
        500,
        "CREATE_PO_ERROR"
      );
    }
  }

  /**
   * Shared list filters for PO list + dashboard cards.
   * Single From–To (`start_date`/`end_date`) + `date_type`:
   * order | received | expected | all (OR across the three).
   * @param {Object} queryParams
   * @param {{ applyDateFilter?: boolean, excludeCancelled?: boolean, user?: Object }} [opts]
   */
  buildPurchaseOrderListWhere(queryParams = {}, opts = {}) {
    const {
      search = "",
      vendorId,
      vendor_id,
      status,
      activeStatus,
      active_status,
      startDate,
      start_date,
      endDate,
      end_date,
      date_type,
      dateType,
      orderType,
      has_receipts,
      hasReceipts,
      zero_receive_amount,
      zeroReceiveAmount,
    } = queryParams;

    const resolvedVendorId = vendorId ?? vendor_id;
    const resolvedActiveStatus = activeStatus ?? active_status;
    const resolvedStartDate = startDate ?? start_date;
    const resolvedEndDate = endDate ?? end_date;
    const resolvedDateType = String(dateType ?? date_type ?? "all").toLowerCase();
    const applyDateFilter = opts.applyDateFilter !== false;
    const excludeCancelled = opts.excludeCancelled !== false;

    const wantsZeroReceiveAmount =
      zeroReceiveAmount === true ||
      zeroReceiveAmount === "true" ||
      zero_receive_amount === true ||
      zero_receive_amount === "true";
    // Honor Receive Amount 0 filter only for verified Admin users.
    const applyZeroReceiveAmount = wantsZeroReceiveAmount && isAdminUser(opts.user);

    const where = { deleteStatus: false };
    const andClauses = [];

    if (search) {
      andClauses.push({
        OR: [
          { poNumber: { contains: search, mode: "insensitive" } },
          { reference_id: { contains: search, mode: "insensitive" } },
          { supplierInvoiceNo: { contains: search, mode: "insensitive" } },
          { vendor: { name: { contains: search, mode: "insensitive" } } },
          { saleOrder: { customerRefNo: { contains: search, mode: "insensitive" } } },
          { saleOrder: { orderNo: { contains: search, mode: "insensitive" } } },
        ],
      });
    }

    if (resolvedVendorId) {
      where.vendorId = parseInt(resolvedVendorId, 10);
    }

    const normalizedStatus = status ? String(status).toUpperCase() : "";
    const zeroEligibleSet = new Set(PO_VENDOR_INVOICE_ELIGIBLE_STATUSES);

    let candidateStatuses = null;
    if (normalizedStatus === "UNBILLED") {
      candidateStatuses = PO_UNBILLED_LIST_STATUSES;
    } else if (normalizedStatus === "PENDING") {
      candidateStatuses = ["DRAFT", "PO_PARTIAL_RECEIVED"];
    } else if (normalizedStatus && normalizedStatus !== "ALL") {
      candidateStatuses = [normalizedStatus];
    }

    if (excludeCancelled && candidateStatuses) {
      candidateStatuses = candidateStatuses.filter((s) => s !== "CANCELLED");
    }

    const finalStatuses = applyZeroReceiveAmount
      ? (candidateStatuses
          ? candidateStatuses.filter((s) => zeroEligibleSet.has(s))
          : [...PO_VENDOR_INVOICE_ELIGIBLE_STATUSES])
      : candidateStatuses;

    if (finalStatuses) {
      if (finalStatuses.length === 0) {
        where.id = { in: [] };
      } else if (finalStatuses.length === 1) {
        where.status = finalStatuses[0];
      } else {
        where.status = { in: finalStatuses };
      }
    } else if (normalizedStatus === "ALL" || excludeCancelled) {
      where.status = { not: "CANCELLED" };
    }

    if (resolvedActiveStatus !== undefined && resolvedActiveStatus !== "all") {
      where.activeStatus =
        resolvedActiveStatus === "true" || resolvedActiveStatus === true;
    }

    if (applyDateFilter && (resolvedStartDate || resolvedEndDate)) {
      const range = istDateRange(resolvedStartDate, resolvedEndDate);
      const receivedClause = {
        receipts: {
          some: {
            deleteStatus: false,
            ...receiptReceiveDateWhere(resolvedStartDate, resolvedEndDate),
          },
        },
      };

      if (resolvedDateType === "order") {
        where.orderDate = range;
      } else if (resolvedDateType === "received") {
        Object.assign(where, receivedClause);
      } else if (resolvedDateType === "expected") {
        where.expectedDeliveryDate = range;
      } else {
        // all — match if any of the three dates falls in range
        andClauses.push({
          OR: [
            { orderDate: range },
            { expectedDeliveryDate: range },
            receivedClause,
          ],
        });
      }
    }

    if (orderType && orderType !== "all") {
      where.orderType = orderType;
    }

    const wantsReceipts =
      hasReceipts === true ||
      hasReceipts === "true" ||
      has_receipts === true ||
      has_receipts === "true";
    if (wantsReceipts) {
      andClauses.push({
        receipts: { some: { deleteStatus: false } },
      });
    }

    if (applyZeroReceiveAmount) {
      andClauses.push({
        OR: [
          {
            AND: [
              { receipts: { some: { deleteStatus: false } } },
              {
                receipts: {
                  none: {
                    deleteStatus: false,
                    OR: [
                      { totalValue: { gt: 0 } },
                      { subtotal: { gt: 0 } },
                      { taxAmount: { gt: 0 } },
                    ],
                  },
                },
              },
            ],
          },
          {
            AND: [
              { receipts: { none: { deleteStatus: false } } },
              { totalValue: { lte: 0 } },
              { subtotal: { lte: 0 } },
            ],
          },
        ],
      });
    }

    if (andClauses.length === 1 && !where.AND) {
      const only = andClauses[0];
      if (only.OR) {
        where.OR = only.OR;
      } else {
        where.AND = andClauses;
      }
    } else if (andClauses.length > 0) {
      where.AND = andClauses;
    }

    return where;
  }

  /**
   * Get paginated list of purchase orders with filtering
   * @param {Object} queryParams - Query parameters for filtering and pagination
   * @param {{ user?: Object }} [opts]
   * @returns {Promise<Object>} Paginated purchase orders list
   */
  async getPurchaseOrders(queryParams, opts = {}) {
    try {
      const { page = 1, limit = 10 } = queryParams;

      const skip = (parseInt(page, 10) - 1) * parseInt(limit, 10);
      const take = parseInt(limit, 10);
      const where = this.buildPurchaseOrderListWhere(
        { ...queryParams, status: queryParams.status || "all" },
        {
          excludeCancelled: false,
          applyDateFilter: true,
          user: opts.user,
        }
      );

      // Execute query with pagination
      const [purchaseOrders, total] = await Promise.all([
        prisma.purchaseOrder.findMany({
          where,
          skip,
          take,
          include: {
            vendor: {
              select: {
                id: true,
                code: true,
                name: true,
                shopname: true,
                email: true,
                phone: true,
              },
            },
            saleOrder: {
              select: {
                id: true,
                orderNo: true,
                customerRefNo: true,
                customer: {
                  select: {
                    id: true,
                    name: true,
                  },
                },
              },
            },
            lensProduct: {
              select: {
                id: true,
                lens_name: true,
                product_code: true,
                index: {
                  select: {
                    id: true,
                    index_name: true,
                  },
                },
              },
            },
            category: {
              select: {
                id: true,
                name: true,
              },
            },
            lensType: {
              select: {
                id: true,
                name: true,
              },
            },
            receipts: {
              where: { deleteStatus: false },
              select: {
                actualDeliveryDate: true,
                receivedDate: true,
              },
              orderBy: { receivedDate: "desc" },
            },
            createdByUser: {
              select: {
                id: true,
                name: true,
                usercode: true,
              },
            },
          },
          orderBy: {
            createdAt: "desc",
          },
        }),
        prisma.purchaseOrder.count({ where }),
      ]);

      // Format the purchase orders to handle bulk data + list display fields
      const formattedPOs = purchaseOrders.map((po) => {
        const formatted = this.formatPurchaseOrderResponse(po);
        const latestReceive = (po.receipts || []).reduce((best, r) => {
          const t = receiptReceiveInstant(r);
          if (!t) return best;
          if (!best || t > best) return t;
          return best;
        }, null);

        formatted.receivedDate = latestReceive;
        if (latestReceive && po.orderDate) {
          const ms = new Date(latestReceive) - new Date(po.orderDate);
          formatted.tatDays =
            ms < 0 ? null : Math.round((ms / (1000 * 60 * 60 * 24)) * 10) / 10;
        } else {
          formatted.tatDays = null;
        }
        // Don't ship full receipts array to the list client
        delete formatted.receipts;
        return formatted;
      });

      return {
        data: formattedPOs,
        pagination: {
          page: parseInt(page),
          limit: parseInt(limit),
          total,
          totalPages: Math.ceil(total / take),
        },
      };
    } catch (error) {
      console.error("Error fetching purchase orders:", error);
      throw new APIError(
        "Failed to fetch purchase orders",
        500,
        "FETCH_POS_ERROR"
      );
    }
  }

  /**
   * List-card statistics. Receipt window uses card_receive_* (today or From–To
   * when date_type is received/all). Pending Vendor PO ignores date filters.
   * Total outsourced / TAT use the same list date filter as the table.
   */
  async getPurchaseOrderDashboard(queryParams = {}, opts = {}) {
    try {
      const receiveStart =
        queryParams.card_receive_start_date ||
        queryParams.cardReceiveStartDate ||
        null;
      const receiveEnd =
        queryParams.card_receive_end_date ||
        queryParams.cardReceiveEndDate ||
        null;

      const poWhere = this.buildPurchaseOrderListWhere(queryParams, {
        excludeCancelled: true,
        applyDateFilter: true,
        user: opts.user,
      });

      const poWhereForReceipts = this.buildPurchaseOrderListWhere(queryParams, {
        excludeCancelled: true,
        applyDateFilter: false,
        user: opts.user,
      });

      const receiptWhere = {
        deleteStatus: false,
        purchaseOrder: poWhereForReceipts,
        ...receiptReceiveDateWhere(receiveStart, receiveEnd),
      };

      const [jobsReceived, receiptRows, pendingVendorPo, totalOutsourced, tatPos] =
        await Promise.all([
          prisma.purchaseOrderReceipt.count({ where: receiptWhere }),
          prisma.purchaseOrderReceipt.findMany({
            where: receiptWhere,
            select: { totalValue: true, subtotal: true, taxAmount: true },
          }),
          prisma.purchaseOrder.count({
            where: {
              AND: [
                poWhereForReceipts,
                { status: { in: ["DRAFT", "PO_PARTIAL_RECEIVED"] } },
              ],
            },
          }),
          prisma.purchaseOrder.count({ where: poWhere }),
          prisma.purchaseOrder.findMany({
            where: {
              AND: [
                poWhere,
                { receipts: { some: { deleteStatus: false } } },
              ],
            },
            select: {
              orderDate: true,
              receipts: {
                where: { deleteStatus: false },
                select: { actualDeliveryDate: true, receivedDate: true },
                orderBy: { receivedDate: "desc" },
              },
            },
          }),
        ]);

      const vendorInvoiceValue = receiptRows.reduce(
        (sum, row) => sum + receiptValue(row),
        0
      );

      const tatDays = tatPos
        .map((po) => {
          const latest = po.receipts.reduce((best, r) => {
            const t = receiptReceiveInstant(r);
            if (!t) return best;
            if (!best || t > best) return t;
            return best;
          }, null);
          if (!latest || !po.orderDate) return null;
          const ms = new Date(latest) - new Date(po.orderDate);
          if (ms < 0) return null;
          return ms / (1000 * 60 * 60 * 24);
        })
        .filter((d) => d != null);

      const averageTat =
        tatDays.length > 0
          ? Math.round((tatDays.reduce((s, d) => s + d, 0) / tatDays.length) * 10) / 10
          : 0;

      return {
        jobsReceived,
        vendorInvoiceValue: Math.round(vendorInvoiceValue * 100) / 100,
        pendingVendorPo,
        totalOutsourced,
        averageTat,
      };
    } catch (error) {
      console.error("Error fetching purchase order dashboard:", error);
      throw new APIError(
        "Failed to fetch purchase order dashboard",
        500,
        "FETCH_PO_DASHBOARD_ERROR"
      );
    }
  }

  /**
   * Single-type DRAFT POs for a vendor (Excel download picker).
   */
  async listDownloadEligiblePOs(vendorId) {
    if (!vendorId) {
      throw new APIError("vendorId is required", 400, "VALIDATION_ERROR");
    }
    const vid = parseInt(vendorId, 10);

    const vendor = await prisma.vendor.findFirst({
      where: { id: vid },
      select: { id: true, name: true, code: true },
    });
    if (!vendor) {
      throw new APIError("Vendor not found", 404, "VENDOR_NOT_FOUND");
    }

    const pos = await prisma.purchaseOrder.findMany({
      where: {
        vendorId: vid,
        deleteStatus: false,
        orderType: "Single",
        status: "DRAFT",
      },
      select: {
        id: true,
        poNumber: true,
        orderDate: true,
        totalValue: true,
        status: true,
        saleOrder: { select: { customerRefNo: true } },
        lensProduct: { select: { lens_name: true } },
      },
      orderBy: [{ orderDate: "desc" }, { poNumber: "asc" }],
    });

    return {
      vendorId: vendor.id,
      vendorName: vendor.name,
      vendorCode: vendor.code,
      purchaseOrders: pos.map((po) => ({
        purchaseOrderId: po.id,
        poNumber: po.poNumber,
        orderDate: po.orderDate,
        totalValue: po.totalValue,
        status: po.status,
        customerRef: po.saleOrder?.customerRefNo || null,
        lensName: po.lensProduct?.lens_name || null,
      })),
    };
  }

  /**
   * Format purchase order response with bulk data
   * @param {Object} purchaseOrder - Purchase order from database
   * @returns {Object} Formatted purchase order
   */
  // ─────────────────────────────────────────────────────────────────────────
  // EXCEL EXPORT
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Export a Purchase Order to Excel and stream it to the HTTP response.
   * Supports Single PO (eye spec table) and Bulk PO (SPH × CYL/ADD matrix).
   */
  async exportPurchaseOrderToExcel(id, res) {
    // ── Fetch PO ─────────────────────────────────────────────────────────────
    const po = await prisma.purchaseOrder.findUnique({
      where: { id },
      include: {
        vendor:      { select: { name: true, phone: true, email: true, address: true, city: true, state: true, pincode: true, gstin: true } },
        lensProduct: { select: { lens_name: true, product_code: true } },
        category:    { select: { name: true } },
        lensType:    { select: { name: true } },
        dia:         { select: { name: true } },
        fitting:     { select: { name: true } },
        coating:     { select: { name: true } },
        tinting:     { select: { name: true } },
      },
    });

    if (!po) {
      res.status(404).json({ success: false, message: "Purchase order not found" });
      return;
    }

    // ── Parse bulk items ─────────────────────────────────────────────────────
    let bulkItems = [];
    if (po.orderType === "Bulk" && po.lensBulkSelection) {
      try {
        const raw = typeof po.lensBulkSelection === "string"
          ? JSON.parse(po.lensBulkSelection)
          : po.lensBulkSelection;
        bulkItems = Array.isArray(raw) ? raw : [];
      } catch (_) { bulkItems = []; }
    }

    // ── Helpers ──────────────────────────────────────────────────────────────
    const fmtLen = (v) => {
      const n = parseFloat(v);
      if (isNaN(n)) return "—";
      return (n >= 0 ? "+" : "") + n.toFixed(2);
    };
    const fmtDate = (d) =>
      d ? new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "2-digit", year: "numeric" }) : "—";

    // ── Color palette ────────────────────────────────────────────────────────
    const C = {
      navyBg:     "1B4F72",  navyText:     "FFFFFF",
      blueBg:     "2980B9",  blueText:     "FFFFFF",
      lightBlue:  "D6EAF8",  darkBlue:     "1A5276",
      grayBg:     "F2F3F4",  grayText:     "AEB6BF",
      greenBg:    "D5F5E3",  greenText:    "1D8348",
      orangeBg:   "E67E22",  orangeText:   "FFFFFF",
      grandBg:    "154360",  grandText:    "FFFFFF",
    };
    const fill = (hex) => ({ type: "pattern", pattern: "solid", fgColor: { argb: `FF${hex}` } });
    const font = (hex, size = 10, bold = false) => ({ name: "Calibri", color: { argb: `FF${hex}` }, size, bold });
    const thinBorder = {
      top:    { style: "thin", color: { argb: "FFBDC3C7" } },
      left:   { style: "thin", color: { argb: "FFBDC3C7" } },
      bottom: { style: "thin", color: { argb: "FFBDC3C7" } },
      right:  { style: "thin", color: { argb: "FFBDC3C7" } },
    };

    // ── Determine grid dimensions (Bulk PO) ───────────────────────────────────
    let colKeys = [], colLabels = [], sphValues = [];
    let isProgressive = false, hasEye = false;

    if (po.orderType === "Bulk" && bulkItems.length > 0) {
      isProgressive = bulkItems.some((i) => i.add != null && i.add !== undefined);
      hasEye        = bulkItems.some((i) => i.eye);
      sphValues     = [...new Set(bulkItems.map((i) => parseFloat(i.spherical)))].sort((a, b) => a - b);

      if (isProgressive && hasEye) {
        const seen = new Map();
        for (const item of bulkItems) {
          const k = `${parseFloat(item.add)}_${item.eye}`;
          if (!seen.has(k)) seen.set(k, { add: parseFloat(item.add), eye: item.eye });
        }
        const combos = [...seen.values()].sort((a, b) => a.add - b.add || (a.eye < b.eye ? 1 : -1));
        colKeys   = combos.map((c) => `${c.add}_${c.eye}`);
        colLabels = combos.map((c) => `ADD ${fmtLen(c.add)} (${c.eye})`);
      } else if (isProgressive) {
        const adds = [...new Set(bulkItems.map((i) => parseFloat(i.add)))].sort((a, b) => a - b);
        colKeys   = adds.map((a) => String(a));
        colLabels = adds.map((a) => `ADD ${fmtLen(a)}`);
      } else if (hasEye) {
        const seen = new Map();
        for (const item of bulkItems) {
          const k = `${parseFloat(item.cylindrical)}_${item.eye}`;
          if (!seen.has(k)) seen.set(k, { cyl: parseFloat(item.cylindrical), eye: item.eye });
        }
        const combos = [...seen.values()].sort((a, b) => a.cyl - b.cyl || (a.eye < b.eye ? 1 : -1));
        colKeys   = combos.map((c) => `${c.cyl}_${c.eye}`);
        colLabels = combos.map((c) => `CYL ${fmtLen(c.cyl)} (${c.eye})`);
      } else {
        const cyls = [...new Set(bulkItems.map((i) => parseFloat(i.cylindrical)))].sort((a, b) => a - b);
        colKeys   = cyls.map((c) => String(c));
        colLabels = cyls.map((c) => `CYL ${fmtLen(c)}`);
      }
    }

    // Total columns: 1 margin + 1 SPH/label + data cols + 1 total
    // Minimum 8 cols to accommodate the info section layout
    const NCOLS = Math.max(8, 3 + colKeys.length);

    // ── Workbook + worksheet setup ────────────────────────────────────────────
    const wb = new ExcelJS.Workbook();
    wb.creator = "Lens Management System";
    const ws = wb.addWorksheet("Purchase Order", { views: [{ showGridLines: false }] });

    // Column widths: A=margin, B=label/SPH, C-N=data, last=total/value
    ws.getColumn(1).width = 2;
    ws.getColumn(2).width = 18;
    for (let c = 3; c <= NCOLS - 1; c++) ws.getColumn(c).width = 13;
    if (NCOLS >= 3) ws.getColumn(NCOLS).width = 13;

    // ── Cell styling helpers ──────────────────────────────────────────────────
    const styleCell = (cell, opts) => {
      if (opts.fill)      cell.fill      = opts.fill;
      if (opts.font)      cell.font      = opts.font;
      if (opts.border)    cell.border    = opts.border;
      if (opts.alignment) cell.alignment = opts.alignment;
    };

    // Apply fill+font to every cell in a merged range (needed for clean borders)
    const styleRange = (ws2, startRow, startCol, endRow, endCol, opts) => {
      for (let r = startRow; r <= endRow; r++) {
        for (let c = startCol; c <= endCol; c++) {
          styleCell(ws2.getCell(r, c), opts);
        }
      }
    };

    let row = 1;

    // ── TITLE ────────────────────────────────────────────────────────────────
    ws.mergeCells(row, 1, row, NCOLS);
    styleCell(ws.getCell(row, 1), {
      fill: fill(C.navyBg),
      font: font(C.navyText, 18, true),
      alignment: { horizontal: "center", vertical: "middle" },
    });
    ws.getCell(row, 1).value = "PURCHASE ORDER";
    ws.getRow(row).height = 40;
    row++;

    // ── Subtitle line ─────────────────────────────────────────────────────────
    ws.mergeCells(row, 1, row, NCOLS);
    ws.getCell(row, 1).value = `${po.poNumber}  ·  ${fmtDate(po.orderDate)}`;
    styleCell(ws.getCell(row, 1), {
      fill: fill(C.blueBg),
      font: font(C.blueText, 11, false),
      alignment: { horizontal: "center", vertical: "middle" },
    });
    ws.getRow(row).height = 24;
    row++;

    ws.getRow(row).height = 8; row++; // spacer

    // ── Two-panel info layout ─────────────────────────────────────────────────
    // Left  panel: cols 2 (label) + 3-4 (value)
    // Gap:         col 5
    // Right panel: cols 6 (label) + 7-NCOLS (value)
    //
    // Each panel is built as an independent list of items, then zipped row-by-row.

    const vendorAddr = [po.vendor?.address, po.vendor?.city, po.vendor?.state, po.vendor?.pincode].filter(Boolean).join(", ");

    // LEFT: PO Details → Vendor
    const leftItems = [];
    leftItems.push({ type: "section", text: "PO DETAILS" });
    leftItems.push({ label: "PO Number",        value: po.poNumber });
    leftItems.push({ label: "Reference ID",      value: po.reference_id || "—" });
    leftItems.push({ label: "Order Type",        value: po.orderType || "Single" });
    if (po.supplierInvoiceNo) leftItems.push({ label: "Supplier Invoice", value: po.supplierInvoiceNo });
    if (po.purchaseType)      leftItems.push({ label: "Purchase Type",    value: po.purchaseType });
    leftItems.push({ type: "spacer" });
    leftItems.push({ type: "section", text: "VENDOR" });
    leftItems.push({ label: "Vendor",   value: po.vendor?.name  || "—" });
    leftItems.push({ label: "GSTIN",    value: po.vendor?.gstin || "—" });
    if (vendorAddr)               leftItems.push({ label: "Address", value: vendorAddr });
    if (po.vendor?.phone)         leftItems.push({ label: "Phone",   value: po.vendor.phone });
    if (po.vendor?.email)         leftItems.push({ label: "Email",   value: po.vendor.email });

    // RIGHT: Order Date → Lens Details
    const rightItems = [];
    rightItems.push({ type: "section", text: "ORDER DETAILS" });
    rightItems.push({ label: "Order Date",        value: fmtDate(po.orderDate) });
    rightItems.push({ label: "Expected Delivery", value: fmtDate(po.expectedDeliveryDate) });
    rightItems.push({ type: "spacer" });
    rightItems.push({ type: "section", text: "LENS DETAILS" });
    rightItems.push({ label: "Lens",     value: po.lensProduct?.lens_name || "—" });
    rightItems.push({ label: "Category", value: po.category?.name         || "—" });
    rightItems.push({ label: "Coating",  value: po.coating?.name          || "—" });
    if (po.lensType?.name) rightItems.push({ label: "Lens Type", value: po.lensType.name });
    if (po.fitting?.name)  rightItems.push({ label: "Fitting",   value: po.fitting.name  });

    // Writer helpers
    const itemHeight = (item) => {
      if (!item) return 0;
      if (item.type === "spacer")  return 6;
      if (item.type === "section") return 22;
      return 20;
    };

    const writeLeftItem = (item, r) => {
      if (item.type === "spacer") return;
      if (item.type === "section") {
        ws.mergeCells(r, 2, r, 4);
        const c = ws.getCell(r, 2);
        c.value = item.text;
        styleCell(c, { fill: fill(C.navyBg), font: font(C.navyText, 9, true), alignment: { horizontal: "left", vertical: "middle" } });
      } else {
        const lc = ws.getCell(r, 2);
        lc.value = item.label;
        styleCell(lc, { fill: fill(C.blueBg), font: font(C.blueText, 10, true), alignment: { horizontal: "left", vertical: "middle" } });
        ws.mergeCells(r, 3, r, 4);
        const vc = ws.getCell(r, 3);
        vc.value = item.value;
        styleCell(vc, { fill: fill(C.lightBlue), font: font(C.darkBlue, 10), alignment: { horizontal: "left", vertical: "middle", wrapText: true } });
      }
    };

    const writeRightItem = (item, r) => {
      if (item.type === "spacer") return;
      if (item.type === "section") {
        const endCol = Math.max(7, NCOLS);
        ws.mergeCells(r, 6, r, endCol);
        const c = ws.getCell(r, 6);
        c.value = item.text;
        styleCell(c, { fill: fill(C.navyBg), font: font(C.navyText, 9, true), alignment: { horizontal: "left", vertical: "middle" } });
      } else {
        const lc = ws.getCell(r, 6);
        lc.value = item.label;
        styleCell(lc, { fill: fill(C.blueBg), font: font(C.blueText, 10, true), alignment: { horizontal: "left", vertical: "middle" } });
        const endCol = Math.max(7, NCOLS);
        ws.mergeCells(r, 7, r, endCol);
        const vc = ws.getCell(r, 7);
        vc.value = item.value;
        styleCell(vc, { fill: fill(C.lightBlue), font: font(C.darkBlue, 10), alignment: { horizontal: "left", vertical: "middle", wrapText: true } });
      }
    };

    const totalRows = Math.max(leftItems.length, rightItems.length);
    for (let i = 0; i < totalRows; i++) {
      const li = leftItems[i];
      const ri = rightItems[i];
      // Row height = max of both items so a left spacer never squishes a right section header
      ws.getRow(row).height = Math.max(itemHeight(li), itemHeight(ri), 6);
      if (li) writeLeftItem(li, row);
      if (ri) writeRightItem(ri, row);
      row++;
    }

    // ── Notes / Narration ─────────────────────────────────────────────────────
    if (po.notes || po.narration) {
      ws.getRow(row).height = 8; row++;
      ws.getRow(row).height = 22;
      const NL = ws.getCell(row, 2);
      NL.value = "Notes";
      styleCell(NL, { fill: fill(C.blueBg), font: font(C.blueText, 10, true), alignment: { horizontal: "left", vertical: "middle" } });
      ws.mergeCells(row, 3, row, NCOLS);
      const NV = ws.getCell(row, 3);
      NV.value = po.notes || po.narration;
      styleCell(NV, { fill: fill(C.lightBlue), font: font(C.darkBlue, 10), alignment: { horizontal: "left", vertical: "middle", wrapText: true } });
      row++;
    }

    // ── Grid / Spec section header ─────────────────────────────────────────────
    ws.getRow(row).height = 12; row++; // spacer

    const sectionLabel = po.orderType === "Bulk"
      ? `LENS QUANTITY GRID${isProgressive ? " — Progressive (ADD)" : ""}${hasEye ? " — Per Eye (R / L)" : ""}`
      : "EYE SPECIFICATIONS";

    ws.mergeCells(row, 1, row, NCOLS);
    const secCell = ws.getCell(row, 1);
    secCell.value = sectionLabel;
    styleCell(secCell, {
      fill: fill(C.navyBg),
      font: font(C.navyText, 12, true),
      alignment: { horizontal: "center", vertical: "middle" },
    });
    ws.getRow(row).height = 28;
    row++;

    // ── BULK PO: SPH × CYL/ADD matrix ────────────────────────────────────────
    if (po.orderType === "Bulk" && bulkItems.length > 0) {
      // Column header row
      ws.getRow(row).height = 24;

      const cornerCell = ws.getCell(row, 2);
      cornerCell.value = `SPH ↓  /  ${isProgressive ? "ADD" : "CYL"} →`;
      styleCell(cornerCell, {
        fill: fill(C.navyBg), font: font(C.navyText, 9, true),
        border: thinBorder,
        alignment: { horizontal: "center", vertical: "middle" },
      });

      for (let ci = 0; ci < colKeys.length; ci++) {
        const hCell = ws.getCell(row, 3 + ci);
        hCell.value = colLabels[ci];
        styleCell(hCell, {
          fill: fill(C.blueBg), font: font(C.blueText, 9, true),
          border: thinBorder,
          alignment: { horizontal: "center", vertical: "middle" },
        });
      }

      // "Total" column header
      const totHdr = ws.getCell(row, 3 + colKeys.length);
      totHdr.value = "Total";
      styleCell(totHdr, {
        fill: fill(C.orangeBg), font: font(C.orangeText, 9, true),
        border: thinBorder,
        alignment: { horizontal: "center", vertical: "middle" },
      });
      row++;

      // Build lookup: sph → colKey → qty
      const lookup = {};
      for (const item of bulkItems) {
        const sph = parseFloat(item.spherical);
        let ck;
        if      (isProgressive && hasEye) ck = `${parseFloat(item.add)}_${item.eye}`;
        else if (isProgressive)           ck = String(parseFloat(item.add));
        else if (hasEye)                  ck = `${parseFloat(item.cylindrical)}_${item.eye}`;
        else                              ck = String(parseFloat(item.cylindrical));
        if (!lookup[sph]) lookup[sph] = {};
        lookup[sph][ck] = (lookup[sph][ck] || 0) + (parseFloat(item.quantity) || 0);
      }

      const colTotals = Array(colKeys.length).fill(0);
      let grandTotal = 0;

      // Data rows
      for (const sph of sphValues) {
        ws.getRow(row).height = 20;

        const sphCell = ws.getCell(row, 2);
        sphCell.value = fmtLen(sph);
        styleCell(sphCell, {
          fill: fill(C.lightBlue), font: font(C.darkBlue, 10, true),
          border: thinBorder,
          alignment: { horizontal: "center", vertical: "middle" },
        });

        let rowTotal = 0;
        for (let ci = 0; ci < colKeys.length; ci++) {
          const qty = (lookup[sph] || {})[colKeys[ci]] || 0;
          rowTotal    += qty;
          colTotals[ci] += qty;

          const dCell = ws.getCell(row, 3 + ci);
          dCell.value = qty > 0 ? qty : null;
          styleCell(dCell, {
            fill:      qty > 0 ? fill(C.greenBg)  : fill(C.grayBg),
            font:      qty > 0 ? font(C.greenText, 10, true) : font(C.grayText, 9),
            border:    thinBorder,
            alignment: { horizontal: "center", vertical: "middle" },
          });
        }

        grandTotal += rowTotal;
        const rowTotCell = ws.getCell(row, 3 + colKeys.length);
        rowTotCell.value = rowTotal > 0 ? rowTotal : null;
        styleCell(rowTotCell, {
          fill: fill(C.orangeBg), font: font(C.orangeText, 10, true),
          border: thinBorder,
          alignment: { horizontal: "center", vertical: "middle" },
        });
        row++;
      }

      // Totals row
      ws.getRow(row).height = 24;
      const totLbl = ws.getCell(row, 2);
      totLbl.value = "Total";
      styleCell(totLbl, {
        fill: fill(C.orangeBg), font: font(C.orangeText, 11, true),
        border: thinBorder,
        alignment: { horizontal: "center", vertical: "middle" },
      });

      for (let ci = 0; ci < colKeys.length; ci++) {
        const tCell = ws.getCell(row, 3 + ci);
        tCell.value = colTotals[ci] > 0 ? colTotals[ci] : null;
        styleCell(tCell, {
          fill: fill(C.orangeBg), font: font(C.orangeText, 10, true),
          border: thinBorder,
          alignment: { horizontal: "center", vertical: "middle" },
        });
      }

      const grandCell = ws.getCell(row, 3 + colKeys.length);
      grandCell.value = grandTotal;
      styleCell(grandCell, {
        fill: fill(C.grandBg), font: font(C.grandText, 12, true),
        border: thinBorder,
        alignment: { horizontal: "center", vertical: "middle" },
      });
      row++;

    } else {
      // ── SINGLE PO: Eye spec table ──────────────────────────────────────────
      const hdrs = ["Eye", "SPH", "CYL", "Axis", "ADD", "Qty"];
      ws.getRow(row).height = 22;
      for (let ci = 0; ci < hdrs.length; ci++) {
        const hCell = ws.getCell(row, 2 + ci);
        hCell.value = hdrs[ci];
        styleCell(hCell, {
          fill: fill(C.blueBg), font: font(C.blueText, 10, true),
          border: thinBorder,
          alignment: { horizontal: "center", vertical: "middle" },
        });
      }
      row++;

      const eyeRows = [];
      if (po.rightEye) eyeRows.push({ eye: "Right (R)", sph: po.rightSpherical, cyl: po.rightCylindrical, axis: po.rightAxis, add: po.rightAdd, qty: 1 });
      if (po.leftEye)  eyeRows.push({ eye: "Left (L)",  sph: po.leftSpherical,  cyl: po.leftCylindrical,  axis: po.leftAxis,  add: po.leftAdd,  qty: 1 });
      if (!eyeRows.length) eyeRows.push({ eye: "—", sph: po.rightSpherical || po.leftSpherical, cyl: po.rightCylindrical || po.leftCylindrical, axis: po.rightAxis || po.leftAxis, add: po.rightAdd || po.leftAdd, qty: po.quantity });

      for (const er of eyeRows) {
        ws.getRow(row).height = 20;
        const vals = [er.eye, fmtLen(er.sph), fmtLen(er.cyl), er.axis || "—", fmtLen(er.add), er.qty];
        for (let ci = 0; ci < vals.length; ci++) {
          const dCell = ws.getCell(row, 2 + ci);
          dCell.value = vals[ci];
          styleCell(dCell, {
            fill: fill(C.lightBlue), font: font(C.darkBlue, 10),
            border: thinBorder,
            alignment: { horizontal: "center", vertical: "middle" },
          });
        }
        row++;
      }
    }

    // ── Stream response ───────────────────────────────────────────────────────
    const dateStr = po.orderDate
      ? new Date(po.orderDate).toLocaleDateString("en-IN", { day: "2-digit", month: "2-digit", year: "numeric" }).replace(/\//g, "-")
      : "export";
    const filename = `${po.poNumber}_${dateStr}.xlsx`;

    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    await wb.xlsx.write(res);
    res.end();
  }

  // ─────────────────────────────────────────────────────────────────────────
  // BATCH EXPORT (Single POs → compact multi-row sheet)
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Export multiple Single POs into one compact Excel sheet (one row per PO).
   * Columns: PO Number | Vendor | Customer Ref | Lens Name | Category | Coating |
   *          R.SPH | R.CYL | R.Axis | R.ADD | L.SPH | L.CYL | L.Axis | L.ADD |
   *          Qty | Total
   */
  async exportBatchSinglePOToExcel(ids, res) {
    const pos = await prisma.purchaseOrder.findMany({
      where: { id: { in: ids }, deleteStatus: false },
      include: {
        vendor:      { select: { name: true } },
        lensProduct: { select: { lens_name: true, product_code: true } },
        category:    { select: { name: true } },
        coating:     { select: { name: true } },
        saleOrder:   { select: { customerRefNo: true, orderNo: true } },
      },
      orderBy: { createdAt: "asc" },
    });

    if (!pos.length) {
      res.status(404).json({ success: false, message: "No purchase orders found" });
      return;
    }

    const fmtLen = (v) => {
      const n = parseFloat(v);
      if (isNaN(n)) return "—";
      return (n >= 0 ? "+" : "") + n.toFixed(2);
    };

    // ── Colours ──────────────────────────────────────────────────────────────
    const C = {
      navyBg: "1B4F72", navyText: "FFFFFF",
      blueBg: "2980B9", blueText: "FFFFFF",
      lightBlue: "D6EAF8", darkBlue: "1A5276",
      altRow: "EBF5FB",
    };
    const fill = (hex) => ({ type: "pattern", pattern: "solid", fgColor: { argb: `FF${hex}` } });
    const font = (hex, size = 10, bold = false) => ({ name: "Calibri", color: { argb: `FF${hex}` }, size, bold });
    const border = {
      top:    { style: "thin", color: { argb: "FFBDC3C7" } },
      left:   { style: "thin", color: { argb: "FFBDC3C7" } },
      bottom: { style: "thin", color: { argb: "FFBDC3C7" } },
      right:  { style: "thin", color: { argb: "FFBDC3C7" } },
    };

    const wb = new ExcelJS.Workbook();
    wb.creator = "Lens Management System";
    const ws = wb.addWorksheet("Purchase Orders", { views: [{ showGridLines: false }] });

    // ── Columns definition ────────────────────────────────────────────────────
    const HEADERS = [
      { label: "PO Number",     key: "poNumber",     width: 14, align: "left"   },
      { label: "Vendor",        key: "vendor",        width: 22, align: "left"   },
      { label: "Customer Ref",  key: "customerRef",   width: 16, align: "left"   },
      { label: "Lens Name",     key: "lensName",      width: 24, align: "left"   },
      { label: "Category",      key: "category",      width: 16, align: "left"   },
      { label: "Coating",       key: "coating",       width: 20, align: "left"   },
      { label: "R.SPH",         key: "rSph",          width: 9,  align: "center" },
      { label: "R.CYL",         key: "rCyl",          width: 9,  align: "center" },
      { label: "R.Axis",        key: "rAxis",         width: 9,  align: "center" },
      { label: "R.ADD",         key: "rAdd",          width: 9,  align: "center" },
      { label: "L.SPH",         key: "lSph",          width: 9,  align: "center" },
      { label: "L.CYL",         key: "lCyl",          width: 9,  align: "center" },
      { label: "L.Axis",        key: "lAxis",         width: 9,  align: "center" },
      { label: "L.ADD",         key: "lAdd",          width: 9,  align: "center" },
      { label: "Qty",           key: "qty",           width: 7,  align: "right"  },
      { label: "Total",         key: "total",         width: 14, align: "right", numFmt: "#,##0.00" },
    ];

    HEADERS.forEach((h, i) => {
      ws.getColumn(i + 1).width = h.width;
    });

    // ── Title row ─────────────────────────────────────────────────────────────
    ws.mergeCells(1, 1, 1, HEADERS.length);
    const titleCell = ws.getCell(1, 1);
    titleCell.value = "PURCHASE ORDER LIST";
    titleCell.fill = fill(C.navyBg);
    titleCell.font = font(C.navyText, 16, true);
    titleCell.alignment = { horizontal: "center", vertical: "middle" };
    ws.getRow(1).height = 36;

    // ── Sub-title: date generated ─────────────────────────────────────────────
    ws.mergeCells(2, 1, 2, HEADERS.length);
    const subCell = ws.getCell(2, 1);
    subCell.value = `Generated: ${new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}   |   Total POs: ${pos.length}`;
    subCell.fill = fill(C.blueBg);
    subCell.font = font(C.blueText, 10);
    subCell.alignment = { horizontal: "center", vertical: "middle" };
    ws.getRow(2).height = 20;

    // ── Header row ────────────────────────────────────────────────────────────
    ws.getRow(3).height = 24;
    HEADERS.forEach((h, i) => {
      const cell = ws.getCell(3, i + 1);
      cell.value = h.label;
      cell.fill = fill(C.blueBg);
      cell.font = font(C.blueText, 10, true);
      cell.border = border;
      cell.alignment = { horizontal: "center", vertical: "middle", wrapText: false };
    });

    // ── Data rows ─────────────────────────────────────────────────────────────
    pos.forEach((po, idx) => {
      const rowNum = 4 + idx;
      ws.getRow(rowNum).height = 20;
      const isAlt = idx % 2 === 1;
      const rowFill = isAlt ? fill(C.altRow) : fill("FFFFFF");

      const customerRef =
        po.saleOrder?.customerRefNo || po.reference_id || "—";

      const values = [
        po.poNumber,
        po.vendor?.name || "—",
        customerRef,
        po.lensProduct?.lens_name || "—",
        po.category?.name || "—",
        po.coating?.name || "—",
        po.rightEye ? fmtLen(po.rightSpherical) : "—",
        po.rightEye ? fmtLen(po.rightCylindrical) : "—",
        po.rightEye ? (po.rightAxis || "—") : "—",
        po.rightEye ? fmtLen(po.rightAdd) : "—",
        po.leftEye  ? fmtLen(po.leftSpherical) : "—",
        po.leftEye  ? fmtLen(po.leftCylindrical) : "—",
        po.leftEye  ? (po.leftAxis || "—") : "—",
        po.leftEye  ? fmtLen(po.leftAdd) : "—",
        po.quantity || 0,
        po.totalValue ? parseFloat(po.totalValue) : null,
      ];

      values.forEach((val, ci) => {
        const col = HEADERS[ci];
        const cell = ws.getCell(rowNum, ci + 1);
        cell.value = val;
        cell.fill = rowFill;
        cell.font = font("1A1A2E", 10);
        cell.border = border;
        cell.alignment = {
          horizontal: col.align,
          vertical: "middle",
        };
        if (col.numFmt) {
          cell.numFmt = col.numFmt;
        }
      });
    });

    // ── Freeze header rows ────────────────────────────────────────────────────
    ws.views = [{ state: "frozen", ySplit: 3, showGridLines: false }];

    // ── Stream ────────────────────────────────────────────────────────────────
    const today = new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "2-digit", year: "numeric" }).replace(/\//g, "-");
    const filename = `PO_Batch_${today}.xlsx`;

    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    await wb.xlsx.write(res);
    res.end();
  }

  // ─────────────────────────────────────────────────────────────────────────


  formatPurchaseOrderResponse(purchaseOrder) {
    if (!purchaseOrder) return null;

    const formatted = { ...purchaseOrder };

    // If it's a bulk order, ensure lensBulkSelection is properly formatted
    if (formatted.orderType === 'Bulk' && formatted.lensBulkSelection) {
      try {
        // Ensure bulk selection is an array
        if (typeof formatted.lensBulkSelection === 'string') {
          formatted.lensBulkSelection = JSON.parse(formatted.lensBulkSelection);
        }
        
        // Add summary for bulk orders
        if (Array.isArray(formatted.lensBulkSelection)) {
          formatted.bulkSummary = {
            totalItems: formatted.lensBulkSelection.length,
            totalQuantity: formatted.lensBulkSelection.reduce((sum, item) => sum + (parseFloat(item.quantity) || 0), 0),
            totalAmount: formatted.lensBulkSelection.reduce((sum, item) => sum + (parseFloat(item.subtotal) || 0), 0)
          };
        }
      } catch (error) {
        console.error("Error formatting bulk selection:", error);
        formatted.lensBulkSelection = null;
      }
    }

    return formatted;
  }

  /**
   * Get purchase order by ID
   * @param {number} id - Purchase order ID
   * @returns {Promise<Object>} Purchase order details
   */
  async getPurchaseOrderById(id) {
    try {
      const purchaseOrder = await prisma.purchaseOrder.findUnique({
        where: { id },
        include: {
          vendor: {
            select: {
              id: true,
              code: true,
              name: true,
              shopname: true,
              email: true,
              phone: true,
              address: true,
              city: true,
              state: true,
              pincode: true,
              gstin: true,
            },
          },
          saleOrder: {
            select: {
              id: true,
              orderNo: true,
              customerId: true,
              customerRefNo: true,
              procurementType: true,
              customer: {
                select: {
                  id: true,
                  code: true,
                  name: true,
                },
              },
            },
          },
          lensProduct: {
            select: {
              id: true,
              lens_name: true,
              product_code: true,
              brand: {
                select: {
                  id: true,
                  name: true,
                },
              },
            },
          },
          category: {
            select: {
              id: true,
              name: true,
            },
          },
          lensType: {
            select: {
              id: true,
              name: true,
            },
          },
          dia: {
            select: {
              id: true,
              name: true,
            },
          },
          fitting: {
            select: {
              id: true,
              name: true,
            },
          },
          coating: {
            select: {
              id: true,
              name: true,
            },
          },
          tinting: {
            select: {
              id: true,
              name: true,
            },
          },
          createdByUser: {
            select: {
              id: true,
              name: true,
              usercode: true,
            },
          },
          updatedByUser: {
            select: {
              id: true,
              name: true,
              usercode: true,
            },
          },
        },
      });

      if (!purchaseOrder) {
        throw new APIError("Purchase order not found", 404, "PO_NOT_FOUND");
      }

      const hasVendorInvoice = await hasActiveVendorInvoice(prisma, id);
      return {
        ...this.formatPurchaseOrderResponse(purchaseOrder),
        hasVendorInvoice,
      };
    } catch (error) {
      if (error instanceof APIError) {
        throw error;
      }
      console.error("Error fetching purchase order:", error);
      throw new APIError(
        "Failed to fetch purchase order",
        500,
        "FETCH_PO_ERROR"
      );
    }
  }

  /**
   * Update purchase order
   * @param {number} id - Purchase order ID
   * @param {Object} updateData - Updated purchase order data
   * @returns {Promise<Object>} Updated purchase order
   */
  async updatePurchaseOrder(id, updateData) {
    try {
      // Check if purchase order exists
      const existing = await prisma.purchaseOrder.findUnique({
        where: { id },
      });

      if (!existing) {
        throw new APIError("Purchase order not found", 404, "PO_NOT_FOUND");
      }

      if (updateData.vendorId !== undefined) {
        await assertLensSupplierVendor(updateData.vendorId, {
          currentVendorId: existing.vendorId,
        });
      }

      // reference_id is optional and intentionally not globally unique

      // Handle bulk order processing if being updated to bulk or bulk data is modified
      if (updateData.orderType === 'Bulk' && updateData.lensBulkSelection) {
        const bulkProcessing = await this.processBulkLensSelection(updateData.lensBulkSelection);
        
        // Update totals based on bulk calculation
        updateData.quantity = bulkProcessing.totalQuantity;
        updateData.subtotal = bulkProcessing.totalSubtotal;
        
        // Calculate total with discount and tax
        const discountAmount = (bulkProcessing.totalSubtotal * (updateData.discountPercentage || 0)) / 100;
        const afterDiscount = bulkProcessing.totalSubtotal - discountAmount;
        const taxAmount = updateData.taxAmount || 0;
        const roundOff = updateData.roundOff || 0;
        
        updateData.totalValue = afterDiscount + taxAmount + roundOff;
        updateData.lensBulkSelection = bulkProcessing.processedItems;
      }

      const updatedPO = await prisma.purchaseOrder.update({
        where: { id },
        data: {
          ...updateData,
          updatedAt: new Date(),
        },
        include: {
          vendor: {
            select: {
              id: true,
              code: true,
              name: true,
              shopname: true,
              email: true,
              phone: true,
            },
          },
          saleOrder: {
            select: {
              id: true,
              orderNo: true,
            },
          },
          lensProduct: {
            select: {
              id: true,
              lens_name: true,
              product_code: true,
            },
          },
          updatedByUser: {
            select: {
              id: true,
              name: true,
              usercode: true,
            },
          },
        },
      });

      return this.formatPurchaseOrderResponse(updatedPO);
    } catch (error) {
      if (error instanceof APIError) {
        throw error;
      }
      console.error("Error updating purchase order:", error);
      throw new APIError(
        "Failed to update purchase order",
        500,
        "UPDATE_PO_ERROR"
      );
    }
  }

  /**
   * Delete purchase order (soft delete)
   * @param {number} id - Purchase order ID
   * @param {number} updatedBy - User ID performing the deletion
   * @returns {Promise<Object>} Deleted purchase order
   */
  async deletePurchaseOrder(id, updatedBy) {
    try {
      const existing = await prisma.purchaseOrder.findUnique({
        where: { id },
      });

      if (!existing) {
        throw new APIError("Purchase order not found", 404, "PO_NOT_FOUND");
      }

      if (existing.saleOrderId) {
        throw new APIError("Cannot delete a purchase order linked to a sale order", 400, "PO_LINKED_TO_SO");
      }

      const deletedPO = await prisma.purchaseOrder.update({
        where: { id },
        data: {
          deleteStatus: true,
          updatedBy,
          updatedAt: new Date(),
        },
      });

      return deletedPO;
    } catch (error) {
      if (error instanceof APIError) {
        throw error;
      }
      console.error("Error deleting purchase order:", error);
      throw new APIError(
        "Failed to delete purchase order",
        500,
        "DELETE_PO_ERROR"
      );
    }
  }

  /**
   * Get vendor dropdown list
   * @returns {Promise<Array>} List of active vendors
   */
  async getVendorDropdown() {
    try {
      const vendors = await prisma.vendor.findMany({
        where: {
          active_status: true,
          delete_status: false,
          other_vendor: false,
        },
        select: {
          id: true,
          code: true,
          name: true,
          shopname: true,
        },
        orderBy: {
          name: "asc",
        },
      });

      return vendors.map((vendor) => ({
        value: vendor.id,
        label: `${vendor.code} - ${vendor.name}${
          vendor.shopname ? ` (${vendor.shopname})` : ""
        }`,
        ...vendor,
      }));
    } catch (error) {
      console.error("Error fetching vendor dropdown:", error);
      throw new APIError(
        "Failed to fetch vendors",
        500,
        "FETCH_VENDORS_ERROR"
      );
    }
  }

  /**
   * Generate next Receipt number (REC-0001)
   */
  async generateReceiptNumber() {
    try {
      const last = await prisma.purchaseOrderReceipt.findFirst({
        where: { receiptNumber: { startsWith: "REC-" } },
        orderBy: { createdAt: "desc" },
      });
      if (!last) return "REC-0001";
      const num = parseInt(last.receiptNumber.split("-")[1]) + 1;
      return `REC-${String(num).padStart(4, "0")}`;
    } catch (error) {
      throw new APIError("Failed to generate receipt number", 500, "GENERATE_RECEIPT_NUM_ERROR");
    }
  }

  /**
   * Receive a purchase order (create a PurchaseOrderReceipt)
   * Updates PO's receivedQty and status automatically.
   * @param {number} poId
   * @param {Object} receiptData - { receivedDate, receivedItems, notes, createdBy }
   *   receivedItems for Bulk: [{ key, spherical, cylindrical, orderedQty, receivedQty, unitPrice }]
   *   receivedItems for Single: [{ orderedQty, receivedQty, unitPrice }]
   */
  async receivePurchaseOrder(poId, receiptData) {
    try {
      const po = await prisma.purchaseOrder.findUnique({
        where: { id: poId, deleteStatus: false },
        include: {
          receipts: { where: { deleteStatus: false } },
          vendor: { select: { id: true, code: true, ledgerId: true } },
        },
      });

      if (!po) throw new APIError("Purchase order not found", 404, "PO_NOT_FOUND");
      if (po.status === "RECEIVED") throw new APIError("This PO is already fully received", 400, "PO_ALREADY_RECEIVED");
      if (po.status === "INVOICE_RECEIVED") throw new APIError("Invoice already received for this PO", 400, "PO_INVOICE_RECEIVED");
      if (po.status === "PAID") throw new APIError("This PO is paid — no further receiving allowed", 400, "PO_PAID");
      if (po.status === "CLOSED") throw new APIError("This PO is closed", 400, "PO_CLOSED");
      if (po.status === "CANCELLED") throw new APIError("Cannot receive a cancelled PO", 400, "PO_CANCELLED");

      const receiptNumber = await this.generateReceiptNumber();

      // Calculate totals from received items
      const totalReceivedQty = receiptData.receivedItems.reduce(
        (sum, item) => sum + (parseFloat(item.receivedQty) || 0), 0
      );
      // Use frontend-computed total (includes tax); fall back to item-level calc if not provided
      const totalValue = parseFloat(receiptData.totalValue) ||
        receiptData.receivedItems.reduce(
          (sum, item) =>
            sum +
            (parseFloat(item.receivedQty) || 0) *
              (parseFloat(item.unitPrice) || parseFloat(po.unitPrice) || 0),
          0
        );

      // Calculate new cumulative received qty across all receipts
      const prevReceivedQty = po.receipts.reduce(
        (sum, r) => sum + (r.totalReceivedQty || 0), 0
      );
      const newCumulativeReceived = prevReceivedQty + totalReceivedQty;

      // Determine PO status from cumulative qty + per-eye completion (for SO-linked Single POs)
      const isFull = isPoReceiptComplete(po, [
        ...po.receipts,
        { totalReceivedQty, receivedItems: receiptData.receivedItems },
      ]);
      const receiptStatus = isFull ? "COMPLETE" : "PARTIAL";
      const newPOStatus = isFull ? "RECEIVED" : "PO_PARTIAL_RECEIVED";

      const subtotal = parseFloat(receiptData.subtotal) || 0;
      const taxAmount = parseFloat(receiptData.taxAmount) || 0;
      const unitPrice = parseFloat(receiptData.unitPrice) || 0;

      // Step 1: Create receipt + update PO + post accounting — all atomic
      const receipt = await prisma.$transaction(async (tx) => {
        const created = await tx.purchaseOrderReceipt.create({
          data: {
            receiptNumber,
            purchaseOrderId: poId,
            receivedDate: receiptData.receivedDate ? new Date(receiptData.receivedDate) : new Date(),
            receivedItems: receiptData.receivedItems,
            totalReceivedQty,
            totalValue,
            actualDeliveryDate: receiptData.actualDeliveryDate ? new Date(receiptData.actualDeliveryDate) : null,
            unitPrice: parseFloat(receiptData.unitPrice) || 0,
            subtotal,
            taxAmount,
            supplierInvoiceNo: receiptData.supplierInvoiceNo || null,
            purchaseType: receiptData.purchaseType || null,
            placeOfSupply: receiptData.placeOfSupply || null,
            itemDescription: receiptData.itemDescription || null,
            notes: receiptData.notes || null,
            status: receiptStatus,
            createdBy: receiptData.createdBy,
          },
        });

        const updatedReceipts = [
          ...po.receipts,
          {
            id: created.id,
            totalReceivedQty,
            subtotal,
            taxAmount,
            totalValue,
          },
        ];
        const poPricing = summarizeReceiptsPricing(updatedReceipts);

        await tx.purchaseOrder.update({
          where: { id: poId },
          data: {
            receivedQty: newCumulativeReceived,
            status: newPOStatus,
            ...(poPricing.unitPrice >= 0 && {
              unitPrice: poPricing.unitPrice,
            }),
            ...(poPricing.totalValue > 0.01 && {
              totalValue: poPricing.totalValue,
              subtotal: poPricing.subtotal || poPricing.totalValue - poPricing.taxAmount,
              taxAmount: poPricing.taxAmount,
            }),
            ...(receiptData.purchaseType && { purchaseType: receiptData.purchaseType }),
            ...(receiptData.placeOfSupply && { placeOfSupply: receiptData.placeOfSupply }),
            ...(receiptData.itemDescription && { itemDescription: receiptData.itemDescription }),
            ...(receiptData.actualDeliveryDate && { actualDeliveryDate: new Date(receiptData.actualDeliveryDate) }),
            updatedBy: receiptData.createdBy,
          },
        });

        return created;
      });

      if (po.saleOrderId && newPOStatus === 'RECEIVED') {
        const saleOrderWorkflowService = (await import('./saleOrderWorkflowService.js')).default;
        await prisma.$transaction(async (tx) => {
          await saleOrderWorkflowService.onPoReceiveUpdateSo(
            poId,
            newCumulativeReceived,
            receiptData.createdBy,
            tx
          );
        });
      }

      // Step 2: Create audit log now that we have the receipt id
      await prisma.purchaseReceiptLog.create({
        data: {
          receiptNumber,
          purchaseOrderId: poId,
          purchaseReceiptId: receipt.id,
          receivedItems: receiptData.receivedItems,
          totalReceivedQty,
          createdBy: receiptData.createdBy,
          createdAt: new Date(),
          status: receiptStatus,
        },
      });

      return {
        receipt,
        poStatus: newPOStatus,
        cumulativeReceivedQty: newCumulativeReceived,
        orderedQty: po.quantity,
      };
    } catch (error) {
      if (error instanceof APIError) throw error;
      console.error("Error receiving purchase order:", error);
      throw new APIError("Failed to receive purchase order", 500, "RECEIVE_PO_ERROR");
    }
  }

  /**
   * Update an existing receipt
   * @param {number} poId
   * @param {number} receiptId
   * @param {Object} receiptData
   */
  async updateReceipt(poId, receiptId, receiptData) {
    try {
      if (!isAdminUser(receiptData.user)) {
        throw new APIError("Only Admin can edit a receipt", 403, "FORBIDDEN");
      }

      const po = await prisma.purchaseOrder.findUnique({
        where: { id: poId, deleteStatus: false },
        include: { receipts: { where: { deleteStatus: false } } },
      });
      if (!po) throw new APIError("Purchase order not found", 404, "PO_NOT_FOUND");

      if (RECEIPT_EDIT_BLOCKED_STATUSES.includes(po.status)) {
        throw new APIError(
          "Cannot edit receipt once Vendor Invoice is registered, Paid, or Cancelled",
          400,
          "PO_RECEIPT_LOCKED"
        );
      }

      if (await hasActiveVendorInvoice(prisma, poId)) {
        throw new APIError(
          "Cannot edit receipt after Vendor Invoice is registered",
          400,
          "PO_ALREADY_INVOICED"
        );
      }

      const existing = po.receipts.find((r) => r.id === receiptId);
      if (!existing) throw new APIError("Receipt not found", 404, "RECEIPT_NOT_FOUND");

      const existingItems = Array.isArray(existing.receivedItems) ? existing.receivedItems : [];
      const existingTotalQty =
        parseFloat(existing.totalReceivedQty) ||
        existingItems.reduce((sum, item) => sum + (parseFloat(item.receivedQty) || 0), 0);

      // Receiving quantities are locked on existing receipts; reject any attempted qty mutation.
      if (Array.isArray(receiptData.receivedItems) && receiptData.receivedItems.length > 0) {
        const submittedTotalQty = receiptData.receivedItems.reduce(
          (sum, item) => sum + (parseFloat(item.receivedQty) || 0),
          0
        );
        if (Math.abs(submittedTotalQty - existingTotalQty) > 0.001) {
          throw new APIError(
            "Receiving quantities cannot be edited",
            400,
            "RECEIPT_QTY_LOCKED"
          );
        }
        const existingKeyMap = new Map();
        for (const item of existingItems) {
          if (item?.key) {
            existingKeyMap.set(
              item.key,
              (existingKeyMap.get(item.key) || 0) + (parseFloat(item.receivedQty) || 0)
            );
          }
        }
        if (existingKeyMap.size > 0 && receiptData.receivedItems.every((item) => item?.key)) {
          const submittedKeyMap = new Map();
          for (const item of receiptData.receivedItems) {
            submittedKeyMap.set(
              item.key,
              (submittedKeyMap.get(item.key) || 0) + (parseFloat(item.receivedQty) || 0)
            );
          }
          if (existingKeyMap.size !== submittedKeyMap.size) {
            throw new APIError(
              "Receiving quantities cannot be edited",
              400,
              "RECEIPT_QTY_LOCKED"
            );
          }
          for (const [k, qty] of existingKeyMap.entries()) {
            if (Math.abs((submittedKeyMap.get(k) || 0) - qty) > 0.001) {
              throw new APIError(
                "Receiving quantities cannot be edited",
                400,
                "RECEIPT_QTY_LOCKED"
              );
            }
          }
        }
      }

      const parseNonNegativeNumber = (value, fallback, fieldLabel) => {
        if (value === undefined || value === null || value === "") return fallback;
        const parsed = Number(value);
        if (!Number.isFinite(parsed) || parsed < 0) {
          throw new APIError(`${fieldLabel} must be a non-negative number`, 400, "VALIDATION_ERROR");
        }
        return round2(parsed);
      };

      const subtotal = parseNonNegativeNumber(receiptData.subtotal, existing.subtotal || 0, "Subtotal");
      const taxAmount = parseNonNegativeNumber(receiptData.taxAmount, existing.taxAmount || 0, "Tax amount");
      const totalValue = parseNonNegativeNumber(
        receiptData.totalValue,
        round2(subtotal + taxAmount),
        "Total value"
      );
      const unitPrice = existingTotalQty > 0 ? subtotal / existingTotalQty : 0;

      const updatedReceivedItems = existingItems.map((item) => ({
        ...item,
        unitPrice,
      }));

      const newCumulativeReceived = po.receipts.reduce(
        (sum, r) => sum + (parseFloat(r.totalReceivedQty) || 0),
        0
      );
      const isFull = isPoReceiptComplete(po, po.receipts);
      const receiptStatus = isFull ? "COMPLETE" : "PARTIAL";
      const newPOStatus =
        po.status === "CLOSED"
          ? "CLOSED"
          : newCumulativeReceived <= 0
            ? "DRAFT"
            : isFull
              ? "RECEIVED"
              : "PO_PARTIAL_RECEIVED";

      const resolvedActualDeliveryDate = receiptData.actualDeliveryDate
        ? new Date(receiptData.actualDeliveryDate)
        : existing.actualDeliveryDate;
      const cleanOptionalString = (val, fallback) => {
        if (val === undefined) return fallback;
        const trimmed = val == null ? "" : String(val).trim();
        return trimmed ? trimmed : null;
      };
      const resolvedSupplierInvoiceNo = cleanOptionalString(
        receiptData.supplierInvoiceNo,
        existing.supplierInvoiceNo
      );
      const resolvedPurchaseType = cleanOptionalString(
        receiptData.purchaseType,
        existing.purchaseType
      );
      const resolvedPlaceOfSupply = cleanOptionalString(
        receiptData.placeOfSupply,
        existing.placeOfSupply
      );
      const resolvedItemDescription = cleanOptionalString(
        receiptData.itemDescription,
        existing.itemDescription
      );
      const resolvedNotes = cleanOptionalString(receiptData.notes, existing.notes);

      const mergedReceipts = po.receipts.map((r) =>
        r.id === receiptId
          ? {
              ...r,
              totalReceivedQty: existingTotalQty,
              subtotal,
              taxAmount,
              totalValue,
            }
          : r
      );
      const poPricing = summarizeReceiptsPricing(mergedReceipts);

      // Run in a transaction: update receipt, sync PO pricing (without touching supplierInvoiceNo or inventory cost), create log
      const [updatedReceipt] = await prisma.$transaction([
        prisma.purchaseOrderReceipt.update({
          where: { id: receiptId },
          data: {
            receivedDate: receiptData.receivedDate ? new Date(receiptData.receivedDate) : existing.receivedDate,
            receivedItems: updatedReceivedItems,
            totalReceivedQty: existingTotalQty,
            totalValue,
            actualDeliveryDate: resolvedActualDeliveryDate,
            unitPrice,
            subtotal,
            taxAmount,
            supplierInvoiceNo: resolvedSupplierInvoiceNo,
            purchaseType: resolvedPurchaseType,
            placeOfSupply: resolvedPlaceOfSupply,
            itemDescription: resolvedItemDescription,
            notes: resolvedNotes,
            status: receiptStatus,
            updatedBy: receiptData.updatedBy,
          },
        }),
        prisma.purchaseOrder.update({
          where: { id: poId },
          data: {
            receivedQty: newCumulativeReceived,
            status: newPOStatus,
            unitPrice: poPricing.unitPrice,
            subtotal: poPricing.subtotal,
            taxAmount: poPricing.taxAmount,
            totalValue: poPricing.totalValue,
            purchaseType: resolvedPurchaseType,
            placeOfSupply: resolvedPlaceOfSupply,
            itemDescription: resolvedItemDescription,
            ...(resolvedActualDeliveryDate && { actualDeliveryDate: resolvedActualDeliveryDate }),
            updatedBy: receiptData.updatedBy,
          },
        }),
        prisma.purchaseReceiptLog.create({
          data: {
            receiptNumber: existing.receiptNumber,
            purchaseOrderId: poId,
            purchaseReceiptId: receiptId,
            receivedItems: updatedReceivedItems,
            totalReceivedQty: existingTotalQty,
            createdBy: receiptData.updatedBy,
            createdAt: new Date(),
            status: receiptStatus,
          },
        }),
      ]);

      return {
        receipt: updatedReceipt,
        poStatus: newPOStatus,
        cumulativeReceivedQty: newCumulativeReceived,
        orderedQty: po.quantity,
      };
    } catch (error) {
      if (error instanceof APIError) throw error;
      console.error("Error updating receipt:", error);
      throw new APIError("Failed to update receipt", 500, "UPDATE_RECEIPT_ERROR");
    }
  }

  /**
   * Get all receipts for a purchase order
   * @param {number} poId
   */
  async getPOReceipts(poId) {
    try {
      const po = await prisma.purchaseOrder.findUnique({
        where: { id: poId, deleteStatus: false },
      });
      if (!po) throw new APIError("Purchase order not found", 404, "PO_NOT_FOUND");

      const receipts = await prisma.purchaseOrderReceipt.findMany({
        where: { purchaseOrderId: poId, deleteStatus: false },
        include: {
          createdByUser: { select: { id: true, name: true, usercode: true } },
        },
        orderBy: { createdAt: "desc" },
      });

      const totalReceived = receipts.reduce((sum, r) => sum + (r.totalReceivedQty || 0), 0);
      const hasVendorInvoice = await hasActiveVendorInvoice(prisma, poId);

      return {
        receipts,
        orderedQty: po.quantity,
        totalReceivedQty: totalReceived,
        pendingQty: Math.max(0, po.quantity - totalReceived),
        poStatus: po.status,
        hasVendorInvoice,
      };
    } catch (error) {
      if (error instanceof APIError) throw error;
      console.error("Error fetching PO receipts:", error);
      throw new APIError("Failed to fetch receipts", 500, "FETCH_RECEIPTS_ERROR");
    }
  }
  /**
   * Get all receipt logs for a purchase order (all logs for all receipts of a PO)
   * @param {number} poId
   * @returns {Promise<Array>} Array of logs, newest first
   */
  async getPOReceiptLogs(poId) {
    try {
      // Optional: validate PO exists
      const po = await prisma.purchaseOrder.findUnique({
        where: { id: poId, deleteStatus: false },
      });
  
      if (!po) {
        throw new APIError("Purchase order not found", 404, "PO_NOT_FOUND");
      }
  
      const logs = await prisma.purchaseReceiptLog.findMany({
        where: {
          purchaseOrderId: poId,
          deleteStatus: false,
        },
        include: {
          createdByUser: {
            select: { id: true, name: true, usercode: true },
          },
          updatedByUser: {
            select: { id: true, name: true, usercode: true },
          },
          purchaseReceipt: {
            select: { id: true, receiptNumber: true },
          },
        },
        orderBy: { createdAt: "desc" },
      });
  
      return logs;
    } catch (error) {
      if (error instanceof APIError) throw error;
  
      console.error("Error fetching receipt logs:", error);
      throw new APIError(
        "Failed to fetch receipt logs",
        500,
        "FETCH_RECEIPT_LOGS_ERROR"
      );
    }
  }

  /**
   * Get inward status for a specific receipt.
   * Returns the receipt's receivedItems alongside already-inwarded quantities per row.
   * @param {number} poId
   * @param {number} receiptId
   */
  async getReceiptInwardStatus(poId, receiptId) {
    try {
      const receipt = await prisma.purchaseOrderReceipt.findFirst({
        where: { id: receiptId, purchaseOrderId: poId, deleteStatus: false },
        include: {
          purchaseOrder: {
            select: {
              id: true, poNumber: true, orderType: true,
              lens_id: true, category_id: true, Type_id: true,
              coating_id: true, dia_id: true, fitting_id: true, tinting_id: true,
              vendorId: true, rightEye: true, leftEye: true,
              rightSpherical: true, rightCylindrical: true, rightAdd: true, rightAxis: true,
              leftSpherical: true, leftCylindrical: true, leftAdd: true, leftAxis: true,
              lensType: { select: { id: true, name: true } },
            },
          },
        },
      });

      if (!receipt) {
        throw new APIError("Receipt not found", 404, "RECEIPT_NOT_FOUND");
      }

      const receivedItems = Array.isArray(receipt.receivedItems) ? receipt.receivedItems : [];

      // Fetch all receipt-created inventory items (including RESERVED qty=0 and dispatched
      // deleteStatus=true) with INWARD_PO txns so auto-inwarded units count accurately.
      const allReceiptItems = await prisma.inventoryItem.findMany({
        where: { purchaseReceiptId: receiptId },
        select: {
          ...RECEIPT_INWARD_ITEM_SELECT,
          location: { select: { id: true, name: true } },
          tray: { select: { id: true, name: true } },
        },
      });

      const inwardedByRow = buildInwardedByReceiptKey(allReceiptItems, receivedItems);
      const existingItems = allReceiptItems.filter((item) => !item.deleteStatus);

      return { receipt, inwardedByRow, existingItems };
    } catch (error) {
      if (error instanceof APIError) throw error;
      console.error("Error fetching receipt inward status:", error);
      throw new APIError(
        "Failed to fetch receipt inward status",
        500,
        "FETCH_RECEIPT_INWARD_STATUS_ERROR"
      );
    }
  }

  /**
   * Move received items from a PO receipt into Inventory (INWARD_PO).
   * Each inward row can have multiple splits (different location/tray per qty).
   * Progressive R/L rows are stored as separate single-eye inventory items with ADD.
   *
   * @param {number} poId
   * @param {number} receiptId
   * @param {Array}  inwardRows  - [{ key, spherical, cylindrical, add?, eye?, splits: [{ location_id, tray_id, qty }] }]
   * @param {number} createdBy
   */
  async inwardReceiptToInventory(poId, receiptId, inwardRows, createdBy) {
    const inventoryService = new InventoryService();

    try {
      // 1. Load PO with lensType + eye powers (for single PO progressive)
      const po = await prisma.purchaseOrder.findUnique({
        where: { id: poId, deleteStatus: false },
        include: { lensType: { select: { id: true, name: true } } },
      });
      if (!po) throw new APIError("Purchase order not found", 404, "PO_NOT_FOUND");
      if (po.status === "CANCELLED") throw new APIError("Cannot inward items from a cancelled PO", 400, "PO_CANCELLED");

      // 2. Load receipt
      const receipt = await prisma.purchaseOrderReceipt.findFirst({
        where: { id: receiptId, purchaseOrderId: poId, deleteStatus: false },
      });
      if (!receipt) throw new APIError("Receipt not found", 404, "RECEIPT_NOT_FOUND");

      if (!inwardRows || inwardRows.length === 0) {
        throw new APIError("No inward rows provided", 400, "NO_INWARD_ROWS");
      }

      // 3. Build a quick-lookup map over receivedItems in this receipt
      const receivedItems = Array.isArray(receipt.receivedItems) ? receipt.receivedItems : [];
      const receivedMap = {};
      for (const ri of receivedItems) {
        const k = ri.key || `sph_${ri.spherical}_cyl_${ri.cylindrical}`;
        receivedMap[k] = ri;
      }

      // 4. Already-inwarded quantities keyed by receipt item key (uses INWARD_PO txns)
      const existingItems = await prisma.inventoryItem.findMany({
        where: { purchaseReceiptId: receiptId },
        select: RECEIPT_INWARD_ITEM_SELECT,
      });
      const alreadyInwardedByKey = buildInwardedByReceiptKey(existingItems, receivedItems);

      // 5. Validate each inward row and collect all splits to process
      let totalNewQty = 0;
      const splitsToCreate = [];
      const isBulk = po.orderType === "Bulk";

      for (const row of inwardRows) {
        const { key, splits } = row;
        if (!splits || splits.length === 0) continue;

        const rowSplitQty = splits.reduce((s, sp) => s + (parseFloat(sp.qty) || 0), 0);
        if (rowSplitQty <= 0) continue;

        const receivedItem = receivedMap[key];
        const rowReceivedQty = receivedItem ? (parseFloat(receivedItem.receivedQty) || 0) : 0;
        const fromKey = parseReceiptItemKey(key);
        const powers = resolveReceivedItemPowers({
          ...(receivedItem || {}),
          key,
          spherical: row.spherical ?? receivedItem?.spherical ?? fromKey.spherical,
          cylindrical: row.cylindrical ?? receivedItem?.cylindrical ?? fromKey.cylindrical,
          add: row.add ?? receivedItem?.add ?? fromKey.add,
          eye: row.eye ?? receivedItem?.eye ?? fromKey.eye,
        });

        if (rowReceivedQty <= 0) {
          throw new APIError(
            `Row ${powers.spherical}/${powers.add ?? powers.cylindrical}${powers.eye ? ` (${powers.eye})` : ""} has no received qty`,
            400,
            "INVALID_ROW"
          );
        }

        const alreadyInwarded = alreadyInwardedByKey[key] || 0;
        const pendingQty = rowReceivedQty - alreadyInwarded;

        if (rowSplitQty > pendingQty + 0.001) {
          throw new APIError(
            `Row SPH ${powers.spherical} / ${powers.add != null ? `ADD ${powers.add}` : `CYL ${powers.cylindrical}`}${powers.eye ? ` (${powers.eye})` : ""}: inward qty (${rowSplitQty}) exceeds pending qty (${pendingQty.toFixed(2)})`,
            400,
            "OVER_INWARD"
          );
        }

        for (const split of splits) {
          const qty = parseFloat(split.qty) || 0;
          if (qty <= 0) continue;
          if (!split.location_id) throw new APIError("Location is required for each split", 400, "LOCATION_REQUIRED");

          splitsToCreate.push({
            key,
            spherical: powers.spherical,
            cylindrical: powers.cylindrical,
            add: powers.add,
            eye: powers.eye,
            qty,
            location_id: parseInt(split.location_id, 10),
            tray_id: split.tray_id ? parseInt(split.tray_id, 10) : null,
          });
          totalNewQty += qty;
        }
      }

      if (splitsToCreate.length === 0 || totalNewQty <= 0) {
        throw new APIError("No valid inward quantities provided", 400, "NO_VALID_QTY");
      }

      // 6. Create one InventoryItem per split (R and L are separate items)
      const createdItemIds = [];

      for (const split of splitsToCreate) {
        const eyeFields = buildInventoryEyeFields({
          eye: split.eye,
          spherical: split.spherical,
          cylindrical: split.cylindrical,
          add: split.add,
          po,
          isBulk,
        });

        const itemData = {
          lens_id: po.lens_id,
          category_id: po.category_id || null,
          Type_id: po.Type_id || null,
          coating_id: po.coating_id || null,
          dia_id: po.dia_id || null,
          fitting_id: po.fitting_id || null,
          tinting_id: po.tinting_id || null,
          location_id: split.location_id,
          tray_id: split.tray_id,
          quantity: split.qty,
          costPrice: 0,
          batchNo: receipt.receiptNumber,
          purchaseOrderId: poId,
          purchaseReceiptId: receiptId,
          vendorId: po.vendorId,
          ...eyeFields,
          status: "AVAILABLE",
          createdBy,
        };

        const result = await inventoryService.createInventoryItem(itemData);
        createdItemIds.push(result.inventoryItem.id);
      }

      // 7. Update receipt.inwardedQty
      const newInwardedQty = (parseFloat(receipt.inwardedQty) || 0) + totalNewQty;
      await prisma.purchaseOrderReceipt.update({
        where: { id: receiptId },
        data: { inwardedQty: newInwardedQty, updatedBy: createdBy },
      });

      // 8. If all received qty across receipts is inwarded, mark PO CLOSED (unless billed/paid)
      const allReceipts = await prisma.purchaseOrderReceipt.findMany({
        where: { purchaseOrderId: poId, deleteStatus: false },
        select: { id: true, inwardedQty: true, totalReceivedQty: true },
      });

      let totalPoInwardedQty = 0;
      let totalPoReceivedQty = 0;
      for (const r of allReceipts) {
        if (r.id === receiptId) {
          totalPoInwardedQty += newInwardedQty;
        } else {
          totalPoInwardedQty += parseFloat(r.inwardedQty) || 0;
        }
        totalPoReceivedQty += parseFloat(r.totalReceivedQty) || 0;
      }

      const canClose =
        po.status !== "PAID" &&
        po.status !== "INVOICE_RECEIVED" &&
        po.status !== "CANCELLED";
      if (
        canClose &&
        totalPoReceivedQty > 0 &&
        totalPoInwardedQty + 0.001 >= totalPoReceivedQty
      ) {
        await prisma.purchaseOrder.update({
          where: { id: poId },
          data: { status: "CLOSED", updatedBy: createdBy },
        });
      }

      return {
        createdCount: createdItemIds.length,
        totalInwardedQty: totalNewQty,
        newReceiptInwardedQty: newInwardedQty,
        inventoryItemIds: createdItemIds,
      };
    } catch (error) {
      if (error instanceof APIError) throw error;
      console.error("Error inwarding receipt to inventory:", error);
      throw new APIError(
        error.message || "Failed to inward receipt to inventory",
        500,
        "INWARD_RECEIPT_ERROR"
      );
    }
  }
}

export default new PurchaseOrderService();

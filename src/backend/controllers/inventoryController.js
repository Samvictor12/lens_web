import InventoryService, { parseTopLowSellingDays } from '../services/inventory.service.js';
import {
  createCycleCountSession,
  listCycleCountSessions,
  getCycleCountSession,
  getTrayBook,
  recordTrayCount,
  recountLine,
  acceptVariance,
  postCycleCountSession,
  updateCycleCountSessionLocation,
  cancelCycleCountSession,
} from '../services/inventoryCycleCount.service.js';
import {
  validateCreateInventoryItem,
  validateCreateInventoryTransaction,
  validateQueryParams,
  validateIdParam
} from '../dto/inventoryDto.js';
import { APIError } from '../middleware/errorHandler.js';
import { computeQueueSoftAllocation } from '../services/saleOrderWorkflowService.js';

/**
 * Inventory Controller
 * Handles HTTP requests for Inventory operations
 */
export class InventoryController {
  constructor() {
    this.inventoryService = new InventoryService();
  }

  /**
   * Create a new inventory item (inward entry)
   * @route POST /api/inventory/items
   */
  async createInventoryItem(req, res, next) {
    try {
      // Add user ID from auth middleware
      const requestData = { ...req.body, createdBy: req.user.id };
      
      // Validate request body
      const validation = validateCreateInventoryItem(requestData);

      if (!validation.isValid) {
        return res.status(400).json({
          success: false,
          message: 'Validation failed',
          errors: validation.errors
        });
      }

      // Create inventory item
      const result = await this.inventoryService.createInventoryItem(validation.data);

      res.status(201).json({
        success: true,
        data: result,
        message: 'Inventory item created successfully'
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Bulk inward from power grid
   * @route POST /api/inventory/bulk-inward
   */
  async bulkInwardFromGrid(req, res, next) {
    try {
      const result = await this.inventoryService.bulkInwardFromGrid(req.body, req.user.id);
      res.status(201).json({
        success: true,
        data: result,
        message: `${result.createdCount} inventory item(s) created`,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Get paginated list of inventory items
   * @route GET /api/inventory/items
   */
  async getInventoryItems(req, res, next) {
    try {
      // Validate query parameters
      const validation = validateQueryParams(req.query);

      if (!validation.isValid) {
        return res.status(400).json({
          success: false,
          message: 'Invalid query parameters',
          errors: validation.errors
        });
      }

      // Get inventory items
      const result = await this.inventoryService.getInventoryItems(validation.data);

      res.json({
        success: true,
        data: result.inventoryItems,
        pagination: result.pagination
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Get pending PO receipt inward queue for inventory users
   * @route GET /api/inventory/inward-queue
   */
  async getInventoryInwardQueue(req, res, next) {
    try {
      const validation = validateQueryParams(req.query);

      if (!validation.isValid) {
        return res.status(400).json({
          success: false,
          message: 'Invalid query parameters',
          errors: validation.errors,
        });
      }

      const result = await this.inventoryService.getInventoryInwardQueue(validation.data);

      res.json({
        success: true,
        data: result.queueItems,
        pagination: result.pagination,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Dispose or Reuse a QC return from Inward Queue
   * @route POST /api/inventory/qc-returns/:id/disposition
   */
  async dispositionQcReturn(req, res, next) {
    try {
      const idValidation = validateIdParam(req.params.id);
      if (!idValidation.isValid) {
        return res.status(400).json({
          success: false,
          message: 'Invalid QC return ID',
          errors: idValidation.errors,
        });
      }

      const disposition = String(req.body?.disposition || '').trim().toUpperCase();
      if (disposition !== 'REUSE' && disposition !== 'DISPOSE') {
        return res.status(400).json({
          success: false,
          message: 'disposition must be REUSE or DISPOSE',
        });
      }

      const remark =
        typeof req.body?.remark === 'string' ? req.body.remark.trim() : '';

      const locationId =
        req.body?.locationId !== undefined && req.body?.locationId !== null
          ? req.body.locationId
          : undefined;
      const trayId =
        req.body?.trayId !== undefined && req.body?.trayId !== null
          ? req.body.trayId
          : undefined;

      const result = await this.inventoryService.dispositionQcReturn(
        idValidation.data.id,
        disposition,
        remark || null,
        req.user?.id,
        { locationId, trayId }
      );

      res.json({
        success: true,
        data: result,
        message:
          disposition === 'REUSE'
            ? 'Lens returned to available stock'
            : 'Lens marked as disposed',
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Get inventory item by ID
   * @route GET /api/inventory/items/:id
   */
  async getInventoryItemById(req, res, next) {
    try {
      // Validate ID parameter
      const validation = validateIdParam(req.params.id);

      if (!validation.isValid) {
        return res.status(400).json({
          success: false,
          message: 'Invalid ID parameter',
          errors: validation.errors
        });
      }

      // Get inventory item
      const inventoryItem = await this.inventoryService.getInventoryItemById(validation.data.id);

      res.json({
        success: true,
        data: inventoryItem
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Update inventory item
   * @route PUT /api/inventory/items/:id
   */
  async updateInventoryItem(req, res, next) {
    try {
      // Validate ID parameter
      const validation = validateIdParam(req.params.id);

      if (!validation.isValid) {
        return res.status(400).json({
          success: false,
          message: 'Invalid ID parameter',
          errors: validation.errors
        });
      }

      // Add user ID for update tracking
      const updateData = { ...req.body, updatedBy: req.user.id };

      // Update inventory item
      const inventoryItem = await this.inventoryService.updateInventoryItem(
        validation.data.id,
        updateData
      );

      res.json({
        success: true,
        data: inventoryItem,
        message: 'Inventory item updated successfully'
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Get paginated list of inventory transactions
   * @route GET /api/inventory/transactions
   */
  async getInventoryTransactions(req, res, next) {
    try {
      // Validate query parameters
      const validation = validateQueryParams(req.query);

      if (!validation.isValid) {
        return res.status(400).json({
          success: false,
          message: 'Invalid query parameters',
          errors: validation.errors
        });
      }

      // Get inventory transactions
      const result = await this.inventoryService.getInventoryTransactions(validation.data);

      res.json({
        success: true,
        data: result.transactions,
        pagination: result.pagination
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Create inventory transaction (for stock movements)
   * @route POST /api/inventory/transactions
   */
  async createInventoryTransaction(req, res, next) {
    try {
      // Add user ID from auth middleware
      const requestData = { ...req.body, createdBy: req.user.id };
      
      // Validate request body
      const validation = validateCreateInventoryTransaction(requestData);

      if (!validation.isValid) {
        return res.status(400).json({
          success: false,
          message: 'Validation failed',
          errors: validation.errors
        });
      }

      // Create inventory transaction
      const transaction = await this.inventoryService.createInventoryTransaction(validation.data);

      res.status(201).json({
        success: true,
        data: transaction,
        message: 'Inventory transaction created successfully'
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Get inventory stock summary
   * @route GET /api/inventory/stock
   */
  async getInventoryStock(req, res, next) {
    try {
      // Validate query parameters
      const validation = validateQueryParams(req.query);

      if (!validation.isValid) {
        return res.status(400).json({
          success: false,
          message: 'Invalid query parameters',
          errors: validation.errors
        });
      }

      // Get inventory stock
      const result = await this.inventoryService.getInventoryStock(validation.data);

      res.json({
        success: true,
        data: result.stockItems,
        pagination: result.pagination
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Reserve inventory for sale order
   * @route POST /api/inventory/reserve
   */
  async reserveInventoryForSale(req, res, next) {
    try {
      const { inventoryItemId, quantity, saleOrderId } = req.body;

      if (!inventoryItemId || !quantity || !saleOrderId) {
        return res.status(400).json({
          success: false,
          message: 'inventoryItemId, quantity, and saleOrderId are required'
        });
      }

      const result = await this.inventoryService.reserveInventoryForSale(
        parseInt(inventoryItemId),
        parseFloat(quantity),
        parseInt(saleOrderId),
        req.user.id
      );

      res.json({
        success: true,
        data: result,
        message: 'Inventory reserved successfully'
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Get dropdown data for inventory forms
   * @route GET /api/inventory/dropdowns
   */
  async getInventoryDropdowns(req, res, next) {
    try {
      const godownType = req.query?.godownType || null;
      const dropdowns = await this.inventoryService.getInventoryDropdowns({
        godownType,
      });

      res.json({
        success: true,
        data: dropdowns
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Get inventory dashboard statistics
   * @route GET /api/inventory/dashboard
   * Merges hard reservedItems from InventoryStock with softReservedQty from
   * queue FIFO soft allocation (display-only; no reservedStock write).
   */
  async getInventoryDashboard(req, res, next) {
    try {
      const godownType = req.query?.godownType;
      const [stats, softAlloc] = await Promise.all([
        this.inventoryService.getInventoryDashboardEnhanced({ godownType }),
        computeQueueSoftAllocation(
          godownType === 'STOCK' || godownType === 'RX'
            ? { procurementType: godownType }
            : {}
        ),
      ]);
      res.json({
        success: true,
        data: {
          ...stats,
          softReservedQty: softAlloc?.softReservedQty ?? 0,
        },
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Get tray occupancy information
   * @route GET /api/v1/inventory/tray-occupancy/:trayId
   */
  async getTrayOccupancy(req, res, next) {
    try {
      const { trayId } = req.params;
      const occupancy = await this.inventoryService.getTrayOccupancy(
        parseInt(trayId)
      );
      res.json({
        success: true,
        data: occupancy,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Get inventory stock with grouping support
   * @route GET /api/v1/inventory/stock-grouped
   */
  async getInventoryStockGrouped(req, res, next) {
    try {
      const queryParams = {
        page: parseInt(req.query.page) || 1,
        limit: parseInt(req.query.limit) || 10,
        lens_id: req.query.lens_id ? parseInt(req.query.lens_id) : null,
        location_id: req.query.location_id
          ? parseInt(req.query.location_id)
          : null,
        tray_id: req.query.tray_id ? parseInt(req.query.tray_id) : null,
        category_id: req.query.category_id
          ? parseInt(req.query.category_id)
          : null,
        groupBy: req.query.groupBy || null,
        search: req.query.search || "",
        sph: req.query.sph || null,
        cyl: req.query.cyl || null,
        add: req.query.add || null,
        godownType: req.query.godownType || null,
      };

      const result = await this.inventoryService.getInventoryStockWithGrouping(
        queryParams
      );
      res.json({
        success: true,
        data: result.data,
        grouping: result.grouping,
        total: result.total || 0,
        pagination: {
          page: queryParams.page,
          limit: queryParams.limit,
          total: result.total || 0,
        },
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Get items below low stock threshold
   * @route GET /api/v1/inventory/low-stock-items
   */
  async getLowStockItems(req, res, next) {
    try {
      const godownType = req.query?.godownType || null;
      const lowStockItems = await this.inventoryService.getItemsBelowThreshold(
        godownType
      );
      res.json({
        success: true,
        data: lowStockItems,
        count: lowStockItems.length,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Get stock value report
   * @route GET /api/v1/inventory/reports/value
   */
  async getStockValueReport(req, res, next) {
    try {
      const queryParams = {
        startDate: req.query.startDate || null,
        endDate: req.query.endDate || null,
        groupBy: req.query.groupBy || "lens_id",
        godownType: req.query.godownType || null,
      };

      const report = await this.inventoryService.getStockValueReport(
        queryParams
      );
      res.json({
        success: true,
        data: report.data,
        summary: report.summary,
        trend: report.trend,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Get product spec count trend
   * @route GET /api/inventory/reports/spec-trend
   */
  async getInventorySpecCountTrend(req, res, next) {
    try {
      const { startDate, endDate, lensTypeId } = req.query;
      const result = await this.inventoryService.getInventorySpecCountTrend({
        startDate,
        endDate,
        lensTypeId,
      });
      res.json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Get top 10 and low 10 selling products
   * @route GET /api/inventory/reports/top-low-selling
   */
  async getTopLowSellingProducts(req, res, next) {
    try {
      const { days = 30, godownType = null } = req.query;
      const result = await this.inventoryService.getTopLowSellingProducts({
        days: parseTopLowSellingDays(days),
        godownType,
      });
      res.json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Get inventory stock pivot
   * @route GET /api/inventory/reports/stock-pivot
   */
  async getInventoryStockPivot(req, res, next) {
    try {
      const queryParams = {
        lens_id: req.query.lens_id ? parseInt(req.query.lens_id, 10) : null,
        category_id: req.query.category_id ? parseInt(req.query.category_id, 10) : null,
        Type_id: req.query.Type_id ? parseInt(req.query.Type_id, 10) : null,
        coating_id: req.query.coating_id ? parseInt(req.query.coating_id, 10) : null,
        location_id: req.query.location_id ? parseInt(req.query.location_id, 10) : null,
        search: req.query.search || "",
        sph: req.query.sph || null,
        cyl: req.query.cyl || null,
        add: req.query.add || null,
        godownType: req.query.godownType || null,
      };

      const result = await this.inventoryService.getInventoryStockPivot(queryParams);
      res.json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  /** @route GET /api/inventory/spec-alerts */
  async getSpecAlerts(req, res, next) {
    try {
      const result = await this.inventoryService.getSpecAlerts({
        godownType: req.query.godownType,
        type: req.query.type,
        page: req.query.page,
        limit: req.query.limit,
        lens_id: req.query.lens_id,
      });
      res.json({ success: true, ...result });
    } catch (error) {
      next(error);
    }
  }

  /** @route GET /api/inventory/spec-thresholds */
  async listSpecThresholds(req, res, next) {
    try {
      const data = await this.inventoryService.listSpecThresholds({
        lens_id: req.query.lens_id,
        godownType: req.query.godownType,
      });
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  /** @route POST /api/inventory/spec-thresholds */
  async upsertSpecThresholds(req, res, next) {
    try {
      const rows = Array.isArray(req.body) ? req.body : [req.body];
      const data = await this.inventoryService.upsertSpecThresholds(rows, req.user.id);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  /** @route POST /api/inventory/spec-thresholds/generate */
  async generateSpecThresholds(req, res, next) {
    try {
      const data = await this.inventoryService.generateSpecThresholds(req.body, req.user.id);
      res.status(201).json({ success: true, data, count: data.length });
    } catch (error) {
      next(error);
    }
  }

  /** @route DELETE /api/inventory/spec-thresholds/:id */
  async deleteSpecThreshold(req, res, next) {
    try {
      if (req.query.lens_id && req.query.godownType) {
        const result = await this.inventoryService.deleteSpecThresholdsByLens(
          req.query.lens_id,
          req.query.godownType
        );
        return res.json({ success: true, ...result });
      }
      const result = await this.inventoryService.deleteSpecThreshold(req.params.id);
      res.json({ success: true, ...result });
    } catch (error) {
      next(error);
    }
  }

  async createCycleCountSession(req, res, next) {
    try {
      const session = await createCycleCountSession({
        godownType: req.body.godownType || req.query.godownType,
        locationId: req.body.locationId ? parseInt(req.body.locationId, 10) : null,
        recountThreshold: req.body.recountThreshold,
        notes: req.body.notes,
        createdBy: req.user.id,
      });
      res.status(201).json({ success: true, data: session });
    } catch (error) {
      next(error);
    }
  }

  async listCycleCountSessions(req, res, next) {
    try {
      const sessions = await listCycleCountSessions({
        godownType: req.query.godownType,
        limit: req.query.limit,
      });
      res.json({ success: true, data: sessions });
    } catch (error) {
      next(error);
    }
  }

  async getCycleCountSession(req, res, next) {
    try {
      const session = await getCycleCountSession(req.params.id, req.query.godownType);
      res.json({ success: true, data: session });
    } catch (error) {
      next(error);
    }
  }

  async getCycleCountTrayBook(req, res, next) {
    try {
      const book = await getTrayBook({
        sessionId: req.params.id,
        trayId: req.query.trayId,
        godownType: req.query.godownType,
      });
      res.json({ success: true, data: book });
    } catch (error) {
      next(error);
    }
  }

  async recordCycleCount(req, res, next) {
    try {
      const session = await recordTrayCount({
        sessionId: req.params.id,
        trayId: req.body.trayId,
        lines: req.body.lines,
        userId: req.user.id,
        godownType: req.query.godownType || req.body.godownType,
      });
      res.json({ success: true, data: session });
    } catch (error) {
      next(error);
    }
  }

  async recountCycleCountLine(req, res, next) {
    try {
      const session = await recountLine({
        sessionId: req.params.id,
        lineId: req.params.lineId,
        countedQty: req.body.countedQty,
        userId: req.user.id,
        godownType: req.query.godownType || req.body.godownType,
      });
      res.json({ success: true, data: session });
    } catch (error) {
      next(error);
    }
  }

  async acceptCycleCountVariance(req, res, next) {
    try {
      const session = await acceptVariance({
        sessionId: req.params.id,
        lineId: req.params.lineId,
        userId: req.user.id,
        godownType: req.query.godownType || req.body.godownType,
      });
      res.json({ success: true, data: session });
    } catch (error) {
      next(error);
    }
  }

  async postCycleCountSession(req, res, next) {
    try {
      const session = await postCycleCountSession({
        sessionId: req.params.id,
        userId: req.user.id,
        godownType: req.query.godownType || req.body.godownType,
      });
      res.json({ success: true, data: session, message: "Cycle count posted" });
    } catch (error) {
      next(error);
    }
  }

  async updateCycleCountSessionLocation(req, res, next) {
    try {
      const rawLocId = req.body.locationId;
      const session = await updateCycleCountSessionLocation({
        sessionId: req.params.id,
        locationId: rawLocId ? parseInt(rawLocId, 10) : null,
        userId: req.user.id,
        godownType: req.query.godownType || req.body.godownType,
      });
      res.json({ success: true, data: session, message: "Cycle count scope updated" });
    } catch (error) {
      next(error);
    }
  }

  async cancelCycleCountSession(req, res, next) {
    try {
      const session = await cancelCycleCountSession({
        sessionId: req.params.id,
        userId: req.user.id,
        godownType: req.query.godownType || req.body.godownType,
      });
      res.json({ success: true, data: session, message: "Cycle count cancelled" });
    } catch (error) {
      next(error);
    }
  }
}

export default InventoryController;
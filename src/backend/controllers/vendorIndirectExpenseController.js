import { VendorIndirectExpenseService } from '../services/vendorIndirectExpenseService.js';

const service = new VendorIndirectExpenseService();

export class VendorIndirectExpenseController {
  async list(req, res, next) {
    try {
      res.json({ success: true, ...(await service.list(req.query)) });
    } catch (e) {
      next(e);
    }
  }

  async create(req, res, next) {
    try {
      res.status(201).json({
        success: true,
        data: await service.create(req.body, req.user.id),
        message: 'Indirect expense marked',
      });
    } catch (e) {
      next(e);
    }
  }

  async pay(req, res, next) {
    try {
      res.status(201).json({
        success: true,
        data: await service.pay(req.body, req.user.id),
        message: 'Expense bill payment recorded',
      });
    } catch (e) {
      next(e);
    }
  }

  async getById(req, res, next) {
    try {
      res.json({ success: true, data: await service.getById(req.params.id) });
    } catch (e) {
      next(e);
    }
  }

  async update(req, res, next) {
    try {
      res.json({
        success: true,
        data: await service.update(req.params.id, req.body, req.user.id),
        message: 'Indirect expense updated',
      });
    } catch (e) {
      next(e);
    }
  }

  async listPayments(req, res, next) {
    try {
      res.json({ success: true, ...(await service.listPayments(req.query)) });
    } catch (e) {
      next(e);
    }
  }

  async getPaymentById(req, res, next) {
    try {
      res.json({ success: true, data: await service.getPaymentById(req.params.id) });
    } catch (e) {
      next(e);
    }
  }

  async updatePayment(req, res, next) {
    try {
      res.json({
        success: true,
        data: await service.updatePayment(req.params.id, req.body, req.user.id),
        message: 'Expense payment updated',
      });
    } catch (e) {
      next(e);
    }
  }
}

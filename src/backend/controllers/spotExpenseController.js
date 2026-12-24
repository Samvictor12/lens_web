import fs from 'fs';
import { SpotExpenseService, absolutePreviewUrls } from '../services/spotExpenseService.js';

const service = new SpotExpenseService();

function removeUploaded(files) {
  for (const file of files || []) {
    if (file?.path) fs.unlink(file.path, () => {});
  }
}

function originOf(req) {
  return `${req.protocol}://${req.get('host')}`;
}

export class SpotExpenseController {
  async list(req, res, next) {
    try {
      const { from, to, categoryId, expenseForLedgerId } = req.query;
      const data = await service.list({ from, to, categoryId, expenseForLedgerId });
      res.json({ success: true, data });
    } catch (e) {
      next(e);
    }
  }

  async getById(req, res, next) {
    try {
      const data = await service.getById(parseInt(req.params.id, 10));
      res.json({ success: true, data: absolutePreviewUrls(data, originOf(req)) });
    } catch (e) {
      next(e);
    }
  }

  async create(req, res, next) {
    try {
      const data = await service.create(req.body, req.files, req.user.id);
      res.status(201).json({
        success: true,
        data: absolutePreviewUrls(data, originOf(req)),
        message: 'Spot expense recorded',
      });
    } catch (e) {
      removeUploaded(req.files);
      next(e);
    }
  }

  async update(req, res, next) {
    try {
      const data = await service.update(parseInt(req.params.id, 10), req.body, req.files, req.user.id);
      res.json({
        success: true,
        data: absolutePreviewUrls(data, originOf(req)),
        message: 'Spot expense updated',
      });
    } catch (e) {
      removeUploaded(req.files);
      next(e);
    }
  }
}

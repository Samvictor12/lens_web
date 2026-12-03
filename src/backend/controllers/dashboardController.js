import { DashboardService } from '../services/dashboardService.js';

const service = new DashboardService();

export class DashboardController {

  /** GET /api/dashboard/summary?from&to — operations home. Invalid or inverted range is 400. */
  async getSummary(req, res, next) {
    try {
      const exportLists = String(req.query.export || '') === 'lists';
      const data = await service.getSummary(req.query, { exportLists });
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
}

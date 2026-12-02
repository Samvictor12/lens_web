import { DashboardService } from '../services/dashboardService.js';

const service = new DashboardService();

export class DashboardController {

  /** GET /api/dashboard/summary?asOf=YYYY-MM-DD — operations home. Invalid asOf is 400. */
  async getSummary(req, res, next) {
    try {
      const exportLists = String(req.query.export || '') === 'lists';
      const data = await service.getSummary(req.query.asOf, { exportLists });
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
}

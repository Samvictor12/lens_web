/**
 * Dashboard Routes
 * Read-only aggregated summary data for the Dashboard sales widgets.
 */

import express from 'express';
import { DashboardController } from '../controllers/dashboardController.js';
import { authenticateToken } from '../middleware/auth.js';

const router = express.Router();
const controller = new DashboardController();

/**
 * @swagger
 * /api/dashboard/summary:
 *   get:
 *     summary: Operations home for a calendar day (default today)
 *     tags: [Dashboard]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: asOf
 *         schema:
 *           type: string
 *           format: date
 *         description: YYYY-MM-DD. Defaults to today. Invalid dates return 400.
 *     responses:
 *       200:
 *         description: Operations summary retrieved successfully
 *       400:
 *         description: Invalid asOf date
 *       401:
 *         description: Unauthorized
 */
router.get('/summary', authenticateToken, (req, res, next) => controller.getSummary(req, res, next));

export default router;

import { Router } from 'express';
import { VendorIndirectExpenseController } from '../controllers/vendorIndirectExpenseController.js';
import { authenticateToken, requireRole } from '../middleware/auth.js';

const router = Router();
const ctrl = new VendorIndirectExpenseController();
const guard = [authenticateToken, requireRole(['Accounts', 'Admin'])];

router.get('/', ...guard, ctrl.list.bind(ctrl));
router.post('/', ...guard, ctrl.create.bind(ctrl));
router.post('/pay', ...guard, ctrl.pay.bind(ctrl));
router.get('/payments', ...guard, ctrl.listPayments.bind(ctrl));
router.get('/payments/:id', ...guard, ctrl.getPaymentById.bind(ctrl));
router.put('/payments/:id', ...guard, ctrl.updatePayment.bind(ctrl));
router.get('/:id', ...guard, ctrl.getById.bind(ctrl));
router.put('/:id', ...guard, ctrl.update.bind(ctrl));

export default router;

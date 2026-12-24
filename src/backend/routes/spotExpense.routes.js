import { Router } from 'express';
import { SpotExpenseController } from '../controllers/spotExpenseController.js';
import { authenticateToken, requireRole } from '../middleware/auth.js';
import { spotExpenseUpload } from '../middleware/upload.js';

const router = Router();
const ctrl = new SpotExpenseController();
const guard = [authenticateToken, requireRole(['Accounts', 'Admin'])];

router.get('/', ...guard, ctrl.list.bind(ctrl));
router.post('/', ...guard, spotExpenseUpload.array('attachments', 20), ctrl.create.bind(ctrl));
router.get('/:id', ...guard, ctrl.getById.bind(ctrl));
router.put('/:id', ...guard, spotExpenseUpload.array('attachments', 20), ctrl.update.bind(ctrl));

export default router;

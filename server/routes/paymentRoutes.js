import express from 'express';
import {
  simulatePayment,
  getPaymentById,
  getMyPayments,
} from '../controllers/paymentAndOrderController.js';
import { protect } from '../middleware/authMiddleware.js';

const router = express.Router();

router.use(protect);
router.post('/simulate', simulatePayment);
router.get('/my-payments', getMyPayments);
router.get('/:id', getPaymentById);

export default router;

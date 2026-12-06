import express from 'express';
import {
  createOrder,
  createCheckoutOrderHandler,
  getMyOrders,
  getOrderById,
  cancelMyOrder,
} from '../controllers/paymentAndOrderController.js';
import { protect } from '../middleware/authMiddleware.js';
import { checkoutLimiter } from '../middleware/rateLimitMiddleware.js';

const router = express.Router();

router.use(protect);
router.post('/checkout', checkoutLimiter, createCheckoutOrderHandler);
router.post('/', checkoutLimiter, createOrder);
router.get('/my-orders', getMyOrders);
router.get('/:id', getOrderById);
router.patch('/:id/cancel', cancelMyOrder);

export default router;

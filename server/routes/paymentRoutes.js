import express from 'express';
import {
  getPaymentPublicConfigHandler,
  createGatewayPaymentOrderHandler,
  verifyGatewayPaymentHandler,
  getOrderPaymentStatusHandler,
  simulatePayment,
  getPaymentById,
  getMyPayments,
} from '../controllers/paymentAndOrderController.js';
import { protect } from '../middleware/authMiddleware.js';
import { checkoutLimiter } from '../middleware/rateLimitMiddleware.js';

const router = express.Router();

// Public non-secret payment capabilities (provider, mode, public keyId, demo flag)
router.get('/config', getPaymentPublicConfigHandler);

// All transactional & account payment routes require authentication
router.use(protect);
router.post('/orders', checkoutLimiter, createGatewayPaymentOrderHandler);
router.post('/verify', checkoutLimiter, verifyGatewayPaymentHandler);
router.get('/orders/:orderId/status', getOrderPaymentStatusHandler);
router.post('/simulate', checkoutLimiter, simulatePayment);
router.get('/my-payments', getMyPayments);
router.get('/:id', getPaymentById);

export default router;

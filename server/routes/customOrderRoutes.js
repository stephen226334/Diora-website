import express from 'express';
import {
  createCustomOrder,
  getMyCustomOrders,
  getCustomOrderById,
  addCustomerMessage,
  respondToQuotation,
} from '../controllers/customOrderController.js';
import { protect, optionalAuth } from '../middleware/authMiddleware.js';
import {
  uploadCustomReferenceImages,
  validateUploadedImagesMiddleware,
} from '../middleware/uploadMiddleware.js';
import { publicFormLimiter, uploadLimiter } from '../middleware/rateLimitMiddleware.js';

const router = express.Router();

router.post(
  '/',
  publicFormLimiter,
  uploadLimiter,
  optionalAuth,
  uploadCustomReferenceImages.array('referenceImages', 5),
  validateUploadedImagesMiddleware,
  createCustomOrder
);
router.get('/my-requests', protect, getMyCustomOrders);
router.get('/:id', protect, getCustomOrderById);
router.post('/:id/messages', protect, addCustomerMessage);
router.patch('/:id/decision', protect, respondToQuotation);

export default router;

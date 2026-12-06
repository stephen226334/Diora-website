import express from 'express';
import {
  getPublicStoreSettings,
  getActiveCoupons,
  subscribeNewsletter,
  submitContactInquiry,
} from '../controllers/storeController.js';
import { publicFormLimiter } from '../middleware/rateLimitMiddleware.js';

const router = express.Router();

router.get('/settings', getPublicStoreSettings);
router.get('/coupons', getActiveCoupons);
router.post('/newsletter', publicFormLimiter, subscribeNewsletter);
router.post('/contact', publicFormLimiter, submitContactInquiry);

export default router;

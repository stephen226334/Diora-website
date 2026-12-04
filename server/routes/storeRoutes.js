import express from 'express';
import {
  getPublicStoreSettings,
  getActiveCoupons,
  subscribeNewsletter,
  submitContactInquiry,
} from '../controllers/storeController.js';

const router = express.Router();

router.get('/settings', getPublicStoreSettings);
router.get('/coupons', getActiveCoupons);
router.post('/newsletter', subscribeNewsletter);
router.post('/contact', submitContactInquiry);

export default router;

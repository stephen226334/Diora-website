import express from 'express';
import { handleRazorpayWebhook } from '../controllers/paymentAndOrderController.js';
import { webhookLimiter } from '../middleware/rateLimitMiddleware.js';

const router = express.Router();

// Authenticated strictly via raw-body HMAC-SHA256 X-Razorpay-Signature (never browser cookies)
router.post('/razorpay', webhookLimiter, handleRazorpayWebhook);

export default router;

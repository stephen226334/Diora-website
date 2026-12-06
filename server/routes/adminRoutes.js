import express from 'express';
import {
  getDashboardStats,
  getAnalytics,
  getAdminProducts,
  getAdminOrders,
  updateAdminOrderStatus,
  getAdminCustomers,
  getAdminCustomerDetails,
  toggleCustomerStatus,
  getAdminCustomOrders,
  updateAdminCustomOrder,
  getAdminPayments,
  getAdminReviews,
  toggleReviewApproval,
  getAdminCoupons,
  createCoupon,
  updateCoupon,
  deleteCoupon,
  getAdminSettings,
  updateAdminSettings,
  uploadAdminImage,
} from '../controllers/adminController.js';
import { addCustomerMessage } from '../controllers/customOrderController.js';
import { deleteReview } from '../controllers/reviewController.js';
import {
  getOrderById,
  initiateAdminRefundHandler,
  reconcileAdminPaymentHandler,
  releaseExpiredReservationsHandler,
} from '../controllers/paymentAndOrderController.js';
import { protect, authorize } from '../middleware/authMiddleware.js';
import {
  uploadProductImages,
  validateUploadedImagesMiddleware,
} from '../middleware/uploadMiddleware.js';
import { adminLimiter, uploadLimiter } from '../middleware/rateLimitMiddleware.js';

const router = express.Router();

// All admin routes strictly enforce authentication + admin RBAC + rate limiting
router.use(adminLimiter, protect, authorize('admin'));

router.get('/dashboard', getDashboardStats);
router.get('/analytics', getAnalytics);
router.get('/products', getAdminProducts);

router.get('/orders', getAdminOrders);
router.get('/orders/:id', getOrderById);
router.patch('/orders/:id/status', updateAdminOrderStatus);

router.get('/customers', getAdminCustomers);
router.get('/customers/:id', getAdminCustomerDetails);
router.patch('/customers/:id/status', toggleCustomerStatus);

router.get('/custom-orders', getAdminCustomOrders);
router.patch('/custom-orders/:id', updateAdminCustomOrder);
router.post('/custom-orders/:id/messages', addCustomerMessage);

router.get('/payments', getAdminPayments);
router.post('/payments/reservations/release-expired', releaseExpiredReservationsHandler);
router.post('/payments/:id/refund', initiateAdminRefundHandler);
router.post('/payments/:id/reconcile', reconcileAdminPaymentHandler);

router.get('/reviews', getAdminReviews);
router.patch('/reviews/:id', toggleReviewApproval);
router.delete('/reviews/:id', deleteReview);

router.get('/coupons', getAdminCoupons);
router.post('/coupons', createCoupon);
router.put('/coupons/:id', updateCoupon);
router.delete('/coupons/:id', deleteCoupon);

router.get('/settings', getAdminSettings);
router.put('/settings', updateAdminSettings);

router.post(
  '/upload',
  uploadLimiter,
  uploadProductImages.single('image'),
  validateUploadedImagesMiddleware,
  uploadAdminImage
);

export default router;

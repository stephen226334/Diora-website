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
import { getOrderById } from '../controllers/paymentAndOrderController.js';
import { protect, authorize } from '../middleware/authMiddleware.js';
import { uploadProductImages } from '../middleware/uploadMiddleware.js';

const router = express.Router();

// All admin routes strictly enforce authentication + admin RBAC
router.use(protect, authorize('admin'));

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

router.get('/reviews', getAdminReviews);
router.patch('/reviews/:id', toggleReviewApproval);
router.delete('/reviews/:id', deleteReview);

router.get('/coupons', getAdminCoupons);
router.post('/coupons', createCoupon);
router.put('/coupons/:id', updateCoupon);
router.delete('/coupons/:id', deleteCoupon);

router.get('/settings', getAdminSettings);
router.put('/settings', updateAdminSettings);

router.post('/upload', uploadProductImages.single('image'), uploadAdminImage);

export default router;

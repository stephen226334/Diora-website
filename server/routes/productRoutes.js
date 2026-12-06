import express from 'express';
import {
  getProducts,
  getProductById,
  createProduct,
  updateProduct,
  deleteProduct,
} from '../controllers/productController.js';
import { protect, authorize } from '../middleware/authMiddleware.js';
import {
  uploadProductImages,
  validateUploadedImagesMiddleware,
} from '../middleware/uploadMiddleware.js';
import { searchLimiter, uploadLimiter } from '../middleware/rateLimitMiddleware.js';

const router = express.Router();

router.get('/', searchLimiter, getProducts);
router.get('/:id', getProductById);

router.post(
  '/',
  protect,
  authorize('admin'),
  uploadLimiter,
  uploadProductImages.array('imageFiles', 6),
  validateUploadedImagesMiddleware,
  createProduct
);
router.put(
  '/:id',
  protect,
  authorize('admin'),
  uploadLimiter,
  uploadProductImages.array('imageFiles', 6),
  validateUploadedImagesMiddleware,
  updateProduct
);
router.delete('/:id', protect, authorize('admin'), deleteProduct);

export default router;

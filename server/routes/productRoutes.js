import express from 'express';
import {
  getProducts,
  getProductById,
  createProduct,
  updateProduct,
  deleteProduct,
} from '../controllers/productController.js';
import { protect, authorize } from '../middleware/authMiddleware.js';
import { uploadProductImages } from '../middleware/uploadMiddleware.js';

const router = express.Router();

router.get('/', getProducts);
router.get('/:id', getProductById);

router.post('/', protect, authorize('admin'), uploadProductImages.array('imageFiles', 6), createProduct);
router.put('/:id', protect, authorize('admin'), uploadProductImages.array('imageFiles', 6), updateProduct);
router.delete('/:id', protect, authorize('admin'), deleteProduct);

export default router;

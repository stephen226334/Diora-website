import Review from '../models/Review.js';
import Product from '../models/Product.js';
import Order from '../models/Order.js';
import AppError from '../utils/AppError.js';
import asyncHandler from '../utils/asyncHandler.js';

export const getProductReviews = asyncHandler(async (req, res) => {
  const reviews = await Review.find({
    product: req.params.productId,
    isApproved: true,
  }).sort({ createdAt: -1 });

  res.status(200).json({ success: true, reviews });
});

export const createReview = asyncHandler(async (req, res) => {
  const { productId, rating, title = '', comment } = req.body;
  if (!productId || !rating || !comment) {
    throw new AppError('Product, rating, and review comment are required.', 400);
  }

  const product = await Product.findById(productId);
  if (!product) {
    throw new AppError('Product not found.', 404);
  }

  const existing = await Review.findOne({ product: productId, user: req.user._id });
  if (existing) {
    throw new AppError('You have already reviewed this piece.', 409);
  }

  const verifiedOrder = await Order.findOne({
    user: req.user._id,
    'items.product': productId,
    orderStatus: { $ne: 'cancelled' },
  });

  const review = await Review.create({
    product: productId,
    user: req.user._id,
    userName: req.user.name,
    rating: Math.max(1, Math.min(5, Number(rating))),
    title: String(title).trim(),
    comment: String(comment).trim(),
    isVerifiedPurchase: Boolean(verifiedOrder),
    isApproved: true,
  });

  res.status(201).json({
    success: true,
    message: 'Thank you for sharing your review.',
    review,
  });
});

export const deleteReview = asyncHandler(async (req, res) => {
  const review = await Review.findById(req.params.id);
  if (!review) throw new AppError('Review not found.', 404);

  if (req.user.role !== 'admin' && review.user.toString() !== req.user._id.toString()) {
    throw new AppError('Not authorized to delete this review.', 403);
  }

  await Review.findOneAndDelete({ _id: review._id });
  res.status(200).json({ success: true, message: 'Review deleted.' });
});

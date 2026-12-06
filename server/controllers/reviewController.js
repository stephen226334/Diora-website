import Review from '../models/Review.js';
import Product from '../models/Product.js';
import Order from '../models/Order.js';
import AppError from '../utils/AppError.js';
import asyncHandler from '../utils/asyncHandler.js';
import {
  assertAllowedBodyFields,
  assertValidObjectId,
  parseStrictPositiveInt,
} from '../utils/validation.js';

export const getProductReviews = asyncHandler(async (req, res) => {
  assertValidObjectId(req.params.productId, 'product ID');
  const reviews = await Review.find({
    product: req.params.productId,
    isApproved: true,
  })
    .select('-__v')
    .sort({ createdAt: -1 });

  res.status(200).json({ success: true, reviews });
});

export const createReview = asyncHandler(async (req, res) => {
  assertAllowedBodyFields(req.body, ['productId', 'rating', 'title', 'comment']);
  const { productId, rating, title = '', comment } = req.body;
  assertValidObjectId(productId, 'product ID');
  if (rating === undefined || !comment || !String(comment).trim()) {
    throw new AppError('Product, rating, and review comment are required.', 400);
  }
  const cleanRating = parseStrictPositiveInt(rating, { min: 1, max: 5, label: 'Rating' });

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
    rating: cleanRating,
    title: String(title).trim().slice(0, 120),
    comment: String(comment).trim().slice(0, 1200),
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
  assertValidObjectId(req.params.id, 'review ID');
  const review = await Review.findById(req.params.id);
  if (!review) throw new AppError('Review not found.', 404);

  if (req.user.role !== 'admin' && review.user.toString() !== req.user._id.toString()) {
    throw new AppError('Not authorized to delete this review.', 403);
  }

  await Review.findOneAndDelete({ _id: review._id });
  res.status(200).json({ success: true, message: 'Review deleted.' });
});

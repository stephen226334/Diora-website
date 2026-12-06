import Wishlist from '../models/Wishlist.js';
import Product from '../models/Product.js';
import AppError from '../utils/AppError.js';
import asyncHandler from '../utils/asyncHandler.js';
import { assertValidObjectId } from '../utils/validation.js';

export const getWishlist = asyncHandler(async (req, res) => {
  let wishlist = await Wishlist.findOne({ user: req.user._id }).populate({
    path: 'products',
    match: { isActive: true },
    populate: { path: 'category', select: 'name slug' },
  });

  if (!wishlist) {
    wishlist = await Wishlist.create({ user: req.user._id, products: [] });
  }

  res.status(200).json({
    success: true,
    products: wishlist.products || [],
  });
});

export const toggleWishlist = asyncHandler(async (req, res) => {
  const { productId } = req.params;
  assertValidObjectId(productId, 'product ID');
  const product = await Product.findOne({ _id: productId, isActive: true });
  if (!product) {
    throw new AppError('Product not found.', 404);
  }

  let wishlist = await Wishlist.findOne({ user: req.user._id });
  if (!wishlist) {
    wishlist = await Wishlist.create({ user: req.user._id, products: [] });
  }

  const exists = wishlist.products.some((id) => id.toString() === productId);
  if (exists) {
    wishlist.products = wishlist.products.filter((id) => id.toString() !== productId);
  } else {
    wishlist.products.push(product._id);
  }

  await wishlist.save();
  await wishlist.populate({
    path: 'products',
    match: { isActive: true },
    populate: { path: 'category', select: 'name slug' },
  });

  res.status(200).json({
    success: true,
    wishlisted: !exists,
    message: exists ? 'Removed from wishlist.' : 'Saved to your wishlist.',
    products: wishlist.products,
  });
});

export const removeFromWishlist = asyncHandler(async (req, res) => {
  const { productId } = req.params;
  assertValidObjectId(productId, 'product ID');
  const wishlist = await Wishlist.findOne({ user: req.user._id });
  if (wishlist) {
    wishlist.products = wishlist.products.filter((id) => id.toString() !== productId);
    await wishlist.save();
  }

  res.status(200).json({
    success: true,
    message: 'Removed from wishlist.',
  });
});

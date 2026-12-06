import mongoose from 'mongoose';
import Product from '../models/Product.js';
import Coupon from '../models/Coupon.js';
import StoreSettings from '../models/StoreSettings.js';
import AppError from '../utils/AppError.js';
import { parseStrictPositiveInt } from '../utils/validation.js';
import { getAvailableStock } from './inventoryService.js';

export const getStoreSettingsDoc = async () => {
  let settings = await StoreSettings.findOne({ key: 'default' });
  if (!settings) {
    settings = await StoreSettings.create({ key: 'default' });
  }
  return settings;
};

/**
 * Calculates authoritative pricing strictly from MongoDB Product, Coupon, and StoreSettings documents.
 * Frontend prices, totals, taxes, or discounts are NEVER trusted.
 */
export const calculateAuthoritativeOrderTotals = async ({ rawItems, couponCode = '', validateStock = true }) => {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new AppError('Your shopping bag is empty.', 400);
  }
  if (rawItems.length > 50) {
    throw new AppError('A single order cannot exceed 50 distinct line items.', 400);
  }

  const productIds = rawItems.map((item) => {
    const rawId = item?.product?._id || item?.product || item?.productId;
    const strId = rawId ? String(rawId) : '';
    if (!mongoose.Types.ObjectId.isValid(strId)) {
      throw new AppError('Invalid product identifier in order items.', 400);
    }
    return strId;
  });
  const products = await Product.find({ _id: { $in: productIds }, isActive: true }).populate('category', 'name slug');
  const productMap = new Map(products.map((p) => [p._id.toString(), p]));

  const verifiedItems = [];
  let subtotal = 0;

  for (const raw of rawItems) {
    const pid = (raw.product?._id || raw.product || raw.productId)?.toString();
    const product = productMap.get(pid);
    if (!product) {
      throw new AppError('One or more items in your bag are no longer available.', 400);
    }

    const quantity = parseStrictPositiveInt(raw.quantity ?? 1, {
      min: 1,
      max: 20,
      label: 'Item quantity',
    });

    if (validateStock && product.availability !== 'made_to_order') {
      const available = getAvailableStock(product);
      if (available < quantity) {
        throw new AppError(
          `Insufficient available stock for "${product.name}". Only ${available} remaining.`,
          409
        );
      }
    }

    const unitPrice =
      product.discountPrice && product.discountPrice > 0 && product.discountPrice < product.price
        ? product.discountPrice
        : product.price;

    const lineTotal = Math.round(unitPrice * quantity);
    subtotal += lineTotal;

    verifiedItems.push({
      product: product._id,
      productDoc: product,
      name: product.name,
      sku: product.sku,
      image: product.images?.[0]?.url || '',
      categoryName: product.category?.name || '',
      price: unitPrice,
      originalPrice: product.price,
      quantity,
      selectedColor: raw.selectedColor || product.colors?.[0]?.name || '',
      customNote: (raw.customNote || '').slice(0, 300),
      lineTotal,
    });
  }

  let discount = 0;
  let appliedCoupon = null;
  const normalizedCode = (couponCode || '').trim().toUpperCase();

  if (normalizedCode) {
    const coupon = await Coupon.findOne({ code: normalizedCode, isActive: true });
    if (!coupon) {
      throw new AppError(`Coupon code "${normalizedCode}" is invalid or inactive.`, 400);
    }
    if (coupon.expiresAt && new Date(coupon.expiresAt) < new Date()) {
      throw new AppError(`Coupon "${normalizedCode}" has expired.`, 400);
    }
    if (coupon.usageLimit && coupon.usedCount >= coupon.usageLimit) {
      throw new AppError(`Coupon "${normalizedCode}" has reached its redemption limit.`, 400);
    }
    if (subtotal < coupon.minOrderAmount) {
      throw new AppError(
        `Minimum order of ₹${coupon.minOrderAmount.toLocaleString('en-IN')} required for coupon "${normalizedCode}".`,
        400
      );
    }

    if (coupon.discountType === 'percentage') {
      discount = Math.round((subtotal * coupon.discountValue) / 100);
      if (coupon.maxDiscountAmount && discount > coupon.maxDiscountAmount) {
        discount = coupon.maxDiscountAmount;
      }
    } else {
      discount = Math.min(subtotal, Math.round(coupon.discountValue));
    }
    appliedCoupon = coupon;
  }

  const settings = await getStoreSettingsDoc();
  const discountedSubtotal = Math.max(0, subtotal - discount);
  const shippingFee =
    discountedSubtotal >= settings.freeShippingThreshold || discountedSubtotal === 0
      ? 0
      : settings.standardShippingFee;
  const tax = Math.round((discountedSubtotal * (settings.taxRate || 0)) / 100);
  const totalAmount = Math.round(discountedSubtotal + shippingFee + tax);

  return {
    items: verifiedItems,
    subtotal,
    discount,
    couponCode: appliedCoupon ? appliedCoupon.code : '',
    appliedCoupon,
    shippingFee,
    freeShippingThreshold: settings.freeShippingThreshold,
    taxRate: settings.taxRate,
    tax,
    totalAmount,
  };
};

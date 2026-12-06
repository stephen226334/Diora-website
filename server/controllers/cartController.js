import Cart from '../models/Cart.js';
import Product from '../models/Product.js';
import AppError from '../utils/AppError.js';
import asyncHandler from '../utils/asyncHandler.js';
import { calculateAuthoritativeOrderTotals, getStoreSettingsDoc } from '../services/pricingService.js';
import { getAvailableStock } from '../services/inventoryService.js';
import {
  assertAllowedBodyFields,
  assertValidObjectId,
  parseStrictPositiveInt,
} from '../utils/validation.js';

const buildCartResponse = async (cartDoc) => {
  const settings = await getStoreSettingsDoc();
  if (!cartDoc || cartDoc.items.length === 0) {
    return {
      items: [],
      itemCount: 0,
      subtotal: 0,
      discount: 0,
      couponCode: '',
      shippingFee: 0,
      freeShippingThreshold: settings.freeShippingThreshold,
      taxRate: settings.taxRate,
      tax: 0,
      totalAmount: 0,
    };
  }

  // Filter out any deleted/inactive products cleanly
  await cartDoc.populate({
    path: 'items.product',
    populate: { path: 'category', select: 'name slug' },
  });

  const validItems = cartDoc.items.filter((i) => i.product && i.product.isActive);
  if (validItems.length !== cartDoc.items.length) {
    cartDoc.items = validItems;
    await cartDoc.save();
  }

  if (validItems.length === 0) {
    return {
      items: [],
      itemCount: 0,
      subtotal: 0,
      discount: 0,
      couponCode: '',
      shippingFee: 0,
      freeShippingThreshold: settings.freeShippingThreshold,
      taxRate: settings.taxRate,
      tax: 0,
      totalAmount: 0,
    };
  }

  let totals;
  let couponNotice = '';
  try {
    totals = await calculateAuthoritativeOrderTotals({
      rawItems: validItems,
      couponCode: cartDoc.couponCode,
      validateStock: false,
    });
  } catch (err) {
    // If previously saved coupon no longer qualifies (e.g. cart subtotal dropped), clear coupon gracefully
    couponNotice = err.message;
    cartDoc.couponCode = '';
    await cartDoc.save();
    totals = await calculateAuthoritativeOrderTotals({
      rawItems: validItems,
      couponCode: '',
      validateStock: false,
    });
  }

  const enrichedItems = validItems.map((item, idx) => ({
    _id: item._id,
    product: item.product,
    quantity: item.quantity,
    selectedColor: item.selectedColor,
    customNote: item.customNote,
    unitPrice: totals.items[idx]?.price ?? item.product.price,
    lineTotal: totals.items[idx]?.lineTotal ?? item.product.price * item.quantity,
  }));

  return {
    items: enrichedItems,
    itemCount: enrichedItems.reduce((sum, i) => sum + i.quantity, 0),
    subtotal: totals.subtotal,
    discount: totals.discount,
    couponCode: totals.couponCode,
    couponNotice,
    shippingFee: totals.shippingFee,
    freeShippingThreshold: totals.freeShippingThreshold,
    taxRate: totals.taxRate,
    tax: totals.tax,
    totalAmount: totals.totalAmount,
  };
};

const getOrCreateCart = async (userId) => {
  let cart = await Cart.findOne({ user: userId });
  if (!cart) {
    cart = await Cart.create({ user: userId, items: [] });
  }
  return cart;
};

export const getCart = asyncHandler(async (req, res) => {
  const cart = await getOrCreateCart(req.user._id);
  const summary = await buildCartResponse(cart);

  res.status(200).json({
    success: true,
    cart: summary,
  });
});

export const addToCart = asyncHandler(async (req, res) => {
  assertAllowedBodyFields(req.body, ['productId', 'quantity', 'selectedColor', 'customNote']);
  const { productId, quantity = 1, selectedColor = '', customNote = '' } = req.body;
  assertValidObjectId(productId, 'product ID');

  const product = await Product.findOne({ _id: productId, isActive: true });
  if (!product) {
    throw new AppError('Product not found or unavailable.', 404);
  }

  const qty = parseStrictPositiveInt(quantity, { min: 1, max: 20, label: 'Quantity' });
  const available = getAvailableStock(product);
  if (product.availability !== 'made_to_order' && available < qty) {
    throw new AppError(`Only ${available} unit(s) available in stock.`, 400);
  }

  const colorChoice = selectedColor || product.colors?.[0]?.name || '';
  const cart = await getOrCreateCart(req.user._id);

  const existingIndex = cart.items.findIndex(
    (item) =>
      item.product.toString() === product._id.toString() &&
      item.selectedColor === colorChoice &&
      item.customNote === String(customNote || '').trim()
  );

  if (existingIndex > -1) {
    const newQty = Math.min(20, cart.items[existingIndex].quantity + qty);
    if (product.availability !== 'made_to_order' && available < newQty) {
      throw new AppError(`Cannot add more — only ${available} unit(s) available in stock.`, 400);
    }
    cart.items[existingIndex].quantity = newQty;
  } else {
    cart.items.push({
      product: product._id,
      quantity: qty,
      selectedColor: colorChoice,
      customNote: String(customNote || '').trim().slice(0, 300),
    });
  }

  await cart.save();
  const summary = await buildCartResponse(cart);

  res.status(200).json({
    success: true,
    message: `"${product.name}" added to your bag.`,
    cart: summary,
  });
});

export const updateCartItem = asyncHandler(async (req, res) => {
  const { itemId } = req.params;
  assertValidObjectId(itemId, 'cart item ID');
  assertAllowedBodyFields(req.body, ['quantity']);
  const qty = parseStrictPositiveInt(req.body.quantity, { min: 1, max: 20, label: 'Quantity' });

  const cart = await getOrCreateCart(req.user._id);
  const item = cart.items.id(itemId);
  if (!item) {
    throw new AppError('Cart item not found.', 404);
  }

  const product = await Product.findById(item.product);
  if (product && product.availability !== 'made_to_order' && getAvailableStock(product) < qty) {
    throw new AppError(`Only ${getAvailableStock(product)} unit(s) available in stock.`, 400);
  }

  item.quantity = qty;
  await cart.save();
  const summary = await buildCartResponse(cart);

  res.status(200).json({
    success: true,
    message: 'Bag updated.',
    cart: summary,
  });
});

export const removeCartItem = asyncHandler(async (req, res) => {
  const { itemId } = req.params;
  assertValidObjectId(itemId, 'cart item ID');
  const cart = await getOrCreateCart(req.user._id);
  cart.items = cart.items.filter((i) => i._id.toString() !== itemId);
  await cart.save();
  const summary = await buildCartResponse(cart);

  res.status(200).json({
    success: true,
    message: 'Item removed from bag.',
    cart: summary,
  });
});

export const clearCart = asyncHandler(async (req, res) => {
  const cart = await getOrCreateCart(req.user._id);
  cart.items = [];
  cart.couponCode = '';
  await cart.save();
  const summary = await buildCartResponse(cart);

  res.status(200).json({
    success: true,
    message: 'Bag cleared.',
    cart: summary,
  });
});

export const applyCoupon = asyncHandler(async (req, res) => {
  assertAllowedBodyFields(req.body, ['code']);
  const { code } = req.body;
  if (!code || typeof code !== 'string' || !/^[A-Za-z0-9_-]{2,40}$/.test(code.trim())) {
    throw new AppError('Please enter a valid coupon code.', 400);
  }

  const cart = await getOrCreateCart(req.user._id);
  if (cart.items.length === 0) {
    throw new AppError('Add items to your bag before applying a coupon.', 400);
  }

  // Validate coupon against real backend prices
  await calculateAuthoritativeOrderTotals({
    rawItems: cart.items,
    couponCode: String(code).trim().toUpperCase(),
    validateStock: false,
  });

  cart.couponCode = String(code).trim().toUpperCase();
  await cart.save();
  const summary = await buildCartResponse(cart);

  res.status(200).json({
    success: true,
    message: `Coupon "${cart.couponCode}" applied!`,
    cart: summary,
  });
});

export const removeCoupon = asyncHandler(async (req, res) => {
  const cart = await getOrCreateCart(req.user._id);
  cart.couponCode = '';
  await cart.save();
  const summary = await buildCartResponse(cart);

  res.status(200).json({
    success: true,
    message: 'Coupon removed.',
    cart: summary,
  });
});

export const syncCart = asyncHandler(async (req, res) => {
  assertAllowedBodyFields(req.body, ['items']);
  const { items = [] } = req.body;
  if (!Array.isArray(items) || items.length > 50) {
    throw new AppError('Cart sync items must be an array of at most 50 entries.', 400);
  }
  const cart = await getOrCreateCart(req.user._id);

  if (items.length > 0) {
    for (const incoming of items) {
      const pid = incoming?.productId || incoming?.product?._id || incoming?.product;
      if (!pid || !/^[a-f0-9]{24}$/i.test(String(pid))) continue;
      const product = await Product.findOne({ _id: pid, isActive: true });
      if (!product) continue;

      const parsedQty = Number(incoming.quantity ?? 1);
      if (!Number.isInteger(parsedQty) || parsedQty < 1 || parsedQty > 20) {
        throw new AppError('Cart item quantity must be an integer between 1 and 20.', 400);
      }
      const qty = parsedQty;
      const color = incoming.selectedColor || product.colors?.[0]?.name || '';
      const note = String(incoming.customNote || '').trim().slice(0, 300);

      const idx = cart.items.findIndex(
        (i) => i.product.toString() === product._id.toString() && i.selectedColor === color
      );
      if (idx > -1) {
        cart.items[idx].quantity = Math.min(20, Math.max(cart.items[idx].quantity, qty));
      } else {
        cart.items.push({ product: product._id, quantity: qty, selectedColor: color, customNote: note });
      }
    }
    await cart.save();
  }

  const summary = await buildCartResponse(cart);
  res.status(200).json({ success: true, cart: summary });
});

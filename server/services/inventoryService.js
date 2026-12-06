import Product from '../models/Product.js';
import Coupon from '../models/Coupon.js';
import AppError from '../utils/AppError.js';

export const getAvailableStock = (product) => {
  if (!product) return 0;
  if (product.availability === 'made_to_order') return Number.MAX_SAFE_INTEGER;
  return Math.max(0, Number(product.stock || 0) - Number(product.reservedStock || 0));
};

export const computeAvailability = (availableStock, currentAvailability = 'in_stock') => {
  if (currentAvailability === 'made_to_order') return 'made_to_order';
  if (availableStock <= 0) return 'out_of_stock';
  if (availableStock <= 5) return 'low_stock';
  return 'in_stock';
};

/**
 * Reusable MongoDB aggregation expression that recalculates `availability` from an
 * expression evaluating the post-update available stock (`stock - reservedStock`),
 * while always preserving `made_to_order`.
 */
const availabilityPipelineExpr = (availableExpr) => ({
  $cond: [
    { $eq: ['$availability', 'made_to_order'] },
    'made_to_order',
    {
      $cond: [
        { $lte: [availableExpr, 0] },
        'out_of_stock',
        {
          $cond: [{ $lte: [availableExpr, 5] }, 'low_stock', 'in_stock'],
        },
      ],
    },
  ],
});

/**
 * Aggregates quantities per product ID and sorts canonically by ID ascending
 * to prevent cross-transaction lock-ordering deadlocks on multi-item orders.
 */
const aggregateSortedProductQuantities = (items = []) => {
  const byProduct = new Map();
  for (const item of items) {
    const rawId = item.productDoc?._id || item.product;
    if (!rawId) continue;
    const key = String(rawId);
    const existing = byProduct.get(key);
    const qty = Number(item.quantity || 0);
    if (qty <= 0) continue;
    if (existing) {
      existing.quantity += qty;
    } else {
      byProduct.set(key, {
        productId: rawId,
        name: item.name || item.productDoc?.name || 'Product',
        availabilityHint: item.productDoc?.availability || null,
        quantity: qty,
      });
    }
  }
  return Array.from(byProduct.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, entry]) => entry);
};

/**
 * Atomically reserves available inventory (`reservedStock += quantity`) for an online
 * payment order inside a MongoDB ACID transaction.
 * - Enforces `stock - reservedStock >= quantity` atomically so two customers can NEVER
 *   reserve the same final unit concurrently.
 * - Recomputes `Product.availability` from remaining `stock - reservedStock`.
 * - Preserves `made_to_order` products without changing `stock` or `reservedStock`.
 */
export const reserveInventoryInTransaction = async (verifiedItems, session) => {
  const grouped = aggregateSortedProductQuantities(verifiedItems);

  for (const entry of grouped) {
    const { productId, quantity, name } = entry;

    const liveProduct = await Product.findOne({ _id: productId, isActive: true })
      .select('name stock reservedStock availability')
      .session(session);

    if (!liveProduct) {
      throw new AppError(`"${name}" is no longer available.`, 400);
    }

    if (liveProduct.availability === 'made_to_order') {
      continue;
    }

    const newReservedExpr = { $add: [{ $ifNull: ['$reservedStock', 0] }, quantity] };
    const newAvailableExpr = { $subtract: ['$stock', newReservedExpr] };

    const updated = await Product.findOneAndUpdate(
      {
        _id: productId,
        isActive: true,
        $expr: {
          $gte: [{ $subtract: ['$stock', { $ifNull: ['$reservedStock', 0] }] }, quantity],
        },
      },
      [
        {
          $set: {
            reservedStock: newReservedExpr,
            availability: availabilityPipelineExpr(newAvailableExpr),
          },
        },
      ],
      { new: true, session }
    );

    if (!updated) {
      throw new AppError(
        `"${liveProduct.name || name}" is out of stock or currently reserved by another checkout.`,
        409
      );
    }
  }
};

/**
 * Atomically releases previously reserved units (`reservedStock -= quantity`, floored at 0)
 * on payment failure, reservation expiry, or unpaid order cancellation.
 * - Physical `stock` and `salesCount` remain untouched.
 * - Recomputes `Product.availability` so released items recover from `out_of_stock` immediately.
 * - Preserves `made_to_order` products untouched.
 */
export const releaseReservationInTransaction = async (orderItems, session) => {
  const grouped = aggregateSortedProductQuantities(orderItems);

  for (const entry of grouped) {
    const { productId, quantity } = entry;

    const newReservedExpr = {
      $cond: [
        { $eq: ['$availability', 'made_to_order'] },
        { $ifNull: ['$reservedStock', 0] },
        { $max: [0, { $subtract: [{ $ifNull: ['$reservedStock', 0] }, quantity] }] },
      ],
    };
    const newAvailableExpr = { $subtract: ['$stock', newReservedExpr] };

    await Product.findOneAndUpdate(
      { _id: productId },
      [
        {
          $set: {
            reservedStock: newReservedExpr,
            availability: availabilityPipelineExpr(newAvailableExpr),
          },
        },
      ],
      { new: true, session }
    );
  }
};

/**
 * Atomically converts an active inventory reservation into a completed sale upon verified
 * payment capture:
 * - Decrements both physical `stock` and `reservedStock` by `quantity` (leaving net available
 *   `stock - reservedStock` unchanged while finalizing the sale), and increments `salesCount`.
 * - For `made_to_order`, increments `salesCount` only without modifying `stock`/`reservedStock`.
 */
export const convertReservationToSaleInTransaction = async (orderItems, session) => {
  const grouped = aggregateSortedProductQuantities(orderItems);

  for (const entry of grouped) {
    const { productId, quantity, name } = entry;

    const liveProduct = await Product.findOne({ _id: productId })
      .select('name stock reservedStock availability')
      .session(session);

    if (!liveProduct) {
      throw new AppError(`"${name}" record not found during reservation conversion.`, 404);
    }

    if (liveProduct.availability === 'made_to_order') {
      await Product.findOneAndUpdate(
        { _id: productId, availability: 'made_to_order' },
        { $inc: { salesCount: quantity } },
        { new: true, session }
      );
      continue;
    }

    const newStockExpr = { $subtract: ['$stock', quantity] };
    const newReservedExpr = {
      $max: [0, { $subtract: [{ $ifNull: ['$reservedStock', 0] }, quantity] }],
    };
    const newAvailableExpr = { $subtract: [newStockExpr, newReservedExpr] };

    const updated = await Product.findOneAndUpdate(
      {
        _id: productId,
        stock: { $gte: quantity },
      },
      [
        {
          $set: {
            stock: newStockExpr,
            reservedStock: newReservedExpr,
            salesCount: { $add: ['$salesCount', quantity] },
            availability: availabilityPipelineExpr(newAvailableExpr),
          },
        },
      ],
      { new: true, session }
    );

    if (!updated) {
      throw new AppError(
        `"${liveProduct.name || name}" stock insufficient to convert reservation.`,
        409
      );
    }
  }
};

/**
 * Atomically decrements available stock (`stock - reservedStock >= quantity`), increments
 * salesCount, and recalculates Product.availability in a single conditional MongoDB pipeline
 * update per product inside an active session/transaction.
 * - Used for immediate-confirmation checkouts (COD, demo) and post-expiry late captures.
 * - Never steals units held by active reservations (`stock - reservedStock >= quantity`).
 * - Leaves `made_to_order` stock untouched while incrementing `salesCount`.
 */
export const decrementInventoryInTransaction = async (verifiedItems, session) => {
  const grouped = aggregateSortedProductQuantities(verifiedItems);

  for (const entry of grouped) {
    const { productId, quantity, name } = entry;

    const liveProduct = await Product.findOne({ _id: productId, isActive: true })
      .select('name stock reservedStock availability')
      .session(session);

    if (!liveProduct) {
      throw new AppError(`"${name}" is no longer available.`, 400);
    }

    if (liveProduct.availability === 'made_to_order') {
      await Product.findOneAndUpdate(
        { _id: productId, isActive: true, availability: 'made_to_order' },
        { $inc: { salesCount: quantity } },
        { new: true, session }
      );
      continue;
    }

    const newStockExpr = { $subtract: ['$stock', quantity] };
    const newAvailableExpr = {
      $subtract: [newStockExpr, { $ifNull: ['$reservedStock', 0] }],
    };

    const updated = await Product.findOneAndUpdate(
      {
        _id: productId,
        isActive: true,
        $expr: {
          $gte: [{ $subtract: ['$stock', { $ifNull: ['$reservedStock', 0] }] }, quantity],
        },
      },
      [
        {
          $set: {
            stock: newStockExpr,
            salesCount: { $add: ['$salesCount', quantity] },
            availability: availabilityPipelineExpr(newAvailableExpr),
          },
        },
      ],
      { new: true, session }
    );

    if (!updated) {
      throw new AppError(
        `"${liveProduct.name || name}" just went out of stock. Please update your bag.`,
        409
      );
    }
  }
};

/**
 * Atomically restores physical stock, decrements salesCount (floored at 0), and recalculates
 * Product.availability (respecting any remaining active `reservedStock`) inside a transaction.
 * - Preserves `made_to_order` products without inflating their stock.
 * - Correctly transitions `out_of_stock` products back to `low_stock` or `in_stock`.
 */
export const restoreInventoryInTransaction = async (orderItems, session) => {
  const grouped = aggregateSortedProductQuantities(orderItems);

  for (const entry of grouped) {
    const { productId, quantity } = entry;

    const newStockExpr = {
      $cond: [
        { $eq: ['$availability', 'made_to_order'] },
        '$stock',
        { $add: ['$stock', quantity] },
      ],
    };
    const newAvailableExpr = {
      $subtract: [newStockExpr, { $ifNull: ['$reservedStock', 0] }],
    };

    await Product.findOneAndUpdate(
      { _id: productId },
      [
        {
          $set: {
            stock: newStockExpr,
            salesCount: {
              $max: [0, { $subtract: ['$salesCount', quantity] }],
            },
            availability: availabilityPipelineExpr(newAvailableExpr),
          },
        },
      ],
      { new: true, session }
    );
  }
};

/**
 * Atomically redeems a coupon respecting `usageLimit` and `expiresAt` inside a transaction,
 * eliminating TOCTOU coupon over-redemption races.
 */
export const redeemCouponInTransaction = async (couponId, session) => {
  if (!couponId) return null;
  const now = new Date();
  const updated = await Coupon.findOneAndUpdate(
    {
      _id: couponId,
      isActive: true,
      $and: [
        { $or: [{ expiresAt: null }, { expiresAt: { $exists: false } }, { expiresAt: { $gte: now } }] },
        {
          $or: [
            { usageLimit: null },
            { usageLimit: { $exists: false } },
            { $expr: { $lt: ['$usedCount', '$usageLimit'] } },
          ],
        },
      ],
    },
    { $inc: { usedCount: 1 } },
    { new: true, session }
  );

  if (!updated) {
    throw new AppError('This promotional coupon has reached its redemption limit or expired.', 409);
  }
  return updated;
};

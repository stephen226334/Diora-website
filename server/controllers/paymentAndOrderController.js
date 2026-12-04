import mongoose from 'mongoose';
import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import Cart from '../models/Cart.js';
import Product from '../models/Product.js';
import Address from '../models/Address.js';
import Coupon from '../models/Coupon.js';
import AppError from '../utils/AppError.js';
import asyncHandler from '../utils/asyncHandler.js';
import { calculateAuthoritativeOrderTotals } from '../services/pricingService.js';
import { sendOrderConfirmationEmail } from '../services/emailService.js';

const DEMO_FAILURE_REASONS = {
  INSUFFICIENT_FUNDS: 'Demo Bank Response: Insufficient test balance for this simulated transaction.',
  DECLINED: 'Demo Issuer Response: Transaction declined by simulated test card rules.',
  NETWORK_ERROR: 'Demo Gateway Timeout: Simulated network interruption during verification.',
  CANCELLED: 'Payment was cancelled by the customer in the demo checkout window.',
};

const resolveShippingAddress = async (userId, shippingAddress, addressId) => {
  if (addressId && mongoose.Types.ObjectId.isValid(addressId)) {
    const saved = await Address.findOne({ _id: addressId, user: userId });
    if (!saved) throw new AppError('Selected shipping address was not found.', 404);
    return {
      fullName: saved.fullName,
      phone: saved.phone,
      line1: saved.line1,
      line2: saved.line2 || '',
      landmark: saved.landmark || '',
      city: saved.city,
      state: saved.state,
      postalCode: saved.postalCode,
      country: saved.country || 'India',
    };
  }

  if (
    !shippingAddress ||
    !shippingAddress.fullName ||
    !shippingAddress.phone ||
    !shippingAddress.line1 ||
    !shippingAddress.city ||
    !shippingAddress.state ||
    !shippingAddress.postalCode
  ) {
    throw new AppError('Please provide a complete shipping address.', 400);
  }

  return {
    fullName: String(shippingAddress.fullName).trim(),
    phone: String(shippingAddress.phone).trim(),
    line1: String(shippingAddress.line1).trim(),
    line2: String(shippingAddress.line2 || '').trim(),
    landmark: String(shippingAddress.landmark || '').trim(),
    city: String(shippingAddress.city).trim(),
    state: String(shippingAddress.state).trim(),
    postalCode: String(shippingAddress.postalCode).trim(),
    country: String(shippingAddress.country || 'India').trim(),
  };
};

const decrementInventorySafely = async (verifiedItems) => {
  const decremented = [];
  try {
    for (const item of verifiedItems) {
      const product = item.productDoc;
      if (product.availability === 'made_to_order') {
        await Product.findByIdAndUpdate(product._id, { $inc: { salesCount: item.quantity } });
        continue;
      }

      const updated = await Product.findOneAndUpdate(
        { _id: product._id, stock: { $gte: item.quantity } },
        { $inc: { stock: -item.quantity, salesCount: item.quantity } },
        { new: true }
      );

      if (!updated) {
        throw new AppError(`"${item.name}" just went out of stock. Please update your bag.`, 409);
      }

      // Sync availability flag
      const nextAvailability =
        updated.stock <= 0 ? 'out_of_stock' : updated.stock <= 5 ? 'low_stock' : 'in_stock';
      if (updated.availability !== nextAvailability) {
        updated.availability = nextAvailability;
        await updated.save();
      }

      decremented.push({ productId: product._id, quantity: item.quantity });
    }
  } catch (err) {
    // Roll back already decremented items on failure
    for (const d of decremented) {
      await Product.findByIdAndUpdate(d.productId, {
        $inc: { stock: d.quantity, salesCount: -d.quantity },
      });
    }
    throw err;
  }
};

/**
 * POST /api/payments/simulate
 * Dedicated DEMO payment gateway endpoint. Never collects or stores real banking credentials.
 */
export const simulatePayment = asyncHandler(async (req, res) => {
  const {
    method = 'UPI',
    demoScenario = 'SUCCESS',
    demoReference = '',
    addressId,
    shippingAddress,
    couponCode,
    items: directItems,
    notes = '',
  } = req.body;

  // Guardrail: reject real sensitive financial fields if ever passed
  if (req.body.cvv || req.body.upiPin || req.body.realCardNumber) {
    throw new AppError('DEMO GATEWAY SECURITY: Never submit real CVVs, PINs, or real card numbers.', 400);
  }

  const normalizedMethod = String(method).toUpperCase();
  if (!['UPI', 'CARD', 'COD'].includes(normalizedMethod)) {
    throw new AppError('Unsupported payment method. Use UPI, CARD, or COD.', 400);
  }

  const resolvedAddress = await resolveShippingAddress(req.user._id, shippingAddress, addressId);

  // Pull items from database cart unless directBuy items are passed
  let cart = await Cart.findOne({ user: req.user._id });
  const sourceItems = Array.isArray(directItems) && directItems.length > 0 ? directItems : cart?.items || [];
  const effectiveCoupon = couponCode !== undefined ? couponCode : cart?.couponCode || '';

  const pricing = await calculateAuthoritativeOrderTotals({
    rawItems: sourceItems,
    couponCode: effectiveCoupon,
    validateStock: true,
  });

  // Sanitized demo-only reference display (e.g. "DEMO •••• 4242" or "success@diorademo")
  let maskedReference = 'DEMO-COD';
  if (normalizedMethod === 'UPI') {
    const cleanUpi = String(demoReference || 'customer@diorademo').trim().slice(0, 40);
    maskedReference = cleanUpi.includes('@') ? cleanUpi : `${cleanUpi}@diorademo`;
  } else if (normalizedMethod === 'CARD') {
    const last4 = String(demoReference || '4242').replace(/\D/g, '').slice(-4) || '4242';
    maskedReference = `DEMO CARD •••• ${last4}`;
  } else {
    maskedReference = 'Cash on Delivery (Demo)';
  }

  const scenario = normalizedMethod === 'COD' ? 'SUCCESS' : String(demoScenario || 'SUCCESS').toUpperCase();

  // Handle simulated failure / cancellation cleanly without creating an order
  if (scenario !== 'SUCCESS') {
    const status = scenario === 'CANCELLED' ? 'cancelled' : 'failed';
    const failureReason =
      DEMO_FAILURE_REASONS[scenario] || 'Demo Payment Gateway: Simulated payment did not succeed.';

    const failedPayment = await Payment.create({
      user: req.user._id,
      amount: pricing.totalAmount,
      currency: 'INR',
      method: normalizedMethod,
      status,
      isDemo: true,
      demoScenario: scenario,
      maskedReference,
      failureReason,
      metadata: {
        environment: 'DIORA_DEMO_SANDBOX',
        itemCount: pricing.items.reduce((s, i) => s + i.quantity, 0),
      },
    });

    return res.status(200).json({
      success: false,
      paymentStatus: status,
      message: failureReason,
      payment: failedPayment,
    });
  }

  // Successful simulated payment (or COD): safely decrement inventory and persist Payment + Order
  await decrementInventorySafely(pricing.items);

  const payment = await Payment.create({
    user: req.user._id,
    amount: pricing.totalAmount,
    currency: 'INR',
    method: normalizedMethod,
    status: normalizedMethod === 'COD' ? 'initiated' : 'success',
    isDemo: true,
    demoScenario: normalizedMethod === 'COD' ? 'COD_CONFIRMED' : 'SUCCESS',
    maskedReference,
    paidAt: normalizedMethod === 'COD' ? null : new Date(),
    metadata: {
      environment: 'DIORA_DEMO_SANDBOX',
      gateway: 'DIORA Simulated Checkout v1',
    },
  });

  const estimatedDelivery = new Date();
  estimatedDelivery.setDate(estimatedDelivery.getDate() + 6);

  const order = await Order.create({
    user: req.user._id,
    items: pricing.items.map(({ productDoc, originalPrice, ...rest }) => rest),
    shippingAddress: resolvedAddress,
    subtotal: pricing.subtotal,
    discount: pricing.discount,
    couponCode: pricing.couponCode,
    shippingFee: pricing.shippingFee,
    tax: pricing.tax,
    totalAmount: pricing.totalAmount,
    paymentMethod: normalizedMethod,
    paymentStatus: normalizedMethod === 'COD' ? 'pending' : 'paid',
    payment: payment._id,
    orderStatus: 'confirmed',
    estimatedDelivery,
    notes: String(notes || '').trim().slice(0, 500),
    statusHistory: [
      {
        status: 'confirmed',
        note:
          normalizedMethod === 'COD'
            ? 'Order confirmed with Cash on Delivery (Demo).'
            : `Order confirmed via DIORA Demo Payment Gateway (${payment.transactionId}).`,
        updatedAt: new Date(),
        updatedBy: req.user._id,
      },
    ],
  });

  payment.order = order._id;
  await payment.save();

  if (pricing.appliedCoupon) {
    await Coupon.findByIdAndUpdate(pricing.appliedCoupon._id, { $inc: { usedCount: 1 } });
  }

  // Clear customer's persistent cart if this order was placed from cart
  if (!Array.isArray(directItems) || directItems.length === 0) {
    if (cart) {
      cart.items = [];
      cart.couponCode = '';
      await cart.save();
    }
  }

  sendOrderConfirmationEmail(req.user, order, payment).catch(() => {});

  const populatedOrder = await Order.findById(order._id).populate('payment');

  res.status(201).json({
    success: true,
    paymentStatus: payment.status,
    message:
      normalizedMethod === 'COD'
        ? 'Order placed successfully with Cash on Delivery.'
        : 'Demo payment successful! Your DIORA order is confirmed.',
    payment,
    order: populatedOrder,
  });
});

/**
 * POST /api/orders
 * Convenience alias that creates a safe COD or demo-paid order via backend calculation.
 */
export const createOrder = asyncHandler(async (req, res, next) => {
  req.body.method = req.body.paymentMethod || req.body.method || 'COD';
  req.body.demoScenario = req.body.demoScenario || 'SUCCESS';
  return simulatePayment(req, res, next);
});

export const getMyOrders = asyncHandler(async (req, res) => {
  const orders = await Order.find({ user: req.user._id })
    .populate('payment', 'transactionId method status maskedReference paidAt isDemo')
    .sort({ createdAt: -1 });

  res.status(200).json({
    success: true,
    orders,
  });
});

export const getOrderById = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const query = mongoose.Types.ObjectId.isValid(id) ? { _id: id } : { orderNumber: id };

  const order = await Order.findOne(query)
    .populate('user', 'name email phone')
    .populate('payment');

  if (!order) {
    throw new AppError('Order not found.', 404);
  }

  if (req.user.role !== 'admin' && order.user._id.toString() !== req.user._id.toString()) {
    throw new AppError('You are not authorized to view this order.', 403);
  }

  res.status(200).json({
    success: true,
    order,
  });
});

export const cancelMyOrder = asyncHandler(async (req, res) => {
  const order = await Order.findOne({ _id: req.params.id, user: req.user._id });
  if (!order) {
    throw new AppError('Order not found.', 404);
  }

  if (!['pending', 'confirmed'].includes(order.orderStatus)) {
    throw new AppError('Orders already in processing, shipped, or delivered cannot be cancelled online.', 400);
  }

  order.orderStatus = 'cancelled';
  order.cancelledAt = new Date();
  order.cancelReason = String(req.body.reason || 'Cancelled by customer').trim().slice(0, 300);
  if (order.paymentStatus === 'paid') {
    order.paymentStatus = 'refunded';
    if (order.payment) {
      await Payment.findByIdAndUpdate(order.payment, { status: 'refunded' });
    }
  }
  order.statusHistory.push({
    status: 'cancelled',
    note: order.cancelReason,
    updatedAt: new Date(),
    updatedBy: req.user._id,
  });

  await order.save();

  // Restore inventory
  for (const item of order.items) {
    await Product.findByIdAndUpdate(item.product, {
      $inc: { stock: item.quantity, salesCount: -item.quantity },
    });
  }

  res.status(200).json({
    success: true,
    message: 'Order cancelled and inventory restored.',
    order,
  });
});

export const getPaymentById = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const query = mongoose.Types.ObjectId.isValid(id) ? { _id: id } : { transactionId: id };

  const payment = await Payment.findOne(query)
    .populate('order', 'orderNumber orderStatus totalAmount createdAt')
    .populate('user', 'name email');

  if (!payment) {
    throw new AppError('Payment record not found.', 404);
  }

  if (req.user.role !== 'admin' && payment.user._id.toString() !== req.user._id.toString()) {
    throw new AppError('You are not authorized to view this payment.', 403);
  }

  res.status(200).json({ success: true, payment });
});

export const getMyPayments = asyncHandler(async (req, res) => {
  const payments = await Payment.find({ user: req.user._id })
    .populate('order', 'orderNumber orderStatus totalAmount')
    .sort({ createdAt: -1 });

  res.status(200).json({ success: true, payments });
});

import crypto from 'crypto';
import mongoose from 'mongoose';
import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import Cart from '../models/Cart.js';
import Product from '../models/Product.js';
import Address from '../models/Address.js';
import Coupon from '../models/Coupon.js';
import IdempotencyKey from '../models/IdempotencyKey.js';
import AppError from '../utils/AppError.js';
import asyncHandler from '../utils/asyncHandler.js';
import { runInTransaction } from '../utils/dbTransaction.js';
import { calculateAuthoritativeOrderTotals } from '../services/pricingService.js';
import {
  decrementInventoryInTransaction,
  redeemCouponInTransaction,
} from '../services/inventoryService.js';
import { cancelOrderTransactional } from '../services/orderStateService.js';
import { sendOrderConfirmationEmail } from '../services/emailService.js';
import {
  assertAllowedBodyFields,
  assertRequiredPhone,
  assertValidObjectId,
  parseStrictNumber,
} from '../utils/validation.js';
import {
  getPublicPaymentConfig,
  isDemoPaymentAllowed,
} from '../config/paymentConfig.js';
import {
  createAuthoritativeCheckoutOrder,
  createGatewayPaymentOrder,
  ensureSafeForUnpaidOrderCancellation,
  getAuthoritativeOrderPaymentStatus,
  initiateAdminRefund,
  processRazorpayWebhook,
  reconcilePaymentAdmin,
  releaseExpiredReservations,
  verifyGatewayPaymentCallback,
} from '../services/payments/paymentService.js';

const CHECKOUT_ALLOWED_FIELDS = [
  'method',
  'paymentMethod',
  'demoScenario',
  'demoReference',
  'addressId',
  'shippingAddress',
  'couponCode',
  'items',
  'notes',
  'idempotencyKey',
  'cvv',
  'upiPin',
  'realCardNumber',
];

const SHIPPING_ADDRESS_ALLOWED_FIELDS = [
  'fullName',
  'phone',
  'line1',
  'line2',
  'landmark',
  'city',
  'state',
  'postalCode',
  'country',
];

const DEMO_FAILURE_REASONS = {
  INSUFFICIENT_FUNDS: 'Demo Bank Response: Insufficient test balance for this simulated transaction.',
  DECLINED: 'Demo Issuer Response: Transaction declined by simulated test card rules.',
  NETWORK_ERROR: 'Demo Gateway Timeout: Simulated network interruption during verification.',
  CANCELLED: 'Payment was cancelled by the customer in the demo checkout window.',
};

const EXPLICIT_IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const IMPLICIT_BURST_DEDUPE_TTL_MS = 15 * 1000; // 15 seconds for accidental double-POST without header

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const extractExplicitIdempotencyKey = (req) => {
  const raw = req.get('Idempotency-Key') || req.body?.idempotencyKey || '';
  const trimmed = String(raw).trim();
  if (!trimmed) return '';
  if (trimmed.length < 4 || trimmed.length > 128 || !/^[A-Za-z0-9._:-]+$/.test(trimmed)) {
    throw new AppError(
      'Invalid Idempotency-Key format. Use 4-128 alphanumeric, dash, underscore, dot, or colon characters.',
      400
    );
  }
  return trimmed;
};

const canonicalizeItems = (items = []) =>
  items
    .map((item) => ({
      productId: String(item.productId || item.product?._id || item.product || ''),
      quantity: Number(item.quantity || 1),
      selectedColor: String(item.selectedColor || '').trim(),
      customNote: String(item.customNote || '').trim(),
    }))
    .sort((a, b) =>
      `${a.productId}:${a.selectedColor}:${a.customNote}`.localeCompare(
        `${b.productId}:${b.selectedColor}:${b.customNote}`
      )
    );

const computeCheckoutFingerprint = ({
  method,
  scenario,
  addressId,
  shippingAddress,
  couponCode,
  directItems,
}) => {
  const payload = {
    method,
    scenario,
    addressId: addressId ? String(addressId).trim() : '',
    shippingAddress: shippingAddress
      ? {
          fullName: String(shippingAddress.fullName || '').trim(),
          phone: String(shippingAddress.phone || '').trim(),
          line1: String(shippingAddress.line1 || '').trim(),
          line2: String(shippingAddress.line2 || '').trim(),
          city: String(shippingAddress.city || '').trim(),
          state: String(shippingAddress.state || '').trim(),
          postalCode: String(shippingAddress.postalCode || '').trim(),
        }
      : null,
    couponCode: String(couponCode || '').trim().toUpperCase(),
    items: Array.isArray(directItems) && directItems.length > 0 ? canonicalizeItems(directItems) : 'CART',
  };
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
};

/**
 * Atomically claims an idempotency record or returns a replayed response if already completed.
 * - Uses MongoDB unique index `{ user, scope, key }` for lock-free mutual exclusion.
 * - Rejects reusing the same explicit Idempotency-Key with a different checkout payload (409).
 * - Briefly awaits an in-flight duplicate request so fast double-clicks replay cleanly.
 */
const claimOrReplayIdempotency = async ({
  userId,
  key,
  requestHash,
  ttlMs,
  isExplicitKey,
}) => {
  const expiresAt = new Date(Date.now() + ttlMs);

  try {
    const claimed = await IdempotencyKey.create({
      user: userId,
      scope: 'checkout',
      key,
      requestHash,
      status: 'in_progress',
      expiresAt,
    });
    return { replay: false, record: claimed };
  } catch (err) {
    if (err?.code !== 11000) throw err;
  }

  // Existing idempotency key encountered — inspect state and poll briefly if in flight
  for (let attempt = 0; attempt < 10; attempt++) {
    const existing = await IdempotencyKey.findOne({ user: userId, scope: 'checkout', key });

    // Previous in-flight record failed and was deleted, or TTL expired — re-claim cleanly
    if (!existing || (existing.expiresAt && existing.expiresAt < new Date())) {
      if (existing) {
        await IdempotencyKey.deleteOne({ _id: existing._id });
      }
      try {
        const claimed = await IdempotencyKey.create({
          user: userId,
          scope: 'checkout',
          key,
          requestHash,
          status: 'in_progress',
          expiresAt,
        });
        return { replay: false, record: claimed };
      } catch (retryErr) {
        if (retryErr?.code !== 11000) throw retryErr;
        continue;
      }
    }

    if (isExplicitKey && existing.requestHash !== requestHash) {
      throw new AppError(
        'Idempotency-Key was already used with different checkout parameters. Generate a new Idempotency-Key for a new request.',
        409
      );
    }

    if (existing.status === 'completed' && existing.responseBody) {
      return {
        replay: true,
        statusCode: existing.statusCode || 201,
        responseBody: existing.responseBody,
      };
    }

    if (existing.status === 'failed') {
      const reclaimed = await IdempotencyKey.findOneAndUpdate(
        { _id: existing._id, status: 'failed' },
        { $set: { status: 'in_progress', requestHash, expiresAt } },
        { new: true }
      );
      if (reclaimed) {
        return { replay: false, record: reclaimed };
      }
    }

    // Wait briefly for in-flight request to complete so double-clicks replay seamlessly
    await sleep(150);
  }

  throw new AppError(
    'A matching checkout request is already in progress. Please wait a moment and try again.',
    409
  );
};

const resolveShippingAddress = async (userId, shippingAddress, addressId) => {
  if (addressId !== undefined && addressId !== null && addressId !== '') {
    assertValidObjectId(String(addressId), 'shipping address ID');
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

  if (!shippingAddress || typeof shippingAddress !== 'object' || Array.isArray(shippingAddress)) {
    throw new AppError('Please provide a complete shipping address.', 400);
  }
  assertAllowedBodyFields(shippingAddress, SHIPPING_ADDRESS_ALLOWED_FIELDS);

  if (
    !shippingAddress.fullName ||
    !shippingAddress.phone ||
    !shippingAddress.line1 ||
    !shippingAddress.city ||
    !shippingAddress.state ||
    !shippingAddress.postalCode
  ) {
    throw new AppError('Please provide a complete shipping address.', 400);
  }

  const cleanPhone = assertRequiredPhone(shippingAddress.phone);

  return {
    fullName: String(shippingAddress.fullName).trim().slice(0, 100),
    phone: cleanPhone,
    line1: String(shippingAddress.line1).trim().slice(0, 200),
    line2: String(shippingAddress.line2 || '').trim().slice(0, 200),
    landmark: String(shippingAddress.landmark || '').trim().slice(0, 150),
    city: String(shippingAddress.city).trim().slice(0, 100),
    state: String(shippingAddress.state).trim().slice(0, 100),
    postalCode: String(shippingAddress.postalCode).trim().slice(0, 20),
    country: String(shippingAddress.country || 'India').trim().slice(0, 80),
  };
};

/**
 * POST /api/payments/simulate
 * Dedicated DEMO payment gateway endpoint. Never collects or stores real banking credentials.
 * - Enforces per-user Idempotency-Key deduplication (and 15s burst deduplication when omitted).
 * - Executes inventory decrement, Payment creation, Order creation, Coupon redemption, Cart clear,
 *   and IdempotencyKey finalization atomically inside a real MongoDB ACID transaction.
 */
export const simulatePayment = asyncHandler(async (req, res) => {
  if (!isDemoPaymentAllowed()) {
    throw new AppError(
      'Demo payment simulation is permanently disabled in production. Use the authenticated payment gateway.',
      403
    );
  }

  assertAllowedBodyFields(req.body, CHECKOUT_ALLOWED_FIELDS);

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

  if (directItems !== undefined) {
    if (!Array.isArray(directItems) || directItems.length > 50) {
      throw new AppError('Items must be a valid array with at most 50 entries.', 400);
    }
    for (const item of directItems) {
      assertAllowedBodyFields(item, ['productId', 'product', 'quantity', 'selectedColor', 'customNote']);
    }
  }

  const normalizedMethod = String(method).toUpperCase();
  if (!['UPI', 'CARD', 'COD'].includes(normalizedMethod)) {
    throw new AppError('Unsupported payment method. Use UPI, CARD, or COD.', 400);
  }

  const scenario =
    normalizedMethod === 'COD' ? 'SUCCESS' : String(demoScenario || 'SUCCESS').toUpperCase();

  const explicitKey = extractExplicitIdempotencyKey(req);
  const requestHash = computeCheckoutFingerprint({
    method: normalizedMethod,
    scenario,
    addressId,
    shippingAddress,
    couponCode,
    directItems,
  });

  const effectiveIdempotencyKey = explicitKey || `auto:${requestHash.slice(0, 48)}`;
  const ttlMs = explicitKey ? EXPLICIT_IDEMPOTENCY_TTL_MS : IMPLICIT_BURST_DEDUPE_TTL_MS;

  // Claim or replay BEFORE inspecting mutable Cart state so network retries after cart-clear replay cleanly
  const claim = await claimOrReplayIdempotency({
    userId: req.user._id,
    key: effectiveIdempotencyKey,
    requestHash,
    ttlMs,
    isExplicitKey: Boolean(explicitKey),
  });

  if (claim.replay) {
    res.set('X-Idempotent-Replayed', 'true');
    return res.status(claim.statusCode).json(claim.responseBody);
  }

  const idempotencyRecord = claim.record;

  try {
    const resolvedAddress = await resolveShippingAddress(req.user._id, shippingAddress, addressId);

    // Pull items from database cart unless directBuy items are passed
    const cart = await Cart.findOne({ user: req.user._id });
    const isDirectBuy = Array.isArray(directItems) && directItems.length > 0;
    const sourceItems = isDirectBuy ? directItems : cart?.items || [];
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

    // Handle simulated failure / cancellation cleanly without creating an order or touching stock/cart
    if (scenario !== 'SUCCESS') {
      const status = scenario === 'CANCELLED' ? 'cancelled' : 'failed';
      const failureReason =
        DEMO_FAILURE_REASONS[scenario] || 'Demo Payment Gateway: Simulated payment did not succeed.';
      const now = new Date();

      const failedPayment = await Payment.create({
        user: req.user._id,
        provider: 'demo',
        mode: 'demo',
        idempotencyKey: effectiveIdempotencyKey,
        amount: pricing.totalAmount,
        currency: 'INR',
        method: normalizedMethod,
        status,
        isDemo: true,
        demoScenario: scenario,
        maskedReference,
        failureReason,
        statusHistory: [
          {
            status,
            note: failureReason,
            updatedAt: now,
            updatedBy: req.user._id,
          },
        ],
        metadata: {
          environment: 'DIORA_DEMO_SANDBOX',
          itemCount: pricing.items.reduce((s, i) => s + i.quantity, 0),
        },
      });

      const failurePayload = {
        success: false,
        paymentStatus: status,
        message: failureReason,
        payment: failedPayment.toObject(),
      };

      if (explicitKey) {
        await IdempotencyKey.findByIdAndUpdate(idempotencyRecord._id, {
          $set: {
            status: 'completed',
            statusCode: 200,
            payment: failedPayment._id,
            responseBody: failurePayload,
          },
        });
      } else {
        // Do not block immediate legitimate retry after a failed attempt when no explicit key was passed
        await IdempotencyKey.deleteOne({ _id: idempotencyRecord._id });
      }

      return res.status(200).json(failurePayload);
    }

    // Successful simulated payment (or COD): execute ALL multi-document writes atomically in one ACID transaction
    const { populatedOrder, payment, responsePayload } = await runInTransaction(
      async (session) => {
        const now = new Date();

        // 1. Atomically decrement inventory & sync Product.availability (throws 409 and aborts tx on conflict)
        await decrementInventoryInTransaction(pricing.items, session);

        // 2. Atomically redeem coupon respecting usageLimit/expiresAt inside the transaction
        if (pricing.appliedCoupon) {
          await redeemCouponInTransaction(pricing.appliedCoupon._id, session);
        }

        // 3. Create Payment record with immutable initial statusHistory
        const initialPaymentStatus = normalizedMethod === 'COD' ? 'initiated' : 'success';
        const [createdPayment] = await Payment.create(
          [
            {
              user: req.user._id,
              provider: 'demo',
              mode: 'demo',
              idempotencyKey: effectiveIdempotencyKey,
              amount: pricing.totalAmount,
              currency: 'INR',
              method: normalizedMethod,
              status: initialPaymentStatus,
              isDemo: true,
              demoScenario: normalizedMethod === 'COD' ? 'COD_CONFIRMED' : 'SUCCESS',
              maskedReference,
              paidAt: normalizedMethod === 'COD' ? null : now,
              statusHistory: [
                {
                  status: initialPaymentStatus,
                  note:
                    normalizedMethod === 'COD'
                      ? 'COD payment initiated (payable upon delivery).'
                      : 'Simulated demo payment authorized and captured.',
                  updatedAt: now,
                  updatedBy: req.user._id,
                },
              ],
              metadata: {
                environment: 'DIORA_DEMO_SANDBOX',
                gateway: 'DIORA Simulated Checkout v1',
              },
            },
          ],
          { session }
        );

        // 4. Create Order record linked to Payment + unique idempotencyKey constraint
        const estimatedDelivery = new Date(now);
        estimatedDelivery.setDate(estimatedDelivery.getDate() + 6);

        const [createdOrder] = await Order.create(
          [
            {
              user: req.user._id,
              idempotencyKey: effectiveIdempotencyKey,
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
              payment: createdPayment._id,
              orderStatus: 'confirmed',
              estimatedDelivery,
              inventoryRestored: false,
              notes: String(notes || '').trim().slice(0, 500),
              statusHistory: [
                {
                  status: 'confirmed',
                  note:
                    normalizedMethod === 'COD'
                      ? 'Order confirmed with Cash on Delivery (Demo).'
                      : `Order confirmed via DIORA Demo Payment Gateway (${createdPayment.transactionId}).`,
                  updatedAt: now,
                  updatedBy: req.user._id,
                },
              ],
            },
          ],
          { session }
        );

        // 5. Back-link Payment -> Order atomically
        createdPayment.order = createdOrder._id;
        await createdPayment.save({ session });

        // 6. Clear customer's persistent cart inside the same transaction
        if (!isDirectBuy && cart) {
          await Cart.findByIdAndUpdate(
            cart._id,
            { $set: { items: [], couponCode: '' } },
            { session }
          );
        }

        const hydratedOrder = await Order.findById(createdOrder._id)
          .populate('payment')
          .session(session);

        const payload = {
          success: true,
          paymentStatus: createdPayment.status,
          message:
            normalizedMethod === 'COD'
              ? 'Order placed successfully with Cash on Delivery.'
              : 'Demo payment successful! Your DIORA order is confirmed.',
          payment: createdPayment.toObject(),
          order: hydratedOrder.toObject(),
        };

        // 7. Mark IdempotencyKey completed inside the SAME transaction so it never commits without the order
        await IdempotencyKey.findByIdAndUpdate(
          idempotencyRecord._id,
          {
            $set: {
              status: 'completed',
              statusCode: 201,
              order: createdOrder._id,
              payment: createdPayment._id,
              responseBody: payload,
            },
          },
          { session }
        );

        return { populatedOrder: hydratedOrder, payment: createdPayment, responsePayload: payload };
      },
      { models: [Product, Coupon, Payment, Order, Cart, IdempotencyKey] }
    );

    sendOrderConfirmationEmail(req.user, populatedOrder, payment).catch(() => {});

    return res.status(201).json(responsePayload);
  } catch (err) {
    // Release the uncompleted in-flight lock so customer/client can fix or retry safely
    await IdempotencyKey.deleteOne({
      _id: idempotencyRecord._id,
      status: 'in_progress',
    }).catch(() => {});
    throw err;
  }
});

/**
 * POST /api/orders
 * Convenience order-creation route delegating to the authoritative demo checkout flow.
 */
export const createOrder = asyncHandler(async (req, res, next) => {
  if (!isDemoPaymentAllowed()) {
    return createCheckoutOrderHandler(req, res, next);
  }
  req.body = {
    method: req.body.paymentMethod || req.body.method || 'COD',
    demoScenario: req.body.demoScenario || 'SUCCESS',
    ...req.body,
  };
  return simulatePayment(req, res, next);
});

const REAL_CHECKOUT_ALLOWED_FIELDS = [
  'addressId',
  'shippingAddress',
  'paymentMethod',
  'method',
  'couponCode',
  'items',
  'notes',
  'idempotencyKey',
];

/**
 * GET /api/payments/config
 * Public safe non-secret payment capabilities for frontend checkout rendering.
 */
export const getPaymentPublicConfigHandler = asyncHandler(async (_req, res) => {
  res.status(200).json({
    success: true,
    paymentConfig: getPublicPaymentConfig(),
  });
});

/**
 * POST /api/orders/checkout
 * Authoritative checkout order creation for real Razorpay online payments or COD.
 * - Online orders start pending with inventoryDeducted=false until payment capture is verified.
 * - COD orders confirm atomically in a single ACID transaction.
 */
export const createCheckoutOrderHandler = asyncHandler(async (req, res) => {
  assertAllowedBodyFields(req.body, REAL_CHECKOUT_ALLOWED_FIELDS);

  const {
    addressId,
    shippingAddress,
    paymentMethod,
    method,
    couponCode,
    items: directItems,
    notes = '',
  } = req.body;

  if (directItems !== undefined) {
    if (!Array.isArray(directItems) || directItems.length > 50) {
      throw new AppError('Items must be a valid array with at most 50 entries.', 400);
    }
    for (const item of directItems) {
      assertAllowedBodyFields(item, ['productId', 'product', 'quantity', 'selectedColor', 'customNote']);
    }
  }

  const resolvedAddress = await resolveShippingAddress(req.user._id, shippingAddress, addressId);
  const explicitKey = extractExplicitIdempotencyKey(req);

  const outcome = await createAuthoritativeCheckoutOrder({
    user: req.user,
    resolvedAddress,
    paymentMethod: paymentMethod || method || 'ONLINE',
    couponCode,
    directItems,
    notes,
    explicitKey,
  });

  if (outcome.replay) {
    res.set('X-Idempotent-Replayed', 'true');
  }
  return res.status(outcome.statusCode).json(outcome.body);
});

/**
 * POST /api/payments/orders
 * Creates or idempotently reuses an active server-side Razorpay payment order for an owned local Order.
 * Rejects any client-supplied amount, currency, discount, shipping, or payment status fields.
 */
export const createGatewayPaymentOrderHandler = asyncHandler(async (req, res) => {
  assertAllowedBodyFields(req.body, ['orderId', 'idempotencyKey']);
  const { orderId } = req.body;
  if (!orderId) {
    throw new AppError('orderId is required to create a payment order.', 400);
  }
  assertValidObjectId(String(orderId), 'order ID');
  const explicitKey = extractExplicitIdempotencyKey(req);

  const outcome = await createGatewayPaymentOrder({
    user: req.user,
    orderId: String(orderId),
    explicitKey,
  });

  if (outcome.replay) {
    res.set('X-Idempotent-Replayed', 'true');
  }
  return res.status(outcome.statusCode).json(outcome.body);
});

/**
 * POST /api/payments/verify
 * Verifies Razorpay checkout signature (constant-time HMAC-SHA256) + authoritative gateway fetch,
 * then captures Payment and confirms Order atomically.
 */
export const verifyGatewayPaymentHandler = asyncHandler(async (req, res) => {
  assertAllowedBodyFields(req.body, [
    'orderId',
    'gatewayOrderId',
    'gatewayPaymentId',
    'gatewaySignature',
    'razorpay_order_id',
    'razorpay_payment_id',
    'razorpay_signature',
  ]);

  const orderId = req.body.orderId;
  const gatewayOrderId = req.body.gatewayOrderId || req.body.razorpay_order_id || '';
  const gatewayPaymentId = req.body.gatewayPaymentId || req.body.razorpay_payment_id || '';
  const gatewaySignature = req.body.gatewaySignature || req.body.razorpay_signature || '';

  if (!orderId) {
    throw new AppError('orderId is required for payment verification.', 400);
  }
  assertValidObjectId(String(orderId), 'order ID');

  if (!gatewayOrderId || !gatewayPaymentId || !gatewaySignature) {
    throw new AppError(
      'Missing required gateway payment verification parameters (order ID, payment ID, and signature).',
      400
    );
  }

  const outcome = await verifyGatewayPaymentCallback({
    user: req.user,
    orderId: String(orderId),
    gatewayOrderId: String(gatewayOrderId).trim(),
    gatewayPaymentId: String(gatewayPaymentId).trim(),
    gatewaySignature: String(gatewaySignature).trim(),
  });

  if (outcome.lateCaptureOutOfStock) {
    return res.status(409).json({
      success: false,
      verified: true,
      manualReview: true,
      message:
        'Payment was captured after the inventory reservation expired and the item is now out of stock. Our atelier team has flagged this payment for immediate refund.',
      order: outcome.order,
      payment: outcome.payment,
    });
  }

  return res.status(200).json({
    success: true,
    verified: true,
    alreadyVerified: outcome.alreadyVerified,
    message: outcome.alreadyVerified
      ? 'Payment was already verified and confirmed.'
      : 'Payment verified and order confirmed.',
    order: outcome.order,
    payment: outcome.payment,
  });
});

/**
 * GET /api/payments/orders/:orderId/status
 * Authoritative backend payment status retrieval & lost-callback recovery.
 * Never trusts client-supplied status query parameters.
 */
export const getOrderPaymentStatusHandler = asyncHandler(async (req, res) => {
  assertValidObjectId(req.params.orderId, 'order ID');
  const outcome = await getAuthoritativeOrderPaymentStatus({
    user: req.user,
    orderId: req.params.orderId,
    refreshFromGateway: true,
  });

  res.status(200).json({
    success: true,
    recovered: outcome.recovered,
    orderStatus: outcome.order.orderStatus,
    paymentStatus: outcome.order.paymentStatus,
    order: outcome.order,
    payment: outcome.payment,
  });
});

/**
 * POST /api/webhooks/razorpay
 * Authenticated raw-body HMAC-SHA256 webhook handler with unique event idempotency.
 */
export const handleRazorpayWebhook = asyncHandler(async (req, res) => {
  const signature = req.get('X-Razorpay-Signature') || '';
  const eventIdHeader = req.get('X-Razorpay-Event-Id') || '';

  const outcome = await processRazorpayWebhook({
    rawBody: req.body,
    signature,
    eventIdHeader,
  });

  return res.status(outcome.statusCode).json(outcome.body);
});

/**
 * POST /api/admin/payments/:id/refund
 * Admin-only idempotent full or partial refund via gateway Refunds API.
 */
export const initiateAdminRefundHandler = asyncHandler(async (req, res) => {
  assertValidObjectId(req.params.id, 'payment ID');
  if (req.body && Object.keys(req.body).length > 0) {
    assertAllowedBodyFields(req.body, ['amount', 'reason', 'speed', 'idempotencyKey']);
  }

  let parsedAmount;
  if (req.body?.amount !== undefined && req.body?.amount !== '' && req.body?.amount !== null) {
    parsedAmount = parseStrictNumber(req.body.amount, {
      min: 1,
      max: 100_000_000,
      label: 'Refund amount',
    });
  }

  const explicitKey = extractExplicitIdempotencyKey(req);
  const outcome = await initiateAdminRefund({
    adminUser: req.user,
    paymentId: req.params.id,
    amount: parsedAmount,
    reason: req.body?.reason || '',
    speed: req.body?.speed || 'normal',
    explicitKey,
  });

  if (outcome.replay) {
    res.set('X-Idempotent-Replayed', 'true');
  }
  return res.status(outcome.statusCode).json(outcome.body);
});

/**
 * POST /api/admin/payments/:id/reconcile
 * Admin-only idempotent payment/refund reconciliation against authoritative gateway APIs.
 */
export const reconcileAdminPaymentHandler = asyncHandler(async (req, res) => {
  assertValidObjectId(req.params.id, 'payment ID');
  if (req.body && Object.keys(req.body).length > 0) {
    assertAllowedBodyFields(req.body, []);
  }

  const outcome = await reconcilePaymentAdmin({
    adminUser: req.user,
    paymentId: req.params.id,
  });

  return res.status(200).json({
    success: true,
    reconciled: outcome.reconciled,
    manualReview: outcome.manualReview,
    message: outcome.manualReview
      ? 'Discrepancy detected — flagged for manual review.'
      : outcome.reconciled
        ? 'Payment reconciled successfully with gateway.'
        : 'Payment verified as aligned with gateway.',
    payment: outcome.payment,
    order: outcome.order,
  });
});

/**
 * POST /api/admin/payments/reservations/release-expired
 * Admin-only sweep reconciling expired pending checkout reservations with the gateway
 * before releasing uncaptured stock back to inventory.
 */
export const releaseExpiredReservationsHandler = asyncHandler(async (req, res) => {
  if (req.body && Object.keys(req.body).length > 0) {
    assertAllowedBodyFields(req.body, ['limit']);
  }
  const limit = req.body?.limit ? Number(req.body.limit) : 50;
  const summary = await releaseExpiredReservations({
    limit,
    actorUserId: req.user._id,
  });

  return res.status(200).json({
    success: true,
    ...summary,
  });
});

export const getMyOrders = asyncHandler(async (req, res) => {
  const orders = await Order.find({ user: req.user._id })
    .populate('payment', 'transactionId method status maskedReference paidAt isDemo refund')
    .sort({ createdAt: -1 });

  res.status(200).json({
    success: true,
    orders,
  });
});

const ORDER_NUMBER_RE = /^DIORA-\d{4}-[A-Z0-9-]{4,32}$/i;
const TRANSACTION_ID_RE = /^(?:DEMO-)?(?:TXN|PAY)-[A-Z0-9_-]{4,48}$/i;

export const getOrderById = asyncHandler(async (req, res) => {
  const id = String(req.params.id || '').trim();
  const isObjectId = /^[a-f\d]{24}$/i.test(id) && mongoose.Types.ObjectId.isValid(id);
  if (!isObjectId && !ORDER_NUMBER_RE.test(id)) {
    throw new AppError('Invalid order ID or order number format.', 400);
  }
  const query = isObjectId ? { _id: id } : { orderNumber: id.toUpperCase() };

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
  assertValidObjectId(req.params.id, 'order ID');
  if (req.body && Object.keys(req.body).length > 0) {
    assertAllowedBodyFields(req.body, ['reason']);
  }

  // Ownership check before gateway reconciliation so non-owners never trigger gateway calls
  const owned = await Order.findOne({ _id: req.params.id, user: req.user._id }).select('_id');
  if (!owned) {
    throw new AppError('Order not found.', 404);
  }
  await ensureSafeForUnpaidOrderCancellation(req.params.id, req.user._id);

  const order = await cancelOrderTransactional({
    orderId: req.params.id,
    actorUser: req.user,
    isAdmin: false,
    reason: req.body?.reason || 'Cancelled by customer',
  });

  res.status(200).json({
    success: true,
    message:
      order.paymentStatus === 'refund_pending'
        ? 'Order cancelled, inventory restored, and refund queued for verified execution.'
        : 'Order cancelled and inventory restored.',
    order,
  });
});

export const getPaymentById = asyncHandler(async (req, res) => {
  const id = String(req.params.id || '').trim();
  const isObjectId = /^[a-f\d]{24}$/i.test(id) && mongoose.Types.ObjectId.isValid(id);
  if (!isObjectId && !TRANSACTION_ID_RE.test(id)) {
    throw new AppError('Invalid payment ID or transaction ID format.', 400);
  }
  const query = isObjectId ? { _id: id } : { transactionId: id.toUpperCase() };

  const payment = await Payment.findOne(query)
    .populate('order', 'orderNumber orderStatus paymentStatus totalAmount createdAt')
    .populate('user', 'name email');

  if (!payment) {
    throw new AppError('Payment record not found.', 404);
  }

  if (req.user.role !== 'admin' && payment.user._id.toString() !== req.user._id.toString()) {
    throw new AppError('You are not authorized to view this payment record.', 403);
  }

  res.status(200).json({
    success: true,
    payment,
  });
});

export const getMyPayments = asyncHandler(async (req, res) => {
  const payments = await Payment.find({ user: req.user._id })
    .populate('order', 'orderNumber orderStatus paymentStatus totalAmount')
    .sort({ createdAt: -1 });

  res.status(200).json({
    success: true,
    payments,
  });
});

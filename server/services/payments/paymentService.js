import crypto from 'crypto';
import Order from '../../models/Order.js';
import Payment from '../../models/Payment.js';
import Cart from '../../models/Cart.js';
import Product from '../../models/Product.js';
import Coupon from '../../models/Coupon.js';
import IdempotencyKey from '../../models/IdempotencyKey.js';
import WebhookEvent from '../../models/WebhookEvent.js';
import AppError from '../../utils/AppError.js';
import { runInTransaction } from '../../utils/dbTransaction.js';
import { getPaymentConfig } from '../../config/paymentConfig.js';
import { getPaymentProvider } from './paymentProvider.js';
import {
  ACTIVE_GATEWAY_ATTEMPT_STATUSES,
  assertValidPaymentTransition,
  deriveStatusFromRefundTotals,
  isCapturedPaymentStatus,
  isPostCapturePaymentStatus,
  mapPaymentStatusToOrderPaymentStatus,
} from './paymentStateMachine.js';
import {
  convertReservationToSaleInTransaction,
  decrementInventoryInTransaction,
  redeemCouponInTransaction,
  releaseReservationInTransaction,
  reserveInventoryInTransaction,
} from '../inventoryService.js';
import { calculateAuthoritativeOrderTotals } from '../pricingService.js';
import { sendOrderConfirmationEmail } from '../emailService.js';

const EXPLICIT_IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
const STALE_WEBHOOK_LOCK_MS = 60 * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Optional fault-injection hook strictly for isolated automated rollback tests (NODE_ENV=test only)
let testTransactionFaultHook = null;
export const setTestTransactionFaultHook = (fn) => {
  if (process.env.NODE_ENV !== 'test') return;
  testTransactionFaultHook = typeof fn === 'function' ? fn : null;
};

const invokeTestFaultHook = async (phase, context) => {
  if (process.env.NODE_ENV === 'test' && typeof testTransactionFaultHook === 'function') {
    await testTransactionFaultHook(phase, context);
  }
};

export const toPaise = (rupees) => Math.round(Number(rupees || 0) * 100);
export const fromPaise = (paise) => Math.round(Number(paise || 0)) / 100;

export const claimOrReplayScopedIdempotency = async ({
  userId,
  scope,
  key,
  requestHash,
  ttlMs = EXPLICIT_IDEMPOTENCY_TTL_MS,
  isExplicitKey = true,
}) => {
  const expiresAt = new Date(Date.now() + ttlMs);

  try {
    const claimed = await IdempotencyKey.create({
      user: userId,
      scope,
      key,
      requestHash,
      status: 'in_progress',
      expiresAt,
    });
    return { replay: false, record: claimed };
  } catch (err) {
    if (err?.code !== 11000) throw err;
  }

  for (let attempt = 0; attempt < 12; attempt += 1) {
    const existing = await IdempotencyKey.findOne({ user: userId, scope, key });

    if (!existing || (existing.expiresAt && existing.expiresAt < new Date())) {
      if (existing) await IdempotencyKey.deleteOne({ _id: existing._id });
      try {
        const claimed = await IdempotencyKey.create({
          user: userId,
          scope,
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
        'Idempotency-Key was already used with different request parameters. Generate a new key for a new operation.',
        409
      );
    }

    if (existing.status === 'completed' && existing.responseBody) {
      return {
        replay: true,
        statusCode: existing.statusCode || 200,
        responseBody: existing.responseBody,
      };
    }

    if (existing.status === 'failed') {
      const reclaimed = await IdempotencyKey.findOneAndUpdate(
        { _id: existing._id, status: 'failed' },
        { $set: { status: 'in_progress', requestHash, expiresAt } },
        { new: true }
      );
      if (reclaimed) return { replay: false, record: reclaimed };
    }

    await sleep(120);
  }

  throw new AppError('A matching payment request is already in progress. Please wait a moment.', 409);
};

/**
 * Creates a real local Order ready for online gateway payment (or confirms a real COD order).
 * - Online gateway orders start as `orderStatus: 'pending'`, `paymentStatus: 'pending'`, `inventoryDeducted: false`
 *   so payment failure/abandonment preserves customer cart and inventory safely.
 * - COD orders deduct inventory, redeem coupons, clear cart, and confirm immediately in one ACID transaction.
 */
export const createAuthoritativeCheckoutOrder = async ({
  user,
  resolvedAddress,
  paymentMethod = 'ONLINE',
  couponCode,
  directItems,
  notes = '',
  explicitKey = '',
}) => {
  const normalizedMethod = String(paymentMethod || 'ONLINE').toUpperCase();
  if (!['UPI', 'CARD', 'NETBANKING', 'WALLET', 'ONLINE', 'COD'].includes(normalizedMethod)) {
    throw new AppError('Unsupported payment method.', 400);
  }

  const cfg = getPaymentConfig();
  const isCod = normalizedMethod === 'COD';

  const requestHash = crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        mode: 'checkout_order',
        method: normalizedMethod,
        address: resolvedAddress,
        couponCode: String(couponCode || '').trim().toUpperCase(),
        items: Array.isArray(directItems) && directItems.length > 0 ? directItems : 'CART',
      })
    )
    .digest('hex');

  const effectiveKey = explicitKey || `chkorder:${requestHash.slice(0, 48)}`;
  const claim = await claimOrReplayScopedIdempotency({
    userId: user._id,
    scope: 'checkout',
    key: effectiveKey,
    requestHash,
    ttlMs: explicitKey ? EXPLICIT_IDEMPOTENCY_TTL_MS : 15 * 1000,
    isExplicitKey: Boolean(explicitKey),
  });

  if (claim.replay) {
    return { replay: true, statusCode: claim.statusCode, body: claim.responseBody };
  }

  const idempotencyRecord = claim.record;

  try {
    const cart = await Cart.findOne({ user: user._id });
    const isDirectBuy = Array.isArray(directItems) && directItems.length > 0;
    const sourceItems = isDirectBuy ? directItems : cart?.items || [];
    const effectiveCoupon = couponCode !== undefined ? couponCode : cart?.couponCode || '';

    const pricing = await calculateAuthoritativeOrderTotals({
      rawItems: sourceItems,
      couponCode: effectiveCoupon,
      validateStock: true,
    });

    const result = await runInTransaction(
      async (session) => {
        const now = new Date();
        const estimatedDelivery = new Date(now);
        estimatedDelivery.setDate(estimatedDelivery.getDate() + 6);

        let createdPayment = null;
        let reservationSubdoc = { status: 'none' };

        if (isCod) {
          await decrementInventoryInTransaction(pricing.items, session);
          if (pricing.appliedCoupon) {
            await redeemCouponInTransaction(pricing.appliedCoupon._id, session);
          }

          const [codPay] = await Payment.create(
            [
              {
                user: user._id,
                provider: 'cod',
                mode: cfg.mode === 'live' ? 'live' : 'sandbox',
                idempotencyKey: effectiveKey,
                amount: pricing.totalAmount,
                amountPaise: toPaise(pricing.totalAmount),
                currency: cfg.currency,
                method: 'COD',
                status: 'pending',
                isDemo: false,
                maskedReference: 'Cash on Delivery',
                statusHistory: [
                  {
                    status: 'pending',
                    note: 'COD order placed; payment payable upon insured delivery.',
                    source: 'customer',
                    updatedAt: now,
                    updatedBy: user._id,
                  },
                ],
              },
            ],
            { session }
          );
          createdPayment = codPay;
        } else {
          // Atomically reserve available stock (stock - reservedStock >= qty) before creating pending online order
          await reserveInventoryInTransaction(pricing.items, session);
          reservationSubdoc = {
            status: 'reserved',
            reservedAt: now,
            expiresAt: new Date(now.getTime() + cfg.reservationTtlMs),
            convertedAt: null,
            releasedAt: null,
            releaseReason: '',
          };
        }

        const [createdOrder] = await Order.create(
          [
            {
              user: user._id,
              idempotencyKey: effectiveKey,
              items: pricing.items.map(({ productDoc, originalPrice, ...rest }) => rest),
              shippingAddress: resolvedAddress,
              subtotal: pricing.subtotal,
              discount: pricing.discount,
              couponCode: pricing.couponCode,
              shippingFee: pricing.shippingFee,
              tax: pricing.tax,
              totalAmount: pricing.totalAmount,
              paymentMethod: normalizedMethod,
              paymentProvider: isCod ? 'cod' : cfg.provider,
              paymentStatus: 'pending',
              payment: createdPayment ? createdPayment._id : undefined,
              orderStatus: isCod ? 'confirmed' : 'pending',
              estimatedDelivery,
              inventoryDeducted: isCod,
              inventoryRestored: false,
              inventoryReservation: reservationSubdoc,
              notes: String(notes || '').trim().slice(0, 500),
              statusHistory: [
                {
                  status: isCod ? 'confirmed' : 'pending',
                  note: isCod
                    ? 'Order confirmed with Cash on Delivery.'
                    : 'Order created with inventory reserved; awaiting verified online payment.',
                  updatedAt: now,
                  updatedBy: user._id,
                },
              ],
            },
          ],
          { session }
        );

        if (createdPayment) {
          createdPayment.order = createdOrder._id;
          await createdPayment.save({ session });
        }

        if (isCod && !isDirectBuy && cart) {
          await Cart.findByIdAndUpdate(
            cart._id,
            { $set: { items: [], couponCode: '' } },
            { session }
          );
        }

        const hydratedOrder = await Order.findById(createdOrder._id)
          .populate('payment')
          .session(session);

        const body = {
          success: true,
          message: isCod
            ? 'Order confirmed with Cash on Delivery.'
            : 'Order created. Proceed to complete verified payment.',
          order: hydratedOrder.toObject(),
          ...(createdPayment ? { payment: createdPayment.toObject() } : {}),
        };

        await IdempotencyKey.findByIdAndUpdate(
          idempotencyRecord._id,
          {
            $set: {
              status: 'completed',
              statusCode: 201,
              order: createdOrder._id,
              payment: createdPayment ? createdPayment._id : null,
              responseBody: body,
            },
          },
          { session }
        );

        return { body, order: hydratedOrder, payment: createdPayment };
      },
      { models: [Product, Coupon, Payment, Order, Cart, IdempotencyKey] }
    );

    if (isCod && result.order && result.payment) {
      sendOrderConfirmationEmail(user, result.order, result.payment).catch(() => {});
    }

    return { replay: false, statusCode: 201, body: result.body };
  } catch (err) {
    await IdempotencyKey.deleteOne({ _id: idempotencyRecord._id, status: 'in_progress' }).catch(
      () => {}
    );
    throw err;
  }
};

/**
 * Formats strictly public checkout parameters for the frontend SDK (NEVER includes secrets).
 */
const buildPublicCheckoutPayload = ({ payment, order, user, cfg }) => ({
  provider: payment.provider,
  mode: payment.mode,
  keyId: cfg.keyId,
  gatewayOrderId: payment.gatewayOrderId,
  paymentId: payment._id.toString(),
  orderId: order._id.toString(),
  orderNumber: order.orderNumber,
  amount: payment.amount,
  amountPaise: payment.amountPaise,
  currency: payment.currency,
  receipt: payment.receipt,
  prefill: {
    name: user.name || order.shippingAddress?.fullName || '',
    email: user.email || '',
    contact: order.shippingAddress?.phone || user.phone || '',
  },
});

/**
 * Creates (or idempotently reuses an active) server-side gateway payment order for a customer's order.
 * - Verifies order ownership and eligibility.
 * - Always derives amount & currency from the database Order total (never client input).
 * - Prevents multiple active gateway orders for the same order.
 */
export const createGatewayPaymentOrder = async ({
  user,
  orderId,
  explicitKey = '',
}) => {
  const cfg = getPaymentConfig();
  if (cfg.isProduction && cfg.mode === 'demo') {
    throw new AppError('Gateway payment mode is misconfigured for production.', 503);
  }

  const order = await Order.findById(orderId);
  if (!order) {
    throw new AppError('Order not found.', 404);
  }
  if (order.user.toString() !== user._id.toString()) {
    throw new AppError('You are not authorized to initiate payment for this order.', 403);
  }
  if (order.orderStatus === 'cancelled') {
    throw new AppError('Cannot create payment for a cancelled order.', 409);
  }
  if (order.paymentStatus === 'paid' || order.paymentStatus === 'partially_refunded' || order.paymentStatus === 'refunded') {
    throw new AppError('This order has already been paid.', 409);
  }
  if (order.paymentMethod === 'COD') {
    throw new AppError('Cash on Delivery orders do not use online gateway payment orders.', 400);
  }

  const amountPaise = toPaise(order.totalAmount);
  if (!Number.isInteger(amountPaise) || amountPaise < 100) {
    throw new AppError('Order payable amount is invalid for online payment.', 400);
  }

  const currency = cfg.currency;
  const requestHash = crypto
    .createHash('sha256')
    .update(JSON.stringify({ orderId: order._id.toString(), amountPaise, currency, provider: cfg.provider }))
    .digest('hex');

  // Lock per-order (when no explicit key) or per explicit Idempotency-Key so concurrent clicks cannot create 2 gateway orders
  const effectiveKey = explicitKey || `payord:${order._id.toString()}`;
  const claim = await claimOrReplayScopedIdempotency({
    userId: user._id,
    scope: 'payment_order',
    key: effectiveKey,
    requestHash,
    ttlMs: explicitKey ? EXPLICIT_IDEMPOTENCY_TTL_MS : 60 * 1000,
    isExplicitKey: Boolean(explicitKey),
  });

  if (claim.replay) {
    // Only replay if the referenced payment is still active; if it failed/cancelled, allow creating a fresh attempt when no explicit key
    const replayedPaymentId = claim.responseBody?.payment?._id;
    const latestPayment = replayedPaymentId ? await Payment.findById(replayedPaymentId) : null;
    if (explicitKey || !latestPayment || ACTIVE_GATEWAY_ATTEMPT_STATUSES.includes(latestPayment.status)) {
      return {
        replay: true,
        statusCode: 200,
        body: {
          ...claim.responseBody,
          reused: true,
        },
      };
    }
    // Previous non-explicit attempt ended in failed/cancelled; clear stale implicit key and proceed to create fresh retry attempt
    await IdempotencyKey.deleteOne({ user: user._id, scope: 'payment_order', key: effectiveKey });
    return createGatewayPaymentOrder({ user, orderId, explicitKey });
  }

  const idempotencyRecord = claim.record;
  let freshlyReservedForRetry = false;

  try {
    // Prevent duplicate active gateway payment orders for the same local Order
    const existingActive = await Payment.findOne({
      order: order._id,
      user: user._id,
      provider: cfg.provider,
      isDemo: false,
      status: { $in: ACTIVE_GATEWAY_ATTEMPT_STATUSES },
      gatewayOrderId: { $type: 'string', $gt: '' },
    }).sort({ createdAt: -1 });

    if (existingActive) {
      const reusedBody = {
        success: true,
        reused: true,
        message: 'Reusing active gateway payment order for this order.',
        payment: existingActive.toObject(),
        checkout: buildPublicCheckoutPayload({ payment: existingActive, order, user, cfg }),
      };

      await IdempotencyKey.findByIdAndUpdate(idempotencyRecord._id, {
        $set: {
          status: 'completed',
          statusCode: 200,
          order: order._id,
          payment: existingActive._id,
          responseBody: reusedBody,
        },
      });

      return { replay: true, statusCode: 200, body: reusedBody };
    }

    // Ensure stock is atomically reserved BEFORE calling Razorpay (re-reserves cleanly on retry after failure)
    if (order.inventoryDeducted === false && order.inventoryReservation?.status !== 'reserved') {
      await runInTransaction(
        async (session) => {
          const now = new Date();
          const fresh = await Order.findById(order._id).session(session);
          if (!fresh || fresh.orderStatus === 'cancelled' || fresh.paymentStatus === 'paid') {
            throw new AppError('Order is no longer eligible for payment.', 409);
          }
          if (fresh.inventoryReservation?.status !== 'reserved') {
            await reserveInventoryInTransaction(fresh.items, session);
            fresh.inventoryReservation = {
              status: 'reserved',
              reservedAt: now,
              expiresAt: new Date(now.getTime() + cfg.reservationTtlMs),
              convertedAt: null,
              releasedAt: null,
              releaseReason: '',
            };
            await fresh.save({ session });
            freshlyReservedForRetry = true;
          }
        },
        { models: [Order, Product] }
      );
    }

    const priorCount = await Payment.countDocuments({ order: order._id, isDemo: false });
    const receipt = `rcpt_${order.orderNumber}_${priorCount + 1}`.slice(0, 40);

    const provider = getPaymentProvider(cfg.provider);
    const gatewayOrder = await provider.createPaymentOrder({
      amountPaise,
      currency,
      receipt,
      notes: {
        orderId: order._id.toString(),
        orderNumber: order.orderNumber,
        userId: user._id.toString(),
      },
    });

    if (gatewayOrder.amountPaise !== amountPaise || gatewayOrder.currency !== currency) {
      throw new AppError(
        'Payment gateway returned an order amount or currency that does not match the authoritative order total.',
        502
      );
    }

    const persisted = await runInTransaction(
      async (session) => {
        const now = new Date();
        const freshOrder = await Order.findById(order._id).session(session);
        if (!freshOrder || freshOrder.paymentStatus === 'paid' || freshOrder.orderStatus === 'cancelled') {
          throw new AppError('Order is no longer eligible for payment.', 409);
        }

        const [createdPayment] = await Payment.create(
          [
            {
              user: user._id,
              order: freshOrder._id,
              provider: cfg.provider,
              mode: cfg.mode === 'live' ? 'live' : 'sandbox',
              idempotencyKey: effectiveKey,
              amount: freshOrder.totalAmount,
              amountPaise,
              currency,
              method: freshOrder.paymentMethod || 'ONLINE',
              status: 'created',
              isDemo: false,
              gatewayOrderId: gatewayOrder.gatewayOrderId,
              receipt: gatewayOrder.receipt,
              maskedReference: `Razorpay Order ${gatewayOrder.gatewayOrderId}`,
              statusHistory: [
                {
                  status: 'created',
                  note: `Gateway order ${gatewayOrder.gatewayOrderId} created (${currency} ${freshOrder.totalAmount}).`,
                  source: 'customer',
                  updatedAt: now,
                  updatedBy: user._id,
                },
              ],
            },
          ],
          { session }
        );

        freshOrder.payment = createdPayment._id;
        freshOrder.paymentProvider = cfg.provider;
        if (freshOrder.paymentStatus === 'failed') {
          freshOrder.paymentStatus = 'pending';
        }
        if (freshOrder.inventoryReservation?.status === 'reserved') {
          const nextExpiry = new Date(now.getTime() + cfg.reservationTtlMs);
          if (!freshOrder.inventoryReservation.expiresAt || freshOrder.inventoryReservation.expiresAt < nextExpiry) {
            freshOrder.inventoryReservation.expiresAt = nextExpiry;
          }
        }
        await freshOrder.save({ session });

        const body = {
          success: true,
          reused: false,
          message: 'Payment order created successfully.',
          payment: createdPayment.toObject(),
          checkout: buildPublicCheckoutPayload({
            payment: createdPayment,
            order: freshOrder,
            user,
            cfg,
          }),
        };

        await IdempotencyKey.findByIdAndUpdate(
          idempotencyRecord._id,
          {
            $set: {
              status: 'completed',
              statusCode: 201,
              order: freshOrder._id,
              payment: createdPayment._id,
              responseBody: body,
            },
          },
          { session }
        );

        return body;
      },
      { models: [Order, Payment, IdempotencyKey] }
    );

    return { replay: false, statusCode: 201, body: persisted };
  } catch (err) {
    // Compensate newly acquired retry reservation if Razorpay API creation failed so no stock leaks
    if (freshlyReservedForRetry) {
      await runInTransaction(
        async (session) => {
          const releasedOrder = await Order.findOneAndUpdate(
            { _id: order._id, 'inventoryReservation.status': 'reserved' },
            {
              $set: {
                'inventoryReservation.status': 'released',
                'inventoryReservation.releasedAt': new Date(),
                'inventoryReservation.releaseReason': 'Gateway order creation failed',
              },
            },
            { new: true, session }
          );
          if (releasedOrder) {
            await releaseReservationInTransaction(releasedOrder.items, session);
          }
        },
        { models: [Order, Product] }
      ).catch(() => {});
    }

    await IdempotencyKey.deleteOne({ _id: idempotencyRecord._id, status: 'in_progress' }).catch(
      () => {}
    );
    throw err;
  }
};

/**
 * Records a late post-expiry payment capture when stock has already been sold out to another buyer.
 * - NEVER oversells inventory (`stock` stays untouched, `order.inventoryDeducted` stays `false`).
 * - NEVER confirms the unfulfillable order for shipping (`order.orderStatus` stays cancelled/pending).
 * - Persists the real captured `Payment` + flags `manual_review` on both `Payment` & `Order` so
 *   operations can refund the customer cleanly through the Refunds API.
 */
const recordLateCaptureOutOfStockTransactional = async ({
  paymentId,
  gatewayPaymentId,
  method,
  maskedReference,
  source,
  actorUserId,
  webhookEventDocId,
  reason,
}) =>
  runInTransaction(
    async (session) => {
      const now = new Date();
      const payment = await Payment.findById(paymentId).session(session);
      if (!payment) throw new AppError('Payment record not found.', 404);
      const order = payment.order ? await Order.findById(payment.order).session(session) : null;

      const note =
        reason ||
        'Late payment captured after inventory reservation expired and stock sold out; refund required.';

      payment.status = 'captured';
      payment.gatewayPaymentId = gatewayPaymentId || payment.gatewayPaymentId;
      if (method && ['UPI', 'CARD', 'NETBANKING', 'WALLET', 'ONLINE'].includes(method)) {
        payment.method = method;
      }
      if (maskedReference) {
        payment.maskedReference = maskedReference;
      }
      payment.paidAt = payment.paidAt || now;
      payment.verifiedAt = now;
      payment.verificationMethod = source;
      payment.failureReason = '';
      payment.reconciliation = {
        status: 'manual_review',
        lastCheckedAt: now,
        lastCheckedBy: actorUserId || null,
        note,
        discrepancy: 'Late post-expiry capture with insufficient available stock — manual refund required.',
      };
      payment.statusHistory.push({
        status: 'captured',
        note: `${note} (${gatewayPaymentId})`,
        source,
        updatedAt: now,
        updatedBy: actorUserId || undefined,
      });
      await payment.save({ session });

      if (order) {
        order.paymentStatus = 'paid';
        order.payment = payment._id;
        order.inventoryDeducted = false;
        order.needsManualReview = true;
        order.manualReviewReason = note;
        order.statusHistory.push({
          status: order.orderStatus,
          note: `Late payment captured (${gatewayPaymentId}) after reservation expired while out of stock. Flagged for manual review & refund.`,
          updatedAt: now,
          updatedBy: actorUserId || order.user,
        });
        await order.save({ session });
      }

      if (webhookEventDocId) {
        await WebhookEvent.findByIdAndUpdate(
          webhookEventDocId,
          { $set: { status: 'processed', processedAt: now } },
          { session }
        );
      }

      const hydratedOrder = order
        ? await Order.findById(order._id).populate('user', 'name email phone').populate('payment').session(session)
        : null;

      return {
        alreadyProcessed: false,
        lateCaptureOutOfStock: true,
        payment,
        order: hydratedOrder,
      };
    },
    { models: [Payment, Order, WebhookEvent] }
  );

/**
 * Atomically transitions a verified gateway Payment + Order to captured/paid, converts any active
 * inventory reservation into a completed sale (or claims fresh available stock for late post-expiry
 * captures without ever overselling), redeems coupon once, and clears customer cart inside a single
 * MongoDB ACID transaction.
 */
export const capturePaymentTransactional = async ({
  paymentId,
  expectedOrderId = null,
  gatewayPaymentId,
  amountPaise,
  currency = 'INR',
  method = null,
  maskedReference = '',
  source = 'signature',
  actorUserId = null,
  webhookEventDocId = null,
  strictMismatchReject = true,
}) => {
  let result;
  try {
    result = await runInTransaction(
      async (session) => {
        const now = new Date();
        const payment = await Payment.findById(paymentId).session(session);
        if (!payment) {
          throw new AppError('Payment record not found.', 404);
        }
        if (payment.isDemo) {
          throw new AppError('Demo payments cannot satisfy real gateway payment verification.', 400);
        }

        const order = await Order.findById(payment.order).session(session);
        if (!order) {
          throw new AppError('Associated order not found.', 404);
        }
        if (expectedOrderId && order._id.toString() !== String(expectedOrderId)) {
          throw new AppError('Payment does not match the specified order.', 400);
        }

        // Idempotent duplicate capture guard
        if (isPostCapturePaymentStatus(payment.status) || order.paymentStatus === 'paid') {
          if (
            payment.gatewayPaymentId &&
            gatewayPaymentId &&
            payment.gatewayPaymentId !== gatewayPaymentId
          ) {
            payment.reconciliation = {
              status: 'manual_review',
              lastCheckedAt: now,
              lastCheckedBy: actorUserId || null,
              note: `Duplicate capture attempt detected with alternate gateway payment ID ${gatewayPaymentId}.`,
              discrepancy: `Existing=${payment.gatewayPaymentId}, Incoming=${gatewayPaymentId}`,
            };
            order.needsManualReview = true;
            order.manualReviewReason = `Duplicate capture conflict (${gatewayPaymentId}).`;
            await payment.save({ session });
            await order.save({ session });
            if (webhookEventDocId) {
              await WebhookEvent.findByIdAndUpdate(
                webhookEventDocId,
                { $set: { status: 'processed', processedAt: now } },
                { session }
              );
            }
            if (strictMismatchReject) {
              throw new AppError('Order was already paid under a different payment reference.', 409);
            }
            return { alreadyProcessed: true, duplicateConflict: true, payment, order };
          }

          if (webhookEventDocId) {
            await WebhookEvent.findByIdAndUpdate(
              webhookEventDocId,
              { $set: { status: 'processed', processedAt: now } },
              { session }
            );
          }
          return { alreadyProcessed: true, payment, order };
        }

        const isLatePostExpiryCapture =
          payment.status === 'cancelled' && order.inventoryReservation?.status === 'expired';

        // Enforce explicit payment state machine (terminal failed/cancelled rejected, except controlled post-expiry late capture)
        if (!isLatePostExpiryCapture) {
          assertValidPaymentTransition(payment.status, 'captured');
        }

        const expectedPaise = payment.amountPaise || toPaise(order.totalAmount);
        const cleanCurrency = String(currency || 'INR').toUpperCase();
        if (
          Number(amountPaise) !== expectedPaise ||
          cleanCurrency !== String(payment.currency || 'INR').toUpperCase()
        ) {
          if (strictMismatchReject) {
            throw new AppError(
              `Payment amount/currency mismatch. Expected ${payment.currency} ${fromPaise(expectedPaise)}, received ${cleanCurrency} ${fromPaise(amountPaise)}.`,
              400
            );
          }

          payment.reconciliation = {
            status: 'manual_review',
            lastCheckedAt: now,
            lastCheckedBy: actorUserId || null,
            note: `Gateway capture amount/currency mismatch via ${source}.`,
            discrepancy: `Expected ${payment.currency} ${expectedPaise} paise, got ${cleanCurrency} ${amountPaise} paise.`,
          };
          payment.statusHistory.push({
            status: payment.status,
            note: `Capture amount mismatch flagged for manual review (${cleanCurrency} ${fromPaise(amountPaise)}).`,
            source,
            updatedAt: now,
            updatedBy: actorUserId || undefined,
          });
          order.needsManualReview = true;
          order.manualReviewReason = payment.reconciliation.discrepancy;
          await payment.save({ session });
          await order.save({ session });
          if (webhookEventDocId) {
            await WebhookEvent.findByIdAndUpdate(
              webhookEventDocId,
              { $set: { status: 'processed', processedAt: now } },
              { session }
            );
          }
          return { mismatch: true, payment, order };
        }

        // Convert active reservation -> sale OR claim fresh available stock on post-expiry late capture AT MOST ONCE
        const hadActiveReservation = order.inventoryReservation?.status === 'reserved';
        if (order.inventoryDeducted === false) {
          if (hadActiveReservation) {
            await convertReservationToSaleInTransaction(order.items, session);
            order.inventoryReservation.status = 'converted';
            order.inventoryReservation.convertedAt = now;
          } else {
            try {
              await decrementInventoryInTransaction(order.items, session);
              order.inventoryReservation = {
                ...(order.inventoryReservation?.toObject
                  ? order.inventoryReservation.toObject()
                  : order.inventoryReservation || {}),
                status: 'converted',
                convertedAt: now,
              };
            } catch (stockErr) {
              if (stockErr?.statusCode === 409) {
                const oosMarker = new AppError(stockErr.message, 409);
                oosMarker.code = 'LATE_CAPTURE_OUT_OF_STOCK';
                throw oosMarker;
              }
              throw stockErr;
            }
          }

          if (order.couponCode) {
            const coupon = await Coupon.findOne({ code: order.couponCode }).session(session);
            if (coupon) {
              await redeemCouponInTransaction(coupon._id, session);
            }
          }

          await Cart.findOneAndUpdate(
            { user: order.user },
            { $set: { items: [], couponCode: '' } },
            { session }
          );
          order.inventoryDeducted = true;
        }

        payment.status = 'captured';
        payment.gatewayPaymentId = gatewayPaymentId || payment.gatewayPaymentId;
        if (method && ['UPI', 'CARD', 'NETBANKING', 'WALLET', 'ONLINE'].includes(method)) {
          payment.method = method;
          order.paymentMethod = method;
        }
        if (maskedReference) {
          payment.maskedReference = maskedReference;
        }
        payment.paidAt = payment.paidAt || now;
        payment.verifiedAt = now;
        payment.verificationMethod = source;
        payment.failureReason = '';
        payment.reconciliation = {
          status: source === 'reconciliation' || isLatePostExpiryCapture ? 'reconciled' : 'matched',
          lastCheckedAt: now,
          lastCheckedBy: actorUserId || null,
          note: isLatePostExpiryCapture
            ? `Late post-expiry payment verified via ${source}; fresh available stock secured.`
            : `Verified via ${source}.`,
          discrepancy: '',
        };
        payment.statusHistory.push({
          status: 'captured',
          note: isLatePostExpiryCapture
            ? `Late payment captured after reservation expiry via ${source} (${gatewayPaymentId}); stock secured atomically.`
            : `Payment verified and captured via ${source} (${gatewayPaymentId}).`,
          source,
          updatedAt: now,
          updatedBy: actorUserId || undefined,
        });

        order.paymentStatus = 'paid';
        order.payment = payment._id;
        if (order.orderStatus === 'pending' || (isLatePostExpiryCapture && order.orderStatus === 'cancelled')) {
          order.orderStatus = 'confirmed';
          order.inventoryRestored = false;
          if (isLatePostExpiryCapture) {
            order.cancelledAt = undefined;
            order.cancelReason = '';
          }
          order.statusHistory.push({
            status: 'confirmed',
            note: isLatePostExpiryCapture
              ? `Late payment captured (${gatewayPaymentId}) after expiry; fresh stock secured and order confirmed.`
              : `Payment captured (${gatewayPaymentId}); order confirmed.`,
            updatedAt: now,
            updatedBy: actorUserId || order.user,
          });
        }

        await payment.save({ session });

        // Fault-injection point for automated Stage 4 transaction rollback tests (NODE_ENV=test only)
        await invokeTestFaultHook('capture_after_payment_save', { payment, order, session });

        await order.save({ session });

        if (webhookEventDocId) {
          await WebhookEvent.findByIdAndUpdate(
            webhookEventDocId,
            { $set: { status: 'processed', processedAt: now } },
            { session }
          );
        }

        const hydratedOrder = await Order.findById(order._id)
          .populate('user', 'name email phone')
          .populate('payment')
          .session(session);

        return { alreadyProcessed: false, lateCaptureOutOfStock: false, payment, order: hydratedOrder };
      },
      { models: [Product, Coupon, Payment, Order, Cart, WebhookEvent] }
    );
  } catch (err) {
    if (err?.code === 'LATE_CAPTURE_OUT_OF_STOCK') {
      return recordLateCaptureOutOfStockTransactional({
        paymentId,
        gatewayPaymentId,
        method,
        maskedReference,
        source,
        actorUserId,
        webhookEventDocId,
        reason: err.message,
      });
    }
    throw err;
  }

  if (!result.alreadyProcessed && !result.mismatch && !result.lateCaptureOutOfStock && result.order?.user) {
    sendOrderConfirmationEmail(result.order.user, result.order, result.payment).catch(() => {});
  }

  return result;
};

/**
 * Transitions an uncaptured payment attempt to `failed` safely inside a transaction.
 * - NEVER overwrites a payment that has already been captured/refunded (guards against late failure events).
 * - Preserves customer cart and inventory.
 */
export const markPaymentFailedTransactional = async ({
  paymentId,
  gatewayPaymentId = '',
  failureReason = 'Payment failed at gateway.',
  source = 'webhook',
  actorUserId = null,
  webhookEventDocId = null,
}) =>
  runInTransaction(
    async (session) => {
      const now = new Date();
      const payment = await Payment.findById(paymentId).session(session);
      if (!payment) {
        throw new AppError('Payment record not found.', 404);
      }

      // Late failure event MUST NOT overwrite verified capture or post-capture refund states
      if (isPostCapturePaymentStatus(payment.status)) {
        payment.statusHistory.push({
          status: payment.status,
          note: `Ignored late failure notification via ${source} because payment is already ${payment.status}.`,
          source,
          updatedAt: now,
          updatedBy: actorUserId || undefined,
        });
        await payment.save({ session });
        if (webhookEventDocId) {
          await WebhookEvent.findByIdAndUpdate(
            webhookEventDocId,
            { $set: { status: 'processed', processedAt: now } },
            { session }
          );
        }
        return { ignoredLateFailure: true, payment };
      }

      if (payment.status === 'failed' || payment.status === 'cancelled') {
        if (webhookEventDocId) {
          await WebhookEvent.findByIdAndUpdate(
            webhookEventDocId,
            { $set: { status: 'processed', processedAt: now } },
            { session }
          );
        }
        return { alreadyFailed: true, payment };
      }

      assertValidPaymentTransition(payment.status, 'failed');

      payment.status = 'failed';
      if (gatewayPaymentId && !payment.gatewayPaymentId) {
        payment.gatewayPaymentId = gatewayPaymentId;
      }
      payment.failureReason = String(failureReason || 'Payment failed at gateway.').slice(0, 300);
      payment.statusHistory.push({
        status: 'failed',
        note: payment.failureReason,
        source,
        updatedAt: now,
        updatedBy: actorUserId || undefined,
      });
      await payment.save({ session });

      if (payment.order) {
        const order = await Order.findById(payment.order).session(session);
        if (order && order.paymentStatus !== 'paid' && order.orderStatus === 'pending') {
          order.paymentStatus = 'failed';
          await order.save({ session });

          // Atomically release active reservation EXACTLY ONCE on payment failure
          if (order.inventoryReservation?.status === 'reserved') {
            const releasedOrder = await Order.findOneAndUpdate(
              { _id: order._id, 'inventoryReservation.status': 'reserved' },
              {
                $set: {
                  'inventoryReservation.status': 'released',
                  'inventoryReservation.releasedAt': now,
                  'inventoryReservation.releaseReason': 'Payment failed at gateway',
                },
              },
              { new: true, session }
            );
            if (releasedOrder) {
              await releaseReservationInTransaction(releasedOrder.items, session);
            }
          }
        }
      }

      if (webhookEventDocId) {
        await WebhookEvent.findByIdAndUpdate(
          webhookEventDocId,
          { $set: { status: 'processed', processedAt: now } },
          { session }
        );
      }

      return { ignoredLateFailure: false, payment };
    },
    { models: [Payment, Order, Product, WebhookEvent] }
  );

/**
 * Verifies Razorpay checkout callback signature + fetches authoritative payment details from gateway,
 * then captures payment and confirms order atomically.
 */
export const verifyGatewayPaymentCallback = async ({
  user,
  orderId,
  gatewayOrderId,
  gatewayPaymentId,
  gatewaySignature,
}) => {
  const order = await Order.findById(orderId);
  if (!order) {
    throw new AppError('Order not found.', 404);
  }
  if (order.user.toString() !== user._id.toString()) {
    throw new AppError('You are not authorized to verify payment for this order.', 403);
  }

  const payment = await Payment.findOne({
    order: order._id,
    gatewayOrderId: String(gatewayOrderId || '').trim(),
  });

  if (!payment) {
    throw new AppError(
      'Payment verification failed: gateway order does not match this local order.',
      400
    );
  }
  if (payment.user.toString() !== user._id.toString()) {
    throw new AppError('Payment record does not belong to the authenticated user.', 403);
  }
  if (payment.isDemo) {
    throw new AppError('Demo payments cannot satisfy real gateway payment verification.', 400);
  }

  // Constant-time HMAC-SHA256 signature verification (never logs signature or secret)
  const provider = getPaymentProvider(payment.provider);
  const sigCheck = provider.verifyPayment({
    gatewayOrderId,
    gatewayPaymentId,
    gatewaySignature,
  });

  if (!sigCheck.valid) {
    throw new AppError('Payment signature verification failed.', 400);
  }

  // Idempotent shortcut if already captured with this exact payment ID
  if (isCapturedPaymentStatus(payment.status) && payment.gatewayPaymentId === gatewayPaymentId) {
    const hydratedOrder = await Order.findById(order._id).populate('payment');
    return {
      alreadyVerified: true,
      order: hydratedOrder,
      payment,
    };
  }

  // Authoritative server-to-server gateway verification (confirms amount, currency, order binding, and status)
  const fetched = await provider.fetchPayment(gatewayPaymentId);

  if (fetched.gatewayOrderId && fetched.gatewayOrderId !== payment.gatewayOrderId) {
    throw new AppError('Gateway payment belongs to a different gateway order.', 400);
  }

  if (fetched.status === 'failed') {
    await markPaymentFailedTransactional({
      paymentId: payment._id,
      gatewayPaymentId,
      failureReason: fetched.errorDescription || 'Payment failed at gateway.',
      source: 'signature',
      actorUserId: user._id,
    });
    throw new AppError('Payment was reported as failed by the payment gateway.', 400);
  }

  if (!fetched.captured && fetched.status !== 'authorized') {
    throw new AppError(
      `Payment is currently in "${fetched.status}" state and cannot be confirmed yet.`,
      409
    );
  }

  const captureResult = await capturePaymentTransactional({
    paymentId: payment._id,
    expectedOrderId: order._id,
    gatewayPaymentId,
    amountPaise: fetched.amountPaise,
    currency: fetched.currency,
    method: fetched.method,
    maskedReference: fetched.maskedReference,
    source: 'signature',
    actorUserId: user._id,
    strictMismatchReject: true,
  });

  return {
    alreadyVerified: Boolean(captureResult.alreadyProcessed),
    lateCaptureOutOfStock: Boolean(captureResult.lateCaptureOutOfStock),
    order: captureResult.order,
    payment: captureResult.payment,
  };
};

/**
 * Applies a gateway refund status update (`pending` / `processed` / `failed`) to Payment & Order
 * inside an active transaction session, preserving append-only refund history.
 */
const applyRefundUpdateInSession = async ({
  payment,
  order,
  refundEntry,
  source,
  actorUserId = null,
  session,
}) => {
  const now = new Date();
  const idx = payment.refunds.findIndex(
    (r) =>
      (refundEntry.gatewayRefundId && r.gatewayRefundId === refundEntry.gatewayRefundId) ||
      (refundEntry.idempotencyKey && r.idempotencyKey === refundEntry.idempotencyKey)
  );

  if (idx >= 0) {
    const existing = payment.refunds[idx];
    // Never downgrade an already-processed refund back to pending or failed
    if (existing.status !== 'processed') {
      existing.status = refundEntry.status;
      if (refundEntry.gatewayRefundId) existing.gatewayRefundId = refundEntry.gatewayRefundId;
      if (refundEntry.status === 'processed') existing.processedAt = refundEntry.processedAt || now;
      if (refundEntry.failureReason) existing.failureReason = refundEntry.failureReason;
    }
  } else {
    payment.refunds.push({
      gatewayRefundId: refundEntry.gatewayRefundId || '',
      idempotencyKey: refundEntry.idempotencyKey || '',
      amount: fromPaise(refundEntry.amountPaise),
      amountPaise: refundEntry.amountPaise,
      currency: refundEntry.currency || payment.currency || 'INR',
      status: refundEntry.status,
      reason: refundEntry.reason || '',
      speed: refundEntry.speed || 'normal',
      initiatedBy: actorUserId || undefined,
      initiatedAt: refundEntry.initiatedAt || now,
      processedAt: refundEntry.status === 'processed' ? refundEntry.processedAt || now : null,
      failureReason: refundEntry.failureReason || '',
    });
  }

  const capturedPaise = payment.amountPaise || toPaise(payment.amount);
  const verifiedRefundedPaise = payment.refunds
    .filter((r) => r.status === 'processed')
    .reduce((sum, r) => sum + Number(r.amountPaise || 0), 0);
  const hasPendingRefund = payment.refunds.some((r) => r.status === 'pending');

  const nextPaymentStatus = deriveStatusFromRefundTotals({
    capturedAmountPaise: capturedPaise,
    verifiedRefundedPaise,
    hasPendingRefund,
    fallbackCapturedStatus: 'captured',
  });

  if (nextPaymentStatus !== payment.status) {
    assertValidPaymentTransition(payment.status, nextPaymentStatus);
    payment.status = nextPaymentStatus;
  }

  payment.refundedAmountPaise = verifiedRefundedPaise;
  payment.refundedAmount = fromPaise(verifiedRefundedPaise);

  const nextOrderPaymentStatus = mapPaymentStatusToOrderPaymentStatus(nextPaymentStatus);
  const latestRef = refundEntry.gatewayRefundId || payment.refund?.reference || '';

  const refundSummaryStatus =
    nextPaymentStatus === 'refunded'
      ? 'verified_refunded'
      : nextPaymentStatus === 'partially_refunded'
        ? 'partially_refunded'
        : hasPendingRefund
          ? 'pending_verification'
          : refundEntry.status === 'failed' && verifiedRefundedPaise === 0
            ? 'failed'
            : 'none';

  payment.refund = {
    status: refundSummaryStatus,
    amount: payment.refundedAmount || fromPaise(refundEntry.amountPaise),
    reason: refundEntry.reason || payment.refund?.reason || '',
    reference: latestRef,
    verified: verifiedRefundedPaise > 0 && !hasPendingRefund,
    requestedAt: payment.refund?.requestedAt || now,
    verifiedAt: verifiedRefundedPaise > 0 ? now : payment.refund?.verifiedAt,
    verifiedBy: actorUserId || payment.refund?.verifiedBy,
  };

  payment.statusHistory.push({
    status: nextPaymentStatus,
    note: `Refund ${latestRef || 'attempt'} ${refundEntry.status} (${payment.currency} ${fromPaise(
      refundEntry.amountPaise
    )}) via ${source}.`,
    source,
    updatedAt: now,
    updatedBy: actorUserId || undefined,
  });

  await payment.save({ session });

  if (order) {
    order.paymentStatus = nextOrderPaymentStatus;
    order.refund = {
      status: refundSummaryStatus,
      amount: payment.refundedAmount || fromPaise(refundEntry.amountPaise),
      reason: refundEntry.reason || order.refund?.reason || '',
      reference: latestRef,
      verified: verifiedRefundedPaise > 0 && !hasPendingRefund,
      requestedAt: order.refund?.requestedAt || now,
      requestedBy: actorUserId || order.refund?.requestedBy,
      verifiedAt: verifiedRefundedPaise > 0 ? now : order.refund?.verifiedAt,
      verifiedBy: actorUserId || order.refund?.verifiedBy,
    };
    order.statusHistory.push({
      status: order.orderStatus,
      note: `Refund ${latestRef || 'attempt'} ${refundEntry.status} (${payment.currency} ${fromPaise(
        refundEntry.amountPaise
      )}). Payment status: ${nextOrderPaymentStatus}.`,
      updatedAt: now,
      updatedBy: actorUserId || undefined,
    });
    await order.save({ session });
  }
};

/**
 * Authenticated, idempotent, raw-body verified Razorpay webhook processor.
 */
export const processRazorpayWebhook = async ({ rawBody, signature, eventIdHeader = '' }) => {
  const provider = getPaymentProvider('razorpay');
  const sigCheck = provider.verifyWebhook({ rawBody, signature });
  if (!sigCheck.valid) {
    throw new AppError('Invalid webhook signature.', 401);
  }

  let payload;
  try {
    const text = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody || '');
    payload = JSON.parse(text);
  } catch {
    throw new AppError('Malformed webhook JSON payload.', 400);
  }

  const eventType = String(payload?.event || '').trim();
  if (!eventType) {
    throw new AppError('Webhook payload missing event type.', 400);
  }

  const eventId =
    String(eventIdHeader || '').trim() ||
    crypto
      .createHash('sha256')
      .update(Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody || ''), 'utf8'))
      .digest('hex');

  const paymentEntity = payload?.payload?.payment?.entity || null;
  const orderEntity = payload?.payload?.order?.entity || null;
  const refundEntity = payload?.payload?.refund?.entity || null;

  const gatewayOrderId = String(paymentEntity?.order_id || orderEntity?.id || '').trim();
  const gatewayPaymentId = String(paymentEntity?.id || refundEntity?.payment_id || '').trim();
  const gatewayRefundId = String(refundEntity?.id || '').trim();

  // Claim unique WebhookEvent record (idempotently skips processed/ignored; retries previously failed)
  let eventDoc = null;
  try {
    eventDoc = await WebhookEvent.create({
      provider: 'razorpay',
      eventId,
      eventType,
      gatewayOrderId,
      gatewayPaymentId,
      gatewayRefundId,
      status: 'processing',
      attempts: 1,
      payloadSummary: {
        eventType,
        gatewayOrderId,
        gatewayPaymentId,
        gatewayRefundId,
        amountPaise: Number(paymentEntity?.amount || refundEntity?.amount || orderEntity?.amount || 0),
        currency: String(paymentEntity?.currency || refundEntity?.currency || orderEntity?.currency || 'INR'),
        status: String(paymentEntity?.status || refundEntity?.status || orderEntity?.status || ''),
      },
    });
  } catch (err) {
    if (err?.code !== 11000) throw err;

    const existing = await WebhookEvent.findOne({ provider: 'razorpay', eventId });
    if (!existing) {
      throw new AppError('Webhook event state conflict. Please retry.', 503);
    }

    if (existing.status === 'processed' || existing.status === 'ignored') {
      return {
        statusCode: 200,
        body: { success: true, duplicate: true, eventId, status: existing.status },
      };
    }

    const isStaleLock =
      existing.status === 'processing' &&
      Date.now() - new Date(existing.updatedAt).getTime() > STALE_WEBHOOK_LOCK_MS;

    if (existing.status === 'failed' || isStaleLock) {
      eventDoc = await WebhookEvent.findOneAndUpdate(
        { _id: existing._id, status: existing.status },
        { $set: { status: 'processing', lastError: '' }, $inc: { attempts: 1 } },
        { new: true }
      );
      if (!eventDoc) {
        return {
          statusCode: 409,
          body: { success: false, message: 'Webhook event is currently being processed.' },
        };
      }
    } else {
      return {
        statusCode: 409,
        body: { success: false, message: 'Webhook event is already in progress.' },
      };
    }
  }

  try {
    // Unknown / unhandled event types are recorded safely as `ignored` and acknowledged with 200
    const HANDLED_EVENTS = new Set([
      'payment.authorized',
      'payment.captured',
      'payment.failed',
      'order.paid',
      'refund.created',
      'refund.processed',
      'refund.failed',
    ]);

    if (!HANDLED_EVENTS.has(eventType)) {
      await WebhookEvent.findByIdAndUpdate(eventDoc._id, {
        $set: { status: 'ignored', processedAt: new Date() },
      });
      return {
        statusCode: 200,
        body: { success: true, ignored: true, eventId, eventType },
      };
    }

    // Locate local Payment document by gatewayOrderId or gatewayPaymentId
    const lookupOr = [];
    if (gatewayOrderId) lookupOr.push({ gatewayOrderId });
    if (gatewayPaymentId) lookupOr.push({ gatewayPaymentId });

    const localPayment =
      lookupOr.length > 0
        ? await Payment.findOne({ provider: 'razorpay', isDemo: false, $or: lookupOr })
        : null;

    if (!localPayment) {
      await WebhookEvent.findByIdAndUpdate(eventDoc._id, {
        $set: { status: 'ignored', processedAt: new Date(), lastError: 'No matching local payment found.' },
      });
      return {
        statusCode: 200,
        body: { success: true, ignored: true, reason: 'payment_not_found', eventId },
      };
    }

    if (eventType === 'payment.authorized') {
      await runInTransaction(
        async (session) => {
          const now = new Date();
          const payment = await Payment.findById(localPayment._id).session(session);
          // Out-of-order protection: if already captured/refunded/failed, ignore stale authorized event safely
          if (
            isPostCapturePaymentStatus(payment.status) ||
            payment.status === 'failed' ||
            payment.status === 'cancelled'
          ) {
            payment.statusHistory.push({
              status: payment.status,
              note: `Ignored out-of-order payment.authorized webhook (current status: ${payment.status}).`,
              source: 'webhook',
              updatedAt: now,
            });
            await payment.save({ session });
          } else if (payment.status !== 'authorized') {
            assertValidPaymentTransition(payment.status, 'authorized');
            payment.status = 'authorized';
            if (gatewayPaymentId) payment.gatewayPaymentId = gatewayPaymentId;
            payment.statusHistory.push({
              status: 'authorized',
              note: `Payment authorized via webhook (${gatewayPaymentId}).`,
              source: 'webhook',
              updatedAt: now,
            });
            await payment.save({ session });
          }
          await WebhookEvent.findByIdAndUpdate(
            eventDoc._id,
            { $set: { status: 'processed', processedAt: now } },
            { session }
          );
        },
        { models: [Payment, WebhookEvent] }
      );
    } else if (eventType === 'payment.captured' || eventType === 'order.paid') {
      const normalized = paymentEntity
        ? provider._normalizePaymentEntity(paymentEntity)
        : {
            gatewayPaymentId,
            amountPaise: Number(orderEntity?.amount_paid || orderEntity?.amount || 0),
            currency: String(orderEntity?.currency || 'INR').toUpperCase(),
            method: null,
            maskedReference: '',
          };

      await capturePaymentTransactional({
        paymentId: localPayment._id,
        gatewayPaymentId: normalized.gatewayPaymentId || gatewayPaymentId,
        amountPaise: normalized.amountPaise,
        currency: normalized.currency,
        method: normalized.method,
        maskedReference: normalized.maskedReference,
        source: 'webhook',
        webhookEventDocId: eventDoc._id,
        strictMismatchReject: false,
      });
    } else if (eventType === 'payment.failed') {
      await markPaymentFailedTransactional({
        paymentId: localPayment._id,
        gatewayPaymentId,
        failureReason:
          paymentEntity?.error_description ||
          paymentEntity?.error_reason ||
          'Payment failed (webhook notification).',
        source: 'webhook',
        webhookEventDocId: eventDoc._id,
      });
    } else if (
      eventType === 'refund.created' ||
      eventType === 'refund.processed' ||
      eventType === 'refund.failed'
    ) {
      const normalizedRefund = provider._normalizeRefundEntity(refundEntity || {});
      const desiredStatus =
        eventType === 'refund.processed'
          ? 'processed'
          : eventType === 'refund.failed'
            ? 'failed'
            : 'pending';

      await runInTransaction(
        async (session) => {
          const payment = await Payment.findById(localPayment._id).session(session);
          const order = payment.order ? await Order.findById(payment.order).session(session) : null;

          await applyRefundUpdateInSession({
            payment,
            order,
            refundEntry: {
              gatewayRefundId: normalizedRefund.gatewayRefundId || gatewayRefundId,
              amountPaise: normalizedRefund.amountPaise,
              currency: normalizedRefund.currency,
              status: desiredStatus,
              reason: refundEntity?.notes?.reason || '',
              speed: normalizedRefund.speedProcessed,
              failureReason: desiredStatus === 'failed' ? 'Refund failed at payment gateway.' : '',
            },
            source: 'webhook',
            session,
          });

          await invokeTestFaultHook('webhook_refund_before_ack', { payment, order, session });

          await WebhookEvent.findByIdAndUpdate(
            eventDoc._id,
            { $set: { status: 'processed', processedAt: new Date() } },
            { session }
          );
        },
        { models: [Payment, Order, WebhookEvent] }
      );
    }

    return {
      statusCode: 200,
      body: { success: true, duplicate: false, eventId, eventType },
    };
  } catch (err) {
    // Critical persistence failed — mark event failed and return error so gateway retries (never falsely acknowledge!)
    await WebhookEvent.findByIdAndUpdate(eventDoc._id, {
      $set: {
        status: 'failed',
        lastError: String(err?.message || 'Webhook processing error').slice(0, 480),
      },
    }).catch(() => {});
    throw err;
  }
};

/**
 * Admin-only idempotent refund initiation via the gateway Refunds API.
 * - Supports full and partial refunds.
 * - Never marks refunded before gateway confirms `processed` (keeps `refund_pending` when gateway returns `pending`).
 * - Never automatically restocks shipped/delivered inventory.
 */
export const initiateAdminRefund = async ({
  adminUser,
  paymentId,
  amount,
  reason = '',
  speed = 'normal',
  explicitKey = '',
}) => {
  const payment = await Payment.findById(paymentId);
  if (!payment) {
    throw new AppError('Payment record not found.', 404);
  }
  if (payment.isDemo) {
    throw new AppError('Demo payments cannot be refunded through the real payment gateway.', 400);
  }
  if (payment.provider === 'cod') {
    throw new AppError('Cash on Delivery payments cannot be refunded via Razorpay API.', 400);
  }
  if (!payment.gatewayPaymentId) {
    throw new AppError('Cannot initiate refund: payment has no verified gateway payment ID.', 400);
  }
  if (!isPostCapturePaymentStatus(payment.status) || payment.status === 'refunded') {
    throw new AppError(
      `Payment in "${payment.status}" state is not eligible for a gateway refund.`,
      400
    );
  }

  const capturedPaise = payment.amountPaise || toPaise(payment.amount);
  const alreadyProcessedPaise = payment.refunds
    .filter((r) => r.status === 'processed')
    .reduce((sum, r) => sum + Number(r.amountPaise || 0), 0);
  const alreadyPendingPaise = payment.refunds
    .filter((r) => r.status === 'pending')
    .reduce((sum, r) => sum + Number(r.amountPaise || 0), 0);
  const remainingRefundablePaise = capturedPaise - alreadyProcessedPaise - alreadyPendingPaise;

  if (remainingRefundablePaise <= 0) {
    throw new AppError('No refundable balance remaining on this payment.', 400);
  }

  const requestedPaise =
    amount !== undefined && amount !== null && amount !== ''
      ? toPaise(amount)
      : remainingRefundablePaise;

  if (!Number.isInteger(requestedPaise) || requestedPaise < 100) {
    throw new AppError('Refund amount must be at least ₹1.00.', 400);
  }
  if (requestedPaise > remainingRefundablePaise) {
    throw new AppError(
      `Refund amount (${payment.currency} ${fromPaise(requestedPaise)}) exceeds remaining refundable captured balance (${payment.currency} ${fromPaise(remainingRefundablePaise)}).`,
      400
    );
  }

  const cleanReason = String(reason || 'Admin initiated refund').trim().slice(0, 250);
  const cleanSpeed = speed === 'optimum' ? 'optimum' : 'normal';

  const requestHash = crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        paymentId: payment._id.toString(),
        requestedPaise,
        speed: cleanSpeed,
      })
    )
    .digest('hex');

  const effectiveKey = explicitKey || `rfnd:${payment._id.toString()}:${requestedPaise}`;
  const claim = await claimOrReplayScopedIdempotency({
    userId: adminUser._id,
    scope: 'refund',
    key: effectiveKey,
    requestHash,
    ttlMs: EXPLICIT_IDEMPOTENCY_TTL_MS,
    isExplicitKey: Boolean(explicitKey),
  });

  if (claim.replay) {
    return { replay: true, statusCode: claim.statusCode || 200, body: claim.responseBody };
  }

  const idempotencyRecord = claim.record;

  try {
    const provider = getPaymentProvider(payment.provider);
    let gatewayRefund = null;
    let gatewayFailureMsg = '';

    try {
      gatewayRefund = await provider.createRefund({
        gatewayPaymentId: payment.gatewayPaymentId,
        amountPaise: requestedPaise,
        speed: cleanSpeed,
        receipt: `rfnd_${payment.transactionId}_${payment.refunds.length + 1}`.slice(0, 40),
        notes: {
          orderId: payment.order ? payment.order.toString() : '',
          reason: cleanReason,
          adminId: adminUser._id.toString(),
        },
      });
    } catch (gwErr) {
      gatewayFailureMsg = gwErr.message || 'Gateway refund request failed.';
    }

    // Gateway API returned an error or failed status — record failed attempt accurately without marking refunded
    if (!gatewayRefund || gatewayRefund.status === 'failed') {
      const failedResult = await runInTransaction(
        async (session) => {
          const freshPayment = await Payment.findById(payment._id).session(session);
          const freshOrder = freshPayment.order
            ? await Order.findById(freshPayment.order).session(session)
            : null;

          await applyRefundUpdateInSession({
            payment: freshPayment,
            order: freshOrder,
            refundEntry: {
              gatewayRefundId: gatewayRefund?.gatewayRefundId || '',
              idempotencyKey: effectiveKey,
              amountPaise: requestedPaise,
              currency: freshPayment.currency,
              status: 'failed',
              reason: cleanReason,
              speed: cleanSpeed,
              failureReason: gatewayFailureMsg || 'Refund failed at payment gateway.',
            },
            source: 'admin',
            actorUserId: adminUser._id,
            session,
          });

          const body = {
            success: false,
            message: gatewayFailureMsg || 'Gateway refund failed.',
            payment: freshPayment.toObject(),
            order: freshOrder ? freshOrder.toObject() : null,
          };

          await IdempotencyKey.findByIdAndUpdate(
            idempotencyRecord._id,
            { $set: { status: 'failed', statusCode: 502, responseBody: body } },
            { session }
          );

          return body;
        },
        { models: [Payment, Order, IdempotencyKey] }
      );

      return { replay: false, statusCode: 502, body: failedResult };
    }

    // Persist pending or immediately processed refund atomically
    const persisted = await runInTransaction(
      async (session) => {
        const freshPayment = await Payment.findById(payment._id).session(session);
        const freshOrder = freshPayment.order
          ? await Order.findById(freshPayment.order).session(session)
          : null;

        await applyRefundUpdateInSession({
          payment: freshPayment,
          order: freshOrder,
          refundEntry: {
            gatewayRefundId: gatewayRefund.gatewayRefundId,
            idempotencyKey: effectiveKey,
            amountPaise: gatewayRefund.amountPaise || requestedPaise,
            currency: gatewayRefund.currency || freshPayment.currency,
            status: gatewayRefund.status, // 'pending' stays refund_pending; 'processed' updates to partially_refunded/refunded
            reason: cleanReason,
            speed: gatewayRefund.speedProcessed || cleanSpeed,
          },
          source: 'admin',
          actorUserId: adminUser._id,
          session,
        });

        const body = {
          success: true,
          message:
            gatewayRefund.status === 'processed'
              ? `Refund ${gatewayRefund.gatewayRefundId} confirmed by gateway.`
              : `Refund ${gatewayRefund.gatewayRefundId} initiated and awaiting gateway confirmation (refund_pending).`,
          refund: gatewayRefund,
          payment: freshPayment.toObject(),
          order: freshOrder ? freshOrder.toObject() : null,
        };

        await IdempotencyKey.findByIdAndUpdate(
          idempotencyRecord._id,
          {
            $set: {
              status: 'completed',
              statusCode: 200,
              order: freshOrder ? freshOrder._id : null,
              payment: freshPayment._id,
              responseBody: body,
            },
          },
          { session }
        );

        return body;
      },
      { models: [Payment, Order, IdempotencyKey] }
    );

    return { replay: false, statusCode: 200, body: persisted };
  } catch (err) {
    await IdempotencyKey.deleteOne({ _id: idempotencyRecord._id, status: 'in_progress' }).catch(
      () => {}
    );
    throw err;
  }
};

/**
 * Authoritative backend payment status lookup & recovery for customers/admins.
 * - Never trusts client-supplied status.
 * - When a real gateway payment is still pending/created/authorized (e.g. lost callback or closed tab),
 *   fetches authoritative status from the gateway and reconciles verified captures atomically.
 */
export const reconcilePaymentCore = async ({ payment, actorUserId = null, isAdmin = false }) => {
  const now = new Date();
  if (!payment || payment.isDemo || payment.provider === 'cod') {
    return { reconciled: false, payment };
  }

  const cfg = getPaymentConfig();
  if (!cfg.gatewayConfigured) {
    return { reconciled: false, payment, note: 'Gateway credentials not configured for live fetch.' };
  }

  const provider = getPaymentProvider(payment.provider);

  // Case 1: Uncaptured payment attempt — query gateway order payments to recover lost callbacks / delayed webhooks
  if (ACTIVE_GATEWAY_ATTEMPT_STATUSES.includes(payment.status) && payment.gatewayOrderId) {
    const gatewayAttempts = await provider.fetchOrderPayments(payment.gatewayOrderId);
    const capturedList = gatewayAttempts.filter((a) => a.captured || a.status === 'captured');

    if (capturedList.length > 1) {
      // Ambiguous multiple captures on one gateway order — flag manual review, NEVER auto-refund
      payment.reconciliation = {
        status: 'manual_review',
        lastCheckedAt: now,
        lastCheckedBy: actorUserId || null,
        note: 'Multiple captured gateway payments detected for a single gateway order.',
        discrepancy: capturedList.map((c) => c.gatewayPaymentId).join(', '),
      };
      await payment.save();
      if (payment.order) {
        await Order.findByIdAndUpdate(payment.order, {
          $set: {
            needsManualReview: true,
            manualReviewReason: payment.reconciliation.note,
          },
        });
      }
      return { reconciled: false, manualReview: true, payment };
    }

    if (capturedList.length === 1) {
      const cap = capturedList[0];
      const capRes = await capturePaymentTransactional({
        paymentId: payment._id,
        gatewayPaymentId: cap.gatewayPaymentId,
        amountPaise: cap.amountPaise,
        currency: cap.currency,
        method: cap.method,
        maskedReference: cap.maskedReference,
        source: 'reconciliation',
        actorUserId,
        strictMismatchReject: false,
      });
      return {
        reconciled: !capRes.mismatch,
        manualReview: Boolean(capRes.mismatch),
        payment: capRes.payment,
        order: capRes.order,
      };
    }

    // If no capture yet, record reconciliation check timestamp without cancelling uncertain payments
    payment.reconciliation = {
      status: 'matched',
      lastCheckedAt: now,
      lastCheckedBy: actorUserId || null,
      note:
        gatewayAttempts.length === 0
          ? 'No completed payment recorded at gateway yet.'
          : `Latest gateway attempt status: ${gatewayAttempts[0].status}.`,
      discrepancy: '',
    };
    await payment.save();
    return { reconciled: false, payment };
  }

  // Case 2: Pending refund reconciliation (checks each pending refund against Razorpay fetchRefund)
  const pendingRefunds = (payment.refunds || []).filter(
    (r) => r.status === 'pending' && r.gatewayRefundId
  );

  if (pendingRefunds.length > 0 && isAdmin) {
    let anyChanged = false;
    for (const pending of pendingRefunds) {
      const remote = await provider.fetchRefund(pending.gatewayRefundId);
      if (remote.status === 'processed' || remote.status === 'failed') {
        anyChanged = true;
        await runInTransaction(
          async (session) => {
            const freshPayment = await Payment.findById(payment._id).session(session);
            const freshOrder = freshPayment.order
              ? await Order.findById(freshPayment.order).session(session)
              : null;

            await applyRefundUpdateInSession({
              payment: freshPayment,
              order: freshOrder,
              refundEntry: {
                gatewayRefundId: remote.gatewayRefundId,
                amountPaise: remote.amountPaise || pending.amountPaise,
                currency: remote.currency || freshPayment.currency,
                status: remote.status,
                reason: pending.reason,
                failureReason: remote.status === 'failed' ? 'Refund failed at gateway (reconciled).' : '',
              },
              source: 'reconciliation',
              actorUserId,
              session,
            });

            freshPayment.reconciliation = {
              status: 'reconciled',
              lastCheckedAt: new Date(),
              lastCheckedBy: actorUserId || null,
              note: `Reconciled refund ${remote.gatewayRefundId} -> ${remote.status}.`,
              discrepancy: '',
            };
            await freshPayment.save({ session });
          },
          { models: [Payment, Order] }
        );
      }
    }

    const updatedPayment = await Payment.findById(payment._id);
    if (!anyChanged && updatedPayment) {
      updatedPayment.reconciliation = {
        status: 'matched',
        lastCheckedAt: now,
        lastCheckedBy: actorUserId || null,
        note: 'Pending refund is still processing at gateway.',
        discrepancy: '',
      };
      await updatedPayment.save();
    }
    return { reconciled: anyChanged, payment: updatedPayment };
  }

  // Case 3: Already terminal or captured — verify alignment if admin requested reconciliation
  if (isAdmin && payment.gatewayPaymentId) {
    const remote = await provider.fetchPayment(payment.gatewayPaymentId);
    const expectedPaise = payment.amountPaise || toPaise(payment.amount);
    const amountMismatch = remote.amountPaise !== expectedPaise;

    payment.reconciliation = {
      status: amountMismatch ? 'manual_review' : 'matched',
      lastCheckedAt: now,
      lastCheckedBy: actorUserId || null,
      note: amountMismatch
        ? 'Gateway amount disagrees with local ledger.'
        : `Verified aligned with gateway (${remote.status}).`,
      discrepancy: amountMismatch
        ? `Local=${expectedPaise} paise, Gateway=${remote.amountPaise} paise`
        : '',
    };
    await payment.save();
    return { reconciled: false, manualReview: amountMismatch, payment };
  }

  return { reconciled: false, payment };
};

export const getAuthoritativeOrderPaymentStatus = async ({
  user,
  orderId,
  refreshFromGateway = true,
}) => {
  const order = await Order.findById(orderId).populate('payment');
  if (!order) {
    throw new AppError('Order not found.', 404);
  }
  if (user.role !== 'admin' && order.user.toString() !== user._id.toString()) {
    throw new AppError('You are not authorized to inspect this order payment status.', 403);
  }

  let latestPayment = order.payment
    ? await Payment.findById(order.payment._id || order.payment)
    : await Payment.findOne({ order: order._id }).sort({ createdAt: -1 });

  let recovered = false;
  if (
    refreshFromGateway &&
    latestPayment &&
    !latestPayment.isDemo &&
    ACTIVE_GATEWAY_ATTEMPT_STATUSES.includes(latestPayment.status)
  ) {
    try {
      const rec = await reconcilePaymentCore({
        payment: latestPayment,
        actorUserId: user._id,
        isAdmin: user.role === 'admin',
      });
      recovered = Boolean(rec.reconciled);
      latestPayment = rec.payment || latestPayment;
    } catch {
      // If gateway is temporarily unreachable, still return authoritative local database state
    }
  }

  const freshOrder = await Order.findById(order._id).populate('payment');
  return {
    recovered,
    order: freshOrder,
    payment: latestPayment,
  };
};

export const reconcilePaymentAdmin = async ({ adminUser, paymentId }) => {
  const payment = await Payment.findById(paymentId);
  if (!payment) {
    throw new AppError('Payment record not found.', 404);
  }
  if (payment.isDemo) {
    throw new AppError('Demo payments cannot be reconciled against a live gateway.', 400);
  }

  const rec = await reconcilePaymentCore({
    payment,
    actorUserId: adminUser._id,
    isAdmin: true,
  });

  const freshOrder = payment.order ? await Order.findById(payment.order).populate('payment') : null;
  return {
    reconciled: Boolean(rec.reconciled),
    manualReview: Boolean(rec.manualReview),
    payment: rec.payment,
    order: freshOrder,
  };
};

/**
 * Reconciles a single expired reservation with the payment gateway BEFORE releasing stock.
 * - NEVER releases an uncertain payment reservation while gateway status is unverified or active:
 *   - Gateway reports `captured` -> converts reservation to completed sale instead of releasing.
 *   - Gateway reports `authorized` -> holds reservation until capture/settlement resolves.
 *   - Gateway unreachable -> holds reservation and flags `manual_review`.
 *   - Gateway confirms zero captured/authorized attempts (or no gateway order was ever created) ->
 *     atomically releases reservation EXACTLY ONCE (`status: 'reserved' -> 'expired'`).
 */
export const reconcileAndReleaseExpiredOrderReservation = async (
  orderId,
  { actorUserId = null, forceIgnoreExpiryCheck = false } = {}
) => {
  const now = new Date();
  const order = await Order.findById(orderId).populate('payment');
  if (!order) {
    return { orderId: String(orderId), action: 'not_found' };
  }
  if (order.orderStatus !== 'pending' || order.inventoryReservation?.status !== 'reserved') {
    return { orderId: order._id.toString(), action: 'not_reserved' };
  }
  if (
    !forceIgnoreExpiryCheck &&
    order.inventoryReservation.expiresAt &&
    new Date(order.inventoryReservation.expiresAt) > now
  ) {
    return { orderId: order._id.toString(), action: 'not_expired' };
  }

  const payment = order.payment
    ? await Payment.findById(order.payment._id || order.payment)
    : await Payment.findOne({ order: order._id, isDemo: false }).sort({ createdAt: -1 });

  // If a gateway payment order exists in an uncertain active state, reconcile with gateway FIRST
  if (
    payment &&
    !payment.isDemo &&
    payment.provider !== 'cod' &&
    payment.gatewayOrderId &&
    ACTIVE_GATEWAY_ATTEMPT_STATUSES.includes(payment.status)
  ) {
    const cfg = getPaymentConfig();
    if (!cfg.gatewayConfigured) {
      return {
        orderId: order._id.toString(),
        action: 'held_gateway_unconfigured',
        released: false,
      };
    }

    const provider = getPaymentProvider(payment.provider);
    let gatewayAttempts;
    try {
      gatewayAttempts = await provider.fetchOrderPayments(payment.gatewayOrderId);
    } catch (gwErr) {
      payment.reconciliation = {
        status: 'manual_review',
        lastCheckedAt: now,
        lastCheckedBy: actorUserId || null,
        note: 'Gateway unreachable during reservation expiry reconciliation; reservation held safely.',
        discrepancy: String(gwErr?.message || 'Gateway fetch error').slice(0, 240),
      };
      await payment.save();
      return {
        orderId: order._id.toString(),
        action: 'held_gateway_unreachable',
        released: false,
      };
    }

    const capturedAttempt = gatewayAttempts.find((a) => a.captured || a.status === 'captured');
    if (capturedAttempt) {
      await capturePaymentTransactional({
        paymentId: payment._id,
        gatewayPaymentId: capturedAttempt.gatewayPaymentId,
        amountPaise: capturedAttempt.amountPaise,
        currency: capturedAttempt.currency,
        method: capturedAttempt.method,
        maskedReference: capturedAttempt.maskedReference,
        source: 'reconciliation',
        actorUserId,
        strictMismatchReject: false,
      });
      return {
        orderId: order._id.toString(),
        action: 'recovered_captured',
        released: false,
      };
    }

    const authorizedAttempt = gatewayAttempts.find((a) => a.status === 'authorized');
    if (authorizedAttempt) {
      payment.status = 'authorized';
      payment.gatewayPaymentId = authorizedAttempt.gatewayPaymentId || payment.gatewayPaymentId;
      payment.reconciliation = {
        status: 'matched',
        lastCheckedAt: now,
        lastCheckedBy: actorUserId || null,
        note: 'Payment is authorized at gateway during expiry check; holding reservation.',
        discrepancy: '',
      };
      await payment.save();
      return {
        orderId: order._id.toString(),
        action: 'held_active_authorization',
        released: false,
      };
    }
  }

  // Gateway verified zero captured/authorized attempts (or customer abandoned before creating gateway order)
  const released = await runInTransaction(
    async (session) => {
      const ts = new Date();
      const claimedOrder = await Order.findOneAndUpdate(
        {
          _id: order._id,
          orderStatus: 'pending',
          'inventoryReservation.status': 'reserved',
          inventoryRestored: { $ne: true },
        },
        {
          $set: {
            orderStatus: 'cancelled',
            paymentStatus: 'cancelled',
            cancelledAt: ts,
            cancelReason: 'Inventory reservation expired after checkout inactivity.',
            inventoryRestored: true,
            'inventoryReservation.status': 'expired',
            'inventoryReservation.releasedAt': ts,
            'inventoryReservation.releaseReason': 'Reservation TTL expired after gateway reconciliation',
          },
          $push: {
            statusHistory: {
              status: 'cancelled',
              note: 'Unpaid order cancelled and inventory reservation released after expiry.',
              updatedAt: ts,
              updatedBy: actorUserId || order.user,
            },
          },
        },
        { new: true, session }
      );

      if (!claimedOrder) {
        return false;
      }

      await releaseReservationInTransaction(claimedOrder.items, session);

      if (payment && ACTIVE_GATEWAY_ATTEMPT_STATUSES.includes(payment.status)) {
        await Payment.findOneAndUpdate(
          { _id: payment._id, status: { $in: ACTIVE_GATEWAY_ATTEMPT_STATUSES } },
          {
            $set: {
              status: 'cancelled',
              'reconciliation.status': 'reconciled',
              'reconciliation.lastCheckedAt': ts,
              'reconciliation.note': 'Expired without gateway capture; reservation released.',
            },
            $push: {
              statusHistory: {
                status: 'cancelled',
                note: 'Payment attempt expired after gateway reconciliation confirmed no capture.',
                source: 'reconciliation',
                updatedAt: ts,
                updatedBy: actorUserId || undefined,
              },
            },
          },
          { session }
        );
      }

      return true;
    },
    { models: [Order, Payment, Product] }
  );

  return {
    orderId: order._id.toString(),
    action: released ? 'expired_and_released' : 'already_handled',
    released,
  };
};

/**
 * Sweeps expired pending online order reservations safely (reconciling each with gateway first).
 */
export const releaseExpiredReservations = async ({ limit = 50, actorUserId = null } = {}) => {
  const now = new Date();
  const expiredOrders = await Order.find({
    orderStatus: 'pending',
    'inventoryReservation.status': 'reserved',
    'inventoryReservation.expiresAt': { $lte: now },
  })
    .select('_id')
    .sort({ 'inventoryReservation.expiresAt': 1 })
    .limit(Math.min(200, Math.max(1, Number(limit) || 50)));

  const results = [];
  for (const ord of expiredOrders) {
    const outcome = await reconcileAndReleaseExpiredOrderReservation(ord._id, { actorUserId });
    results.push(outcome);
  }

  return {
    checked: expiredOrders.length,
    releasedCount: results.filter((r) => r.released).length,
    recoveredCount: results.filter((r) => r.action === 'recovered_captured').length,
    heldCount: results.filter((r) => String(r.action).startsWith('held_')).length,
    results,
  };
};

/**
 * Safety guard executed before cancelling an unpaid pending online order that has an active
 * gateway payment order. Prevents falsely cancelling/releasing stock if Razorpay already captured
 * or authorized funds moments earlier.
 */
export const ensureSafeForUnpaidOrderCancellation = async (orderId, actorUserId = null) => {
  const order = await Order.findById(orderId);
  if (!order || order.orderStatus !== 'pending' || order.paymentStatus === 'paid') {
    return { safe: true };
  }
  if (order.inventoryReservation?.status !== 'reserved') {
    return { safe: true };
  }

  const payment = order.payment
    ? await Payment.findById(order.payment)
    : await Payment.findOne({ order: order._id, isDemo: false }).sort({ createdAt: -1 });

  if (
    !payment ||
    payment.isDemo ||
    payment.provider === 'cod' ||
    !payment.gatewayOrderId ||
    !ACTIVE_GATEWAY_ATTEMPT_STATUSES.includes(payment.status)
  ) {
    return { safe: true };
  }

  const cfg = getPaymentConfig();
  if (!cfg.gatewayConfigured) {
    return { safe: true };
  }

  const provider = getPaymentProvider(payment.provider);
  let attempts;
  try {
    attempts = await provider.fetchOrderPayments(payment.gatewayOrderId);
  } catch {
    throw new AppError(
      'Unable to verify payment status with gateway right now. Cannot cancel an order with an uncertain payment without gateway confirmation.',
      503
    );
  }

  const captured = attempts.find((a) => a.captured || a.status === 'captured');
  if (captured) {
    await capturePaymentTransactional({
      paymentId: payment._id,
      gatewayPaymentId: captured.gatewayPaymentId,
      amountPaise: captured.amountPaise,
      currency: captured.currency,
      method: captured.method,
      maskedReference: captured.maskedReference,
      source: 'reconciliation',
      actorUserId,
      strictMismatchReject: false,
    });
    throw new AppError(
      'Payment for this order was already captured at the gateway and your order is now confirmed. Cancel the confirmed order to request a refund.',
      409
    );
  }

  const authorized = attempts.find((a) => a.status === 'authorized');
  if (authorized) {
    throw new AppError(
      'An authorized payment is currently in progress at the gateway. Wait for confirmation or reconcile before cancelling.',
      409
    );
  }

  return { safe: true };
};

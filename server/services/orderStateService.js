import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import Product from '../models/Product.js';
import AppError from '../utils/AppError.js';
import { runInTransaction } from '../utils/dbTransaction.js';
import {
  releaseReservationInTransaction,
  restoreInventoryInTransaction,
} from './inventoryService.js';

export const VALID_ORDER_STATUSES = Object.freeze([
  'pending',
  'confirmed',
  'processing',
  'shipped',
  'delivered',
  'cancelled',
]);

export const ALLOWED_ORDER_TRANSITIONS = Object.freeze({
  pending: ['confirmed', 'processing', 'cancelled'],
  confirmed: ['processing', 'shipped', 'cancelled'],
  processing: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: [], // Terminal state
  cancelled: [], // Terminal state
});

export const CUSTOMER_CANCELLABLE_STATUSES = Object.freeze(['pending', 'confirmed']);
export const ADMIN_CANCELLABLE_STATUSES = Object.freeze(['pending', 'confirmed', 'processing']);

export const getAllowedNextStatuses = (currentStatus) =>
  ALLOWED_ORDER_TRANSITIONS[currentStatus] || [];

export const assertValidOrderTransition = (currentStatus, nextStatus) => {
  if (!VALID_ORDER_STATUSES.includes(nextStatus)) {
    throw new AppError(`Invalid order status: "${nextStatus}".`, 400);
  }
  if (currentStatus === nextStatus) {
    return;
  }
  const allowed = ALLOWED_ORDER_TRANSITIONS[currentStatus] || [];
  if (!allowed.includes(nextStatus)) {
    const statusCode = currentStatus === 'cancelled' || currentStatus === 'delivered' ? 409 : 400;
    throw new AppError(
      `Invalid order status transition from "${currentStatus}" to "${nextStatus}". Allowed next states: ${
        allowed.length > 0 ? allowed.join(', ') : 'none (terminal state)'
      }.`,
      statusCode
    );
  }
};

/**
 * Atomically cancels an order, synchronizes Order & Payment statuses without fabricating
 * unverified refunds, preserves payment/order history, and restores inventory exactly once
 * inside a MongoDB ACID transaction.
 */
export const cancelOrderTransactional = async ({
  orderId,
  actorUser,
  isAdmin = false,
  reason = '',
}) => {
  const allowedStatuses = isAdmin ? ADMIN_CANCELLABLE_STATUSES : CUSTOMER_CANCELLABLE_STATUSES;
  const cleanReason =
    String(reason || (isAdmin ? 'Cancelled by admin' : 'Cancelled by customer'))
      .trim()
      .slice(0, 300) || (isAdmin ? 'Cancelled by admin' : 'Cancelled by customer');

  return runInTransaction(
    async (session) => {
      const ownershipFilter = isAdmin ? { _id: orderId } : { _id: orderId, user: actorUser._id };
      const existing = await Order.findOne(ownershipFilter).session(session);
      if (!existing) {
        throw new AppError('Order not found.', 404);
      }

      if (existing.orderStatus === 'cancelled' || existing.inventoryRestored) {
        throw new AppError('This order has already been cancelled.', 409);
      }

      if (!allowedStatuses.includes(existing.orderStatus)) {
        throw new AppError(
          isAdmin
            ? `Cannot cancel an order in "${existing.orderStatus}" status. Orders already shipped or delivered cannot be cancelled.`
            : 'Orders already in processing, shipped, or delivered cannot be cancelled online.',
          existing.orderStatus === 'delivered' ? 409 : 400
        );
      }

      const hasActiveReservation = existing.inventoryReservation?.status === 'reserved';
      const shouldRestoreSoldInventory = existing.inventoryDeducted !== false && !hasActiveReservation;
      const now = new Date();
      let nextOrderPaymentStatus = existing.paymentStatus;
      let nextPaymentRecordStatus = null;
      let orderRefundDoc = null;
      let paymentRefundDoc = null;

      // Paid orders MUST move to `refund_pending` (NEVER blindly `refunded` without verified refund execution)
      if (existing.paymentStatus === 'paid' || existing.paymentStatus === 'partially_refunded') {
        nextOrderPaymentStatus = 'refund_pending';
        nextPaymentRecordStatus = 'refund_pending';
        const remainingRefundable =
          existing.refund?.amount && existing.paymentStatus === 'partially_refunded'
            ? Math.max(0, existing.totalAmount - existing.refund.amount)
            : existing.totalAmount;
        orderRefundDoc = {
          status: 'pending_verification',
          amount: remainingRefundable || existing.totalAmount,
          reason: cleanReason,
          reference: existing.refund?.reference || '',
          verified: false,
          requestedAt: now,
          requestedBy: actorUser._id,
        };
        paymentRefundDoc = {
          status: 'pending_verification',
          amount: remainingRefundable || existing.totalAmount,
          reason: cleanReason,
          reference: existing.refund?.reference || '',
          verified: false,
          requestedAt: now,
        };
      } else if (existing.paymentStatus === 'pending' || existing.paymentStatus === 'failed') {
        nextOrderPaymentStatus = 'cancelled';
        nextPaymentRecordStatus = 'cancelled';
      }

      // Atomic conditional state transition guarantees stock is restored AT MOST ONCE under concurrency
      const cancelledOrder = await Order.findOneAndUpdate(
        {
          ...ownershipFilter,
          orderStatus: { $in: allowedStatuses },
          inventoryRestored: { $ne: true },
        },
        {
          $set: {
            orderStatus: 'cancelled',
            cancelledAt: now,
            cancelReason: cleanReason,
            paymentStatus: nextOrderPaymentStatus,
            inventoryRestored: true,
            ...(hasActiveReservation
              ? {
                  'inventoryReservation.status': 'released',
                  'inventoryReservation.releasedAt': now,
                  'inventoryReservation.releaseReason': cleanReason,
                }
              : {}),
            ...(orderRefundDoc ? { refund: orderRefundDoc } : {}),
          },
          $push: {
            statusHistory: {
              status: 'cancelled',
              note:
                nextOrderPaymentStatus === 'refund_pending'
                  ? `${cleanReason} (Refund queued for verified execution)`
                  : cleanReason,
              updatedAt: now,
              updatedBy: actorUser._id,
            },
          },
        },
        { new: true, session }
      );

      if (!cancelledOrder) {
        throw new AppError('Order cancellation conflict: order was already cancelled or updated.', 409);
      }

      if (cancelledOrder.payment && nextPaymentRecordStatus) {
        const paymentNote =
          nextPaymentRecordStatus === 'refund_pending'
            ? `Order ${cancelledOrder.orderNumber} cancelled by ${
                isAdmin ? 'admin' : 'customer'
              }. Awaiting verified refund execution.`
            : `Order ${cancelledOrder.orderNumber} cancelled before payment collection.`;

        await Payment.findByIdAndUpdate(
          cancelledOrder.payment,
          {
            $set: {
              status: nextPaymentRecordStatus,
              ...(paymentRefundDoc ? { refund: paymentRefundDoc } : {}),
            },
            $push: {
              statusHistory: {
                status: nextPaymentRecordStatus,
                note: paymentNote,
                updatedAt: now,
                updatedBy: actorUser._id,
              },
            },
          },
          { session }
        );
      }

      if (hasActiveReservation) {
        await releaseReservationInTransaction(cancelledOrder.items, session);
      } else if (shouldRestoreSoldInventory) {
        await restoreInventoryInTransaction(cancelledOrder.items, session);
      }

      return Order.findById(cancelledOrder._id)
        .populate('user', 'name email phone')
        .populate('payment')
        .session(session);
    },
    { models: [Order, Payment, Product] }
  );
};

/**
 * Transactionally updates an order's fulfilment status, shipping metadata, or verified refund state.
 * - Enforces valid order state machine transitions.
 * - Routes cancellations through `cancelOrderTransactional` for identical customer/admin guarantees.
 * - Blocks marking any payment `refunded` without explicit verified refund execution metadata.
 * - Atomically synchronizes COD `delivered -> paid` across Order and Payment preserving history.
 */
export const updateAdminOrderTransactional = async ({
  orderId,
  actorUser,
  orderStatus,
  paymentStatus,
  refundVerification,
  trackingNumber,
  courierName,
  note = '',
}) => {
  if (orderStatus === 'cancelled') {
    if (paymentStatus === 'refunded') {
      throw new AppError(
        'Cannot mark an order refunded simultaneously during cancellation without verified refund execution. Cancel the order first to enter refund_pending.',
        400
      );
    }
    return cancelOrderTransactional({
      orderId,
      actorUser,
      isAdmin: true,
      reason: note || 'Cancelled by admin',
    });
  }

  return runInTransaction(
    async (session) => {
      const order = await Order.findById(orderId).session(session);
      if (!order) {
        throw new AppError('Order not found.', 404);
      }

      const now = new Date();
      const prevStatus = order.orderStatus;
      const cleanNote = String(note || '').trim().slice(0, 300);

      if (orderStatus !== undefined && orderStatus !== '') {
        assertValidOrderTransition(prevStatus, orderStatus);

        if (orderStatus !== prevStatus) {
          order.orderStatus = orderStatus;
          order.statusHistory.push({
            status: orderStatus,
            note: cleanNote || `Order status updated to ${orderStatus} by admin.`,
            updatedAt: now,
            updatedBy: actorUser._id,
          });
        } else if (cleanNote) {
          order.statusHistory.push({
            status: prevStatus,
            note: cleanNote,
            updatedAt: now,
            updatedBy: actorUser._id,
          });
        }

        // COD delivered -> atomically mark Order paid and Payment success while appending history
        if (
          orderStatus === 'delivered' &&
          order.paymentMethod === 'COD' &&
          order.paymentStatus === 'pending'
        ) {
          order.paymentStatus = 'paid';
          if (order.payment) {
            await Payment.findByIdAndUpdate(
              order.payment,
              {
                $set: { status: 'success', paidAt: now },
                $push: {
                  statusHistory: {
                    status: 'success',
                    note: `COD payment collected upon delivery of ${order.orderNumber}.`,
                    updatedAt: now,
                    updatedBy: actorUser._id,
                  },
                },
              },
              { session }
            );
          }
        }
      }

      if (paymentStatus !== undefined && paymentStatus !== '') {
        const validPaymentStatuses = [
          'pending',
          'paid',
          'failed',
          'cancelled',
          'refund_pending',
          'partially_refunded',
          'refunded',
        ];
        if (!validPaymentStatuses.includes(paymentStatus)) {
          throw new AppError(`Invalid payment status: "${paymentStatus}".`, 400);
        }

        if (paymentStatus === 'refunded') {
          const ref = String(refundVerification?.reference || '').trim();
          const isVerified = refundVerification?.verified === true && ref.length >= 4;
          if (order.paymentStatus !== 'refund_pending' || !isVerified) {
            throw new AppError(
              'Payment cannot be marked refunded without verified refund execution (order must be in refund_pending with refundVerification.verified=true and a valid gateway/refund reference).',
              400
            );
          }

          order.paymentStatus = 'refunded';
          order.refund = {
            ...(order.refund?.toObject ? order.refund.toObject() : order.refund || {}),
            status: 'verified_refunded',
            amount: order.refund?.amount || order.totalAmount,
            reference: ref,
            verified: true,
            verifiedAt: now,
            verifiedBy: actorUser._id,
          };
          order.statusHistory.push({
            status: order.orderStatus,
            note: cleanNote || `Verified refund completed (Ref: ${ref}).`,
            updatedAt: now,
            updatedBy: actorUser._id,
          });

          if (order.payment) {
            await Payment.findByIdAndUpdate(
              order.payment,
              {
                $set: {
                  status: 'refunded',
                  'refund.status': 'verified_refunded',
                  'refund.reference': ref,
                  'refund.verified': true,
                  'refund.verifiedAt': now,
                  'refund.verifiedBy': actorUser._id,
                },
                $push: {
                  statusHistory: {
                    status: 'refunded',
                    note: `Verified refund recorded (Ref: ${ref}).`,
                    updatedAt: now,
                    updatedBy: actorUser._id,
                  },
                },
              },
              { session }
            );
          }
        } else if (paymentStatus !== order.paymentStatus) {
          if (order.orderStatus === 'cancelled' && paymentStatus === 'paid') {
            throw new AppError('Cannot mark a cancelled order as paid.', 400);
          }
          order.paymentStatus = paymentStatus;
          if (order.payment) {
            const mappedPaymentStatus = paymentStatus === 'paid' ? 'success' : paymentStatus;
            await Payment.findByIdAndUpdate(
              order.payment,
              {
                $set: {
                  status: mappedPaymentStatus,
                  ...(mappedPaymentStatus === 'success' ? { paidAt: now } : {}),
                },
                $push: {
                  statusHistory: {
                    status: mappedPaymentStatus,
                    note: cleanNote || `Payment status updated to ${mappedPaymentStatus} by admin.`,
                    updatedAt: now,
                    updatedBy: actorUser._id,
                  },
                },
              },
              { session }
            );
          }
        }
      }

      if (trackingNumber !== undefined) order.trackingNumber = String(trackingNumber).trim();
      if (courierName !== undefined) order.courierName = String(courierName).trim();

      await order.save({ session });

      return Order.findById(order._id)
        .populate('user', 'name email phone')
        .populate('payment')
        .session(session);
    },
    { models: [Order, Payment, Product] }
  );
};

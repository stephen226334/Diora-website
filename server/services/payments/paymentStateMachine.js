import AppError from '../../utils/AppError.js';

export const VALID_PAYMENT_STATUSES = Object.freeze([
  'created',
  'pending',
  'authorized',
  'captured',
  'failed',
  'cancelled',
  'refund_pending',
  'partially_refunded',
  'refunded',
  // Legacy / demo compatibility statuses
  'initiated',
  'processing',
  'success',
]);

export const CAPTURED_PAYMENT_STATUSES = Object.freeze(['captured', 'success']);

export const ACTIVE_GATEWAY_ATTEMPT_STATUSES = Object.freeze([
  'created',
  'pending',
  'authorized',
]);

export const TERMINAL_PAYMENT_STATUSES = Object.freeze(['failed', 'cancelled', 'refunded']);

export const ALLOWED_PAYMENT_TRANSITIONS = Object.freeze({
  created: ['pending', 'authorized', 'captured', 'failed', 'cancelled'],
  initiated: ['pending', 'processing', 'authorized', 'captured', 'success', 'failed', 'cancelled'],
  pending: ['authorized', 'captured', 'success', 'failed', 'cancelled'],
  processing: ['authorized', 'captured', 'success', 'failed', 'cancelled'],
  authorized: ['captured', 'failed', 'cancelled'],
  captured: ['refund_pending', 'partially_refunded', 'refunded'],
  success: ['refund_pending', 'partially_refunded', 'refunded'],
  failed: [], // Terminal for a failed attempt (retry creates a new Payment attempt)
  cancelled: [], // Terminal for a cancelled attempt
  refund_pending: ['partially_refunded', 'refunded', 'captured', 'success'],
  partially_refunded: ['refund_pending', 'partially_refunded', 'refunded'],
  refunded: [], // Terminal
});

export const isCapturedPaymentStatus = (status) =>
  CAPTURED_PAYMENT_STATUSES.includes(String(status || '').toLowerCase());

export const isPostCapturePaymentStatus = (status) =>
  ['captured', 'success', 'refund_pending', 'partially_refunded', 'refunded'].includes(
    String(status || '').toLowerCase()
  );

export const canTransitionPayment = (currentStatus, nextStatus) => {
  const from = String(currentStatus || '').toLowerCase();
  const to = String(nextStatus || '').toLowerCase();
  if (!VALID_PAYMENT_STATUSES.includes(from) || !VALID_PAYMENT_STATUSES.includes(to)) {
    return false;
  }
  if (from === to) return true;
  const allowed = ALLOWED_PAYMENT_TRANSITIONS[from] || [];
  return allowed.includes(to);
};

export const assertValidPaymentTransition = (currentStatus, nextStatus) => {
  const from = String(currentStatus || '').toLowerCase();
  const to = String(nextStatus || '').toLowerCase();

  if (!VALID_PAYMENT_STATUSES.includes(to)) {
    throw new AppError(`Invalid payment status "${nextStatus}".`, 400);
  }
  if (!canTransitionPayment(from, to)) {
    const isTerminal = TERMINAL_PAYMENT_STATUSES.includes(from) || isPostCapturePaymentStatus(from);
    throw new AppError(
      `Invalid payment state transition from "${from}" to "${to}".`,
      isTerminal ? 409 : 400
    );
  }
};

/**
 * Computes consistent Order.paymentStatus from canonical Payment.status.
 */
export const mapPaymentStatusToOrderPaymentStatus = (paymentStatus) => {
  switch (String(paymentStatus || '').toLowerCase()) {
    case 'captured':
    case 'success':
      return 'paid';
    case 'failed':
      return 'failed';
    case 'cancelled':
      return 'cancelled';
    case 'refund_pending':
      return 'refund_pending';
    case 'partially_refunded':
      return 'partially_refunded';
    case 'refunded':
      return 'refunded';
    case 'created':
    case 'pending':
    case 'authorized':
    case 'initiated':
    case 'processing':
    default:
      return 'pending';
  }
};

/**
 * Derives authoritative post-refund Payment.status from verified refunded minor units.
 */
export const deriveStatusFromRefundTotals = ({
  capturedAmountPaise,
  verifiedRefundedPaise,
  hasPendingRefund = false,
  fallbackCapturedStatus = 'captured',
}) => {
  if (verifiedRefundedPaise >= capturedAmountPaise && capturedAmountPaise > 0) {
    return 'refunded';
  }
  if (hasPendingRefund) {
    return 'refund_pending';
  }
  if (verifiedRefundedPaise > 0) {
    return 'partially_refunded';
  }
  return fallbackCapturedStatus;
};

import mongoose from 'mongoose';
import { generateTransactionId } from '../utils/helpers.js';

const paymentHistorySchema = new mongoose.Schema(
  {
    status: { type: String, required: true },
    note: { type: String, default: '' },
    source: {
      type: String,
      enum: ['system', 'customer', 'admin', 'signature', 'webhook', 'reconciliation', 'demo'],
      default: 'system',
    },
    updatedAt: { type: Date, default: Date.now },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { _id: false }
);

const paymentRefundSchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: ['none', 'pending_verification', 'partially_refunded', 'verified_refunded', 'failed'],
      default: 'none',
    },
    amount: { type: Number, default: 0, min: 0 },
    reason: { type: String, default: '' },
    reference: { type: String, default: '' },
    verified: { type: Boolean, default: false },
    requestedAt: { type: Date },
    verifiedAt: { type: Date },
    verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { _id: false }
);

const refundAttemptSchema = new mongoose.Schema(
  {
    gatewayRefundId: { type: String, trim: true, default: '' },
    idempotencyKey: { type: String, trim: true, default: '' },
    amount: { type: Number, required: true, min: 0 },
    amountPaise: { type: Number, required: true, min: 0 },
    currency: { type: String, default: 'INR' },
    status: {
      type: String,
      enum: ['pending', 'processed', 'failed'],
      default: 'pending',
    },
    reason: { type: String, default: '' },
    speed: { type: String, default: 'normal' },
    initiatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    initiatedAt: { type: Date, default: Date.now },
    processedAt: { type: Date, default: null },
    failureReason: { type: String, default: '' },
  },
  { _id: false }
);

const reconciliationSchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: ['unreconciled', 'matched', 'reconciled', 'manual_review'],
      default: 'unreconciled',
    },
    lastCheckedAt: { type: Date, default: null },
    lastCheckedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    note: { type: String, default: '' },
    discrepancy: { type: String, default: '' },
  },
  { _id: false }
);

const paymentSchema = new mongoose.Schema(
  {
    transactionId: {
      type: String,
      unique: true,
      index: true,
      default: generateTransactionId,
    },
    provider: {
      type: String,
      enum: ['razorpay', 'demo', 'cod'],
      default: 'demo',
      index: true,
    },
    mode: {
      type: String,
      enum: ['demo', 'sandbox', 'live'],
      default: 'demo',
    },
    idempotencyKey: {
      type: String,
      trim: true,
      maxlength: 128,
      default: undefined,
      index: true,
    },
    order: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      index: true,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 0,
    },
    amountPaise: {
      type: Number,
      min: 0,
    },
    currency: {
      type: String,
      default: 'INR',
      uppercase: true,
    },
    method: {
      type: String,
      enum: ['UPI', 'CARD', 'NETBANKING', 'WALLET', 'ONLINE', 'COD'],
      required: true,
    },
    status: {
      type: String,
      enum: [
        'created',
        'pending',
        'authorized',
        'captured',
        'initiated',
        'processing',
        'success',
        'failed',
        'cancelled',
        'refund_pending',
        'partially_refunded',
        'refunded',
      ],
      default: 'created',
      index: true,
    },
    isDemo: {
      type: Boolean,
      default: false,
      immutable: true,
    },
    demoScenario: {
      type: String,
      default: '',
    },
    gatewayOrderId: {
      type: String,
      trim: true,
      default: undefined,
    },
    gatewayPaymentId: {
      type: String,
      trim: true,
      default: undefined,
    },
    receipt: {
      type: String,
      trim: true,
      default: '',
    },
    maskedReference: {
      type: String,
      default: '',
    },
    failureReason: {
      type: String,
      default: '',
    },
    paidAt: {
      type: Date,
    },
    verifiedAt: {
      type: Date,
    },
    verificationMethod: {
      type: String,
      enum: ['', 'signature', 'webhook', 'reconciliation', 'cod_delivery', 'demo'],
      default: '',
    },
    refundedAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    refundedAmountPaise: {
      type: Number,
      default: 0,
      min: 0,
    },
    refunds: {
      type: [refundAttemptSchema],
      default: [],
    },
    statusHistory: {
      type: [paymentHistorySchema],
      default: [],
    },
    refund: {
      type: paymentRefundSchema,
      default: () => ({ status: 'none', amount: 0, verified: false }),
    },
    reconciliation: {
      type: reconciliationSchema,
      default: () => ({ status: 'unreconciled' }),
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  { timestamps: true }
);

paymentSchema.pre('validate', function (next) {
  if ((this.amountPaise === undefined || this.amountPaise === null) && typeof this.amount === 'number') {
    this.amountPaise = Math.round(this.amount * 100);
  }
  next();
});

paymentSchema.index({ createdAt: -1 });
paymentSchema.index(
  { provider: 1, gatewayOrderId: 1 },
  {
    unique: true,
    partialFilterExpression: { gatewayOrderId: { $type: 'string', $gt: '' } },
  }
);
paymentSchema.index(
  { provider: 1, gatewayPaymentId: 1 },
  {
    unique: true,
    partialFilterExpression: { gatewayPaymentId: { $type: 'string', $gt: '' } },
  }
);

const Payment = mongoose.model('Payment', paymentSchema);
export default Payment;

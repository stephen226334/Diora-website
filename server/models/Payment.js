import mongoose from 'mongoose';
import { generateTransactionId } from '../utils/helpers.js';

const paymentSchema = new mongoose.Schema(
  {
    transactionId: {
      type: String,
      unique: true,
      index: true,
      default: generateTransactionId,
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
    currency: {
      type: String,
      default: 'INR',
    },
    method: {
      type: String,
      enum: ['UPI', 'CARD', 'COD'],
      required: true,
    },
    status: {
      type: String,
      enum: ['initiated', 'processing', 'success', 'failed', 'cancelled', 'refunded'],
      default: 'initiated',
      index: true,
    },
    isDemo: {
      type: Boolean,
      default: true,
      immutable: true,
    },
    demoScenario: {
      type: String,
      default: 'SUCCESS',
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
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  { timestamps: true }
);

paymentSchema.index({ createdAt: -1 });

const Payment = mongoose.model('Payment', paymentSchema);
export default Payment;

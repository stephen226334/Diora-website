import mongoose from 'mongoose';

const webhookEventSchema = new mongoose.Schema(
  {
    provider: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      default: 'razorpay',
    },
    eventId: {
      type: String,
      required: true,
      trim: true,
      maxlength: 160,
    },
    eventType: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
      index: true,
    },
    gatewayOrderId: {
      type: String,
      trim: true,
      default: '',
      index: true,
    },
    gatewayPaymentId: {
      type: String,
      trim: true,
      default: '',
      index: true,
    },
    gatewayRefundId: {
      type: String,
      trim: true,
      default: '',
      index: true,
    },
    status: {
      type: String,
      enum: ['processing', 'processed', 'failed', 'ignored'],
      default: 'processing',
      index: true,
    },
    attempts: {
      type: Number,
      default: 1,
      min: 1,
    },
    processedAt: {
      type: Date,
      default: null,
    },
    lastError: {
      type: String,
      default: '',
      maxlength: 500,
    },
    payloadSummary: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  { timestamps: true }
);

// Guarantees unique event tracking per provider to prevent duplicate webhook execution
webhookEventSchema.index({ provider: 1, eventId: 1 }, { unique: true });
webhookEventSchema.index({ createdAt: -1 });

const WebhookEvent = mongoose.model('WebhookEvent', webhookEventSchema);
export default WebhookEvent;

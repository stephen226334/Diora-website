import mongoose from 'mongoose';
import { generateOrderNumber } from '../utils/helpers.js';

const orderItemSchema = new mongoose.Schema(
  {
    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: true,
    },
    name: { type: String, required: true },
    sku: { type: String, required: true },
    image: { type: String, default: '' },
    categoryName: { type: String, default: '' },
    price: { type: Number, required: true, min: 0 },
    quantity: { type: Number, required: true, min: 1 },
    selectedColor: { type: String, default: '' },
    customNote: { type: String, default: '' },
    lineTotal: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const shippingAddressSchema = new mongoose.Schema(
  {
    fullName: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    line1: { type: String, required: true, trim: true },
    line2: { type: String, default: '', trim: true },
    landmark: { type: String, default: '', trim: true },
    city: { type: String, required: true, trim: true },
    state: { type: String, required: true, trim: true },
    postalCode: { type: String, required: true, trim: true },
    country: { type: String, default: 'India', trim: true },
  },
  { _id: false }
);

const statusHistorySchema = new mongoose.Schema(
  {
    status: { type: String, required: true },
    note: { type: String, default: '' },
    updatedAt: { type: Date, default: Date.now },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { _id: false }
);

const refundTrackingSchema = new mongoose.Schema(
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
    requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    verifiedAt: { type: Date },
    verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { _id: false }
);

const inventoryReservationSchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: ['none', 'reserved', 'converted', 'released', 'expired'],
      default: 'none',
    },
    reservedAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
    convertedAt: { type: Date, default: null },
    releasedAt: { type: Date, default: null },
    releaseReason: { type: String, default: '' },
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema(
  {
    orderNumber: {
      type: String,
      unique: true,
      index: true,
      default: generateOrderNumber,
    },
    idempotencyKey: {
      type: String,
      trim: true,
      maxlength: 128,
      default: undefined,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    items: {
      type: [orderItemSchema],
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length > 0,
        message: 'Order must contain at least one item',
      },
    },
    shippingAddress: {
      type: shippingAddressSchema,
      required: true,
    },
    subtotal: { type: Number, required: true, min: 0 },
    discount: { type: Number, default: 0, min: 0 },
    couponCode: { type: String, default: '' },
    shippingFee: { type: Number, default: 0, min: 0 },
    tax: { type: Number, default: 0, min: 0 },
    totalAmount: { type: Number, required: true, min: 0 },
    paymentMethod: {
      type: String,
      enum: ['UPI', 'CARD', 'NETBANKING', 'WALLET', 'ONLINE', 'COD'],
      required: true,
    },
    paymentProvider: {
      type: String,
      enum: ['razorpay', 'demo', 'cod'],
      default: 'demo',
    },
    paymentStatus: {
      type: String,
      enum: ['pending', 'paid', 'failed', 'cancelled', 'refund_pending', 'partially_refunded', 'refunded'],
      default: 'pending',
      index: true,
    },
    payment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Payment',
    },
    orderStatus: {
      type: String,
      enum: ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled'],
      default: 'pending',
      index: true,
    },
    trackingNumber: { type: String, default: '' },
    courierName: { type: String, default: '' },
    estimatedDelivery: { type: Date },
    statusHistory: {
      type: [statusHistorySchema],
      default: [],
    },
    notes: { type: String, default: '', maxlength: 500 },
    cancelledAt: { type: Date },
    cancelReason: { type: String, default: '' },
    inventoryDeducted: { type: Boolean, default: true },
    inventoryRestored: { type: Boolean, default: false },
    inventoryReservation: {
      type: inventoryReservationSchema,
      default: () => ({ status: 'none' }),
    },
    needsManualReview: { type: Boolean, default: false },
    manualReviewReason: { type: String, default: '' },
    refund: {
      type: refundTrackingSchema,
      default: () => ({ status: 'none', amount: 0, verified: false }),
    },
  },
  { timestamps: true }
);

orderSchema.index({ createdAt: -1 });
orderSchema.index({ user: 1, createdAt: -1 });
orderSchema.index({ 'inventoryReservation.status': 1, 'inventoryReservation.expiresAt': 1 });
// Storage-level safeguard preventing duplicate orders for the same (user, idempotencyKey)
orderSchema.index(
  { user: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string', $gt: '' } },
  }
);

const Order = mongoose.model('Order', orderSchema);
export default Order;

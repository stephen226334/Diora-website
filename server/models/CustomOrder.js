import mongoose from 'mongoose';
import validator from 'validator';
import { generateCustomRequestNumber } from '../utils/helpers.js';

export const CUSTOM_ORDER_STATUSES = [
  'Submitted',
  'Under Review',
  'Quotation Sent',
  'Approved',
  'In Production',
  'Completed',
  'Delivered',
  'Rejected',
];

const referenceImageSchema = new mongoose.Schema(
  {
    url: { type: String, required: true },
    originalName: { type: String, default: '' },
    publicId: { type: String, default: '' },
  },
  { _id: false }
);

const messageSchema = new mongoose.Schema(
  {
    senderRole: { type: String, enum: ['customer', 'admin'], required: true },
    senderName: { type: String, required: true },
    text: { type: String, required: true, trim: true, maxlength: 1000 },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const customOrderSchema = new mongoose.Schema(
  {
    requestNumber: {
      type: String,
      unique: true,
      index: true,
      default: generateCustomRequestNumber,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      index: true,
    },
    customerName: {
      type: String,
      required: [true, 'Customer name is required'],
      trim: true,
    },
    email: {
      type: String,
      required: [true, 'Email address is required'],
      lowercase: true,
      trim: true,
      validate: [validator.isEmail, 'Please enter a valid email address'],
    },
    phone: {
      type: String,
      required: [true, 'Phone number is required'],
      trim: true,
    },
    category: {
      type: String,
      required: [true, 'Product category is required'],
      enum: [
        'Earrings',
        'Bracelets',
        'Keychains',
        'Bangles',
        'Stone Works',
        'Custom Designs',
      ],
    },
    designDescription: {
      type: String,
      required: [true, 'Design description is required'],
      trim: true,
      minlength: [10, 'Please describe your design idea in at least 10 characters'],
      maxlength: [2500, 'Description cannot exceed 2500 characters'],
    },
    preferredColor: {
      type: String,
      trim: true,
      default: 'Champagne Gold',
    },
    preferredMaterial: {
      type: String,
      trim: true,
      default: '22K Gold-Plated Brass',
    },
    budgetRange: {
      type: String,
      required: [true, 'Budget range is required'],
      trim: true,
    },
    requiredDeliveryDate: {
      type: Date,
    },
    referenceImages: {
      type: [referenceImageSchema],
      default: [],
    },
    status: {
      type: String,
      enum: CUSTOM_ORDER_STATUSES,
      default: 'Submitted',
      index: true,
    },
    quotation: {
      amount: { type: Number, min: 0 },
      estimatedDays: { type: Number, min: 1 },
      breakdown: { type: String, default: '' },
      validUntil: { type: Date },
      sentAt: { type: Date },
    },
    adminNotes: {
      type: String,
      default: '',
      maxlength: 2000,
    },
    customerDecision: {
      type: String,
      enum: ['pending', 'approved', 'declined'],
      default: 'pending',
    },
    messages: {
      type: [messageSchema],
      default: [],
    },
    statusHistory: [
      {
        status: { type: String, required: true },
        note: { type: String, default: '' },
        updatedAt: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true }
);

customOrderSchema.index({ createdAt: -1 });
customOrderSchema.index({ email: 1, createdAt: -1 });

const CustomOrder = mongoose.model('CustomOrder', customOrderSchema);
export default CustomOrder;

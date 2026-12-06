import mongoose from 'mongoose';
import CustomOrder from '../models/CustomOrder.js';
import AppError from '../utils/AppError.js';
import asyncHandler from '../utils/asyncHandler.js';
import { persistUploadedFile, cleanupUploadedFiles } from '../middleware/uploadMiddleware.js';
import { sendCustomOrderUpdateEmail } from '../services/emailService.js';
import {
  assertAllowedBodyFields,
  assertRequiredPhone,
  assertValidObjectId,
  normalizeAndValidateEmail,
} from '../utils/validation.js';

const CUSTOM_ORDER_CREATE_FIELDS = [
  'customerName',
  'email',
  'phone',
  'category',
  'designDescription',
  'preferredColor',
  'preferredMaterial',
  'budgetRange',
  'requiredDeliveryDate',
];

export const createCustomOrder = asyncHandler(async (req, res) => {
  try {
    assertAllowedBodyFields(req.body, CUSTOM_ORDER_CREATE_FIELDS);
    const {
      customerName,
      email,
      phone,
      category,
      designDescription,
      preferredColor,
      preferredMaterial,
      budgetRange,
      requiredDeliveryDate,
    } = req.body;

    if (!customerName || !email || !phone || !category || !designDescription || !budgetRange) {
      throw new AppError('Please complete all required custom design fields.', 400);
    }

    const normalizedEmail = normalizeAndValidateEmail(email);
    const cleanPhone = assertRequiredPhone(phone);
    const cleanDescription = String(designDescription).trim();
    if (cleanDescription.length < 10 || cleanDescription.length > 2500) {
      throw new AppError('Design description must be between 10 and 2500 characters.', 400);
    }

    const referenceImages = [];
    if (req.files && req.files.length > 0) {
      for (const file of req.files) {
        const saved = await persistUploadedFile(file, 'custom-orders');
        if (saved) referenceImages.push(saved);
      }
    }

    const customOrder = await CustomOrder.create({
      user: req.user?._id || undefined,
      customerName: String(customerName).trim().slice(0, 100),
      email: normalizedEmail,
      phone: cleanPhone,
      category,
      designDescription: cleanDescription,
      preferredColor: preferredColor || 'Champagne Gold',
      preferredMaterial: preferredMaterial || '22K Gold-Plated Brass',
      budgetRange: String(budgetRange).trim().slice(0, 80),
      requiredDeliveryDate: requiredDeliveryDate ? new Date(requiredDeliveryDate) : undefined,
      referenceImages,
      status: 'Submitted',
      statusHistory: [
        {
          status: 'Submitted',
          note: 'Bespoke design request submitted by customer.',
          updatedAt: new Date(),
        },
      ],
    });

    sendCustomOrderUpdateEmail(customOrder).catch(() => {});

    res.status(201).json({
      success: true,
      message: `Your bespoke request ${customOrder.requestNumber} has been received by our atelier.`,
      customOrder,
    });
  } catch (err) {
    await cleanupUploadedFiles(req.files);
    throw err;
  }
});

export const getMyCustomOrders = asyncHandler(async (req, res) => {
  const requests = await CustomOrder.find({
    $or: [{ user: req.user._id }, { email: req.user.email }],
  }).sort({ createdAt: -1 });

  res.status(200).json({
    success: true,
    customOrders: requests,
  });
});

export const getCustomOrderById = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const query = mongoose.Types.ObjectId.isValid(id) ? { _id: id } : { requestNumber: id };
  const request = await CustomOrder.findOne(query);

  if (!request) {
    throw new AppError('Custom design request not found.', 404);
  }

  const isOwner =
    (request.user && request.user.toString() === req.user._id.toString()) ||
    request.email === req.user.email;

  if (req.user.role !== 'admin' && !isOwner) {
    throw new AppError('You are not authorized to view this bespoke request.', 403);
  }

  res.status(200).json({
    success: true,
    customOrder: request,
  });
});

export const addCustomerMessage = asyncHandler(async (req, res) => {
  assertValidObjectId(req.params.id, 'custom request ID');
  assertAllowedBodyFields(req.body, ['text']);
  const { text } = req.body;
  if (!text || !String(text).trim()) {
    throw new AppError('Message text cannot be empty.', 400);
  }

  const request = await CustomOrder.findById(req.params.id);
  if (!request) throw new AppError('Custom design request not found.', 404);

  const isOwner =
    (request.user && request.user.toString() === req.user._id.toString()) ||
    request.email === req.user.email;

  if (req.user.role !== 'admin' && !isOwner) {
    throw new AppError('Not authorized to message on this request.', 403);
  }

  request.messages.push({
    senderRole: req.user.role === 'admin' ? 'admin' : 'customer',
    senderName: req.user.name,
    text: String(text).trim().slice(0, 1000),
    createdAt: new Date(),
  });

  await request.save();

  res.status(200).json({
    success: true,
    message: 'Message sent.',
    customOrder: request,
  });
});

export const respondToQuotation = asyncHandler(async (req, res) => {
  assertValidObjectId(req.params.id, 'custom request ID');
  assertAllowedBodyFields(req.body, ['decision', 'note']);

  const request = await CustomOrder.findById(req.params.id);
  if (!request) throw new AppError('Custom design request not found.', 404);

  const isOwner =
    (request.user && request.user.toString() === req.user._id.toString()) ||
    request.email === req.user.email;

  if (!isOwner) {
    throw new AppError('Not authorized to respond to this quotation.', 403);
  }

  const { decision, note = '' } = req.body;
  if (!['approved', 'declined'].includes(decision)) {
    throw new AppError('Decision must be either "approved" or "declined".', 400);
  }

  request.customerDecision = decision;
  if (decision === 'approved') {
    request.status = 'Approved';
    request.statusHistory.push({
      status: 'Approved',
      note: note || 'Customer approved the atelier quotation.',
      updatedAt: new Date(),
    });
  } else {
    request.statusHistory.push({
      status: request.status,
      note: note || 'Customer requested revisions to the quotation.',
      updatedAt: new Date(),
    });
  }

  if (note) {
    request.messages.push({
      senderRole: 'customer',
      senderName: req.user.name,
      text: `${decision === 'approved' ? '[Quotation Approved]' : '[Revision Requested]'} ${note}`,
      createdAt: new Date(),
    });
  }

  await request.save();

  res.status(200).json({
    success: true,
    message:
      decision === 'approved'
        ? 'Quotation approved! Our artisans will begin crafting your bespoke piece.'
        : 'Your feedback has been sent to our design team.',
    customOrder: request,
  });
});

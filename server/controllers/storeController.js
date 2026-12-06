import Coupon from '../models/Coupon.js';
import AppError from '../utils/AppError.js';
import asyncHandler from '../utils/asyncHandler.js';
import { getStoreSettingsDoc } from '../services/pricingService.js';
import { assertAllowedBodyFields, normalizeAndValidateEmail } from '../utils/validation.js';

export const getPublicStoreSettings = asyncHandler(async (req, res) => {
  const settings = await getStoreSettingsDoc();
  res.status(200).json({
    success: true,
    settings: {
      storeName: settings.storeName,
      tagline: settings.tagline,
      supportEmail: settings.supportEmail,
      supportPhone: settings.supportPhone,
      studioAddress: settings.studioAddress,
      currency: settings.currency,
      currencySymbol: settings.currencySymbol,
      freeShippingThreshold: settings.freeShippingThreshold,
      standardShippingFee: settings.standardShippingFee,
      taxRate: settings.taxRate,
      announcementText: settings.announcementText,
      promotionalBanners: settings.promotionalBanners.filter((b) => b.isActive),
      socialLinks: settings.socialLinks,
    },
  });
});

export const getActiveCoupons = asyncHandler(async (req, res) => {
  const now = new Date();
  const coupons = await Coupon.find({
    isActive: true,
    $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
  })
    .select('code description discountType discountValue minOrderAmount maxDiscountAmount expiresAt')
    .sort({ createdAt: -1 });

  res.status(200).json({ success: true, coupons });
});

export const subscribeNewsletter = asyncHandler(async (req, res) => {
  assertAllowedBodyFields(req.body, ['email']);
  const normalized = normalizeAndValidateEmail(req.body.email);
  const settings = await getStoreSettingsDoc();

  const already = settings.newsletterSubscribers.some((s) => s.email === normalized);
  if (!already) {
    settings.newsletterSubscribers.push({ email: normalized, subscribedAt: new Date() });
    await settings.save();
  }

  res.status(200).json({
    success: true,
    message: already
      ? 'You are already part of the DIORA Private Circle.'
      : 'Welcome to the DIORA Private Circle. Look out for seasonal releases & private invitations.',
  });
});

export const submitContactInquiry = asyncHandler(async (req, res) => {
  assertAllowedBodyFields(req.body, ['name', 'email', 'subject', 'message']);
  const { name, email, subject = 'General Inquiry', message } = req.body;
  if (!name || !email || !message) {
    throw new AppError('Name, email, and message are required.', 400);
  }
  const normalizedEmail = normalizeAndValidateEmail(email);
  const cleanName = String(name).trim().slice(0, 100);
  const cleanMessage = String(message).trim();
  if (cleanName.length < 2 || cleanMessage.length < 5) {
    throw new AppError('Please provide your name and a message of at least 5 characters.', 400);
  }

  const settings = await getStoreSettingsDoc();
  settings.contactInquiries.push({
    name: cleanName,
    email: normalizedEmail,
    subject: String(subject).trim().slice(0, 150),
    message: cleanMessage.slice(0, 2000),
    createdAt: new Date(),
  });
  await settings.save();

  res.status(201).json({
    success: true,
    message: 'Thank you for reaching out. Our concierge will reply within 24 hours.',
  });
});

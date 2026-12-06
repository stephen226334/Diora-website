import User from '../models/User.js';
import Product from '../models/Product.js';
import Category from '../models/Category.js';
import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import CustomOrder, { CUSTOM_ORDER_STATUSES } from '../models/CustomOrder.js';
import Review from '../models/Review.js';
import Coupon from '../models/Coupon.js';
import AppError from '../utils/AppError.js';
import asyncHandler from '../utils/asyncHandler.js';
import { getStoreSettingsDoc } from '../services/pricingService.js';
import { persistUploadedFile, cleanupUploadedFiles } from '../middleware/uploadMiddleware.js';
import { sendCustomOrderUpdateEmail } from '../services/emailService.js';
import { updateAdminOrderTransactional } from '../services/orderStateService.js';
import { ensureSafeForUnpaidOrderCancellation } from '../services/payments/paymentService.js';
import {
  assertAllowedBodyFields,
  assertValidObjectId,
  escapeRegex,
  parsePaginationParams,
  parseStrictNumber,
  parseStrictPositiveInt,
} from '../utils/validation.js';

export const getDashboardStats = asyncHandler(async (req, res) => {
  const [
    revenueAgg,
    totalOrders,
    totalProducts,
    totalCustomers,
    pendingOrders,
    customRequestsCount,
    recentOrders,
    latestCustomers,
    recentCustomOrders,
    lowStockProducts,
  ] = await Promise.all([
    Order.aggregate([
      { $match: { orderStatus: { $ne: 'cancelled' } } },
      { $group: { _id: null, totalRevenue: { $sum: '$totalAmount' }, avgOrderValue: { $avg: '$totalAmount' } } },
    ]),
    Order.countDocuments(),
    Product.countDocuments(),
    User.countDocuments({ role: 'customer' }),
    Order.countDocuments({ orderStatus: { $in: ['pending', 'confirmed', 'processing'] } }),
    CustomOrder.countDocuments(),
    Order.find()
      .populate('user', 'name email')
      .populate('payment', 'transactionId method status')
      .sort({ createdAt: -1 })
      .limit(8),
    User.find({ role: 'customer' })
      .select('name email phone isActive createdAt')
      .sort({ createdAt: -1 })
      .limit(6),
    CustomOrder.find().sort({ createdAt: -1 }).limit(6),
    Product.find({ availability: { $in: ['low_stock', 'out_of_stock'] } })
      .populate('category', 'name')
      .sort({ stock: 1 })
      .limit(8),
  ]);

  const totalRevenue = revenueAgg[0]?.totalRevenue || 0;
  const avgOrderValue = Math.round(revenueAgg[0]?.avgOrderValue || 0);

  res.status(200).json({
    success: true,
    kpis: {
      totalRevenue,
      avgOrderValue,
      totalOrders,
      totalProducts,
      totalCustomers,
      pendingOrders,
      customRequestsCount,
    },
    recentOrders,
    latestCustomers,
    recentCustomOrders,
    lowStockProducts,
  });
});

export const getAnalytics = asyncHandler(async (req, res) => {
  const [monthlySalesAgg, orderStatusAgg, categorySalesAgg, paymentMethodAgg, bestSellers] =
    await Promise.all([
      Order.aggregate([
        { $match: { orderStatus: { $ne: 'cancelled' } } },
        {
          $group: {
            _id: { year: { $year: '$createdAt' }, month: { $month: '$createdAt' } },
            revenue: { $sum: '$totalAmount' },
            orders: { $sum: 1 },
          },
        },
        { $sort: { '_id.year': 1, '_id.month': 1 } },
        { $limit: 12 },
      ]),
      Order.aggregate([
        { $group: { _id: '$orderStatus', count: { $sum: 1 }, value: { $sum: '$totalAmount' } } },
      ]),
      Order.aggregate([
        { $match: { orderStatus: { $ne: 'cancelled' } } },
        { $unwind: '$items' },
        {
          $group: {
            _id: { $ifNull: ['$items.categoryName', 'Other'] },
            revenue: { $sum: '$items.lineTotal' },
            units: { $sum: '$items.quantity' },
          },
        },
        { $sort: { revenue: -1 } },
      ]),
      Payment.aggregate([
        { $match: { status: { $in: ['captured', 'success', 'initiated', 'pending'] } } },
        { $group: { _id: '$method', count: { $sum: 1 }, total: { $sum: '$amount' } } },
      ]),
      Product.find({ isActive: true })
        .populate('category', 'name')
        .sort({ salesCount: -1, ratingsAverage: -1 })
        .limit(8)
        .select('name sku price discountPrice salesCount stock images category ratingsAverage'),
    ]);

  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthlySales = monthlySalesAgg.map((m) => ({
    label: `${monthNames[m._id.month - 1]} ${String(m._id.year).slice(-2)}`,
    revenue: Math.round(m.revenue),
    orders: m.orders,
  }));

  const orderStats = orderStatusAgg.map((o) => ({
    status: o._id,
    count: o.count,
    value: Math.round(o.value),
  }));

  const categorySales = categorySalesAgg.map((c) => ({
    category: c._id || 'Handcrafted',
    revenue: Math.round(c.revenue),
    units: c.units,
  }));

  const paymentMethods = paymentMethodAgg.map((p) => ({
    method: p._id,
    count: p.count,
    total: Math.round(p.total),
  }));

  res.status(200).json({
    success: true,
    analytics: {
      monthlySales,
      orderStats,
      categorySales,
      paymentMethods,
      bestSellers,
    },
  });
});

export const getAdminProducts = asyncHandler(async (req, res) => {
  const { search = '', category = '', availability = '' } = req.query;
  const filter = {};

  if (category && category !== 'all') {
    assertValidObjectId(String(category), 'category filter ID');
    filter.category = category;
  }
  if (availability && availability !== 'all') filter.availability = availability;
  if (String(search).trim()) {
    const regex = new RegExp(escapeRegex(search, 100), 'i');
    filter.$or = [{ name: regex }, { sku: regex }, { tags: regex }];
  }

  const { page: pageNum, limit: limitNum, skip } = parsePaginationParams(req.query, {
    defaultPage: 1,
    defaultLimit: 25,
    maxLimit: 100,
  });

  const [products, total] = await Promise.all([
    Product.find(filter)
      .populate('category', 'name slug')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limitNum),
    Product.countDocuments(filter),
  ]);

  res.status(200).json({
    success: true,
    products,
    pagination: { total, page: pageNum, pages: Math.ceil(total / limitNum), limit: limitNum },
  });
});

export const getAdminOrders = asyncHandler(async (req, res) => {
  const { status = '', paymentStatus = '', search = '' } = req.query;
  const filter = {};
  if (status && status !== 'all') filter.orderStatus = status;
  if (paymentStatus && paymentStatus !== 'all') filter.paymentStatus = paymentStatus;
  if (String(search).trim()) {
    const regex = new RegExp(escapeRegex(search, 100), 'i');
    filter.$or = [{ orderNumber: regex }, { 'shippingAddress.fullName': regex }, { 'shippingAddress.city': regex }];
  }

  const { page: pageNum, limit: limitNum, skip } = parsePaginationParams(req.query, {
    defaultPage: 1,
    defaultLimit: 20,
    maxLimit: 100,
  });

  const [orders, total] = await Promise.all([
    Order.find(filter)
      .populate('user', 'name email phone')
      .populate('payment', 'transactionId method status maskedReference paidAt isDemo')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limitNum),
    Order.countDocuments(filter),
  ]);

  res.status(200).json({
    success: true,
    orders,
    pagination: { total, page: pageNum, pages: Math.ceil(total / limitNum), limit: limitNum },
  });
});

export const updateAdminOrderStatus = asyncHandler(async (req, res) => {
  assertValidObjectId(req.params.id, 'order ID');
  assertAllowedBodyFields(req.body, [
    'orderStatus',
    'paymentStatus',
    'refundVerification',
    'trackingNumber',
    'courierName',
    'note',
  ]);

  const {
    orderStatus,
    paymentStatus,
    refundVerification,
    trackingNumber,
    courierName,
    note = '',
  } = req.body;

  if (orderStatus === 'cancelled') {
    await ensureSafeForUnpaidOrderCancellation(req.params.id, req.user._id);
  }

  const populated = await updateAdminOrderTransactional({
    orderId: req.params.id,
    actorUser: req.user,
    orderStatus,
    paymentStatus,
    refundVerification,
    trackingNumber,
    courierName,
    note,
  });

  res.status(200).json({
    success: true,
    message: 'Order updated successfully.',
    order: populated,
  });
});

export const getAdminCustomers = asyncHandler(async (req, res) => {
  const { search = '' } = req.query;
  const filter = { role: 'customer' };
  if (String(search).trim()) {
    const regex = new RegExp(escapeRegex(search, 100), 'i');
    filter.$or = [{ name: regex }, { email: regex }, { phone: regex }];
  }

  const customers = await User.find(filter)
    .select('-password -resetPasswordToken -resetPasswordExpire -tokenVersion -__v')
    .sort({ createdAt: -1 })
    .lean();
  const orderStats = await Order.aggregate([
    { $match: { orderStatus: { $ne: 'cancelled' } } },
    {
      $group: {
        _id: '$user',
        orderCount: { $sum: 1 },
        totalSpent: { $sum: '$totalAmount' },
        lastOrderAt: { $max: '$createdAt' },
      },
    },
  ]);

  const statsMap = new Map(orderStats.map((s) => [s._id.toString(), s]));
  const enriched = customers.map((c) => {
    const s = statsMap.get(c._id.toString());
    return {
      ...c,
      orderCount: s?.orderCount || 0,
      totalSpent: Math.round(s?.totalSpent || 0),
      lastOrderAt: s?.lastOrderAt || null,
    };
  });

  res.status(200).json({ success: true, customers: enriched });
});

export const getAdminCustomerDetails = asyncHandler(async (req, res) => {
  assertValidObjectId(req.params.id, 'customer ID');
  const customer = await User.findOne({ _id: req.params.id, role: 'customer' });
  if (!customer) throw new AppError('Customer not found.', 404);

  const [orders, customOrders] = await Promise.all([
    Order.find({ user: customer._id }).populate('payment').sort({ createdAt: -1 }),
    CustomOrder.find({ $or: [{ user: customer._id }, { email: customer.email }] }).sort({ createdAt: -1 }),
  ]);

  res.status(200).json({
    success: true,
    customer,
    orders,
    customOrders,
  });
});

export const toggleCustomerStatus = asyncHandler(async (req, res) => {
  assertValidObjectId(req.params.id, 'customer ID');
  if (req.body && Object.keys(req.body).length > 0) {
    assertAllowedBodyFields(req.body, ['isActive']);
  }
  const customer = await User.findOne({ _id: req.params.id, role: 'customer' });
  if (!customer) throw new AppError('Customer not found.', 404);

  const nextActive = req.body?.isActive !== undefined ? Boolean(req.body.isActive) : !customer.isActive;
  customer.isActive = nextActive;
  if (!nextActive) {
    customer.tokenVersion = Number(customer.tokenVersion || 0) + 1;
  }
  await customer.save({ validateBeforeSave: false });

  res.status(200).json({
    success: true,
    message: `Customer account ${customer.isActive ? 'activated' : 'deactivated'}.`,
    customer,
  });
});

export const getAdminCustomOrders = asyncHandler(async (req, res) => {
  const { status = '' } = req.query;
  const filter = status && status !== 'all' ? { status } : {};

  const customOrders = await CustomOrder.find(filter)
    .populate('user', 'name email phone')
    .sort({ createdAt: -1 });

  res.status(200).json({ success: true, customOrders });
});

export const updateAdminCustomOrder = asyncHandler(async (req, res) => {
  assertValidObjectId(req.params.id, 'custom request ID');
  assertAllowedBodyFields(req.body, ['status', 'adminNotes', 'quotation', 'note']);
  const { status, adminNotes, quotation, note = '' } = req.body;
  const customOrder = await CustomOrder.findById(req.params.id);
  if (!customOrder) throw new AppError('Custom design request not found.', 404);

  if (quotation && typeof quotation === 'object') {
    const qAmount =
      quotation.amount !== undefined
        ? parseStrictNumber(quotation.amount, { min: 1, max: 10_000_000, label: 'Quotation amount' })
        : customOrder.quotation?.amount;
    const qDays =
      quotation.estimatedDays !== undefined
        ? parseStrictPositiveInt(quotation.estimatedDays, { min: 1, max: 365, label: 'Estimated days' })
        : customOrder.quotation?.estimatedDays;
    customOrder.quotation = {
      amount: qAmount,
      estimatedDays: qDays,
      breakdown: quotation.breakdown !== undefined ? String(quotation.breakdown).slice(0, 1500) : customOrder.quotation?.breakdown || '',
      validUntil: quotation.validUntil ? new Date(quotation.validUntil) : customOrder.quotation?.validUntil,
      sentAt: new Date(),
    };
  }

  if (adminNotes !== undefined) {
    customOrder.adminNotes = String(adminNotes);
  }

  if (status) {
    if (!CUSTOM_ORDER_STATUSES.includes(status)) {
      throw new AppError(`Invalid status. Must be one of: ${CUSTOM_ORDER_STATUSES.join(', ')}`, 400);
    }
    customOrder.status = status;
    customOrder.statusHistory.push({
      status,
      note: note || `Status updated to "${status}" by DIORA Atelier.`,
      updatedAt: new Date(),
    });
  } else if (quotation?.amount && customOrder.status === 'Submitted') {
    customOrder.status = 'Quotation Sent';
    customOrder.statusHistory.push({
      status: 'Quotation Sent',
      note: note || `Atelier quotation of ₹${Number(quotation.amount).toLocaleString('en-IN')} sent.`,
      updatedAt: new Date(),
    });
  }

  await customOrder.save();
  sendCustomOrderUpdateEmail(customOrder).catch(() => {});

  res.status(200).json({
    success: true,
    message: 'Custom design request updated.',
    customOrder,
  });
});

export const getAdminPayments = asyncHandler(async (req, res) => {
  const { status = '', method = '' } = req.query;
  const filter = {};
  if (status && status !== 'all') filter.status = status;
  if (method && method !== 'all') filter.method = method;

  const payments = await Payment.find(filter)
    .populate('user', 'name email')
    .populate('order', 'orderNumber orderStatus totalAmount')
    .sort({ createdAt: -1 })
    .limit(100);

  res.status(200).json({ success: true, payments });
});

export const getAdminReviews = asyncHandler(async (req, res) => {
  const reviews = await Review.find()
    .populate('product', 'name sku images')
    .populate('user', 'name email')
    .sort({ createdAt: -1 })
    .limit(100);

  res.status(200).json({ success: true, reviews });
});

export const toggleReviewApproval = asyncHandler(async (req, res) => {
  assertValidObjectId(req.params.id, 'review ID');
  if (req.body && Object.keys(req.body).length > 0) {
    assertAllowedBodyFields(req.body, ['isApproved']);
  }
  const review = await Review.findById(req.params.id);
  if (!review) throw new AppError('Review not found.', 404);
  review.isApproved = req.body.isApproved !== undefined ? Boolean(req.body.isApproved) : !review.isApproved;
  await review.save();
  await Review.recalculateProductRating(review.product);

  res.status(200).json({ success: true, message: 'Review moderation updated.', review });
});

export const getAdminCoupons = asyncHandler(async (req, res) => {
  const coupons = await Coupon.find().sort({ createdAt: -1 });
  res.status(200).json({ success: true, coupons });
});

const COUPON_ALLOWED_FIELDS = [
  'code',
  'description',
  'discountType',
  'discountValue',
  'minOrderAmount',
  'maxDiscountAmount',
  'usageLimit',
  'expiresAt',
  'isActive',
];

export const createCoupon = asyncHandler(async (req, res) => {
  assertAllowedBodyFields(req.body, COUPON_ALLOWED_FIELDS);
  const { code, description, discountType = 'percentage', discountValue, minOrderAmount, maxDiscountAmount, usageLimit, expiresAt, isActive } = req.body;
  if (!code || discountValue === undefined || discountValue === '') {
    throw new AppError('Coupon code and discount value are required.', 400);
  }
  const cleanCode = String(code).toUpperCase().trim();
  if (!/^[A-Z0-9_-]{2,40}$/.test(cleanCode)) {
    throw new AppError('Coupon code must be 2-40 uppercase alphanumeric characters.', 400);
  }
  if (!['percentage', 'fixed'].includes(discountType)) {
    throw new AppError('Coupon discountType must be "percentage" or "fixed".', 400);
  }
  const maxVal = discountType === 'percentage' ? 100 : 1_000_000;
  const cleanDiscountValue = parseStrictNumber(discountValue, {
    min: 1,
    max: maxVal,
    label: 'Discount value',
  });
  const cleanMinOrder =
    minOrderAmount !== undefined && minOrderAmount !== ''
      ? parseStrictNumber(minOrderAmount, { min: 0, max: 10_000_000, label: 'Minimum order amount' })
      : 0;
  const cleanMaxDiscount =
    maxDiscountAmount !== undefined && maxDiscountAmount !== '' && maxDiscountAmount !== null
      ? parseStrictNumber(maxDiscountAmount, { min: 1, max: 1_000_000, label: 'Maximum discount amount' })
      : null;
  const cleanUsageLimit =
    usageLimit !== undefined && usageLimit !== '' && usageLimit !== null
      ? parseStrictPositiveInt(usageLimit, { min: 1, max: 1_000_000, label: 'Usage limit' })
      : null;

  const coupon = await Coupon.create({
    code: cleanCode,
    description: String(description || '').trim().slice(0, 300),
    discountType,
    discountValue: cleanDiscountValue,
    minOrderAmount: cleanMinOrder,
    maxDiscountAmount: cleanMaxDiscount,
    usageLimit: cleanUsageLimit,
    expiresAt: expiresAt ? new Date(expiresAt) : null,
    isActive: isActive !== undefined ? Boolean(isActive) : true,
  });

  res.status(201).json({ success: true, message: 'Coupon created.', coupon });
});

export const updateCoupon = asyncHandler(async (req, res) => {
  assertValidObjectId(req.params.id, 'coupon ID');
  assertAllowedBodyFields(req.body, COUPON_ALLOWED_FIELDS);

  const existing = await Coupon.findById(req.params.id);
  if (!existing) throw new AppError('Coupon not found.', 404);

  const nextType = req.body.discountType || existing.discountType;
  if (!['percentage', 'fixed'].includes(nextType)) {
    throw new AppError('Coupon discountType must be "percentage" or "fixed".', 400);
  }

  const updates = {};
  if (req.body.code !== undefined) {
    const cleanCode = String(req.body.code).toUpperCase().trim();
    if (!/^[A-Z0-9_-]{2,40}$/.test(cleanCode)) {
      throw new AppError('Coupon code must be 2-40 uppercase alphanumeric characters.', 400);
    }
    updates.code = cleanCode;
  }
  if (req.body.description !== undefined) updates.description = String(req.body.description).trim().slice(0, 300);
  if (req.body.discountType !== undefined) updates.discountType = nextType;
  if (req.body.discountValue !== undefined) {
    updates.discountValue = parseStrictNumber(req.body.discountValue, {
      min: 1,
      max: nextType === 'percentage' ? 100 : 1_000_000,
      label: 'Discount value',
    });
  }
  if (req.body.minOrderAmount !== undefined) {
    updates.minOrderAmount = parseStrictNumber(req.body.minOrderAmount, {
      min: 0,
      max: 10_000_000,
      label: 'Minimum order amount',
    });
  }
  if (req.body.maxDiscountAmount !== undefined) {
    updates.maxDiscountAmount =
      req.body.maxDiscountAmount === null || req.body.maxDiscountAmount === ''
        ? null
        : parseStrictNumber(req.body.maxDiscountAmount, { min: 1, max: 1_000_000, label: 'Max discount amount' });
  }
  if (req.body.usageLimit !== undefined) {
    updates.usageLimit =
      req.body.usageLimit === null || req.body.usageLimit === ''
        ? null
        : parseStrictPositiveInt(req.body.usageLimit, { min: 1, max: 1_000_000, label: 'Usage limit' });
  }
  if (req.body.expiresAt !== undefined) updates.expiresAt = req.body.expiresAt ? new Date(req.body.expiresAt) : null;
  if (req.body.isActive !== undefined) updates.isActive = Boolean(req.body.isActive);

  const coupon = await Coupon.findByIdAndUpdate(req.params.id, updates, {
    new: true,
    runValidators: true,
  });
  res.status(200).json({ success: true, message: 'Coupon updated.', coupon });
});

export const deleteCoupon = asyncHandler(async (req, res) => {
  assertValidObjectId(req.params.id, 'coupon ID');
  const coupon = await Coupon.findByIdAndDelete(req.params.id);
  if (!coupon) throw new AppError('Coupon not found.', 404);
  res.status(200).json({ success: true, message: 'Coupon deleted.' });
});

export const getAdminSettings = asyncHandler(async (req, res) => {
  const settings = await getStoreSettingsDoc();
  res.status(200).json({ success: true, settings });
});

export const updateAdminSettings = asyncHandler(async (req, res) => {
  const allowedFields = [
    'storeName',
    'tagline',
    'supportEmail',
    'supportPhone',
    'studioAddress',
    'freeShippingThreshold',
    'standardShippingFee',
    'taxRate',
    'announcementText',
    'promotionalBanners',
    'featuredProductIds',
    'socialLinks',
  ];
  assertAllowedBodyFields(req.body, allowedFields);
  const settings = await getStoreSettingsDoc();

  if (req.body.freeShippingThreshold !== undefined) {
    req.body.freeShippingThreshold = parseStrictNumber(req.body.freeShippingThreshold, {
      min: 0,
      max: 1_000_000,
      label: 'Free shipping threshold',
    });
  }
  if (req.body.standardShippingFee !== undefined) {
    req.body.standardShippingFee = parseStrictNumber(req.body.standardShippingFee, {
      min: 0,
      max: 100_000,
      label: 'Standard shipping fee',
    });
  }
  if (req.body.taxRate !== undefined) {
    req.body.taxRate = parseStrictNumber(req.body.taxRate, { min: 0, max: 28, label: 'Tax rate' });
  }

  for (const field of allowedFields) {
    if (req.body[field] !== undefined) {
      settings[field] = req.body[field];
    }
  }

  await settings.save();
  res.status(200).json({ success: true, message: 'Store settings saved.', settings });
});

export const uploadAdminImage = asyncHandler(async (req, res) => {
  try {
    if (!req.file) {
      throw new AppError('No image file uploaded.', 400);
    }
    const saved = await persistUploadedFile(req.file, 'products');
    res.status(201).json({
      success: true,
      image: saved,
    });
  } catch (err) {
    await cleanupUploadedFiles(req.file ? [req.file] : []);
    throw err;
  }
});

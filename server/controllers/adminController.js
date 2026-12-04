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
import { persistUploadedFile } from '../middleware/uploadMiddleware.js';
import { sendCustomOrderUpdateEmail } from '../services/emailService.js';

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
        { $match: { status: { $in: ['success', 'initiated'] } } },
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
  const { search = '', category = '', availability = '', page = 1, limit = 25 } = req.query;
  const filter = {};

  if (category && category !== 'all') filter.category = category;
  if (availability && availability !== 'all') filter.availability = availability;
  if (search.trim()) {
    const regex = new RegExp(search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ name: regex }, { sku: regex }, { tags: regex }];
  }

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 25));

  const [products, total] = await Promise.all([
    Product.find(filter)
      .populate('category', 'name slug')
      .sort({ createdAt: -1 })
      .skip((pageNum - 1) * limitNum)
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
  const { status = '', paymentStatus = '', search = '', page = 1, limit = 20 } = req.query;
  const filter = {};
  if (status && status !== 'all') filter.orderStatus = status;
  if (paymentStatus && paymentStatus !== 'all') filter.paymentStatus = paymentStatus;
  if (search.trim()) {
    const regex = new RegExp(search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ orderNumber: regex }, { 'shippingAddress.fullName': regex }, { 'shippingAddress.city': regex }];
  }

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));

  const [orders, total] = await Promise.all([
    Order.find(filter)
      .populate('user', 'name email phone')
      .populate('payment', 'transactionId method status maskedReference paidAt isDemo')
      .sort({ createdAt: -1 })
      .skip((pageNum - 1) * limitNum)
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
  const { orderStatus, paymentStatus, trackingNumber, courierName, note = '' } = req.body;
  const order = await Order.findById(req.params.id);
  if (!order) throw new AppError('Order not found.', 404);

  const prevStatus = order.orderStatus;

  if (orderStatus) {
    const validStatuses = ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled'];
    if (!validStatuses.includes(orderStatus)) {
      throw new AppError('Invalid order status.', 400);
    }
    order.orderStatus = orderStatus;
    order.statusHistory.push({
      status: orderStatus,
      note: note || `Order status updated to ${orderStatus} by admin.`,
      updatedAt: new Date(),
      updatedBy: req.user._id,
    });

    if (orderStatus === 'cancelled' && prevStatus !== 'cancelled') {
      order.cancelledAt = new Date();
      order.cancelReason = note || 'Cancelled by admin';
      for (const item of order.items) {
        await Product.findByIdAndUpdate(item.product, {
          $inc: { stock: item.quantity, salesCount: -item.quantity },
        });
      }
    }

    if (orderStatus === 'delivered' && order.paymentMethod === 'COD' && order.paymentStatus === 'pending') {
      order.paymentStatus = 'paid';
      if (order.payment) {
        await Payment.findByIdAndUpdate(order.payment, { status: 'success', paidAt: new Date() });
      }
    }
  }

  if (paymentStatus && ['pending', 'paid', 'failed', 'refunded'].includes(paymentStatus)) {
    order.paymentStatus = paymentStatus;
  }
  if (trackingNumber !== undefined) order.trackingNumber = String(trackingNumber).trim();
  if (courierName !== undefined) order.courierName = String(courierName).trim();

  await order.save();
  const populated = await Order.findById(order._id)
    .populate('user', 'name email phone')
    .populate('payment');

  res.status(200).json({
    success: true,
    message: 'Order updated successfully.',
    order: populated,
  });
});

export const getAdminCustomers = asyncHandler(async (req, res) => {
  const { search = '' } = req.query;
  const filter = { role: 'customer' };
  if (search.trim()) {
    const regex = new RegExp(search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ name: regex }, { email: regex }, { phone: regex }];
  }

  const customers = await User.find(filter).sort({ createdAt: -1 }).lean();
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
  const customer = await User.findById(req.params.id);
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
  const customer = await User.findOne({ _id: req.params.id, role: 'customer' });
  if (!customer) throw new AppError('Customer not found.', 404);

  customer.isActive = req.body.isActive !== undefined ? Boolean(req.body.isActive) : !customer.isActive;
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
  const { status, adminNotes, quotation, note = '' } = req.body;
  const customOrder = await CustomOrder.findById(req.params.id);
  if (!customOrder) throw new AppError('Custom design request not found.', 404);

  if (quotation && typeof quotation === 'object') {
    customOrder.quotation = {
      amount: quotation.amount !== undefined ? Number(quotation.amount) : customOrder.quotation?.amount,
      estimatedDays:
        quotation.estimatedDays !== undefined ? Number(quotation.estimatedDays) : customOrder.quotation?.estimatedDays,
      breakdown: quotation.breakdown !== undefined ? String(quotation.breakdown) : customOrder.quotation?.breakdown || '',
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

export const createCoupon = asyncHandler(async (req, res) => {
  const { code, description, discountType, discountValue, minOrderAmount, maxDiscountAmount, usageLimit, expiresAt, isActive } = req.body;
  if (!code || !discountValue) throw new AppError('Coupon code and discount value are required.', 400);

  const coupon = await Coupon.create({
    code: String(code).toUpperCase().trim(),
    description: description || '',
    discountType: discountType || 'percentage',
    discountValue: Number(discountValue),
    minOrderAmount: Number(minOrderAmount || 0),
    maxDiscountAmount: maxDiscountAmount ? Number(maxDiscountAmount) : null,
    usageLimit: usageLimit ? Number(usageLimit) : null,
    expiresAt: expiresAt ? new Date(expiresAt) : null,
    isActive: isActive !== undefined ? Boolean(isActive) : true,
  });

  res.status(201).json({ success: true, message: 'Coupon created.', coupon });
});

export const updateCoupon = asyncHandler(async (req, res) => {
  const allowedFields = [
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
  const updates = {};
  for (const field of allowedFields) {
    if (req.body[field] !== undefined) {
      updates[field] =
        field === 'code' ? String(req.body[field]).toUpperCase().trim() : req.body[field];
    }
  }

  const coupon = await Coupon.findByIdAndUpdate(req.params.id, updates, {
    new: true,
    runValidators: true,
  });
  if (!coupon) throw new AppError('Coupon not found.', 404);
  res.status(200).json({ success: true, message: 'Coupon updated.', coupon });
});

export const deleteCoupon = asyncHandler(async (req, res) => {
  const coupon = await Coupon.findByIdAndDelete(req.params.id);
  if (!coupon) throw new AppError('Coupon not found.', 404);
  res.status(200).json({ success: true, message: 'Coupon deleted.' });
});

export const getAdminSettings = asyncHandler(async (req, res) => {
  const settings = await getStoreSettingsDoc();
  res.status(200).json({ success: true, settings });
});

export const updateAdminSettings = asyncHandler(async (req, res) => {
  const settings = await getStoreSettingsDoc();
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

  for (const field of allowedFields) {
    if (req.body[field] !== undefined) {
      settings[field] = req.body[field];
    }
  }

  await settings.save();
  res.status(200).json({ success: true, message: 'Store settings saved.', settings });
});

export const uploadAdminImage = asyncHandler(async (req, res) => {
  if (!req.file) {
    throw new AppError('No image file uploaded.', 400);
  }
  const saved = await persistUploadedFile(req.file, 'products');
  res.status(201).json({
    success: true,
    image: saved,
  });
});

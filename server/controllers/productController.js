import mongoose from 'mongoose';
import Product from '../models/Product.js';
import Category from '../models/Category.js';
import Review from '../models/Review.js';
import AppError from '../utils/AppError.js';
import asyncHandler from '../utils/asyncHandler.js';
import { persistUploadedFile } from '../middleware/uploadMiddleware.js';

export const getProducts = asyncHandler(async (req, res) => {
  const {
    category,
    search,
    minPrice,
    maxPrice,
    sort = 'newest',
    featured,
    bestSeller,
    bestSellers,
    newArrival,
    newArrivals,
    customizable,
    availability,
    tag,
    page = 1,
    limit = 12,
  } = req.query;

  const filter = { isActive: true };

  if (category && category !== 'all') {
    if (mongoose.Types.ObjectId.isValid(category)) {
      filter.category = category;
    } else {
      const catDoc = await Category.findOne({
        $or: [{ slug: String(category).toLowerCase() }, { name: new RegExp(`^${String(category)}$`, 'i') }],
      });
      if (catDoc) {
        filter.category = catDoc._id;
      } else {
        return res.status(200).json({
          success: true,
          products: [],
          pagination: { total: 0, page: 1, pages: 0, limit: Number(limit) },
        });
      }
    }
  }

  if (minPrice !== undefined || maxPrice !== undefined) {
    filter.price = {};
    if (minPrice !== undefined && minPrice !== '') filter.price.$gte = Number(minPrice);
    if (maxPrice !== undefined && maxPrice !== '') filter.price.$lte = Number(maxPrice);
  }

  if (featured === 'true') filter.featured = true;
  if (bestSeller === 'true' || bestSellers === 'true') filter.isBestSeller = true;
  if (newArrival === 'true' || newArrivals === 'true') filter.isNewArrival = true;
  if (customizable === 'true') filter.customizable = true;
  if (availability && availability !== 'all') filter.availability = availability;
  if (tag) filter.tags = { $in: [new RegExp(String(tag), 'i')] };

  if (search && String(search).trim()) {
    const regex = new RegExp(String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [
      { name: regex },
      { description: regex },
      { sku: regex },
      { tags: regex },
      { materials: regex },
    ];
  }

  let sortOption = { createdAt: -1 };
  switch (sort) {
    case 'price_asc':
      sortOption = { price: 1 };
      break;
    case 'price_desc':
      sortOption = { price: -1 };
      break;
    case 'popular':
      sortOption = { salesCount: -1, ratingsAverage: -1 };
      break;
    case 'rating':
      sortOption = { ratingsAverage: -1, ratingsCount: -1 };
      break;
    case 'newest':
    default:
      sortOption = { createdAt: -1 };
      break;
  }

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 12));
  const skip = (pageNum - 1) * limitNum;

  const [products, total] = await Promise.all([
    Product.find(filter)
      .populate('category', 'name slug')
      .sort(sortOption)
      .skip(skip)
      .limit(limitNum),
    Product.countDocuments(filter),
  ]);

  res.status(200).json({
    success: true,
    products,
    pagination: {
      total,
      page: pageNum,
      pages: Math.ceil(total / limitNum),
      limit: limitNum,
    },
  });
});

export const getProductById = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const query = mongoose.Types.ObjectId.isValid(id)
    ? { _id: id }
    : { slug: String(id).toLowerCase() };

  const product = await Product.findOne(query).populate('category', 'name slug description');
  if (!product) {
    throw new AppError('Product not found.', 404);
  }

  const [relatedProducts, reviews] = await Promise.all([
    Product.find({
      category: product.category?._id || product.category,
      _id: { $ne: product._id },
      isActive: true,
    })
      .populate('category', 'name slug')
      .sort({ isBestSeller: -1, salesCount: -1 })
      .limit(4),
    Review.find({ product: product._id, isApproved: true })
      .sort({ createdAt: -1 })
      .limit(20),
  ]);

  res.status(200).json({
    success: true,
    product,
    relatedProducts,
    reviews,
  });
});

const parseArrayField = (val) => {
  if (!val) return [];
  if (Array.isArray(val)) return val;
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      return val
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    }
  }
  return [];
};

export const createProduct = asyncHandler(async (req, res) => {
  const body = { ...req.body };

  const uploadedImages = [];
  if (req.files && req.files.length > 0) {
    for (const file of req.files) {
      const saved = await persistUploadedFile(file, 'products');
      if (saved) uploadedImages.push({ url: saved.url, alt: body.name || 'DIORA Jewellery', publicId: saved.publicId });
    }
  }

  let bodyImages = [];
  if (body.images) {
    const parsed = parseArrayField(body.images);
    bodyImages = parsed
      .map((img) =>
        typeof img === 'string'
          ? { url: img.trim(), alt: body.name || 'DIORA Jewellery' }
          : img?.url
          ? { url: img.url.trim(), alt: img.alt || body.name || 'DIORA Jewellery', publicId: img.publicId || '' }
          : null
      )
      .filter(Boolean);
  }

  const images = [...uploadedImages, ...bodyImages];
  if (images.length === 0) {
    throw new AppError('Please provide at least one product image.', 400);
  }

  const categoryDoc = mongoose.Types.ObjectId.isValid(body.category)
    ? await Category.findById(body.category)
    : await Category.findOne({ $or: [{ slug: body.category }, { name: body.category }] });

  if (!categoryDoc) {
    throw new AppError('Selected category does not exist.', 400);
  }

  const materials = parseArrayField(body.materials);
  const tags = parseArrayField(body.tags);
  const rawColors = parseArrayField(body.colors);
  const colors = rawColors.map((c) =>
    typeof c === 'string' ? { name: c, hex: '#B89A65' } : { name: c.name, hex: c.hex || '#B89A65' }
  );

  const product = await Product.create({
    name: body.name,
    sku: body.sku,
    category: categoryDoc._id,
    description: body.description,
    shortDescription: body.shortDescription || '',
    price: Number(body.price),
    discountPrice: body.discountPrice ? Number(body.discountPrice) : null,
    images,
    stock: Number(body.stock ?? 10),
    availability: body.availability || 'in_stock',
    materials,
    colors,
    tags,
    featured: body.featured === true || body.featured === 'true',
    isBestSeller: body.isBestSeller === true || body.isBestSeller === 'true',
    isNewArrival: body.isNewArrival === true || body.isNewArrival === 'true',
    customizable: body.customizable === true || body.customizable === 'true',
    customizationNote: body.customizationNote || '',
    weight: body.weight || '',
    dimensions: body.dimensions || '',
    careInstructions: body.careInstructions || undefined,
    isActive: body.isActive === undefined ? true : body.isActive === true || body.isActive === 'true',
  });

  const populated = await product.populate('category', 'name slug');

  res.status(201).json({
    success: true,
    message: 'Product created successfully.',
    product: populated,
  });
});

export const updateProduct = asyncHandler(async (req, res) => {
  const product = await Product.findById(req.params.id);
  if (!product) {
    throw new AppError('Product not found.', 404);
  }

  const body = { ...req.body };

  if (body.category) {
    const categoryDoc = mongoose.Types.ObjectId.isValid(body.category)
      ? await Category.findById(body.category)
      : await Category.findOne({ $or: [{ slug: body.category }, { name: body.category }] });
    if (!categoryDoc) throw new AppError('Invalid category.', 400);
    product.category = categoryDoc._id;
  }

  const uploadedImages = [];
  if (req.files && req.files.length > 0) {
    for (const file of req.files) {
      const saved = await persistUploadedFile(file, 'products');
      if (saved) uploadedImages.push({ url: saved.url, alt: body.name || product.name, publicId: saved.publicId });
    }
  }

  if (body.images !== undefined || uploadedImages.length > 0) {
    const parsed = body.images ? parseArrayField(body.images) : product.images;
    const normalized = parsed
      .map((img) =>
        typeof img === 'string'
          ? { url: img.trim(), alt: body.name || product.name }
          : img?.url
          ? { url: img.url.trim(), alt: img.alt || body.name || product.name, publicId: img.publicId || '' }
          : null
      )
      .filter(Boolean);
    const merged = [...normalized, ...uploadedImages];
    if (merged.length > 0) product.images = merged;
  }

  const scalarFields = [
    'name',
    'sku',
    'description',
    'shortDescription',
    'availability',
    'customizationNote',
    'weight',
    'dimensions',
    'careInstructions',
  ];
  for (const field of scalarFields) {
    if (body[field] !== undefined) product[field] = body[field];
  }

  if (body.price !== undefined) product.price = Number(body.price);
  if (body.discountPrice !== undefined) {
    product.discountPrice = body.discountPrice === '' || body.discountPrice === null || Number(body.discountPrice) === 0
      ? null
      : Number(body.discountPrice);
  }
  if (body.stock !== undefined) product.stock = Number(body.stock);

  const boolFields = ['featured', 'isBestSeller', 'isNewArrival', 'customizable', 'isActive'];
  for (const field of boolFields) {
    if (body[field] !== undefined) {
      product[field] = body[field] === true || body[field] === 'true';
    }
  }

  if (body.materials !== undefined) product.materials = parseArrayField(body.materials);
  if (body.tags !== undefined) product.tags = parseArrayField(body.tags);
  if (body.colors !== undefined) {
    product.colors = parseArrayField(body.colors).map((c) =>
      typeof c === 'string' ? { name: c, hex: '#B89A65' } : { name: c.name, hex: c.hex || '#B89A65' }
    );
  }

  await product.save();
  const populated = await product.populate('category', 'name slug');

  res.status(200).json({
    success: true,
    message: 'Product updated successfully.',
    product: populated,
  });
});

export const deleteProduct = asyncHandler(async (req, res) => {
  const product = await Product.findByIdAndDelete(req.params.id);
  if (!product) {
    throw new AppError('Product not found.', 404);
  }

  res.status(200).json({
    success: true,
    message: 'Product deleted successfully.',
  });
});

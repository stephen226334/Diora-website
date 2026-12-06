import mongoose from 'mongoose';
import Product from '../models/Product.js';
import Category from '../models/Category.js';
import Review from '../models/Review.js';
import AppError from '../utils/AppError.js';
import asyncHandler from '../utils/asyncHandler.js';
import { persistUploadedFile, cleanupUploadedFiles } from '../middleware/uploadMiddleware.js';
import {
  assertAllowedBodyFields,
  assertSafeImageUrl,
  assertValidObjectId,
  escapeRegex,
  parsePaginationParams,
  parseStrictNumber,
  parseStrictPositiveInt,
} from '../utils/validation.js';

const ALLOWED_PRODUCT_SORTS = new Set(['newest', 'price_asc', 'price_desc', 'popular', 'rating']);
const ALLOWED_AVAILABILITY = new Set(['all', 'in_stock', 'low_stock', 'out_of_stock', 'made_to_order']);
const PRODUCT_BODY_FIELDS = [
  'name',
  'sku',
  'category',
  'description',
  'shortDescription',
  'price',
  'discountPrice',
  'images',
  'stock',
  'availability',
  'materials',
  'colors',
  'tags',
  'featured',
  'isBestSeller',
  'isNewArrival',
  'customizable',
  'customizationNote',
  'weight',
  'dimensions',
  'careInstructions',
  'isActive',
];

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

  if (sort && !ALLOWED_PRODUCT_SORTS.has(String(sort))) {
    throw new AppError(
      `Invalid sort option "${sort}". Allowed values: ${Array.from(ALLOWED_PRODUCT_SORTS).join(', ')}.`,
      400
    );
  }
  if (availability && !ALLOWED_AVAILABILITY.has(String(availability))) {
    throw new AppError('Invalid availability filter.', 400);
  }

  const { page: pageNum, limit: limitNum, skip } = parsePaginationParams(req.query, {
    defaultPage: 1,
    defaultLimit: 12,
    maxLimit: 100,
  });

  const filter = { isActive: true };

  if (category && category !== 'all') {
    if (mongoose.Types.ObjectId.isValid(category)) {
      filter.category = category;
    } else {
      const safeCatRegex = new RegExp(`^${escapeRegex(category, 80)}$`, 'i');
      const catDoc = await Category.findOne({
        $or: [{ slug: String(category).toLowerCase().trim() }, { name: safeCatRegex }],
      });
      if (catDoc) {
        filter.category = catDoc._id;
      } else {
        return res.status(200).json({
          success: true,
          products: [],
          pagination: { total: 0, page: pageNum, pages: 0, limit: limitNum },
        });
      }
    }
  }

  if (minPrice !== undefined || maxPrice !== undefined) {
    filter.price = {};
    if (minPrice !== undefined && minPrice !== '') {
      filter.price.$gte = parseStrictNumber(minPrice, { min: 0, max: 10_000_000, label: 'minPrice' });
    }
    if (maxPrice !== undefined && maxPrice !== '') {
      filter.price.$lte = parseStrictNumber(maxPrice, { min: 0, max: 10_000_000, label: 'maxPrice' });
    }
    if (
      filter.price.$gte !== undefined &&
      filter.price.$lte !== undefined &&
      filter.price.$gte > filter.price.$lte
    ) {
      throw new AppError('minPrice cannot exceed maxPrice.', 400);
    }
    if (Object.keys(filter.price).length === 0) delete filter.price;
  }

  if (featured === 'true') filter.featured = true;
  if (bestSeller === 'true' || bestSellers === 'true') filter.isBestSeller = true;
  if (newArrival === 'true' || newArrivals === 'true') filter.isNewArrival = true;
  if (customizable === 'true') filter.customizable = true;
  if (availability && availability !== 'all') filter.availability = availability;
  if (tag) filter.tags = { $in: [new RegExp(escapeRegex(tag, 60), 'i')] };

  if (search && String(search).trim()) {
    const regex = new RegExp(escapeRegex(search, 100), 'i');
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

  const [products, total] = await Promise.all([
    Product.find(filter)
      .select('-__v')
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
  try {
    assertAllowedBodyFields(req.body, PRODUCT_BODY_FIELDS);
    const body = { ...req.body };

    const priceNum = parseStrictNumber(body.price, { min: 1, max: 10_000_000, label: 'Price' });
    let discountNum = null;
    if (body.discountPrice !== undefined && body.discountPrice !== '' && body.discountPrice !== null) {
      discountNum = parseStrictNumber(body.discountPrice, {
        min: 1,
        max: priceNum - 1,
        label: 'Discount price',
      });
    }
    const stockNum =
      body.stock !== undefined && body.stock !== ''
        ? parseStrictPositiveInt(body.stock, { min: 0, max: 100_000, label: 'Stock' })
        : 10;

    if (
      body.availability &&
      !['in_stock', 'low_stock', 'out_of_stock', 'made_to_order'].includes(String(body.availability))
    ) {
      throw new AppError('Invalid product availability status.', 400);
    }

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
        .map((img) => {
          const rawUrl = typeof img === 'string' ? img : img?.url;
          if (!rawUrl) return null;
          const safeUrl = assertSafeImageUrl(rawUrl, 'Product image URL');
          return typeof img === 'string'
            ? { url: safeUrl, alt: body.name || 'DIORA Jewellery' }
            : { url: safeUrl, alt: img.alt || body.name || 'DIORA Jewellery', publicId: img.publicId || '' };
        })
        .filter(Boolean);
    }

    const images = [...uploadedImages, ...bodyImages];
    if (images.length === 0) {
      throw new AppError('Please provide at least one product image.', 400);
    }

    const categoryDoc = mongoose.Types.ObjectId.isValid(body.category)
      ? await Category.findById(body.category)
      : await Category.findOne({ $or: [{ slug: String(body.category || '').toLowerCase() }, { name: String(body.category || '') }] });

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
      price: priceNum,
      discountPrice: discountNum,
      images,
      stock: stockNum,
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
  } catch (err) {
    await cleanupUploadedFiles(req.files);
    throw err;
  }
});

export const updateProduct = asyncHandler(async (req, res) => {
  try {
    assertValidObjectId(req.params.id, 'product ID');
    assertAllowedBodyFields(req.body, PRODUCT_BODY_FIELDS);

    const product = await Product.findById(req.params.id);
    if (!product) {
      throw new AppError('Product not found.', 404);
    }

    const body = { ...req.body };

    if (body.price !== undefined) {
      product.price = parseStrictNumber(body.price, { min: 1, max: 10_000_000, label: 'Price' });
    }
    if (body.discountPrice !== undefined) {
      if (body.discountPrice === '' || body.discountPrice === null || Number(body.discountPrice) === 0) {
        product.discountPrice = null;
      } else {
        product.discountPrice = parseStrictNumber(body.discountPrice, {
          min: 1,
          max: product.price - 1,
          label: 'Discount price',
        });
      }
    }
    if (body.stock !== undefined) {
      const nextStock = parseStrictPositiveInt(body.stock, { min: 0, max: 100_000, label: 'Stock' });
      const activeReserved = Number(product.reservedStock || 0);
      if (product.availability !== 'made_to_order' && nextStock < activeReserved) {
        throw new AppError(
          `Cannot set stock below ${activeReserved} currently reserved unit(s).`,
          409
        );
      }
      product.stock = nextStock;
    }

    if (body.category) {
      const categoryDoc = mongoose.Types.ObjectId.isValid(body.category)
        ? await Category.findById(body.category)
        : await Category.findOne({ $or: [{ slug: String(body.category).toLowerCase() }, { name: String(body.category) }] });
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
        .map((img) => {
          const rawUrl = typeof img === 'string' ? img : img?.url;
          if (!rawUrl) return null;
          const safeUrl = assertSafeImageUrl(rawUrl, 'Product image URL');
          return typeof img === 'string'
            ? { url: safeUrl, alt: body.name || product.name }
            : { url: safeUrl, alt: img.alt || body.name || product.name, publicId: img.publicId || '' };
        })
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
  } catch (err) {
    await cleanupUploadedFiles(req.files);
    throw err;
  }
});

export const deleteProduct = asyncHandler(async (req, res) => {
  assertValidObjectId(req.params.id, 'product ID');
  const product = await Product.findByIdAndDelete(req.params.id);
  if (!product) {
    throw new AppError('Product not found.', 404);
  }

  res.status(200).json({
    success: true,
    message: 'Product deleted successfully.',
  });
});

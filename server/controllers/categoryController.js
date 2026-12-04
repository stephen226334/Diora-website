import mongoose from 'mongoose';
import Category from '../models/Category.js';
import Product from '../models/Product.js';
import AppError from '../utils/AppError.js';
import asyncHandler from '../utils/asyncHandler.js';

export const getCategories = asyncHandler(async (req, res) => {
  const includeInactive = req.query.all === 'true' && req.user?.role === 'admin';
  const filter = includeInactive ? {} : { isActive: true };

  const categories = await Category.find(filter)
    .populate('productCount')
    .sort({ displayOrder: 1, name: 1 });

  res.status(200).json({
    success: true,
    categories,
  });
});

export const getCategoryById = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const query = mongoose.Types.ObjectId.isValid(id)
    ? { _id: id }
    : { slug: String(id).toLowerCase() };

  const category = await Category.findOne(query).populate('productCount');
  if (!category) {
    throw new AppError('Category not found.', 404);
  }

  res.status(200).json({
    success: true,
    category,
  });
});

export const createCategory = asyncHandler(async (req, res) => {
  const { name, description, tagline, image, bannerImage, displayOrder, featured, isActive } = req.body;
  if (!name || !image) {
    throw new AppError('Category name and image are required.', 400);
  }

  const category = await Category.create({
    name,
    description: description || '',
    tagline: tagline || '',
    image,
    bannerImage: bannerImage || image,
    displayOrder: Number(displayOrder ?? 0),
    featured: featured !== undefined ? Boolean(featured) : true,
    isActive: isActive !== undefined ? Boolean(isActive) : true,
  });

  res.status(201).json({
    success: true,
    message: 'Category created successfully.',
    category,
  });
});

export const updateCategory = asyncHandler(async (req, res) => {
  const category = await Category.findById(req.params.id);
  if (!category) {
    throw new AppError('Category not found.', 404);
  }

  const fields = ['name', 'description', 'tagline', 'image', 'bannerImage', 'displayOrder', 'featured', 'isActive'];
  for (const field of fields) {
    if (req.body[field] !== undefined) {
      category[field] = req.body[field];
    }
  }

  await category.save();

  res.status(200).json({
    success: true,
    message: 'Category updated successfully.',
    category,
  });
});

export const deleteCategory = asyncHandler(async (req, res) => {
  const category = await Category.findById(req.params.id);
  if (!category) {
    throw new AppError('Category not found.', 404);
  }

  const linkedProducts = await Product.countDocuments({ category: category._id });
  if (linkedProducts > 0) {
    throw new AppError(
      `Cannot delete "${category.name}" while ${linkedProducts} product(s) belong to it. Reassign or remove them first.`,
      400
    );
  }

  await category.deleteOne();

  res.status(200).json({
    success: true,
    message: 'Category deleted successfully.',
  });
});

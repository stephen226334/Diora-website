import mongoose from 'mongoose';
import { slugify } from '../utils/helpers.js';

const productImageSchema = new mongoose.Schema(
  {
    url: { type: String, required: true },
    alt: { type: String, default: '' },
    publicId: { type: String, default: '' },
  },
  { _id: false }
);

const colorSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    hex: { type: String, default: '#B89A65' },
  },
  { _id: false }
);

const productSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Product name is required'],
      trim: true,
      maxlength: [140, 'Product name cannot exceed 140 characters'],
    },
    slug: {
      type: String,
      unique: true,
      lowercase: true,
      index: true,
    },
    sku: {
      type: String,
      required: [true, 'Product SKU is required'],
      unique: true,
      uppercase: true,
      trim: true,
      index: true,
    },
    category: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Category',
      required: [true, 'Category is required'],
      index: true,
    },
    description: {
      type: String,
      required: [true, 'Product description is required'],
      trim: true,
    },
    shortDescription: {
      type: String,
      trim: true,
      default: '',
    },
    price: {
      type: Number,
      required: [true, 'Product price is required'],
      min: [1, 'Price must be greater than 0'],
      index: true,
    },
    discountPrice: {
      type: Number,
      default: null,
      validate: {
        validator: function (val) {
          if (val === null || val === undefined || val === 0) return true;
          return val < this.price;
        },
        message: 'Discount price must be lower than regular price',
      },
    },
    images: {
      type: [productImageSchema],
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length > 0,
        message: 'At least one product image is required',
      },
    },
    stock: {
      type: Number,
      required: true,
      min: [0, 'Stock cannot be negative'],
      default: 10,
    },
    reservedStock: {
      type: Number,
      default: 0,
      min: [0, 'Reserved stock cannot be negative'],
    },
    availability: {
      type: String,
      enum: ['in_stock', 'low_stock', 'out_of_stock', 'made_to_order'],
      default: 'in_stock',
      index: true,
    },
    materials: {
      type: [String],
      default: [],
    },
    colors: {
      type: [colorSchema],
      default: [],
    },
    tags: {
      type: [String],
      default: [],
    },
    featured: {
      type: Boolean,
      default: false,
      index: true,
    },
    isBestSeller: {
      type: Boolean,
      default: false,
      index: true,
    },
    isNewArrival: {
      type: Boolean,
      default: false,
      index: true,
    },
    customizable: {
      type: Boolean,
      default: false,
    },
    customizationNote: {
      type: String,
      default: '',
    },
    weight: {
      type: String,
      default: '',
    },
    dimensions: {
      type: String,
      default: '',
    },
    careInstructions: {
      type: String,
      default:
        'Store in the DIORA soft velvet pouch away from moisture, perfumes, and direct sprays. Wipe gently with a dry microfibre cloth after wear.',
    },
    ratingsAverage: {
      type: Number,
      default: 4.8,
      min: 0,
      max: 5,
    },
    ratingsCount: {
      type: Number,
      default: 0,
    },
    salesCount: {
      type: Number,
      default: 0,
      index: true,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

productSchema.index({ name: 'text', description: 'text', tags: 'text', materials: 'text', sku: 'text' });
productSchema.index({ createdAt: -1 });
productSchema.index({ category: 1, price: 1 });

productSchema.virtual('effectivePrice').get(function () {
  return this.discountPrice && this.discountPrice > 0 && this.discountPrice < this.price
    ? this.discountPrice
    : this.price;
});

productSchema.virtual('discountPercentage').get(function () {
  if (!this.discountPrice || this.discountPrice >= this.price) return 0;
  return Math.round(((this.price - this.discountPrice) / this.price) * 100);
});

productSchema.virtual('availableStock').get(function () {
  if (this.availability === 'made_to_order') return Number.MAX_SAFE_INTEGER;
  return Math.max(0, Number(this.stock || 0) - Number(this.reservedStock || 0));
});

productSchema.pre('validate', function (next) {
  if (this.name && (!this.slug || this.isModified('name'))) {
    this.slug = `${slugify(this.name)}-${slugify(this.sku || '')}`.replace(/-+$/, '');
  }
  if (this.availability !== 'made_to_order') {
    const available = Math.max(0, Number(this.stock || 0) - Number(this.reservedStock || 0));
    if (available <= 0) {
      this.availability = 'out_of_stock';
    } else if (available <= 5) {
      this.availability = 'low_stock';
    } else {
      this.availability = 'in_stock';
    }
  }
  next();
});

const Product = mongoose.model('Product', productSchema);
export default Product;

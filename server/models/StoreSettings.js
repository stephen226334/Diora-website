import mongoose from 'mongoose';

const bannerSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    subtitle: { type: String, default: '', trim: true },
    ctaText: { type: String, default: 'Explore Collection', trim: true },
    ctaLink: { type: String, default: '/shop', trim: true },
    image: { type: String, default: '' },
    isActive: { type: Boolean, default: true },
  },
  { _id: true }
);

const storeSettingsSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      default: 'default',
      unique: true,
      immutable: true,
    },
    storeName: {
      type: String,
      default: 'DIORA',
      trim: true,
    },
    tagline: {
      type: String,
      default: 'Handcrafted Jewellery & Bespoke Accessories',
      trim: true,
    },
    supportEmail: {
      type: String,
      default: 'atelier@diora.luxury',
      trim: true,
    },
    supportPhone: {
      type: String,
      default: '+91 98204 71290',
      trim: true,
    },
    studioAddress: {
      type: String,
      default: '14 Kala Ghoda Courtyard, Fort, Mumbai, Maharashtra 400001, India',
      trim: true,
    },
    currency: {
      type: String,
      default: 'INR',
    },
    currencySymbol: {
      type: String,
      default: '₹',
    },
    freeShippingThreshold: {
      type: Number,
      default: 2499,
      min: 0,
    },
    standardShippingFee: {
      type: Number,
      default: 149,
      min: 0,
    },
    taxRate: {
      type: Number,
      default: 3, // 3% GST for jewellery in India
      min: 0,
      max: 28,
    },
    announcementText: {
      type: String,
      default: 'Complimentary insured shipping across India on orders above ₹2,499 • Handcrafted in small batches',
    },
    promotionalBanners: {
      type: [bannerSchema],
      default: [],
    },
    featuredProductIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Product',
      },
    ],
    socialLinks: {
      instagram: { type: String, default: 'https://instagram.com/diora.atelier' },
      pinterest: { type: String, default: 'https://pinterest.com/dioraateler' },
      whatsapp: { type: String, default: 'https://wa.me/919820471290' },
    },
    newsletterSubscribers: [
      {
        email: { type: String, lowercase: true, trim: true },
        subscribedAt: { type: Date, default: Date.now },
      },
    ],
    contactInquiries: [
      {
        name: String,
        email: String,
        subject: String,
        message: String,
        createdAt: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true }
);

const StoreSettings = mongoose.model('StoreSettings', storeSettingsSchema);
export default StoreSettings;

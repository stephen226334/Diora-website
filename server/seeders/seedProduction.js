import '../config/env.js';
import mongoose from 'mongoose';
import connectDB from '../config/db.js';
import User from '../models/User.js';
import Category from '../models/Category.js';
import Product from '../models/Product.js';
import Coupon from '../models/Coupon.js';
import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import Address from '../models/Address.js';
import CustomOrder from '../models/CustomOrder.js';
import Review from '../models/Review.js';
import StoreSettings from '../models/StoreSettings.js';
import Cart from '../models/Cart.js';
import Wishlist from '../models/Wishlist.js';
import IdempotencyKey from '../models/IdempotencyKey.js';
import RevokedToken from '../models/RevokedToken.js';
import WebhookEvent from '../models/WebhookEvent.js';
import { CATEGORIES_SEED, buildSeedProducts, COUPONS_SEED, VERIFIED_IMAGES } from './seedData.js';
import { ensureAdminUser } from './seedAdmin.js';
import { slugify } from '../utils/helpers.js';

const getCollectionCounts = async () => {
  const [
    users,
    admins,
    categories,
    products,
    coupons,
    storeSettings,
    orders,
    payments,
    addresses,
    customOrders,
    reviews,
    carts,
    wishlists,
  ] = await Promise.all([
    User.countDocuments({}),
    User.countDocuments({ role: 'admin' }),
    Category.countDocuments({}),
    Product.countDocuments({}),
    Coupon.countDocuments({}),
    StoreSettings.countDocuments({}),
    Order.countDocuments({}),
    Payment.countDocuments({}),
    Address.countDocuments({}),
    CustomOrder.countDocuments({}),
    Review.countDocuments({}),
    Cart.countDocuments({}),
    Wishlist.countDocuments({}),
  ]);

  return {
    users,
    admins,
    categories,
    products,
    coupons,
    storeSettings,
    orders,
    payments,
    addresses,
    customOrders,
    reviews,
    carts,
    wishlists,
  };
};

/**
 * Production-Safe Idempotent Database Seeder
 * - Never deletes collections or overwrites existing production records.
 * - Inserts only missing core records (categories, products by SKU, coupons by code, singleton store settings).
 * - Creates the initial administrator only if ADMIN_EMAIL & ADMIN_PASSWORD are configured and not yet present.
 * - Never creates demo customer accounts with predictable passwords.
 */
export const runProductionSeed = async () => {
  const conn = await connectDB();
  console.log(`Target database: ${conn.connection.name} (${conn.connection.host})`);

  const before = await getCollectionCounts();
  console.log('Pre-seed counts:', JSON.stringify(before));

  // 1. Ensure schema indexes exist without dropping custom production indexes
  await Promise.all([
    User.createIndexes(),
    Category.createIndexes(),
    Product.createIndexes(),
    Coupon.createIndexes(),
    Order.createIndexes(),
    Payment.createIndexes(),
    CustomOrder.createIndexes(),
    Review.createIndexes(),
    StoreSettings.createIndexes(),
    IdempotencyKey.createIndexes(),
    RevokedToken.createIndexes(),
    WebhookEvent.createIndexes(),
  ]);

  // 2. Idempotent Admin Provisioning (never overwrites existing admin)
  const adminResult = await ensureAdminUser({ overwriteExisting: false, requireConfigured: false });

  // 3. Idempotent Categories (match by slug or name; never overwrite existing)
  let categoriesCreated = 0;
  let categoriesSkipped = 0;
  const categoryMap = new Map();

  for (const cat of CATEGORIES_SEED) {
    const slug = slugify(cat.name);
    let existing = await Category.findOne({ $or: [{ slug }, { name: cat.name }] });
    if (!existing) {
      existing = await Category.create({ ...cat, slug });
      categoriesCreated++;
    } else {
      categoriesSkipped++;
    }
    categoryMap.set(cat.name, existing._id);
  }

  // 4. Idempotent Products (match by unique SKU; never overwrite existing)
  const productsSeed = buildSeedProducts(categoryMap);
  let productsCreated = 0;
  let productsSkipped = 0;
  const featuredIds = [];

  for (const prod of productsSeed) {
    const normalizedSku = String(prod.sku).toUpperCase().trim();
    let existing = await Product.findOne({ sku: normalizedSku });
    if (!existing) {
      existing = await Product.create(prod);
      productsCreated++;
    } else {
      productsSkipped++;
    }
    if (existing.featured && featuredIds.length < 8) {
      featuredIds.push(existing._id);
    }
  }

  // 5. Idempotent Coupons (match by unique uppercase code; never reset usedCount)
  let couponsCreated = 0;
  let couponsSkipped = 0;

  for (const c of COUPONS_SEED) {
    const code = String(c.code).toUpperCase().trim();
    const existing = await Coupon.findOne({ code });
    if (!existing) {
      await Coupon.create({ ...c, code });
      couponsCreated++;
    } else {
      couponsSkipped++;
    }
  }

  // 6. Idempotent Store Settings (singleton key='default'; create only if absent)
  let settingsAction = 'existing';
  const existingSettings = await StoreSettings.findOne({ key: 'default' });
  if (!existingSettings) {
    await StoreSettings.create({
      key: 'default',
      storeName: 'DIORA',
      tagline: 'Handcrafted Jewellery & Bespoke Accessories',
      supportEmail: 'atelier@diora.luxury',
      supportPhone: '+91 98204 71290',
      studioAddress: 'Indiranagar, Bengaluru, Karnataka 560038, India',
      currency: 'INR',
      currencySymbol: '₹',
      freeShippingThreshold: 2499,
      standardShippingFee: 149,
      taxRate: 3,
      announcementText:
        'Complimentary insured shipping across India on orders above ₹2,499 • Handcrafted in small batches',
      promotionalBanners: [
        {
          title: 'The Solis Collection',
          subtitle: 'Hand-beaten 22K gold-plated heirlooms & baroque pearls',
          ctaText: 'Explore Earrings',
          ctaLink: '/shop?category=earrings',
          image: VERIFIED_IMAGES.earrings[0],
          isActive: true,
        },
        {
          title: 'Bespoke Atelier',
          subtitle: 'Commission one-of-a-kind bridal and heirloom designs directly with our karigars',
          ctaText: 'Start Custom Request',
          ctaLink: '/custom-designs',
          image: VERIFIED_IMAGES.customDesigns[0],
          isActive: true,
        },
      ],
      featuredProductIds: featuredIds,
    });
    settingsAction = 'created';
  }

  const after = await getCollectionCounts();
  console.log('Seed summary:', {
    admin: adminResult.action,
    categories: { created: categoriesCreated, skipped: categoriesSkipped },
    products: { created: productsCreated, skipped: productsSkipped },
    coupons: { created: couponsCreated, skipped: couponsSkipped },
    storeSettings: settingsAction,
  });
  console.log('Post-seed counts:', JSON.stringify(after));

  return { before, after };
};

if (process.argv[1] && process.argv[1].endsWith('seedProduction.js')) {
  (async () => {
    try {
      await runProductionSeed();
      await mongoose.disconnect();
      console.log('Idempotent production seed completed safely.');
      process.exit(0);
    } catch (err) {
      console.error('Production seed failed:', err.message);
      await mongoose.disconnect().catch(() => {});
      process.exit(1);
    }
  })();
}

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
import { CATEGORIES_SEED, buildSeedProducts, COUPONS_SEED, VERIFIED_IMAGES } from './seedData.js';
import { ensureAdminUser } from './seedAdmin.js';

const seedDatabase = async () => {
  try {
    const uri = (process.env.MONGODB_URI || '').trim();
    const isAtlasOrProd =
      process.env.NODE_ENV === 'production' || uri.startsWith('mongodb+srv://');
    if (isAtlasOrProd && !process.argv.includes('--force-reset')) {
      throw new Error(
        'SAFETY GUARD: Destructive demo reset is blocked against production / MongoDB Atlas. Use "npm run seed" (idempotent production seeder) instead, or pass --force-reset explicitly if you intend to wipe data.'
      );
    }

    await connectDB();
    console.log('Starting DIORA local demo database reset & seed...');

    // Clean existing collections for a pristine deterministic seed
    await Promise.all([
      Category.deleteMany({}),
      Product.deleteMany({}),
      Coupon.deleteMany({}),
      Order.deleteMany({}),
      Payment.deleteMany({}),
      Address.deleteMany({}),
      CustomOrder.deleteMany({}),
      Review.deleteMany({}),
      Cart.deleteMany({}),
      Wishlist.deleteMany({}),
      StoreSettings.deleteMany({}),
      User.deleteMany({ role: 'customer' }),
    ]);

    // 1. Seed secure admin from .env
    await ensureAdminUser();

    // 2. Seed sample customers
    const sampleCustomersData = [
      {
        name: 'Meera Kapoor',
        email: 'meera.kapoor@example.com',
        password: 'Password@123',
        phone: '+91 98201 44512',
        role: 'customer',
        newsletterSubscribed: true,
        city: 'Mumbai',
        state: 'Maharashtra',
        postalCode: '400050',
        line1: '18 Pali Hill Terrace, Bandra West',
      },
      {
        name: 'Aisha Deshmukh',
        email: 'aisha.deshmukh@example.com',
        password: 'Password@123',
        phone: '+91 98112 77823',
        role: 'customer',
        newsletterSubscribed: true,
        city: 'New Delhi',
        state: 'Delhi',
        postalCode: '110003',
        line1: '42 Jor Bagh Lane',
      },
      {
        name: 'Rhea Nair',
        email: 'rhea.nair@example.com',
        password: 'Password@123',
        phone: '+91 98450 91034',
        role: 'customer',
        newsletterSubscribed: false,
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560038',
        line1: '102 Indiranagar 12th Main',
      },
      {
        name: 'Kavya Singhania',
        email: 'kavya.singhania@example.com',
        password: 'Password@123',
        phone: '+91 98290 66210',
        role: 'customer',
        newsletterSubscribed: true,
        city: 'Jaipur',
        state: 'Rajasthan',
        postalCode: '302001',
        line1: '7 Prithviraj Road, C-Scheme',
      },
    ];

    const customers = [];
    for (const c of sampleCustomersData) {
      const user = await User.create({
        name: c.name,
        email: c.email,
        password: c.password,
        phone: c.phone,
        role: 'customer',
        newsletterSubscribed: c.newsletterSubscribed,
      });
      await Address.create({
        user: user._id,
        label: 'Home',
        fullName: c.name,
        phone: c.phone,
        line1: c.line1,
        city: c.city,
        state: c.state,
        postalCode: c.postalCode,
        country: 'India',
        isDefault: true,
      });
      customers.push({ user, ...c });
    }

    // 3. Seed 6 Categories
    const createdCategories = await Category.insertMany(CATEGORIES_SEED);
    const categoryMap = new Map(createdCategories.map((c) => [c.name, c._id]));
    console.log(`Seeded ${createdCategories.length} categories.`);

    // 4. Seed 70 Products
    const productsToInsert = buildSeedProducts(categoryMap);
    const createdProducts = await Product.create(productsToInsert);
    console.log(`Seeded ${createdProducts.length} handcrafted products across 6 categories.`);

    // 5. Seed Coupons
    await Coupon.insertMany(COUPONS_SEED);

    // 6. Seed Store Settings
    await StoreSettings.create({
      key: 'default',
      storeName: 'DIORA',
      tagline: 'Handcrafted Jewellery & Bespoke Accessories',
      supportEmail: 'atelier@diora.luxury',
      supportPhone: '+91 98204 71290',
      studioAddress: '14 Kala Ghoda Courtyard, Fort, Mumbai, Maharashtra 400001, India',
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
      featuredProductIds: createdProducts.filter((p) => p.featured).slice(0, 8).map((p) => p._id),
    });

    // 7. Seed Realistic Historical Orders & Simulated Payments across past 5 months for live Analytics
    const catById = new Map(createdCategories.map((c) => [c._id.toString(), c.name]));
    const sampleOrderPlans = [
      { monthsAgo: 4, custIdx: 0, pIndices: [0, 13], method: 'CARD', status: 'delivered' },
      { monthsAgo: 4, custIdx: 1, pIndices: [47, 1], method: 'UPI', status: 'delivered' },
      { monthsAgo: 3, custIdx: 2, pIndices: [35, 25], method: 'UPI', status: 'delivered' },
      { monthsAgo: 3, custIdx: 3, pIndices: [49], method: 'CARD', status: 'delivered' },
      { monthsAgo: 2, custIdx: 0, pIndices: [37, 2], method: 'UPI', status: 'delivered' },
      { monthsAgo: 2, custIdx: 1, pIndices: [14, 26], method: 'COD', status: 'delivered' },
      { monthsAgo: 1, custIdx: 2, pIndices: [53, 3], method: 'CARD', status: 'delivered' },
      { monthsAgo: 1, custIdx: 3, pIndices: [60, 28], method: 'UPI', status: 'shipped' },
      { monthsAgo: 0, custIdx: 0, pIndices: [48, 15], method: 'UPI', status: 'processing' },
      { monthsAgo: 0, custIdx: 1, pIndices: [36, 7], method: 'CARD', status: 'confirmed' },
      { monthsAgo: 0, custIdx: 2, pIndices: [23, 62], method: 'COD', status: 'pending' },
      { monthsAgo: 0, custIdx: 3, pIndices: [58, 11], method: 'UPI', status: 'confirmed' },
    ];

    for (let i = 0; i < sampleOrderPlans.length; i++) {
      const plan = sampleOrderPlans[i];
      const cust = customers[plan.custIdx];
      const createdAt = new Date();
      createdAt.setMonth(createdAt.getMonth() - plan.monthsAgo);
      createdAt.setDate(Math.max(2, Math.min(25, 4 + i * 2)));

      const orderItems = plan.pIndices.map((pIdx) => {
        const prod = createdProducts[pIdx % createdProducts.length];
        const unitPrice = prod.discountPrice || prod.price;
        return {
          product: prod._id,
          name: prod.name,
          sku: prod.sku,
          image: prod.images[0].url,
          categoryName: catById.get(prod.category.toString()) || 'Handcrafted',
          price: unitPrice,
          quantity: 1,
          selectedColor: prod.colors?.[0]?.name || 'Champagne Gold',
          customNote: '',
          lineTotal: unitPrice,
        };
      });

      const subtotal = orderItems.reduce((s, it) => s + it.lineTotal, 0);
      const shippingFee = subtotal >= 2499 ? 0 : 149;
      const tax = Math.round(subtotal * 0.03);
      const totalAmount = subtotal + shippingFee + tax;
      const isPaid = plan.method !== 'COD' || plan.status === 'delivered';

      const payment = await Payment.create({
        user: cust.user._id,
        amount: totalAmount,
        currency: 'INR',
        method: plan.method,
        status: isPaid ? 'success' : 'initiated',
        isDemo: true,
        demoScenario: plan.method === 'COD' ? 'COD_CONFIRMED' : 'SUCCESS',
        maskedReference:
          plan.method === 'UPI'
            ? `${cust.name.split(' ')[0].toLowerCase()}@diorademo`
            : plan.method === 'CARD'
            ? 'DEMO CARD •••• 4242'
            : 'Cash on Delivery (Demo)',
        paidAt: isPaid ? createdAt : null,
        createdAt,
        updatedAt: createdAt,
      });

      const order = await Order.create({
        user: cust.user._id,
        items: orderItems,
        shippingAddress: {
          fullName: cust.name,
          phone: cust.phone,
          line1: cust.line1,
          city: cust.city,
          state: cust.state,
          postalCode: cust.postalCode,
          country: 'India',
        },
        subtotal,
        discount: 0,
        shippingFee,
        tax,
        totalAmount,
        paymentMethod: plan.method,
        paymentStatus: isPaid ? 'paid' : 'pending',
        payment: payment._id,
        orderStatus: plan.status,
        courierName: ['shipped', 'delivered'].includes(plan.status) ? 'BlueDart Insured Express' : '',
        trackingNumber: ['shipped', 'delivered'].includes(plan.status) ? `BD99281${100 + i}` : '',
        statusHistory: [
          {
            status: plan.status,
            note: `Order recorded with status ${plan.status}.`,
            updatedAt: createdAt,
          },
        ],
        createdAt,
        updatedAt: createdAt,
      });

      payment.order = order._id;
      await payment.save();
    }
    console.log(`Seeded ${sampleOrderPlans.length} historical orders & simulated payments.`);

    // 8. Seed Custom Bespoke Requests
    const customOrdersSeed = [
      {
        user: customers[0].user._id,
        customerName: customers[0].name,
        email: customers[0].email,
        phone: customers[0].phone,
        category: 'Stone Works',
        designDescription:
          'Looking for a bespoke uncut polki choker paired with sage emerald drops to coordinate with my ivory organza saree for a December reception.',
        preferredColor: 'Antique Champagne Gold & Sage Emerald',
        preferredMaterial: '22K Gold-Plated 925 Silver with Uncut Polki',
        budgetRange: '₹12,000 – ₹18,000',
        requiredDeliveryDate: new Date(Date.now() + 28 * 24 * 60 * 60 * 1000),
        referenceImages: [{ url: VERIFIED_IMAGES.stoneWorks[0], originalName: 'polki-inspiration.jpg' }],
        status: 'Quotation Sent',
        quotation: {
          amount: 14800,
          estimatedDays: 14,
          breakdown: 'Hand-foiled uncut polki setting (₹8,500), carved hydro emerald drops (₹3,800), gold-plated 925 silver chassis & velvet box (₹2,500).',
          sentAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
        },
        adminNotes: 'Matched sage emerald cabochons from Jaipur vendor. Ready for customer approval.',
        messages: [
          {
            senderRole: 'admin',
            senderName: 'DIORA Lead Designer',
            text: 'Dear Meera, we loved your inspiration image! We have shared our atelier quotation with a 14-day handcrafted timeline.',
          },
        ],
        statusHistory: [
          { status: 'Submitted', note: 'Bespoke inquiry received.' },
          { status: 'Under Review', note: 'Reviewed by lead designer.' },
          { status: 'Quotation Sent', note: 'Quotation of ₹14,800 sent to customer.' },
        ],
      },
      {
        user: customers[1].user._id,
        customerName: customers[1].name,
        email: customers[1].email,
        phone: customers[1].phone,
        category: 'Earrings',
        designDescription:
          'Lightweight baroque pearl chandelier earrings for my sister’s sangeet — under 12 grams per pair with warm rose-gold plating.',
        preferredColor: 'Warm Rose Gold & Ivory Pearl',
        preferredMaterial: '18K Rose Gold Vermeil & Freshwater Pearls',
        budgetRange: '₹3,000 – ₹5,000',
        requiredDeliveryDate: new Date(Date.now() + 18 * 24 * 60 * 60 * 1000),
        referenceImages: [{ url: VERIFIED_IMAGES.earrings[1], originalName: 'pearl-sketch.jpg' }],
        status: 'In Production',
        customerDecision: 'approved',
        quotation: {
          amount: 4200,
          estimatedDays: 10,
          breakdown: 'Selected matched baroque pearls + lightweight filigree rose-gold hooks.',
          sentAt: new Date(Date.now() - 6 * 24 * 60 * 60 * 1000),
        },
        adminNotes: 'Stone setting complete; entering final satin polish stage.',
        statusHistory: [
          { status: 'Submitted', note: 'Request submitted.' },
          { status: 'Quotation Sent', note: 'Quotation sent.' },
          { status: 'Approved', note: 'Customer approved design & quote.' },
          { status: 'In Production', note: 'Handcrafting underway in Mumbai studio.' },
        ],
      },
      {
        user: customers[2].user._id,
        customerName: customers[2].name,
        email: customers[2].email,
        phone: customers[2].phone,
        category: 'Keychains',
        designDescription:
          'Set of 8 personalised brushed brass monogram keychains with beige leather tassels as bespoke corporate gifting keepsakes.',
        preferredColor: 'Warm Sand & Brushed Brass',
        preferredMaterial: 'Solid Brass & Vegetable-Tanned Leather',
        budgetRange: '₹6,000 – ₹9,000',
        requiredDeliveryDate: new Date(Date.now() + 21 * 24 * 60 * 60 * 1000),
        referenceImages: [{ url: VERIFIED_IMAGES.keychains[0], originalName: 'monogram-ref.jpg' }],
        status: 'Submitted',
        statusHistory: [{ status: 'Submitted', note: 'Bespoke request submitted.' }],
      },
      {
        user: customers[3].user._id,
        customerName: customers[3].name,
        email: customers[3].email,
        phone: customers[3].phone,
        category: 'Bangles',
        designDescription:
          'Custom pair of Jaipur meenakari kadas with blush pink and ivory enamel lotus work in size 2.5.',
        preferredColor: 'Antique Gold, Ivory & Blush',
        preferredMaterial: '22K Gold-Plated Brass & Enamel',
        budgetRange: '₹5,000 – ₹8,000',
        requiredDeliveryDate: new Date(Date.now() + 25 * 24 * 60 * 60 * 1000),
        referenceImages: [{ url: VERIFIED_IMAGES.bangles[0], originalName: 'kada-ref.jpg' }],
        status: 'Under Review',
        adminNotes: 'Checking size 2.5 custom brass mould availability.',
        statusHistory: [
          { status: 'Submitted', note: 'Request submitted.' },
          { status: 'Under Review', note: 'Assigned to Jaipur enamelling karigar.' },
        ],
      },
    ];
    await CustomOrder.create(customOrdersSeed);
    console.log(`Seeded ${customOrdersSeed.length} custom bespoke requests.`);

    // 9. Seed Verified Customer Reviews
    const reviewSnippets = [
      { title: 'Exquisite craftsmanship', comment: 'The satin finish looks genuinely like heirloom 22K gold. Came wrapped in a gorgeous linen-textured DIORA box.', rating: 5 },
      { title: 'Feather-light & luminous', comment: 'Wore these for 8 hours at a wedding reception without any discomfort. Received compliments all evening.', rating: 5 },
      { title: 'Subtle everyday luxury', comment: 'Minimalist yet unmistakably handcrafted. Pairs beautifully with both kurtas and tailored shirts.', rating: 5 },
      { title: 'Beautiful packaging & detail', comment: 'The stone setting is remarkably refined for the price point. Delivery was prompt and well-insured.', rating: 4 },
    ];

    const reviewTargetIndices = [0, 1, 3, 13, 14, 25, 26, 35, 37, 47, 48, 60];
    for (let i = 0; i < reviewTargetIndices.length; i++) {
      const prod = createdProducts[reviewTargetIndices[i]];
      const cust = customers[i % customers.length];
      const snippet = reviewSnippets[i % reviewSnippets.length];
      await Review.create({
        product: prod._id,
        user: cust.user._id,
        userName: cust.name,
        rating: snippet.rating,
        title: snippet.title,
        comment: snippet.comment,
        isVerifiedPurchase: true,
        isApproved: true,
      });
    }
    console.log(`Seeded ${reviewTargetIndices.length} verified customer reviews.`);

    // 10. Pre-populate a small wishlist for first demo customer
    await Wishlist.create({
      user: customers[0].user._id,
      products: [createdProducts[1]._id, createdProducts[47]._id, createdProducts[35]._id],
    });

    console.log('DIORA database seeding completed successfully!');
    await mongoose.disconnect();
    process.exit(0);
  } catch (err) {
    console.error('Database seed failed:', err);
    await mongoose.disconnect();
    process.exit(1);
  }
};

seedDatabase();

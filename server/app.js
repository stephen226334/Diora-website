import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';

import connectDB, { classifyMongoError } from './config/db.js';
import { getAllowedOrigins, normalizeOrigin, isProductionEnv, isServerlessEnv } from './config/env.js';
import { validatePaymentConfig } from './config/paymentConfig.js';
import { mongoSanitizeMiddleware } from './middleware/sanitizeMiddleware.js';
import { csrfProtectionMiddleware } from './middleware/csrfMiddleware.js';
import { globalApiLimiter } from './middleware/rateLimitMiddleware.js';
import { uploadsRoot } from './middleware/uploadMiddleware.js';
import { notFound, errorHandler } from './middleware/errorMiddleware.js';
import AppError from './utils/AppError.js';

import authRoutes from './routes/authRoutes.js';
import productRoutes from './routes/productRoutes.js';
import categoryRoutes from './routes/categoryRoutes.js';
import cartRoutes from './routes/cartRoutes.js';
import wishlistRoutes from './routes/wishlistRoutes.js';
import addressRoutes from './routes/addressRoutes.js';
import orderRoutes from './routes/orderRoutes.js';
import paymentRoutes from './routes/paymentRoutes.js';
import customOrderRoutes from './routes/customOrderRoutes.js';
import reviewRoutes from './routes/reviewRoutes.js';
import storeRoutes from './routes/storeRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import webhookRoutes from './routes/webhookRoutes.js';

const app = express();

app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    frameguard: { action: 'deny' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  })
);

const corsOptions = {
  origin: (origin, callback) => {
    // Allow non-browser clients (health probes, curl, Postman, server-to-server)
    if (!origin) {
      return callback(null, true);
    }
    const normalized = normalizeOrigin(origin);
    // Explicitly reject wildcard or null origins when credentials are enabled
    if (normalized === '*' || normalized.toLowerCase() === 'null') {
      return callback(null, false);
    }
    const allowed = getAllowedOrigins();
    if (allowed.includes(normalized)) {
      return callback(null, true);
    }
    return callback(null, false);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key', 'X-CSRF-Token'],
  exposedHeaders: ['X-Idempotent-Replayed'],
  optionsSuccessStatus: 204,
};

app.use(cors(corsOptions));
app.options('*', cors(corsOptions));

// Safe request logging that omits query strings (preventing accidental token/PII logs) and headers
if (process.env.NODE_ENV !== 'test') {
  morgan.token('safe-path', (req) => (req.originalUrl || req.url || '').split('?')[0]);
  app.use(
    morgan(
      isProductionEnv()
        ? ':method :safe-path :status :res[content-length] - :response-time ms'
        : ':method :safe-path :status :response-time ms'
    )
  );
}

// Reject unsupported content types for non-empty mutating requests (defends against text/plain CSRF smuggling)
const ALLOWED_BODY_CONTENT_TYPES = [
  'application/json',
  'multipart/form-data',
  'application/x-www-form-urlencoded',
];
app.use((req, _res, next) => {
  if (!['POST', 'PUT', 'PATCH'].includes(req.method)) return next();
  const contentLength = Number(req.headers['content-length'] || 0);
  const hasTransferEncoding = Boolean(req.headers['transfer-encoding']);
  if (contentLength === 0 && !hasTransferEncoding) return next();

  const contentType = String(req.headers['content-type'] || '').toLowerCase();
  if (!contentType) return next();

  const supported = ALLOWED_BODY_CONTENT_TYPES.some((allowed) => contentType.startsWith(allowed));
  if (!supported) {
    return next(
      new AppError(
        'Unsupported Content-Type. Use application/json or multipart/form-data.',
        415
      )
    );
  }
  return next();
});

// Ensure cached MongoDB connection before executing any API controller (essential on Vercel cold starts)
const ensureDatabaseConnection = async (req, res, next) => {
  try {
    await connectDB();
    next();
  } catch (err) {
    next(err);
  }
};

// Apply strict no-store cache control to authenticated & private API responses
const noStorePrivate = (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
};

// Dedicated raw-body gateway webhooks MUST run BEFORE express.json() so HMAC verifies exact raw bytes
app.use(
  '/api/webhooks',
  globalApiLimiter,
  noStorePrivate,
  express.raw({ type: 'application/json', limit: '1mb' }),
  ensureDatabaseConnection,
  webhookRoutes
);

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(cookieParser());
app.use(mongoSanitizeMiddleware);

app.use('/api', globalApiLimiter);

// Serve local uploaded images outside serverless with strict non-executable security headers
if (!isServerlessEnv()) {
  app.use(
    '/uploads',
    express.static(uploadsRoot, {
      dotfiles: 'deny',
      index: false,
      setHeaders: (res) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
        res.setHeader('X-Download-Options', 'noopen');
        res.setHeader('Cache-Control', 'public, max-age=86400');
      },
    })
  );
}

// Root status endpoints (useful for verifying deployed backend URL directly)
app.get(['/', '/api'], (req, res) => {
  res.status(200).json({
    success: true,
    brand: 'DIORA',
    message: 'DIORA E-Commerce API is running.',
    health: '/api/health',
  });
});

// Health check (lazily ensures DB connectivity in serverless environments without exposing secrets)
app.get('/api/health', async (req, res) => {
  let dbReason = null;
  if (mongoose.connection.readyState !== 1) {
    try {
      await connectDB();
    } catch (err) {
      dbReason = err.dbErrorCode || classifyMongoError(err);
    }
  }

  const readyStates = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting',
  };
  const dbReadyState = mongoose.connection.readyState;
  const dbConnected = dbReadyState === 1;
  const paymentReadiness = validatePaymentConfig();
  const paymentHealthy = !isProductionEnv() || paymentReadiness.valid;
  const overallHealthy = dbConnected && paymentHealthy;

  res.setHeader('Cache-Control', 'no-store');
  res.status(overallHealthy ? 200 : 503).json({
    success: overallHealthy,
    brand: 'DIORA',
    status: overallHealthy ? 'healthy' : 'degraded',
    database: {
      connected: dbConnected,
      state: readyStates[dbReadyState] || 'unknown',
      ...(!dbConnected && dbReason ? { reason: dbReason } : {}),
    },
    payment: {
      provider: paymentReadiness.config.provider,
      mode: paymentReadiness.config.mode,
      configured: paymentReadiness.config.gatewayConfigured && paymentReadiness.config.webhookConfigured,
      ready: paymentHealthy,
      demoEnabled: paymentReadiness.config.demoEnabled,
    },
    environment: process.env.NODE_ENV || (isProductionEnv() ? 'production' : 'development'),
    runtime: isServerlessEnv() ? 'serverless' : 'server',
    timestamp: new Date().toISOString(),
  });
});

app.use('/api', ensureDatabaseConnection);
app.use('/api', csrfProtectionMiddleware);

// Modular API routes (private/authenticated route groups receive strict no-store headers)
app.use('/api/auth', noStorePrivate, authRoutes);
app.use('/api/products', productRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/cart', noStorePrivate, cartRoutes);
app.use('/api/wishlist', noStorePrivate, wishlistRoutes);
app.use('/api/addresses', noStorePrivate, addressRoutes);
app.use('/api/orders', noStorePrivate, orderRoutes);
app.use('/api/payments', noStorePrivate, paymentRoutes);
app.use('/api/custom-orders', noStorePrivate, customOrderRoutes);
app.use('/api/reviews', reviewRoutes);
app.use('/api/store', storeRoutes);
app.use('/api/admin', noStorePrivate, adminRoutes);

// Error handlers
app.use(notFound);
app.use(errorHandler);

export default app;

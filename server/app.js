import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import path from 'path';
import { fileURLToPath } from 'url';

import connectDB, { classifyMongoError } from './config/db.js';
import { getAllowedOrigins, normalizeOrigin, isProductionEnv, isServerlessEnv } from './config/env.js';
import { mongoSanitizeMiddleware } from './middleware/sanitizeMiddleware.js';
import { notFound, errorHandler } from './middleware/errorMiddleware.js';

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

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

app.set('trust proxy', 1);

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);

const corsOptions = {
  origin: (origin, callback) => {
    // Allow non-browser clients (health probes, curl, Postman, server-to-server)
    if (!origin) {
      return callback(null, true);
    }
    const normalized = normalizeOrigin(origin);
    const allowed = getAllowedOrigins();
    if (allowed.includes(normalized)) {
      return callback(null, true);
    }
    return callback(null, false);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  optionsSuccessStatus: 204,
};

app.use(cors(corsOptions));
app.options('*', cors(corsOptions));

if (process.env.NODE_ENV !== 'test') {
  app.use(morgan(isProductionEnv() ? 'combined' : 'dev'));
}

app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));
app.use(cookieParser());
app.use(mongoSanitizeMiddleware);

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 800,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many requests from this IP. Please slow down.' },
});

app.use('/api', apiLimiter);

// Serve local uploaded images when running outside read-only serverless runtimes
if (!isServerlessEnv()) {
  app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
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

  res.status(dbConnected ? 200 : 503).json({
    success: dbConnected,
    brand: 'DIORA',
    status: dbConnected ? 'healthy' : 'degraded',
    database: {
      connected: dbConnected,
      state: readyStates[dbReadyState] || 'unknown',
      ...(!dbConnected && dbReason ? { reason: dbReason } : {}),
    },
    environment: process.env.NODE_ENV || (isProductionEnv() ? 'production' : 'development'),
    runtime: isServerlessEnv() ? 'serverless' : 'server',
    timestamp: new Date().toISOString(),
  });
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

app.use('/api', ensureDatabaseConnection);

// Modular API routes
app.use('/api/auth', authRoutes);
app.use('/api/products', productRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/cart', cartRoutes);
app.use('/api/wishlist', wishlistRoutes);
app.use('/api/addresses', addressRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/custom-orders', customOrderRoutes);
app.use('/api/reviews', reviewRoutes);
app.use('/api/store', storeRoutes);
app.use('/api/admin', adminRoutes);

// Error handlers
app.use(notFound);
app.use(errorHandler);

export default app;

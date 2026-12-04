import AppError from '../utils/AppError.js';
import { isProductionEnv } from '../config/env.js';
import { classifyMongoError } from '../config/db.js';

export const notFound = (req, res, next) => {
  next(new AppError(`Route not found: ${req.method} ${req.originalUrl}`, 404));
};

export const errorHandler = (err, req, res, next) => {
  let statusCode = err.statusCode || 500;
  let message = err.message || 'Internal server error';
  let details = err.details || null;
  let isOperational = Boolean(err.isOperational);

  // Mongoose invalid ObjectId
  if (err.name === 'CastError') {
    statusCode = 400;
    message = `Invalid ${err.path}: ${err.value}`;
  }

  // Mongoose duplicate key
  if (err.code === 11000) {
    statusCode = 409;
    const fields = Object.keys(err.keyValue || {});
    message = `A record with this ${fields.join(', ')} already exists.`;
  }

  // Mongoose validation error
  if (err.name === 'ValidationError') {
    statusCode = 400;
    details = Object.values(err.errors).map((e) => e.message);
    message = details[0] || 'Validation failed';
  }

  // MongoDB connection / auth / URI errors (return 503 clearly distinct from 404/500, never exposing URIs/credentials)
  if (
    err.isDatabaseError ||
    err.name === 'MongooseServerSelectionError' ||
    err.name === 'MongoServerSelectionError' ||
    err.name === 'MongoNetworkError' ||
    err.name === 'MongoTimeoutError' ||
    err.name === 'MongoParseError'
  ) {
    statusCode = 503;
    message = 'Database service is temporarily unavailable. Please try again shortly.';
    details = null;
    isOperational = true;
    if (process.env.NODE_ENV !== 'test') {
      console.error('[DIORA DB ERROR]', err.dbErrorCode || classifyMongoError(err));
    }
  }

  // Multer file upload error
  if (err.name === 'MulterError') {
    statusCode = 400;
    if (err.code === 'LIMIT_FILE_SIZE') {
      message = 'Uploaded image exceeds the maximum 5 MB file size limit.';
    } else if (err.code === 'LIMIT_FILE_COUNT') {
      message = 'Too many files uploaded at once.';
    } else {
      message = err.message;
    }
  }

  if (process.env.NODE_ENV !== 'test' && statusCode >= 500) {
    console.error('[DIORA ERROR]', err.message);
  }

  // Never leak raw internal messages for unexpected 500s in production
  const safeMessage =
    isProductionEnv() && statusCode >= 500 && !isOperational
      ? 'An unexpected server error occurred. Please try again shortly.'
      : message;

  res.status(statusCode).json({
    success: false,
    message: safeMessage,
    ...(details ? { details } : {}),
    ...(!isProductionEnv() && statusCode >= 500 ? { stack: err.stack } : {}),
  });
};

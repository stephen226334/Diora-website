import AppError from '../utils/AppError.js';
import { isProductionEnv } from '../config/env.js';
import { classifyMongoError } from '../config/db.js';

export const redactSensitiveLogText = (text = '') =>
  String(text || '')
    .replace(/mongodb(?:\+srv)?:\/\/[^\s'"]+/gi, 'mongodb://<redacted>')
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer <redacted>')
    .replace(/Basic\s+[A-Za-z0-9+/=]+/gi, 'Basic <redacted>')
    .replace(/rzp_(?:live|test)_[A-Za-z0-9]+/gi, 'rzp_<redacted>')
    .replace(/(password|token|secret|signature|authorization|cookie)\s*[:=]\s*[^\s,&;]+/gi, '$1=<redacted>');

export const notFound = (req, res, next) => {
  const safePath = (req.originalUrl || req.url || '').split('?')[0];
  next(new AppError(`Route not found: ${req.method} ${safePath}`, 404));
};

export const errorHandler = (err, req, res, next) => {
  let statusCode = err.statusCode || err.status || 500;
  let message = err.message || 'Internal server error';
  let details = err.details || null;
  let isOperational = Boolean(err.isOperational);

  // Malformed JSON request body (Express / body-parser)
  if (err.type === 'entity.parse.failed' || (err instanceof SyntaxError && err.status === 400 && 'body' in err)) {
    statusCode = 400;
    message = 'Invalid JSON payload in request body.';
    details = null;
    isOperational = true;
  }

  // Oversized JSON / URL-encoded request body
  if (err.type === 'entity.too.large' || err.status === 413) {
    statusCode = 413;
    message = 'Request body exceeds the maximum allowed payload size.';
    details = null;
    isOperational = true;
  }

  // Mongoose invalid ObjectId
  if (err.name === 'CastError') {
    statusCode = 400;
    message = `Invalid ${err.path} format.`;
    details = null;
    isOperational = true;
  }

  // Mongoose duplicate key
  if (err.code === 11000) {
    statusCode = 409;
    const fields = Object.keys(err.keyValue || {});
    message = `A record with this ${fields.join(', ')} already exists.`;
    isOperational = true;
  }

  // Mongoose validation error
  if (err.name === 'ValidationError') {
    statusCode = 400;
    details = Object.values(err.errors).map((e) => e.message);
    message = details[0] || 'Validation failed';
    isOperational = true;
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
    isOperational = true;
    if (err.code === 'LIMIT_FILE_SIZE') {
      statusCode = 413;
      message = 'Uploaded image exceeds the maximum 5 MB file size limit.';
    } else if (err.code === 'LIMIT_FILE_COUNT') {
      statusCode = 400;
      message = 'Too many files uploaded at once.';
    } else {
      statusCode = 400;
      message = 'Invalid file upload request.';
    }
  }

  if (process.env.NODE_ENV !== 'test' && statusCode >= 500) {
    console.error('[DIORA ERROR]', redactSensitiveLogText(err.message));
  }

  // Never leak raw internal messages or stack traces in production
  const safeMessage =
    isProductionEnv() && statusCode >= 500 && !isOperational
      ? 'An unexpected server error occurred. Please try again shortly.'
      : message;

  res.status(statusCode).json({
    success: false,
    message: safeMessage,
    ...(details ? { details } : {}),
    ...(!isProductionEnv() && process.env.NODE_ENV !== 'test' && statusCode >= 500 ? { stack: err.stack } : {}),
  });
};

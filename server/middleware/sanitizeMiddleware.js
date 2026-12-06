import AppError from '../utils/AppError.js';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const detectUnsafeKeys = (value, depth = 0) => {
  if (depth > 12 || value === null || value === undefined) return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = detectUnsafeKeys(item, depth + 1);
      if (found) return found;
    }
    return null;
  }
  if (typeof value === 'object') {
    for (const key of Object.keys(value)) {
      if (FORBIDDEN_KEYS.has(key) || key.startsWith('$') || key.includes('.') || key.includes('\0')) {
        return key;
      }
      const found = detectUnsafeKeys(value[key], depth + 1);
      if (found) return found;
    }
  }
  return null;
};

const sanitizeValue = (value, depth = 0) => {
  if (depth > 12) return undefined;
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item, depth + 1));
  }
  if (value && typeof value === 'object') {
    const clean = {};
    for (const key of Object.keys(value)) {
      if (FORBIDDEN_KEYS.has(key) || key.startsWith('$') || key.includes('.') || key.includes('\0')) {
        continue;
      }
      clean[key] = sanitizeValue(value[key], depth + 1);
    }
    return clean;
  }
  return value;
};

/**
 * Rejects prototype-pollution keys and MongoDB operator injection (`$...`, `.`) in JSON bodies
 * and query/route parameters, and strips any remaining unsafe nested keys defensively.
 */
export const mongoSanitizeMiddleware = (req, _res, next) => {
  for (const container of [req.body, req.query, req.params]) {
    if (container && typeof container === 'object') {
      const unsafeKey = detectUnsafeKeys(container);
      if (unsafeKey) {
        return next(
          new AppError('Request contains prohibited operator or prototype keys.', 400)
        );
      }
    }
  }

  if (req.body && typeof req.body === 'object') {
    req.body = sanitizeValue(req.body);
  }
  if (req.query && typeof req.query === 'object') {
    req.query = sanitizeValue(req.query);
  }
  if (req.params && typeof req.params === 'object') {
    req.params = sanitizeValue(req.params);
  }
  return next();
};

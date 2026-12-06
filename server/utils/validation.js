import mongoose from 'mongoose';
import validator from 'validator';
import AppError from './AppError.js';

/**
 * Escapes all RegExp metacharacters so user input can never cause ReDoS or SyntaxError.
 */
export const escapeRegex = (input = '', maxLength = 100) =>
  String(input)
    .trim()
    .slice(0, maxLength)
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Escapes HTML special characters to prevent HTML injection in outbound emails or markup.
 */
export const escapeHtml = (input = '') =>
  String(input)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/**
 * Rejects any unexpected / un-allowlisted keys in `req.body` to eliminate mass-assignment
 * and unexpected field injection on sensitive endpoints.
 */
export const assertAllowedBodyFields = (body, allowedFields = []) => {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new AppError('Request body must be a valid JSON object.', 400);
  }
  const allowed = new Set(allowedFields);
  const unexpected = Object.keys(body).filter((k) => !allowed.has(k));
  if (unexpected.length > 0) {
    throw new AppError(
      `Unexpected or disallowed field(s) in request: ${unexpected.slice(0, 5).join(', ')}.`,
      400
    );
  }
};

export const assertValidObjectId = (id, label = 'Resource ID') => {
  if (!id || typeof id !== 'string' || !mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(`Invalid ${label}.`, 400);
  }
  return id;
};

/**
 * Express middleware validating one or more route params are strict 24-hex MongoDB ObjectIds.
 */
export const validateObjectIdParams = (...paramNames) => (req, _res, next) => {
  for (const param of paramNames) {
    const val = req.params?.[param];
    if (!val || !/^[a-f0-9]{24}$/i.test(String(val)) || !mongoose.Types.ObjectId.isValid(val)) {
      return next(new AppError(`Invalid ${param} format.`, 400));
    }
  }
  return next();
};

export const normalizeAndValidateEmail = (email) => {
  if (typeof email !== 'string' || !email.trim()) {
    throw new AppError('Please provide a valid email address.', 400);
  }
  const normalized = email.toLowerCase().trim();
  if (normalized.length > 254 || !validator.isEmail(normalized)) {
    throw new AppError('Please provide a valid email address.', 400);
  }
  return normalized;
};

export const normalizeOptionalPhone = (phone = '') => {
  if (phone === undefined || phone === null || String(phone).trim() === '') return '';
  const cleaned = String(phone).trim();
  if (!/^[+\d][\d\s()-]{6,19}$/.test(cleaned)) {
    throw new AppError('Please provide a valid phone number (7-20 digits).', 400);
  }
  return cleaned;
};

export const assertRequiredPhone = (phone) => {
  const cleaned = normalizeOptionalPhone(phone);
  if (!cleaned) {
    throw new AppError('Phone number is required.', 400);
  }
  return cleaned;
};

export const assertStrongPassword = (password, label = 'Password') => {
  if (typeof password !== 'string') {
    throw new AppError(`${label} must be a string.`, 400);
  }
  if (password.length < 8) {
    throw new AppError(`${label} must be at least 8 characters long.`, 400);
  }
  if (password.length > 128) {
    throw new AppError(`${label} cannot exceed 128 characters.`, 400);
  }
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasDigit = /\d/.test(password);
  const hasSpecial = /[^A-Za-z0-9]/.test(password);
  if (!hasUpper || !hasLower || !hasDigit || !hasSpecial) {
    throw new AppError(
      `${label} must include uppercase, lowercase, a number, and a special character.`,
      400
    );
  }
};

export const parseStrictPositiveInt = (val, { min = 1, max = 100, label = 'Value' } = {}) => {
  if (val === undefined || val === null || val === '') {
    throw new AppError(`${label} is required.`, 400);
  }
  const num = Number(val);
  if (!Number.isInteger(num) || num < min || num > max) {
    throw new AppError(`${label} must be an integer between ${min} and ${max}.`, 400);
  }
  return num;
};

export const parseStrictNumber = (val, { min = 0, max = 10_000_000, label = 'Number' } = {}) => {
  if (val === undefined || val === null || val === '') {
    throw new AppError(`${label} is required.`, 400);
  }
  const num = Number(val);
  if (!Number.isFinite(num) || num < min || num > max) {
    throw new AppError(`${label} must be a valid number between ${min} and ${max}.`, 400);
  }
  return num;
};

export const parsePaginationParams = (
  query,
  { defaultPage = 1, defaultLimit = 12, maxLimit = 100, maxPage = 10000 } = {}
) => {
  let page = defaultPage;
  let limit = defaultLimit;

  if (query.page !== undefined && query.page !== '') {
    const parsedPage = Number(query.page);
    if (!Number.isInteger(parsedPage) || parsedPage < 1 || parsedPage > maxPage) {
      throw new AppError(`Page must be an integer between 1 and ${maxPage}.`, 400);
    }
    page = parsedPage;
  }

  if (query.limit !== undefined && query.limit !== '') {
    const parsedLimit = Number(query.limit);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > maxLimit) {
      throw new AppError(`Limit must be an integer between 1 and ${maxLimit}.`, 400);
    }
    limit = parsedLimit;
  }

  return { page, limit, skip: (page - 1) * limit };
};

export const assertSafeImageUrl = (url, label = 'Image URL') => {
  if (typeof url !== 'string' || !url.trim()) {
    throw new AppError(`${label} is required.`, 400);
  }
  const trimmed = url.trim();
  if (trimmed.startsWith('/uploads/') || trimmed.startsWith('/images/')) {
    if (trimmed.includes('..') || trimmed.includes('\\')) {
      throw new AppError(`Invalid ${label}.`, 400);
    }
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (!['https:', 'http:'].includes(parsed.protocol)) {
      throw new AppError(`${label} must use http or https protocol.`, 400);
    }
    return trimmed;
  } catch {
    throw new AppError(`Invalid ${label} format.`, 400);
  }
};

import crypto from 'crypto';
import AppError from '../utils/AppError.js';
import { getAllowedOrigins, isProductionEnv, normalizeOrigin } from '../config/env.js';

export const CSRF_COOKIE_NAME = 'diora_csrf';
export const CSRF_HEADER_NAME = 'x-csrf-token';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export const getCookieSameSite = () => {
  const configured = String(process.env.COOKIE_SAME_SITE || '').trim().toLowerCase();
  if (['lax', 'strict', 'none'].includes(configured)) {
    return configured;
  }
  // Same-site default ('lax') protects against CSRF; set COOKIE_SAME_SITE=none only for split cross-site origins
  return 'lax';
};

export const issueCsrfCookie = (res, maxAgeMs) => {
  const token = crypto.randomBytes(24).toString('hex');
  const isProd = isProductionEnv();
  const sameSite = getCookieSameSite();

  res.cookie(CSRF_COOKIE_NAME, token, {
    httpOnly: false, // Intentionally readable by SPA JS for double-submit X-CSRF-Token header
    secure: isProd || sameSite === 'none',
    sameSite,
    maxAge: maxAgeMs,
    path: '/',
  });

  return token;
};

export const clearCsrfCookie = (res) => {
  const isProd = isProductionEnv();
  const sameSite = getCookieSameSite();
  res.cookie(CSRF_COOKIE_NAME, '', {
    httpOnly: false,
    expires: new Date(0),
    secure: isProd || sameSite === 'none',
    sameSite,
    path: '/',
  });
};

const timingSafeStringEqual = (a = '', b = '') => {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
};

/**
 * Enforces double-submit CSRF token validation + Origin verification on state-changing
 * requests authenticated via the `diora_token` HttpOnly cookie.
 * Requests authenticating via `Authorization: Bearer` headers are unaffected because
 * browsers never attach Authorization headers automatically across origins.
 */
export const csrfProtectionMiddleware = (req, res, next) => {
  if (!MUTATING_METHODS.has(req.method)) return next();

  // Bearer-authenticated API/CLI clients are not vulnerable to ambient cookie CSRF
  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
    return next();
  }

  // Only enforce CSRF when ambient session cookie is present
  if (!req.cookies || !req.cookies.diora_token) {
    return next();
  }

  // Verify Origin header when sent by browsers
  const origin = req.headers.origin;
  if (origin) {
    const normalized = normalizeOrigin(origin);
    const allowed = getAllowedOrigins();
    if (!allowed.includes(normalized)) {
      return next(new AppError('Cross-site request origin is not permitted.', 403));
    }
  }

  const cookieToken = req.cookies[CSRF_COOKIE_NAME];
  const headerToken = req.get(CSRF_HEADER_NAME);

  if (!cookieToken || !headerToken || !timingSafeStringEqual(cookieToken, headerToken)) {
    return next(
      new AppError('Invalid or missing CSRF verification token. Please refresh and try again.', 403)
    );
  }

  return next();
};

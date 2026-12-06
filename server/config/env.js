import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { validatePaymentConfig } from './paymentConfig.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load server/.env for local/Docker runtimes; Vercel injects process.env directly
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const DEV_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://localhost:8080',
];

const PLACEHOLDER_PATTERN = /replace_with|your_|changeme|example_secret|<username>|<password>|<cluster>/i;

export const normalizeOrigin = (origin = '') => String(origin).trim().replace(/\/+$/, '');

export const isProductionEnv = () =>
  process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);

export const isServerlessEnv = () =>
  Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);

const parseExplicitClientOrigins = () => {
  const rawSources = [process.env.CLIENT_URL, process.env.FRONTEND_URL]
    .filter(Boolean)
    .join(',');

  return rawSources
    .split(',')
    .map(normalizeOrigin)
    .filter((o) => o && o !== '*' && o.toLowerCase() !== 'null');
};

/**
 * Parses comma-separated allowed frontend origins from CLIENT_URL (and optional FRONTEND_URL alias).
 * - Strips trailing slashes so exact CORS origin checks always succeed.
 * - Automatically includes local Vite/Docker dev origins when NOT in production.
 * - Never permits wildcard "*" when credentials are enabled.
 */
export const getAllowedOrigins = () => {
  const configured = parseExplicitClientOrigins();

  // Automatically allow this deployment's own exact Vercel origins (never wildcard)
  const vercelOwnOrigins = [
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
    process.env.VERCEL_URL,
    process.env.VERCEL_BRANCH_URL,
  ]
    .filter(Boolean)
    .map((host) => normalizeOrigin(host.startsWith('http') ? host : `https://${host}`));

  if (!isProductionEnv()) {
    return Array.from(new Set([...configured, ...vercelOwnOrigins, ...DEV_ORIGINS]));
  }

  return Array.from(new Set([...configured, ...vercelOwnOrigins]));
};

export const getPrimaryClientUrl = () => {
  const explicit = parseExplicitClientOrigins();
  if (explicit.length > 0) return explicit[0];
  const allowed = getAllowedOrigins();
  return allowed[0] || 'http://localhost:5173';
};

export const getJwtSecret = () => {
  const secret = (process.env.JWT_SECRET || '').trim();
  if (!secret) {
    const err = new Error('Server authentication secret (JWT_SECRET) is not configured.');
    err.statusCode = 500;
    throw err;
  }
  return secret;
};

/**
 * Validates critical and recommended environment variables without exposing any secret values.
 * Returns { valid, errors, warnings } for startup diagnostics and verification tests.
 */
export const validateRuntimeEnvironment = ({ log = true } = {}) => {
  const errors = [];
  const warnings = [];
  const prod = isProductionEnv();
  const serverless = isServerlessEnv();

  const mongoUri = (process.env.MONGODB_URI || '').trim();
  if (!mongoUri) {
    errors.push('MONGODB_URI is missing.');
  } else if (PLACEHOLDER_PATTERN.test(mongoUri)) {
    errors.push('MONGODB_URI appears to contain placeholder text.');
  }

  const jwtSecret = (process.env.JWT_SECRET || '').trim();
  if (!jwtSecret) {
    errors.push('JWT_SECRET is missing.');
  } else if (PLACEHOLDER_PATTERN.test(jwtSecret)) {
    (prod ? errors : warnings).push('JWT_SECRET appears to contain a placeholder value.');
  } else if (jwtSecret.length < 32) {
    (prod ? errors : warnings).push('JWT_SECRET should be at least 32 characters (64+ hex recommended).');
  }

  const explicitOrigins = parseExplicitClientOrigins();
  if (prod && explicitOrigins.length === 0) {
    warnings.push(
      'CLIENT_URL is not set in production; split-origin CORS and password reset URLs require explicit CLIENT_URL.'
    );
  }
  if (prod && explicitOrigins.some((o) => /^http:\/\/(localhost|127\.0\.0\.1)/i.test(o))) {
    warnings.push('CLIENT_URL contains a localhost origin while running in production mode.');
  }

  const hasCloudinary = Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
      process.env.CLOUDINARY_API_KEY &&
      process.env.CLOUDINARY_API_SECRET
  );
  if (serverless && !hasCloudinary) {
    warnings.push(
      'Cloudinary credentials are not configured; direct image uploads on serverless runtimes will return HTTP 503.'
    );
  }

  const hasSmtp = Boolean(process.env.EMAIL_USER && process.env.EMAIL_PASS);
  if (prod && !hasSmtp) {
    warnings.push(
      'EMAIL_USER / EMAIL_PASS are not configured; transactional emails will fall back to console previews.'
    );
  }

  const paymentCheck = validatePaymentConfig();
  errors.push(...paymentCheck.errors);
  warnings.push(...paymentCheck.warnings);

  if (log && process.env.NODE_ENV !== 'test') {
    for (const w of warnings) console.warn(`[DIORA ENV WARN] ${w}`);
    for (const e of errors) console.error(`[DIORA ENV ERROR] ${e}`);
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    payment: paymentCheck.config,
  };
};

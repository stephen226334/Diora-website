import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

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

export const normalizeOrigin = (origin = '') => String(origin).trim().replace(/\/+$/, '');

export const isProductionEnv = () =>
  process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);

export const isServerlessEnv = () =>
  Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);

/**
 * Parses comma-separated allowed frontend origins from CLIENT_URL (and optional FRONTEND_URL alias).
 * - Strips trailing slashes so exact CORS origin checks always succeed.
 * - Automatically includes local Vite/Docker dev origins when NOT in production.
 * - Never permits wildcard "*" when credentials are enabled.
 */
export const getAllowedOrigins = () => {
  const rawSources = [process.env.CLIENT_URL, process.env.FRONTEND_URL]
    .filter(Boolean)
    .join(',');

  const configured = rawSources
    .split(',')
    .map(normalizeOrigin)
    .filter((o) => o && o !== '*');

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
  const configured = getAllowedOrigins();
  return configured[0] || 'http://localhost:5173';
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

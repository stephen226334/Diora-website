import mongoose from 'mongoose';
import { isProductionEnv, isServerlessEnv } from './env.js';

// Cache the Mongoose connection across Vercel serverless warm invocations
const globalCache =
  globalThis.__dioraMongooseCache || (globalThis.__dioraMongooseCache = { conn: null, promise: null });

let dbNameWarningLogged = false;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const extractNestedServerErrorText = (err) => {
  const servers = err?.reason?.servers;
  if (!servers || typeof servers.values !== 'function') return '';
  const chunks = [];
  for (const desc of servers.values()) {
    if (desc?.error?.name) chunks.push(String(desc.error.name));
    if (desc?.error?.message) chunks.push(String(desc.error.message));
  }
  return chunks.join(' | ');
};

/**
 * Classifies Mongoose / MongoDB driver connection failures into a secret-free diagnostic code.
 * Never returns raw URIs, credentials, or internal cluster hostnames.
 */
export const classifyMongoError = (err) => {
  if (!err) return 'MONGO_CONNECTION_ERROR';
  const name = String(err.name || '');
  const msg = `${String(err.message || '')} ${extractNestedServerErrorText(err)}`;
  const code = err.code;

  if (code === 'MONGO_URI_MISSING' || msg.includes('MONGODB_URI is not configured')) {
    return 'MONGO_URI_MISSING';
  }
  if (
    code === 'MONGO_URI_INVALID_FORMAT' ||
    name === 'MongoParseError' ||
    /invalid scheme|invalid connection string|unescaped|expected connection string to start/i.test(msg)
  ) {
    return 'MONGO_URI_INVALID_FORMAT';
  }
  if (
    code === 8000 ||
    code === 18 ||
    /authentication failed|bad auth|auth failed|not authorized/i.test(msg)
  ) {
    return 'MONGO_AUTH_FAILED';
  }
  if (/ENOTFOUND|ESERVFAIL|EAI_AGAIN|querySrv/i.test(msg)) {
    return 'MONGO_DNS_ERROR';
  }
  if (
    name === 'MongooseServerSelectionError' ||
    name === 'MongoServerSelectionError' ||
    name === 'MongoNetworkError' ||
    name === 'MongoTimeoutError' ||
    /ECONNREFUSED|timed out|whitelist|IP that isn't whitelisted|server selection|tlsv1 alert internal error|SSL alert number 80/i.test(
      msg
    )
  ) {
    return 'MONGO_NETWORK_OR_IP_BLOCKED';
  }
  return 'MONGO_CONNECTION_ERROR';
};

const NON_RETRYABLE_CODES = new Set([
  'MONGO_URI_MISSING',
  'MONGO_URI_INVALID_FORMAT',
  'MONGO_AUTH_FAILED',
]);

/**
 * Secret-free URI parser and sanity check.
 * Strips accidental whitespace or pasted quotes, validates scheme, and extracts non-secret metadata.
 */
export const parseAndValidateMongoUri = (rawUri = '') => {
  const uri = String(rawUri || '').trim().replace(/^["']|["']$/g, '');
  if (!uri) {
    const err = new Error('MONGODB_URI is not configured in environment variables.');
    err.statusCode = 503;
    err.code = 'MONGO_URI_MISSING';
    err.dbErrorCode = 'MONGO_URI_MISSING';
    err.isDatabaseError = true;
    throw err;
  }

  const schemeMatch = uri.match(/^(mongodb(?:\+srv)?):\/\//i);
  if (!schemeMatch) {
    const err = new Error('MONGODB_URI must start with "mongodb://" or "mongodb+srv://".');
    err.statusCode = 503;
    err.code = 'MONGO_URI_INVALID_FORMAT';
    err.dbErrorCode = 'MONGO_URI_INVALID_FORMAT';
    err.isDatabaseError = true;
    throw err;
  }

  const withoutScheme = uri.slice(schemeMatch[0].length);
  const atIdx = withoutScheme.lastIndexOf('@');
  const afterAt = atIdx !== -1 ? withoutScheme.slice(atIdx + 1) : withoutScheme;
  const slashIdx = afterAt.indexOf('/');
  const qIdx = afterAt.indexOf('?');
  const hostPart =
    slashIdx !== -1 ? afterAt.slice(0, slashIdx) : qIdx !== -1 ? afterAt.slice(0, qIdx) : afterAt;
  const dbNameInUri =
    slashIdx !== -1
      ? (qIdx !== -1 ? afterAt.slice(slashIdx + 1, qIdx) : afterAt.slice(slashIdx + 1)).trim()
      : '';

  if (!hostPart.trim()) {
    const err = new Error('MONGODB_URI is missing a valid database host.');
    err.statusCode = 503;
    err.code = 'MONGO_URI_INVALID_FORMAT';
    err.dbErrorCode = 'MONGO_URI_INVALID_FORMAT';
    err.isDatabaseError = true;
    throw err;
  }

  const isAtlas = /\.mongodb\.net(?::\d+)?(?:,|$)/i.test(hostPart);
  const overrideDbName = (process.env.MONGODB_DB_NAME || '').trim();

  if (isAtlas && !dbNameInUri && !overrideDbName && !dbNameWarningLogged && process.env.NODE_ENV !== 'test') {
    dbNameWarningLogged = true;
    console.warn(
      '[DIORA DB WARN] MONGODB_URI does not include an explicit database name (defaulting to "test"). Set "/diora" in MONGODB_URI or set MONGODB_DB_NAME=diora.'
    );
  }

  return {
    uri,
    scheme: schemeMatch[1].toLowerCase(),
    isAtlas,
    dbName: overrideDbName || dbNameInUri || undefined,
  };
};

const connectWithRetry = async ({ uri, dbName }) => {
  const serverless = isServerlessEnv();
  const production = isProductionEnv();
  const configuredRetries = Number.parseInt(process.env.MONGO_CONNECT_RETRIES || '', 10);
  const maxAttempts = Number.isFinite(configuredRetries)
    ? Math.max(1, Math.min(5, configuredRetries))
    : serverless
      ? 2
      : 3;

  const options = {
    autoIndex: !production,
    maxPoolSize: serverless ? 5 : 10,
    minPoolSize: 0,
    serverSelectionTimeoutMS: serverless ? 6000 : 10000,
    connectTimeoutMS: 10000,
    socketTimeoutMS: 45000,
    family: 4,
    ...(dbName ? { dbName } : {}),
  };

  let lastErr;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const conn = await mongoose.connect(uri, options);
      return conn;
    } catch (err) {
      lastErr = err;
      const code = classifyMongoError(err);
      err.isDatabaseError = true;
      err.dbErrorCode = code;

      if (NON_RETRYABLE_CODES.has(code) || attempt >= maxAttempts) {
        throw err;
      }

      const delayMs = 500 * attempt;
      if (process.env.NODE_ENV !== 'test') {
        console.warn(
          `[DIORA DB RETRY] Attempt ${attempt}/${maxAttempts} failed (${code}). Retrying in ${delayMs}ms...`
        );
      }
      await sleep(delayMs);
    }
  }
  throw lastErr;
};

const connectDB = async () => {
  const parsed = parseAndValidateMongoUri(process.env.MONGODB_URI);

  if (mongoose.connection.readyState === 1 && globalCache.conn) {
    return globalCache.conn;
  }

  if (!globalCache.promise) {
    mongoose.set('strictQuery', true);

    globalCache.promise = connectWithRetry(parsed)
      .then((conn) => {
        globalCache.conn = conn;
        if (process.env.NODE_ENV !== 'test') {
          const safeTarget = parsed.isAtlas ? 'mongodb-atlas' : conn.connection.host;
          console.log(`MongoDB connected: ${safeTarget}/${conn.connection.name}`);
        }
        return conn;
      })
      .catch((err) => {
        globalCache.promise = null;
        globalCache.conn = null;
        err.isDatabaseError = true;
        err.dbErrorCode = err.dbErrorCode || classifyMongoError(err);
        throw err;
      });
  }

  globalCache.conn = await globalCache.promise;
  return globalCache.conn;
};

export const disconnectDB = async () => {
  globalCache.promise = null;
  globalCache.conn = null;
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
};

export default connectDB;

import mongoose from 'mongoose';

// Cache the Mongoose connection across Vercel serverless warm invocations
const globalCache =
  globalThis.__dioraMongooseCache || (globalThis.__dioraMongooseCache = { conn: null, promise: null });

/**
 * Classifies Mongoose / MongoDB driver connection failures into a secret-free diagnostic code.
 * Never returns raw URIs, credentials, or internal cluster hostnames.
 */
export const classifyMongoError = (err) => {
  if (!err) return 'MONGO_CONNECTION_ERROR';
  const name = String(err.name || '');
  const msg = String(err.message || '');
  const code = err.code;

  if (code === 'MONGO_URI_MISSING' || msg.includes('MONGODB_URI is not configured')) {
    return 'MONGO_URI_MISSING';
  }
  if (
    name === 'MongoParseError' ||
    /invalid scheme|invalid connection string|unescaped|mongodb(\+srv)?:\/\//i.test(msg)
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
    /ECONNREFUSED|timed out|whitelist|IP that isn't whitelisted|server selection/i.test(msg)
  ) {
    return 'MONGO_NETWORK_OR_IP_BLOCKED';
  }
  return 'MONGO_CONNECTION_ERROR';
};

const connectDB = async () => {
  // Trim whitespace and strip accidental surrounding quotes pasted in hosting dashboards
  const uri = (process.env.MONGODB_URI || '').trim().replace(/^["']|["']$/g, '');
  if (!uri) {
    const err = new Error('MONGODB_URI is not configured in environment variables.');
    err.statusCode = 503;
    err.code = 'MONGO_URI_MISSING';
    err.isDatabaseError = true;
    throw err;
  }

  if (mongoose.connection.readyState === 1 && globalCache.conn) {
    return globalCache.conn;
  }

  if (!globalCache.promise) {
    mongoose.set('strictQuery', true);

    globalCache.promise = mongoose
      .connect(uri, {
        autoIndex: true,
        maxPoolSize: 10,
        serverSelectionTimeoutMS: 10000,
        socketTimeoutMS: 45000,
      })
      .then((conn) => {
        globalCache.conn = conn;
        console.log(`MongoDB connected: ${conn.connection.host}/${conn.connection.name}`);
        return conn;
      })
      .catch((err) => {
        globalCache.promise = null;
        globalCache.conn = null;
        err.isDatabaseError = true;
        err.dbErrorCode = classifyMongoError(err);
        throw err;
      });
  }

  globalCache.conn = await globalCache.promise;
  return globalCache.conn;
};

export default connectDB;

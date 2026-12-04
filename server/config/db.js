import mongoose from 'mongoose';

// Cache the Mongoose connection across Vercel serverless warm invocations
const globalCache =
  globalThis.__dioraMongooseCache || (globalThis.__dioraMongooseCache = { conn: null, promise: null });

const connectDB = async () => {
  const uri = (process.env.MONGODB_URI || '').trim();
  if (!uri) {
    const err = new Error('MONGODB_URI is not configured in environment variables.');
    err.statusCode = 503;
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
        throw err;
      });
  }

  globalCache.conn = await globalCache.promise;
  return globalCache.conn;
};

export default connectDB;

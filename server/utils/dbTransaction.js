import mongoose from 'mongoose';
import AppError from './AppError.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const isTransactionUnsupportedError = (err) => {
  if (!err) return false;
  const msg = String(err.message || '');
  return (
    err.code === 20 ||
    err.codeName === 'IllegalOperation' ||
    /Transaction numbers are only allowed on a replica set member or mongos/i.test(msg)
  );
};

export const isTransientTransactionError = (err) => {
  if (!err) return false;
  if (typeof err.hasErrorLabel === 'function') {
    if (
      err.hasErrorLabel('TransientTransactionError') ||
      err.hasErrorLabel('UnknownTransactionCommitResult')
    ) {
      return true;
    }
  }
  const labels = Array.isArray(err.errorLabels) ? err.errorLabels : [];
  if (
    labels.includes('TransientTransactionError') ||
    labels.includes('UnknownTransactionCommitResult')
  ) {
    return true;
  }
  return (
    err.code === 112 || // WriteConflict
    err.code === 251 || // NoSuchTransaction
    err.codeName === 'WriteConflict' ||
    /WriteConflict/i.test(String(err.message || ''))
  );
};

/**
 * Ensures collections participating in multi-document transactions already exist before
 * concurrent transactions execute, preventing MongoDB catalog-lock conflicts.
 */
const initializedConnections = new WeakSet();

export const ensureTransactionalCollectionsReady = async (models = []) => {
  const conn = mongoose.connection;
  if (conn.readyState !== 1 || initializedConnections.has(conn)) return;

  for (const Model of models) {
    if (!Model?.createCollection) continue;
    try {
      await Model.createCollection();
    } catch (err) {
      // Ignore NamespaceExists (code 48)
      if (err?.code !== 48) throw err;
    }
  }
  initializedConnections.add(conn);
};

/**
 * Executes a multi-document unit of work inside a real MongoDB ACID transaction
 * (`session.withTransaction()`).
 *
 * - Retries transient write-conflict / commit errors with jittered backoff.
 * - NEVER silently falls back to unsafe sequential writes if the MongoDB deployment
 *   does not support transactions (e.g., standalone non-replica-set mongod).
 */
export const runInTransaction = async (work, { maxRetries = 5, models = [] } = {}) => {
  if (models.length > 0) {
    await ensureTransactionalCollectionsReady(models);
  }

  let lastErr;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    const session = await mongoose.startSession();
    try {
      let result;
      await session.withTransaction(
        async () => {
          result = await work(session);
        },
        {
          readConcern: { level: 'majority' },
          writeConcern: { w: 'majority' },
          readPreference: 'primary',
        }
      );
      return result;
    } catch (err) {
      lastErr = err;

      if (isTransactionUnsupportedError(err)) {
        const unsupportedErr = new AppError(
          'Atomic database transactions require a MongoDB replica set (such as MongoDB Atlas or local mongod initialized with --replSet). Refusing unsafe non-transactional write.',
          503
        );
        unsupportedErr.code = 'MONGO_TRANSACTIONS_UNSUPPORTED';
        unsupportedErr.isOperational = true;
        throw unsupportedErr;
      }

      // Never retry deterministic domain errors (AppError 4xx, validation, duplicate key)
      if (err instanceof AppError || !isTransientTransactionError(err) || attempt >= maxRetries) {
        throw err;
      }

      const backoffMs = 40 * attempt + Math.floor(Math.random() * 60);
      await sleep(backoffMs);
    } finally {
      await session.endSession();
    }
  }

  throw lastErr;
};

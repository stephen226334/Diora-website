import rateLimit from 'express-rate-limit';
import { isServerlessEnv } from '../config/env.js';

let distributedStoreFactory = null;
let serverlessWarningLogged = false;

/**
 * Integration hook allowing production deployments to register an external distributed
 * `express-rate-limit` compatible store (e.g., `rate-limit-redis` / Upstash Redis).
 */
export const setRateLimitStoreFactory = (factoryFn) => {
  distributedStoreFactory = typeof factoryFn === 'function' ? factoryFn : null;
};

export const getRateLimitStoreStatus = () => {
  const hasRedisConfig = Boolean(process.env.REDIS_URL || process.env.UPSTASH_REDIS_REST_URL);
  const usingDistributedStore = Boolean(distributedStoreFactory);
  return {
    mode: usingDistributedStore ? 'distributed' : 'memory',
    hasRedisEnvConfigured: hasRedisConfig,
    serverlessWarning: isServerlessEnv() && !usingDistributedStore,
  };
};

const parseDynamicMax = (envKey, fallback) => () => {
  const raw = Number.parseInt(process.env[envKey] || '', 10);
  if (Number.isFinite(raw) && raw > 0) return raw;
  return fallback;
};

const createEndpointLimiter = ({
  name,
  windowMs = 15 * 60 * 1000,
  defaultMax,
  envMaxKey,
  message,
  skip,
}) => {
  if (isServerlessEnv() && !distributedStoreFactory && !serverlessWarningLogged && process.env.NODE_ENV !== 'test') {
    serverlessWarningLogged = true;
    console.warn(
      '[DIORA RATE LIMIT WARN] Serverless runtime detected without a distributed rate-limit store. In-memory MemoryStore resets per instance; attach Redis/Upstash via REDIS_URL / UPSTASH_REDIS_REST_URL before production launch.'
    );
  }

  return rateLimit({
    windowMs,
    limit: parseDynamicMax(envMaxKey, defaultMax),
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip,
    ...(distributedStoreFactory ? { store: distributedStoreFactory(name) } : {}),
    message: {
      success: false,
      message,
    },
  });
};

export const globalApiLimiter = createEndpointLimiter({
  name: 'global-api',
  defaultMax: 800,
  envMaxKey: 'RATE_LIMIT_GLOBAL_MAX',
  message: 'Too many requests from this IP. Please slow down.',
});

export const loginLimiter = createEndpointLimiter({
  name: 'auth-login',
  defaultMax: 15,
  envMaxKey: 'RATE_LIMIT_LOGIN_MAX',
  message: 'Too many login attempts. Please wait 15 minutes before trying again.',
});

export const registerLimiter = createEndpointLimiter({
  name: 'auth-register',
  defaultMax: 10,
  envMaxKey: 'RATE_LIMIT_REGISTER_MAX',
  message: 'Too many registration attempts from this IP. Please try again later.',
});

export const passwordResetLimiter = createEndpointLimiter({
  name: 'auth-password-reset',
  defaultMax: 8,
  envMaxKey: 'RATE_LIMIT_RESET_MAX',
  message: 'Too many password reset requests. Please try again shortly.',
});

export const publicFormLimiter = createEndpointLimiter({
  name: 'public-forms',
  defaultMax: 20,
  envMaxKey: 'RATE_LIMIT_PUBLIC_FORM_MAX',
  message: 'Too many form submissions from this IP. Please try again later.',
});

export const searchLimiter = createEndpointLimiter({
  name: 'product-search',
  defaultMax: 120,
  envMaxKey: 'RATE_LIMIT_SEARCH_MAX',
  message: 'Too many search requests. Please pause briefly.',
  skip: (req) => !req.query?.search && !req.query?.tag,
});

export const couponLimiter = createEndpointLimiter({
  name: 'coupon-apply',
  defaultMax: 30,
  envMaxKey: 'RATE_LIMIT_COUPON_MAX',
  message: 'Too many coupon validation attempts. Please try again later.',
});

export const checkoutLimiter = createEndpointLimiter({
  name: 'checkout-payment',
  defaultMax: 30,
  envMaxKey: 'RATE_LIMIT_CHECKOUT_MAX',
  message: 'Too many checkout attempts. Please wait a few moments before retrying.',
});

export const uploadLimiter = createEndpointLimiter({
  name: 'file-uploads',
  defaultMax: 25,
  envMaxKey: 'RATE_LIMIT_UPLOAD_MAX',
  message: 'Too many file uploads from this IP. Please try again later.',
});

export const adminLimiter = createEndpointLimiter({
  name: 'admin-ops',
  defaultMax: 300,
  envMaxKey: 'RATE_LIMIT_ADMIN_MAX',
  message: 'Admin API rate limit exceeded. Please slow down.',
});

export const webhookLimiter = createEndpointLimiter({
  name: 'payment-webhooks',
  defaultMax: 300,
  envMaxKey: 'RATE_LIMIT_WEBHOOK_MAX',
  message: 'Webhook rate limit exceeded. Please retry shortly.',
});

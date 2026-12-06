const isProductionRuntime = () =>
  process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);

const PLACEHOLDER_RE = /replace_with|your_|changeme|example_secret|xxxx|<[^>]+>/i;
const SUPPORTED_PROVIDERS = new Set(['razorpay']);
const SUPPORTED_MODES = new Set(['demo', 'sandbox', 'live']);
const SUPPORTED_CURRENCIES = new Set(['INR']);

export const getPaymentConfig = () => {
  const prod = isProductionRuntime();
  const provider = String(process.env.PAYMENT_PROVIDER || 'razorpay')
    .trim()
    .toLowerCase();

  const rawMode = String(process.env.PAYMENT_MODE || '')
    .trim()
    .toLowerCase();
  // Default to 'sandbox' in production (never 'demo'); locally default to 'sandbox' if key present else 'demo'
  const keyId = String(process.env.RAZORPAY_KEY_ID || '').trim();
  const keySecret = String(process.env.RAZORPAY_KEY_SECRET || '').trim();
  const webhookSecret = String(process.env.RAZORPAY_WEBHOOK_SECRET || '').trim();

  let mode = rawMode;
  if (!mode) {
    mode = prod ? 'sandbox' : keyId && keySecret ? 'sandbox' : 'demo';
  }

  const currency = String(process.env.PAYMENT_CURRENCY || 'INR')
    .trim()
    .toUpperCase();

  // Only permit custom API base URL in non-production environments (used for isolated HTTP mock tests)
  const rawApiBase = !prod ? String(process.env.RAZORPAY_API_BASE_URL || '').trim() : '';
  const apiBaseUrl = (rawApiBase || 'https://api.razorpay.com/v1').replace(/\/+$/, '');

  // Configurable inventory reservation expiry for pending online checkout orders (default 15 minutes)
  const rawMinutes = Number.parseFloat(process.env.PAYMENT_RESERVATION_TTL_MINUTES || '');
  const ttlMinutes =
    Number.isFinite(rawMinutes) && rawMinutes >= 1 && rawMinutes <= 1440 ? rawMinutes : 15;
  const rawTestMs =
    process.env.NODE_ENV === 'test' ? Number.parseInt(process.env.PAYMENT_RESERVATION_TTL_MS || '', 10) : NaN;
  const reservationTtlMs =
    Number.isFinite(rawTestMs) && rawTestMs >= 50 ? rawTestMs : Math.round(ttlMinutes * 60 * 1000);

  const hasValidKeyId = Boolean(keyId) && !PLACEHOLDER_RE.test(keyId);
  const hasValidKeySecret = Boolean(keySecret) && !PLACEHOLDER_RE.test(keySecret);
  const hasValidWebhookSecret = Boolean(webhookSecret) && !PLACEHOLDER_RE.test(webhookSecret);
  const gatewayConfigured = hasValidKeyId && hasValidKeySecret;
  const webhookConfigured = hasValidWebhookSecret;

  return {
    provider,
    mode,
    currency,
    isProduction: prod,
    keyId: hasValidKeyId ? keyId : '',
    keySecret: hasValidKeySecret ? keySecret : '',
    webhookSecret: hasValidWebhookSecret ? webhookSecret : '',
    apiBaseUrl,
    reservationTtlMs,
    gatewayConfigured,
    webhookConfigured,
  };
};

/**
 * Demo/simulated payments are strictly prohibited in production environments and in live payment mode.
 */
export const isDemoPaymentAllowed = () => {
  if (isProductionRuntime()) return false;
  const cfg = getPaymentConfig();
  if (cfg.mode === 'live') return false;
  return true;
};

/**
 * Validates payment configuration without leaking any credentials.
 * - In production: requires supported provider, non-demo mode, real non-placeholder Razorpay keys + webhook secret,
 *   and key prefix matching mode (`rzp_live_` for live, `rzp_test_` for sandbox).
 * - In development/test: never blocks startup when sandbox keys are absent; emits clear warnings only.
 */
export const validatePaymentConfig = () => {
  const cfg = getPaymentConfig();
  const errors = [];
  const warnings = [];

  if (!SUPPORTED_PROVIDERS.has(cfg.provider)) {
    errors.push(`Unsupported PAYMENT_PROVIDER "${cfg.provider}". Supported providers: razorpay.`);
  }

  if (!SUPPORTED_MODES.has(cfg.mode)) {
    errors.push(`Invalid PAYMENT_MODE "${cfg.mode}". Use sandbox, live, or demo (non-production only).`);
  }

  if (!SUPPORTED_CURRENCIES.has(cfg.currency)) {
    errors.push(`Unsupported PAYMENT_CURRENCY "${cfg.currency}". DIORA currently supports INR.`);
  }

  if (cfg.isProduction) {
    if (cfg.mode === 'demo') {
      errors.push('PAYMENT_MODE=demo is strictly prohibited in production environments.');
    }
    if (!cfg.keyId) {
      errors.push('RAZORPAY_KEY_ID is missing or contains placeholder text in production.');
    }
    if (!cfg.keySecret) {
      errors.push('RAZORPAY_KEY_SECRET is missing or contains placeholder text in production.');
    }
    if (!cfg.webhookSecret) {
      errors.push('RAZORPAY_WEBHOOK_SECRET is missing or contains placeholder text in production.');
    }
    if (cfg.keyId && cfg.mode === 'live' && !cfg.keyId.startsWith('rzp_live_')) {
      errors.push('PAYMENT_MODE=live requires a live Razorpay key ID prefixed with "rzp_live_".');
    }
    if (cfg.keyId && cfg.mode === 'sandbox' && !cfg.keyId.startsWith('rzp_test_')) {
      errors.push('PAYMENT_MODE=sandbox requires a sandbox Razorpay key ID prefixed with "rzp_test_".');
    }
  } else {
    if (cfg.mode === 'live') {
      warnings.push('PAYMENT_MODE=live is set in a non-production environment; use sandbox or demo locally.');
    }
    if (!cfg.gatewayConfigured) {
      warnings.push(
        'Razorpay sandbox keys (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) are not configured locally; gateway API calls require sandbox credentials or mock transport.'
      );
    }
    if (!cfg.webhookConfigured) {
      warnings.push('RAZORPAY_WEBHOOK_SECRET is not configured locally.');
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    config: {
      provider: cfg.provider,
      mode: cfg.mode,
      currency: cfg.currency,
      gatewayConfigured: cfg.gatewayConfigured,
      webhookConfigured: cfg.webhookConfigured,
      demoEnabled: isDemoPaymentAllowed(),
    },
  };
};

/**
 * Returns strictly public, non-secret payment capabilities for frontend checkout rendering.
 */
export const getPublicPaymentConfig = () => {
  const cfg = getPaymentConfig();
  return {
    provider: cfg.provider,
    mode: cfg.isProduction && cfg.mode === 'demo' ? 'disabled' : cfg.mode,
    currency: cfg.currency,
    gatewayReady: cfg.gatewayConfigured,
    keyId: cfg.gatewayConfigured ? cfg.keyId : '',
    demoEnabled: isDemoPaymentAllowed(),
    supportedMethods: ['UPI', 'CARD', 'NETBANKING', 'WALLET', 'COD'],
  };
};

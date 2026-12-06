import crypto from 'crypto';
import AppError from '../../utils/AppError.js';
import { getPaymentConfig } from '../../config/paymentConfig.js';

const DEFAULT_TIMEOUT_MS = 15000;

const timingSafeHexEqual = (expectedHex = '', providedHex = '') => {
  const cleanExpected = String(expectedHex || '').trim().toLowerCase();
  const cleanProvided = String(providedHex || '').trim().toLowerCase();
  if (!cleanExpected || !cleanProvided || !/^[a-f0-9]+$/i.test(cleanProvided)) {
    return false;
  }
  const bufA = Buffer.from(cleanExpected, 'hex');
  const bufB = Buffer.from(cleanProvided, 'hex');
  if (bufA.length === 0 || bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
};

const toSafeGatewayError = (status, body, fallbackMessage) => {
  const desc =
    body?.error?.description ||
    body?.error?.reason ||
    body?.message ||
    fallbackMessage;
  const code = body?.error?.code || 'GATEWAY_ERROR';
  const httpStatus = status >= 400 && status < 500 ? 400 : 502;
  const err = new AppError(`Payment gateway error: ${String(desc).slice(0, 240)}`, httpStatus);
  err.gatewayStatus = status;
  err.gatewayCode = code;
  return err;
};

/**
 * Razorpay REST API v1 provider implementation.
 * - Uses official endpoints:
 *   POST /v1/orders
 *   GET  /v1/payments/:id
 *   GET  /v1/orders/:id/payments
 *   POST /v1/payments/:id/refund
 *   GET  /v1/refunds/:id
 * - Signature verification follows Razorpay's official HMAC-SHA256 specification:
 *   Checkout: HMAC-SHA256(`${razorpay_order_id}|${razorpay_payment_id}`, key_secret)
 *   Webhook:  HMAC-SHA256(rawRequestBody, webhook_secret)
 * - Never logs secrets, Basic Auth headers, or raw signatures.
 */
export class RazorpayProvider {
  constructor({ configProvider = getPaymentConfig, fetchImpl = null } = {}) {
    this.name = 'razorpay';
    this.configProvider = configProvider;
    this.fetchImpl = fetchImpl;
  }

  _requireCredentials() {
    const cfg = this.configProvider();
    if (!cfg.keyId || !cfg.keySecret) {
      throw new AppError(
        'Razorpay payment gateway credentials are not configured on the server.',
        503
      );
    }
    return cfg;
  }

  async _request(method, endpointPath, body = null) {
    const cfg = this._requireCredentials();
    const fetchFn = this.fetchImpl || globalThis.fetch;
    if (typeof fetchFn !== 'function') {
      throw new AppError('HTTP fetch implementation unavailable for payment gateway request.', 500);
    }

    const url = `${cfg.apiBaseUrl}${endpointPath}`;
    const authToken = Buffer.from(`${cfg.keyId}:${cfg.keySecret}`).toString('base64');
    const headers = {
      Authorization: `Basic ${authToken}`,
      Accept: 'application/json',
    };

    const options = {
      method,
      headers,
      signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
    };

    if (body !== null && body !== undefined) {
      headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(body);
    }

    let response;
    try {
      response = await fetchFn(url, options);
    } catch (err) {
      const gatewayErr = new AppError(
        err?.name === 'TimeoutError'
          ? 'Payment gateway request timed out. Please check payment status before retrying.'
          : 'Unable to reach payment gateway. Please try again shortly.',
        502
      );
      gatewayErr.gatewayCode = err?.name === 'TimeoutError' ? 'GATEWAY_TIMEOUT' : 'GATEWAY_UNREACHABLE';
      throw gatewayErr;
    }

    let parsed = {};
    const text = await response.text().catch(() => '');
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = { raw: text.slice(0, 200) };
      }
    }

    if (!response.ok) {
      throw toSafeGatewayError(
        response.status,
        parsed,
        `Gateway returned HTTP ${response.status}`
      );
    }

    return parsed;
  }

  /**
   * Creates an authoritative server-side Razorpay order in minor currency units (paise).
   */
  async createPaymentOrder({ amountPaise, currency = 'INR', receipt, notes = {} }) {
    if (!Number.isInteger(amountPaise) || amountPaise < 100) {
      throw new AppError('Payment amount must be at least ₹1.00 (100 paise).', 400);
    }

    const cleanReceipt = String(receipt || '').trim().slice(0, 40);
    const data = await this._request('POST', '/orders', {
      amount: amountPaise,
      currency: String(currency).toUpperCase(),
      receipt: cleanReceipt,
      payment_capture: 1,
      notes,
    });

    if (!data?.id) {
      throw new AppError('Payment gateway did not return a valid order identifier.', 502);
    }

    return {
      provider: this.name,
      gatewayOrderId: String(data.id),
      amountPaise: Number(data.amount),
      currency: String(data.currency || currency).toUpperCase(),
      receipt: String(data.receipt || cleanReceipt),
      status: String(data.status || 'created').toLowerCase(),
      createdAt: data.created_at ? new Date(data.created_at * 1000) : new Date(),
    };
  }

  /**
   * Verifies Razorpay checkout signature using constant-time HMAC-SHA256 comparison.
   */
  verifyPayment({ gatewayOrderId, gatewayPaymentId, gatewaySignature }) {
    const cfg = this._requireCredentials();
    const orderId = String(gatewayOrderId || '').trim();
    const paymentId = String(gatewayPaymentId || '').trim();
    const signature = String(gatewaySignature || '').trim();

    if (!orderId || !paymentId || !signature) {
      return { valid: false, reason: 'missing_parameters' };
    }
    if (!/^order_[A-Za-z0-9]{6,64}$/.test(orderId) || !/^pay_[A-Za-z0-9]{6,64}$/.test(paymentId)) {
      return { valid: false, reason: 'malformed_identifiers' };
    }
    if (!/^[a-f0-9]{64}$/i.test(signature)) {
      return { valid: false, reason: 'malformed_signature' };
    }

    const expected = crypto
      .createHmac('sha256', cfg.keySecret)
      .update(`${orderId}|${paymentId}`)
      .digest('hex');

    const valid = timingSafeHexEqual(expected, signature);
    return {
      valid,
      reason: valid ? 'verified' : 'signature_mismatch',
    };
  }

  /**
   * Verifies Razorpay webhook authenticity against the EXACT untouched raw request body bytes.
   */
  verifyWebhook({ rawBody, signature }) {
    const cfg = this.configProvider();
    if (!cfg.webhookSecret) {
      throw new AppError('Webhook verification secret is not configured on the server.', 503);
    }

    const sig = String(signature || '').trim();
    if (!sig || !/^[a-f0-9]{64}$/i.test(sig)) {
      return { valid: false, reason: 'malformed_or_missing_signature' };
    }

    const bodyBuffer = Buffer.isBuffer(rawBody)
      ? rawBody
      : typeof rawBody === 'string'
        ? Buffer.from(rawBody, 'utf8')
        : null;

    if (!bodyBuffer || bodyBuffer.length === 0) {
      return { valid: false, reason: 'empty_raw_body' };
    }

    const expected = crypto
      .createHmac('sha256', cfg.webhookSecret)
      .update(bodyBuffer)
      .digest('hex');

    const valid = timingSafeHexEqual(expected, sig);
    return {
      valid,
      reason: valid ? 'verified' : 'signature_mismatch',
    };
  }

  /**
   * Fetches authoritative payment state from Razorpay.
   */
  async fetchPayment(gatewayPaymentId) {
    const cleanId = String(gatewayPaymentId || '').trim();
    if (!/^pay_[A-Za-z0-9]{6,64}$/.test(cleanId)) {
      throw new AppError('Invalid gateway payment ID format.', 400);
    }
    const data = await this._request('GET', `/payments/${encodeURIComponent(cleanId)}`);
    return this._normalizePaymentEntity(data);
  }

  /**
   * Fetches all payment attempts recorded against a Razorpay order (used for recovery & reconciliation).
   */
  async fetchOrderPayments(gatewayOrderId) {
    const cleanOrderId = String(gatewayOrderId || '').trim();
    if (!/^order_[A-Za-z0-9]{6,64}$/.test(cleanOrderId)) {
      throw new AppError('Invalid gateway order ID format.', 400);
    }
    const data = await this._request('GET', `/orders/${encodeURIComponent(cleanOrderId)}/payments`);
    const items = Array.isArray(data?.items) ? data.items : [];
    return items.map((item) => this._normalizePaymentEntity(item));
  }

  /**
   * Initiates a full or partial refund via Razorpay Refunds API.
   */
  async createRefund({ gatewayPaymentId, amountPaise, speed = 'normal', notes = {}, receipt = '' }) {
    const cleanPaymentId = String(gatewayPaymentId || '').trim();
    if (!/^pay_[A-Za-z0-9]{6,64}$/.test(cleanPaymentId)) {
      throw new AppError('Invalid gateway payment ID for refund.', 400);
    }
    if (!Number.isInteger(amountPaise) || amountPaise < 100) {
      throw new AppError('Refund amount must be at least ₹1.00 (100 paise).', 400);
    }

    const payload = {
      amount: amountPaise,
      speed: speed === 'optimum' ? 'optimum' : 'normal',
      notes,
    };
    if (receipt) {
      payload.receipt = String(receipt).trim().slice(0, 40);
    }

    const data = await this._request(
      'POST',
      `/payments/${encodeURIComponent(cleanPaymentId)}/refund`,
      payload
    );

    if (!data?.id) {
      throw new AppError('Payment gateway did not return a valid refund identifier.', 502);
    }

    return this._normalizeRefundEntity(data);
  }

  /**
   * Fetches authoritative refund state from Razorpay.
   */
  async fetchRefund(gatewayRefundId) {
    const cleanId = String(gatewayRefundId || '').trim();
    if (!/^rfnd_[A-Za-z0-9]{6,64}$/.test(cleanId)) {
      throw new AppError('Invalid gateway refund ID format.', 400);
    }
    const data = await this._request('GET', `/refunds/${encodeURIComponent(cleanId)}`);
    return this._normalizeRefundEntity(data);
  }

  _normalizePaymentEntity(entity = {}) {
    const rawMethod = String(entity.method || '').toLowerCase();
    let method = 'CARD';
    if (rawMethod === 'upi') method = 'UPI';
    else if (rawMethod === 'card') method = 'CARD';
    else if (rawMethod === 'netbanking') method = 'NETBANKING';
    else if (rawMethod === 'wallet') method = 'WALLET';

    let maskedReference = '';
    if (entity.vpa) {
      maskedReference = String(entity.vpa).slice(0, 64);
    } else if (entity.card?.last4) {
      const network = entity.card?.network || 'CARD';
      maskedReference = `${network} •••• ${String(entity.card.last4).slice(-4)}`;
    } else if (entity.bank) {
      maskedReference = `Netbanking (${String(entity.bank).slice(0, 32)})`;
    } else if (entity.wallet) {
      maskedReference = `Wallet (${String(entity.wallet).slice(0, 32)})`;
    } else if (entity.id) {
      maskedReference = `Razorpay ${String(entity.id)}`;
    }

    return {
      provider: this.name,
      gatewayPaymentId: String(entity.id || ''),
      gatewayOrderId: String(entity.order_id || ''),
      amountPaise: Number(entity.amount || 0),
      currency: String(entity.currency || 'INR').toUpperCase(),
      status: String(entity.status || 'created').toLowerCase(),
      captured: Boolean(entity.captured) || String(entity.status || '').toLowerCase() === 'captured',
      method,
      rawMethod,
      maskedReference,
      errorCode: String(entity.error_code || ''),
      errorDescription: String(entity.error_description || ''),
      amountRefundedPaise: Number(entity.amount_refunded || 0),
      refundStatus: entity.refund_status || null,
      createdAt: entity.created_at ? new Date(entity.created_at * 1000) : null,
    };
  }

  _normalizeRefundEntity(entity = {}) {
    const rawStatus = String(entity.status || 'pending').toLowerCase();
    let status = 'pending';
    if (rawStatus === 'processed') status = 'processed';
    else if (rawStatus === 'failed') status = 'failed';

    return {
      provider: this.name,
      gatewayRefundId: String(entity.id || ''),
      gatewayPaymentId: String(entity.payment_id || ''),
      amountPaise: Number(entity.amount || 0),
      currency: String(entity.currency || 'INR').toUpperCase(),
      status,
      rawStatus,
      receipt: String(entity.receipt || ''),
      speedProcessed: String(entity.speed_processed || entity.speed_requested || 'normal'),
      createdAt: entity.created_at ? new Date(entity.created_at * 1000) : new Date(),
    };
  }
}

export default RazorpayProvider;

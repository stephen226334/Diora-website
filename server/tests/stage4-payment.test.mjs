import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import mongoose from 'mongoose';

// Configure isolated test environment BEFORE importing DIORA app modules
const TEST_KEY_ID = 'rzp_test_stage4MockKey01';
const TEST_KEY_SECRET = 'stage4_mock_razorpay_key_secret_9876543210';
const TEST_WEBHOOK_SECRET = 'stage4_mock_razorpay_webhook_secret_abcdef';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'diora_stage4_isolated_test_jwt_secret_1234567890abcdef';
process.env.CLIENT_URL = 'http://localhost:5173';
process.env.PAYMENT_PROVIDER = 'razorpay';
process.env.PAYMENT_MODE = 'sandbox';
process.env.PAYMENT_CURRENCY = 'INR';
process.env.RAZORPAY_KEY_ID = TEST_KEY_ID;
process.env.RAZORPAY_KEY_SECRET = TEST_KEY_SECRET;
process.env.RAZORPAY_WEBHOOK_SECRET = TEST_WEBHOOK_SECRET;
process.env.RATE_LIMIT_CHECKOUT_MAX = '500';
process.env.RATE_LIMIT_WEBHOOK_MAX = '500';
process.env.RATE_LIMIT_ADMIN_MAX = '500';
process.env.EMAIL_USER = '';
process.env.EMAIL_PASS = '';
delete process.env.VERCEL;
delete process.env.AWS_LAMBDA_FUNCTION_NAME;

const findFreePort = () =>
  new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });

const locateMongodBinary = () => {
  if (process.env.MONGOD_BIN && fs.existsSync(process.env.MONGOD_BIN)) {
    return process.env.MONGOD_BIN;
  }
  const candidates = [
    'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe',
    'C:\\Program Files\\MongoDB\\Server\\7.0\\bin\\mongod.exe',
    'C:\\Program Files\\MongoDB\\Server\\6.0\\bin\\mongod.exe',
    '/usr/bin/mongod',
    '/usr/local/bin/mongod',
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return 'mongod';
};

const waitForPort = (port, timeoutMs = 15000) =>
  new Promise((resolve, reject) => {
    const deadline = Date.now() + timeoutMs;
    const probe = () => {
      const sock = net.createConnection({ host: '127.0.0.1', port });
      sock.on('connect', () => {
        sock.destroy();
        resolve();
      });
      sock.on('error', () => {
        sock.destroy();
        if (Date.now() > deadline) {
          reject(new Error(`Timed out waiting for ephemeral mongod on port ${port}`));
        } else {
          setTimeout(probe, 150);
        }
      });
    };
    probe();
  });

const startEphemeralReplicaSet = async () => {
  const port = await findFreePort();
  const dbPath = fs.mkdtempSync(path.join(os.tmpdir(), 'diora-stage4-rs-'));
  const mongodBin = locateMongodBinary();
  const replSetName = 'dioraStage4Rs';

  const proc = spawn(
    mongodBin,
    [
      '--replSet',
      replSetName,
      '--port',
      String(port),
      '--bind_ip',
      '127.0.0.1',
      '--dbpath',
      dbPath,
      '--quiet',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] }
  );

  await waitForPort(port, 20000);

  const initConn = await mongoose
    .createConnection(`mongodb://127.0.0.1:${port}/admin?directConnection=true`)
    .asPromise();
  try {
    await initConn.db.admin().command({
      replSetInitiate: {
        _id: replSetName,
        members: [{ _id: 0, host: `127.0.0.1:${port}` }],
      },
    });
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      const hello = await initConn.db.admin().command({ hello: 1 });
      if (hello.isWritablePrimary) break;
      await new Promise((r) => setTimeout(r, 150));
    }
  } finally {
    await initConn.close();
  }

  return {
    uri: `mongodb://127.0.0.1:${port}/diora_stage4_test?replicaSet=${replSetName}`,
    stop: async () => {
      try {
        proc.kill();
      } catch {}
      await new Promise((resolve) => {
        proc.once('exit', resolve);
        setTimeout(() => {
          try {
            proc.kill('SIGKILL');
          } catch {}
          resolve();
        }, 1500);
      });
      try {
        fs.rmSync(dbPath, { recursive: true, force: true });
      } catch {}
    },
  };
};

/**
 * Embedded HTTP Mock Razorpay REST API v1 server.
 * Validates genuine HTTP Basic Auth headers, records all calls, and models official Razorpay contracts.
 */
const startMockRazorpayServer = async () => {
  const expectedAuth = `Basic ${Buffer.from(`${TEST_KEY_ID}:${TEST_KEY_SECRET}`).toString('base64')}`;
  const state = {
    orders: new Map(),
    payments: new Map(),
    orderPayments: new Map(),
    refunds: new Map(),
    counters: { createOrder: 0, fetchPayment: 0, fetchOrderPayments: 0, createRefund: 0, fetchRefund: 0 },
    nextRefundMode: 'pending', // 'pending' | 'processed' | 'failed' | 'http502'
    lastCreateOrderBody: null,
  };

  let seq = 1000;
  const nextId = (prefix) => `${prefix}_St4Test${++seq}XYZ`;

  const srv = http.createServer((req, res) => {
    if (req.headers.authorization !== expectedAuth) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 'BAD_REQUEST_ERROR', description: 'Authentication failed' } }));
      return;
    }

    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      const body = raw ? JSON.parse(raw) : {};
      const urlPath = (req.url || '').split('?')[0];

      // POST /v1/orders
      if (req.method === 'POST' && urlPath === '/v1/orders') {
        state.counters.createOrder += 1;
        state.lastCreateOrderBody = body;
        const id = nextId('order');
        const orderObj = {
          id,
          entity: 'order',
          amount: body.amount,
          amount_paid: 0,
          amount_due: body.amount,
          currency: body.currency || 'INR',
          receipt: body.receipt || '',
          status: 'created',
          created_at: Math.floor(Date.now() / 1000),
          notes: body.notes || {},
        };
        state.orders.set(id, orderObj);
        state.orderPayments.set(id, []);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(orderObj));
        return;
      }

      // GET /v1/orders/:id/payments
      const ordPayMatch = urlPath.match(/^\/v1\/orders\/([^/]+)\/payments$/);
      if (req.method === 'GET' && ordPayMatch) {
        state.counters.fetchOrderPayments += 1;
        const items = state.orderPayments.get(ordPayMatch[1]) || [];
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ entity: 'collection', count: items.length, items }));
        return;
      }

      // POST /v1/payments/:id/refund
      const refundCreateMatch = urlPath.match(/^\/v1\/payments\/([^/]+)\/refund$/);
      if (req.method === 'POST' && refundCreateMatch) {
        state.counters.createRefund += 1;
        const payId = refundCreateMatch[1];

        if (state.nextRefundMode === 'http502') {
          res.writeHead(502, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { code: 'GATEWAY_ERROR', description: 'Upstream bank unavailable' } }));
          return;
        }

        const rfndId = nextId('rfnd');
        const status =
          state.nextRefundMode === 'processed'
            ? 'processed'
            : state.nextRefundMode === 'failed'
              ? 'failed'
              : 'pending';

        const refundObj = {
          id: rfndId,
          entity: 'refund',
          amount: body.amount,
          currency: 'INR',
          payment_id: payId,
          status,
          receipt: body.receipt || '',
          speed_requested: body.speed || 'normal',
          speed_processed: body.speed || 'normal',
          notes: body.notes || {},
          created_at: Math.floor(Date.now() / 1000),
        };
        state.refunds.set(rfndId, refundObj);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(refundObj));
        return;
      }

      // GET /v1/payments/:id
      const payFetchMatch = urlPath.match(/^\/v1\/payments\/([^/]+)$/);
      if (req.method === 'GET' && payFetchMatch) {
        state.counters.fetchPayment += 1;
        const payObj = state.payments.get(payFetchMatch[1]);
        if (!payObj) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { code: 'BAD_REQUEST_ERROR', description: 'Payment not found' } }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(payObj));
        return;
      }

      // GET /v1/refunds/:id
      const rfndFetchMatch = urlPath.match(/^\/v1\/refunds\/([^/]+)$/);
      if (req.method === 'GET' && rfndFetchMatch) {
        state.counters.fetchRefund += 1;
        const rfndObj = state.refunds.get(rfndFetchMatch[1]);
        if (!rfndObj) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { code: 'BAD_REQUEST_ERROR', description: 'Refund not found' } }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(rfndObj));
        return;
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { description: `Mock route not found: ${req.method} ${urlPath}` } }));
    });
  });

  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const port = srv.address().port;

  const registerPayment = ({
    gatewayOrderId,
    gatewayPaymentId = nextId('pay'),
    amountPaise,
    currency = 'INR',
    status = 'captured',
    method = 'upi',
    vpa = 'customer@okaxis',
    errorDescription = '',
  }) => {
    const payObj = {
      id: gatewayPaymentId,
      entity: 'payment',
      order_id: gatewayOrderId,
      amount: amountPaise,
      currency,
      status,
      captured: status === 'captured',
      method,
      vpa: method === 'upi' ? vpa : undefined,
      card: method === 'card' ? { last4: '4242', network: 'Visa' } : undefined,
      error_description: errorDescription,
      created_at: Math.floor(Date.now() / 1000),
    };
    state.payments.set(gatewayPaymentId, payObj);
    const list = state.orderPayments.get(gatewayOrderId) || [];
    const idx = list.findIndex((p) => p.id === gatewayPaymentId);
    if (idx >= 0) list[idx] = payObj;
    else list.push(payObj);
    state.orderPayments.set(gatewayOrderId, list);
    return payObj;
  };

  return {
    baseUrl: `http://127.0.0.1:${port}/v1`,
    state,
    nextId,
    registerPayment,
    stop: async () => {
      srv.closeAllConnections?.();
      await new Promise((resolve) => srv.close(resolve));
    },
  };
};

const signCheckoutCallback = (orderId, paymentId, secret = TEST_KEY_SECRET) =>
  crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');

const signWebhookBody = (rawBody, secret = TEST_WEBHOOK_SECRET) =>
  crypto.createHmac('sha256', secret).update(rawBody).digest('hex');

// Dynamic imports after environment initialization
const mockRazorpay = await startMockRazorpayServer();
process.env.RAZORPAY_API_BASE_URL = mockRazorpay.baseUrl;

const { default: app } = await import('../app.js');
const { default: connectDB, disconnectDB } = await import('../config/db.js');
const { validateRuntimeEnvironment } = await import('../config/env.js');
const { assertValidPaymentTransition } = await import('../services/payments/paymentStateMachine.js');
const { setTestTransactionFaultHook } = await import('../services/payments/paymentService.js');
const { default: User } = await import('../models/User.js');
const { default: Category } = await import('../models/Category.js');
const { default: Product } = await import('../models/Product.js');
const { default: Cart } = await import('../models/Cart.js');
const { default: Order } = await import('../models/Order.js');
const { default: Payment } = await import('../models/Payment.js');
const { default: IdempotencyKey } = await import('../models/IdempotencyKey.js');
const { default: WebhookEvent } = await import('../models/WebhookEvent.js');
const { default: StoreSettings } = await import('../models/StoreSettings.js');

describe('DIORA Stage 4 — Payment Gateway, Webhooks, Verification, Refunds & Recovery (40 Tests)', () => {
  let replicaSet;
  let server;
  let basePort;

  let adminToken;
  let customerA;
  let customerAToken;
  let customerBToken;
  let categoryDoc;
  let productDoc;

  const shippingAddressFixture = {
    fullName: 'Aanya Kapoor',
    phone: '+91 9876543210',
    line1: '14 Kala Ghoda Courtyard',
    city: 'Mumbai',
    state: 'Maharashtra',
    postalCode: '400001',
    country: 'India',
  };

  const rawRequest = (method, reqPath, { rawBody = null, headers = {} } = {}) =>
    new Promise((resolve, reject) => {
      const reqHeaders = { ...headers };
      let payload = null;
      if (rawBody !== null && rawBody !== undefined) {
        payload = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody));
        reqHeaders['Content-Length'] = payload.length;
      }

      const req = http.request(
        {
          hostname: '127.0.0.1',
          port: basePort,
          path: reqPath,
          method,
          headers: reqHeaders,
        },
        (res) => {
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => {
            const text = Buffer.concat(chunks).toString('utf8');
            let parsed = {};
            try {
              parsed = text ? JSON.parse(text) : {};
            } catch {
              parsed = { raw: text };
            }
            resolve({ status: res.statusCode, headers: res.headers, body: parsed, rawText: text });
          });
        }
      );

      req.on('error', reject);
      if (payload) req.write(payload);
      req.end();
    });

  const api = (method, reqPath, { body, token, headers = {} } = {}) => {
    const reqHeaders = { ...headers };
    if (token) reqHeaders.Authorization = `Bearer ${token}`;
    let rawBody = null;
    if (body !== undefined) {
      rawBody = JSON.stringify(body);
      reqHeaders['Content-Type'] = 'application/json';
    }
    return rawRequest(method, reqPath, { rawBody, headers: reqHeaders });
  };

  const sendSignedWebhook = (payloadObj, { eventId = `evt_${crypto.randomBytes(6).toString('hex')}`, signatureOverride = null } = {}) => {
    const rawBody = Buffer.from(JSON.stringify(payloadObj), 'utf8');
    const signature = signatureOverride !== null ? signatureOverride : signWebhookBody(rawBody);
    const headers = {
      'Content-Type': 'application/json',
      'X-Razorpay-Event-Id': eventId,
    };
    if (signature !== '') {
      headers['X-Razorpay-Signature'] = signature;
    }
    return rawRequest('POST', '/api/webhooks/razorpay', { rawBody, headers });
  };

  const createPendingOnlineOrder = async (token = customerAToken, qty = 1, keyPrefix = 'ord') => {
    const res = await api('POST', '/api/orders/checkout', {
      token,
      headers: { 'Idempotency-Key': `${keyPrefix}-${crypto.randomBytes(6).toString('hex')}` },
      body: {
        paymentMethod: 'UPI',
        shippingAddress: shippingAddressFixture,
        items: [{ productId: productDoc._id.toString(), quantity: qty }],
      },
    });
    assert.equal(res.status, 201, `Checkout order creation failed: ${JSON.stringify(res.body)}`);
    return res.body.order;
  };

  const createOrderAndGatewayPayment = async (token = customerAToken, qty = 1) => {
    const order = await createPendingOnlineOrder(token, qty);
    const payOrderRes = await api('POST', '/api/payments/orders', {
      token,
      headers: { 'Idempotency-Key': `pord-${crypto.randomBytes(6).toString('hex')}` },
      body: { orderId: order._id },
    });
    assert.equal(payOrderRes.status, 201, `Gateway order create failed: ${JSON.stringify(payOrderRes.body)}`);
    return {
      order,
      payment: payOrderRes.body.payment,
      checkout: payOrderRes.body.checkout,
    };
  };

  const createCapturedOrderAndPayment = async (token = customerAToken, qty = 1) => {
    const { order, payment, checkout } = await createOrderAndGatewayPayment(token, qty);
    const rzpPay = mockRazorpay.registerPayment({
      gatewayOrderId: checkout.gatewayOrderId,
      amountPaise: checkout.amountPaise,
      currency: 'INR',
      status: 'captured',
    });
    const sig = signCheckoutCallback(checkout.gatewayOrderId, rzpPay.id);
    const verifyRes = await api('POST', '/api/payments/verify', {
      token,
      body: {
        orderId: order._id,
        razorpay_order_id: checkout.gatewayOrderId,
        razorpay_payment_id: rzpPay.id,
        razorpay_signature: sig,
      },
    });
    assert.equal(verifyRes.status, 200, `Verify failed: ${JSON.stringify(verifyRes.body)}`);
    return {
      order: verifyRes.body.order,
      payment: verifyRes.body.payment,
      gatewayOrderId: checkout.gatewayOrderId,
      gatewayPaymentId: rzpPay.id,
    };
  };

  before(async () => {
    replicaSet = await startEphemeralReplicaSet();
    process.env.MONGODB_URI = replicaSet.uri;
    await connectDB();

    await Promise.all([
      User.createIndexes(),
      Category.createIndexes(),
      Product.createIndexes(),
      Order.createIndexes(),
      Payment.createIndexes(),
      IdempotencyKey.createIndexes(),
      WebhookEvent.createIndexes(),
    ]);

    await StoreSettings.create({
      storeName: 'DIORA Stage 4 Test Store',
      freeShippingThreshold: 3000,
      standardShippingFee: 150,
      taxRate: 3,
    });

    await User.create({
      name: 'Stage4 Admin',
      email: 'admin.stage4@diora.test',
      password: 'AdminStrong!2026',
      role: 'admin',
      isActive: true,
    });

    customerA = await User.create({
      name: 'Aanya Kapoor',
      email: 'aanya.stage4@diora.test',
      password: 'AanyaStrong!2026',
      role: 'customer',
      isActive: true,
    });

    await User.create({
      name: 'Riya Sharma',
      email: 'riya.stage4@diora.test',
      password: 'RiyaStrong!2026',
      role: 'customer',
      isActive: true,
    });

    categoryDoc = await Category.create({
      name: 'Bespoke Necklaces',
      slug: 'bespoke-necklaces',
      image: 'https://images.unsplash.com/photo-1611591437281-460bfbe1220a?w=400',
    });

    productDoc = await Product.create({
      name: 'Aurelia Kundan Choker',
      slug: 'aurelia-kundan-choker',
      sku: 'DIORA-S4-001',
      category: categoryDoc._id,
      price: 5000,
      discountPrice: 4000,
      stock: 50,
      availability: 'in_stock',
      isActive: true,
      description: 'Handcrafted 22K gold-plated choker with baroque pearl drops.',
      images: [{ url: 'https://images.unsplash.com/photo-1611591437281-460bfbe1220a?w=400', alt: 'Choker' }],
    });

    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    basePort = server.address().port;

    const admLogin = await api('POST', '/api/auth/login', {
      body: { email: 'admin.stage4@diora.test', password: 'AdminStrong!2026' },
    });
    assert.equal(admLogin.status, 200);
    adminToken = admLogin.body.token;

    const aLogin = await api('POST', '/api/auth/login', {
      body: { email: 'aanya.stage4@diora.test', password: 'AanyaStrong!2026' },
    });
    assert.equal(aLogin.status, 200);
    customerAToken = aLogin.body.token;

    const bLogin = await api('POST', '/api/auth/login', {
      body: { email: 'riya.stage4@diora.test', password: 'RiyaStrong!2026' },
    });
    assert.equal(bLogin.status, 200);
    customerBToken = bLogin.body.token;
  });

  after(async () => {
    setTestTransactionFaultHook(null);
    if (server) {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    }
    await mockRazorpay.stop();
    await disconnectDB();
    if (replicaSet) {
      await replicaSet.stop();
    }
  });

  // =========================================================================
  // GATEWAY ORDER CREATION (Tests 1 - 7)
  // =========================================================================

  test('1. Gateway Order Creation — authenticated customer creates a payment order with public checkout payload only', async () => {
    const order = await createPendingOnlineOrder(customerAToken, 1);
    const res = await api('POST', '/api/payments/orders', {
      token: customerAToken,
      headers: { 'Idempotency-Key': 's4-create-01' },
      body: { orderId: order._id },
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.success, true);
    assert.equal(res.body.checkout.keyId, TEST_KEY_ID);
    assert.match(res.body.checkout.gatewayOrderId, /^order_/);
    assert.equal(res.body.payment.status, 'created');
    assert.equal(res.body.payment.isDemo, false);
    assert.equal(res.rawText.includes(TEST_KEY_SECRET), false, 'Secret key must NEVER appear in response');
    assert.equal(res.rawText.includes(TEST_WEBHOOK_SECRET), false, 'Webhook secret must NEVER appear in response');
  });

  test('2. Gateway Order Creation — unauthenticated request is rejected with 401', async () => {
    const res = await api('POST', '/api/payments/orders', {
      body: { orderId: new mongoose.Types.ObjectId().toString() },
    });
    assert.equal(res.status, 401);
  });

  test('3. Gateway Order Creation — customer B cannot create payment order for customer A order (403)', async () => {
    const orderA = await createPendingOnlineOrder(customerAToken, 1);
    const res = await api('POST', '/api/payments/orders', {
      token: customerBToken,
      body: { orderId: orderA._id },
    });
    assert.equal(res.status, 403);
  });

  test('4. Gateway Order Creation — client-supplied amount, currency, discount, or status is rejected (400)', async () => {
    const order = await createPendingOnlineOrder(customerAToken, 1);
    const beforeCalls = mockRazorpay.state.counters.createOrder;
    const res = await api('POST', '/api/payments/orders', {
      token: customerAToken,
      body: { orderId: order._id, amount: 1, currency: 'USD', status: 'captured' },
    });
    assert.equal(res.status, 400);
    assert.equal(mockRazorpay.state.counters.createOrder, beforeCalls);
  });

  test('5. Gateway Order Creation — gateway order amount strictly matches server-calculated database total (in paise)', async () => {
    const order = await createPendingOnlineOrder(customerAToken, 2);
    // 2 * 4000 = 8000 subtotal, free shipping >= 3000, 3% GST = 240 -> 8240 INR = 824000 paise
    assert.equal(order.totalAmount, 8240);

    const res = await api('POST', '/api/payments/orders', {
      token: customerAToken,
      body: { orderId: order._id },
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.checkout.amount, 8240);
    assert.equal(res.body.checkout.amountPaise, 824000);
    assert.equal(mockRazorpay.state.lastCreateOrderBody.amount, 824000);
    assert.equal(mockRazorpay.state.lastCreateOrderBody.currency, 'INR');
  });

  test('6. Gateway Order Creation — repeated payment-order request with same Idempotency-Key is idempotent (mismatched payload 409)', async () => {
    const order1 = await createPendingOnlineOrder(customerAToken, 1);
    const order2 = await createPendingOnlineOrder(customerAToken, 1);
    const key = 's4-idem-payord-06';

    const beforeCalls = mockRazorpay.state.counters.createOrder;
    const first = await api('POST', '/api/payments/orders', {
      token: customerAToken,
      headers: { 'Idempotency-Key': key },
      body: { orderId: order1._id },
    });
    assert.equal(first.status, 201);

    const replay = await api('POST', '/api/payments/orders', {
      token: customerAToken,
      headers: { 'Idempotency-Key': key },
      body: { orderId: order1._id },
    });
    assert.equal(replay.status, 200);
    assert.equal(replay.headers['x-idempotent-replayed'], 'true');
    assert.equal(replay.body.checkout.gatewayOrderId, first.body.checkout.gatewayOrderId);
    assert.equal(mockRazorpay.state.counters.createOrder, beforeCalls + 1, 'Gateway must be called only once');

    // Reusing the same explicit Idempotency-Key for a different order must fail 409
    const mismatch = await api('POST', '/api/payments/orders', {
      token: customerAToken,
      headers: { 'Idempotency-Key': key },
      body: { orderId: order2._id },
    });
    assert.equal(mismatch.status, 409);
  });

  test('7. Gateway Order Creation — duplicate active payment attempts for the same order reuse existing gateway order', async () => {
    const order = await createPendingOnlineOrder(customerAToken, 1);
    const beforeCalls = mockRazorpay.state.counters.createOrder;

    const first = await api('POST', '/api/payments/orders', {
      token: customerAToken,
      headers: { 'Idempotency-Key': 's4-active-first-07' },
      body: { orderId: order._id },
    });
    assert.equal(first.status, 201);

    // Different Idempotency-Key on the SAME order while active payment order exists must NOT create a 2nd Razorpay order
    const second = await api('POST', '/api/payments/orders', {
      token: customerAToken,
      headers: { 'Idempotency-Key': 's4-active-second-07' },
      body: { orderId: order._id },
    });
    assert.equal(second.status, 200);
    assert.equal(second.body.reused, true);
    assert.equal(second.body.checkout.gatewayOrderId, first.body.checkout.gatewayOrderId);
    assert.equal(mockRazorpay.state.counters.createOrder, beforeCalls + 1);
  });

  // =========================================================================
  // SIGNATURE VERIFICATION (Tests 8 - 13)
  // =========================================================================

  test('8. Signature Verification — valid HMAC-SHA256 signature is accepted and confirms payment', async () => {
    const { order, checkout } = await createOrderAndGatewayPayment(customerAToken, 1);
    const rzpPay = mockRazorpay.registerPayment({
      gatewayOrderId: checkout.gatewayOrderId,
      amountPaise: checkout.amountPaise,
      status: 'captured',
    });
    const sig = signCheckoutCallback(checkout.gatewayOrderId, rzpPay.id);

    const res = await api('POST', '/api/payments/verify', {
      token: customerAToken,
      body: {
        orderId: order._id,
        razorpay_order_id: checkout.gatewayOrderId,
        razorpay_payment_id: rzpPay.id,
        razorpay_signature: sig,
      },
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.verified, true);
    assert.equal(res.body.payment.status, 'captured');
    assert.equal(res.body.order.paymentStatus, 'paid');
  });

  test('9. Signature Verification — invalid signature is rejected (400) and order stays unpaid', async () => {
    const { order, checkout } = await createOrderAndGatewayPayment(customerAToken, 1);
    const fakePayId = mockRazorpay.nextId('pay');
    const wrongSig = signCheckoutCallback(checkout.gatewayOrderId, fakePayId, 'wrong_attacker_secret');

    const res = await api('POST', '/api/payments/verify', {
      token: customerAToken,
      body: {
        orderId: order._id,
        razorpay_order_id: checkout.gatewayOrderId,
        razorpay_payment_id: fakePayId,
        razorpay_signature: wrongSig,
      },
    });
    assert.equal(res.status, 400);
    const dbOrder = await Order.findById(order._id);
    assert.equal(dbOrder.paymentStatus, 'pending');
  });

  test('10. Signature Verification — missing signature is rejected (400)', async () => {
    const { order, checkout } = await createOrderAndGatewayPayment(customerAToken, 1);
    const res = await api('POST', '/api/payments/verify', {
      token: customerAToken,
      body: {
        orderId: order._id,
        razorpay_order_id: checkout.gatewayOrderId,
        razorpay_payment_id: mockRazorpay.nextId('pay'),
      },
    });
    assert.equal(res.status, 400);
  });

  test('11. Signature Verification — single-character tampered signature is rejected (400)', async () => {
    const { order, checkout } = await createOrderAndGatewayPayment(customerAToken, 1);
    const payId = mockRazorpay.nextId('pay');
    const validSig = signCheckoutCallback(checkout.gatewayOrderId, payId);
    const flipped = (validSig[0] === 'a' ? 'b' : 'a') + validSig.slice(1);

    const res = await api('POST', '/api/payments/verify', {
      token: customerAToken,
      body: {
        orderId: order._id,
        razorpay_order_id: checkout.gatewayOrderId,
        razorpay_payment_id: payId,
        razorpay_signature: flipped,
      },
    });
    assert.equal(res.status, 400);
  });

  test('12. Signature Verification — wrong gateway order ID is rejected (400)', async () => {
    const { order } = await createOrderAndGatewayPayment(customerAToken, 1);
    const wrongGwOrderId = mockRazorpay.nextId('order');
    const payId = mockRazorpay.nextId('pay');
    const sig = signCheckoutCallback(wrongGwOrderId, payId);

    const res = await api('POST', '/api/payments/verify', {
      token: customerAToken,
      body: {
        orderId: order._id,
        razorpay_order_id: wrongGwOrderId,
        razorpay_payment_id: payId,
        razorpay_signature: sig,
      },
    });
    assert.equal(res.status, 400);
  });

  test('13. Signature Verification — valid signature for Order 1 cannot be applied to Order 2 (400)', async () => {
    const first = await createOrderAndGatewayPayment(customerAToken, 1);
    const second = await createOrderAndGatewayPayment(customerAToken, 1);
    const payId = mockRazorpay.nextId('pay');
    const sigForFirst = signCheckoutCallback(first.checkout.gatewayOrderId, payId);

    const res = await api('POST', '/api/payments/verify', {
      token: customerAToken,
      body: {
        orderId: second.order._id,
        razorpay_order_id: first.checkout.gatewayOrderId,
        razorpay_payment_id: payId,
        razorpay_signature: sigForFirst,
      },
    });
    assert.equal(res.status, 400);
    const dbSecond = await Order.findById(second.order._id);
    assert.equal(dbSecond.paymentStatus, 'pending');
  });

  // =========================================================================
  // PAYMENT STATE CONSISTENCY (Tests 14 - 20)
  // =========================================================================

  test('14. State Consistency — verified payment atomically marks payment captured, order paid/confirmed, deducts stock, clears cart', async () => {
    await Cart.findOneAndUpdate(
      { user: customerA._id },
      { $set: { items: [{ product: productDoc._id, quantity: 1 }] } },
      { upsert: true }
    );
    const stockBefore = (await Product.findById(productDoc._id)).stock;

    const { order, payment } = await createCapturedOrderAndPayment(customerAToken, 1);
    assert.equal(payment.status, 'captured');
    assert.equal(order.paymentStatus, 'paid');
    assert.equal(order.orderStatus, 'confirmed');
    assert.equal(order.inventoryDeducted, true);

    const stockAfter = (await Product.findById(productDoc._id)).stock;
    assert.equal(stockAfter, stockBefore - 1);

    const cartAfter = await Cart.findOne({ user: customerA._id });
    assert.equal(cartAfter.items.length, 0);
  });

  test('15. State Consistency — failed payment does NOT mark order paid and preserves cart & inventory', async () => {
    await Cart.findOneAndUpdate(
      { user: customerA._id },
      { $set: { items: [{ product: productDoc._id, quantity: 1 }] } },
      { upsert: true }
    );
    const stockBefore = (await Product.findById(productDoc._id)).stock;
    const { order, payment, checkout } = await createOrderAndGatewayPayment(customerAToken, 1);

    const failedPayId = mockRazorpay.nextId('pay');
    const webhookRes = await sendSignedWebhook({
      event: 'payment.failed',
      payload: {
        payment: {
          entity: {
            id: failedPayId,
            order_id: checkout.gatewayOrderId,
            amount: checkout.amountPaise,
            currency: 'INR',
            status: 'failed',
            error_description: 'Issuer declined transaction.',
          },
        },
      },
    });
    assert.equal(webhookRes.status, 200);

    const dbPay = await Payment.findById(payment._id);
    const dbOrd = await Order.findById(order._id);
    assert.equal(dbPay.status, 'failed');
    assert.equal(dbOrd.paymentStatus, 'failed');
    assert.equal(dbOrd.orderStatus, 'pending');
    assert.equal((await Product.findById(productDoc._id)).stock, stockBefore);
    assert.equal((await Cart.findOne({ user: customerA._id })).items.length, 1);
  });

  test('16. State Consistency — duplicate success callback does not double-process or double-deduct stock', async () => {
    const stockBefore = (await Product.findById(productDoc._id)).stock;
    const { order, gatewayOrderId, gatewayPaymentId } = await createCapturedOrderAndPayment(
      customerAToken,
      1
    );
    const stockAfterFirst = (await Product.findById(productDoc._id)).stock;
    assert.equal(stockAfterFirst, stockBefore - 1);

    const sig = signCheckoutCallback(gatewayOrderId, gatewayPaymentId);
    const secondVerify = await api('POST', '/api/payments/verify', {
      token: customerAToken,
      body: {
        orderId: order._id,
        razorpay_order_id: gatewayOrderId,
        razorpay_payment_id: gatewayPaymentId,
        razorpay_signature: sig,
      },
    });
    assert.equal(secondVerify.status, 200);
    assert.equal(secondVerify.body.alreadyVerified, true);
    assert.equal((await Product.findById(productDoc._id)).stock, stockAfterFirst);
  });

  test('17. State Consistency — late failure event cannot overwrite verified capture', async () => {
    const { order, payment, gatewayOrderId, gatewayPaymentId } = await createCapturedOrderAndPayment(
      customerAToken,
      1
    );

    const lateFailRes = await sendSignedWebhook({
      event: 'payment.failed',
      payload: {
        payment: {
          entity: {
            id: gatewayPaymentId,
            order_id: gatewayOrderId,
            amount: payment.amountPaise,
            currency: 'INR',
            status: 'failed',
            error_description: 'Late delayed failure event',
          },
        },
      },
    });
    assert.equal(lateFailRes.status, 200);

    const dbPay = await Payment.findById(payment._id);
    const dbOrd = await Order.findById(order._id);
    assert.equal(dbPay.status, 'captured');
    assert.equal(dbOrd.paymentStatus, 'paid');
    assert.ok(dbPay.statusHistory.some((h) => /Ignored late failure/i.test(h.note)));
  });

  test('18. State Consistency — invalid payment state transitions are rejected (409)', async () => {
    assert.throws(() => assertValidPaymentTransition('captured', 'failed'), { statusCode: 409 });
    assert.throws(() => assertValidPaymentTransition('refunded', 'captured'), { statusCode: 409 });
    assert.throws(() => assertValidPaymentTransition('failed', 'captured'), { statusCode: 409 });
    assert.throws(() => assertValidPaymentTransition('cancelled', 'authorized'), { statusCode: 409 });

    // Also verify via HTTP that a terminal `failed` Payment attempt cannot transition to `captured`
    const { order, payment, checkout } = await createOrderAndGatewayPayment(customerAToken, 1);
    await Payment.findByIdAndUpdate(payment._id, { $set: { status: 'failed' } });

    const rzpPay = mockRazorpay.registerPayment({
      gatewayOrderId: checkout.gatewayOrderId,
      amountPaise: checkout.amountPaise,
      status: 'captured',
    });
    const sig = signCheckoutCallback(checkout.gatewayOrderId, rzpPay.id);
    const res = await api('POST', '/api/payments/verify', {
      token: customerAToken,
      body: {
        orderId: order._id,
        razorpay_order_id: checkout.gatewayOrderId,
        razorpay_payment_id: rzpPay.id,
        razorpay_signature: sig,
      },
    });
    assert.equal(res.status, 409);
  });

  test('19. State Consistency — mid-transaction persistence failure rolls back Payment, Order, and Product stock atomically', async () => {
    const stockBefore = (await Product.findById(productDoc._id)).stock;
    const { order, payment, checkout } = await createOrderAndGatewayPayment(customerAToken, 1);
    const rzpPay = mockRazorpay.registerPayment({
      gatewayOrderId: checkout.gatewayOrderId,
      amountPaise: checkout.amountPaise,
      status: 'captured',
    });
    const sig = signCheckoutCallback(checkout.gatewayOrderId, rzpPay.id);

    setTestTransactionFaultHook((phase) => {
      if (phase === 'capture_after_payment_save') {
        throw new Error('Simulated mid-transaction crash after payment save');
      }
    });

    try {
      const res = await api('POST', '/api/payments/verify', {
        token: customerAToken,
        body: {
          orderId: order._id,
          razorpay_order_id: checkout.gatewayOrderId,
          razorpay_payment_id: rzpPay.id,
          razorpay_signature: sig,
        },
      });
      assert.equal(res.status, 500);
    } finally {
      setTestTransactionFaultHook(null);
    }

    // Confirm full atomic rollback across Payment, Order, and Product
    const dbPay = await Payment.findById(payment._id);
    const dbOrd = await Order.findById(order._id);
    const stockAfter = (await Product.findById(productDoc._id)).stock;
    assert.equal(dbPay.status, 'created');
    assert.equal(dbOrd.paymentStatus, 'pending');
    assert.equal(dbOrd.inventoryDeducted, false);
    assert.equal(stockAfter, stockBefore);
  });

  test('20. State Consistency — gateway payment amount mismatch is rejected (400) and order stays unpaid', async () => {
    const { order, payment, checkout } = await createOrderAndGatewayPayment(customerAToken, 1);
    // Gateway reports only 100 paise (₹1) instead of authoritative total
    const tamperedPay = mockRazorpay.registerPayment({
      gatewayOrderId: checkout.gatewayOrderId,
      amountPaise: 100,
      currency: 'INR',
      status: 'captured',
    });
    const sig = signCheckoutCallback(checkout.gatewayOrderId, tamperedPay.id);

    const res = await api('POST', '/api/payments/verify', {
      token: customerAToken,
      body: {
        orderId: order._id,
        razorpay_order_id: checkout.gatewayOrderId,
        razorpay_payment_id: tamperedPay.id,
        razorpay_signature: sig,
      },
    });
    assert.equal(res.status, 400);
    assert.equal((await Payment.findById(payment._id)).status, 'created');
    assert.equal((await Order.findById(order._id)).paymentStatus, 'pending');
  });

  // =========================================================================
  // WEBHOOKS (Tests 21 - 27)
  // =========================================================================

  test('21. Webhooks — valid raw-body HMAC-SHA256 payment.captured webhook confirms payment & order atomically', async () => {
    const stockBefore = (await Product.findById(productDoc._id)).stock;
    const { order, payment, checkout } = await createOrderAndGatewayPayment(customerAToken, 1);
    const payId = mockRazorpay.nextId('pay');
    const evtId = `evt_valid_cap_${crypto.randomBytes(4).toString('hex')}`;

    const res = await sendSignedWebhook(
      {
        event: 'payment.captured',
        payload: {
          payment: {
            entity: {
              id: payId,
              order_id: checkout.gatewayOrderId,
              amount: checkout.amountPaise,
              currency: 'INR',
              status: 'captured',
              captured: true,
              method: 'upi',
              vpa: 'aanya@okhdfcbank',
            },
          },
        },
      },
      { eventId: evtId }
    );
    assert.equal(res.status, 200);
    assert.equal(res.body.duplicate, false);

    const dbPay = await Payment.findById(payment._id);
    const dbOrd = await Order.findById(order._id);
    const dbEvt = await WebhookEvent.findOne({ provider: 'razorpay', eventId: evtId });
    assert.equal(dbPay.status, 'captured');
    assert.equal(dbPay.gatewayPaymentId, payId);
    assert.equal(dbOrd.paymentStatus, 'paid');
    assert.equal(dbOrd.orderStatus, 'confirmed');
    assert.equal((await Product.findById(productDoc._id)).stock, stockBefore - 1);
    assert.equal(dbEvt.status, 'processed');
  });

  test('22. Webhooks — invalid and missing webhook signatures are rejected with 401', async () => {
    const { payment, checkout } = await createOrderAndGatewayPayment(customerAToken, 1);
    const payload = {
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: mockRazorpay.nextId('pay'),
            order_id: checkout.gatewayOrderId,
            amount: checkout.amountPaise,
            currency: 'INR',
            status: 'captured',
          },
        },
      },
    };

    const badSig = await sendSignedWebhook(payload, { signatureOverride: 'a'.repeat(64) });
    assert.equal(badSig.status, 401);

    const missingSig = await sendSignedWebhook(payload, { signatureOverride: '' });
    assert.equal(missingSig.status, 401);

    assert.equal((await Payment.findById(payment._id)).status, 'created');
  });

  test('23. Webhooks — duplicate webhook event ID is processed exactly once', async () => {
    const stockBefore = (await Product.findById(productDoc._id)).stock;
    const { checkout } = await createOrderAndGatewayPayment(customerAToken, 1);
    const evtId = `evt_dup_${crypto.randomBytes(4).toString('hex')}`;
    const payload = {
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: mockRazorpay.nextId('pay'),
            order_id: checkout.gatewayOrderId,
            amount: checkout.amountPaise,
            currency: 'INR',
            status: 'captured',
          },
        },
      },
    };

    const first = await sendSignedWebhook(payload, { eventId: evtId });
    assert.equal(first.status, 200);
    assert.equal(first.body.duplicate, false);

    const second = await sendSignedWebhook(payload, { eventId: evtId });
    assert.equal(second.status, 200);
    assert.equal(second.body.duplicate, true);
    assert.equal((await Product.findById(productDoc._id)).stock, stockBefore - 1);
  });

  test('24. Webhooks — out-of-order payment.authorized arriving after payment.captured does not downgrade state', async () => {
    const { payment, gatewayOrderId, gatewayPaymentId } = await createCapturedOrderAndPayment(
      customerAToken,
      1
    );

    const outOfOrder = await sendSignedWebhook({
      event: 'payment.authorized',
      payload: {
        payment: {
          entity: {
            id: gatewayPaymentId,
            order_id: gatewayOrderId,
            amount: payment.amountPaise,
            currency: 'INR',
            status: 'authorized',
          },
        },
      },
    });
    assert.equal(outOfOrder.status, 200);
    const dbPay = await Payment.findById(payment._id);
    assert.equal(dbPay.status, 'captured');
    assert.ok(dbPay.statusHistory.some((h) => /out-of-order/i.test(h.note)));
  });

  test('25. Webhooks — unknown event type is safely recorded as ignored with 200', async () => {
    const evtId = `evt_unknown_${crypto.randomBytes(4).toString('hex')}`;
    const res = await sendSignedWebhook(
      {
        event: 'subscription.charged',
        payload: { subscription: { entity: { id: 'sub_test123' } } },
      },
      { eventId: evtId }
    );
    assert.equal(res.status, 200);
    assert.equal(res.body.ignored, true);
    const dbEvt = await WebhookEvent.findOne({ provider: 'razorpay', eventId: evtId });
    assert.equal(dbEvt.status, 'ignored');
  });

  test('26. Webhooks — interrupted processing marks event failed and succeeds cleanly on subsequent retry', async () => {
    const { order, payment, checkout } = await createOrderAndGatewayPayment(customerAToken, 1);
    const evtId = `evt_retry_${crypto.randomBytes(4).toString('hex')}`;
    const payload = {
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: mockRazorpay.nextId('pay'),
            order_id: checkout.gatewayOrderId,
            amount: checkout.amountPaise,
            currency: 'INR',
            status: 'captured',
          },
        },
      },
    };

    // First delivery fails mid-transaction
    setTestTransactionFaultHook((phase) => {
      if (phase === 'capture_after_payment_save') {
        throw new Error('Simulated transient DB disconnect');
      }
    });
    try {
      const firstAttempt = await sendSignedWebhook(payload, { eventId: evtId });
      assert.equal(firstAttempt.status, 500);
    } finally {
      setTestTransactionFaultHook(null);
    }

    const afterFailEvt = await WebhookEvent.findOne({ provider: 'razorpay', eventId: evtId });
    assert.equal(afterFailEvt.status, 'failed');
    assert.equal((await Payment.findById(payment._id)).status, 'created');

    // Second delivery retries the exact same eventId and succeeds cleanly
    const retryAttempt = await sendSignedWebhook(payload, { eventId: evtId });
    assert.equal(retryAttempt.status, 200);
    assert.equal(retryAttempt.body.duplicate, false);

    const afterRetryEvt = await WebhookEvent.findOne({ provider: 'razorpay', eventId: evtId });
    assert.equal(afterRetryEvt.status, 'processed');
    assert.equal(afterRetryEvt.attempts, 2);
    assert.equal((await Payment.findById(payment._id)).status, 'captured');
    assert.equal((await Order.findById(order._id)).paymentStatus, 'paid');
  });

  test('27. Webhooks — failed persistence during refund webhook is NOT acknowledged as 200 and rolls back cleanly', async () => {
    const { order, payment, gatewayPaymentId } = await createCapturedOrderAndPayment(customerAToken, 1);
    const evtId = `evt_rfnd_failpersist_${crypto.randomBytes(4).toString('hex')}`;

    setTestTransactionFaultHook((phase) => {
      if (phase === 'webhook_refund_before_ack') {
        throw new Error('Simulated persistence failure before webhook acknowledgement');
      }
    });

    try {
      const res = await sendSignedWebhook(
        {
          event: 'refund.processed',
          payload: {
            refund: {
              entity: {
                id: mockRazorpay.nextId('rfnd'),
                payment_id: gatewayPaymentId,
                amount: payment.amountPaise,
                currency: 'INR',
                status: 'processed',
              },
            },
          },
        },
        { eventId: evtId }
      );
      assert.equal(res.status, 500);
    } finally {
      setTestTransactionFaultHook(null);
    }

    const dbEvt = await WebhookEvent.findOne({ provider: 'razorpay', eventId: evtId });
    assert.equal(dbEvt.status, 'failed');
    assert.equal((await Payment.findById(payment._id)).status, 'captured');
    assert.equal((await Order.findById(order._id)).paymentStatus, 'paid');
  });

  // =========================================================================
  // REFUNDS (Tests 28 - 35)
  // =========================================================================

  test('28. Refunds — authorized admin initiates eligible refund without restocking shipped/delivered items', async () => {
    const { order, payment } = await createCapturedOrderAndPayment(customerAToken, 1);
    // Mark order shipped — refund must NOT auto-restock shipped inventory
    await Order.findByIdAndUpdate(order._id, { $set: { orderStatus: 'shipped' } });
    const stockBefore = (await Product.findById(productDoc._id)).stock;

    mockRazorpay.state.nextRefundMode = 'pending';
    const res = await api('POST', `/api/admin/payments/${payment._id}/refund`, {
      token: adminToken,
      headers: { 'Idempotency-Key': 's4-rfnd-28' },
      body: { reason: 'Customer return after shipping' },
    });
    assert.equal(res.status, 200);
    assert.match(res.body.refund.gatewayRefundId, /^rfnd_/);
    assert.equal((await Product.findById(productDoc._id)).stock, stockBefore, 'Shipped order must NOT auto-restock on refund');
  });

  test('29. Refunds — customer (403) and unauthenticated (401) cannot initiate admin refund', async () => {
    const { payment } = await createCapturedOrderAndPayment(customerAToken, 1);

    const custRes = await api('POST', `/api/admin/payments/${payment._id}/refund`, {
      token: customerAToken,
      body: { reason: 'Unauthorized customer refund' },
    });
    assert.equal(custRes.status, 403);

    const unauthRes = await api('POST', `/api/admin/payments/${payment._id}/refund`, {
      body: { reason: 'Unauthenticated refund' },
    });
    assert.equal(unauthRes.status, 401);
  });

  test('30. Refunds — refund amount exceeding captured balance is rejected (400) with zero gateway call', async () => {
    const { payment } = await createCapturedOrderAndPayment(customerAToken, 1);
    const beforeCalls = mockRazorpay.state.counters.createRefund;

    const res = await api('POST', `/api/admin/payments/${payment._id}/refund`, {
      token: adminToken,
      body: { amount: payment.amount + 500, reason: 'Excessive refund' },
    });
    assert.equal(res.status, 400);
    assert.equal(mockRazorpay.state.counters.createRefund, beforeCalls);
  });

  test('31. Refunds — duplicate refund request with same Idempotency-Key is idempotent (mismatched amount 409)', async () => {
    const { payment } = await createCapturedOrderAndPayment(customerAToken, 1);
    const key = 's4-rfnd-idem-31';
    mockRazorpay.state.nextRefundMode = 'pending';
    const beforeCalls = mockRazorpay.state.counters.createRefund;

    const first = await api('POST', `/api/admin/payments/${payment._id}/refund`, {
      token: adminToken,
      headers: { 'Idempotency-Key': key },
      body: { amount: 500, reason: 'Partial goodwill refund' },
    });
    assert.equal(first.status, 200);

    const dup = await api('POST', `/api/admin/payments/${payment._id}/refund`, {
      token: adminToken,
      headers: { 'Idempotency-Key': key },
      body: { amount: 500, reason: 'Partial goodwill refund' },
    });
    assert.equal(dup.status, 200);
    assert.equal(dup.headers['x-idempotent-replayed'], 'true');
    assert.equal(dup.body.refund.gatewayRefundId, first.body.refund.gatewayRefundId);
    assert.equal(mockRazorpay.state.counters.createRefund, beforeCalls + 1);

    const mismatch = await api('POST', `/api/admin/payments/${payment._id}/refund`, {
      token: adminToken,
      headers: { 'Idempotency-Key': key },
      body: { amount: 600, reason: 'Different amount same key' },
    });
    assert.equal(mismatch.status, 409);
  });

  test('32. Refunds — pending gateway refund stays refund_pending (never marked refunded prematurely)', async () => {
    const { order, payment } = await createCapturedOrderAndPayment(customerAToken, 1);
    mockRazorpay.state.nextRefundMode = 'pending';

    const res = await api('POST', `/api/admin/payments/${payment._id}/refund`, {
      token: adminToken,
      headers: { 'Idempotency-Key': 's4-rfnd-pending-32' },
      body: { reason: 'Awaiting bank settlement' },
    });
    assert.equal(res.status, 200);

    const dbPay = await Payment.findById(payment._id);
    const dbOrd = await Order.findById(order._id);
    assert.equal(dbPay.status, 'refund_pending');
    assert.equal(dbOrd.paymentStatus, 'refund_pending');
    assert.equal(dbPay.refundedAmount, 0);
    assert.equal(dbPay.refund.verified, false);
  });

  test('33. Refunds — failed gateway refund remains accurately represented without marking refunded', async () => {
    const { order, payment } = await createCapturedOrderAndPayment(customerAToken, 1);
    mockRazorpay.state.nextRefundMode = 'failed';

    const res = await api('POST', `/api/admin/payments/${payment._id}/refund`, {
      token: adminToken,
      headers: { 'Idempotency-Key': 's4-rfnd-fail-33' },
      body: { reason: 'Simulated bank refund rejection' },
    });
    assert.equal(res.status, 502);
    assert.equal(res.body.success, false);

    const dbPay = await Payment.findById(payment._id);
    const dbOrd = await Order.findById(order._id);
    assert.equal(dbPay.status, 'captured');
    assert.equal(dbOrd.paymentStatus, 'paid');
    assert.equal(dbPay.refundedAmount, 0);
    assert.equal(dbPay.refunds[0].status, 'failed');
  });

  test('34. Refunds — verified refund.processed webhook updates Order and Payment consistently to refunded', async () => {
    const { order, payment, gatewayPaymentId } = await createCapturedOrderAndPayment(customerAToken, 1);
    mockRazorpay.state.nextRefundMode = 'pending';

    const initRes = await api('POST', `/api/admin/payments/${payment._id}/refund`, {
      token: adminToken,
      headers: { 'Idempotency-Key': 's4-rfnd-confirm-34' },
      body: { reason: 'Full refund' },
    });
    assert.equal(initRes.status, 200);
    const rfndId = initRes.body.refund.gatewayRefundId;

    // Now gateway confirms refund via authenticated webhook
    const whRes = await sendSignedWebhook({
      event: 'refund.processed',
      payload: {
        refund: {
          entity: {
            id: rfndId,
            payment_id: gatewayPaymentId,
            amount: payment.amountPaise,
            currency: 'INR',
            status: 'processed',
          },
        },
      },
    });
    assert.equal(whRes.status, 200);

    const dbPay = await Payment.findById(payment._id);
    const dbOrd = await Order.findById(order._id);
    assert.equal(dbPay.status, 'refunded');
    assert.equal(dbOrd.paymentStatus, 'refunded');
    assert.equal(dbPay.refundedAmount, payment.amount);
    assert.equal(dbPay.refund.verified, true);
    assert.equal(dbOrd.refund.verified, true);
  });

  test('35. Refunds — partial refund is tracked accurately and remaining balance caps subsequent refunds', async () => {
    const { order, payment } = await createCapturedOrderAndPayment(customerAToken, 1);
    mockRazorpay.state.nextRefundMode = 'processed';

    // Refund ₹1000 out of ₹4120
    const part1 = await api('POST', `/api/admin/payments/${payment._id}/refund`, {
      token: adminToken,
      headers: { 'Idempotency-Key': 's4-partial-1' },
      body: { amount: 1000, reason: 'Partial adjustment' },
    });
    assert.equal(part1.status, 200);

    let dbPay = await Payment.findById(payment._id);
    let dbOrd = await Order.findById(order._id);
    assert.equal(dbPay.status, 'partially_refunded');
    assert.equal(dbOrd.paymentStatus, 'partially_refunded');
    assert.equal(dbPay.refundedAmount, 1000);

    // Attempting to refund more than remaining balance must fail 400
    const remaining = payment.amount - 1000;
    const overPart = await api('POST', `/api/admin/payments/${payment._id}/refund`, {
      token: adminToken,
      headers: { 'Idempotency-Key': 's4-partial-over' },
      body: { amount: remaining + 1, reason: 'Too large' },
    });
    assert.equal(overPart.status, 400);

    // Refunding exact remaining balance transitions both to refunded
    const part2 = await api('POST', `/api/admin/payments/${payment._id}/refund`, {
      token: adminToken,
      headers: { 'Idempotency-Key': 's4-partial-2' },
      body: { amount: remaining, reason: 'Remaining balance refund' },
    });
    assert.equal(part2.status, 200);

    dbPay = await Payment.findById(payment._id);
    dbOrd = await Order.findById(order._id);
    assert.equal(dbPay.status, 'refunded');
    assert.equal(dbOrd.paymentStatus, 'refunded');
    assert.equal(dbPay.refundedAmount, payment.amount);
    assert.equal(dbPay.refunds.length, 2);
  });

  // =========================================================================
  // RECOVERY, RECONCILIATION & ENVIRONMENT SEPARATION (Tests 36 - 40)
  // =========================================================================

  test('36. Recovery — lost frontend callback recovers payment & confirms order via authoritative backend status endpoint', async () => {
    const stockBefore = (await Product.findById(productDoc._id)).stock;
    const { order, payment, checkout } = await createOrderAndGatewayPayment(customerAToken, 1);

    // Gateway captured payment, but customer closed browser before POST /api/payments/verify ran
    const rzpPay = mockRazorpay.registerPayment({
      gatewayOrderId: checkout.gatewayOrderId,
      amountPaise: checkout.amountPaise,
      currency: 'INR',
      status: 'captured',
    });

    const statusRes = await api('GET', `/api/payments/orders/${order._id}/status`, {
      token: customerAToken,
    });
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.body.recovered, true);
    assert.equal(statusRes.body.paymentStatus, 'paid');
    assert.equal(statusRes.body.orderStatus, 'confirmed');
    assert.equal(statusRes.body.payment.gatewayPaymentId, rzpPay.id);
    assert.equal((await Payment.findById(payment._id)).status, 'captured');
    assert.equal((await Product.findById(productDoc._id)).stock, stockBefore - 1);
  });

  test('37. Recovery — delayed webhook arriving after recovery does not create duplicate payment or double-deduct stock', async () => {
    const { order, payment, checkout } = await createOrderAndGatewayPayment(customerAToken, 1);
    const rzpPay = mockRazorpay.registerPayment({
      gatewayOrderId: checkout.gatewayOrderId,
      amountPaise: checkout.amountPaise,
      currency: 'INR',
      status: 'captured',
    });

    const recovered = await api('GET', `/api/payments/orders/${order._id}/status`, {
      token: customerAToken,
    });
    assert.equal(recovered.status, 200);
    const stockAfterRecovery = (await Product.findById(productDoc._id)).stock;
    const countBeforeWebhook = await Payment.countDocuments({ order: order._id });

    // Delayed payment.captured webhook arrives later
    const delayedWh = await sendSignedWebhook({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: rzpPay.id,
            order_id: checkout.gatewayOrderId,
            amount: checkout.amountPaise,
            currency: 'INR',
            status: 'captured',
          },
        },
      },
    });
    assert.equal(delayedWh.status, 200);
    assert.equal(await Payment.countDocuments({ order: order._id }), countBeforeWebhook);
    assert.equal((await Product.findById(productDoc._id)).stock, stockAfterRecovery);
    assert.equal((await Payment.findById(payment._id)).status, 'captured');
  });

  test('38. Reconciliation — ignores client status claims and flags gateway amount discrepancy for manual_review', async () => {
    const { order, payment, checkout } = await createOrderAndGatewayPayment(customerAToken, 1);

    // Client query params claiming payment succeeded must be completely ignored
    const forgedPoll = await api(
      'GET',
      `/api/payments/orders/${order._id}/status?status=paid&captured=true&paymentStatus=paid`,
      { token: customerAToken }
    );
    assert.equal(forgedPoll.status, 200);
    assert.equal(forgedPoll.body.paymentStatus, 'pending');
    assert.equal(forgedPoll.body.orderStatus, 'pending');

    // Now simulate a gateway discrepancy (captured amount differs from authoritative order total)
    mockRazorpay.registerPayment({
      gatewayOrderId: checkout.gatewayOrderId,
      amountPaise: checkout.amountPaise - 5000,
      currency: 'INR',
      status: 'captured',
    });

    const recRes = await api('POST', `/api/admin/payments/${payment._id}/reconcile`, {
      token: adminToken,
    });
    assert.equal(recRes.status, 200);
    assert.equal(recRes.body.manualReview, true);

    const dbPay = await Payment.findById(payment._id);
    const dbOrd = await Order.findById(order._id);
    assert.equal(dbPay.reconciliation.status, 'manual_review');
    assert.equal(dbOrd.needsManualReview, true);
    assert.equal(dbOrd.paymentStatus, 'pending', 'Uncertain mismatched payment must NOT be auto-confirmed or auto-refunded');
  });

  test('39. Environment Separation — demo payment endpoint is strictly rejected (403) in production and live mode', async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevMode = process.env.PAYMENT_MODE;
    try {
      // Production mode blocks demo payments
      process.env.NODE_ENV = 'production';
      const prodSim = await api('POST', '/api/payments/simulate', {
        token: customerAToken,
        body: {
          method: 'UPI',
          demoScenario: 'SUCCESS',
          shippingAddress: shippingAddressFixture,
          items: [{ productId: productDoc._id.toString(), quantity: 1 }],
        },
      });
      assert.equal(prodSim.status, 403);

      const prodCfg = await api('GET', '/api/payments/config');
      assert.equal(prodCfg.status, 200);
      assert.equal(prodCfg.body.paymentConfig.demoEnabled, false);

      // Even outside production, PAYMENT_MODE=live blocks demo payments
      process.env.NODE_ENV = 'test';
      process.env.PAYMENT_MODE = 'live';
      const liveSim = await api('POST', '/api/payments/simulate', {
        token: customerAToken,
        body: {
          method: 'UPI',
          demoScenario: 'SUCCESS',
          shippingAddress: shippingAddressFixture,
          items: [{ productId: productDoc._id.toString(), quantity: 1 }],
        },
      });
      assert.equal(liveSim.status, 403);
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
      process.env.PAYMENT_MODE = prevMode;
    }
  });

  test('40. Environment Separation — missing production gateway secrets block production startup and readiness (503)', async () => {
    const saved = {
      NODE_ENV: process.env.NODE_ENV,
      PAYMENT_MODE: process.env.PAYMENT_MODE,
      RAZORPAY_KEY_ID: process.env.RAZORPAY_KEY_ID,
      RAZORPAY_KEY_SECRET: process.env.RAZORPAY_KEY_SECRET,
      RAZORPAY_WEBHOOK_SECRET: process.env.RAZORPAY_WEBHOOK_SECRET,
    };

    try {
      process.env.NODE_ENV = 'production';
      process.env.PAYMENT_MODE = 'live';
      process.env.RAZORPAY_KEY_ID = '';
      process.env.RAZORPAY_KEY_SECRET = '';
      process.env.RAZORPAY_WEBHOOK_SECRET = '';

      // 1. Startup environment validator reports invalid production payment config
      const envCheck = validateRuntimeEnvironment({ log: false });
      assert.equal(envCheck.valid, false);
      assert.ok(envCheck.errors.some((e) => /RAZORPAY_KEY_ID/i.test(e)));
      assert.ok(envCheck.errors.some((e) => /RAZORPAY_KEY_SECRET/i.test(e)));
      assert.ok(envCheck.errors.some((e) => /RAZORPAY_WEBHOOK_SECRET/i.test(e)));

      // 2. /api/health reports degraded 503 readiness when production gateway secrets are absent
      const healthRes = await api('GET', '/api/health');
      assert.equal(healthRes.status, 503);
      assert.equal(healthRes.body.payment.ready, false);
      assert.equal(healthRes.body.payment.demoEnabled, false);

      // 3. Real server.js process refuses to start in production without gateway secrets
      const exitCode = await new Promise((resolve) => {
        const child = spawn('node', ['server.js'], {
          cwd: path.resolve(process.cwd()),
          env: {
            ...process.env,
            PORT: '0',
            NODE_ENV: 'production',
            PAYMENT_MODE: 'live',
            MONGODB_URI: replicaSet.uri,
            JWT_SECRET: 'production_test_secret_at_least_32_characters_long_12345',
            CLIENT_URL: 'https://diora.example.com',
            RAZORPAY_KEY_ID: '',
            RAZORPAY_KEY_SECRET: '',
            RAZORPAY_WEBHOOK_SECRET: '',
          },
          stdio: ['ignore', 'ignore', 'pipe'],
        });
        child.once('exit', (code) => resolve(code));
        setTimeout(() => {
          try {
            child.kill();
          } catch {}
          resolve(0);
        }, 8000);
      });
      assert.notEqual(exitCode, 0, 'server.js must exit non-zero in production when Razorpay secrets are missing');
    } finally {
      Object.assign(process.env, saved);
    }
  });
});

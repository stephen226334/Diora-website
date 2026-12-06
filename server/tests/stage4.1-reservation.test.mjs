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

const TEST_KEY_ID = 'rzp_test_stage41ResKey01';
const TEST_KEY_SECRET = 'stage41_mock_razorpay_key_secret_9876543210';
const TEST_WEBHOOK_SECRET = 'stage41_mock_razorpay_webhook_secret_abcdef';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'diora_stage41_isolated_test_jwt_secret_1234567890abcdef';
process.env.CLIENT_URL = 'http://localhost:5173';
process.env.PAYMENT_PROVIDER = 'razorpay';
process.env.PAYMENT_MODE = 'sandbox';
process.env.PAYMENT_CURRENCY = 'INR';
process.env.PAYMENT_RESERVATION_TTL_MINUTES = '15';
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
  const dbPath = fs.mkdtempSync(path.join(os.tmpdir(), 'diora-stage41-rs-'));
  const mongodBin = locateMongodBinary();
  const replSetName = 'dioraStage41Rs';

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
    uri: `mongodb://127.0.0.1:${port}/diora_stage41_test?replicaSet=${replSetName}`,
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

const startMockRazorpayServer = async () => {
  const expectedAuth = `Basic ${Buffer.from(`${TEST_KEY_ID}:${TEST_KEY_SECRET}`).toString('base64')}`;
  const state = {
    orders: new Map(),
    payments: new Map(),
    orderPayments: new Map(),
    refunds: new Map(),
    failFetchOrderPayments: false,
    nextRefundStatus: 'processed',
  };

  let seq = 4100;
  const nextId = (prefix) => `${prefix}_S41Test${++seq}AB`;

  const srv = http.createServer((req, res) => {
    if (req.headers.authorization !== expectedAuth) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { description: 'Auth failed' } }));
      return;
    }

    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      const body = raw ? JSON.parse(raw) : {};
      const urlPath = (req.url || '').split('?')[0];

      if (req.method === 'POST' && urlPath === '/v1/orders') {
        const id = nextId('order');
        const orderObj = {
          id,
          entity: 'order',
          amount: body.amount,
          currency: body.currency || 'INR',
          receipt: body.receipt || '',
          status: 'created',
          created_at: Math.floor(Date.now() / 1000),
        };
        state.orders.set(id, orderObj);
        state.orderPayments.set(id, []);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(orderObj));
        return;
      }

      const ordPayMatch = urlPath.match(/^\/v1\/orders\/([^/]+)\/payments$/);
      if (req.method === 'GET' && ordPayMatch) {
        if (state.failFetchOrderPayments) {
          res.writeHead(502, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { description: 'Simulated gateway downtime' } }));
          return;
        }
        const items = state.orderPayments.get(ordPayMatch[1]) || [];
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ entity: 'collection', count: items.length, items }));
        return;
      }

      const refundMatch = urlPath.match(/^\/v1\/payments\/([^/]+)\/refund$/);
      if (req.method === 'POST' && refundMatch) {
        const rfndId = nextId('rfnd');
        const rfndObj = {
          id: rfndId,
          entity: 'refund',
          amount: body.amount,
          currency: 'INR',
          payment_id: refundMatch[1],
          status: state.nextRefundStatus,
          created_at: Math.floor(Date.now() / 1000),
        };
        state.refunds.set(rfndId, rfndObj);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(rfndObj));
        return;
      }

      const payFetchMatch = urlPath.match(/^\/v1\/payments\/([^/]+)$/);
      if (req.method === 'GET' && payFetchMatch) {
        const payObj = state.payments.get(payFetchMatch[1]);
        if (!payObj) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { description: 'Not found' } }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(payObj));
        return;
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { description: `Unknown mock path: ${urlPath}` } }));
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
      vpa: 'buyer@okaxis',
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

const signCheckoutCallback = (orderId, paymentId) =>
  crypto.createHmac('sha256', TEST_KEY_SECRET).update(`${orderId}|${paymentId}`).digest('hex');

const signWebhookBody = (rawBody) =>
  crypto.createHmac('sha256', TEST_WEBHOOK_SECRET).update(rawBody).digest('hex');

const mockRazorpay = await startMockRazorpayServer();
process.env.RAZORPAY_API_BASE_URL = mockRazorpay.baseUrl;

const { default: app } = await import('../app.js');
const { default: connectDB, disconnectDB } = await import('../config/db.js');
const { default: User } = await import('../models/User.js');
const { default: Category } = await import('../models/Category.js');
const { default: Product } = await import('../models/Product.js');
const { default: Cart } = await import('../models/Cart.js');
const { default: Order } = await import('../models/Order.js');
const { default: Payment } = await import('../models/Payment.js');
const { default: IdempotencyKey } = await import('../models/IdempotencyKey.js');
const { default: WebhookEvent } = await import('../models/WebhookEvent.js');
const { default: StoreSettings } = await import('../models/StoreSettings.js');

describe('DIORA Stage 4.1 — Payment Inventory Reservation & Concurrent Checkout Verification', () => {
  let replicaSet;
  let server;
  let basePort;

  let adminToken;
  let buyers = [];
  let categoryDoc;

  const shippingAddressFixture = {
    fullName: 'Meera Nair',
    phone: '+91 9876543210',
    line1: '18 Indiranagar 100ft Rd',
    city: 'Bengaluru',
    state: 'Karnataka',
    postalCode: '560038',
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

  const sendSignedWebhook = (payloadObj, { eventId = `evt_${crypto.randomBytes(6).toString('hex')}` } = {}) => {
    const rawBody = Buffer.from(JSON.stringify(payloadObj), 'utf8');
    return rawRequest('POST', '/api/webhooks/razorpay', {
      rawBody,
      headers: {
        'Content-Type': 'application/json',
        'X-Razorpay-Event-Id': eventId,
        'X-Razorpay-Signature': signWebhookBody(rawBody),
      },
    });
  };

  let skuSeq = 1;
  const createProduct = async ({ stock = 1, availability = undefined, name = 'Atelier Ring' } = {}) => {
    const sku = `S41-SKU-${String(skuSeq++).padStart(3, '0')}`;
    return Product.create({
      name: `${name} ${sku}`,
      sku,
      category: categoryDoc._id,
      price: 4000,
      stock,
      reservedStock: 0,
      ...(availability ? { availability } : {}),
      isActive: true,
      description: 'Handcrafted heirloom piece.',
      images: [{ url: 'https://images.unsplash.com/photo-1611591437281-460bfbe1220a?w=400', alt: name }],
    });
  };

  const checkoutAndCreateGatewayOrder = async ({ token, productId, qty = 1, paymentMethod = 'UPI' }) => {
    const orderRes = await api('POST', '/api/orders/checkout', {
      token,
      headers: { 'Idempotency-Key': `ord-${crypto.randomBytes(6).toString('hex')}` },
      body: {
        paymentMethod,
        shippingAddress: shippingAddressFixture,
        items: [{ productId: productId.toString(), quantity: qty }],
      },
    });
    if (orderRes.status !== 201) {
      return { stage: 'checkout', orderRes, payOrderRes: null };
    }
    const payOrderRes = await api('POST', '/api/payments/orders', {
      token,
      headers: { 'Idempotency-Key': `pord-${crypto.randomBytes(6).toString('hex')}` },
      body: { orderId: orderRes.body.order._id },
    });
    return {
      stage: 'payment_order',
      orderRes,
      payOrderRes,
      order: orderRes.body.order,
      payment: payOrderRes.body?.payment,
      checkout: payOrderRes.body?.checkout,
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
      storeName: 'DIORA Stage 4.1 Test Store',
      freeShippingThreshold: 3000,
      standardShippingFee: 150,
      taxRate: 3,
    });

    await User.create({
      name: 'Stage41 Admin',
      email: 'admin.stage41@diora.test',
      password: 'AdminStrong!2026',
      role: 'admin',
      isActive: true,
    });

    categoryDoc = await Category.create({
      name: 'Limited Heirlooms',
      slug: 'limited-heirlooms',
      image: 'https://images.unsplash.com/photo-1611591437281-460bfbe1220a?w=400',
    });

    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    basePort = server.address().port;

    const admLogin = await api('POST', '/api/auth/login', {
      body: { email: 'admin.stage41@diora.test', password: 'AdminStrong!2026' },
    });
    assert.equal(admLogin.status, 200);
    adminToken = admLogin.body.token;

    buyers = [];
    for (let i = 1; i <= 5; i += 1) {
      const user = await User.create({
        name: `Buyer ${i}`,
        email: `buyer${i}.stage41@diora.test`,
        password: 'BuyerStrong!2026',
        role: 'customer',
        isActive: true,
      });
      const login = await api('POST', '/api/auth/login', {
        body: { email: user.email, password: 'BuyerStrong!2026' },
      });
      assert.equal(login.status, 200);
      buyers.push({ user, token: login.body.token });
    }
  });

  after(async () => {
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

  test('1. Last-unit protection (stock=1): Customer A reserves final unit; Customer B online & COD attempts are rejected (409)', async () => {
    const prod = await createProduct({ stock: 1, name: 'Final Solitaire' });

    const a = await checkoutAndCreateGatewayOrder({ token: buyers[0].token, productId: prod._id, qty: 1 });
    assert.equal(a.orderRes.status, 201);
    assert.equal(a.payOrderRes.status, 201);
    assert.equal(a.order.inventoryReservation.status, 'reserved');
    assert.ok(a.order.inventoryReservation.expiresAt);

    const dbProdReserved = await Product.findById(prod._id);
    assert.equal(dbProdReserved.stock, 1);
    assert.equal(dbProdReserved.reservedStock, 1);
    assert.equal(dbProdReserved.availability, 'out_of_stock');

    // Customer B attempts online checkout for the same last unit -> MUST be rejected 409
    const bOnline = await checkoutAndCreateGatewayOrder({ token: buyers[1].token, productId: prod._id, qty: 1 });
    assert.equal(bOnline.orderRes.status, 409);

    // Customer C attempts COD checkout for the same reserved unit -> MUST also be rejected 409
    const cCod = await api('POST', '/api/orders/checkout', {
      token: buyers[2].token,
      headers: { 'Idempotency-Key': 'cod-steal-attempt' },
      body: {
        paymentMethod: 'COD',
        shippingAddress: shippingAddressFixture,
        items: [{ productId: prod._id.toString(), quantity: 1 }],
      },
    });
    assert.equal(cCod.status, 409);

    // Customer A completes payment -> converts reservation to sale cleanly
    const rzpPay = mockRazorpay.registerPayment({
      gatewayOrderId: a.checkout.gatewayOrderId,
      amountPaise: a.checkout.amountPaise,
      status: 'captured',
    });
    const verifyRes = await api('POST', '/api/payments/verify', {
      token: buyers[0].token,
      body: {
        orderId: a.order._id,
        razorpay_order_id: a.checkout.gatewayOrderId,
        razorpay_payment_id: rzpPay.id,
        razorpay_signature: signCheckoutCallback(a.checkout.gatewayOrderId, rzpPay.id),
      },
    });
    assert.equal(verifyRes.status, 200);

    const dbProdSold = await Product.findById(prod._id);
    assert.equal(dbProdSold.stock, 0);
    assert.equal(dbProdSold.reservedStock, 0);
    assert.equal(dbProdSold.salesCount, 1);
    assert.equal(dbProdSold.availability, 'out_of_stock');
  });

  test('2. Concurrent payment orders on stock=2: 5 parallel buyers -> exactly 2 reserve & buy, 3 rejected with 409', async () => {
    const prod = await createProduct({ stock: 2, name: 'Twin Emerald Drops' });

    const results = await Promise.all(
      buyers.map((b) => checkoutAndCreateGatewayOrder({ token: b.token, productId: prod._id, qty: 1 }))
    );

    const winners = results.filter((r) => r.orderRes.status === 201 && r.payOrderRes?.status === 201);
    const losers = results.filter((r) => r.orderRes.status === 409);
    assert.equal(winners.length, 2, 'Exactly 2 buyers must reserve stock=2');
    assert.equal(losers.length, 3, 'Remaining 3 concurrent buyers must be rejected with 409');

    let dbProd = await Product.findById(prod._id);
    assert.equal(dbProd.stock, 2);
    assert.equal(dbProd.reservedStock, 2);
    assert.equal(dbProd.availability, 'out_of_stock');

    // Both winners verify payment concurrently
    await Promise.all(
      winners.map(async (w) => {
        const ownerBuyer = buyers.find((b) => String(b.user._id) === String(w.order.user));
        const rzpPay = mockRazorpay.registerPayment({
          gatewayOrderId: w.checkout.gatewayOrderId,
          amountPaise: w.checkout.amountPaise,
          status: 'captured',
        });
        const vr = await api('POST', '/api/payments/verify', {
          token: ownerBuyer.token,
          body: {
            orderId: w.order._id,
            razorpay_order_id: w.checkout.gatewayOrderId,
            razorpay_payment_id: rzpPay.id,
            razorpay_signature: signCheckoutCallback(w.checkout.gatewayOrderId, rzpPay.id),
          },
        });
        assert.equal(vr.status, 200);
      })
    );

    dbProd = await Product.findById(prod._id);
    assert.equal(dbProd.stock, 0);
    assert.equal(dbProd.reservedStock, 0);
    assert.equal(dbProd.salesCount, 2);
    assert.equal(dbProd.availability, 'out_of_stock');
  });

  test('3. Abandoned checkout: expired reservation reconciles with gateway, releases stock exactly once, and unlocks product for next buyer', async () => {
    const prod = await createProduct({ stock: 1, name: 'Abandoned Pearl Cuff' });

    const a = await checkoutAndCreateGatewayOrder({ token: buyers[0].token, productId: prod._id, qty: 1 });
    assert.equal(a.payOrderRes.status, 201);

    // Expire reservation timestamp in DB to simulate TTL elapsed with customer abandonment
    await Order.findByIdAndUpdate(a.order._id, {
      $set: { 'inventoryReservation.expiresAt': new Date(Date.now() - 60_000) },
    });

    // Run expiry release sweep twice concurrently to confirm exact-once release
    const [sweep1, sweep2] = await Promise.all([
      api('POST', '/api/admin/payments/reservations/release-expired', { token: adminToken }),
      api('POST', '/api/admin/payments/reservations/release-expired', { token: adminToken }),
    ]);
    assert.equal(sweep1.status, 200);
    assert.equal(sweep2.status, 200);
    assert.equal(sweep1.body.releasedCount + sweep2.body.releasedCount, 1);

    const dbProd = await Product.findById(prod._id);
    assert.equal(dbProd.stock, 1);
    assert.equal(dbProd.reservedStock, 0);
    assert.equal(dbProd.availability, 'low_stock');

    const dbOrderA = await Order.findById(a.order._id);
    const dbPayA = await Payment.findById(a.payment._id);
    assert.equal(dbOrderA.orderStatus, 'cancelled');
    assert.equal(dbOrderA.inventoryReservation.status, 'expired');
    assert.equal(dbPayA.status, 'cancelled');

    // Customer B can now legally reserve the released unit
    const b = await checkoutAndCreateGatewayOrder({ token: buyers[1].token, productId: prod._id, qty: 1 });
    assert.equal(b.payOrderRes.status, 201);
  });

  test('4. Uncertain payment expiry guard: never releases when gateway unreachable, authorized, or already captured', async () => {
    // 4a. Gateway unreachable -> reservation HELD and flagged manual_review
    const prodUnreach = await createProduct({ stock: 1, name: 'Unreachable Guard Ring' });
    const ordUnreach = await checkoutAndCreateGatewayOrder({ token: buyers[0].token, productId: prodUnreach._id });
    await Order.findByIdAndUpdate(ordUnreach.order._id, {
      $set: { 'inventoryReservation.expiresAt': new Date(Date.now() - 60_000) },
    });

    mockRazorpay.state.failFetchOrderPayments = true;
    try {
      const sweep = await api('POST', '/api/admin/payments/reservations/release-expired', { token: adminToken });
      assert.equal(sweep.status, 200);
      assert.equal(sweep.body.releasedCount, 0);
      assert.equal(sweep.body.heldCount, 1);
    } finally {
      mockRazorpay.state.failFetchOrderPayments = false;
    }
    assert.equal((await Product.findById(prodUnreach._id)).reservedStock, 1);
    assert.equal((await Payment.findById(ordUnreach.payment._id)).reconciliation.status, 'manual_review');

    // 4b. Gateway reports active `authorized` -> reservation HELD
    const prodAuth = await createProduct({ stock: 1, name: 'Authorized Guard Ring' });
    const ordAuth = await checkoutAndCreateGatewayOrder({ token: buyers[1].token, productId: prodAuth._id });
    mockRazorpay.registerPayment({
      gatewayOrderId: ordAuth.checkout.gatewayOrderId,
      amountPaise: ordAuth.checkout.amountPaise,
      status: 'authorized',
    });
    await Order.findByIdAndUpdate(ordAuth.order._id, {
      $set: { 'inventoryReservation.expiresAt': new Date(Date.now() - 60_000) },
    });
    const sweepAuth = await api('POST', '/api/admin/payments/reservations/release-expired', { token: adminToken });
    assert.equal(sweepAuth.status, 200);
    assert.equal((await Product.findById(prodAuth._id)).reservedStock, 1);
    assert.equal((await Payment.findById(ordAuth.payment._id)).status, 'authorized');

    // 4c. Gateway already `captured` -> expiry sweep RECOVERS & CONVERTS instead of releasing!
    const prodCap = await createProduct({ stock: 1, name: 'Captured Guard Ring' });
    const ordCap = await checkoutAndCreateGatewayOrder({ token: buyers[2].token, productId: prodCap._id });
    mockRazorpay.registerPayment({
      gatewayOrderId: ordCap.checkout.gatewayOrderId,
      amountPaise: ordCap.checkout.amountPaise,
      status: 'captured',
    });
    await Order.findByIdAndUpdate(ordCap.order._id, {
      $set: { 'inventoryReservation.expiresAt': new Date(Date.now() - 60_000) },
    });
    const sweepCap = await api('POST', '/api/admin/payments/reservations/release-expired', { token: adminToken });
    assert.equal(sweepCap.status, 200);
    assert.equal(sweepCap.body.recoveredCount, 1);

    const dbProdCap = await Product.findById(prodCap._id);
    const dbOrdCap = await Order.findById(ordCap.order._id);
    assert.equal(dbProdCap.stock, 0);
    assert.equal(dbProdCap.reservedStock, 0);
    assert.equal(dbProdCap.salesCount, 1);
    assert.equal(dbOrdCap.orderStatus, 'confirmed');
    assert.equal(dbOrdCap.paymentStatus, 'paid');
    assert.equal(dbOrdCap.inventoryReservation.status, 'converted');
  });

  test('5. Payment failure releases reservation once & retry re-reserves (or fails 409 if stock sold out)', async () => {
    const prod = await createProduct({ stock: 1, name: 'Retry Kundan Studs' });
    await Cart.findOneAndUpdate(
      { user: buyers[0].user._id },
      { $set: { items: [{ product: prod._id, quantity: 1 }] } },
      { upsert: true }
    );

    const a = await checkoutAndCreateGatewayOrder({ token: buyers[0].token, productId: prod._id });
    assert.equal((await Product.findById(prod._id)).reservedStock, 1);

    // First attempt fails at gateway
    const failRes = await sendSignedWebhook({
      event: 'payment.failed',
      payload: {
        payment: {
          entity: {
            id: mockRazorpay.nextId('pay'),
            order_id: a.checkout.gatewayOrderId,
            amount: a.checkout.amountPaise,
            currency: 'INR',
            status: 'failed',
            error_description: 'UPI PIN incorrect',
          },
        },
      },
    });
    assert.equal(failRes.status, 200);

    let dbProd = await Product.findById(prod._id);
    assert.equal(dbProd.stock, 1);
    assert.equal(dbProd.reservedStock, 0);
    assert.equal(dbProd.availability, 'low_stock');
    assert.equal((await Cart.findOne({ user: buyers[0].user._id })).items.length, 1);
    assert.equal((await Order.findById(a.order._id)).inventoryReservation.status, 'released');

    // 5a. Customer A retries on the same order while stock is still available -> re-reserves & succeeds
    const retryPayOrd = await api('POST', '/api/payments/orders', {
      token: buyers[0].token,
      headers: { 'Idempotency-Key': 'retry-a-attempt-2' },
      body: { orderId: a.order._id },
    });
    assert.equal(retryPayOrd.status, 201);
    assert.equal((await Product.findById(prod._id)).reservedStock, 1);
    assert.equal((await Order.findById(a.order._id)).inventoryReservation.status, 'reserved');

    // Now fail attempt 2 too, let Customer B reserve the final unit, and verify Customer A retry #3 gets 409!
    await sendSignedWebhook({
      event: 'payment.failed',
      payload: {
        payment: {
          entity: {
            id: mockRazorpay.nextId('pay'),
            order_id: retryPayOrd.body.checkout.gatewayOrderId,
            amount: retryPayOrd.body.checkout.amountPaise,
            currency: 'INR',
            status: 'failed',
          },
        },
      },
    });
    assert.equal((await Product.findById(prod._id)).reservedStock, 0);

    const b = await checkoutAndCreateGatewayOrder({ token: buyers[1].token, productId: prod._id });
    assert.equal(b.payOrderRes.status, 201);

    const retryBlocked = await api('POST', '/api/payments/orders', {
      token: buyers[0].token,
      headers: { 'Idempotency-Key': 'retry-a-attempt-3-soldout' },
      body: { orderId: a.order._id },
    });
    assert.equal(retryBlocked.status, 409);
  });

  test('6. Delayed webhook & lost frontend callback convert active reservation cleanly without double-deduction', async () => {
    // 6a. Delayed webhook arrives while reservation still active
    const prodDelay = await createProduct({ stock: 1, name: 'Delayed Webhook Bangle' });
    const a = await checkoutAndCreateGatewayOrder({ token: buyers[0].token, productId: prodDelay._id });
    const payIdA = mockRazorpay.nextId('pay');

    const whRes = await sendSignedWebhook({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: payIdA,
            order_id: a.checkout.gatewayOrderId,
            amount: a.checkout.amountPaise,
            currency: 'INR',
            status: 'captured',
          },
        },
      },
    });
    assert.equal(whRes.status, 200);
    let dbProd = await Product.findById(prodDelay._id);
    assert.equal(dbProd.stock, 0);
    assert.equal(dbProd.reservedStock, 0);
    assert.equal(dbProd.salesCount, 1);

    // 6b. Lost frontend callback recovers via authoritative status endpoint
    const prodLost = await createProduct({ stock: 1, name: 'Lost Callback Necklace' });
    const b = await checkoutAndCreateGatewayOrder({ token: buyers[1].token, productId: prodLost._id });
    mockRazorpay.registerPayment({
      gatewayOrderId: b.checkout.gatewayOrderId,
      amountPaise: b.checkout.amountPaise,
      status: 'captured',
    });
    const statusRes = await api('GET', `/api/payments/orders/${b.order._id}/status`, {
      token: buyers[1].token,
    });
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.body.recovered, true);
    dbProd = await Product.findById(prodLost._id);
    assert.equal(dbProd.stock, 0);
    assert.equal(dbProd.reservedStock, 0);
    assert.equal(dbProd.salesCount, 1);
  });

  test('7. Concurrent successful callbacks (2x verify + payment.captured + order.paid) + duplicate webhooks convert reservation EXACTLY ONCE', async () => {
    const prod = await createProduct({ stock: 3, name: 'Concurrent Callback Ring' });
    const a = await checkoutAndCreateGatewayOrder({ token: buyers[0].token, productId: prod._id, qty: 2 });
    const rzpPay = mockRazorpay.registerPayment({
      gatewayOrderId: a.checkout.gatewayOrderId,
      amountPaise: a.checkout.amountPaise,
      status: 'captured',
    });
    const sig = signCheckoutCallback(a.checkout.gatewayOrderId, rzpPay.id);
    const evtCaptured = `evt_concurrent_cap_${crypto.randomBytes(4).toString('hex')}`;
    const evtOrderPaid = `evt_concurrent_ord_${crypto.randomBytes(4).toString('hex')}`;
    const evtDupConcurrent = `evt_concurrent_dup_${crypto.randomBytes(4).toString('hex')}`;

    const capWhPayload = {
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: rzpPay.id,
            order_id: a.checkout.gatewayOrderId,
            amount: a.checkout.amountPaise,
            currency: 'INR',
            status: 'captured',
          },
        },
      },
    };
    const orderPaidWhPayload = {
      event: 'order.paid',
      payload: {
        payment: {
          entity: {
            id: rzpPay.id,
            order_id: a.checkout.gatewayOrderId,
            amount: a.checkout.amountPaise,
            currency: 'INR',
            status: 'captured',
          },
        },
        order: {
          entity: {
            id: a.checkout.gatewayOrderId,
            amount: a.checkout.amountPaise,
            amount_paid: a.checkout.amountPaise,
            currency: 'INR',
            status: 'paid',
          },
        },
      },
    };

    // 7a. Four distinct concurrent successful callbacks (2x frontend verify + payment.captured + order.paid)
    const [verify1, whCap, whOrderPaid, verify2] = await Promise.all([
      api('POST', '/api/payments/verify', {
        token: buyers[0].token,
        body: {
          orderId: a.order._id,
          razorpay_order_id: a.checkout.gatewayOrderId,
          razorpay_payment_id: rzpPay.id,
          razorpay_signature: sig,
        },
      }),
      sendSignedWebhook(capWhPayload, { eventId: evtCaptured }),
      sendSignedWebhook(orderPaidWhPayload, { eventId: evtOrderPaid }),
      api('POST', '/api/payments/verify', {
        token: buyers[0].token,
        body: {
          orderId: a.order._id,
          razorpay_order_id: a.checkout.gatewayOrderId,
          razorpay_payment_id: rzpPay.id,
          razorpay_signature: sig,
        },
      }),
    ]);

    assert.equal(verify1.status, 200, `verify1 failed: ${JSON.stringify(verify1.body)}`);
    assert.equal(verify2.status, 200, `verify2 failed: ${JSON.stringify(verify2.body)}`);
    assert.equal(whCap.status, 200, `whCap failed: ${JSON.stringify(whCap.body)}`);
    assert.equal(whOrderPaid.status, 200, `whOrderPaid failed: ${JSON.stringify(whOrderPaid.body)}`);

    // 7b. Sequential duplicate webhook (same eventId) is cleanly deduplicated with 200 duplicate:true
    const dupSequential = await sendSignedWebhook(capWhPayload, { eventId: evtCaptured });
    assert.equal(dupSequential.status, 200);
    assert.equal(dupSequential.body.duplicate, true);

    // 7c. Concurrent identical duplicate webhooks (exact same eventId racing in parallel)
    const [dupRace1, dupRace2] = await Promise.all([
      sendSignedWebhook(capWhPayload, { eventId: evtDupConcurrent }),
      sendSignedWebhook(capWhPayload, { eventId: evtDupConcurrent }),
    ]);
    assert.ok(
      [dupRace1.status, dupRace2.status].includes(200),
      `At least one of concurrent duplicate webhooks must succeed (got ${dupRace1.status}, ${dupRace2.status})`
    );
    for (const r of [dupRace1, dupRace2]) {
      assert.ok(
        r.status === 200 || r.status === 409,
        `Concurrent identical webhook must return 200 (processed/duplicate) or 409 (in-progress), got ${r.status}`
      );
    }

    const dbProd = await Product.findById(prod._id);
    assert.equal(dbProd.stock, 1, 'Stock must decrement exactly once (3 - 2 = 1)');
    assert.equal(dbProd.reservedStock, 0, 'Reserved stock must return cleanly to 0');
    assert.equal(dbProd.salesCount, 2, 'Sales count must increment exactly once (+2)');
    assert.equal(dbProd.availability, 'low_stock');
  });

  test('8. Late payment capture AFTER reservation expiry: never oversells when sold out (manual_review + refundable); claims fresh stock when still available', async () => {
    // 8a. SOLD OUT after expiry -> ZERO overselling, flagged manual_review, Admin refunds captured money!
    const prodSoldOut = await createProduct({ stock: 1, name: 'Post-Expiry Sold-Out Ring' });
    const a = await checkoutAndCreateGatewayOrder({ token: buyers[0].token, productId: prodSoldOut._id });
    await Order.findByIdAndUpdate(a.order._id, {
      $set: { 'inventoryReservation.expiresAt': new Date(Date.now() - 60_000) },
    });
    const sweep = await api('POST', '/api/admin/payments/reservations/release-expired', { token: adminToken });
    assert.equal(sweep.body.releasedCount, 1);

    // Customer B legally buys & captures the final unit
    const b = await checkoutAndCreateGatewayOrder({ token: buyers[1].token, productId: prodSoldOut._id });
    const rzpPayB = mockRazorpay.registerPayment({
      gatewayOrderId: b.checkout.gatewayOrderId,
      amountPaise: b.checkout.amountPaise,
      status: 'captured',
    });
    const verifyB = await api('POST', '/api/payments/verify', {
      token: buyers[1].token,
      body: {
        orderId: b.order._id,
        razorpay_order_id: b.checkout.gatewayOrderId,
        razorpay_payment_id: rzpPayB.id,
        razorpay_signature: signCheckoutCallback(b.checkout.gatewayOrderId, rzpPayB.id),
      },
    });
    assert.equal(verifyB.status, 200);
    assert.equal((await Product.findById(prodSoldOut._id)).stock, 0);

    // NOW Customer A's delayed bank capture arrives via Razorpay webhook!
    const latePayIdA = mockRazorpay.nextId('pay');
    const lateWh = await sendSignedWebhook({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: latePayIdA,
            order_id: a.checkout.gatewayOrderId,
            amount: a.checkout.amountPaise,
            currency: 'INR',
            status: 'captured',
          },
        },
      },
    });
    assert.equal(lateWh.status, 200);

    // Verify ZERO oversell + Order A NOT shipped/confirmed + Payment A captured & flagged manual_review
    const dbProd = await Product.findById(prodSoldOut._id);
    assert.equal(dbProd.stock, 0, 'Physical stock must NEVER drop below 0');
    assert.equal(dbProd.reservedStock, 0);
    assert.equal(dbProd.salesCount, 1, 'Only Customer B unit counted as sold');

    const dbOrdA = await Order.findById(a.order._id);
    const dbPayA = await Payment.findById(a.payment._id);
    assert.equal(dbOrdA.orderStatus, 'cancelled', 'Unfulfillable late order must NOT be confirmed');
    assert.equal(dbOrdA.inventoryDeducted, false);
    assert.equal(dbOrdA.needsManualReview, true);
    assert.equal(dbPayA.status, 'captured');
    assert.equal(dbPayA.reconciliation.status, 'manual_review');

    // Admin can immediately refund Customer A's captured late payment without altering stock
    mockRazorpay.state.nextRefundStatus = 'processed';
    const refundA = await api('POST', `/api/admin/payments/${dbPayA._id}/refund`, {
      token: adminToken,
      headers: { 'Idempotency-Key': 'rfnd-late-post-expiry-a' },
      body: { reason: 'Late capture after reservation expiry — item sold out' },
    });
    assert.equal(refundA.status, 200);
    assert.equal((await Payment.findById(dbPayA._id)).status, 'refunded');
    assert.equal((await Product.findById(prodSoldOut._id)).stock, 0);

    // 8b. Stock STILL available after expiry -> claims fresh stock atomically & confirms order
    const prodAvail = await createProduct({ stock: 1, name: 'Post-Expiry Available Ring' });
    const c = await checkoutAndCreateGatewayOrder({ token: buyers[2].token, productId: prodAvail._id });
    await Order.findByIdAndUpdate(c.order._id, {
      $set: { 'inventoryReservation.expiresAt': new Date(Date.now() - 60_000) },
    });
    await api('POST', '/api/admin/payments/reservations/release-expired', { token: adminToken });
    assert.equal((await Product.findById(prodAvail._id)).reservedStock, 0);

    const lateWhAvail = await sendSignedWebhook({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: mockRazorpay.nextId('pay'),
            order_id: c.checkout.gatewayOrderId,
            amount: c.checkout.amountPaise,
            currency: 'INR',
            status: 'captured',
          },
        },
      },
    });
    assert.equal(lateWhAvail.status, 200);
    const dbProdAvail = await Product.findById(prodAvail._id);
    const dbOrdC = await Order.findById(c.order._id);
    assert.equal(dbProdAvail.stock, 0);
    assert.equal(dbProdAvail.reservedStock, 0);
    assert.equal(dbProdAvail.salesCount, 1);
    assert.equal(dbOrdC.orderStatus, 'confirmed');
    assert.equal(dbOrdC.paymentStatus, 'paid');
    assert.equal(dbOrdC.inventoryDeducted, true);
  });

  test('9. Customer & Admin cancelling unpaid reserved orders release reservation once without inflating stock, and guard against already-captured payments', async () => {
    // 9a. 5 concurrent customer cancels on unpaid reserved order -> 1 succeeds, 4 fail (409), stock untouched, reservedStock -> 0
    const prodCust = await createProduct({ stock: 1, name: 'Customer Unpaid Cancel Ring' });
    const a = await checkoutAndCreateGatewayOrder({ token: buyers[0].token, productId: prodCust._id });
    assert.equal((await Product.findById(prodCust._id)).reservedStock, 1);

    const custCancels = await Promise.all(
      Array.from({ length: 5 }, () =>
        api('PATCH', `/api/orders/${a.order._id}/cancel`, {
          token: buyers[0].token,
          body: { reason: 'Changed mind before paying' },
        })
      )
    );
    assert.equal(custCancels.filter((r) => r.status === 200).length, 1);
    assert.equal(custCancels.filter((r) => r.status === 409).length, 4);

    let dbProd = await Product.findById(prodCust._id);
    assert.equal(dbProd.stock, 1, 'Cancelling unpaid reservation must NEVER inflate physical stock to 2');
    assert.equal(dbProd.reservedStock, 0);
    assert.equal(dbProd.availability, 'low_stock');
    assert.equal((await Order.findById(a.order._id)).inventoryReservation.status, 'released');

    // 9b. Admin cancels unpaid reserved order -> releases once; repeat cancel -> 409
    const prodAdm = await createProduct({ stock: 1, name: 'Admin Unpaid Cancel Ring' });
    const b = await checkoutAndCreateGatewayOrder({ token: buyers[1].token, productId: prodAdm._id });
    const admCancel1 = await api('PATCH', `/api/admin/orders/${b.order._id}/status`, {
      token: adminToken,
      body: { orderStatus: 'cancelled', note: 'Admin cancelled abandoned order' },
    });
    assert.equal(admCancel1.status, 200);
    const admCancel2 = await api('PATCH', `/api/admin/orders/${b.order._id}/status`, {
      token: adminToken,
      body: { orderStatus: 'cancelled', note: 'Duplicate admin cancel' },
    });
    assert.equal(admCancel2.status, 409);

    dbProd = await Product.findById(prodAdm._id);
    assert.equal(dbProd.stock, 1);
    assert.equal(dbProd.reservedStock, 0);
    assert.equal(dbProd.availability, 'low_stock');

    // 9c. Guard: if payment ALREADY captured at Razorpay, unpaid cancel recovers capture & rejects (409) instead of releasing stock!
    const prodGuard = await createProduct({ stock: 1, name: 'Captured Cancel Guard Ring' });
    const c = await checkoutAndCreateGatewayOrder({ token: buyers[2].token, productId: prodGuard._id });
    mockRazorpay.registerPayment({
      gatewayOrderId: c.checkout.gatewayOrderId,
      amountPaise: c.checkout.amountPaise,
      status: 'captured',
    });
    const badCancel = await api('PATCH', `/api/orders/${c.order._id}/cancel`, {
      token: buyers[2].token,
      body: { reason: 'Attempt unpaid cancel after paying' },
    });
    assert.equal(badCancel.status, 409);
    assert.equal((await Order.findById(c.order._id)).paymentStatus, 'paid');
    assert.equal((await Product.findById(prodGuard._id)).stock, 0);
    assert.equal((await Product.findById(prodGuard._id)).reservedStock, 0);
  });

  test('10. Refund after capture & made_to_order behaviour preserve inventory invariants', async () => {
    // 10a. Refund after payment capture on delivered order NEVER restocks or touches reservedStock
    const prodDelivered = await createProduct({ stock: 2, name: 'Delivered Refund Choker' });
    const a = await checkoutAndCreateGatewayOrder({ token: buyers[0].token, productId: prodDelivered._id, qty: 1 });
    const rzpPay = mockRazorpay.registerPayment({
      gatewayOrderId: a.checkout.gatewayOrderId,
      amountPaise: a.checkout.amountPaise,
      status: 'captured',
    });
    await api('POST', '/api/payments/verify', {
      token: buyers[0].token,
      body: {
        orderId: a.order._id,
        razorpay_order_id: a.checkout.gatewayOrderId,
        razorpay_payment_id: rzpPay.id,
        razorpay_signature: signCheckoutCallback(a.checkout.gatewayOrderId, rzpPay.id),
      },
    });
    await Order.findByIdAndUpdate(a.order._id, { $set: { orderStatus: 'delivered' } });
    mockRazorpay.state.nextRefundStatus = 'processed';

    const rfndRes = await api('POST', `/api/admin/payments/${a.payment._id}/refund`, {
      token: adminToken,
      headers: { 'Idempotency-Key': 'rfnd-delivered-s41' },
      body: { reason: 'Post-delivery goodwill refund' },
    });
    assert.equal(rfndRes.status, 200);
    const dbDelivered = await Product.findById(prodDelivered._id);
    assert.equal(dbDelivered.stock, 1, 'Delivered refund must NOT auto-restock item');
    assert.equal(dbDelivered.reservedStock, 0);

    // 10b. made_to_order product preserves stock=0, reservedStock=0, availability='made_to_order' across reserve -> cancel -> capture
    const mtoProd = await createProduct({ stock: 0, availability: 'made_to_order', name: 'Bespoke Bridal Haar' });

    const mtoCancelFlow = await checkoutAndCreateGatewayOrder({ token: buyers[0].token, productId: mtoProd._id, qty: 2 });
    assert.equal(mtoCancelFlow.payOrderRes.status, 201);
    let dbMto = await Product.findById(mtoProd._id);
    assert.equal(dbMto.stock, 0);
    assert.equal(dbMto.reservedStock, 0);
    assert.equal(dbMto.availability, 'made_to_order');

    await api('PATCH', `/api/orders/${mtoCancelFlow.order._id}/cancel`, {
      token: buyers[0].token,
      body: { reason: 'Cancel unpaid made_to_order' },
    });
    dbMto = await Product.findById(mtoProd._id);
    assert.equal(dbMto.stock, 0);
    assert.equal(dbMto.reservedStock, 0);
    assert.equal(dbMto.availability, 'made_to_order');

    const mtoPaidFlow = await checkoutAndCreateGatewayOrder({ token: buyers[1].token, productId: mtoProd._id, qty: 2 });
    const mtoPay = mockRazorpay.registerPayment({
      gatewayOrderId: mtoPaidFlow.checkout.gatewayOrderId,
      amountPaise: mtoPaidFlow.checkout.amountPaise,
      status: 'captured',
    });
    const mtoVerify = await api('POST', '/api/payments/verify', {
      token: buyers[1].token,
      body: {
        orderId: mtoPaidFlow.order._id,
        razorpay_order_id: mtoPaidFlow.checkout.gatewayOrderId,
        razorpay_payment_id: mtoPay.id,
        razorpay_signature: signCheckoutCallback(mtoPaidFlow.checkout.gatewayOrderId, mtoPay.id),
      },
    });
    assert.equal(mtoVerify.status, 200);
    dbMto = await Product.findById(mtoProd._id);
    assert.equal(dbMto.stock, 0);
    assert.equal(dbMto.reservedStock, 0);
    assert.equal(dbMto.salesCount, 2);
    assert.equal(dbMto.availability, 'made_to_order');
  });
});

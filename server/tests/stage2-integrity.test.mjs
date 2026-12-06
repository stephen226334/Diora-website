import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import mongoose from 'mongoose';

// Configure isolated test environment BEFORE importing DIORA app modules
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'diora_stage2_isolated_test_jwt_secret_1234567890abcdef';
process.env.CLIENT_URL = 'http://localhost:5173';
// Stage 2 stress suite executes 35+ concurrent checkout calls from 127.0.0.1
process.env.RATE_LIMIT_CHECKOUT_MAX = '200';
delete process.env.VERCEL;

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
  const dbPath = fs.mkdtempSync(path.join(os.tmpdir(), 'diora-stage2-rs-'));
  const mongodBin = locateMongodBinary();
  const replSetName = 'dioraStage2Rs';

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

  let stderrLog = '';
  proc.stderr.on('data', (d) => (stderrLog += d.toString()));

  await waitForPort(port, 20000);

  // Initialize single-node replica set and await PRIMARY election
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
    uri: `mongodb://127.0.0.1:${port}/diora_stage2_test?replicaSet=${replSetName}`,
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
    getStderr: () => stderrLog,
  };
};

// Dynamic imports after env setup
const { default: app } = await import('../app.js');
const { default: connectDB, disconnectDB } = await import('../config/db.js');
const { default: User } = await import('../models/User.js');
const { default: Category } = await import('../models/Category.js');
const { default: Product } = await import('../models/Product.js');
const { default: Coupon } = await import('../models/Coupon.js');
const { default: Order } = await import('../models/Order.js');
const { default: Payment } = await import('../models/Payment.js');
const { default: Cart } = await import('../models/Cart.js');
const { default: StoreSettings } = await import('../models/StoreSettings.js');
const { default: IdempotencyKey } = await import('../models/IdempotencyKey.js');
const { signToken } = await import('../middleware/authMiddleware.js');
const { runInTransaction } = await import('../utils/dbTransaction.js');
const {
  decrementInventoryInTransaction,
  redeemCouponInTransaction,
} = await import('../services/inventoryService.js');

let rsHandle = null;
let server = null;
let baseUrl = '';
let adminToken = '';
let customerTokens = [];
let customerIds = [];
let shippingAddressFixture;
let categoryId;

const apiRequest = async (method, urlPath, { token, body, headers = {} } = {}) => {
  const reqHeaders = { 'Content-Type': 'application/json', ...headers };
  if (token) reqHeaders.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: reqHeaders,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, headers: res.headers, body: json, raw: text };
};

const createProductFixture = async ({ sku, name, price = 2500, stock = 10, availability = 'in_stock' }) =>
  Product.create({
    name,
    slug: `${sku.toLowerCase()}-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
    sku,
    description: 'Handcrafted DIORA Stage 2 automated test piece.',
    category: categoryId,
    price,
    stock,
    availability,
    images: [{ url: 'https://example.com/test.jpg', alt: name }],
    isActive: true,
  });

describe('DIORA Stage 2 — Database Integrity, Order Consistency & Concurrency', () => {
  before(async () => {
    if (process.env.TEST_MONGODB_URI) {
      process.env.MONGODB_URI = process.env.TEST_MONGODB_URI;
    } else {
      rsHandle = await startEphemeralReplicaSet();
      process.env.MONGODB_URI = rsHandle.uri;
    }

    await connectDB();
    await mongoose.connection.db.dropDatabase();

    // Ensure all collections & unique indexes exist before concurrent transactional tests
    await Promise.all([
      User.createIndexes(),
      Category.createIndexes(),
      Product.createIndexes(),
      Coupon.createIndexes(),
      Order.createIndexes(),
      Payment.createIndexes(),
      Cart.createIndexes(),
      StoreSettings.createIndexes(),
      IdempotencyKey.createIndexes(),
    ]);

    await StoreSettings.create({
      key: 'default',
      storeName: 'DIORA',
      freeShippingThreshold: 2499,
      standardShippingFee: 149,
      taxRate: 3,
    });

    const cat = await Category.create({
      name: 'Earrings',
      slug: 'earrings',
      image: 'https://example.com/earrings.jpg',
      displayOrder: 1,
    });
    categoryId = cat._id;

    const adminUser = await User.create({
      name: 'Stage2 Admin',
      email: 'stage2.admin@diora.test',
      password: 'StrongPassword!2026',
      role: 'admin',
    });
    adminToken = signToken(adminUser._id, 'admin');

    for (let i = 0; i < 8; i++) {
      const cust = await User.create({
        name: `Stage2 Customer ${i + 1}`,
        email: `stage2.cust${i + 1}@diora.test`,
        password: 'StrongPassword!2026',
        role: 'customer',
      });
      customerIds.push(cust._id);
      customerTokens.push(signToken(cust._id, 'customer'));
    }

    shippingAddressFixture = {
      fullName: 'Ananya Rao',
      phone: '+91 98450 11223',
      line1: '14 Atelier Lane, Indiranagar',
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: '560038',
      country: 'India',
    };

    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    if (server) {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    }
    try {
      if (mongoose.connection.readyState === 1) {
        await mongoose.connection.db.dropDatabase();
      }
      await disconnectDB();
    } catch {}
    if (rsHandle) {
      await rsHandle.stop();
    }
  });

  test('1. Duplicate checkout with explicit Idempotency-Key (sequential & post-cart-clear replay)', async () => {
    const product = await createProductFixture({
      sku: 'ST2-IDEM-001',
      name: 'Aurelia Idempotent Drops',
      stock: 10,
    });
    const token = customerTokens[0];
    const idemKey = 'idem-cart-replay-001';

    // Populate persistent cart
    const addRes = await apiRequest('POST', '/api/cart/items', {
      token,
      body: { productId: product._id, quantity: 2 },
    });
    assert.equal(addRes.status, 200);

    // First checkout request creates order and clears cart
    const res1 = await apiRequest('POST', '/api/payments/simulate', {
      token,
      headers: { 'Idempotency-Key': idemKey },
      body: {
        method: 'UPI',
        demoScenario: 'SUCCESS',
        demoReference: 'success@diorademo',
        shippingAddress: shippingAddressFixture,
      },
    });
    assert.equal(res1.status, 201);
    assert.equal(res1.body.success, true);
    assert.equal(res1.headers.get('x-idempotent-replayed'), null);

    // Confirm cart is now empty
    const cartAfter = await apiRequest('GET', '/api/cart', { token });
    assert.equal(cartAfter.body.cart.items.length, 0);

    // Repeated network retry with SAME Idempotency-Key AFTER cart cleared -> must replay cleanly
    const res2 = await apiRequest('POST', '/api/payments/simulate', {
      token,
      headers: { 'Idempotency-Key': idemKey },
      body: {
        method: 'UPI',
        demoScenario: 'SUCCESS',
        demoReference: 'success@diorademo',
        shippingAddress: shippingAddressFixture,
      },
    });
    assert.equal(res2.status, 201);
    assert.equal(res2.headers.get('x-idempotent-replayed'), 'true');
    assert.equal(res2.body.order._id, res1.body.order._id);
    assert.equal(res2.body.order.orderNumber, res1.body.order.orderNumber);
    assert.equal(res2.body.payment._id, res1.body.payment._id);

    // Verify stock decremented ONCE (10 -> 8) and only 1 Order exists for this key
    const updatedProduct = await Product.findById(product._id);
    assert.equal(updatedProduct.stock, 8);
    const matchingOrders = await Order.countDocuments({ idempotencyKey: idemKey });
    assert.equal(matchingOrders, 1);
  });

  test('2. Duplicate checkout: concurrent double-click with same Idempotency-Key & mismatched payload rejection', async () => {
    const product = await createProductFixture({
      sku: 'ST2-IDEM-002',
      name: 'Noor Double-Click Hoops',
      stock: 10,
    });
    const token = customerTokens[1];
    const idemKey = 'idem-concurrent-002';
    const payload = {
      method: 'CARD',
      demoScenario: 'SUCCESS',
      demoReference: '4242',
      shippingAddress: shippingAddressFixture,
      items: [{ productId: product._id, quantity: 1 }],
    };

    // Fire 5 simultaneous identical requests with same Idempotency-Key
    const responses = await Promise.all(
      Array.from({ length: 5 }, () =>
        apiRequest('POST', '/api/payments/simulate', {
          token,
          headers: { 'Idempotency-Key': idemKey },
          body: payload,
        })
      )
    );

    const createdOrReplayed = responses.filter((r) => r.status === 201);
    assert.ok(createdOrReplayed.length >= 1, 'At least one request must succeed');
    const uniqueOrderIds = new Set(createdOrReplayed.map((r) => r.body.order._id));
    assert.equal(uniqueOrderIds.size, 1, 'All successful/replayed responses must reference ONE order');

    const dbOrderCount = await Order.countDocuments({ idempotencyKey: idemKey });
    assert.equal(dbOrderCount, 1);
    const afterProd = await Product.findById(product._id);
    assert.equal(afterProd.stock, 9, 'Stock must be decremented exactly once');

    // Reusing same Idempotency-Key with different payload must return 409 Conflict
    const mismatchRes = await apiRequest('POST', '/api/payments/simulate', {
      token,
      headers: { 'Idempotency-Key': idemKey },
      body: { ...payload, items: [{ productId: product._id, quantity: 3 }] },
    });
    assert.equal(mismatchRes.status, 409);
  });

  test('3. Repeated identical API checkout requests WITHOUT Idempotency-Key (burst deduplication)', async () => {
    const product = await createProductFixture({
      sku: 'ST2-BURST-003',
      name: 'Zoya Burst Guard Studs',
      stock: 10,
    });
    const token = customerTokens[2];
    const payload = {
      method: 'UPI',
      demoScenario: 'SUCCESS',
      demoReference: 'success@diorademo',
      shippingAddress: shippingAddressFixture,
      items: [{ productId: product._id, quantity: 2 }],
    };

    const res1 = await apiRequest('POST', '/api/payments/simulate', { token, body: payload });
    const res2 = await apiRequest('POST', '/api/payments/simulate', { token, body: payload });

    assert.equal(res1.status, 201);
    assert.equal(res2.status, 201);
    assert.equal(res2.headers.get('x-idempotent-replayed'), 'true');
    assert.equal(res2.body.order._id, res1.body.order._id);

    const afterProd = await Product.findById(product._id);
    assert.equal(afterProd.stock, 8, 'Burst duplicate without header must decrement stock only once');
  });

  test('4. Concurrent cancellation: 5 parallel cancels restore stock EXACTLY ONCE and queue refund_pending', async () => {
    const product = await createProductFixture({
      sku: 'ST2-CANCEL-004',
      name: 'Kala Concurrency Cuff',
      stock: 10,
    });
    const token = customerTokens[3];

    const orderRes = await apiRequest('POST', '/api/payments/simulate', {
      token,
      headers: { 'Idempotency-Key': 'idem-cancel-race-004' },
      body: {
        method: 'UPI',
        demoScenario: 'SUCCESS',
        demoReference: 'success@diorademo',
        shippingAddress: shippingAddressFixture,
        items: [{ productId: product._id, quantity: 2 }],
      },
    });
    assert.equal(orderRes.status, 201);
    const orderId = orderRes.body.order._id;
    const paymentId = orderRes.body.payment._id;

    const afterBuy = await Product.findById(product._id);
    assert.equal(afterBuy.stock, 8);

    // Fire 5 simultaneous cancellation requests for the SAME order
    const cancelResponses = await Promise.all(
      Array.from({ length: 5 }, (_, idx) =>
        apiRequest('PATCH', `/api/orders/${orderId}/cancel`, {
          token,
          body: { reason: `Concurrent cancel attempt ${idx + 1}` },
        })
      )
    );

    const succeeded = cancelResponses.filter((r) => r.status === 200);
    const conflicted = cancelResponses.filter((r) => r.status === 409);
    assert.equal(succeeded.length, 1, 'Exactly ONE cancellation must succeed');
    assert.equal(conflicted.length, 4, 'All 4 concurrent duplicate cancellations must fail with 409');

    // Stock must be restored EXACTLY ONCE back to 10 (never 12, 14, etc.)
    const afterCancel = await Product.findById(product._id);
    assert.equal(afterCancel.stock, 10);
    assert.equal(afterCancel.availability, 'in_stock');
    assert.equal(afterCancel.salesCount, 0);

    // Order & Payment must BOTH move to `refund_pending` (NEVER unverified `refunded`)
    const dbOrder = await Order.findById(orderId);
    const dbPayment = await Payment.findById(paymentId);
    assert.equal(dbOrder.orderStatus, 'cancelled');
    assert.equal(dbOrder.inventoryRestored, true);
    assert.equal(dbOrder.paymentStatus, 'refund_pending');
    assert.equal(dbOrder.refund.verified, false);
    assert.equal(dbPayment.status, 'refund_pending');
    assert.equal(dbPayment.refund.verified, false);
    assert.ok(dbPayment.statusHistory.some((h) => h.status === 'success'));
    assert.ok(dbPayment.statusHistory.some((h) => h.status === 'refund_pending'));
  });

  test('5. Out-of-stock recovery & made_to_order stock preservation on cancellation', async () => {
    const scarceProd = await createProductFixture({
      sku: 'ST2-OOS-005',
      name: 'Solis Last-Piece Ring',
      stock: 1,
      availability: 'low_stock',
    });
    const bespokeProd = await createProductFixture({
      sku: 'ST2-MTO-005',
      name: 'Made-To-Order Bridal Choker',
      stock: 0,
      availability: 'made_to_order',
    });
    const token = customerTokens[4];

    const buyRes = await apiRequest('POST', '/api/payments/simulate', {
      token,
      headers: { 'Idempotency-Key': 'idem-oos-005' },
      body: {
        method: 'UPI',
        demoScenario: 'SUCCESS',
        shippingAddress: shippingAddressFixture,
        items: [
          { productId: scarceProd._id, quantity: 1 },
          { productId: bespokeProd._id, quantity: 1 },
        ],
      },
    });
    assert.equal(buyRes.status, 201);

    const scarceAfterBuy = await Product.findById(scarceProd._id);
    assert.equal(scarceAfterBuy.stock, 0);
    assert.equal(scarceAfterBuy.availability, 'out_of_stock');

    const mtoAfterBuy = await Product.findById(bespokeProd._id);
    assert.equal(mtoAfterBuy.stock, 0);
    assert.equal(mtoAfterBuy.availability, 'made_to_order');
    assert.equal(mtoAfterBuy.salesCount, 1);

    // Cancel order -> scarceProd must recover to stock=1 & availability='low_stock'; made_to_order stays stock=0
    const cancelRes = await apiRequest('PATCH', `/api/orders/${buyRes.body.order._id}/cancel`, {
      token,
      body: { reason: 'Testing OOS recovery' },
    });
    assert.equal(cancelRes.status, 200);

    const scarceAfterCancel = await Product.findById(scarceProd._id);
    assert.equal(scarceAfterCancel.stock, 1);
    assert.equal(scarceAfterCancel.availability, 'low_stock');

    const mtoAfterCancel = await Product.findById(bespokeProd._id);
    assert.equal(mtoAfterCancel.stock, 0, 'made_to_order stock must NOT be inflated on cancel');
    assert.equal(mtoAfterCancel.availability, 'made_to_order');
    assert.equal(mtoAfterCancel.salesCount, 0);

    // Prove recovered product is immediately repurchasable
    const rebuyRes = await apiRequest('POST', '/api/payments/simulate', {
      token,
      headers: { 'Idempotency-Key': 'idem-oos-rebuy-005' },
      body: {
        method: 'COD',
        shippingAddress: shippingAddressFixture,
        items: [{ productId: scarceProd._id, quantity: 1 }],
      },
    });
    assert.equal(rebuyRes.status, 201);
  });

  test('6. Concurrent purchases on scarce stock (8 buyers vs stock=2) & coupon usageLimit=1 race', async () => {
    const scarceProd = await createProductFixture({
      sku: 'ST2-SCARCE-006',
      name: 'Limited Edition Polki Set',
      price: 4000,
      stock: 2,
      availability: 'low_stock',
    });

    // 8 distinct buyers race for 2 units simultaneously
    const buyResponses = await Promise.all(
      customerTokens.map((token, idx) =>
        apiRequest('POST', '/api/payments/simulate', {
          token,
          headers: { 'Idempotency-Key': `idem-scarce-buyer-${idx}` },
          body: {
            method: 'UPI',
            demoScenario: 'SUCCESS',
            shippingAddress: shippingAddressFixture,
            items: [{ productId: scarceProd._id, quantity: 1 }],
          },
        })
      )
    );

    const winners = buyResponses.filter((r) => r.status === 201);
    const losers = buyResponses.filter((r) => r.status === 409);
    assert.equal(winners.length, 2, 'Exactly 2 buyers must succeed on stock=2');
    assert.equal(losers.length, 6, 'Exactly 6 buyers must be rejected with 409');

    const finalScarce = await Product.findById(scarceProd._id);
    assert.equal(finalScarce.stock, 0);
    assert.equal(finalScarce.availability, 'out_of_stock');

    // Concurrent single-use coupon race (5 distinct buyers vs usageLimit=1)
    const ampleProd = await createProductFixture({
      sku: 'ST2-COUPON-006',
      name: 'Ample Stock Bracelet',
      price: 3000,
      stock: 20,
      availability: 'in_stock',
    });
    const coupon = await Coupon.create({
      code: 'ONCEONLY10',
      discountType: 'percentage',
      discountValue: 10,
      minOrderAmount: 1000,
      usageLimit: 1,
      usedCount: 0,
      isActive: true,
    });

    const couponResponses = await Promise.all(
      customerTokens.slice(0, 5).map((token, idx) =>
        apiRequest('POST', '/api/payments/simulate', {
          token,
          headers: { 'Idempotency-Key': `idem-coupon-race-${idx}` },
          body: {
            method: 'UPI',
            demoScenario: 'SUCCESS',
            couponCode: 'ONCEONLY10',
            shippingAddress: shippingAddressFixture,
            items: [{ productId: ampleProd._id, quantity: 1 }],
          },
        })
      )
    );

    const couponWinners = couponResponses.filter((r) => r.status === 201);
    const couponRejected = couponResponses.filter((r) => r.status === 400 || r.status === 409);
    assert.equal(couponWinners.length, 1, 'Exactly 1 buyer may redeem a usageLimit=1 coupon');
    assert.equal(couponRejected.length, 4);

    const dbCoupon = await Coupon.findById(coupon._id);
    assert.equal(dbCoupon.usedCount, 1);
  });

  test('7. Payment failure (DECLINED / CANCELLED) preserves cart, stock, creates zero orders, records history', async () => {
    const product = await createProductFixture({
      sku: 'ST2-FAIL-007',
      name: 'Meher Velvet Bangles',
      stock: 6,
    });
    const token = customerTokens[5];

    await apiRequest('POST', '/api/cart/items', {
      token,
      body: { productId: product._id, quantity: 2 },
    });

    const ordersBefore = await Order.countDocuments({ user: customerIds[5] });

    const declinedRes = await apiRequest('POST', '/api/payments/simulate', {
      token,
      headers: { 'Idempotency-Key': 'idem-fail-declined-007' },
      body: {
        method: 'CARD',
        demoScenario: 'DECLINED',
        demoReference: '4000',
        shippingAddress: shippingAddressFixture,
      },
    });
    assert.equal(declinedRes.status, 200);
    assert.equal(declinedRes.body.success, false);
    assert.equal(declinedRes.body.paymentStatus, 'failed');

    const cancelledRes = await apiRequest('POST', '/api/payments/simulate', {
      token,
      headers: { 'Idempotency-Key': 'idem-fail-cancelled-007' },
      body: {
        method: 'UPI',
        demoScenario: 'CANCELLED',
        shippingAddress: shippingAddressFixture,
      },
    });
    assert.equal(cancelledRes.status, 200);
    assert.equal(cancelledRes.body.success, false);
    assert.equal(cancelledRes.body.paymentStatus, 'cancelled');

    // Verify cart, stock, and order counts untouched
    const cartAfter = await apiRequest('GET', '/api/cart', { token });
    assert.equal(cartAfter.body.cart.items.length, 1);
    assert.equal(cartAfter.body.cart.items[0].quantity, 2);
    assert.equal((await Product.findById(product._id)).stock, 6);
    assert.equal(await Order.countDocuments({ user: customerIds[5] }), ordersBefore);

    const failedPaymentDoc = await Payment.findById(declinedRes.body.payment._id);
    assert.equal(failedPaymentDoc.statusHistory.length, 1);
    assert.equal(failedPaymentDoc.statusHistory[0].status, 'failed');
  });

  test('8. Admin cancellation of paid order, verified refund guard, & COD delivered payment sync', async () => {
    const product = await createProductFixture({
      sku: 'ST2-ADMCAN-008',
      name: 'Rajwada Heritage Kada',
      stock: 5,
      availability: 'low_stock',
    });
    const token = customerTokens[6];

    // Create paid UPI order
    const paidOrderRes = await apiRequest('POST', '/api/payments/simulate', {
      token,
      headers: { 'Idempotency-Key': 'idem-adm-cancel-008' },
      body: {
        method: 'UPI',
        demoScenario: 'SUCCESS',
        shippingAddress: shippingAddressFixture,
        items: [{ productId: product._id, quantity: 2 }],
      },
    });
    assert.equal(paidOrderRes.status, 201);
    const orderId = paidOrderRes.body.order._id;
    const paymentId = paidOrderRes.body.payment._id;

    // Attempt cancelling AND blindly marking refunded at once -> MUST REJECT (400)
    const unverifiedCancel = await apiRequest('PATCH', `/api/admin/orders/${orderId}/status`, {
      token: adminToken,
      body: { orderStatus: 'cancelled', paymentStatus: 'refunded' },
    });
    assert.equal(unverifiedCancel.status, 400);

    // Valid admin cancel -> Order + Payment BOTH become refund_pending, stock restored (3 -> 5)
    const adminCancelRes = await apiRequest('PATCH', `/api/admin/orders/${orderId}/status`, {
      token: adminToken,
      body: { orderStatus: 'cancelled', note: 'Atelier QA defect' },
    });
    assert.equal(adminCancelRes.status, 200);
    assert.equal(adminCancelRes.body.order.orderStatus, 'cancelled');
    assert.equal(adminCancelRes.body.order.paymentStatus, 'refund_pending');
    assert.equal(adminCancelRes.body.order.payment.status, 'refund_pending');
    assert.equal((await Product.findById(product._id)).stock, 5);

    // Second admin cancel attempt -> MUST REJECT (409) without double-restoring stock
    const secondCancel = await apiRequest('PATCH', `/api/admin/orders/${orderId}/status`, {
      token: adminToken,
      body: { orderStatus: 'cancelled' },
    });
    assert.equal(secondCancel.status, 409);
    assert.equal((await Product.findById(product._id)).stock, 5);

    // Attempt marking refunded WITHOUT verified execution metadata -> MUST REJECT (400)
    const fakeRefundRes = await apiRequest('PATCH', `/api/admin/orders/${orderId}/status`, {
      token: adminToken,
      body: { paymentStatus: 'refunded' },
    });
    assert.equal(fakeRefundRes.status, 400);

    // Explicit verified refund execution -> transitions refund_pending -> refunded consistently
    const verifiedRefundRes = await apiRequest('PATCH', `/api/admin/orders/${orderId}/status`, {
      token: adminToken,
      body: {
        paymentStatus: 'refunded',
        refundVerification: { verified: true, reference: 'RFND-VERIFIED-2026-881' },
        note: 'Verified refund settled',
      },
    });
    assert.equal(verifiedRefundRes.status, 200);
    assert.equal(verifiedRefundRes.body.order.paymentStatus, 'refunded');
    assert.equal(verifiedRefundRes.body.order.refund.verified, true);
    assert.equal(verifiedRefundRes.body.order.refund.reference, 'RFND-VERIFIED-2026-881');

    const dbPayment = await Payment.findById(paymentId);
    assert.equal(dbPayment.status, 'refunded');
    assert.equal(dbPayment.refund.verified, true);
    assert.deepEqual(
      dbPayment.statusHistory.map((h) => h.status),
      ['success', 'refund_pending', 'refunded']
    );

    // COD order lifecycle -> delivered atomically syncs paymentStatus=paid & Payment.status=success
    const codRes = await apiRequest('POST', '/api/payments/simulate', {
      token,
      headers: { 'Idempotency-Key': 'idem-cod-sync-008' },
      body: {
        method: 'COD',
        shippingAddress: shippingAddressFixture,
        items: [{ productId: product._id, quantity: 1 }],
      },
    });
    assert.equal(codRes.status, 201);
    const codOrderId = codRes.body.order._id;
    assert.equal((await apiRequest('PATCH', `/api/admin/orders/${codOrderId}/status`, { token: adminToken, body: { orderStatus: 'shipped' } })).status, 200);
    const codDeliv = await apiRequest('PATCH', `/api/admin/orders/${codOrderId}/status`, {
      token: adminToken,
      body: { orderStatus: 'delivered' },
    });
    assert.equal(codDeliv.status, 200);
    assert.equal(codDeliv.body.order.paymentStatus, 'paid');
    assert.equal(codDeliv.body.order.payment.status, 'success');
    const codPaymentDoc = await Payment.findById(codRes.body.payment._id);
    assert.deepEqual(
      codPaymentDoc.statusHistory.map((h) => h.status),
      ['initiated', 'success']
    );
  });

  test('9. Order state machine rejects invalid transitions and enforces customer vs admin permissions', async () => {
    const product = await createProductFixture({
      sku: 'ST2-STATE-009',
      name: 'Tara Filigree Pendant',
      stock: 10,
    });
    const ownerToken = customerTokens[7];
    const otherToken = customerTokens[0];

    const res = await apiRequest('POST', '/api/payments/simulate', {
      token: ownerToken,
      headers: { 'Idempotency-Key': 'idem-state-009' },
      body: {
        method: 'UPI',
        demoScenario: 'SUCCESS',
        shippingAddress: shippingAddressFixture,
        items: [{ productId: product._id, quantity: 1 }],
      },
    });
    const orderId = res.body.order._id;

    // Non-owner customer cannot cancel someone else's order (404)
    const hijackCancel = await apiRequest('PATCH', `/api/orders/${orderId}/cancel`, {
      token: otherToken,
      body: { reason: 'Unauthorized attempt' },
    });
    assert.equal(hijackCancel.status, 404);

    // Invalid jump: confirmed -> delivered directly must fail (400)
    const badJump = await apiRequest('PATCH', `/api/admin/orders/${orderId}/status`, {
      token: adminToken,
      body: { orderStatus: 'delivered' },
    });
    assert.equal(badJump.status, 400);

    // Valid transition: confirmed -> processing
    const procRes = await apiRequest('PATCH', `/api/admin/orders/${orderId}/status`, {
      token: adminToken,
      body: { orderStatus: 'processing' },
    });
    assert.equal(procRes.status, 200);

    // Customer cannot cancel once order is `processing` (400)
    const custCancelProcessing = await apiRequest('PATCH', `/api/orders/${orderId}/cancel`, {
      token: ownerToken,
      body: { reason: 'Too late' },
    });
    assert.equal(custCancelProcessing.status, 400);

    // Valid: processing -> shipped -> delivered
    assert.equal((await apiRequest('PATCH', `/api/admin/orders/${orderId}/status`, { token: adminToken, body: { orderStatus: 'shipped', courierName: 'BlueDart', trackingNumber: 'BD12345' } })).status, 200);
    // Cannot cancel once shipped (400)
    assert.equal((await apiRequest('PATCH', `/api/admin/orders/${orderId}/status`, { token: adminToken, body: { orderStatus: 'cancelled' } })).status, 400);
    assert.equal((await apiRequest('PATCH', `/api/admin/orders/${orderId}/status`, { token: adminToken, body: { orderStatus: 'delivered' } })).status, 200);

    // Terminal state: delivered -> cancelled or delivered -> shipped must fail with 409
    assert.equal((await apiRequest('PATCH', `/api/admin/orders/${orderId}/status`, { token: adminToken, body: { orderStatus: 'cancelled' } })).status, 409);
    assert.equal((await apiRequest('PATCH', `/api/admin/orders/${orderId}/status`, { token: adminToken, body: { orderStatus: 'shipped' } })).status, 409);

    const finalOrder = await Order.findById(orderId);
    assert.deepEqual(
      finalOrder.statusHistory.map((h) => h.status),
      ['confirmed', 'processing', 'shipped', 'delivered']
    );
  });

  test('10. MongoDB ACID transaction rollback (direct mid-tx failure + multi-item HTTP rollback)', async () => {
    const prodA = await createProductFixture({
      sku: 'ST2-ROLL-A',
      name: 'Rollback Anchor Piece A',
      stock: 1,
      availability: 'low_stock',
    });
    const prodB = await createProductFixture({
      sku: 'ST2-ROLL-B',
      name: 'Rollback Insufficient Piece B',
      stock: 1,
      availability: 'low_stock',
    });
    const coupon = await Coupon.create({
      code: 'ROLLBACK10',
      discountType: 'fixed',
      discountValue: 100,
      minOrderAmount: 500,
      usageLimit: 5,
      usedCount: 0,
      isActive: true,
    });

    const paymentsBefore = await Payment.countDocuments({});
    const ordersBefore = await Order.countDocuments({});

    // 10a. Direct mid-transaction crash after stock decrement, coupon redemption & Payment.create
    await assert.rejects(
      async () => {
        await runInTransaction(async (session) => {
          await decrementInventoryInTransaction(
            [{ productDoc: prodA, name: prodA.name, quantity: 1 }],
            session
          );
          await redeemCouponInTransaction(coupon._id, session);
          await Payment.create(
            [
              {
                user: customerIds[0],
                amount: 2500,
                method: 'UPI',
                status: 'success',
                isDemo: true,
              },
            ],
            { session }
          );
          throw new Error('SIMULATED_MID_TRANSACTION_FAILURE');
        });
      },
      /SIMULATED_MID_TRANSACTION_FAILURE/
    );

    // Every write inside the aborted transaction MUST have rolled back cleanly
    const prodAAfterDirect = await Product.findById(prodA._id);
    assert.equal(prodAAfterDirect.stock, 1, 'Product A stock must roll back to 1');
    assert.equal(prodAAfterDirect.availability, 'low_stock', 'Product A availability must roll back');
    assert.equal((await Coupon.findById(coupon._id)).usedCount, 0, 'Coupon usedCount must roll back');
    assert.equal(await Payment.countDocuments({}), paymentsBefore, 'Orphan Payment must not exist');

    // 10b. Multi-item HTTP checkout where Item A succeeds decrement but Item B fails stock check
    const httpRollbackRes = await apiRequest('POST', '/api/payments/simulate', {
      token: customerTokens[0],
      headers: { 'Idempotency-Key': 'idem-http-rollback-010' },
      body: {
        method: 'UPI',
        demoScenario: 'SUCCESS',
        shippingAddress: shippingAddressFixture,
        items: [
          { productId: prodA._id, quantity: 1 },
          { productId: prodB._id, quantity: 2 }, // Exceeds stock=1
        ],
      },
    });
    assert.ok([400, 409].includes(httpRollbackRes.status));
    assert.equal((await Product.findById(prodA._id)).stock, 1);
    assert.equal((await Product.findById(prodA._id)).availability, 'low_stock');
    assert.equal(await Order.countDocuments({}), ordersBefore);
    assert.equal(await Payment.countDocuments({}), paymentsBefore);
  });

  test('11. Refuses silent fallback to unsafe sequential writes when transactions are unsupported', async () => {
    await assert.rejects(
      async () => {
        await runInTransaction(async () => {
          const standaloneErr = new Error(
            'Transaction numbers are only allowed on a replica set member or mongos'
          );
          standaloneErr.code = 20;
          standaloneErr.codeName = 'IllegalOperation';
          throw standaloneErr;
        });
      },
      (err) => {
        assert.equal(err.statusCode, 503);
        assert.equal(err.code, 'MONGO_TRANSACTIONS_UNSUPPORTED');
        return true;
      }
    );
  });
});

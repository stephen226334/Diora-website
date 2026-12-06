import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';

// Configure isolated test environment BEFORE importing DIORA app modules
const isolatedUploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'diora-stage3-uploads-'));
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'diora_stage3_isolated_test_jwt_secret_1234567890abcdef';
process.env.CLIENT_URL = 'http://localhost:5173';
process.env.UPLOAD_DIR = isolatedUploadDir;
// Force local upload path for deterministic file-upload security tests (never touch external Cloudinary)
process.env.CLOUDINARY_CLOUD_NAME = '';
process.env.CLOUDINARY_API_KEY = '';
process.env.CLOUDINARY_API_SECRET = '';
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
  const dbPath = fs.mkdtempSync(path.join(os.tmpdir(), 'diora-stage3-rs-'));
  const mongodBin = locateMongodBinary();
  const replSetName = 'dioraStage3Rs';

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
    uri: `mongodb://127.0.0.1:${port}/diora_stage3_test?replicaSet=${replSetName}`,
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

// Dynamic imports after isolated environment setup
const { default: app } = await import('../app.js');
const { default: connectDB, disconnectDB } = await import('../config/db.js');
const { getAllowedOrigins } = await import('../config/env.js');
const { errorHandler, redactSensitiveLogText } = await import('../middleware/errorMiddleware.js');
const { escapeHtml } = await import('../utils/validation.js');
const { default: User } = await import('../models/User.js');
const { default: RevokedToken } = await import('../models/RevokedToken.js');
const { default: Category } = await import('../models/Category.js');
const { default: Product } = await import('../models/Product.js');
const { default: Address } = await import('../models/Address.js');
const { default: Order } = await import('../models/Order.js');
const { default: Payment } = await import('../models/Payment.js');
const { default: CustomOrder } = await import('../models/CustomOrder.js');
const { default: StoreSettings } = await import('../models/StoreSettings.js');

// Valid 1x1 pixel RGB PNG (67 bytes, authentic PNG header + IHDR + IDAT + IEND)
const VALID_1X1_PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC',
  'base64'
);

const buildMultipartBody = ({ fieldName, filename, contentType, contentBuffer, extraFields = {} }) => {
  const boundary = `----DioraTestBoundary${crypto.randomBytes(8).toString('hex')}`;
  const chunks = [];

  for (const [k, v] of Object.entries(extraFields)) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`
      )
    );
  }

  chunks.push(
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${fieldName}"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`
    )
  );
  chunks.push(Buffer.isBuffer(contentBuffer) ? contentBuffer : Buffer.from(contentBuffer));
  chunks.push(Buffer.from(`\r\n--${boundary}--\r\n`));

  return {
    boundary,
    body: Buffer.concat(chunks),
  };
};

const parseCookiesFromSetCookie = (setCookieHeaders = []) => {
  const jar = {};
  const list = Array.isArray(setCookieHeaders) ? setCookieHeaders : [setCookieHeaders];
  for (const header of list) {
    if (!header) continue;
    const [pair] = String(header).split(';');
    const idx = pair.indexOf('=');
    if (idx > 0) {
      jar[pair.slice(0, idx).trim()] = pair.slice(idx + 1).trim();
    }
  }
  return jar;
};

describe('DIORA Stage 3 — Application Security, AuthN, AuthZ & API Protection (40 Tests)', () => {
  let replicaSet;
  let server;
  let basePort;

  let adminUser;
  let adminToken;
  let customerA;
  let customerAToken;
  let customerB;
  let customerBToken;
  let categoryDoc;
  let productDoc;
  let customerAOrder;
  let customerAPayment;
  let customerAAddress;
  let customerACustomOrder;

  const rawRequest = (method, reqPath, { rawBody = null, headers = {} } = {}) =>
    new Promise((resolve, reject) => {
      const reqHeaders = { ...headers };
      let payload = null;
      if (rawBody !== null && rawBody !== undefined) {
        payload = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody));
        if (!reqHeaders['Content-Length'] && !reqHeaders['content-length']) {
          reqHeaders['Content-Length'] = payload.length;
        }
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
            const rawBuffer = Buffer.concat(chunks);
            const text = rawBuffer.toString('utf8');
            let parsed;
            try {
              parsed = text ? JSON.parse(text) : {};
            } catch {
              parsed = { raw: text };
            }
            resolve({
              status: res.statusCode,
              headers: res.headers,
              body: parsed,
              rawText: text,
              rawBuffer,
            });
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
      if (!reqHeaders['Content-Type'] && !reqHeaders['content-type']) {
        reqHeaders['Content-Type'] = 'application/json';
      }
    }
    return rawRequest(method, reqPath, { rawBody, headers: reqHeaders });
  };

  const uploadFile = (reqPath, { fieldName = 'image', filename, contentType, contentBuffer, token, headers = {} }) => {
    const { boundary, body } = buildMultipartBody({
      fieldName,
      filename,
      contentType,
      contentBuffer,
    });
    const reqHeaders = {
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
      ...headers,
    };
    if (token) reqHeaders.Authorization = `Bearer ${token}`;
    return rawRequest('POST', reqPath, { rawBody: body, headers: reqHeaders });
  };

  const countFilesInDir = (dirPath) => {
    if (!fs.existsSync(dirPath)) return 0;
    return fs.readdirSync(dirPath).filter((f) => f !== '.gitkeep').length;
  };

  before(async () => {
    replicaSet = await startEphemeralReplicaSet();
    process.env.MONGODB_URI = replicaSet.uri;
    await connectDB();

    await Promise.all([
      User.createIndexes(),
      RevokedToken.createIndexes(),
      Category.createIndexes(),
      Product.createIndexes(),
      Address.createIndexes(),
      Order.createIndexes(),
      Payment.createIndexes(),
      CustomOrder.createIndexes(),
    ]);

    await StoreSettings.create({
      storeName: 'DIORA Stage 3 Security Test Store',
      freeShippingThreshold: 3000,
      standardShippingFee: 199,
      taxRate: 3,
    });

    adminUser = await User.create({
      name: 'Stage3 Admin',
      email: 'admin.stage3@diora.test',
      password: 'AdminStrong!2026',
      role: 'admin',
      isActive: true,
    });

    customerA = await User.create({
      name: 'Customer Alpha',
      email: 'alpha.stage3@diora.test',
      password: 'AlphaStrong!2026',
      role: 'customer',
      isActive: true,
    });

    customerB = await User.create({
      name: 'Customer Beta',
      email: 'beta.stage3@diora.test',
      password: 'BetaStrong!2026',
      role: 'customer',
      isActive: true,
    });

    categoryDoc = await Category.create({
      name: 'Heirloom Rings',
      slug: 'heirloom-rings',
      description: 'Handcrafted rings',
      image: 'https://images.unsplash.com/photo-1611591437281-460bfbe1220a?w=400',
    });

    productDoc = await Product.create({
      name: 'Solitaire Signet Ring',
      slug: 'solitaire-signet-ring',
      sku: 'DIORA-S3-001',
      category: categoryDoc._id,
      price: 4200,
      discountPrice: 3800,
      stock: 15,
      availability: 'in_stock',
      isActive: true,
      description: 'Handcrafted 22K gold-plated signet ring.',
      images: [{ url: 'https://images.unsplash.com/photo-1611591437281-460bfbe1220a?w=400', alt: 'Ring' }],
    });

    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    basePort = server.address().port;

    // Authenticate seed actors through the live API
    const adminLogin = await api('POST', '/api/auth/login', {
      body: { email: 'admin.stage3@diora.test', password: 'AdminStrong!2026' },
    });
    assert.equal(adminLogin.status, 200);
    adminToken = adminLogin.body.token;

    const aLogin = await api('POST', '/api/auth/login', {
      body: { email: 'alpha.stage3@diora.test', password: 'AlphaStrong!2026' },
    });
    assert.equal(aLogin.status, 200);
    customerAToken = aLogin.body.token;

    const bLogin = await api('POST', '/api/auth/login', {
      body: { email: 'beta.stage3@diora.test', password: 'BetaStrong!2026' },
    });
    assert.equal(bLogin.status, 200);
    customerBToken = bLogin.body.token;

    // Seed Customer A resources for ownership/IDOR tests
    const addrRes = await api('POST', '/api/addresses', {
      token: customerAToken,
      body: {
        label: 'Home',
        fullName: 'Customer Alpha',
        phone: '+91 9876543210',
        line1: '42 Atelier Avenue',
        city: 'Mumbai',
        state: 'Maharashtra',
        postalCode: '400001',
        country: 'India',
        isDefault: true,
      },
    });
    assert.equal(addrRes.status, 201);
    customerAAddress = addrRes.body.address;

    const orderRes = await api('POST', '/api/payments/simulate', {
      token: customerAToken,
      headers: { 'Idempotency-Key': 'stage3-seed-order-alpha' },
      body: {
        items: [{ productId: productDoc._id.toString(), quantity: 1 }],
        shippingAddress: {
          fullName: 'Customer Alpha',
          phone: '+91 9876543210',
          line1: '42 Atelier Avenue',
          city: 'Mumbai',
          state: 'Maharashtra',
          postalCode: '400001',
          country: 'India',
        },
        method: 'CARD',
        demoScenario: 'SUCCESS',
      },
    });
    assert.equal(orderRes.status, 201);
    customerAOrder = orderRes.body.order;
    customerAPayment = orderRes.body.payment;

    const customRes = await api('POST', '/api/custom-orders', {
      token: customerAToken,
      body: {
        customerName: 'Customer Alpha',
        email: 'alpha.stage3@diora.test',
        phone: '+91 9876543210',
        category: 'Custom Designs',
        designDescription: 'Custom engraved floral solitaire band in warm rose gold finish.',
        budgetRange: '₹5,000 - ₹10,000',
      },
    });
    assert.equal(customRes.status, 201);
    customerACustomOrder = customRes.body.customOrder;
  });

  after(async () => {
    if (server) {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    }
    await disconnectDB();
    if (replicaSet) {
      await replicaSet.stop();
    }
    try {
      fs.rmSync(isolatedUploadDir, { recursive: true, force: true });
    } catch {}
  });

  // =========================================================================
  // AUTHENTICATION (Tests 1 - 10)
  // =========================================================================

  test('1. Authentication — invalid login attempts (wrong password, unknown email anti-enumeration, suspended account)', async () => {
    const wrongPass = await api('POST', '/api/auth/login', {
      body: { email: 'alpha.stage3@diora.test', password: 'WrongPassword!1' },
    });
    assert.equal(wrongPass.status, 401);

    const unknownEmail = await api('POST', '/api/auth/login', {
      body: { email: 'nonexistent.user@diora.test', password: 'WrongPassword!1' },
    });
    assert.equal(unknownEmail.status, 401);
    // Identical error message prevents account enumeration
    assert.equal(wrongPass.body.message, unknownEmail.body.message);

    const suspendedUser = await User.create({
      name: 'Suspended User',
      email: 'suspended.stage3@diora.test',
      password: 'ValidPassword!2026',
      role: 'customer',
      isActive: false,
    });
    const suspendedRes = await api('POST', '/api/auth/login', {
      body: { email: suspendedUser.email, password: 'ValidPassword!2026' },
    });
    assert.equal(suspendedRes.status, 403);
  });

  test('2. Authentication — expired JWT is rejected with 401', async () => {
    const expiredJwt = jwt.sign(
      { id: customerA._id.toString(), role: 'customer', tv: 0 },
      process.env.JWT_SECRET,
      {
        algorithm: 'HS256',
        issuer: 'diora-api',
        audience: 'diora-client',
        jwtid: crypto.randomUUID(),
        expiresIn: -30,
      }
    );

    const res = await api('GET', '/api/auth/me', { token: expiredJwt });
    assert.equal(res.status, 401);
  });

  test('3. Authentication — invalid JWT signature is rejected with 401', async () => {
    const wrongSigJwt = jwt.sign(
      { id: customerA._id.toString(), role: 'customer', tv: 0 },
      'completely_different_attacker_secret_1234567890',
      {
        algorithm: 'HS256',
        issuer: 'diora-api',
        audience: 'diora-client',
        jwtid: crypto.randomUUID(),
        expiresIn: '1h',
      }
    );

    const res = await api('GET', '/api/auth/me', { token: wrongSigJwt });
    assert.equal(res.status, 401);
  });

  test('4. Authentication — tampered JWT payload (role escalated to admin) is rejected with 401', async () => {
    const [headerB64, payloadB64, sigB64] = customerAToken.split('.');
    const decodedPayload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    decodedPayload.role = 'admin';
    const tamperedPayloadB64 = Buffer.from(JSON.stringify(decodedPayload)).toString('base64url');
    const tamperedJwt = `${headerB64}.${tamperedPayloadB64}.${sigB64}`;

    const meRes = await api('GET', '/api/auth/me', { token: tamperedJwt });
    assert.equal(meRes.status, 401);

    const adminRes = await api('GET', '/api/admin/dashboard', { token: tamperedJwt });
    assert.equal(adminRes.status, 401);
  });

  test('5. Authentication — unsupported JWT algorithms (alg=none and alg=HS512) are rejected with 401', async () => {
    // alg: none unsigned token
    const noneHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const nonePayload = Buffer.from(
      JSON.stringify({
        id: adminUser._id.toString(),
        role: 'admin',
        tv: 0,
        iss: 'diora-api',
        aud: 'diora-client',
        jti: crypto.randomUUID(),
        exp: Math.floor(Date.now() / 1000) + 3600,
      })
    ).toString('base64url');
    const noneToken = `${noneHeader}.${nonePayload}.`;

    const noneRes = await api('GET', '/api/auth/me', { token: noneToken });
    assert.equal(noneRes.status, 401);

    // alg: HS512 signed with real secret (must be rejected because only HS256 is pinned)
    const hs512Token = jwt.sign(
      { id: adminUser._id.toString(), role: 'admin', tv: 0 },
      process.env.JWT_SECRET,
      {
        algorithm: 'HS512',
        issuer: 'diora-api',
        audience: 'diora-client',
        jwtid: crypto.randomUUID(),
        expiresIn: '1h',
      }
    );
    const hs512Res = await api('GET', '/api/auth/me', { token: hs512Token });
    assert.equal(hs512Res.status, 401);
  });

  test('6. Authentication — logout invalidates session/token (Bearer + HttpOnly cookie) and enforces CSRF on cookie mutations', async () => {
    const loginRes = await api('POST', '/api/auth/login', {
      body: { email: 'alpha.stage3@diora.test', password: 'AlphaStrong!2026' },
    });
    assert.equal(loginRes.status, 200);
    const setCookies = loginRes.headers['set-cookie'] || [];
    const cookieJar = parseCookiesFromSetCookie(setCookies);
    assert.ok(cookieJar.diora_token, 'HttpOnly diora_token cookie must be issued');
    assert.ok(cookieJar.diora_csrf, 'diora_csrf double-submit cookie must be issued');

    const authCookieHeader = setCookies.find((c) => c.startsWith('diora_token='));
    assert.match(authCookieHeader, /HttpOnly/i);
    assert.match(authCookieHeader, /SameSite=Lax/i);

    const cookieHeader = `diora_token=${cookieJar.diora_token}; diora_csrf=${cookieJar.diora_csrf}`;

    // Cookie-authenticated mutation WITHOUT X-CSRF-Token must fail 403
    const missingCsrf = await api('PUT', '/api/auth/profile', {
      headers: { Cookie: cookieHeader, Origin: 'http://localhost:5173' },
      body: { name: 'Should Fail Without CSRF' },
    });
    assert.equal(missingCsrf.status, 403);

    // Cookie-authenticated mutation WITH mismatched X-CSRF-Token must fail 403
    const wrongCsrf = await api('PUT', '/api/auth/profile', {
      headers: {
        Cookie: cookieHeader,
        Origin: 'http://localhost:5173',
        'X-CSRF-Token': '000000000000000000000000000000000000000000000000',
      },
      body: { name: 'Should Fail Wrong CSRF' },
    });
    assert.equal(wrongCsrf.status, 403);

    // Cookie-authenticated mutation WITH valid X-CSRF-Token succeeds 200
    const validCsrf = await api('PUT', '/api/auth/profile', {
      headers: {
        Cookie: cookieHeader,
        Origin: 'http://localhost:5173',
        'X-CSRF-Token': cookieJar.diora_csrf,
      },
      body: { name: 'Customer Alpha' },
    });
    assert.equal(validCsrf.status, 200);

    // Logout using valid cookie + CSRF token revokes the JWT jti in MongoDB
    const logoutRes = await api('POST', '/api/auth/logout', {
      headers: {
        Cookie: cookieHeader,
        Origin: 'http://localhost:5173',
        'X-CSRF-Token': cookieJar.diora_csrf,
      },
    });
    assert.equal(logoutRes.status, 200);

    const decoded = jwt.decode(loginRes.body.token);
    const revokedDoc = await RevokedToken.findOne({ jti: decoded.jti });
    assert.ok(revokedDoc, 'RevokedToken record must be persisted in MongoDB on logout');

    // Reusing logged-out token via Bearer AND via Cookie must BOTH return 401
    const reuseBearer = await api('GET', '/api/auth/me', { token: loginRes.body.token });
    assert.equal(reuseBearer.status, 401);

    const reuseCookie = await api('GET', '/api/auth/me', {
      headers: { Cookie: cookieHeader },
    });
    assert.equal(reuseCookie.status, 401);
  });

  test('7. Authentication — password reset and password change invalidate all prior sessions/tokens', async () => {
    const tempUser = await User.create({
      name: 'Reset Target',
      email: 'reset.stage3@diora.test',
      password: 'OldPassword!2026',
      role: 'customer',
      isActive: true,
    });

    const loginBefore = await api('POST', '/api/auth/login', {
      body: { email: tempUser.email, password: 'OldPassword!2026' },
    });
    assert.equal(loginBefore.status, 200);
    const tokenBeforeReset = loginBefore.body.token;

    // Request forgot-password and confirm devResetUrl is NEVER leaked in non-development mode
    const forgotRes = await api('POST', '/api/auth/forgot-password', {
      body: { email: tempUser.email },
    });
    assert.equal(forgotRes.status, 200);
    assert.equal(forgotRes.body.devResetUrl, undefined);

    // Prepare known raw reset token matching stored SHA-256 hash
    const rawResetToken = crypto.randomBytes(32).toString('hex');
    const hashedResetToken = crypto.createHash('sha256').update(rawResetToken).digest('hex');
    await User.updateOne(
      { _id: tempUser._id },
      {
        $set: {
          resetPasswordToken: hashedResetToken,
          resetPasswordExpire: new Date(Date.now() + 15 * 60 * 1000),
        },
      }
    );

    const resetRes = await api('POST', '/api/auth/reset-password', {
      body: { token: rawResetToken, password: 'NewResetPass!2026' },
    });
    assert.equal(resetRes.status, 200);
    assert.ok(resetRes.body.token);

    // Verify tokenVersion incremented in DB
    const refreshed = await User.findById(tempUser._id);
    assert.equal(refreshed.tokenVersion, 1);

    // Old JWT issued BEFORE password reset must now be rejected with 401
    const oldReuse = await api('GET', '/api/auth/me', { token: tokenBeforeReset });
    assert.equal(oldReuse.status, 401);

    // New JWT issued AFTER password reset must succeed with 200
    const newWorks = await api('GET', '/api/auth/me', { token: resetRes.body.token });
    assert.equal(newWorks.status, 200);

    // Reusing the same one-time reset token must fail with 400
    const replayReset = await api('POST', '/api/auth/reset-password', {
      body: { token: rawResetToken, password: 'AnotherPass!2026' },
    });
    assert.equal(replayReset.status, 400);

    // Changing password via PUT /api/auth/password also invalidates older tokens
    const sessionBeforeUpdate = resetRes.body.token;
    const changeRes = await api('PUT', '/api/auth/password', {
      token: sessionBeforeUpdate,
      body: { currentPassword: 'NewResetPass!2026', newPassword: 'UpdatedPass#2026' },
    });
    assert.equal(changeRes.status, 200);

    const oldSessionAfterChange = await api('GET', '/api/auth/me', { token: sessionBeforeUpdate });
    assert.equal(oldSessionAfterChange.status, 401);
  });

  test('8. Authentication — login rate-limit enforcement returns 429 after 15 failed attempts', async () => {
    const attackerIp = '198.51.100.8';
    for (let i = 0; i < 15; i += 1) {
      const r = await api('POST', '/api/auth/login', {
        headers: { 'X-Forwarded-For': attackerIp },
        body: { email: 'bruteforce@diora.test', password: 'WrongPassword!1' },
      });
      assert.equal(r.status, 401, `Attempt ${i + 1} should return 401`);
    }

    const blocked = await api('POST', '/api/auth/login', {
      headers: { 'X-Forwarded-For': attackerIp },
      body: { email: 'bruteforce@diora.test', password: 'WrongPassword!1' },
    });
    assert.equal(blocked.status, 429);
    assert.ok(blocked.headers.ratelimit || blocked.headers['retry-after']);
  });

  test('9. Authentication — registration validation rejects weak passwords, bad email/phone, and role escalation', async () => {
    const regIp = '198.51.100.9';

    // Weak password
    const weak = await api('POST', '/api/auth/register', {
      headers: { 'X-Forwarded-For': regIp },
      body: { name: 'Weak Pass', email: 'weak@diora.test', password: 'password123' },
    });
    assert.equal(weak.status, 400);

    // Invalid email
    const badEmail = await api('POST', '/api/auth/register', {
      headers: { 'X-Forwarded-For': regIp },
      body: { name: 'Bad Email', email: 'not-an-email', password: 'StrongPass!2026' },
    });
    assert.equal(badEmail.status, 400);

    // Invalid phone
    const badPhone = await api('POST', '/api/auth/register', {
      headers: { 'X-Forwarded-For': regIp },
      body: { name: 'Bad Phone', email: 'badphone@diora.test', phone: 'abc', password: 'StrongPass!2026' },
    });
    assert.equal(badPhone.status, 400);

    // Role escalation attempt in registration body
    const escalate = await api('POST', '/api/auth/register', {
      headers: { 'X-Forwarded-For': regIp },
      body: {
        name: 'Fake Admin',
        email: 'fakeadmin@diora.test',
        password: 'StrongPass!2026',
        role: 'admin',
      },
    });
    assert.equal(escalate.status, 400);
    const shouldNotExist = await User.findOne({ email: 'fakeadmin@diora.test' });
    assert.equal(shouldNotExist, null);

    // Valid strong registration succeeds as customer
    const valid = await api('POST', '/api/auth/register', {
      headers: { 'X-Forwarded-For': regIp },
      body: {
        name: 'New Customer',
        email: 'newcustomer.stage3@diora.test',
        phone: '+91 9820123456',
        password: 'StrongPass!2026',
      },
    });
    assert.equal(valid.status, 201);
    assert.equal(valid.body.user.role, 'customer');
  });

  test('10. Authentication — bcrypt 12-round password hashing and zero secret leakage in auth/admin responses', async () => {
    const stored = await User.findOne({ email: 'newcustomer.stage3@diora.test' }).select('+password');
    assert.ok(stored);
    assert.notEqual(stored.password, 'StrongPass!2026');
    assert.match(stored.password, /^\$2[aby]\$12\$/, 'Password must be hashed with bcrypt cost 12');

    const meRes = await api('GET', '/api/auth/me', { token: customerAToken });
    assert.equal(meRes.status, 200);
    for (const secretField of ['password', 'resetPasswordToken', 'resetPasswordExpire', 'tokenVersion']) {
      assert.equal(meRes.body.user[secretField], undefined, `GET /api/auth/me must not expose ${secretField}`);
    }

    const adminCustomers = await api('GET', '/api/admin/customers', { token: adminToken });
    assert.equal(adminCustomers.status, 200);
    for (const c of adminCustomers.body.customers) {
      assert.equal(c.password, undefined);
      assert.equal(c.resetPasswordToken, undefined);
      assert.equal(c.tokenVersion, undefined);
    }
  });

  // =========================================================================
  // AUTHORIZATION — RBAC & IDOR/BOLA (Tests 11 - 18)
  // =========================================================================

  test('11. Authorization — customer attempting to access admin APIs receives 403', async () => {
    const adminEndpoints = [
      ['GET', '/api/admin/dashboard'],
      ['GET', '/api/admin/analytics'],
      ['GET', '/api/admin/orders'],
      ['GET', '/api/admin/customers'],
      ['GET', '/api/admin/payments'],
      ['GET', '/api/admin/settings'],
      ['POST', '/api/admin/coupons'],
      ['PATCH', `/api/admin/orders/${customerAOrder._id}/status`],
    ];

    for (const [method, endpoint] of adminEndpoints) {
      const res = await api(method, endpoint, {
        token: customerAToken,
        body: method === 'GET' ? undefined : { code: 'HACK99', discountValue: 99 },
      });
      assert.equal(res.status, 403, `${method} ${endpoint} must return 403 for customer`);
    }
  });

  test('12. Authorization — customer B cannot view or cancel customer A order (IDOR/BOLA)', async () => {
    const stockBefore = (await Product.findById(productDoc._id)).stock;

    const getOtherOrder = await api('GET', `/api/orders/${customerAOrder._id}`, {
      token: customerBToken,
    });
    assert.equal(getOtherOrder.status, 403);

    const cancelOtherOrder = await api('PATCH', `/api/orders/${customerAOrder._id}/cancel`, {
      token: customerBToken,
      body: { reason: 'IDOR attack attempt' },
    });
    assert.ok([403, 404].includes(cancelOtherOrder.status));

    // Confirm DB order and inventory are completely unmodified
    const dbOrder = await Order.findById(customerAOrder._id);
    assert.notEqual(dbOrder.orderStatus, 'cancelled');
    const stockAfter = (await Product.findById(productDoc._id)).stock;
    assert.equal(stockAfter, stockBefore);
  });

  test('13. Authorization — customer B cannot view, edit, set-default, or delete customer A address', async () => {
    const listB = await api('GET', '/api/addresses', { token: customerBToken });
    assert.equal(listB.status, 200);
    assert.equal(
      listB.body.addresses.some((a) => String(a._id) === String(customerAAddress._id)),
      false
    );

    const editRes = await api('PUT', `/api/addresses/${customerAAddress._id}`, {
      token: customerBToken,
      body: { city: 'Hijacked City' },
    });
    assert.equal(editRes.status, 404);

    const defaultRes = await api('PATCH', `/api/addresses/${customerAAddress._id}/default`, {
      token: customerBToken,
    });
    assert.equal(defaultRes.status, 404);

    const delRes = await api('DELETE', `/api/addresses/${customerAAddress._id}`, {
      token: customerBToken,
    });
    assert.equal(delRes.status, 404);

    // Verify customer A address remains intact in DB
    const dbAddr = await Address.findById(customerAAddress._id);
    assert.ok(dbAddr);
    assert.equal(dbAddr.city, 'Mumbai');
  });

  test('14. Authorization — customer cannot change their own role via profile update', async () => {
    const res = await api('PUT', '/api/auth/profile', {
      token: customerAToken,
      body: { name: 'Customer Alpha', role: 'admin', isActive: false },
    });
    assert.equal(res.status, 400);

    const dbUser = await User.findById(customerA._id);
    assert.equal(dbUser.role, 'customer');
    assert.equal(dbUser.isActive, true);
  });

  test('15. Authorization — customer cannot modify product price/stock or inject cart price', async () => {
    const createProd = await api('POST', '/api/products', {
      token: customerAToken,
      body: { name: 'Rogue Item', category: categoryDoc._id.toString(), price: 1 },
    });
    assert.equal(createProd.status, 403);

    const updateProd = await api('PUT', `/api/products/${productDoc._id}`, {
      token: customerAToken,
      body: { price: 1, stock: 9999 },
    });
    assert.equal(updateProd.status, 403);

    const deleteProd = await api('DELETE', `/api/products/${productDoc._id}`, {
      token: customerAToken,
    });
    assert.equal(deleteProd.status, 403);

    // Verify DB product untouched
    const dbProduct = await Product.findById(productDoc._id);
    assert.equal(dbProduct.price, 4200);
    assert.equal(dbProduct.discountPrice, 3800);

    // Cart item cannot accept client-supplied price override
    const cartTamper = await api('POST', '/api/cart/items', {
      token: customerAToken,
      body: { productId: productDoc._id.toString(), quantity: 1, price: 1 },
    });
    assert.equal(cartTamper.status, 400);
  });

  test('16. Authorization — customer cannot mark an order paid/refunded or forge payment/total fields at checkout', async () => {
    const adminPatch = await api('PATCH', `/api/admin/orders/${customerAOrder._id}/status`, {
      token: customerAToken,
      body: { paymentStatus: 'refunded', orderStatus: 'delivered' },
    });
    assert.equal(adminPatch.status, 403);

    const forgedOrder = await api('POST', '/api/orders', {
      token: customerAToken,
      body: {
        items: [{ productId: productDoc._id.toString(), quantity: 1 }],
        shippingAddress: {
          fullName: 'Customer Alpha',
          phone: '+91 9876543210',
          line1: '42 Atelier Avenue',
          city: 'Mumbai',
          state: 'Maharashtra',
          postalCode: '400001',
        },
        paymentStatus: 'paid',
        orderStatus: 'delivered',
        totalAmount: 1,
      },
    });
    assert.equal(forgedOrder.status, 400);
  });

  test('17. Authorization — admin routes reject unauthenticated access with 401', async () => {
    for (const [method, endpoint] of [
      ['GET', '/api/admin/dashboard'],
      ['GET', '/api/admin/orders'],
      ['GET', '/api/admin/customers'],
      ['GET', '/api/admin/payments'],
      ['POST', '/api/admin/coupons'],
      ['POST', '/api/products'],
    ]) {
      const res = await api(method, endpoint, {
        body: method === 'GET' ? undefined : { name: 'Unauth' },
      });
      assert.equal(res.status, 401, `${method} ${endpoint} must return 401 unauthenticated`);
    }
  });

  test('18. Authorization — unauthorized access to private payment and custom-order records is blocked', async () => {
    // Customer B cannot read Customer A's payment record
    const paymentIdor = await api('GET', `/api/payments/${customerAPayment._id}`, {
      token: customerBToken,
    });
    assert.equal(paymentIdor.status, 403);

    const myPaymentsB = await api('GET', '/api/payments/my-payments', { token: customerBToken });
    assert.equal(myPaymentsB.status, 200);
    assert.equal(
      myPaymentsB.body.payments.some((p) => String(p._id) === String(customerAPayment._id)),
      false
    );

    // Customer B cannot read, message, or decide on Customer A's bespoke custom order
    const getCustom = await api('GET', `/api/custom-orders/${customerACustomOrder._id}`, {
      token: customerBToken,
    });
    assert.equal(getCustom.status, 403);

    const msgCustom = await api('POST', `/api/custom-orders/${customerACustomOrder._id}/messages`, {
      token: customerBToken,
      body: { text: 'Unauthorized message injection' },
    });
    assert.equal(msgCustom.status, 403);

    const decideCustom = await api('PATCH', `/api/custom-orders/${customerACustomOrder._id}/decision`, {
      token: customerBToken,
      body: { decision: 'approved' },
    });
    assert.equal(decideCustom.status, 403);
  });

  // =========================================================================
  // INPUT VALIDATION (Tests 19 - 28)
  // =========================================================================

  test('19. Input Validation — invalid MongoDB ObjectIds return clean 400 responses', async () => {
    const checks = [
      ['GET', '/api/orders/not-a-valid-objectid', customerAToken],
      ['GET', '/api/payments/not-a-valid-objectid', customerAToken],
      ['PUT', '/api/addresses/not-a-valid-objectid', customerAToken, { city: 'Pune' }],
      ['GET', '/api/admin/customers/not-a-valid-objectid', adminToken],
      ['DELETE', '/api/products/not-a-valid-objectid', adminToken],
      ['POST', '/api/cart/items', customerAToken, { productId: 'bad-id', quantity: 1 }],
    ];

    for (const [method, endpoint, token, body] of checks) {
      const res = await api(method, endpoint, { token, body });
      assert.equal(res.status, 400, `${method} ${endpoint} should return 400 on invalid ObjectId`);
    }
  });

  test('20. Input Validation — NoSQL injection payloads are rejected (400) and ReDoS regex search is safely escaped', async () => {
    const loginNoSql = await api('POST', '/api/auth/login', {
      body: { email: { $ne: null }, password: { $gt: '' } },
    });
    assert.equal(loginNoSql.status, 400);

    const queryNoSql = await api('GET', '/api/products?search[$gt]=a');
    assert.equal(queryNoSql.status, 400);

    // Evil catastrophic-backtracking regex characters must be escaped and return quickly
    const t0 = Date.now();
    const regexSearch = await api(
      'GET',
      `/api/products?search=${encodeURIComponent('((((((a+)+)+)+)+)+)!')}`
    );
    const elapsedMs = Date.now() - t0;
    assert.equal(regexSearch.status, 200);
    assert.ok(elapsedMs < 1500, `Escaped regex search should finish quickly (took ${elapsedMs}ms)`);
  });

  test('21. Input Validation — mass-assignment payloads are rejected across address, review, coupon, and custom-order routes', async () => {
    const addrMass = await api('POST', '/api/addresses', {
      token: customerAToken,
      body: {
        fullName: 'Alpha',
        phone: '+91 9876543210',
        line1: '10 Lane',
        city: 'Mumbai',
        state: 'MH',
        postalCode: '400001',
        user: customerB._id.toString(),
      },
    });
    assert.equal(addrMass.status, 400);

    const reviewMass = await api('POST', '/api/reviews', {
      token: customerAToken,
      body: {
        productId: productDoc._id.toString(),
        rating: 5,
        comment: 'Great craftsmanship',
        isApproved: true,
        isVerifiedPurchase: true,
      },
    });
    assert.equal(reviewMass.status, 400);

    const couponMass = await api('POST', '/api/admin/coupons', {
      token: adminToken,
      body: {
        code: 'MASS10',
        discountType: 'percentage',
        discountValue: 10,
        usedCount: 999,
      },
    });
    assert.equal(couponMass.status, 400);

    const customMass = await api('POST', '/api/custom-orders', {
      token: customerAToken,
      body: {
        customerName: 'Alpha',
        email: 'alpha.stage3@diora.test',
        phone: '+91 9876543210',
        category: 'Custom Designs',
        designDescription: 'Custom floral pendant with gold filigree details.',
        budgetRange: '₹5,000',
        status: 'Completed',
        quotation: { amount: 1 },
      },
    });
    assert.equal(customMass.status, 400);
  });

  test('22. Input Validation — prototype pollution payloads (__proto__, constructor.prototype) are rejected without polluting Object.prototype', async () => {
    const protoPayload = '{"email":"alpha.stage3@diora.test","password":"x","__proto__":{"stage3Polluted":"yes"}}';
    const protoRes = await rawRequest('POST', '/api/auth/login', {
      rawBody: protoPayload,
      headers: { 'Content-Type': 'application/json' },
    });
    assert.equal(protoRes.status, 400);
    assert.equal(({}).stage3Polluted, undefined);

    const ctorPayload = '{"name":"Safe","constructor":{"prototype":{"stage3Polluted":"yes"}}}';
    const ctorRes = await rawRequest('PUT', '/api/auth/profile', {
      rawBody: ctorPayload,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerAToken}`,
      },
    });
    assert.equal(ctorRes.status, 400);
    assert.equal(({}).stage3Polluted, undefined);
  });

  test('23. Input Validation — negative/invalid prices, discounts, stock, and quantities are rejected with 400', async () => {
    const negPrice = await api('POST', '/api/products', {
      token: adminToken,
      body: { name: 'Bad Price Ring', category: categoryDoc._id.toString(), price: -500, stock: 5 },
    });
    assert.equal(negPrice.status, 400);

    const badDiscount = await api('POST', '/api/products', {
      token: adminToken,
      body: {
        name: 'Bad Discount Ring',
        category: categoryDoc._id.toString(),
        price: 1000,
        discountPrice: 1200,
        stock: 5,
      },
    });
    assert.equal(badDiscount.status, 400);

    const negStock = await api('POST', '/api/products', {
      token: adminToken,
      body: { name: 'Bad Stock Ring', category: categoryDoc._id.toString(), price: 1000, stock: -3 },
    });
    assert.equal(negStock.status, 400);

    for (const badQty of [-2, 0, 1.5, 999, 'NaN']) {
      const res = await api('POST', '/api/cart/items', {
        token: customerAToken,
        body: { productId: productDoc._id.toString(), quantity: badQty },
      });
      assert.equal(res.status, 400, `Cart quantity=${badQty} should be rejected with 400`);
    }
  });

  test('24. Input Validation — negative and >100% coupon discounts are rejected with 400', async () => {
    const negCoupon = await api('POST', '/api/admin/coupons', {
      token: adminToken,
      body: { code: 'NEG50', discountType: 'fixed', discountValue: -50 },
    });
    assert.equal(negCoupon.status, 400);

    const overPct = await api('POST', '/api/admin/coupons', {
      token: adminToken,
      body: { code: 'OVER150', discountType: 'percentage', discountValue: 150 },
    });
    assert.equal(overPct.status, 400);

    const negMinOrder = await api('POST', '/api/admin/coupons', {
      token: adminToken,
      body: { code: 'NEGMIN', discountType: 'fixed', discountValue: 100, minOrderAmount: -200 },
    });
    assert.equal(negMinOrder.status, 400);
  });

  test('25. Input Validation — excessive or invalid pagination values return 400', async () => {
    for (const url of [
      '/api/products?limit=999999',
      '/api/products?page=-1',
      '/api/products?page=0',
      '/api/products?limit=abc',
    ]) {
      const res = await api('GET', url);
      assert.equal(res.status, 400, `${url} should return 400`);
    }

    const adminExcessive = await api('GET', '/api/admin/orders?limit=5000', { token: adminToken });
    assert.equal(adminExcessive.status, 400);
  });

  test('26. Input Validation — unsafe sort fields are rejected (400) while allowlisted sorts pass (200)', async () => {
    for (const unsafeSort of ['$where', 'password', '__proto__', 'createdAt;drop']) {
      const res = await api('GET', `/api/products?sort=${encodeURIComponent(unsafeSort)}`);
      assert.equal(res.status, 400, `Unsafe sort=${unsafeSort} must return 400`);
    }

    const validSort = await api('GET', '/api/products?sort=price_asc');
    assert.equal(validSort.status, 200);
  });

  test('27. Input Validation — malformed JSON bodies return 400 and unsupported Content-Type returns 415', async () => {
    const malformedJson = await rawRequest('POST', '/api/auth/login', {
      rawBody: '{"email": "broken@diora.test", ',
      headers: { 'Content-Type': 'application/json' },
    });
    assert.equal(malformedJson.status, 400);
    assert.equal(malformedJson.body.stack, undefined);

    const textPlain = await rawRequest('POST', '/api/store/contact', {
      rawBody: 'name=Attacker&message=CSRF+text+plain',
      headers: { 'Content-Type': 'text/plain' },
    });
    assert.equal(textPlain.status, 415);
  });

  test('28. Input Validation — oversized JSON request body (>1 MB) is rejected with 413', async () => {
    const hugeBody = JSON.stringify({
      name: 'Oversized Payload',
      email: 'large@diora.test',
      message: 'A'.repeat(1_200_000),
    });
    const res = await rawRequest('POST', '/api/store/contact', {
      rawBody: hugeBody,
      headers: { 'Content-Type': 'application/json' },
    });
    assert.equal(res.status, 413);
  });

  // =========================================================================
  // FILE UPLOADS (Tests 29 - 34)
  // =========================================================================

  test('29. File Uploads — spoofed .jpg containing plain text is rejected (400) with zero leftover files on disk', async () => {
    const productsDir = path.join(isolatedUploadDir, 'products');
    const beforeCount = countFilesInDir(productsDir);

    const res = await uploadFile('/api/admin/upload', {
      token: adminToken,
      filename: 'spoofed.jpg',
      contentType: 'image/jpeg',
      contentBuffer: Buffer.from('THIS IS PLAIN TEXT DISGUISED AS A JPEG IMAGE'),
    });
    assert.equal(res.status, 400);
    assert.equal(countFilesInDir(productsDir), beforeCount, 'Rejected upload must leave zero temp files');
  });

  test('30. File Uploads — HTML, SVG, and script-polyglot upload attempts are rejected (400) with zero leftover files', async () => {
    const productsDir = path.join(isolatedUploadDir, 'products');
    const beforeCount = countFilesInDir(productsDir);

    const svgRes = await uploadFile('/api/admin/upload', {
      token: adminToken,
      filename: 'vector.svg',
      contentType: 'image/svg+xml',
      contentBuffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
    });
    assert.equal(svgRes.status, 400);

    const htmlRes = await uploadFile('/api/admin/upload', {
      token: adminToken,
      filename: 'evil.html',
      contentType: 'text/html',
      contentBuffer: Buffer.from('<html><body><script>alert(1)</script></body></html>'),
    });
    assert.equal(htmlRes.status, 400);

    // JPEG magic bytes followed by embedded <script> polyglot
    const polyglotBuf = Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]),
      Buffer.from('<html><script>alert("xss")</script></html>'),
    ]);
    const polyglotRes = await uploadFile('/api/admin/upload', {
      token: adminToken,
      filename: 'polyglot.jpg',
      contentType: 'image/jpeg',
      contentBuffer: polyglotBuf,
    });
    assert.equal(polyglotRes.status, 400);

    assert.equal(countFilesInDir(productsDir), beforeCount);
  });

  test('31. File Uploads — oversized file upload (>5 MB) is rejected with 413', async () => {
    const productsDir = path.join(isolatedUploadDir, 'products');
    const beforeCount = countFilesInDir(productsDir);

    const oversizedBuffer = Buffer.concat([
      VALID_1X1_PNG_BUFFER,
      Buffer.alloc(5 * 1024 * 1024 + 256 * 1024, 0x41),
    ]);
    const res = await uploadFile('/api/admin/upload', {
      token: adminToken,
      filename: 'huge.png',
      contentType: 'image/png',
      contentBuffer: oversizedBuffer,
    });
    assert.equal(res.status, 413);
    assert.equal(countFilesInDir(productsDir), beforeCount);
  });

  test('32. File Uploads — malformed truncated PNG is rejected (400), while valid 1x1 PNG succeeds with secure random filename & headers', async () => {
    const productsDir = path.join(isolatedUploadDir, 'products');
    const beforeCount = countFilesInDir(productsDir);

    // Truncated PNG (only signature, missing IHDR dimensions)
    const truncatedPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
    const malformedRes = await uploadFile('/api/admin/upload', {
      token: adminToken,
      filename: 'broken.png',
      contentType: 'image/png',
      contentBuffer: truncatedPng,
    });
    assert.equal(malformedRes.status, 400);
    assert.equal(countFilesInDir(productsDir), beforeCount);

    // Authentic 1x1 PNG succeeds
    const validRes = await uploadFile('/api/admin/upload', {
      token: adminToken,
      filename: 'genuine-ring.png',
      contentType: 'image/png',
      contentBuffer: VALID_1X1_PNG_BUFFER,
    });
    assert.equal(validRes.status, 201);
    const uploadedUrl = validRes.body.image?.url || '';
    assert.match(uploadedUrl, /^\/uploads\/products\/\d+-[a-f0-9]{32}\.png$/);
    assert.equal(uploadedUrl.includes(isolatedUploadDir), false, 'Local filesystem path must never leak');
    assert.equal(uploadedUrl.includes('genuine-ring'), false, 'Original client filename must not be used');

    // Verify served /uploads asset includes strict non-executable security headers
    const fetchUploaded = await rawRequest('GET', uploadedUrl);
    assert.equal(fetchUploaded.status, 200);
    assert.equal(fetchUploaded.headers['x-content-type-options'], 'nosniff');
    assert.match(String(fetchUploaded.headers['content-security-policy'] || ''), /default-src 'none'; sandbox/i);
    assert.equal(fetchUploaded.headers['x-download-options'], 'noopen');
  });

  test('33. File Uploads — unauthorized upload attempts (unauthenticated & customer role) are rejected (401 / 403)', async () => {
    const unauth = await uploadFile('/api/admin/upload', {
      filename: 'valid.png',
      contentType: 'image/png',
      contentBuffer: VALID_1X1_PNG_BUFFER,
    });
    assert.equal(unauth.status, 401);

    const customerUpload = await uploadFile('/api/admin/upload', {
      token: customerAToken,
      filename: 'valid.png',
      contentType: 'image/png',
      contentBuffer: VALID_1X1_PNG_BUFFER,
    });
    assert.equal(customerUpload.status, 403);

    const customerProdUpload = await uploadFile('/api/products', {
      token: customerAToken,
      fieldName: 'imageFiles',
      filename: 'valid.png',
      contentType: 'image/png',
      contentBuffer: VALID_1X1_PNG_BUFFER,
    });
    assert.equal(customerProdUpload.status, 403);
  });

  test('34. File Uploads — path traversal and executable double-extension filenames are rejected (400)', async () => {
    for (const badName of ['../../evil.jpg', '..\\outside.png', 'shell.php.jpg', 'payload.svg.png']) {
      const res = await uploadFile('/api/admin/upload', {
        token: adminToken,
        filename: badName,
        contentType: 'image/png',
        contentBuffer: VALID_1X1_PNG_BUFFER,
      });
      assert.equal(res.status, 400, `Filename "${badName}" must be rejected with 400`);
    }
    assert.equal(fs.existsSync(path.resolve(isolatedUploadDir, 'evil.jpg')), false);

    // Also confirm static /uploads rejects encoded directory traversal
    const traversalGet = await rawRequest('GET', '/uploads/%2e%2e/%2e%2e/server.js');
    assert.ok([400, 403, 404].includes(traversalGet.status));
  });

  // =========================================================================
  // API PROTECTION & PRIVACY (Tests 35 - 40)
  // =========================================================================

  test('35. API Protection — public form rate-limit enforcement triggers 429 with RateLimit headers', async () => {
    const spamIp = '198.51.100.35';
    for (let i = 0; i < 20; i += 1) {
      const r = await api('POST', '/api/store/contact', {
        headers: { 'X-Forwarded-For': spamIp },
        body: {
          name: 'Visitor',
          email: `visitor${i}@diora.test`,
          subject: 'Inquiry',
          message: 'Asking about bespoke necklace sizing.',
        },
      });
      assert.equal(r.status, 201, `Contact submission ${i + 1} should succeed`);
      assert.ok(r.headers.ratelimit, 'Standard draft-7 RateLimit header should be present');
    }

    const blocked = await api('POST', '/api/store/contact', {
      headers: { 'X-Forwarded-For': spamIp },
      body: {
        name: 'Visitor',
        email: 'visitor21@diora.test',
        subject: 'Inquiry',
        message: '21st submission should be rate limited.',
      },
    });
    assert.equal(blocked.status, 429);
  });

  test('36. API Protection — disallowed CORS origin is rejected while allowlisted origin is accepted', async () => {
    const disallowed = await api('GET', '/api/products', {
      headers: { Origin: 'https://evil-attacker.example' },
    });
    assert.equal(disallowed.headers['access-control-allow-origin'], undefined);

    const disallowedPreflight = await rawRequest('OPTIONS', '/api/auth/login', {
      headers: {
        Origin: 'https://evil-attacker.example',
        'Access-Control-Request-Method': 'POST',
      },
    });
    assert.equal(disallowedPreflight.headers['access-control-allow-origin'], undefined);

    const allowed = await api('GET', '/api/products', {
      headers: { Origin: 'http://localhost:5173' },
    });
    assert.equal(allowed.headers['access-control-allow-origin'], 'http://localhost:5173');
    assert.equal(allowed.headers['access-control-allow-credentials'], 'true');
  });

  test('37. API Protection — wildcard (*) and null CORS origins are never permitted with credentials', async () => {
    const prevClientUrl = process.env.CLIENT_URL;
    try {
      process.env.CLIENT_URL = '*,null,http://localhost:5173';
      const origins = getAllowedOrigins();
      assert.equal(origins.includes('*'), false);
      assert.equal(origins.includes('null'), false);

      const starRes = await api('GET', '/api/products', {
        headers: { Origin: '*' },
      });
      assert.equal(starRes.headers['access-control-allow-origin'], undefined);

      const nullRes = await api('GET', '/api/products', {
        headers: { Origin: 'null' },
      });
      assert.equal(nullRes.headers['access-control-allow-origin'], undefined);
    } finally {
      process.env.CLIENT_URL = prevClientUrl;
    }
  });

  test('38. API Protection — private endpoints set strict no-store cache-control headers', async () => {
    const privateChecks = [
      ['/api/auth/me', customerAToken],
      ['/api/orders/my-orders', customerAToken],
      ['/api/payments/my-payments', customerAToken],
      ['/api/addresses', customerAToken],
      ['/api/admin/dashboard', adminToken],
    ];

    for (const [endpoint, token] of privateChecks) {
      const res = await api('GET', endpoint, { token });
      assert.equal(res.status, 200);
      const cc = String(res.headers['cache-control'] || '');
      assert.match(cc, /no-store/i, `${endpoint} must set Cache-Control: no-store`);
      assert.match(cc, /private/i, `${endpoint} must set Cache-Control: private`);
      assert.equal(res.headers.pragma, 'no-cache');
    }
  });

  test('39. API Protection — safe production error responses omit stack traces, DB URIs, secrets, and query strings', async () => {
    // 1. 404 must not echo sensitive query string parameters
    const notFoundRes = await api('GET', '/api/does-not-exist?token=super_secret_query_token_999');
    assert.equal(notFoundRes.status, 404);
    assert.equal(notFoundRes.rawText.includes('super_secret_query_token_999'), false);
    assert.equal(notFoundRes.body.stack, undefined);

    // 2. Non-operational 500 error in NODE_ENV=production returns generic safe message without stack/URI/secrets
    const prevNodeEnv = process.env.NODE_ENV;
    const origConsoleError = console.error;
    const capturedLogs = [];
    console.error = (...args) => capturedLogs.push(args.join(' '));

    try {
      process.env.NODE_ENV = 'production';
      let capturedStatus = null;
      let capturedJson = null;
      const mockRes = {
        status(code) {
          capturedStatus = code;
          return this;
        },
        json(payload) {
          capturedJson = payload;
          return this;
        },
      };

      const simulatedFatal = new Error(
        'Fatal driver fault on mongodb+srv://admin:TopSecretPass@cluster.mongodb.net/diora with secret=JWT_SECRET_LEAK'
      );
      errorHandler(simulatedFatal, {}, mockRes, () => {});

      assert.equal(capturedStatus, 500);
      assert.equal(capturedJson.success, false);
      assert.equal(capturedJson.message, 'An unexpected server error occurred. Please try again shortly.');
      assert.equal(capturedJson.stack, undefined);
      assert.equal(JSON.stringify(capturedJson).includes('TopSecretPass'), false);
      assert.equal(JSON.stringify(capturedJson).includes('mongodb+srv'), false);

      // Even server-side error logs must redact DB URIs and secrets
      const logOutput = capturedLogs.join('\n');
      assert.equal(logOutput.includes('TopSecretPass'), false);
      assert.equal(logOutput.includes('JWT_SECRET_LEAK'), false);
      assert.match(logOutput, /mongodb:\/\/<redacted>/);
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
      console.error = origConsoleError;
    }
  });

  test('40. API Protection & Privacy — security headers, no secret/token leakage, log redaction, and email HTML escaping', async () => {
    const prodRes = await api('GET', '/api/products');
    assert.equal(prodRes.status, 200);
    assert.equal(prodRes.headers['x-powered-by'], undefined, 'X-Powered-By header must be disabled');
    assert.equal(prodRes.headers['x-frame-options'], 'DENY');
    assert.equal(prodRes.headers['x-content-type-options'], 'nosniff');
    assert.equal(prodRes.headers['referrer-policy'], 'strict-origin-when-cross-origin');

    // Public products do not expose internal Mongoose __v
    for (const p of prodRes.body.products || []) {
      assert.equal(p.__v, undefined);
    }

    // Health endpoint never leaks secrets or connection strings
    const healthRes = await api('GET', '/api/health');
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.rawText.includes(process.env.JWT_SECRET), false);
    assert.equal(healthRes.rawText.includes('mongodb://'), false);

    // Log redactor strips sensitive tokens/credentials
    const redacted = redactSensitiveLogText(
      'Failed Bearer eyJhbGciOiJIUzI1NiJ9.abc.def mongodb+srv://u:p@host/db password=MySecret123'
    );
    assert.equal(redacted.includes('eyJhbGci'), false);
    assert.equal(redacted.includes('MySecret123'), false);
    assert.equal(redacted.includes('u:p@host'), false);

    // Email HTML escaper neutralizes XSS injection payloads
    const escaped = escapeHtml('<script>alert("xss")</script>&\'test\'');
    assert.equal(escaped.includes('<script>'), false);
    assert.equal(escaped, '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;&amp;&#39;test&#39;');
  });
});

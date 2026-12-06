# DIORA — Remediation Stage 3: Application Security, Authentication, Authorization & API Protection

**Project:** DIORA – Handmade Jewellery & Accessories E-Commerce Platform  
**Repository:** `https://github.com/stephen226334/Diora-website` (Branch: `main`)  
**Reference Documents:** [PRODUCTION-READINESS-AUDIT.md](file:///c:/Steve%20Projects/Diora%20Website/docs/PRODUCTION-READINESS-AUDIT.md), [REMEDIATION-STAGE-1.md](file:///c:/Steve%20Projects/Diora%20Website/docs/REMEDIATION-STAGE-1.md), [REMEDIATION-STAGE-2.md](file:///c:/Steve%20Projects/Diora%20Website/docs/REMEDIATION-STAGE-2.md)  
**Date:** 2026-12-06  
**Status:** **Stage 3 Security Remediation Complete & Verified (`40/40` Security Tests Passing, `11/11` Stage 2 Regressions Passing, `16/16` Stage 1 Regressions Passing, Client Build `PASS`, `0` Production Dependency Vulnerabilities)**  
**Commit / Deploy Status:** **Not committed, not pushed, not merged, not deployed** (per Deployment Policy & Stage 3 rules). Zero production database records were touched; no live payment gateway was integrated in this stage; no deleted Vercel projects were recreated.

---

## 1. Initial Security Findings

Baseline source-code inspection and Phase 3 security testing in [PRODUCTION-READINESS-AUDIT.md](file:///c:/Steve%20Projects/Diora%20Website/docs/PRODUCTION-READINESS-AUDIT.md) confirmed the following application-layer security vulnerabilities entering Stage 3:

| ID | Finding | Baseline Severity | Baseline Status |
|---|---|---|---|
| **SEC-01** | Stateless JWT had no server-side revocation (`Bearer` tokens remained valid `200 OK` after `POST /api/auth/logout`, password change, and password reset); JWTs were also persisted in browser `localStorage` (`diora_token`), exposing sessions to any future XSS. | High | `PARTIAL` |
| **SEC-02** | Auth cookie defaulted to `SameSite=None` in production with hardcoded `7d` `maxAge` decoupled from `JWT_EXPIRE`, and lacked double-submit CSRF cookie pairing. | High | `PARTIAL` |
| **SEC-03** | Zero CSRF protection on state-changing routes accepting ambient `diora_token` cookies (`POST`/`PUT`/`PATCH`/`DELETE`), including multipart forms and checkout/admin mutations. | High | `NOT IMPLEMENTED` |
| **SEC-04** | Outbound HTML email templates (`emailService.js`) interpolated raw unescaped user strings (`user.name`, `customerName`, item names) directly into HTML, enabling HTML/phishing link injection in DIORA-branded emails. | High | `PARTIAL` |
| **SEC-05** | `GET /api/products` passed unescaped user inputs (`category`, `tag`) into `new RegExp(...)` (invalid-regex errors / ReDoS risk); `mongoSanitizeMiddleware` silently stripped `$`/`.`/`__proto__` keys instead of explicitly rejecting malicious payloads with `400`. | High | `PARTIAL` |
| **SEC-06** | Rate limiting had only two coarse rules (`800/15m` global, `50/15m` auth), no dedicated limiters on guest forms (`/custom-orders`, `/store/contact`, `/store/newsletter`), search, coupons, checkout, uploads, or admin routes, and used `MemoryStore` without a distributed store hook or serverless warning. | High | `PARTIAL` |
| **SEC-08** | Upload validation trusted only client-spoofable `file.mimetype`; a plain-text file renamed `.jpg` with `image/jpeg` MIME was accepted (`201 Created`) and saved to disk; no binary magic-byte checks, dimension/pixel bounds, script/HTML polyglot rejection, double-extension rejection, or non-executable `/uploads` serving headers existed. | High | `FAIL` |
| **SEC-09 / SEC-10** | Public storefront footer (`Footer.jsx`) linked directly to `/admin/login` ("Atelier Admin Portal"); password complexity required only `>= 8` characters with no character classes; unknown-email login returned early without dummy bcrypt work (timing side-channel); JWT verification did not pin `algorithms: ['HS256']`, `issuer`, or `audience`. | Medium | `PARTIAL` |
| **SEC-12** | `client/package.json` used `react-router-dom@6.28.1` carrying `2` production npm audit vulnerabilities (`1 High`, `1 Moderate`: `GHSA-wrjc-x8rr-h8h6`, `GHSA-7m2v-44vx-v55w`, `GHSA-337j-9hxr-rhxg`, `GHSA-x8j4-g9rr-8j87`). | High | `PARTIAL` |
| **INPUT / PRIVACY** | Multiple controllers lacked strict body field allowlists (mass-assignment rejection), strict ObjectId validation on route/body IDs, strict numeric/pagination/sort validation, `Content-Type` enforcement (`415`), private `Cache-Control: no-store` headers, and secret redaction on error/404 logs. | High | `PARTIAL` |

---

## 2. Root Cause of Each Confirmed Vulnerability

1. **Unrevocable Sessions & `localStorage` Token Storage (`SEC-01`):** `authMiddleware.js` validated only the JWT signature and user existence without checking a revocation store (`jti`) or per-user session epoch (`tokenVersion`). `AuthContext.jsx`, `ResetPasswordPage.jsx`, and `api.js` stored the raw bearer JWT in `localStorage` and re-attached it on every request, keeping tokens accessible to JS and valid after logout/reset.
2. **Missing CSRF Protection & `SameSite=None` Default (`SEC-02`, `SEC-03`):** `sendAuthResponse` forced `sameSite: 'none'` in production while `protect` accepted `req.cookies.diora_token` on mutating endpoints without verifying a double-submit CSRF token or `Origin` allowlist.
3. **Upload Spoofing & Path/Polyglot Risk (`SEC-08`):** `uploadMiddleware.js` inspected only the client-controlled `Content-Type` header (`file.mimetype`), used Multer's default `preservePath: false` (silently stripping traversal prefixes instead of rejecting), performed zero binary signature or image-dimension inspection, and served `/uploads` without `Content-Security-Policy: default-src 'none'; sandbox` or `X-Content-Type-Options: nosniff`.
4. **Unescaped Regex & Silent Sanitization (`SEC-05`):** `productController.js` built `new RegExp('^' + category + '$', 'i')` and `new RegExp('^' + tag + '$', 'i')` directly from query strings. `sanitizeMiddleware.js` mutated payloads silently instead of rejecting `$`/prototype-pollution payloads with `400`.
5. **Email HTML Injection (`SEC-04`):** `emailService.js` interpolated untrusted strings directly into HTML template literals without entity escaping and logged recipient email addresses in console previews.
6. **Coarse Rate Limiting & Missing Distributed Store Hook (`SEC-06`):** All public forms, search, checkout, coupon, upload, and admin endpoints shared only the `800/15m` global limiter, and `50/15m` allowed excessive login/reset guesses.
7. **Incomplete Controller Allowlists & Validation (`INPUT / PRIVACY`):** Controllers destructured expected fields without rejecting unexpected fields (`role`, `isActive`, `usedCount`, `totalAmount`, `paymentStatus`, `isApproved`), accepted loose numeric strings/oversized pagination/unvalidated sort keys, omitted `no-store` cache headers on private APIs, and allowed `text/plain` POST bodies up to `2mb`.
8. **Vulnerable Client Router Dependency (`SEC-12`):** `client/package.json` pinned `react-router-dom@^6.28.1` (`react-router` `6.x`), which had unresolved open-redirect and `matchPath` ReDoS advisories fixed in `react-router-dom@7.18.7`.

---

## 3. Files Changed

### Newly Created Files (6)
1. [`server/models/RevokedToken.js`](file:///c:/Steve%20Projects/Diora%20Website/server/models/RevokedToken.js) — Persistent JWT `jti` revocation model with MongoDB TTL index (`expireAfterSeconds: 0`) for automatic cleanup after token expiry.
2. [`server/middleware/csrfMiddleware.js`](file:///c:/Steve%20Projects/Diora%20Website/server/middleware/csrfMiddleware.js) — Double-submit `diora_csrf` cookie + `X-CSRF-Token` constant-time validation (`crypto.timingSafeEqual`) and `Origin` verification for cookie-authenticated mutating requests, plus configurable `COOKIE_SAME_SITE`.
3. [`server/middleware/rateLimitMiddleware.js`](file:///c:/Steve%20Projects/Diora%20Website/server/middleware/rateLimitMiddleware.js) — Granular per-endpoint rate limiters (`globalApiLimiter`, `loginLimiter`, `registerLimiter`, `passwordResetLimiter`, `publicFormLimiter`, `searchLimiter`, `couponLimiter`, `checkoutLimiter`, `uploadLimiter`, `adminLimiter`), env-tunable thresholds, distributed Redis/Upstash store registration hook (`setRateLimitStoreFactory`), and explicit serverless `MemoryStore` warning.
4. [`server/utils/validation.js`](file:///c:/Steve%20Projects/Diora%20Website/server/utils/validation.js) — Centralized input-security utilities (`escapeRegex`, `escapeHtml`, `assertAllowedBodyFields`, `assertValidObjectId`, `validateObjectIdParams`, `normalizeAndValidateEmail`, `normalizeOptionalPhone`, `assertRequiredPhone`, `assertStrongPassword`, `parseStrictPositiveInt`, `parseStrictNumber`, `parsePaginationParams`, `assertSafeImageUrl`).
5. [`server/utils/imageValidator.js`](file:///c:/Steve%20Projects/Diora%20Website/server/utils/imageValidator.js) — Zero-dependency binary image inspector validating authentic JPEG/PNG/WEBP magic bytes, parsing actual image header dimensions (`<= 8000x8000`, `<= 40 MP`), and rejecting executables (PE/ELF) and embedded HTML/SVG/`<script>`/`<?php` polyglots.
6. [`server/tests/stage3-security.test.mjs`](file:///c:/Steve%20Projects/Diora%20Website/server/tests/stage3-security.test.mjs) — Dedicated 40-test automated security verification suite covering Authentication, Authorization (RBAC & IDOR), Input Validation, File Uploads, and API Protection against an isolated ephemeral MongoDB 8.0 replica set.

### Modified Backend Files (29)
- **App, Config & Entry:**
  - [`server/app.js`](file:///c:/Steve%20Projects/Diora%20Website/server/app.js) — Disabled `x-powered-by`, hardened Helmet (`frameguard: deny`, `referrerPolicy`), rejected `*`/`null` CORS origins, added `X-CSRF-Token` CORS header, stripped query strings from `morgan` logs, added `415` unsupported Content-Type guard, lowered JSON/urlencoded limit to `1mb`, hardened `/uploads` static headers (`nosniff`, `CSP: default-src 'none'; sandbox`, `noopen`, `dotfiles: 'deny'`), mounted `csrfProtectionMiddleware`, and enforced `Cache-Control: no-store, no-cache, must-revalidate, private` on all private route groups.
  - [`server/config/env.js`](file:///c:/Steve%20Projects/Diora%20Website/server/config/env.js) — Excluded `null` alongside `*` from `getAllowedOrigins()`.
  - [`server/.env.example`](file:///c:/Steve%20Projects/Diora%20Website/server/.env.example) — Documented `COOKIE_SAME_SITE`, `UPSTASH_REDIS_REST_URL`, `REDIS_URL`, and `UPLOAD_DIR` (zero secrets).
  - [`server/package.json`](file:///c:/Steve%20Projects/Diora%20Website/server/package.json) — Added `"test:stage3": "node --test tests/stage3-security.test.mjs"`.
  - [`server/seeders/seedProduction.js`](file:///c:/Steve%20Projects/Diora%20Website/server/seeders/seedProduction.js) — Registered `RevokedToken.createIndexes()`.
- **Models & Services:**
  - [`server/models/User.js`](file:///c:/Steve%20Projects/Diora%20Website/server/models/User.js) — Added `tokenVersion` (`default: 0`) and `toJSON` transform stripping `password`, `resetPasswordToken`, `resetPasswordExpire`, `tokenVersion`, and `__v`.
  - [`server/services/emailService.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/emailService.js) — Escaped all interpolated user/order/product fields via `escapeHtml()` and removed recipient email PII from preview console logs.
  - [`server/services/pricingService.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/pricingService.js) — Enforced strict ObjectId validation on `productId`, max line-item cap (`50`), and strict integer quantity bounds (`1..20`).
- **Middleware:**
  - [`server/middleware/authMiddleware.js`](file:///c:/Steve%20Projects/Diora%20Website/server/middleware/authMiddleware.js) — Pinned `HS256` algorithm, `iss: 'diora-api'`, `aud: 'diora-client'`, random `jti`, and `tv` (`tokenVersion`); rejected disallowed algorithms before signature verification; checked `RevokedToken` and `tokenVersion` in both `protect` and `optionalAuth`.
  - [`server/middleware/sanitizeMiddleware.js`](file:///c:/Steve%20Projects/Diora%20Website/server/middleware/sanitizeMiddleware.js) — Explicitly rejected (`400`) prototype-pollution keys (`__proto__`, `constructor`, `prototype`) and MongoDB operator keys (`$`, `.`, `\0`) across `body`, `query`, and `params`.
  - [`server/middleware/uploadMiddleware.js`](file:///c:/Steve%20Projects/Diora%20Website/server/middleware/uploadMiddleware.js) — Added `preservePath: true` + `assertSafeOriginalName` (blocking traversal, null bytes, bad extensions, and dangerous double extensions like `.php.jpg`/`.svg.png`), 16-byte cryptographic filenames, `UPLOAD_DIR` support, `validateUploadedImagesMiddleware` (binary magic-byte + dimension + polyglot checks), and immediate `cleanupUploadedFiles()` on any failure.
  - [`server/middleware/errorMiddleware.js`](file:///c:/Steve%20Projects/Diora%20Website/server/middleware/errorMiddleware.js) — Added clean `400` on malformed JSON, `413` on oversized JSON & Multer `LIMIT_FILE_SIZE`, stripped query strings from `404` responses, exported `redactSensitiveLogText` (redacting MongoDB URIs, Bearer tokens, passwords/secrets), and suppressed stack traces and raw non-operational `500` details in production.
- **Controllers (11):**
  - [`server/controllers/authController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/authController.js)
  - [`server/controllers/adminController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/adminController.js)
  - [`server/controllers/productController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/productController.js)
  - [`server/controllers/categoryController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/categoryController.js)
  - [`server/controllers/addressController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/addressController.js)
  - [`server/controllers/cartController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/cartController.js)
  - [`server/controllers/wishlistController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/wishlistController.js)
  - [`server/controllers/reviewController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/reviewController.js)
  - [`server/controllers/customOrderController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/customOrderController.js)
  - [`server/controllers/storeController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/storeController.js)
  - [`server/controllers/paymentAndOrderController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/paymentAndOrderController.js)
- **Routes (8):**
  - [`server/routes/authRoutes.js`](file:///c:/Steve%20Projects/Diora%20Website/server/routes/authRoutes.js), [`server/routes/adminRoutes.js`](file:///c:/Steve%20Projects/Diora%20Website/server/routes/adminRoutes.js), [`server/routes/productRoutes.js`](file:///c:/Steve%20Projects/Diora%20Website/server/routes/productRoutes.js), [`server/routes/customOrderRoutes.js`](file:///c:/Steve%20Projects/Diora%20Website/server/routes/customOrderRoutes.js), [`server/routes/cartRoutes.js`](file:///c:/Steve%20Projects/Diora%20Website/server/routes/cartRoutes.js), [`server/routes/orderRoutes.js`](file:///c:/Steve%20Projects/Diora%20Website/server/routes/orderRoutes.js), [`server/routes/paymentRoutes.js`](file:///c:/Steve%20Projects/Diora%20Website/server/routes/paymentRoutes.js), [`server/routes/storeRoutes.js`](file:///c:/Steve%20Projects/Diora%20Website/server/routes/storeRoutes.js).
- **Test Harness Compatibility (1):**
  - [`server/tests/stage2-integrity.test.mjs`](file:///c:/Steve%20Projects/Diora%20Website/server/tests/stage2-integrity.test.mjs) — Configured `RATE_LIMIT_CHECKOUT_MAX=200` strictly inside the high-concurrency Stage 2 stress test environment (preserving the strict `30/15m` production default).

### Modified Frontend & Documentation Files (8)
1. [`client/src/services/api.js`](file:///c:/Steve%20Projects/Diora%20Website/client/src/services/api.js) — Removed `localStorage` JWT authorization attachment; added automatic `X-CSRF-Token` header attachment from `diora_csrf` cookie (with in-memory fallback) for all mutating requests using `withCredentials: true`.
2. [`client/src/context/AuthContext.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/context/AuthContext.jsx) — Removed all `localStorage.setItem('diora_token', ...)` writes, purged any legacy `diora_token` entry on mount/logout, and synced in-memory CSRF token from auth responses.
3. [`client/src/pages/customer/ResetPasswordPage.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/pages/customer/ResetPasswordPage.jsx) — Removed `localStorage.setItem('diora_token', ...)`, using the `HttpOnly` cookie session established by `/api/auth/reset-password` + `refreshUser()`.
4. [`client/src/pages/customer/LoginPage.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/pages/customer/LoginPage.jsx) — Hardened post-login `redirect` sanitization to also block control characters (`\u0000-\u001f`, `\u007f`) alongside `//` and `/\`.
5. [`client/src/components/common/Footer.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/components/common/Footer.jsx) — Removed public `/admin/login` ("Atelier Admin Portal") link from storefront footer.
6. [`client/package.json`](file:///c:/Steve%20Projects/Diora%20Website/client/package.json) & [`client/package-lock.json`](file:///c:/Steve%20Projects/Diora%20Website/client/package-lock.json) — Upgraded `react-router-dom` from `^6.28.1` to `^7.18.7`, resolving all production npm audit advisories (`0 vulnerabilities`).
7. [`docs/REMEDIATION-STAGE-3.md`](file:///c:/Steve%20Projects/Diora%20Website/docs/REMEDIATION-STAGE-3.md) — This Stage 3 remediation report.
8. [`docs/PRODUCTION-READINESS-AUDIT.md`](file:///c:/Steve%20Projects/Diora%20Website/docs/PRODUCTION-READINESS-AUDIT.md) — Updated verified Stage 3 security findings and scorecard honestly.

---

## 4. Security Controls Implemented

- **Cryptographic Session Integrity & Revocation:** Strict `HS256` JWT pinning (`iss`, `aud`, `jti`, `tv`), persistent MongoDB TTL revocation (`RevokedToken`), global per-user `tokenVersion` revocation on password reset/change/account suspension, and removal of `localStorage` JWT storage on the frontend.
- **Anti-CSRF & Cookie Defense:** `HttpOnly` `diora_token` cookie (`SameSite=Lax` default, `Secure` in production or `SameSite=None`, `maxAge` dynamically synced to `JWT_EXPIRE`) paired with double-submit `diora_csrf` + constant-time `X-CSRF-Token` validation and `Origin` allowlist checks.
- **Server-Side RBAC & Ownership Isolation (BOLA/IDOR):** Preserved strict two-role model (`customer`, `admin`), enforced `protect` + `authorize('admin')` on all admin/catalog-write endpoints, and verified owner-scoped queries/checks on orders, payments, addresses, carts, wishlists, reviews, and custom orders.
- **Zero-Trust Input Validation & Anti-Injection:** Explicit body field allowlists across every controller, `400` rejection of NoSQL operators (`$`, `.`) and prototype pollution (`__proto__`, `constructor`, `prototype`), escaped regex searches (`escapeRegex`), strict ObjectId/orderNumber/transactionId validation, strict numeric/pagination/sort allowlists, and `escapeHtml` in all email templates.
- **Binary File Upload Verification & Safe Serving:** `preservePath: true` traversal rejection, dangerous double-extension blocking, 16-byte cryptographic filenames, binary magic-byte + header dimension/pixel-limit + HTML/SVG/script/executable polyglot validation, automatic temp-file cleanup on any error, and non-executable `/uploads` serving headers (`nosniff`, `CSP: default-src 'none'; sandbox`, `noopen`, `dotfiles: 'deny'`).
- **API Abuse, Privacy & Error Hardening:** 10 endpoint-specific rate limiters + distributed store hook, strict CORS disallowing `*` and `null`, `415` unsupported Content-Type guard, `1mb` JSON limit (`413`), `no-store, private` cache headers on private APIs, disabled `X-Powered-By`, query-string stripping in `morgan` and `404` responses, secret redaction in error logs, and generic production `500` responses without stack traces.

---

## 5. Authentication and Authorization Changes

1. **JWT Hardening (`server/middleware/authMiddleware.js`):**
   - `generateToken(user)` always signs with `algorithm: 'HS256'`, `issuer: 'diora-api'`, `audience: 'diora-client'`, unique `jwtid: crypto.randomUUID()`, and `tv: Number(user.tokenVersion || 0)`.
   - `verifyTokenStrict(token)` parses the unverified header first and rejects any token whose `alg !== 'HS256'` (blocking `alg: none`, `HS512`, `RS256` algorithm confusion) before invoking `jwt.verify(..., { algorithms: ['HS256'], issuer, audience })`.
   - Both `protect` and `optionalAuth` reject tokens whose `jti` exists in `RevokedToken` or whose `tv !== user.tokenVersion` or where `user.isActive !== true`.
2. **Lifecycle & Anti-Enumeration (`server/controllers/authController.js`):**
   - Enforced strong password policy (`8..128` chars, at least 1 uppercase, 1 lowercase, 1 digit, 1 special character) on registration, password update, and password reset.
   - Added constant-work dummy bcrypt comparison (`DUMMY_BCRYPT_HASH`) when logging in with an unknown email so response timing and error text (`Invalid email or password.`) do not enumerate accounts.
   - `POST /api/auth/logout` persists the caller's JWT `jti` in `RevokedToken` and clears both `diora_token` and `diora_csrf` cookies.
   - `PUT /api/auth/password` and `POST /api/auth/reset-password` increment `user.tokenVersion` (immediately revoking every prior JWT across all devices), clear single-use reset tokens, and restrict `devResetUrl` strictly to `NODE_ENV=development` without SMTP.
   - `PATCH /api/admin/customers/:id/status` also increments `tokenVersion` when suspending an account.
3. **Browser Session Storage & CSRF (`client/src/context/AuthContext.jsx`, `client/src/services/api.js`, `server/middleware/csrfMiddleware.js`):**
   - Removed all `localStorage` writes of `diora_token`; browsers authenticate strictly via `HttpOnly` cookies (`withCredentials: true`) + automatic `X-CSRF-Token` double-submit header on `POST`/`PUT`/`PATCH`/`DELETE`.
   - `Authorization: Bearer` remains supported for programmatic/API/test clients without being exposed to browser `localStorage`.
4. **RBAC & IDOR Protection:**
   - Verified role allowlisting (`customer` / `admin` only); registration and profile updates strictly reject `role`, `isActive`, `tokenVersion`, etc. (`400`).
   - Verified owner-scoped access on `Order`, `Payment`, `Address`, `CustomOrder` (including checking ownership in `respondToQuotation` before validating decision enum to avoid leaking order state), `Cart`, and `Wishlist`.
   - Removed public `/admin/login` link from storefront `Footer.jsx`.

---

## 6. Input-Validation Changes

- **NoSQL & Prototype Pollution (`server/middleware/sanitizeMiddleware.js`):** Scans `req.body`, `req.query`, and `req.params` (depth-bounded at 12) and immediately rejects (`400`) any key in `['__proto__', 'constructor', 'prototype']`, starting with `$`, or containing `.` or `\0`, followed by defensive recursive sanitization.
- **Regex & HTML Safety (`server/utils/validation.js`):** Added `escapeRegex(str, maxLen)` (applied to `category`, `tag`, and `search` in `productController.js`, customer search in `adminController.js`, etc.) and `escapeHtml(str)` (applied to every dynamic value in `emailService.js`).
- **Strict Body Field Allowlists:** Applied `assertAllowedBodyFields()` across auth, profile, password, address, cart, wishlist, review, custom order, store contact/newsletter, checkout, order cancellation, product, category, coupon, and admin settings controllers — rejecting mass-assignment payloads with `400`.
- **ObjectIds, Numbers, Pagination & Sorting:**
  - Validated all route/body ObjectIds with `assertValidObjectId()` (returning `400` instead of leaking Mongoose casts or querying bogus strings); validated `orderNumber` (`DIORA-YYYY-...`) and `transactionId` (`(DEMO-)TXN-...`) formats in `getOrderById` / `getPaymentById`.
  - Validated product `price >= 1`, `discountPrice < price`, `stock >= 0`, safe `http:`/`https:`/`/uploads/` image URLs (`assertSafeImageUrl`), coupon `discountValue` (`1..100` for percentage, `1..1,000,000` for fixed), non-negative `minOrderAmount`, cart/checkout integer quantities (`1..20`), pagination bounds (`page >= 1`, `1 <= limit <= 100`), and strict allowlisted sort keys (`newest`, `price_asc`, `price_desc`, `popular`, `rating`).
- **Body Parsing & Content-Type (`server/app.js`, `server/middleware/errorMiddleware.js`):** Rejected non-empty mutating requests with unsupported `Content-Type` (`415`), lowered JSON/urlencoded cap to `1mb` (`413`), and returned clean `400` on malformed JSON bodies.

---

## 7. File-Upload Security Changes

- **Path Traversal & Double-Extension Blocking (`server/middleware/uploadMiddleware.js`):** Enabled `preservePath: true` on Multer so client-sent traversal paths (`../../evil.jpg`, `..\outside.png`) reach `fileFilter` intact and are explicitly rejected with `400` instead of silently stripped. Rejected null bytes, non-allowlisted extensions, and dangerous double extensions (`.php.jpg`, `.html.png`, `.svg.png`, `.js.jpg`, etc.).
- **Binary Magic-Byte, Dimension & Polyglot Inspection (`server/utils/imageValidator.js`):** Post-Multer `validateUploadedImagesMiddleware` reads the uploaded buffer/file and verifies:
  1. Authentic binary magic bytes: JPEG (`FF D8 FF`), PNG (`89 50 4E 47 0D 0A 1A 0A`), or WEBP (`RIFF....WEBP`).
  2. Valid parsed image header dimensions (`width >= 1 && height >= 1`, `<= 8000x8000`, `<= 40 MP` anti-decompression-bomb bound).
  3. Absence of PE (`MZ`) / ELF (`\x7fELF`) executable headers and embedded `<svg`, `<script`, `<html`, `<!doctype html`, `<?php`, `javascript:` polyglot markers.
- **Cryptographic Filenames, Cleanup & Safe Serving:**
  - Generated unpredictable filenames (`<timestamp>-<32-hex>.<ext>`), ignoring client filenames completely and never exposing local filesystem paths in API responses.
  - Added `cleanupUploadedFiles()` in `validateUploadedImagesMiddleware` and controller `catch` blocks so rejected or failed requests leave **zero** leftover files on disk.
  - Hardened static `/uploads` serving with `dotfiles: 'deny'`, `index: false`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`, and `X-Download-Options: noopen`.
  - Supported `UPLOAD_DIR` environment override to place local uploads outside executable source directories when running on traditional servers/containers.

---

## 8. API Protection Changes

- **Per-Endpoint Rate Limiters (`server/middleware/rateLimitMiddleware.js`):**
  - `globalApiLimiter` (`800/15m`), `loginLimiter` (`15/15m`), `registerLimiter` (`10/15m`), `passwordResetLimiter` (`8/15m`), `publicFormLimiter` (`20/15m` on `/store/contact`, `/store/newsletter`, `/custom-orders`), `searchLimiter` (`120/15m`), `couponLimiter` (`30/15m`), `checkoutLimiter` (`30/15m`), `uploadLimiter` (`25/15m`), `adminLimiter` (`300/15m`).
  - All limiters emit IETF `draft-7` `RateLimit` headers, accept environment overrides (`RATE_LIMIT_*_MAX`), support external distributed store injection (`setRateLimitStoreFactory()`), and emit an honest warning on serverless runtimes when backed only by `MemoryStore`.
- **CORS & Security Headers (`server/app.js`):**
  - Disabled `X-Powered-By`; hardened Helmet with `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`.
  - Rejected disallowed origins, wildcard `*`, and `null` origins when `credentials: true` is active — even if mistakenly entered in `CLIENT_URL`.
- **Private Cache Control & Safe Logging/Errors:**
  - Enforced `Cache-Control: no-store, no-cache, must-revalidate, private`, `Pragma: no-cache`, and `Expires: 0` on `/api/auth`, `/api/cart`, `/api/wishlist`, `/api/addresses`, `/api/orders`, `/api/payments`, `/api/custom-orders`, and `/api/admin`.
  - Stripped query strings from `morgan` request logs and `404` error responses; redacted MongoDB URIs, Bearer JWTs, passwords, and secrets from `errorHandler` logs; suppressed stack traces and raw non-operational `500` error text in `NODE_ENV=production`.
  - Verified zero secrets, zero `localStorage` JWT writes, and zero admin portal footer links in the built `client/dist/` bundle.

---

## 9. Dependency Audit Results

Audited all three workspaces (`root`, `server`, `client`) on `2026-12-06` and applied targeted, verified remediation:

| Workspace | Scope | Before Stage 3 | Action Taken | After Stage 3 | Status |
|---|---|---|---|---|---|
| **Root** (`package.json`) | `--omit=dev` | `0 vulnerabilities` | Audited; no upgrade required | **`0 vulnerabilities`** | **`PASS`** |
| **Server** (`server/package.json`) | `--omit=dev` (Production) | `0 vulnerabilities` | Audited; verified clean | **`0 vulnerabilities`** | **`PASS`** |
| **Server** (`server/package.json`) | All (incl. `devDependencies`) | `2 moderate` (`nodemon@3.1.14 -> minimatch@10.2.6`: `GHSA-g3hv-75wg-m249`, `GHSA-c859-jr93-m5j4`) | Tested `npm --prefix server audit fix` (upstream `nodemon` still pins `minimatch 10.x`); left pinned rather than forcing breaking overrides | `2 moderate` (**dev-only**, excluded from `--omit=dev` & production Docker/Vercel installs) | **Documented (Low/Dev-Only)** |
| **Client** (`client/package.json`) | `--omit=dev` & All | `2` (`1 High`, `1 Moderate`) in `react-router-dom@6.28.1` (`GHSA-wrjc-x8rr-h8h6`, `GHSA-337j-9hxr-rhxg`, `GHSA-7m2v-44vx-v55w`, `GHSA-x8j4-g9rr-8j87`) | Verified all `client/src` router APIs (`BrowserRouter`, `Routes`, `Route`, `Link`, `NavLink`, `Navigate`, `Outlet`, hooks) are v7-compatible on React 18 (`peerDependencies: react >= 18`); upgraded `react-router-dom` to `^7.18.7`; verified `npm --prefix client run build` (`47.93s`, exit `0`) | **`0 vulnerabilities`** | **`PASS`** |

**Documented Non-Blocking Maintenance Notes:**
1. **`nodemon@3.1.14 -> minimatch@10.2.6` (Server `devDependency` only — `Moderate`):**
   - Advisories: `GHSA-g3hv-75wg-m249` (globparts DoS), `GHSA-c859-jr93-m5j4` (`minimatch.escape()` mismatch).
   - Impact: Zero production exposure — `nodemon` is strictly a local development file watcher excluded from `npm ci --omit=dev` and Docker/Vercel production builds.
   - Remediation: Update `nodemon` once upstream releases a version depending on `minimatch >= 11.0.8` (or switch local dev script to Node's built-in `node --watch server.js` in a future maintenance stage).
2. **`multer@1.4.5-lts.2` (Server production dependency — `0` open npm audit advisories):**
   - Status: Deprecated upstream in favor of `multer@2.x` (major version). Not blindly bumped in Stage 3; mitigated by Stage 3's `preservePath: true`, strict filename/extension/size limits, and post-Multer binary magic-byte validation (`imageValidator.js`). Plan a tested `multer@2.x` migration in a future dependency maintenance sprint.
3. **Configuration & Secret Hygiene Check:**
   - `.gitignore` verified protecting `.env`, `.env.*`, `*.pem`, `*.key`, `client/dist/`, `server/uploads/*`, and `logs/*`.
   - `server/.env.example` and `client/.env.example` verified free of real credentials.
   - Built `client/dist/` assets scanned: `0` secrets, `0` `localStorage.setItem('diora_token')`, `0` `/admin/login` footer links.

---

## 10. Automated Security Test Results

Executed `npm --prefix server run test:stage3` (`server/tests/stage3-security.test.mjs`) against an isolated ephemeral MongoDB 8.0 single-node replica set and an isolated temporary `UPLOAD_DIR`:

- **Total Tests:** `40`
- **Passed:** **`40`**
- **Failed:** **`0`**
- **Skipped / Cancelled:** **`0`**
- **Duration:** `20.63s` (exit code `0`)

| # | Category | Verified Security Scenario | Result |
|---:|---|---|---|
| 1 | Authentication | Invalid login (wrong password, unknown email identical anti-enumeration message, suspended account `403`) | `PASS` |
| 2 | Authentication | Expired JWT rejected with `401` | `PASS` |
| 3 | Authentication | Invalid JWT signature rejected with `401` | `PASS` |
| 4 | Authentication | Tampered JWT payload (`role: 'admin'`) rejected with `401` | `PASS` |
| 5 | Authentication | Unsupported JWT algorithms (`alg: none` and `alg: HS512`) rejected with `401` | `PASS` |
| 6 | Authentication | Logout persists `RevokedToken`, clears cookies, blocks reused Bearer + Cookie (`401`), and enforces `X-CSRF-Token` (`403` missing/wrong, `200` valid) | `PASS` |
| 7 | Authentication | Password reset & password change bump `tokenVersion`, invalidate prior JWTs (`401`), block reset-token replay (`400`), and suppress `devResetUrl` | `PASS` |
| 8 | Authentication | Login rate-limit enforcement returns `429` + `RateLimit` header on 16th failed attempt | `PASS` |
| 9 | Authentication | Registration rejects weak password, bad email/phone, and `role: 'admin'` (`400`, zero DB write); valid strong signup succeeds as `customer` (`201`) | `PASS` |
| 10 | Authentication | Bcrypt 12-round password hashing (`$2a$12$`/`$2b$12$`) and zero `password`/`resetPasswordToken`/`tokenVersion` leakage in `/auth/me` & `/admin/customers` | `PASS` |
| 11 | Authorization | Customer blocked (`403`) across 8 `/api/admin/*` endpoints | `PASS` |
| 12 | Authorization | Customer B blocked from viewing (`403`) or cancelling (`404`) Customer A's order; DB order & stock untouched | `PASS` |
| 13 | Authorization | Customer B cannot list, edit (`404`), default (`404`), or delete (`404`) Customer A's address; DB address untouched | `PASS` |
| 14 | Authorization | Customer blocked (`400`) from elevating `role` or mutating `isActive` via `PUT /api/auth/profile` | `PASS` |
| 15 | Authorization | Customer blocked from creating/updating/deleting products (`403`) or injecting cart `price` (`400`); DB product price/stock untouched | `PASS` |
| 16 | Authorization | Customer blocked from marking order paid/refunded (`403`) or forging `paymentStatus`/`totalAmount` at checkout (`400`) | `PASS` |
| 17 | Authorization | Unauthenticated requests to `/api/admin/*` and `POST /api/products` rejected with `401` | `PASS` |
| 18 | Authorization | Customer B blocked (`403`) from Customer A's payment record and custom-order read/message/decision endpoints | `PASS` |
| 19 | Input Validation | Invalid ObjectIds rejected cleanly with `400` across orders, payments, addresses, customers, products, and cart | `PASS` |
| 20 | Input Validation | NoSQL operator injection (`$ne`, `$gt`) rejected (`400`); catastrophic ReDoS search string escaped safely (`200` in `~10ms`) | `PASS` |
| 21 | Input Validation | Mass-assignment fields (`user`, `isApproved`, `usedCount`, `status`, `quotation`) rejected (`400`) | `PASS` |
| 22 | Input Validation | Prototype pollution payloads (`__proto__`, `constructor.prototype`) rejected (`400`) with `({}).stage3Polluted === undefined` | `PASS` |
| 23 | Input Validation | Negative product price/stock, `discountPrice >= price`, and invalid cart quantities (`-2`, `0`, `1.5`, `999`, `'NaN'`) rejected (`400`) | `PASS` |
| 24 | Input Validation | Negative coupon discount, `>100%` percentage coupon, and negative `minOrderAmount` rejected (`400`) | `PASS` |
| 25 | Input Validation | Excessive/invalid pagination (`limit=999999`, `page=-1`, `page=0`, `limit=abc`, admin `limit=5000`) rejected (`400`) | `PASS` |
| 26 | Input Validation | Unsafe sort fields (`$where`, `password`, `__proto__`, `createdAt;drop`) rejected (`400`); allowlisted `price_asc` returns `200` | `PASS` |
| 27 | Input Validation | Malformed JSON body returns `400` without stack trace; unsupported `text/plain` Content-Type returns `415` | `PASS` |
| 28 | Input Validation | Oversized `1.2 MB` JSON body rejected with `413` | `PASS` |
| 29 | File Uploads | Spoofed `.jpg` containing plain text rejected (`400`) with `0` leftover files on disk | `PASS` |
| 30 | File Uploads | `.svg`, `.html`, and JPEG+`<script>` polyglot uploads rejected (`400`) with `0` leftover files on disk | `PASS` |
| 31 | File Uploads | Oversized `>5 MB` upload rejected (`413`) with `0` leftover files on disk | `PASS` |
| 32 | File Uploads | Truncated malformed PNG rejected (`400`); authentic `1x1` PNG succeeds (`201`) with randomized filename, zero local path leak, and `nosniff` + `CSP: default-src 'none'; sandbox` + `noopen` serving headers | `PASS` |
| 33 | File Uploads | Unauthenticated (`401`) and customer (`403`) upload attempts rejected on `/api/admin/upload` & `/api/products` | `PASS` |
| 34 | File Uploads | Path traversal (`../../evil.jpg`, `..\outside.png`), double extensions (`shell.php.jpg`, `payload.svg.png`), and static `/uploads/%2e%2e/%2e%2e/server.js` rejected | `PASS` |
| 35 | API Protection | Public form rate limit (`POST /api/store/contact`) enforces `429` on 21st request with `RateLimit` headers | `PASS` |
| 36 | API Protection | Disallowed CORS origin rejected (`Access-Control-Allow-Origin` omitted on GET & OPTIONS); allowlisted origin accepted with credentials | `PASS` |
| 37 | API Protection | Wildcard `*` and `null` CORS origins strictly rejected even if mistakenly configured in `CLIENT_URL` | `PASS` |
| 38 | API Protection | Private endpoints (`/auth/me`, `/orders/my-orders`, `/payments/my-payments`, `/addresses`, `/admin/dashboard`) emit `Cache-Control: no-store, ..., private` and `Pragma: no-cache` | `PASS` |
| 39 | API Protection | `404` strips query strings (`secret` not echoed); production non-operational `500` returns generic safe message with zero stack trace, DB URI, or secret in response or logs | `PASS` |
| 40 | API Protection | `X-Powered-By` disabled, Helmet headers verified, `__v`/secrets absent from `/products` and `/health`, `redactSensitiveLogText` and `escapeHtml` verified | `PASS` |

---

## 11. Stage 1 Regression Results

Re-ran the full Stage 1 local validation suite (`validate_stage1.mjs`), `docker compose config -q`, and frontend production build (`npm --prefix client run build`):

- **Stage 1 Validation Script:** **`16/16 PASS`** (`0` failures):
  - All 6 config JSON files valid & free of obsolete deployment URLs (`PASS`)
  - `client/nginx.conf` syntax & security/upload directives (`PASS`)
  - All 3 `.dockerignore` files verified (`PASS`)
  - MongoDB URI validation, quoted SRV parsing, and TLS alert 80 classification (`PASS`)
  - Production env misconfiguration detection (`PASS`)
  - Real `server.js` cold boot + `GET /api/health` (`200 OK`, `bootMs=1927`) (`PASS`)
- **`docker compose config -q`:** Exit code **`0`** (`PASS`)
- **Frontend Production Build (`npm --prefix client run build`):** **`✓ built in 47.93s`**, exit code **`0`** (`2470` modules, zero errors, zero leaked secrets in `client/dist/`).
- **Blocked / Unverified External Checks (unchanged from Stage 1):**
  - Live `docker build` / local image cache inspection: **`NOT VERIFIED`** (Docker Desktop daemon is offline on this workstation).
  - Live MongoDB Atlas connectivity: **`BLOCKED`** (Atlas Network Access IP allowlist rejects this workstation with TLS alert 80).

---

## 12. Stage 2 Regression Results

Re-ran the complete Stage 2 transactional integrity & concurrency suite (`npm --prefix server run test:stage2`) against an isolated ephemeral MongoDB 8.0 replica set:

- **Total Tests:** `11`
- **Passed:** **`11`**
- **Failed:** **`0`**
- **Skipped / Cancelled:** **`0`**
- **Duration:** `12.01s` (exit code `0`)
- **Verified Unbroken:** Explicit & concurrent `Idempotency-Key` replay (`409` on mismatch), 15s burst deduplication, 5-way concurrent cancellation (`1` success, `4` `409`, stock restored once), `out_of_stock` recovery & `made_to_order` preservation, 8-buyer scarce stock race & 5-buyer `usageLimit=1` coupon race, payment failure cart preservation, admin cancel `refund_pending` + verified-refund guard + COD delivery sync, state machine permissions, mid-transaction ACID rollback, and strict standalone `503` refusal.

---

## 13. Remaining Risks and External Configuration Requirements

Stage 3 intentionally focused on application security, authentication/authorization, input validation, file uploads, API protection, and dependency remediation. The following external requirements and later-stage items remain open and are honestly documented:

1. **Distributed Rate-Limit Store Required for Serverless Production (`SEC-06`):** In-process `MemoryStore` works accurately on a single Node container/server, but resets per instance on Vercel serverless. Before production launch, attach Upstash Redis / Redis (`UPSTASH_REDIS_REST_URL` or `REDIS_URL`) via `setRateLimitStoreFactory()` in `server/middleware/rateLimitMiddleware.js`.
2. **External Cloud Services Still Unconfigured / Unreachable Locally (`NOT VERIFIED` / `BLOCKED`):**
   - **MongoDB Atlas (`DB-07` / `INFRA-02`):** Atlas Network Access IP allowlist still blocks this workstation; verify connectivity and seed/indexes once network access is configured.
   - **Cloudinary (`INFRA-03`):** Required for direct image uploads on serverless runtimes (returns `503` without credentials) and EXIF metadata stripping/re-encoding on CDN upload.
   - **Transactional Email / SMTP (`CUST-02`):** `EMAIL_USER` / `EMAIL_PASS` (or Resend/Postmark/SES) must be configured in production so password reset and order confirmation emails actually deliver instead of logging console previews.
   - **Docker Desktop Daemon (`INFRA-04`):** Live `docker build` remains `NOT VERIFIED` locally until Docker Desktop is running; rotate credentials if any pre-Stage-1 Docker image was ever built or pushed.
3. **Cross-Site Cookie Deployment Consideration:** Same-site deployment (unified domain via root `vercel.json` or subdomains under one root domain) is strongly recommended so `COOKIE_SAME_SITE=lax` works natively in all browsers (including Safari ITP). If split across distinct root domains, set `COOKIE_SAME_SITE=none` over HTTPS — protected by Stage 3's double-submit `X-CSRF-Token` and `Origin` allowlist checks.
4. **Deferred to Stages 4–7 (Out of Stage 3 Scope):**
   - Live payment gateway integration (Razorpay/Stripe), HMAC webhooks, real refunds, and disabling `/api/payments/simulate` in production (`PAY-01`, `PAY-05`, `PAY-06`).
   - Admin MFA (TOTP) and persistent admin audit logging (`SEC-09` operational enhancement).
   - Route-level React code splitting (`PERF-01`), admin UI error boundaries (`ARCH-04`), image CDN migration (`PERF-04`), and `$text` search / admin pagination (`PERF-05`).
   - India e-commerce legal policy pages, Grievance Officer / DPDP workflows, and GST tax invoicing (`LEG-01`, `LEG-02`, `LEG-03`), plus CI/CD, Sentry/monitoring, backup drills, and post-Stage-7 fresh deployment.

---

## 14. Manual Verification Steps

Once ready to verify interactively on a local machine:

1. **Run all automated verification suites:**
   ```powershell
   npm --prefix server run test:stage3
   npm --prefix server run test:stage2
   npm --prefix client run build
   npm --prefix server audit --omit=dev
   npm --prefix client audit --omit=dev
   ```
2. **Verify browser cookie + CSRF session flow locally:**
   - Start local backend (`npm --prefix server run dev`) and frontend (`npm --prefix client run dev`).
   - Sign in as a customer on `http://localhost:5173/login`.
   - Open DevTools -> Application -> Local Storage: confirm **`diora_token` is NOT present** in `localStorage`.
   - Open DevTools -> Application -> Cookies: confirm `diora_token` is **`HttpOnly`** + `SameSite=Lax`, and `diora_csrf` is set.
   - Open DevTools -> Network -> edit profile or add to cart: confirm `X-CSRF-Token` request header is sent automatically and succeeds (`200`).
   - Click Logout, reload `/account`, and confirm session is completely terminated (`401` if cookie/token is replayed).
3. **Verify storefront footer & upload hardening:**
   - Confirm storefront footer no longer exposes an `Atelier Admin Portal` (`/admin/login`) link.
   - Sign in directly at `/admin/login`, attempt uploading a `.txt` file renamed to `.jpg`, and confirm HTTP `400` rejection with zero files created under `server/uploads/products/`.

---

## 15. Final Stage 3 Verdict

### **STAGE 3 VERDICT: `PASS` (All Stage 3 Acceptance Criteria Met)**

| Acceptance Criterion | Status | Evidence |
|---|---|---|
| Authentication lifecycle hardened and tested | **`PASS`** | Stage 3 Tests `1–10` (`10/10 PASS`) |
| Authorization and resource ownership enforced server-side | **`PASS`** | Stage 3 Tests `11–18` (`8/8 PASS`) |
| IDOR/BOLA and mass-assignment tests pass | **`PASS`** | Stage 3 Tests `12, 13, 14, 15, 16, 18, 21` (`PASS`) |
| Input validation and NoSQL injection protections pass | **`PASS`** | Stage 3 Tests `19–28` (`10/10 PASS`) |
| File upload spoofing and abuse tests pass | **`PASS`** | Stage 3 Tests `29–34` (`6/6 PASS`) |
| API rate limits and CORS protections tested | **`PASS`** | Stage 3 Tests `8, 35, 36, 37` (`PASS`) |
| Sensitive data not exposed in API responses or logs | **`PASS`** | Stage 3 Tests `10, 38, 39, 40` + `client/dist` scan (`PASS`) |
| Zero Stage 1 or Stage 2 regressions introduced | **`PASS`** | Stage 1 `16/16 PASS` + Compose `0`; Stage 2 `11/11 PASS` |
| Frontend production build succeeds | **`PASS`** | `npm --prefix client run build` (`✓ built in 47.93s`, exit `0`) |
| Backend security test suite passes | **`PASS`** | `npm --prefix server run test:stage3` (`40/40 PASS`, `0` fail) |
| Dependency audit documented & prod vulns resolved | **`PASS`** | `0` prod vulns across `root`, `server`, `client`; dev-only `minimatch` documented |
| Documentation accurately reflects verified results | **`PASS`** | `docs/REMEDIATION-STAGE-3.md` & `docs/PRODUCTION-READINESS-AUDIT.md` updated |

**Overall Platform Status:** Still **NOT PRODUCTION-READY** pending Stages 4–7 (live payment gateway, legal compliance, performance/UI fixes, observability/CI, external service provisioning, and post-Stage-7 fresh deployment upon explicit approval). **Work paused after Stage 3 awaiting user review and explicit approval.**

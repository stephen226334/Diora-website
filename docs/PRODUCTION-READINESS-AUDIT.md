# DIORA — Complete Production Readiness Audit

**Application:** DIORA – Handmade Jewellery & Accessories E-Commerce Platform  
**Repository:** `https://github.com/stephen226334/Diora-website` (Branch: `main`, Commit: `456715e`)  
**Audit Date:** 2026-12-06  
**Last Updated:** 2026-12-06 (Stages 1, 2, 3, 4 & 4.1 remediations applied locally — see [REMEDIATION-STAGE-1.md](file:///c:/Steve%20Projects/Diora%20Website/docs/REMEDIATION-STAGE-1.md), [REMEDIATION-STAGE-2.md](file:///c:/Steve%20Projects/Diora%20Website/docs/REMEDIATION-STAGE-2.md), [REMEDIATION-STAGE-3.md](file:///c:/Steve%20Projects/Diora%20Website/docs/REMEDIATION-STAGE-3.md), [REMEDIATION-STAGE-4.md](file:///c:/Steve%20Projects/Diora%20Website/docs/REMEDIATION-STAGE-4.md), and [REMEDIATION-STAGE-4.1.md](file:///c:/Steve%20Projects/Diora%20Website/docs/REMEDIATION-STAGE-4.1.md))  
**Audit Scope:** Full-stack source-code inspection, isolated end-to-end QA, security & concurrency testing, payment/database integrity audit, infrastructure & deployment verification, performance & mobile UI benchmarking, documentation accuracy audit, and India e-commerce legal/operational compliance review.  
**Audit Mode:** Initial baseline audit was 100% read-only; Stage 1–4.1 remediation updates below reflect verified local fixes and automated test results only (uncommitted, undeployed, zero production DB changes, zero live payment credentials configured).

---

## Status Legend

| Status | Meaning |
|---|---|
| **`PASS`** | Independently tested and verified working without production-blocking defects. |
| **`PARTIAL`** | Implemented and functional in part, but contains material production limitations, edge-case bugs, or security/operational gaps. |
| **`FAIL`** | Directly tested or probed and empirically confirmed failing or broken. |
| **`NOT IMPLEMENTED`** | Required production capability is absent from the codebase or infrastructure. |
| **`NOT VERIFIED`** | Could not be empirically verified in this environment (e.g., Docker Desktop daemon offline, private cloud dashboards inaccessible). |

---

## 1. Executive Summary

### Production Readiness Verdict: **NOT PRODUCTION-READY** *(Stages 1–4.1 local fixes implemented & automated-test verified; live Razorpay sandbox/production keys, scheduled reservation/reconciliation cron, Stages 5–7 & post-Stage-7 fresh deployment pending)*

> **Stage 1–4.1 & Deployment Policy Update (2026-12-06):**
> - **Deployment Policy:** All previous Vercel projects and deployments (`diora-website.vercel.app`, `diora-website-lvyq.vercel.app`) were **intentionally deleted** and are obsolete. No cloud deployments will be performed during the 7 remediation stages; deployment-ready manifests are maintained without depending on active Vercel projects. A fresh deployment from scratch will occur only after all 7 remediation stages pass and explicit approval is given.
> - **Stage 1 Completed Locally (`16/16` Local Checks Passing):** Vercel manifests cleaned of obsolete URLs, loopback API URL guard added, MongoDB Atlas URI parsing/retry/pool tuning hardened, `.dockerignore` + explicit Docker `COPY` secret isolation added, `server/package.json` `file:..` cleaned, Dockerfiles/Compose non-root & health checks hardened, Nginx 32 MB upload + security headers added, and `.env.example` templates updated ([REMEDIATION-STAGE-1.md](file:///c:/Steve%20Projects/Diora%20Website/docs/REMEDIATION-STAGE-1.md)).
> - **Stage 2 Completed & Verified Locally (`11/11` Automated Replica-Set Tests Passing):** Checkout `Idempotency-Key` + unique DB constraints (`Order` + `IdempotencyKey`), MongoDB ACID `session.withTransaction()` with zero unsafe standalone fallback, concurrency-safe atomic order cancellation (`5` parallel cancels -> `1` success, `4` `409`, stock restored once), atomic stock+`availability` pipeline updates (`out_of_stock` recovery & `made_to_order` preservation), atomic coupon `usageLimit` redemption, strict order state machine, and unified `Order`/`Payment` `refund_pending` + verified-refund guard ([REMEDIATION-STAGE-2.md](file:///c:/Steve%20Projects/Diora%20Website/docs/REMEDIATION-STAGE-2.md)).
> - **Stage 3 Completed & Verified Locally (`40/40` Automated Security Tests Passing, `0` Stage 1/2 Regressions, `0` Production Dependency Vulnerabilities):** Strict `HS256` JWT pinning + persistent `RevokedToken` TTL revocation + `tokenVersion` global session invalidation, `localStorage` JWT removal, `HttpOnly` `SameSite=Lax` cookie + double-submit `X-CSRF-Token` + `Origin` protection, RBAC & IDOR/BOLA server-side enforcement, strict body allowlists + NoSQL/prototype-pollution `400` rejection + regex/HTML escaping, binary magic-byte/dimension/polyglot upload validation + `preservePath: true` traversal rejection + sandboxed `/uploads` headers, 10 granular endpoint rate limiters + distributed store hook, private `no-store` caching + secret-redacted safe production errors, and `react-router-dom@^7.18.7` upgrade ([REMEDIATION-STAGE-3.md](file:///c:/Steve%20Projects/Diora%20Website/docs/REMEDIATION-STAGE-3.md)).
> - **Stage 4 Implemented & Automated-Test Verified Locally (`40/40` Payment Tests Passing, `0` Stage 1–3 Regressions):** Razorpay provider abstraction (`createPaymentOrder`, `verifyPayment`, `verifyWebhook`, `fetchPayment`, `fetchOrderPayments`, `createRefund`, `fetchRefund`), integer-paise server-side order creation with duplicate-attempt & idempotency guards, constant-time HMAC-SHA256 callback & raw-body webhook verification with `WebhookEvent` unique deduplication, explicit payment state machine (`created`/`pending`/`authorized`/`captured`/`failed`/`cancelled`/`refund_pending`/`partially_refunded`/`refunded`), admin full & partial Refunds API workflow, customer lost-callback recovery & admin reconciliation (`manual_review`), frontend Razorpay Checkout.js integration + CSP updates, and strict production prohibition (`403`) of demo simulation ([REMEDIATION-STAGE-4.md](file:///c:/Steve%20Projects/Diora%20Website/docs/REMEDIATION-STAGE-4.md)). **Live Razorpay sandbox execution is `NOT VERIFIED`** (no `rzp_test_*` keys configured locally); production credentials and Razorpay merchant KYC remain external requirements.
> - **Stage 4.1 Verified & Remediated Locally (`10/10` Reservation & Concurrency Tests Passing, `117/117` Total Automated Checks Passing across Stages 1–4.1):** Audited Stage 4's original `inventoryDeducted: false` flow and confirmed a final-unit concurrent online checkout race where two buyers could obtain live Razorpay orders for the same last unit. Implemented unified two-phase atomic inventory reservations (`Product.reservedStock`, `availableStock = stock - reservedStock`, `Order.inventoryReservation` with configurable `PAYMENT_RESERVATION_TTL_MINUTES`) integrated into Stage 2's `inventoryService.js` and `orderStateService.js`: atomic reserve on online checkout, exact-once conversion on verified capture, exact-once release on failure/unpaid-cancel/expiry, gateway-reconciled expiry sweep (`POST /api/admin/payments/reservations/release-expired`) that never releases uncertain/authorized/captured payments, zero-oversell late-capture `manual_review` + admin refund protection, and full `made_to_order` preservation ([REMEDIATION-STAGE-4.1.md](file:///c:/Steve%20Projects/Diora%20Website/docs/REMEDIATION-STAGE-4.1.md)). Automated background scheduling for periodic expiry sweeps remains pending for the operations/observability stage. Stages 5–7 remain open.

DIORA has a well-structured React 18 + Express 4 + Mongoose 8 foundation, clean visual design across desktop and mobile (`0px` horizontal overflow across all 10 tested routes), functional customer and admin workflows in local isolated testing (`24/30` automated E2E/security/concurrency assertions passed), strong zero-trust server-side pricing calculations, and solid baseline security hygiene (`bcryptjs` 12 rounds, Helmet, NoSQL key sanitization, atomic checkout inventory decrements).

However, **DIORA must NOT be deployed to live commercial traffic in its current state.** Empirical probing and source-code verification identified **Critical** and **High** production blockers across live hosting, payment processing, concurrency/transaction integrity, media persistence, security hardening, observability, and Indian e-commerce legal compliance:

1. **Live Production Infrastructure Is Down & Database Unreachable:** Probing both `https://diora-website.vercel.app` and `https://diora-website-lvyq.vercel.app` on `2026-12-06` returned HTTP `404 DEPLOYMENT_NOT_FOUND`. Separately, a read-only connection probe using `server/.env` against MongoDB Atlas failed with `MongooseServerSelectionError` (network/IP allowlist rejection), matching the `503 Database service is temporarily unavailable` errors previously observed in production screenshots.
2. **No Real Payment Gateway:** Checkout uses a simulated demo sandbox (`POST /api/payments/simulate`, immutable `isDemo: true`). There is zero Razorpay/Stripe integration, webhook verification, real refund execution, or settlement reconciliation.
3. **Proven Concurrency, Idempotency & Data-Integrity Defects:**
   - **Duplicate orders (`FAIL`):** Two identical checkout requests both succeeded (`201`), creating two separate orders with no `Idempotency-Key` protection.
   - **Double-cancellation stock inflation (`FAIL`):** Two concurrent `PATCH /api/orders/:id/cancel` requests both returned `200 OK` and restored stock twice (`stock: 7 -> 9`, minting phantom inventory).
   - **Stuck `out_of_stock` status (`FAIL`):** Cancelling an order that depleted a product to `0` restored `stock: 1` while leaving `availability: 'out_of_stock'`.
   - **Admin cancel refund desync (`FAIL`):** Admin cancelling a paid order leaves `order.paymentStatus === 'paid'` and `Payment.status === 'success'`.
   - **No MongoDB ACID transactions (`NOT IMPLEMENTED`):** Order creation executes 5 separate non-transactional writes (`Product`, `Payment`, `Order`, `Coupon`, `Cart`).
4. **Security Hardening Gaps:** Upload validation checks only client-spoofable MIME headers (spoofed `.jpg` containing plain text succeeded with `201`), JWTs cannot be revoked upon logout/password change (`Bearer` token returned `200` after `POST /api/auth/logout`), `SameSite=None` cookie auth lacks CSRF tokens while `diora_token` is also stored in `localStorage`, `productController.js` has two unescaped `RegExp` inputs (`category`, `tag`), outbound emails interpolate raw user strings into HTML, `server/Dockerfile` lacks `.dockerignore` (baking `server/.env` into Docker image layers), and `client` has 2 production npm audit advisories (`react-router-dom@6.28.1`).
5. **Operational, Media & Legal Gaps:** Cloudinary and SMTP credentials are unconfigured (`server/.env`), direct serverless uploads return `503`, `100%` of seeded catalogue images (`70/70`) are hotlinked to Pexels/Unsplash, Recharts (`434.85 kB`) is eagerly downloaded on the public storefront homepage due to zero route code-splitting, there is no CI/CD, APM, error tracking, or verified backup/restore drill, and mandatory Indian e-commerce legal pages (Privacy Policy, Terms, Refund/Shipping Policy, Grievance Officer, GST invoicing) do not exist.

### Baseline Audit Scorecard Summary *(Pre-Remediation Snapshot; see individual sections for Stage 1–3 verified status updates)*

| Audit Domain | Total Checks | PASS | PARTIAL | FAIL | NOT IMPLEMENTED | NOT VERIFIED | Overall Domain Readiness |
|---|---:|---:|---:|---:|---:|---:|---|
| Customer Workflows (Phase 2) | 14 | 11 | 3 | 0 | 0 | 0 | **PARTIAL** (works locally; live site down, email preview-only) |
| Admin Workflows (Phase 2) | 11 | 8 | 2 | 1 | 0 | 0 | **PARTIAL** (admin cancel refund desync, unhandled UI errors) |
| Security Controls (Phase 3) | 12 | 3 | 5 | 2 | 2 | 0 | **FAIL** (upload spoof, unescaped regex, no CSRF/revocation) |
| Payment & Database Integrity (Phase 4) | 10 | 2 | 1 | 4 | 3 | 0 | **FAIL** (demo-only gateway, no ACID tx, races confirmed) |
| Infrastructure & DevOps (Phase 5) | 11 | 1 | 3 | 3 | 3 | 1 | **FAIL** (Vercel 404, Atlas unreachable, no CI/CD/monitoring) |
| Performance & UX (Phase 6) | 8 | 4 | 3 | 1 | 0 | 0 | **PARTIAL** (eager Recharts bundle, unoptimized/hotlinked media) |
| Documentation & Legal Compliance (Phase 7/9) | 7 | 1 | 2 | 1 | 3 | 0 | **FAIL** (wrong repo URL, city conflict, zero legal pages) |
| **TOTAL** | **73** | **30** | **19** | **12** | **11** | **1** | **NOT PRODUCTION-READY** |

---

## 2. Architecture Assessment

### 2.1 System Topology & Strengths
- **Decoupled Full-Stack Structure:** Clean separation between `client/` (React 18 + Vite 6 + Tailwind CSS 3 SPA) and `server/` (Node.js ESM + Express 4 REST API + Mongoose 8 across 12 schemas).
- **Authoritative Commerce Engine:** `server/services/pricingService.js` centralizes all subtotal, coupon discount, shipping threshold, and 3% GST computations server-side from live MongoDB records, eliminating client-side price tampering.
- **Serverless Adaptation Layer:** `server/config/db.js` caches Mongoose connections on `globalThis.__dioraMongooseCache`, `server/app.js` enforces lazy DB connection via `ensureDatabaseConnection`, and `server/middleware/uploadMiddleware.js` switches to `multer.memoryStorage()` when `VERCEL` or `AWS_LAMBDA_FUNCTION_NAME` is set.

### 2.2 Architectural Findings

#### ARCH-01 — Conflicting Multi-Topology Vercel Configurations & Obsolete Proxy Target
- **Status:** `PASS` *(Stage 1 Remediated — obsolete proxy URL removed; deployment-ready configs verified locally; fresh cloud deployment intentionally deferred until after Stage 7)*
- **Requirement:** Clean, environment-driven deployment configurations without hardcoded or obsolete deployment URLs.
- **Current implementation:** *(Stage 1 Fix)* Removed the hardcoded obsolete proxy rewrites from [`client/vercel.json`](file:///c:/Steve%20Projects/Diora%20Website/client/vercel.json) and obsolete example domain from `server/.env.example`. Root [`vercel.json`](file:///c:/Steve%20Projects/Diora%20Website/vercel.json) supports unified full-stack deployment (`/api` -> `/api/index` + SPA fallback), while [`client/vercel.json`](file:///c:/Steve%20Projects/Diora%20Website/client/vercel.json) (SPA + headers) and [`server/vercel.json`](file:///c:/Steve%20Projects/Diora%20Website/server/vercel.json) (API + `no-store`) support split deployments via `VITE_API_URL`. Both frontend manifests emit CSP, HSTS, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, and immutable `/assets/` cache headers. [`client/src/services/api.js`](file:///c:/Steve%20Projects/Diora%20Website/client/src/services/api.js) also rejects loopback `VITE_API_URL` values on non-local production hosts.
- **Evidence/file location:** [`vercel.json`](file:///c:/Steve%20Projects/Diora%20Website/vercel.json), [`client/vercel.json`](file:///c:/Steve%20Projects/Diora%20Website/client/vercel.json), [`server/vercel.json`](file:///c:/Steve%20Projects/Diora%20Website/server/vercel.json), [`client/src/services/api.js`](file:///c:/Steve%20Projects/Diora%20Website/client/src/services/api.js#L11-L52).
- **Test performed:** Validated JSON syntax, scanned entire codebase confirming zero obsolete deployment URLs in active code/configs, ran `npm --prefix client run build` (`6.19s`). Per Deployment Policy, no cloud deployment was attempted.
- **Test result:** All local manifest, zero-obsolete-URL, and production build checks `PASS`.
- **Risk level:** `Low` *(config resolved; fresh cloud deployment scheduled post-Stage 7 upon explicit approval)*
- **Recommended fix:** Select final canonical Vercel topology (unified root project recommended) during post-Stage-7 fresh deployment.

#### ARCH-02 — Self-Referencing Parent Package Dependency in `server/package.json`
- **Status:** `PASS` *(Remediated in Stage 1)*
- **Requirement:** `server/package.json` must be self-contained so standalone Docker builds (`server/Dockerfile`) and split Vercel backend builds (`Root Directory: server`) succeed deterministically.
- **Current implementation:** *(Stage 1 Fix)* Removed `"diora-jewellery-platform": "file:.."` from [`server/package.json`](file:///c:/Steve%20Projects/Diora%20Website/server/package.json) and removed the extraneous `".."` parent block from `server/package-lock.json`.
- **Evidence/file location:** [`server/package.json`](file:///c:/Steve%20Projects/Diora%20Website/server/package.json#L15-L31), [`server/package-lock.json`](file:///c:/Steve%20Projects/Diora%20Website/server/package-lock.json#L1-L35).
- **Test performed:** Copied ONLY `server/package.json` and `server/package-lock.json` into an empty standalone temp directory and executed `npm ci --omit=dev && npm audit --omit=dev`.
- **Test result:** `added 135 packages in 3s`, `0 vulnerabilities`, exit code `0`.
- **Risk level:** `Low` *(resolved)*
- **Recommended fix:** Completed in Stage 1.

#### ARCH-03 — Zero Route-Level Code Splitting (Admin & Recharts Bundled Into Public Storefront)
- **Status:** `FAIL`
- **Requirement:** Public customer routes should download only storefront code; admin routes and heavy visualization libraries (`recharts`) should be lazy-loaded on demand.
- **Current implementation:** All 17 customer pages and 11 admin pages are eagerly statically imported at the top of `AppRoutes.jsx`.
- **Evidence/file location:** [`client/src/routes/AppRoutes.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/routes/AppRoutes.jsx#L6-L37).
- **Test performed:** Built production bundle (`npm --prefix client run build`) and loaded `/` in a fresh headless Chrome context while logging every `/assets/*` HTTP response.
- **Test result:** Initial unauthenticated homepage visit downloaded all 5 bundles including `charts-DpB1wZ-f.js` (`434,850` bytes raw / `116.78 kB` gzip) and `index-B1RI7cWO.js` (`336,650` bytes raw) — `1,116.25 kB` total JS+CSS raw transfer.
- **Risk level:** `Medium`
- **Recommended fix:** Wrap all admin pages and secondary storefront pages with `React.lazy()` and `<Suspense fallback={<PageLoader />}>` in `AppRoutes.jsx`.

#### ARCH-04 — Unhandled Promise Rejections & Infinite Loader States in Admin React Pages
- **Status:** `PARTIAL`
- **Requirement:** Every async data fetch must handle errors gracefully with retryable error states rather than hanging spinners or unhandled rejections.
- **Current implementation:**
  - `AdminAnalyticsPage.jsx` has `try { ... } finally { setLoading(false); }` with no `catch` block, followed by `if (loading || !analytics) return <PageLoader ... />` — any API failure traps the admin in an infinite loading spinner.
  - `AdminCategoriesPage.jsx`, `AdminPaymentsPage.jsx`, and `AdminReviewsPage.jsx` similarly omit `catch` blocks in their initial `load()` functions.
- **Evidence/file location:** [`client/src/pages/admin/AdminAnalyticsPage.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/pages/admin/AdminAnalyticsPage.jsx#L29-L40), [`client/src/pages/admin/AdminCategoriesPage.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/pages/admin/AdminCategoriesPage.jsx#L29-L36), [`client/src/pages/admin/AdminPaymentsPage.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/pages/admin/AdminPaymentsPage.jsx#L14-L28), [`client/src/pages/admin/AdminReviewsPage.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/pages/admin/AdminReviewsPage.jsx#L15-L27).
- **Test performed:** Source-code control-flow audit of all 11 admin pages.
- **Test result:** Confirmed unhandled rejections in 4 admin views and infinite loader lock in `AdminAnalyticsPage`.
- **Risk level:** `Medium`
- **Recommended fix:** Add `catch` handlers with toast notifications, inline error states, and a "Retry" button across all 4 pages, plus a React `ErrorBoundary` wrapping `CustomerLayout` and `AdminLayout`.

#### ARCH-05 — Transactional State Boundaries
- **Status:** `PASS` *(Remediated & Verified in Stage 2)*
- **Requirement:** Multi-document commerce mutations (checkout, cancellation, refund) must be atomic.
- **Current implementation:** *(Stage 2 Fix)* Implemented [`server/utils/dbTransaction.js`](file:///c:/Steve%20Projects/Diora%20Website/server/utils/dbTransaction.js) using `mongoose.startSession()` + `session.withTransaction()` (`majority` read/write concern, transient `WriteConflict` retries, strict `503 MONGO_TRANSACTIONS_UNSUPPORTED` refusal on standalone `mongod`). Checkout, customer/admin cancellation, COD delivery sync, and verified refund updates all run atomically inside transactions.
- **Evidence/file location:** [`server/utils/dbTransaction.js`](file:///c:/Steve%20Projects/Diora%20Website/server/utils/dbTransaction.js), [`server/controllers/paymentAndOrderController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/paymentAndOrderController.js), [`server/services/orderStateService.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/orderStateService.js).
- **Test performed:** Executed Stage 2 automated test suite (`npm --prefix server run test:stage2`) against ephemeral MongoDB 8.0 replica set + live standalone refusal probe.
- **Test result:** `11/11` tests `PASS` (including mid-transaction crash rollback, multi-item HTTP rollback, and live standalone `503` refusal).
- **Risk level:** `Low` *(resolved)*
- **Recommended fix:** Completed in Stage 2.

---

## 3. Feature Verification Results (Phase 2)

> **Test Harness Note:** All 25 workflows below were executed against an isolated ephemeral Express server seeded via `runProductionSeed()` on a disposable local MongoDB database (`diora_audit_qa_tmp`, dropped after testing). Because the live Vercel deployments currently return `404 DEPLOYMENT_NOT_FOUND`, **none** of these workflows pass in live production today (tracked in Section 7).

### 3.1 Customer Workflows

#### CUST-01 — Registration & Login
- **Status:** `PASS`
- **Requirement:** Customers can register (hardcoded `customer` role), sign in with valid credentials, and receive `401` for invalid passwords.
- **Current implementation:** `POST /api/auth/register` validates email and password length (`>=8`), hashes with `bcryptjs` (12 rounds), and issues JWT + `httpOnly` cookie; `POST /api/auth/login` verifies password and `isActive`.
- **Evidence/file location:** [`server/controllers/authController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/authController.js#L38-L98), [`client/src/pages/customer/RegisterPage.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/pages/customer/RegisterPage.jsx), [`client/src/pages/customer/LoginPage.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/pages/customer/LoginPage.jsx).
- **Test performed:** Automated E2E API calls for `POST /api/auth/register`, valid `POST /api/auth/login`, and wrong-password `POST /api/auth/login`.
- **Test result:** Register returned `201` (`role: "customer"`), valid login returned `200`, invalid login returned `401`.
- **Risk level:** `Low`
- **Recommended fix:** Add stronger password complexity rules (upper/lower/digit/symbol) and email verification before full account activation.

#### CUST-02 — Password Recovery
- **Status:** `PARTIAL`
- **Requirement:** Customers can request a password reset email, reset password with a time-limited token, and sign in with the new password.
- **Current implementation:** `POST /api/auth/forgot-password` generates a 32-byte token stored SHA-256 hashed with a 30-minute expiry (`resetPasswordExpire`) and returns a generic response to avoid email enumeration. `POST /api/auth/reset-password` validates the hashed token and updates password. However, SMTP (`EMAIL_USER`/`EMAIL_PASS`) is unset in `server/.env`, so emails only print console previews in production unless configured.
- **Evidence/file location:** [`server/controllers/authController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/authController.js#L176-L232), [`server/services/emailService.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/emailService.js#L6-L50).
- **Test performed:** Executed `POST /api/auth/forgot-password` -> `POST /api/auth/reset-password` -> `POST /api/auth/login` with new password.
- **Test result:** Flow succeeded locally (`forgot=200`, `reset=200`, `relogin=200`), but email delivery was simulated (`[DIORA Email Preview]`). Also does not invalidate pre-existing active JWTs issued before password reset.
- **Risk level:** `High`
- **Recommended fix:** Configure production transactional email (Resend / Postmark / SES / verified SMTP), fail loudly on missing email credentials in production, and increment a `tokenVersion` on password reset to revoke old sessions.

#### CUST-03 — Product Browsing
- **Status:** `PASS`
- **Requirement:** Customers can browse paginated products, best sellers, new arrivals, and full product detail pages by `_id` or `slug`.
- **Current implementation:** `GET /api/products` supports pagination, `bestSeller`/`bestSellers`, `newArrival`/`newArrivals`, `featured`, and `GET /api/products/:id` resolves by ObjectId or slug with 4 related pieces and approved reviews.
- **Evidence/file location:** [`server/controllers/productController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/productController.js#L14-L165).
- **Test performed:** Automated API requests for catalogue (`limit=12`), `bestSeller=true`, `newArrivals=true`, single slug `noor-baroque-pearl-drops-dr-ear-002`, plus headless Chrome rendering of `/`, `/shop`, `/collections`, and `/product/:slug`.
- **Test result:** Returned `total=70`, `best=12`, `new=12`, product detail `200`, and zero console/API errors in Chrome preview.
- **Risk level:** `Low`
- **Recommended fix:** Optimize homepage media loading (see PERF-04).

#### CUST-04 — Search & Filtering
- **Status:** `PARTIAL` *(Stage 3 fixed unescaped regex injection & strict sort/pagination validation; `$text`/Atlas Search optimization remains for performance stage)*
- **Requirement:** Customers can search products and filter by category, price range, availability, customisable flag, tag, and sort order safely and performantly.
- **Current implementation:** *(Stage 3 Fix)* `GET /api/products` now escapes all user strings passed to `RegExp` (`escapeRegex` on `category`, `tag`, `search`), enforces strict `ALLOWED_PRODUCT_SORTS`, `ALLOWED_AVAILABILITY`, bounded pagination (`1..100`), and strict numeric `minPrice`/`maxPrice` validation. Remaining gap: `search` still performs a regex `$or` scan instead of utilizing a `$text` or Atlas Search index.
- **Evidence/file location:** [`server/controllers/productController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/productController.js#L18-L165), [`server/utils/validation.js`](file:///c:/Steve%20Projects/Diora%20Website/server/utils/validation.js).
- **Test performed:** Baseline `explain('executionStats')` + Stage 3 Tests `20`, `25`, and `26` (catastrophic ReDoS pattern, NoSQL operator query, excessive pagination, unsafe sort fields).
- **Test result:** ReDoS pattern escaped safely (`200` in `~10ms`), invalid sort/pagination/NoSQL queries cleanly rejected (`400`); full-scan text-search optimization still pending (`PERF-05`).
- **Risk level:** `Low` *(security fixed; search scaling optimization deferred)*
- **Recommended fix:** Switch `search` to MongoDB `$text` search or Atlas Search in the performance stage.

#### CUST-05 — Wishlist
- **Status:** `PASS`
- **Requirement:** Signed-in customers can toggle, list, and delete wishlisted products.
- **Current implementation:** `Wishlist` one-per-user collection with `/api/wishlist`, `/api/wishlist/toggle/:productId`, and `DELETE /api/wishlist/:productId`.
- **Evidence/file location:** [`server/controllers/wishlistController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/wishlistController.js), [`client/src/context/WishlistContext.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/context/WishlistContext.jsx).
- **Test performed:** Executed toggle add -> fetch list -> remove item via API.
- **Test result:** `add=200`, `count=1`, `del=200`.
- **Risk level:** `Low`
- **Recommended fix:** None blocking.

#### CUST-06 — Cart Persistence & Guest-to-User Sync
- **Status:** `PASS`
- **Requirement:** Guests maintain a browser cart that merges into MongoDB upon login; quantities validate against live stock and return authoritative server-calculated totals.
- **Current implementation:** `CartContext` stores guest cart in `localStorage` (`diora_guest_cart`) and calls `POST /api/cart/sync` on sign-in; all cart CRUD calls `calculateAuthoritativeOrderTotals()`.
- **Evidence/file location:** [`server/controllers/cartController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/cartController.js), [`client/src/context/CartContext.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/context/CartContext.jsx).
- **Test performed:** Tested `POST /api/cart/sync`, `POST /api/cart/items`, `PUT /api/cart/items/:itemId`, and `GET /api/cart`.
- **Test result:** All returned `200`; `items=3`, `subtotal=7250`, accurate shipping/GST computation, and cart cleared after successful checkout.
- **Risk level:** `Low`
- **Recommended fix:** None blocking.

#### CUST-07 — Coupons
- **Status:** `PASS`
- **Requirement:** Customers can apply valid active coupons respecting minimum order amount, expiry, discount caps, and usage limits; invalid coupons are rejected.
- **Current implementation:** `POST /api/cart/coupon` and `pricingService.js` validate `isActive`, `expiresAt`, `usageLimit`, `minOrderAmount`, and `maxDiscountAmount`.
- **Evidence/file location:** [`server/services/pricingService.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/pricingService.js#L72-L103).
- **Test performed:** Applied valid coupon `DIORA10` (`10%` off `7250 = 725`) and invalid code `INVALID999`.
- **Test result:** `DIORA10` returned `200` (`discount=725`), invalid coupon returned `400`. *(Note: concurrent `usageLimit` TOCTOU race is tracked in DB-03.)*
- **Risk level:** `Low`
- **Recommended fix:** Add atomic `$inc` with `usageLimit` precondition during checkout (see DB-03).

#### CUST-08 — Checkout & Saved Addresses
- **Status:** `PASS`
- **Requirement:** Customers can create/select saved shipping addresses and review server-authoritative order totals before payment.
- **Current implementation:** `POST /api/addresses` auto-defaults first address; `CheckoutPage.jsx` supports saved or inline addresses and forwards address + notes to `/payment/demo`.
- **Evidence/file location:** [`server/controllers/addressController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/addressController.js), [`client/src/pages/customer/CheckoutPage.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/pages/customer/CheckoutPage.jsx).
- **Test performed:** Created saved address (`POST /api/addresses`) and checked out using `addressId`.
- **Test result:** Address creation returned `201` (`isDefault: true`), checkout resolved shipping address cleanly.
- **Risk level:** `Low`
- **Recommended fix:** Add Indian PIN code format validation (`^\d{6}$`) and phone validation on address creation.

#### CUST-09 — Simulated Payments
- **Status:** `PARTIAL`
- **Requirement:** Demo sandbox cleanly simulates UPI/Card/COD success, failures, and cancellations while rejecting sensitive financial inputs (`cvv`, `upiPin`, `realCardNumber`). *(Not a substitute for a real payment gateway — see PAY-01.)*
- **Current implementation:** `POST /api/payments/simulate` enforces demo guardrail (`400`), records failed/cancelled attempts without clearing cart (`200`), and processes UPI/Card/COD confirmations (`201`).
- **Evidence/file location:** [`server/controllers/paymentAndOrderController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/paymentAndOrderController.js#L107-L267), [`client/src/pages/customer/DemoPaymentGatewayPage.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/pages/customer/DemoPaymentGatewayPage.jsx).
- **Test performed:** Tested guardrail (`cvv: '123'`), `DECLINED`, `CANCELLED`, `UPI SUCCESS` with client-tampered price injection (`totalAmount: 1`), and `COD`.
- **Test result:** Guardrail returned `400`, fail/cancel returned `200` and preserved all 3 cart items, tampered price was ignored (`paidTotal=6721 === expected 6721`), COD returned `201` (`paymentStatus: 'pending'`). **Marked `PARTIAL`** because it is strictly a demo simulator lacking idempotency and live gateway settlement.
- **Risk level:** `Critical`
- **Recommended fix:** Integrate a live payment gateway (Razorpay / Stripe) with webhook verification and `Idempotency-Key` support (see Section 5).

#### CUST-10 — Order Creation
- **Status:** `PASS`
- **Requirement:** Confirmed payment/COD persists immutable item snapshots, shipping address, authoritative pricing, `Order` number (`DIORA-YYYY-XXXXXX`), `Payment` reference, and clears the cart.
- **Current implementation:** `Order.create` snapshots item price/SKU/title/image, appends initial `statusHistory`, links `payment`, and clears `Cart`.
- **Evidence/file location:** [`server/controllers/paymentAndOrderController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/paymentAndOrderController.js#L205-L255), [`server/models/Order.js`](file:///c:/Steve%20Projects/Diora%20Website/server/models/Order.js).
- **Test performed:** Verified order creation for UPI and COD orders, checked `GET /api/cart` post-checkout and `GET /api/orders/my-orders`.
- **Test result:** Order returned `201`, cart cleared (`items: []`), order visible in customer order history. *(Duplicate order idempotency & transaction gaps tracked in PAY-02 and DB-02.)*
- **Risk level:** `Medium`
- **Recommended fix:** Enforce idempotency keys and MongoDB transactions.

#### CUST-11 — Order Cancellation
- **Status:** `PASS` *(Remediated & Verified in Stage 2)*
- **Requirement:** Customers can cancel `pending`/`confirmed` orders safely, queue refunds without fabricating unverified refund completion, and restore stock + availability exactly once.
- **Current implementation:** *(Stage 2 Fix)* `PATCH /api/orders/:id/cancel` delegates to `cancelOrderTransactional()` inside `runInTransaction()`, enforcing atomic conditional state claim (`inventoryRestored: { $ne: true }`), moving paid orders to `refund_pending` across both `Order` and `Payment`, and restoring stock/availability via atomic pipeline update (`made_to_order`-safe).
- **Evidence/file location:** [`server/services/orderStateService.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/orderStateService.js), [`server/services/inventoryService.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/inventoryService.js).
- **Test performed:** Stage 2 Tests `4`, `5`, and `9` (5 concurrent cancels, `out_of_stock` recovery + repurchase, `made_to_order` preservation, non-owner `404`, `processing` rejection `400`).
- **Test result:** `PASS` — 1/5 concurrent cancels succeeded (`4` rejected `409`), stock restored once, OOS recovered to `low_stock`, `made_to_order` stock stayed `0`, `Order` & `Payment` synced to `refund_pending`.
- **Risk level:** `Low` *(resolved)*
- **Recommended fix:** Completed in Stage 2.

#### CUST-12 — Custom Design Requests & Designer Messaging
- **Status:** `PASS`
- **Requirement:** Customers (or guests) can submit bespoke design briefs, list their requests, exchange messages with designers, and approve/decline quotations.
- **Current implementation:** `POST /api/custom-orders`, `GET /api/custom-orders/my-requests`, `POST /api/custom-orders/:id/messages`, and `PATCH /api/custom-orders/:id/decision`.
- **Evidence/file location:** [`server/controllers/customOrderController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/customOrderController.js), [`client/src/pages/customer/CustomDesignsPage.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/pages/customer/CustomDesignsPage.jsx).
- **Test performed:** Submitted multipart custom design request, fetched `/my-requests`, sent customer message, received admin quotation, and submitted `decision: 'approved'`.
- **Test result:** `create=201`, `imgs=1`, `msg=200`, `afterDecision=Approved`.
- **Risk level:** `Low`
- **Recommended fix:** Add rate limiting on guest `POST /api/custom-orders` to prevent inquiry/upload spam.

#### CUST-13 — Reference Image Uploads
- **Status:** `PARTIAL` *(Stage 3 fixed binary upload security & traversal protection; external Cloudinary credentials still required for serverless production)*
- **Requirement:** Reference images (up to 5 JPEG/PNG/WEBP, 5 MB each) upload reliably and persist across serverless invocations with strict file validation.
- **Current implementation:** *(Stage 3 Fix)* Enforces `preservePath: true` traversal/double-extension blocking, binary magic-byte + dimension/pixel-limit + HTML/SVG/script polyglot inspection (`imageValidator.js`), cryptographic filenames, automatic temp-file cleanup, and sandboxed `/uploads` headers. However, Cloudinary credentials remain unconfigured locally, so direct serverless uploads will return `503` until Cloudinary env vars are provisioned (`INFRA-03`).
- **Evidence/file location:** [`server/middleware/uploadMiddleware.js`](file:///c:/Steve%20Projects/Diora%20Website/server/middleware/uploadMiddleware.js), [`server/utils/imageValidator.js`](file:///c:/Steve%20Projects/Diora%20Website/server/utils/imageValidator.js).
- **Test performed:** Stage 3 Tests `29–34` (spoofed `.jpg`, SVG/HTML/polyglot, `>5 MB`, truncated PNG, authentic `1x1` PNG + headers, unauthorized uploads, path traversal).
- **Test result:** All 6 upload security tests `PASS` locally; serverless persistence remains `BLOCKED` on external Cloudinary credentials (`INFRA-03`).
- **Risk level:** `Medium` *(security resolved; external Cloudinary provisioning required before launch)*
- **Recommended fix:** Provision Cloudinary credentials in production environment variables before deployment.

#### CUST-14 — Customer Dashboard (Profile, Orders, Reviews, Addresses, Wishlist, Bespoke)
- **Status:** `PASS`
- **Requirement:** Customers can update profile details, view order history, manage addresses/wishlist/bespoke requests, and submit verified product reviews (1 per product).
- **Current implementation:** `AccountDashboardPage.jsx` integrates 5 tabs; `POST /api/reviews` sets `isVerifiedPurchase` from delivered/confirmed orders and enforces compound unique index `{ product: 1, user: 1 }`.
- **Evidence/file location:** [`client/src/pages/customer/AccountDashboardPage.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/pages/customer/AccountDashboardPage.jsx), [`server/controllers/reviewController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/reviewController.js).
- **Test performed:** Executed `PUT /api/auth/profile`, `GET /api/orders/my-orders`, `POST /api/reviews`, and duplicate `POST /api/reviews`.
- **Test result:** `profile=200`, `orders=3`, review `create=201` (`verifiedPurchase=true`), duplicate review rejected with `409`.
- **Risk level:** `Low`
- **Recommended fix:** Add account data export and self-service account deletion for DPDP Act compliance (see Section 9).

---

### 3.2 Admin Workflows

#### ADM-01 — Admin Login & RBAC Enforcement
- **Status:** `PASS`
- **Requirement:** Only accounts with `role: 'admin'` can access `/api/admin/*` and `/admin/*`; customer tokens must be rejected with `403`.
- **Current implementation:** `server/routes/adminRoutes.js` mounts `router.use(protect, authorize('admin'))`; frontend `ProtectedRoute` enforces `adminOnly`.
- **Evidence/file location:** [`server/routes/adminRoutes.js`](file:///c:/Steve%20Projects/Diora%20Website/server/routes/adminRoutes.js#L35), [`server/middleware/authMiddleware.js`](file:///c:/Steve%20Projects/Diora%20Website/server/middleware/authMiddleware.js#L64-L72).
- **Test performed:** Requested `GET /api/admin/dashboard` with customer JWT, then logged in as seeded admin and retried.
- **Test result:** Customer token received `403 Forbidden`; admin login returned `200` and granted dashboard access.
- **Risk level:** `Low`
- **Recommended fix:** Remove the public `/admin/login` link from storefront `Footer.jsx` and add MFA / admin audit logging.

#### ADM-02 — Dashboard KPIs & Recharts Analytics
- **Status:** `PARTIAL`
- **Requirement:** Live dashboard KPIs and MongoDB aggregation charts return accurate metrics and handle API errors gracefully.
- **Current implementation:** `GET /api/admin/dashboard` and `GET /api/admin/analytics` compute revenue, AOV, counts, low-stock alerts, 12-month trend, category/payment breakdowns, and top 8 best sellers. Frontend `AdminAnalyticsPage.jsx` lacks error handling (`ARCH-04`).
- **Evidence/file location:** [`server/controllers/adminController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/adminController.js#L15-L147), [`client/src/pages/admin/AdminAnalyticsPage.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/pages/admin/AdminAnalyticsPage.jsx#L29-L40).
- **Test performed:** Queried `GET /api/admin/dashboard` and `GET /api/admin/analytics` after test orders.
- **Test result:** Both returned `200` (`products=70`, `revenue=2730`), accurate aggregation payloads; frontend error state bug confirmed in source.
- **Risk level:** `Medium`
- **Recommended fix:** Add `catch` + error fallback UI in `AdminAnalyticsPage.jsx`.

#### ADM-03 — Product CRUD
- **Status:** `PASS`
- **Requirement:** Admins can create, update, and delete products with SKU uniqueness and validation.
- **Current implementation:** `POST/PUT/DELETE /api/products` guarded by `protect, authorize('admin')`.
- **Evidence/file location:** [`server/controllers/productController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/productController.js#L167-L344).
- **Test performed:** Created a product (`POST`), updated stock/price (`PUT`), and permanently deleted it (`DELETE`).
- **Test result:** `create=201`, `update=200` (`availability: 'low_stock'`), `delete=200`. *(Note: `deleteProduct` does not purge orphaned Cloudinary/disk images — tracked in DB-09.)*
- **Risk level:** `Medium`
- **Recommended fix:** Delete associated Cloudinary `publicId` assets when a product or image is deleted, or switch to soft-delete (`isActive: false`) to protect historical order references.

#### ADM-04 — Category CRUD
- **Status:** `PASS`
- **Requirement:** Admins can create, update, and delete categories while blocking deletion of categories with linked products.
- **Current implementation:** `deleteCategory` checks `Product.countDocuments({ category }) > 0` before deleting.
- **Evidence/file location:** [`server/controllers/categoryController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/categoryController.js).
- **Test performed:** Attempted deleting populated `Earrings` category (`400`), then created, updated, and deleted a test category.
- **Test result:** `linkedGuard=400`, `create=201`, `update=200`, `delete=200`.
- **Risk level:** `Low`
- **Recommended fix:** Add `catch` error handling in `AdminCategoriesPage.jsx`.

#### ADM-05 — Customer Management
- **Status:** `PASS`
- **Requirement:** Admins can search customers, inspect spend/order history, and suspend/reactivate accounts with immediate session denial.
- **Current implementation:** `GET /api/admin/customers`, `GET /api/admin/customers/:id`, and `PATCH /api/admin/customers/:id/status`; `protect` checks `user.isActive` on every authenticated request.
- **Evidence/file location:** [`server/controllers/adminController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/adminController.js#L265-L345), [`server/middleware/authMiddleware.js`](file:///c:/Steve%20Projects/Diora%20Website/server/middleware/authMiddleware.js#L40-L42).
- **Test performed:** Listed customers, fetched detail, suspended test customer (`isActive: false`), called `GET /api/auth/me` with customer's active JWT, then reactivated.
- **Test result:** `list=1`, suspended customer immediately blocked with `403`, reactivation succeeded (`200`).
- **Risk level:** `Low`
- **Recommended fix:** Add pagination to `GET /api/admin/customers` (currently loads all customers + runs an unbounded `Order.aggregate` across the entire orders collection).

#### ADM-06 — Inventory Updates
- **Status:** `PASS`
- **Requirement:** Updating product stock syncs `availability` (`out_of_stock`, `low_stock`, `in_stock`) accurately.
- **Current implementation:** `Product.pre('save')` hook recalculates `availability` whenever `product.save()` runs (used by `updateProduct`).
- **Evidence/file location:** [`server/models/Product.js`](file:///c:/Steve%20Projects/Diora%20Website/server/models/Product.js#L186-L199).
- **Test performed:** Updated test product stock to `3` via `PUT /api/products/:id`.
- **Test result:** Returned `200` with `availability: 'low_stock'`. *(Note: `findByIdAndUpdate` paths in cancel/rollback bypass `pre('save')` — tracked in DB-05.)*
- **Risk level:** `Medium`
- **Recommended fix:** Centralize stock + availability updates into a single helper used across checkout, cancellation, rollback, and admin updates.

#### ADM-07 — Order Management (Status State Machine, Tracking, COD & Cancellation)
- **Status:** `PASS` *(Remediated & Verified in Stage 2)*
- **Requirement:** Admins can progress order status via valid state transitions, attach courier/tracking info, auto-mark delivered COD orders `paid`, and consistently restore inventory + queue `refund_pending` when cancelling a paid order.
- **Current implementation:** *(Stage 2 Fix)* `PATCH /api/admin/orders/:id/status` delegates to `updateAdminOrderTransactional()`, enforcing `ALLOWED_ORDER_TRANSITIONS`, routing cancellations to `cancelOrderTransactional()` (atomic stock restore + `refund_pending` sync on both `Order` and `Payment`), rejecting unverified `paymentStatus: 'refunded'` overrides (`400`), and transactionally syncing COD delivery (`paid`/`success`) with full `statusHistory`.
- **Evidence/file location:** [`server/services/orderStateService.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/orderStateService.js), [`server/controllers/adminController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/adminController.js#L212-L236).
- **Test performed:** Stage 2 Tests `8` and `9` (admin cancel paid order, repeat cancel `409`, unverified refund `400`, verified refund `200`, COD delivered sync, invalid transition rejections `400`/`409`).
- **Test result:** `PASS` across all state-machine, refund-guard, inventory, and payment-sync assertions.
- **Risk level:** `Low` *(resolved)*
- **Recommended fix:** Completed in Stage 2.

#### ADM-08 — Custom Quotations
- **Status:** `PASS`
- **Requirement:** Admins can issue quotations with amount/days/breakdown, update custom request stages, and reply in customer message threads.
- **Current implementation:** `PATCH /api/admin/custom-orders/:id` transitions `Submitted` to `Quotation Sent`, saves quotation metadata, and triggers email notification.
- **Evidence/file location:** [`server/controllers/adminController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/adminController.js#L365-L420).
- **Test performed:** Issued quotation (`amount: 6800`, `estimatedDays: 14`) via `PATCH /api/admin/custom-orders/:id`.
- **Test result:** Returned `200`, transitioned to `Quotation Sent`, and allowed customer approval (`Approved`).
- **Risk level:** `Low`
- **Recommended fix:** Integrate quotation-to-checkout payment conversion once live payment gateway is added.

#### ADM-09 — Payment Ledger
- **Status:** `PARTIAL`
- **Requirement:** Admins can inspect, filter, paginate, and reconcile all payment transactions.
- **Current implementation:** `GET /api/admin/payments` returns only the latest 100 payments (`limit(100)`) with no pagination, no CSV/accounting export, and no gateway reconciliation status; `AdminPaymentsPage.jsx` omits `catch` handling.
- **Evidence/file location:** [`server/controllers/adminController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/adminController.js#L430-L447), [`client/src/pages/admin/AdminPaymentsPage.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/pages/admin/AdminPaymentsPage.jsx#L14-L28).
- **Test performed:** Queried `GET /api/admin/payments`.
- **Test result:** Returned `200` (`payments=6`), but hardcoded `100`-record ceiling prevents viewing older ledger entries in production.
- **Risk level:** `Medium`
- **Recommended fix:** Add pagination, date-range filters, CSV export, and real gateway payout/reconciliation fields.

#### ADM-10 — Review Moderation
- **Status:** `PASS`
- **Requirement:** Admins can list, approve/hide, and delete reviews while recalculating `Product.ratingsAverage` and `ratingsCount`.
- **Current implementation:** `GET/PATCH/DELETE /api/admin/reviews` invokes `Review.recalculateProductRating()`.
- **Evidence/file location:** [`server/controllers/adminController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/adminController.js#L449-L485).
- **Test performed:** Listed reviews, toggled `isApproved: false`, and deleted test review.
- **Test result:** All returned `200`. *(Note: also limited to latest 100 reviews without pagination; add `catch` in `AdminReviewsPage.jsx`.)*
- **Risk level:** `Low`
- **Recommended fix:** Add pagination and frontend error handling.

#### ADM-11 — Store Settings & Coupon CRUD
- **Status:** `PASS`
- **Requirement:** Admins can view/update singleton store settings (shipping thresholds, GST rate, banners) and manage coupons without allowing client manipulation of `usedCount`.
- **Current implementation:** `PUT /api/admin/settings` allowlists editable fields; `POST/PUT/DELETE /api/admin/coupons` manages coupons safely.
- **Evidence/file location:** [`server/controllers/adminController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/adminController.js#L487-L528).
- **Test performed:** Executed `GET/PUT /api/admin/settings` and `POST/PUT/DELETE /api/admin/coupons` (attempting to overwrite `usedCount: 999` on update).
- **Test result:** Settings updated (`200`), coupon CRUD succeeded (`201`/`200`/`200`), `usedCount` remained protected (`0`).
- **Risk level:** `Low`
- **Recommended fix:** Validate `taxRate` (`0..28`) and non-negative shipping thresholds explicitly in controller before saving.

---

## 4. Security Findings (Phase 3)

#### SEC-01 — JWT Implementation, Server-Side Revocation & Browser Storage
- **Status:** `PASS` *(Remediated & Verified in Stage 3)*
- **Requirement:** JWTs must pin strong signing algorithms, avoid XSS-exposed `localStorage` in browsers, and enforce server-side revocation on logout, password change, password reset, and account suspension.
- **Current implementation:** *(Stage 3 Fix)* Pinned `HS256` algorithm, `iss: 'diora-api'`, `aud: 'diora-client'`, random `jti`, and `tv` (`tokenVersion`) in [`server/middleware/authMiddleware.js`](file:///c:/Steve%20Projects/Diora%20Website/server/middleware/authMiddleware.js); created TTL-indexed [`server/models/RevokedToken.js`](file:///c:/Steve%20Projects/Diora%20Website/server/models/RevokedToken.js) checked on every authenticated request; bumped `User.tokenVersion` on password reset/change/suspension; removed all `localStorage` JWT persistence from [`client/src/context/AuthContext.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/context/AuthContext.jsx), [`client/src/pages/customer/ResetPasswordPage.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/pages/customer/ResetPasswordPage.jsx), and [`client/src/services/api.js`](file:///c:/Steve%20Projects/Diora%20Website/client/src/services/api.js).
- **Evidence/file location:** [`server/middleware/authMiddleware.js`](file:///c:/Steve%20Projects/Diora%20Website/server/middleware/authMiddleware.js), [`server/models/RevokedToken.js`](file:///c:/Steve%20Projects/Diora%20Website/server/models/RevokedToken.js), [`server/models/User.js`](file:///c:/Steve%20Projects/Diora%20Website/server/models/User.js), [`client/src/context/AuthContext.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/context/AuthContext.jsx).
- **Test performed:** Stage 3 Tests `1–10` (expired, invalid signature, tampered payload, `alg: none` & `HS512`, logout reuse via Bearer & cookie, password reset/change old-token reuse, bcrypt cost 12, response secrecy) + production `client/dist/` bundle scan.
- **Test result:** `10/10` auth security tests `PASS`; `0` `localStorage` token writes in `client/dist/`.
- **Risk level:** `Low` *(resolved)*
- **Recommended fix:** Completed in Stage 3.

#### SEC-02 — Cookie Configuration
- **Status:** `PASS` *(Remediated & Verified in Stage 3)*
- **Requirement:** Auth cookies must use `HttpOnly`, `Secure`, safe `SameSite`, and dynamically synchronized lifetimes.
- **Current implementation:** *(Stage 3 Fix)* `diora_token` sets `httpOnly: true`, `secure: isProd || sameSite === 'none'`, configurable `COOKIE_SAME_SITE` defaulting to `'lax'`, and dynamic `maxAge` parsed from `JWT_EXPIRE`; paired with `diora_csrf` double-submit cookie.
- **Evidence/file location:** [`server/controllers/authController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/authController.js), [`server/middleware/csrfMiddleware.js`](file:///c:/Steve%20Projects/Diora%20Website/server/middleware/csrfMiddleware.js).
- **Test performed:** Stage 3 Test `6` verifying `Set-Cookie` attributes (`HttpOnly`, `SameSite=Lax`, paired `diora_csrf`, cleared on logout).
- **Test result:** `PASS`.
- **Risk level:** `Low` *(resolved; prefer unified same-site deployment post-Stage 7 so `SameSite=Lax` remains active)*
- **Recommended fix:** Completed in Stage 3.

#### SEC-03 — CSRF Protection
- **Status:** `PASS` *(Remediated & Verified in Stage 3)*
- **Requirement:** All state-changing routes accepting cookie-based authentication must enforce CSRF protection (anti-CSRF token + Origin validation).
- **Current implementation:** *(Stage 3 Fix)* Implemented [`server/middleware/csrfMiddleware.js`](file:///c:/Steve%20Projects/Diora%20Website/server/middleware/csrfMiddleware.js) validating `diora_csrf` cookie against `X-CSRF-Token` header via `crypto.timingSafeEqual` plus `Origin` allowlist check on all cookie-authenticated `POST`/`PUT`/`PATCH`/`DELETE` requests; [`client/src/services/api.js`](file:///c:/Steve%20Projects/Diora%20Website/client/src/services/api.js) automatically sends `X-CSRF-Token`; [`server/app.js`](file:///c:/Steve%20Projects/Diora%20Website/server/app.js) also rejects `text/plain` mutating bodies (`415`).
- **Evidence/file location:** [`server/middleware/csrfMiddleware.js`](file:///c:/Steve%20Projects/Diora%20Website/server/middleware/csrfMiddleware.js), [`server/app.js`](file:///c:/Steve%20Projects/Diora%20Website/server/app.js), [`client/src/services/api.js`](file:///c:/Steve%20Projects/Diora%20Website/client/src/services/api.js).
- **Test performed:** Stage 3 Tests `6` and `27` (cookie mutation without CSRF -> `403`, wrong CSRF -> `403`, valid CSRF -> `200`, `text/plain` -> `415`).
- **Test result:** `PASS`.
- **Risk level:** `Low` *(resolved)*
- **Recommended fix:** Completed in Stage 3.

#### SEC-04 — XSS Protection, Frontend CSP & HTML Escaping in Outbound Emails
- **Status:** `PASS` *(Remediated & Verified Locally in Stage 1 & Stage 3; live CDN header verification pending post-Stage-7 deploy)*
- **Requirement:** Prevent DOM XSS in React, enforce strict Content-Security-Policy headers on frontend HTML, and escape untrusted user inputs before embedding into HTML emails.
- **Current implementation:**
  - Zero `dangerouslySetInnerHTML`, `innerHTML`, `eval()`, or `document.write()` sinks in `client/src/`.
  - Frontend CSP, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, and `Permissions-Policy` configured in `vercel.json`, `client/vercel.json`, and `client/nginx.conf` (Stage 1).
  - *(Stage 3 Fix)* All interpolated values in [`server/services/emailService.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/emailService.js) are escaped via `escapeHtml()`, `/uploads` serves `CSP: default-src 'none'; sandbox` + `nosniff`, and Helmet enforces `frameguard: deny` + `referrerPolicy`.
- **Evidence/file location:** [`server/services/emailService.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/emailService.js), [`server/utils/validation.js`](file:///c:/Steve%20Projects/Diora%20Website/server/utils/validation.js), [`server/app.js`](file:///c:/Steve%20Projects/Diora%20Website/server/app.js), [`client/vercel.json`](file:///c:/Steve%20Projects/Diora%20Website/client/vercel.json), [`client/nginx.conf`](file:///c:/Steve%20Projects/Diora%20Website/client/nginx.conf).
- **Test performed:** Stage 3 Tests `30`, `32`, and `40` + DOM XSS scan.
- **Test result:** `PASS` locally (escaped `<script>` payloads, sandboxed `/uploads` headers, Helmet headers verified).
- **Risk level:** `Low` *(re-verify live headers upon fresh deployment)*
- **Recommended fix:** Completed in Stage 1 & Stage 3.

#### SEC-05 — NoSQL Injection, Prototype Pollution & Regular Expression Safety
- **Status:** `PASS` *(Remediated & Verified in Stage 3)*
- **Requirement:** Reject MongoDB operator injection (`$gt`, `$ne`, `$where`), block prototype pollution (`__proto__`, `constructor`), and escape all user-supplied strings passed to `RegExp`.
- **Current implementation:** *(Stage 3 Fix)* [`server/middleware/sanitizeMiddleware.js`](file:///c:/Steve%20Projects/Diora%20Website/server/middleware/sanitizeMiddleware.js) explicitly rejects (`400`) prototype-pollution keys and `$`/`.`/`\0` operator keys across `req.body`, `req.query`, and `req.params`; [`server/controllers/productController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/productController.js) and [`server/controllers/adminController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/adminController.js) apply `escapeRegex()` on every regex search (`category`, `tag`, `search`).
- **Evidence/file location:** [`server/middleware/sanitizeMiddleware.js`](file:///c:/Steve%20Projects/Diora%20Website/server/middleware/sanitizeMiddleware.js), [`server/utils/validation.js`](file:///c:/Steve%20Projects/Diora%20Website/server/utils/validation.js), [`server/controllers/productController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/productController.js).
- **Test performed:** Stage 3 Tests `20` and `22` (`$ne`/`$gt` login & query, catastrophic ReDoS search string, `__proto__` & `constructor.prototype` payloads).
- **Test result:** `PASS` — all injection and prototype pollution payloads rejected (`400`), `({}).stage3Polluted === undefined`, ReDoS regex returned `200` in `~10ms`.
- **Risk level:** `Low` *(resolved)*
- **Recommended fix:** Completed in Stage 3.

#### SEC-06 — API Rate Limiting
- **Status:** `PARTIAL` *(Stage 3 granular limiters & hook `PASS` locally; External Redis/Upstash distributed store required before serverless production launch)*
- **Requirement:** Enforce durable, distributed rate limiting across public APIs, authentication endpoints, password reset, checkout, uploads, and guest forms.
- **Current implementation:** *(Stage 3 Fix)* Implemented 10 granular per-endpoint rate limiters in [`server/middleware/rateLimitMiddleware.js`](file:///c:/Steve%20Projects/Diora%20Website/server/middleware/rateLimitMiddleware.js) (`login: 15/15m`, `register: 10/15m`, `reset: 8/15m`, `publicForm: 20/15m`, `search: 120/15m`, `coupon: 30/15m`, `checkout: 30/15m`, `upload: 25/15m`, `admin: 300/15m`, `global: 800/15m`), added `setRateLimitStoreFactory()` distributed store hook, and documented `UPSTASH_REDIS_REST_URL`/`REDIS_URL` with an explicit serverless warning when running on `MemoryStore`.
- **Evidence/file location:** [`server/middleware/rateLimitMiddleware.js`](file:///c:/Steve%20Projects/Diora%20Website/server/middleware/rateLimitMiddleware.js), [`server/routes/`](file:///c:/Steve%20Projects/Diora%20Website/server/routes/).
- **Test performed:** Stage 3 Tests `8` (16th failed login -> `429`) and `35` (21st contact form submission -> `429` with `draft-7` `RateLimit` headers).
- **Test result:** Local single-instance rate limiting `PASS`; remains `PARTIAL` because serverless deployments still require provisioning an external Redis/Upstash store so counters persist across instances.
- **Risk level:** `Medium` *(external Redis/Upstash provisioning required for serverless production)*
- **Recommended fix:** Attach Upstash Redis / Redis via `setRateLimitStoreFactory()` before production serverless launch.

#### SEC-07 — CORS Configuration
- **Status:** `PASS` *(Re-verified in Stage 3)*
- **Requirement:** Restrict cross-origin credentialed requests to explicit trusted origins; never allow wildcard `*` or `null` with `credentials: true`.
- **Current implementation:** `getAllowedOrigins()` and `app.js` CORS callback strictly exclude `*` and `null`, omit `DEV_ORIGINS` in production, and allow `X-CSRF-Token` + `Idempotency-Key` headers only for allowlisted origins.
- **Evidence/file location:** [`server/app.js`](file:///c:/Steve%20Projects/Diora%20Website/server/app.js#L43-L68), [`server/config/env.js`](file:///c:/Steve%20Projects/Diora%20Website/server/config/env.js#L28-L62).
- **Test performed:** Stage 3 Tests `36` and `37` (disallowed origin GET & OPTIONS, wildcard `*` and `null` origin rejection even when injected into `CLIENT_URL`, allowlisted origin credentialed check).
- **Test result:** `PASS`.
- **Risk level:** `Low`
- **Recommended fix:** Completed; set exact production `CLIENT_URL` during post-Stage-7 fresh deployment.

#### SEC-08 — File Upload Validation & Safe Serving
- **Status:** `PASS` *(Remediated & Verified in Stage 3)*
- **Requirement:** Reject spoofed, polyglot, oversized, malformed, and path-traversal uploads via binary magic-byte and image-header verification, clean up failed files, and serve static uploads non-executably.
- **Current implementation:** *(Stage 3 Fix)* Enabled `preservePath: true` + `assertSafeOriginalName` (blocking traversal, null bytes, bad extensions, and dangerous double extensions), 16-byte cryptographic filenames, post-Multer [`server/utils/imageValidator.js`](file:///c:/Steve%20Projects/Diora%20Website/server/utils/imageValidator.js) validating JPEG/PNG/WEBP magic bytes + parsed header dimensions (`<= 8000x8000`, `<= 40 MP`) + absence of PE/ELF/HTML/SVG/`<script>`/`<?php` polyglots, immediate `cleanupUploadedFiles()` on failure, and `/uploads` headers (`nosniff`, `CSP: default-src 'none'; sandbox`, `noopen`, `dotfiles: 'deny'`).
- **Evidence/file location:** [`server/middleware/uploadMiddleware.js`](file:///c:/Steve%20Projects/Diora%20Website/server/middleware/uploadMiddleware.js), [`server/utils/imageValidator.js`](file:///c:/Steve%20Projects/Diora%20Website/server/utils/imageValidator.js), [`server/app.js`](file:///c:/Steve%20Projects/Diora%20Website/server/app.js#L117-L131).
- **Test performed:** Stage 3 Tests `29–34` (spoofed text `.jpg`, `.svg`/`.html`/JPEG+`<script>` polyglot, `>5 MB` `413`, truncated PNG `400`, authentic `1x1` PNG `201` + secure headers, unauthorized `401`/`403`, path traversal `../../evil.jpg`, `..\outside.png`, `shell.php.jpg`, `/uploads/%2e%2e/...`).
- **Test result:** `6/6` upload security tests `PASS` with `0` leftover disk files on rejected uploads.
- **Risk level:** `Low` *(resolved; Cloudinary provisioning for serverless persistence tracked separately in `INFRA-03`)*
- **Recommended fix:** Completed in Stage 3.

#### SEC-09 — Admin RBAC, Resource Ownership (IDOR/BOLA) & Attack Surface Hygiene
- **Status:** `PASS` *(Stage 3 Verified; Admin TOTP MFA & persistent admin audit logs deferred to later operational stage)*
- **Requirement:** Enforce backend RBAC and strict resource ownership across all endpoints; prevent privilege escalation, IDOR, mass assignment, and unnecessary public admin discovery links.
- **Current implementation:** *(Stage 3 Fix)* Verified two-role RBAC (`customer`/`admin`), enforced explicit field allowlists rejecting role/status/price/usedCount mass assignment (`400`), enforced owner-scoped access on orders, payments, addresses, carts, wishlists, and custom orders (including pre-validation ownership check in `respondToQuotation`), and removed the public `/admin/login` link from [`client/src/components/common/Footer.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/components/common/Footer.jsx).
- **Evidence/file location:** [`server/routes/adminRoutes.js`](file:///c:/Steve%20Projects/Diora%20Website/server/routes/adminRoutes.js), [`server/controllers/`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/), [`client/src/components/common/Footer.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/components/common/Footer.jsx).
- **Test performed:** Stage 3 Tests `11–18` and `21` (admin endpoints `401`/`403`, cross-customer order/address/payment/custom-order IDOR, role/price/payment tampering, mass assignment) + `client/dist/` scan.
- **Test result:** `PASS`.
- **Risk level:** `Low` *(core RBAC/IDOR resolved; optional admin MFA & audit trail recommended for post-launch hardening)*
- **Recommended fix:** Add TOTP MFA and admin action audit logs in a future operational stage.

#### SEC-10 — Password Reset Security
- **Status:** `PASS` *(Stage 3 Hardened locally; live transactional email delivery remains tracked in `CUST-02`)*
- **Requirement:** Cryptographically random single-use hashed tokens, short expiry, anti-enumeration responses, strong password policy, escaped email HTML, and full session invalidation after reset.
- **Current implementation:** *(Stage 3 Fix)* Enforces strong password complexity, validates 64-hex token format, increments `user.tokenVersion` to immediately invalidate every prior JWT on password reset or password change, suppresses `devResetUrl` outside `NODE_ENV=development` without SMTP, and HTML-escapes reset email fields.
- **Evidence/file location:** [`server/controllers/authController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/authController.js#L261-L325), [`server/services/emailService.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/emailService.js).
- **Test performed:** Stage 3 Test `7` (forgot-password suppression of `devResetUrl`, reset-password bumping `tokenVersion`, prior JWT rejected `401`, replay of reset token rejected `400`, password update invalidating old session).
- **Test result:** `PASS`.
- **Risk level:** `Low` *(configure explicit `CLIENT_URL` and production SMTP during launch)*
- **Recommended fix:** Completed in Stage 3; provision SMTP in `CUST-02`.

#### SEC-11 — Environment Secrets & Docker Image Secret Leakage
- **Status:** `PASS` *(Repo & Docker config remediated in Stage 1; prior local Docker image audit `NOT VERIFIED` while daemon offline)*
- **Requirement:** Zero secrets committed to Git, strong unique production secrets, and zero secret files copied into Docker images.
- **Current implementation:** *(Stage 1 Fix)* Created root [`.dockerignore`](file:///c:/Steve%20Projects/Diora%20Website/.dockerignore), [`server/.dockerignore`](file:///c:/Steve%20Projects/Diora%20Website/server/.dockerignore), and [`client/.dockerignore`](file:///c:/Steve%20Projects/Diora%20Website/client/.dockerignore) excluding `.env`, `.env.*`, `node_modules`, `uploads`, `logs`, `dist`, and `.git`. Replaced wildcard `COPY . .` in both [`server/Dockerfile`](file:///c:/Steve%20Projects/Diora%20Website/server/Dockerfile) and [`client/Dockerfile`](file:///c:/Steve%20Projects/Diora%20Website/client/Dockerfile) with explicit allowlisted runtime source `COPY` directives (double-layer defense-in-depth). Added secret-free runtime validation (`validateRuntimeEnvironment`) in [`server/config/env.js`](file:///c:/Steve%20Projects/Diora%20Website/server/config/env.js) and updated both `.env.example` templates.
- **Evidence/file location:** [`.dockerignore`](file:///c:/Steve%20Projects/Diora%20Website/.dockerignore), [`server/.dockerignore`](file:///c:/Steve%20Projects/Diora%20Website/server/.dockerignore), [`client/.dockerignore`](file:///c:/Steve%20Projects/Diora%20Website/client/.dockerignore), [`server/Dockerfile`](file:///c:/Steve%20Projects/Diora%20Website/server/Dockerfile#L10-L21), [`client/Dockerfile`](file:///c:/Steve%20Projects/Diora%20Website/client/Dockerfile#L8-L11).
- **Test performed:** Verified `.dockerignore` patterns, scanned tracked Git files & `git diff` for leaked credentials (`0` found), and attempted `docker info` to check local image cache (Docker Desktop daemon offline).
- **Test result:** Git & Dockerfile secret protection `PASS`. Because Docker Desktop daemon is offline, pre-existing local Docker images could not be inspected; **rotate `MONGODB_URI` password, `JWT_SECRET`, and `ADMIN_PASSWORD` if any Docker image was ever built or pushed prior to Stage 1.**
- **Risk level:** `Low` *(config resolved; rotate credentials if prior Docker image existed)*
- **Recommended fix:** Purge any pre-Stage-1 local/registry Docker images and rotate credentials if previously built.

#### SEC-12 — Dependency Vulnerabilities
- **Status:** `PASS` *(Remediated & Verified in Stage 3)*
- **Requirement:** Zero high/critical production dependency vulnerabilities across root, server, and client packages.
- **Current implementation:** *(Stage 3 Fix)* Upgraded `client/package.json` `react-router-dom` from `^6.28.1` to `^7.18.7` (resolving `GHSA-wrjc-x8rr-h8h6`, `GHSA-337j-9hxr-rhxg`, `GHSA-7m2v-44vx-v55w`, `GHSA-x8j4-g9rr-8j87`); `server/` and `root` maintain `0` production advisories.
- **Evidence/file location:** [`server/package.json`](file:///c:/Steve%20Projects/Diora%20Website/server/package.json), [`client/package.json`](file:///c:/Steve%20Projects/Diora%20Website/client/package.json#L18).
- **Test performed:** Ran `npm audit --omit=dev`, `npm --prefix server audit --omit=dev`, `npm --prefix client audit`, and `npm --prefix client run build` on `2026-12-06`.
- **Test result:**
  - `root` (`--omit=dev`): **`0 vulnerabilities`** (`PASS`)
  - `server` (`--omit=dev`): **`0 vulnerabilities`** (`PASS`; `2 moderate` dev-only transitive advisories in `nodemon@3.1.14 -> minimatch@10.2.6`, excluded from production installs)
  - `client` (`--omit=dev` & all): **`0 vulnerabilities`** (`PASS`), Vite build `✓ built in 47.93s` (`exit 0`).
- **Risk level:** `Low` *(resolved; track upstream `nodemon` update and future `multer@2.x` migration)*
- **Recommended fix:** Add automated `npm audit` + Dependabot checks in CI during the CI/CD stage.

---

## 5. Payment Findings (Phase 4 — Payment Audit)

> **Stage 4 & 4.1 Update — Razorpay Payment Gateway + Atomic Inventory Reservations Implemented & Automated-Test Verified (Sandbox `NOT VERIFIED`, Production Credentials Not Configured, Scheduled Expiry/Reconciliation Cron Pending):**  
> Stage 4 replaced the demo-only payment layer with a provider-abstracted **Razorpay REST API v1** integration (`POST /api/orders/checkout`, `POST /api/payments/orders`, `POST /api/payments/verify`, raw-body `POST /api/webhooks/razorpay`, `GET /api/payments/orders/:orderId/status`, `POST /api/admin/payments/:id/refund`, `POST /api/admin/payments/:id/reconcile`) and `PaymentCheckoutPage.jsx` (`Checkout.js` SDK). Stage 4.1 audited and eliminated the concurrent final-unit online checkout race by adding unified two-phase atomic inventory reservations (`Product.reservedStock`, `Order.inventoryReservation`, gateway-reconciled expiry release via `POST /api/admin/payments/reservations/release-expired`, and zero-oversell late-capture `manual_review`). Demo simulation (`POST /api/payments/simulate`) is strictly blocked (`403`) in production and `PAYMENT_MODE=live`. All `40/40` Stage 4 tests and `10/10` Stage 4.1 tests pass against an embedded HTTP mock Razorpay server + MongoDB 8.0 replica set; **live Razorpay Test-Mode sandbox execution is `NOT VERIFIED`** (no `rzp_test_*` keys configured locally), scheduled background cron for expiry/reconciliation is pending, production credentials (`rzp_live_*`) are not configured, and external Razorpay merchant KYC remains pending.

#### PAY-01 — Live Payment Gateway Integration & Webhook Verification
- **Status:** `PARTIAL` *(Implemented & Automated-Test Verified in Stage 4; Live Razorpay Sandbox `NOT VERIFIED`; Production Credentials Not Configured; External Merchant KYC Pending)*
- **Requirement:** Production checkout must integrate a PCI-DSS Level 1 / RBI-compliant payment gateway (Razorpay for INR UPI/Cards/Netbanking) with server-created payment orders, cryptographic HMAC callback & webhook signature verification, and server-side capture confirmation.
- **Current implementation:** *(Stage 4 Implementation)* Implemented Razorpay provider abstraction ([`razorpayProvider.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/payments/razorpayProvider.js), [`paymentProvider.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/payments/paymentProvider.js)), server-side order creation (`POST /api/payments/orders`), constant-time HMAC-SHA256 callback verification (`POST /api/payments/verify`), raw-body HMAC-SHA256 webhook handler (`POST /api/webhooks/razorpay` mounted before `express.json()` with `WebhookEvent` unique deduplication), strict demo prohibition (`403`) in production, startup/readiness secret validation, and Razorpay `Checkout.js` integration ([`PaymentCheckoutPage.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/pages/customer/PaymentCheckoutPage.jsx)) + CSP updates.
- **Evidence/file location:** [`server/services/payments/razorpayProvider.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/payments/razorpayProvider.js), [`server/services/payments/paymentService.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/payments/paymentService.js), [`server/models/WebhookEvent.js`](file:///c:/Steve%20Projects/Diora%20Website/server/models/WebhookEvent.js), [`server/routes/webhookRoutes.js`](file:///c:/Steve%20Projects/Diora%20Website/server/routes/webhookRoutes.js), [`server/config/paymentConfig.js`](file:///c:/Steve%20Projects/Diora%20Website/server/config/paymentConfig.js), [`client/src/pages/customer/PaymentCheckoutPage.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/pages/customer/PaymentCheckoutPage.jsx).
- **Test performed:** Stage 4 Tests `1–27`, `39`, `40` (`npm --prefix server run test:stage4`) against isolated MongoDB 8.0 replica set + embedded mock HTTP Razorpay v1 API server.
- **Test result:** **`40/40` automated tests `PASS`**. Marked `PARTIAL` (not full go-live `PASS`) strictly because live Razorpay sandbox credentials (`rzp_test_*`) were not present to verify live network handshake (`NOT VERIFIED`), production `rzp_live_*` credentials are not configured, and Razorpay merchant KYC requires legal pages (`LEG-01`).
- **Risk level:** `High` *(external Razorpay sandbox walkthrough, KYC activation, and production secrets required before launch)*
- **Recommended fix:** Run manual Razorpay Test Mode verification once `rzp_test_*` keys are obtained, complete Razorpay KYC after publishing legal policy pages, and configure live secrets before deployment.

#### PAY-02 — Authoritative Server-Side Pricing
- **Status:** `PASS`
- **Requirement:** All item prices, discounts, shipping fees, and taxes must be computed exclusively on the server from live MongoDB documents; client-supplied totals must be ignored.
- **Current implementation:** `calculateAuthoritativeOrderTotals()` fetches live `Product`, `Coupon`, and `StoreSettings` documents and recomputes `subtotal`, `discount`, `shippingFee`, `tax`, and `totalAmount`.
- **Evidence/file location:** [`server/services/pricingService.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/pricingService.js#L19-L125).
- **Test performed:** Sent `POST /api/payments/simulate` with tampered client fields (`totalAmount: 1`, `subtotal: 1`, `price: 1`) on a `₹7,250` cart with `DIORA10`.
- **Test result:** Tampered values were completely ignored; order and payment persisted exact authoritative total `₹6,721` (`7250 - 725 = 6525`, free shipping `>= 2499`, `3% GST = 196`, `total = 6721`).
- **Risk level:** `Low`
- **Recommended fix:** Store monetary amounts in integer paise (minor currency units) when integrating Razorpay/Stripe to eliminate floating-point rounding drift.

#### PAY-03 — Duplicate Order Prevention & Payment Idempotency
- **Status:** `PASS` *(Remediated & Verified in Stage 2)*
- **Requirement:** Submitting the same checkout request multiple times (double-click, network retry, webhook replay) must return the original order/payment rather than creating duplicate orders and charging/decrementing stock twice.
- **Current implementation:** *(Stage 2 Fix)* Implemented `IdempotencyKey` collection (unique `{ user, scope, key }` + TTL), partial unique constraint `{ user, idempotencyKey }` on `Order`, payload fingerprint check (`409` on mismatch), post-cart-clear replay with `X-Idempotent-Replayed: true`, 15-second implicit burst deduplication when no header is sent, and UUID `Idempotency-Key` header in `DemoPaymentGatewayPage.jsx`.
- **Evidence/file location:** [`server/models/IdempotencyKey.js`](file:///c:/Steve%20Projects/Diora%20Website/server/models/IdempotencyKey.js), [`server/models/Order.js`](file:///c:/Steve%20Projects/Diora%20Website/server/models/Order.js), [`server/controllers/paymentAndOrderController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/paymentAndOrderController.js), [`client/src/pages/customer/DemoPaymentGatewayPage.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/pages/customer/DemoPaymentGatewayPage.jsx).
- **Test performed:** Stage 2 Tests `1`, `2`, and `3` (sequential post-cart-clear replay, 5 concurrent identical double-clicks, mismatched payload `409`, and no-header burst deduplication).
- **Test result:** `PASS` — Exactly 1 order created in every scenario; stock decremented once; replayed responses carried `X-Idempotent-Replayed: true`.
- **Risk level:** `Low` *(resolved for checkout; extend with unique `gatewayOrderId`/`gatewayPaymentId` when integrating live gateway)*
- **Recommended fix:** Completed for Stage 2 checkout.

#### PAY-04 — Payment Failure, Cancellation & Inventory Reservation Lifecycle
- **Status:** `PASS` *(Verified in Stage 2, Stage 4 & Stage 4.1)*
- **Requirement:** Failed or cancelled unpaid online payments must release reserved stock exactly once without inflating physical `stock`, preserve the customer's cart for retry, re-reserve cleanly on retry (or fail with `409` if sold out), and never cancel/release stock if the gateway already captured or authorized funds.
- **Current implementation:** *(Stage 4 + Stage 4.1)* Online checkout atomically reserves `Product.reservedStock` inside `runInTransaction()` (`Order.inventoryReservation.status = 'reserved'`, configurable `PAYMENT_RESERVATION_TTL_MINUTES`). `markPaymentFailedTransactional()` atomically releases the reservation (`'reserved' -> 'released'`) once while keeping cart and physical `stock` intact. `createGatewayPaymentOrder()` atomically re-reserves available stock before calling Razorpay on retry. Customer/admin unpaid cancellation invokes `ensureSafeForUnpaidOrderCancellation()` (checking gateway first) before atomically releasing `reservedStock` once in `cancelOrderTransactional()`.
- **Evidence/file location:** [`server/services/payments/paymentService.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/payments/paymentService.js), [`server/services/inventoryService.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/inventoryService.js), [`server/services/orderStateService.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/orderStateService.js).
- **Test performed:** Stage 2 Test `7`, Stage 4 Test `15`, and Stage 4.1 Tests `5` (payment failure release + retry re-reserve + sold-out retry `409`) and `9` (customer & admin unpaid cancellation + already-captured gateway guard `409`).
- **Test result:** `PASS` across all failure, retry, and unpaid cancellation concurrency assertions.
- **Risk level:** `Low` *(resolved)*
- **Recommended fix:** Completed in Stage 4 & Stage 4.1.

#### PAY-05 — Refund Handling & Admin-Customer Sync Consistency
- **Status:** `PARTIAL` *(Implemented & Automated-Test Verified in Stage 2 & Stage 4; Live Razorpay Sandbox Execution `NOT VERIFIED` Pending Keys)*
- **Requirement:** Cancelling a paid order or initiating an admin refund must keep `Order.paymentStatus` and `Payment.status` strictly synchronized, support idempotent full & partial gateway refunds, never mark `refunded` before gateway confirmation, preserve append-only refund history, and never auto-restock shipped/delivered items.
- **Current implementation:** *(Stage 2 + Stage 4 Fix)* Implemented admin-only idempotent `POST /api/admin/payments/:id/refund` calling Razorpay `POST /v1/payments/:id/refund`, full & partial refund balance tracking in integer paise (`refundedAmountPaise`, `refunds[]` append-only ledger), `refund.created`/`refund.processed`/`refund.failed` webhook handling, `refund_pending` -> `partially_refunded`/`refunded` transitions gated strictly on gateway `'processed'` confirmation, non-restocking protection for shipped/delivered orders, and admin UI refund modal in [`AdminPaymentsPage.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/pages/admin/AdminPaymentsPage.jsx).
- **Evidence/file location:** [`server/services/payments/paymentService.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/payments/paymentService.js), [`server/services/orderStateService.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/orderStateService.js), [`server/models/Payment.js`](file:///c:/Steve%20Projects/Diora%20Website/server/models/Payment.js), [`client/src/pages/admin/AdminPaymentsPage.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/pages/admin/AdminPaymentsPage.jsx).
- **Test performed:** Stage 2 Tests `4`, `8` + Stage 4 Tests `28–35` (admin RBAC, over-refund `400`, duplicate `Idempotency-Key` replay & `409` mismatch, pending stays `refund_pending`, failed refund stays `captured`/`paid`, `refund.processed` webhook sync, partial refund tracking, shipped item non-restocking).
- **Test result:** All Stage 2 & Stage 4 automated refund tests `PASS` (`8/8` Stage 4 refund tests); marked `PARTIAL` until verified against live Razorpay Test Mode (`NOT VERIFIED`).
- **Risk level:** `Medium` *(verify against live Razorpay sandbox once test keys are configured)*
- **Recommended fix:** Execute live Razorpay sandbox full & partial refund test once `rzp_test_*` keys are configured.

#### PAY-06 — Payment Reconciliation, Recovery & Expired Reservation Release
- **Status:** `PARTIAL` *(On-Demand Recovery, Admin Reconciliation & Gateway-Reconciled Expiry Sweep Implemented & Automated-Test Verified in Stage 4 & 4.1; Live Sandbox `NOT VERIFIED` & Scheduled Background Cron Pending)*
- **Requirement:** Safe recovery for lost frontend callbacks / delayed webhooks, authoritative admin reconciliation comparing local `Order`/`Payment` records against gateway APIs, and gateway-reconciled release of expired unpaid inventory reservations without ever releasing uncertain/authorized/captured payments or overselling on late captures.
- **Current implementation:** *(Stage 4 + Stage 4.1)* Added `GET /api/payments/orders/:orderId/status` (automatic lost-callback recovery via `fetchOrderPayments`, ignoring client status params), admin `POST /api/admin/payments/:id/reconcile` (idempotent capture & pending-refund reconciliation with `manual_review` discrepancy flagging), and `POST /api/admin/payments/reservations/release-expired` (`releaseExpiredReservations()` reconciling each expired reservation with Razorpay before releasing, holding on unreachable/authorized, recovering captured, and handling post-expiry late captures cleanly via fresh-stock claim or zero-oversell `manual_review`). Periodic scheduled background cron for reconciliation & expiry sweeps remains for the operations/observability stage.
- **Evidence/file location:** [`server/services/payments/paymentService.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/payments/paymentService.js), [`server/routes/adminRoutes.js`](file:///c:/Steve%20Projects/Diora%20Website/server/routes/adminRoutes.js), [`server/models/Payment.js`](file:///c:/Steve%20Projects/Diora%20Website/server/models/Payment.js), [`server/models/Order.js`](file:///c:/Steve%20Projects/Diora%20Website/server/models/Order.js).
- **Test performed:** Stage 4 Tests `36–38` + Stage 4.1 Tests `3` (abandoned checkout expiry release), `4` (uncertain payment guard: gateway down / authorized / captured), `6` (delayed webhook & lost callback), `7` (4 concurrent callbacks + duplicate webhooks), and `8` (late post-expiry capture both sold-out `manual_review` + refund and fresh-stock claim).
- **Test result:** All Stage 4 & Stage 4.1 recovery/reconciliation/expiry automated tests `PASS`; live sandbox verification (`NOT VERIFIED`) and scheduled background cron pending.
- **Risk level:** `Medium`
- **Recommended fix:** Wire a scheduled background worker/cron job calling `releaseExpiredReservations()` and payment reconciliation during the observability/operations stage, and verify against live Razorpay sandbox keys.

---

## 6. Database Findings (Phase 4 — Database Audit)

#### DB-01 — Concurrent Checkout Inventory Atomicity & Online Payment Reservations
- **Status:** `PASS` *(Verified in Stage 2 & Extended with Two-Phase Atomic Reservations in Stage 4.1)*
- **Requirement:** Concurrent COD and online gateway checkouts competing for limited stock must never oversell below `0` or issue competing payment orders for the same final unit.
- **Current implementation:** *(Stage 2 + Stage 4.1)* Unified [`server/services/inventoryService.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/inventoryService.js) tracks `Product.stock` and `Product.reservedStock` (`availableStock = stock - reservedStock`) atomically via MongoDB aggregation-pipeline updates inside `runInTransaction()`: `reserveInventoryInTransaction()` reserves available stock on online checkout (`$expr: { $gte: [{ $subtract: ['$stock', '$reservedStock'] }, qty] }`), `convertReservationToSaleInTransaction()` converts the reservation on verified capture, `releaseReservationInTransaction()` releases on failure/cancel/expiry, and `decrementInventoryInTransaction()` enforces `stock - reservedStock >= qty` for COD/demo/late-capture so COD can never steal an online buyer's reserved unit. `made_to_order` items preserve `stock: 0` and `reservedStock: 0`.
- **Evidence/file location:** [`server/services/inventoryService.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/inventoryService.js), [`server/models/Product.js`](file:///c:/Steve%20Projects/Diora%20Website/server/models/Product.js), [`server/models/Order.js`](file:///c:/Steve%20Projects/Diora%20Website/server/models/Order.js).
- **Test performed:** Stage 2 Test `6` (`8` concurrent buyers vs `stock = 2`) + Stage 4.1 Tests `1` (`stock = 1` online + COD contention), `2` (`5` parallel online buyers vs `stock = 2`), `7` (`4` concurrent capture callbacks), `8` (late post-expiry capture when sold out), and `10` (`made_to_order`).
- **Test result:** `PASS` — Zero overselling and zero double-reservation across every concurrent scenario (`finalStock=0`, `reservedStock=0`, `availability='out_of_stock'`).
- **Risk level:** `Low` *(resolved; wire periodic cron for expired reservation release in operations stage)*
- **Recommended fix:** Completed for transactional reservation & capture atomicity; schedule background expiry sweep in operations stage.

#### DB-02 — MongoDB Multi-Document ACID Transactions
- **Status:** `PASS` *(Remediated & Verified in Stage 2)*
- **Requirement:** Checkout (`Product` decrement + `Coupon` redemption + `Payment.create` + `Order.create` + `Cart` clear + `IdempotencyKey` finalize) and cancellations must succeed or roll back atomically without silent unsafe fallback.
- **Current implementation:** *(Stage 2 Fix)* `runInTransaction()` wraps all multi-document commerce writes in `mongoose.startSession()` + `session.withTransaction()` with `WriteConflict` retries and strict `503 MONGO_TRANSACTIONS_UNSUPPORTED` refusal on standalone `mongod`.
- **Evidence/file location:** [`server/utils/dbTransaction.js`](file:///c:/Steve%20Projects/Diora%20Website/server/utils/dbTransaction.js), [`server/controllers/paymentAndOrderController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/paymentAndOrderController.js), [`server/services/orderStateService.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/orderStateService.js).
- **Test performed:** Stage 2 Tests `10` (direct mid-transaction failure rollback + multi-item HTTP rollback) and `11` (standalone refusal) + live standalone `127.0.0.1:27017` refusal probe.
- **Test result:** `PASS` — 100% atomic rollback verified across `Product`, `Coupon`, `Payment`, `Order`, and `Cart`; live standalone MongoDB returned `503 MONGO_TRANSACTIONS_UNSUPPORTED`.
- **Risk level:** `Low` *(resolved)*
- **Recommended fix:** Completed in Stage 2.

#### DB-03 — Coupon `usageLimit` Concurrency Safety
- **Status:** `PASS` *(Remediated & Verified in Stage 2)*
- **Requirement:** Coupons with `usageLimit` must never be redeemed beyond their configured cap under concurrent checkouts.
- **Current implementation:** *(Stage 2 Fix)* `redeemCouponInTransaction()` executes conditional atomic `Coupon.findOneAndUpdate` checking `isActive`, `expiresAt`, and `$lt: ['$usedCount', '$usageLimit']` inside the checkout transaction.
- **Evidence/file location:** [`server/services/inventoryService.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/inventoryService.js#L156-L180).
- **Test performed:** Stage 2 Test `6` (`5` distinct buyers racing concurrently on a `usageLimit: 1` coupon `ONCEONLY10`).
- **Test result:** `PASS` — Exactly `1` buyer succeeded (`201`), `4` were rejected, final `usedCount === 1`.
- **Risk level:** `Low` *(resolved)*
- **Recommended fix:** Completed in Stage 2.

#### DB-04 — Concurrent Double-Cancel Stock Integrity
- **Status:** `PASS` *(Remediated & Verified in Stage 2)*
- **Requirement:** An order may be cancelled at most once; concurrent cancel calls must never restore inventory twice.
- **Current implementation:** *(Stage 2 Fix)* `cancelOrderTransactional()` uses an atomic conditional `Order.findOneAndUpdate` (`orderStatus` precondition + `inventoryRestored: { $ne: true }`) inside `runInTransaction()`.
- **Evidence/file location:** [`server/services/orderStateService.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/orderStateService.js#L112-L143).
- **Test performed:** Stage 2 Test `4` (`5` simultaneous `PATCH /api/orders/:id/cancel` calls via `Promise.all`).
- **Test result:** `PASS` — Exactly `1` returned `200`, `4` returned `409 Conflict`, stock restored exactly once (`10 -> 8 -> 10`).
- **Risk level:** `Low` *(resolved)*
- **Recommended fix:** Completed in Stage 2.

#### DB-05 — Product `availability` Flag Sync on Cancellation/Rollback & `made_to_order` Guard
- **Status:** `PASS` *(Remediated & Verified in Stage 2)*
- **Requirement:** Restoring stock on cancellation or checkout rollback must recalculate `Product.availability` (`in_stock`/`low_stock`) and must not increment stock on `made_to_order` items.
- **Current implementation:** *(Stage 2 Fix)* Both `decrementInventoryInTransaction()` and `restoreInventoryInTransaction()` compute `stock`, `salesCount`, and `availability` atomically via MongoDB aggregation-pipeline updates while preserving `made_to_order` stock unchanged; checkout rollback is automatic via MongoDB transaction abort.
- **Evidence/file location:** [`server/services/inventoryService.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/inventoryService.js#L45-L154).
- **Test performed:** Stage 2 Tests `5` (`stock: 1 -> 0 / out_of_stock` -> cancel -> `stock: 1 / low_stock` + immediate repurchase + `made_to_order` stock stays `0`) and `10` (transaction rollback).
- **Test result:** `PASS` — Out-of-stock item recovered cleanly to `low_stock` and was immediately repurchasable (`201`); `made_to_order` stock stayed `0`.
- **Risk level:** `Low` *(resolved)*
- **Recommended fix:** Completed in Stage 2.

#### DB-06 — MongoDB Query Indexing & Search Scan Behavior
- **Status:** `PARTIAL`
- **Requirement:** High-frequency storefront and customer queries must use selective indexes (`IXSCAN`) without full collection scans as catalog size grows.
- **Current implementation:** Good indexes exist for `category + price`, `user + createdAt`, `slug`, `sku`, `orderNumber`, and a compound text index on `Product` (`name`, `description`, `tags`, `materials`, `sku`). However, `GET /api/products?search=...` runs an unanchored regex `$or` across 5 fields, completely bypassing the text index. Also `connectDB()` keeps `autoIndex: true` in production (`server/config/db.js:68`), risking cold-start latency spikes on large collections.
- **Evidence/file location:** [`server/models/Product.js`](file:///c:/Steve%20Projects/Diora%20Website/server/models/Product.js#L171-L173), [`server/controllers/productController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/productController.js#L62-L71), [`server/config/db.js`](file:///c:/Steve%20Projects/Diora%20Website/server/config/db.js#L68).
- **Test performed:** Ran `explain('executionStats')` on category filter, search query (`gold`), and customer order history.
- **Test result:**
  - Category filter: `FETCH <- IXSCAN`, `docsExamined: 13`, `nReturned: 13` (`PASS` — 100% selective)
  - Customer orders: `FETCH <- IXSCAN`, `docsExamined: 8`, `nReturned: 8` (`PASS` — 100% selective)
  - Product search (`gold`): `FETCH <- IXSCAN` on `isActive`, **`docsExamined: 70`**, `nReturned: 14` (scanned 100% of active products!)
- **Risk level:** `Medium`
- **Recommended fix:** Use MongoDB `$text` search (or Atlas Search) for full-text queries, add compound indexes for `{ isActive: 1, isBestSeller: 1, salesCount: -1 }` and `{ isActive: 1, isNewArrival: 1, createdAt: -1 }`, and disable `autoIndex` in production (run index sync via migration/seed script).

#### DB-07 — MongoDB Atlas Connectivity & Database Naming
- **Status:** `FAIL` *(Stage 1 diagnosed exact root cause & hardened `db.js`; external Atlas Network Access action required)*
- **Requirement:** Production MongoDB Atlas cluster must be reliably reachable from serverless egress and configured with a dedicated production database name (e.g., `/diora`, not default `/test`).
- **Current implementation:** *(Stage 1 Fix)* Hardened [`server/config/db.js`](file:///c:/Steve%20Projects/Diora%20Website/server/config/db.js) with secret-free URI parser (`parseAndValidateMongoUri`), missing DB-name warning + optional `MONGODB_DB_NAME` override, nested TLS alert 80 classification (`MONGO_NETWORK_OR_IP_BLOCKED`), bounded retry/backoff (`2` serverless / `3` server attempts, skipping fatal auth/URI errors), serverless `maxPoolSize: 5`, IPv4 `family: 4`, and `autoIndex: !isProductionEnv()`.
- **Evidence/file location:** [`server/config/db.js`](file:///c:/Steve%20Projects/Diora%20Website/server/config/db.js#L1-L214), local `server/.env` (untracked; secrets omitted).
- **Test performed:** Ran safe secret-free DNS/TCP/Mongoose diagnostic against `server/.env` Atlas URI plus unit tests on `parseAndValidateMongoUri` and `classifyMongoError`.
- **Test result:** **Root cause proven:** DNS A lookup (`family: 4`) and TCP connect to Atlas port `27017` succeeded in **`49ms`**, then all 3 Atlas replica-set nodes terminated TLS with **`SSL alert number 80` (`tlsv1 alert internal error`)** — the exact signature of an unwhitelisted source IP in MongoDB Atlas Network Access (or paused cluster). Additionally confirmed URI omits explicit database path (`explicitDbName: EMPTY -> defaults to "test"`). All local `db.js` unit & local MongoDB startup tests `PASS`.
- **Risk level:** `Critical` *(external Atlas blocker until operator whitelists IPs)*
- **Recommended fix:** Add authorized IPs / Vercel egress in MongoDB Atlas **Network Access**, verify cluster is active (not paused), append `/diora` to `MONGODB_URI` (or set `MONGODB_DB_NAME=diora`), and verify `GET /api/health` returns `200` (`database.connected: true`).

#### DB-08 — Orphaned Media Files on Product Deletion
- **Status:** `NOT IMPLEMENTED`
- **Requirement:** Deleting products or replacing images should clean up stored Cloudinary or disk assets to prevent storage bloat and dead references.
- **Current implementation:** `deleteProduct` runs `Product.findByIdAndDelete(req.params.id)` without calling `cloudinary.uploader.destroy(img.publicId)` or deleting local files, and does not check if historical orders reference the product.
- **Evidence/file location:** [`server/controllers/productController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/productController.js#L334-L344).
- **Test performed:** Code audit of `deleteProduct` and `updateProduct`.
- **Test result:** Confirmed zero asset cleanup logic.
- **Risk level:** `Medium`
- **Recommended fix:** Prefer soft-deleting products (`isActive: false`) so historical orders/reviews retain references, and add Cloudinary `destroy()` cleanup when permanently purging unused media.

---

## 7. Infrastructure Findings (Phase 5)

#### INFRA-01 — Cloud Deployment Readiness (Previous Vercel Projects Intentionally Deleted)
- **Status:** `NOT VERIFIED` *(Deferred by Deployment Policy — previous Vercel deployments intentionally deleted; local deployment manifests `PASS`)*
- **Requirement:** Maintain deployment-ready Vercel configurations without depending on obsolete deployments; prepare a fresh deployment from scratch after all 7 remediation stages pass and explicit approval is granted.
- **Current implementation:** *(Stage 1 Fix)* All references to obsolete previous Vercel deployments (`diora-website.vercel.app`, `diora-website-lvyq.vercel.app`) were removed from active configuration and `.env.example` files. Local deployment manifests (`vercel.json`, `client/vercel.json`, `server/vercel.json`) are clean and validated.
- **Evidence/file location:** [`vercel.json`](file:///c:/Steve%20Projects/Diora%20Website/vercel.json), [`client/vercel.json`](file:///c:/Steve%20Projects/Diora%20Website/client/vercel.json), [`server/vercel.json`](file:///c:/Steve%20Projects/Diora%20Website/server/vercel.json).
- **Test performed:** Initial baseline probe confirmed old deployments returned `404 DEPLOYMENT_NOT_FOUND` (subsequently confirmed intentionally deleted). Local manifest validation and production build passed (`6.19s`). No cloud deployment performed per policy.
- **Test result:** Local deployment readiness `PASS`; live cloud deployment intentionally deferred until post-Stage 7.
- **Risk level:** `Medium` *(no active production traffic; required gate before final go-live)*
- **Recommended fix:** Provision a brand-new Vercel project from scratch after Stages 1–7 pass, using the final approved architecture and explicit operator approval.

#### INFRA-02 — MongoDB Atlas Cloud Connectivity
- **Status:** `FAIL`
- **Requirement:** Managed MongoDB Atlas cluster online with least-privilege DB user, TLS enforced, and accessible from production compute.
- **Current implementation:** Atlas URI configured in `server/.env` (untracked), but unreachable during audit.
- **Evidence/file location:** [`server/config/db.js`](file:///c:/Steve%20Projects/Diora%20Website/server/config/db.js).
- **Test performed:** Read-only connection probe on `2026-12-06`.
- **Test result:** Failed with `MongooseServerSelectionError` (IP allowlist / cluster network restriction).
- **Risk level:** `Critical`
- **Recommended fix:** Resolve Atlas Network Access & cluster availability, rotate DB password if shared during debugging, and verify `GET /api/health` returns `connected: true`.

#### INFRA-03 — Cloudinary Media Storage Integration
- **Status:** `FAIL`
- **Requirement:** Production image uploads (admin products & customer bespoke reference photos) must persist to durable cloud object storage (Cloudinary / S3 / R2) because Vercel serverless filesystems are read-only/ephemeral.
- **Current implementation:** Code integrates Cloudinary SDK cleanly in `server/config/cloudinary.js` and `uploadMiddleware.js`, **but** `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` are all empty (`length: 0`) in `server/.env`. In Vercel serverless (`isServerlessEnv() === true`), direct uploads fail with HTTP `503`.
- **Evidence/file location:** [`server/config/cloudinary.js`](file:///c:/Steve%20Projects/Diora%20Website/server/config/cloudinary.js), [`server/middleware/uploadMiddleware.js`](file:///c:/Steve%20Projects/Diora%20Website/server/middleware/uploadMiddleware.js#L63-L96).
- **Test performed:** Inspected `server/.env` configuration flags and traced `persistUploadedFile()` serverless path.
- **Test result:** Cloudinary unconfigured (`configured: false` for all 3 keys); serverless uploads guaranteed to return `503`.
- **Risk level:** `Critical`
- **Recommended fix:** Provision a production Cloudinary account, configure all 3 keys in Vercel Environment Variables, migrate all 70 catalogue images and editorial assets off Pexels/Unsplash onto DIORA's Cloudinary account, and test direct upload end-to-end.

#### INFRA-04 — Docker Builds, Compose & Nginx Reverse Proxy Configuration
- **Status:** `NOT VERIFIED` *(live Docker engine build)* / `PASS` *(Stage 1 static config, `docker compose config -q`, & isolated `npm ci --omit=dev`)*
- **Requirement:** Reproducible, least-privilege Docker builds with health checks, authenticated DB, `.dockerignore`, and Nginx configured for 5 MB uploads, compression, caching, and security headers.
- **Current implementation:** *(Stage 1 Fix)* All 7 previously reported static defects were remediated:
  1. Added root `.dockerignore`, `server/.dockerignore`, and `client/.dockerignore` + explicit allowlisted `COPY` statements in both Dockerfiles.
  2. Removed `"diora-jewellery-platform": "file:.."` from `server/package.json` and cleaned `server/package-lock.json`.
  3. Set `client_max_body_size 32m;` in `client/nginx.conf` (supporting 6 × 5 MB product uploads + multipart overhead).
  4. Added `X-Forwarded-Proto $scheme`, `gzip on`, immutable `/assets/` cache headers, `no-store` on `/index.html`, `/healthz`, and full security headers (`CSP`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`) in `client/nginx.conf`.
  5. Updated `server/Dockerfile` to run as non-root `USER node` with built-in Node `fetch` `HEALTHCHECK` against `/api/health`; updated `client/Dockerfile` to `nginxinc/nginx-unprivileged:1.27-alpine` (`USER nginx`, port `8080`, `/healthz` `HEALTHCHECK`).
  6. Updated `docker-compose.yml` removing deprecated `version: '3.9'`, adding MongoDB root auth env vars, loopback-only host bindings (`127.0.0.1`), and `healthcheck` + `condition: service_healthy` orchestration across all 3 services.
- **Evidence/file location:** [`docker-compose.yml`](file:///c:/Steve%20Projects/Diora%20Website/docker-compose.yml), [`server/Dockerfile`](file:///c:/Steve%20Projects/Diora%20Website/server/Dockerfile), [`client/Dockerfile`](file:///c:/Steve%20Projects/Diora%20Website/client/Dockerfile), [`client/nginx.conf`](file:///c:/Steve%20Projects/Diora%20Website/client/nginx.conf), [`server/.dockerignore`](file:///c:/Steve%20Projects/Diora%20Website/server/.dockerignore).
- **Test performed:** Ran `docker compose config -q` (`exit 0`), isolated `npm ci --omit=dev` (`exit 0`, `0` vulns), `nginx.conf` directive/brace validation (`PASS`), and `docker info` (`exit 1` — Docker Desktop daemon offline).
- **Test result:** Static configs & Compose schema `PASS`; live `docker compose build` / container startup remains `NOT VERIFIED` until Docker Desktop is started or built in CI.
- **Risk level:** `Medium` *(pending live Docker build verification)*
- **Recommended fix:** Start Docker Desktop (or CI runner) and run `docker compose up --build -d` to verify live container startup & healthchecks.

#### INFRA-05 — Windows Local Launcher
- **Status:** `PARTIAL`
- **Requirement:** Reliable local developer launcher with prerequisite checks, no secret leakage, and safe PID-tree teardown.
- **Current implementation:** `START-DIORA.bat`, `STOP-DIORA.bat`, and `LAUNCH-DIORA.ps1` (895 lines) validate Node/npm, avoid printing `server/.env` secrets, poll `/api/health`, write logs to `logs/`, and perform targeted PID-tree shutdown.
- **Evidence/file location:** [`LAUNCH-DIORA.ps1`](file:///c:/Steve%20Projects/Diora%20Website/LAUNCH-DIORA.ps1#L1-L800).
- **Test performed:** Static code review of `LAUNCH-DIORA.ps1` (did not spawn interactive desktop windows during audit).
- **Test result:** Well-engineered for Windows local dev; note `Test-MongoConfiguration` (line 448) only matches `^mongodb\+srv://` for Atlas detection (standard replica-set `mongodb://host1,host2` Atlas URIs fall into `'custom'` mode — harmless, minor wording gap). Not used in production hosting.
- **Risk level:** `Low`
- **Recommended fix:** Recognize `mongodb.net` in standard `mongodb://` URIs inside `Test-MongoConfiguration`.

#### INFRA-06 — HTTPS & Domain Configuration
- **Status:** `PARTIAL`
- **Requirement:** Custom branded HTTPS domain (e.g., `diora.in` / `www.diora.in` + `api.diora.in`) with TLS 1.2+, HSTS, SPF/DKIM/DMARC DNS records for email, and canonical redirects.
- **Current implementation:** Vercel edge enforces HTTPS + HSTS (`Strict-Transport-Security` header observed), but only default `.vercel.app` domains are referenced (both currently 404), no custom production domain is configured, and no frontend security header config exists.
- **Evidence/file location:** [`client/vercel.json`](file:///c:/Steve%20Projects/Diora%20Website/client/vercel.json), [`docs/DEPLOYMENT.md`](file:///c:/Steve%20Projects/Diora%20Website/docs/DEPLOYMENT.md#L108-L147).
- **Test performed:** Probed live headers on `diora-website.vercel.app` (`HSTS: true`, `CSP: false`, `404 DEPLOYMENT_NOT_FOUND`).
- **Test result:** Custom domain and live TLS endpoint not active.
- **Risk level:** `High`
- **Recommended fix:** Provision custom domain with apex-to-www redirect, configure same-site API subdomain or unified `/api` path, set up DNS SPF/DKIM/DMARC for transactional email, and add HSTS/CSP headers in `vercel.json`.

#### INFRA-07 — API Health Checks
- **Status:** `PASS`
- **Requirement:** Public, secret-free health endpoint returning `200` when Express and MongoDB are healthy and `503` with non-sensitive diagnostic code when degraded.
- **Current implementation:** `GET /api/health` lazily calls `connectDB()`, classifies errors via `classifyMongoError()` without exposing URIs or credentials, and returns `200` (`healthy`) or `503` (`degraded`) with `runtime` and `timestamp`.
- **Evidence/file location:** [`server/app.js`](file:///c:/Steve%20Projects/Diora%20Website/server/app.js#L99-L131), [`server/config/db.js`](file:///c:/Steve%20Projects/Diora%20Website/server/config/db.js#L11-L46).
- **Test performed:** Called `GET /api/health` against isolated server (`200`, `avg=1.3ms`) and verified error classification logic.
- **Test result:** `200 OK` with clean secret-free JSON schema.
- **Risk level:** `Low`
- **Recommended fix:** Consider restricting detailed `database.reason` or `runtime` fields if undesired publicly, and hook `/api/health` to external uptime monitors.

#### INFRA-08 — Logging & Log Retention
- **Status:** `PARTIAL`
- **Requirement:** Structured JSON logging with correlation/request IDs, PII redaction, and durable log aggregation (Datadog / Axiom / Better Stack / Vercel Log Drains).
- **Current implementation:** Uses `morgan(isProductionEnv() ? 'combined' : 'dev')` and unstructured `console.log`/`console.warn`/`console.error` to stdout. No request IDs, no structured logger (`pino`/`winston`), and no persistent log drain configured (Vercel Hobby/Pro logs are short-lived).
- **Evidence/file location:** [`server/app.js`](file:///c:/Steve%20Projects/Diora%20Website/server/app.js#L64-L66), [`server/middleware/errorMiddleware.js`](file:///c:/Steve%20Projects/Diora%20Website/server/middleware/errorMiddleware.js).
- **Test performed:** Audited logging statements across `server/`.
- **Test result:** Local console logs work; lacks production structured JSON logs, correlation IDs, and retention pipeline.
- **Risk level:** `Medium`
- **Recommended fix:** Adopt `pino` with request-ID middleware, redact `authorization`/`cookie`/`password` headers/fields, and attach a Vercel Log Drain (e.g., Axiom or Better Stack).

#### INFRA-09 — Backup & Disaster Recovery Configuration
- **Status:** `NOT IMPLEMENTED`
- **Requirement:** Automated daily snapshots + Point-In-Time Recovery (PITR) on MongoDB Atlas (M10+ tier), documented RPO/RTO targets, and verified restore runbook.
- **Current implementation:** No backup automation scripts, no documented RPO/RTO policy, and no restore drill evidence exist in the repository (Atlas Free M0/Shared tiers do not provide automated continuous backups/PITR).
- **Evidence/file location:** [`docs/DEPLOYMENT.md`](file:///c:/Steve%20Projects/Diora%20Website/docs/DEPLOYMENT.md) (zero mention of backups/recovery).
- **Test performed:** Searched entire repository for backup, restore, PITR, and disaster recovery configurations.
- **Test result:** Completely absent.
- **Risk level:** `Critical`
- **Recommended fix:** Run production MongoDB Atlas on at least an **M10 dedicated cluster** with Cloud Backups + Continuous PITR enabled, document RPO/RTO (`<=15m` RPO / `<=1h` RTO), and execute a quarterly restore test into a staging cluster.

#### INFRA-10 — Monitoring, APM & Error Tracking
- **Status:** `NOT IMPLEMENTED`
- **Requirement:** Real-time error tracking (Sentry), uptime monitoring on `/` and `/api/health`, latency/5xx alerting, and database connection pool alerts.
- **Current implementation:** Neither frontend nor backend integrates Sentry, OpenTelemetry, or uptime alerting. Unhandled frontend crashes fail silently to users.
- **Evidence/file location:** [`client/package.json`](file:///c:/Steve%20Projects/Diora%20Website/client/package.json), [`server/package.json`](file:///c:/Steve%20Projects/Diora%20Website/server/package.json).
- **Test performed:** Audited dependencies and entrypoints (`client/src/main.jsx`, `server/server.js`, `server/app.js`).
- **Test result:** Zero telemetry, APM, or alerting integrations found.
- **Risk level:** `High`
- **Recommended fix:** Integrate Sentry in both React and Express, configure external synthetic uptime checks every 1–5 minutes against `/` and `/api/health` with Slack/email/SMS alerts, and enable MongoDB Atlas threshold alerts.

#### INFRA-11 — CI/CD Pipelines & Automated Testing
- **Status:** `NOT IMPLEMENTED`
- **Requirement:** Automated CI running lint, unit/integration tests, `vite build`, and `npm audit` on every PR/push to `main`, plus staging preview verification before production promotion.
- **Current implementation:** `.github/workflows/` does not exist; `client/package.json` and `server/package.json` contain zero `test` or `lint` scripts.
- **Evidence/file location:** Repository root (missing `.github/`), [`package.json`](file:///c:/Steve%20Projects/Diora%20Website/package.json#L7-L18).
- **Test performed:** Verified `.github` directory absence and inspected all 3 `package.json` `scripts` blocks.
- **Test result:** Zero CI/CD workflows and zero committed automated test suites.
- **Risk level:** `High`
- **Recommended fix:** Add GitHub Actions workflow (`.github/workflows/ci.yml`) executing `npm ci`, backend integration tests (auth, checkout, concurrency, RBAC), `npm --prefix client run build`, and `npm audit --omit=dev --audit-level=high` as branch protection gates on `main`.

---

## 8. Performance Findings (Phase 6)

#### PERF-01 — Frontend Production Build & Eager Bundle Bloat
- **Status:** `FAIL`
- **Requirement:** Fast deterministic Vite production build with lean initial storefront JS (`<= 150 kB` gzipped) and lazy-loaded admin modules.
- **Current implementation:** `vite build` builds cleanly using 3 manual chunks (`react`, `motion`, `charts`), **but** static imports in `AppRoutes.jsx` force the browser to load every chunk on `/`, including Recharts (`434.85 kB`).
- **Evidence/file location:** [`client/vite.config.js`](file:///c:/Steve%20Projects/Diora%20Website/client/vite.config.js), [`client/src/routes/AppRoutes.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/routes/AppRoutes.jsx#L6-L37).
- **Test performed:** Timed `npm --prefix client run build` (`vite v6.4.6`) and captured network assets on fresh Chrome load of `/`.
- **Test result:** Build succeeded in `24.14s` (`32.45s` wall time, `2462` modules):
  - `dist/index.html`: `1.40 kB` (`0.70 kB` gzip)
  - `index-*.css`: `39.74 kB` (`7.39 kB` gzip)
  - `motion-*.js`: `139.23 kB` (`43.43 kB` gzip)
  - `react-*.js`: `165.78 kB` (`54.24 kB` gzip)
  - `index-*.js`: `336.65 kB` (`88.51 kB` gzip)
  - `charts-*.js`: **`434.85 kB` (`116.78 kB` gzip)** — **downloaded on unauthenticated `/` homepage!**
  - Total initial JS+CSS payload: **`1,116.25 kB` raw (`310.35 kB` gzip)**; `homeLoadMs = 3,637ms` locally.
- **Risk level:** `High`
- **Recommended fix:** Route-split all 11 admin pages and secondary customer pages via `React.lazy()`; this immediately removes `~435 kB` raw (`117 kB` gzip) of Recharts + admin code from storefront initial load.

#### PERF-02 — Backend Startup Time
- **Status:** `PASS`
- **Requirement:** Fast server initialization suitable for serverless cold starts and rapid container restarts.
- **Current implementation:** Modular Express initialization with lazy/cached MongoDB connection.
- **Evidence/file location:** [`server/app.js`](file:///c:/Steve%20Projects/Diora%20Website/server/app.js), [`server/server.js`](file:///c:/Steve%20Projects/Diora%20Website/server/server.js).
- **Test performed:** Measured full cold boot + MongoDB connect + idempotent seed + Express listen in isolated audit harness.
- **Test result:** Ready in **`1,265ms`** including full 70-product seed; Express middleware import overhead is minimal. *(Note: actual Vercel cold start + Atlas TLS handshake in `ap-south-1` should be re-measured once live deployment & Atlas connectivity are restored.)*
- **Risk level:** `Low`
- **Recommended fix:** Deploy Vercel functions in `bom1` (Mumbai) alongside Atlas `ap-south-1` and disable `autoIndex: true` in production to minimize cold-start latency.

#### PERF-03 — API Response Times (15-Run Local Isolated Benchmarks)
- **Status:** `PASS` *(local isolated DB; live production `NOT VERIFIED` due to Vercel 404)*
- **Requirement:** Core storefront API p95 response times under `200ms` locally and under `500ms` in cloud production.
- **Current implementation:** Lean Mongoose queries with `.populate()` and aggregation pipelines on admin analytics.
- **Evidence/file location:** [`server/controllers/productController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/productController.js), [`server/controllers/adminController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/adminController.js).
- **Test performed:** Executed 15 sequential HTTP requests per endpoint against isolated local Express + MongoDB (70 products, 6 categories).
- **Test result:**

| Endpoint | Avg | p50 | p95 | Payload Size |
|---|---:|---:|---:|---:|
| `GET /api/health` | `1.3 ms` | `1.2 ms` | `2.8 ms` | `187 B` |
| `GET /api/store/settings` | `4.3 ms` | `4.2 ms` | `7.0 ms` | `1,307 B` |
| `GET /api/categories` | `9.6 ms` | `9.7 ms` | `12.8 ms` | `3,997 B` |
| `GET /api/products?search=gold` | `11.0 ms` | `11.0 ms` | `13.4 ms` | `21,650 B` |
| `GET /api/products?limit=12` | `11.4 ms` | `11.0 ms` | `13.4 ms` | `21,650 B` |
| `GET /api/admin/analytics` | `13.5 ms` | `13.2 ms` | `18.1 ms` | `6,495 B` |
| `GET /api/admin/dashboard` | `20.1 ms` | `20.3 ms` | `24.5 ms` | `28,801 B` |

- **Risk level:** `Low`
- **Recommended fix:** Add `Cache-Control` / CDN caching (`s-maxage=60, stale-while-revalidate=300`) on public read endpoints (`/api/categories`, `/api/store/settings`, public `/api/products`), use `.lean()` on read-only Mongoose queries, and add response compression (`compression` or platform Brotli/Gzip).

#### PERF-04 — Product & Editorial Image Loading
- **Status:** `PARTIAL`
- **Requirement:** Fast, reliable, modern-format (`WebP`/`AVIF`) product and editorial imagery hosted on a first-party CDN with responsive sizing and zero third-party hotlink breakage.
- **Current implementation:**
  - `100%` of seeded catalogue images (`60` `images.pexels.com`, `10` `images.unsplash.com`) and `7` editorial images in `HomePage.jsx` are hotlinked to third-party stock servers (zero SLA/takedown protection).
  - Local editorial images in `client/public/images/` are unoptimized JPEGs totaling **`2.59 MB`** (`bespoke-atelier.jpg`: `957 KB`, `hero-editorial.jpg`: `888 KB`, `keychain-editorial.jpg`: `746 KB`).
  - Homepage renders **`41` `<img>` tags** (`40` lazy-loaded) including simultaneous hidden hover-swap images per `ProductCard`.
- **Evidence/file location:** [`server/seeders/seedData.js`](file:///c:/Steve%20Projects/Diora%20Website/server/seeders/seedData.js), [`client/src/pages/customer/HomePage.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/pages/customer/HomePage.jsx), `client/public/images/`.
- **Test performed:** Rendered all storefront routes in headless Chrome (desktop `1440x900` & mobile `390x844`), scrolled through each page, and measured `img.complete && img.naturalWidth > 0`.
- **Test result:** `/shop` (`24/24`), `/product/:slug` (`11/11`), `/custom-designs` (`1/1`), `/about` (`1/1`), and mobile `/collections` (`6/6`) loaded cleanly. However, `/` took `5.5s` (desktop) / `9.3s` (mobile) and only `16/41` images finished decoding within the scroll window due to third-party Pexels latency and eager hidden secondary images; desktop `/collections` had `1/6` slow Pexels image (`pexels-photo-8886925.jpeg`) incomplete at capture.
- **Risk level:** `High`
- **Recommended fix:** Host all catalogue & editorial images on DIORA's Cloudinary CDN with `f_auto,q_auto` (`WebP`/`AVIF`) and responsive `srcset`, compress local hero images to `<150 KB` WebP, and load `ProductCard` secondary hover images only on pointer hover/focus.

#### PERF-05 — Database Query Performance
- **Status:** `PARTIAL`
- **Requirement:** Queries scale smoothly to `10,000+` products and `100,000+` orders without full scans or unbounded memory aggregations.
- **Current implementation:** Core indexed lookups (`category`, `orders`) use `IXSCAN`, **but** `GET /api/products?search=` scans `70/70` (`100%`) of active products via regex `$or`, and `GET /api/admin/customers` aggregates the entire `orders` collection in memory without pagination.
- **Evidence/file location:** [`server/controllers/productController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/productController.js#L62-L71), [`server/controllers/adminController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/adminController.js#L265-L315).
- **Test performed:** Executed MongoDB `explain('executionStats')` across 3 primary queries (detailed in `DB-06`).
- **Test result:** Category (`13/13`) and Orders (`8/8`) optimal; Search examined `70/70` documents.
- **Risk level:** `Medium`
- **Recommended fix:** Replace regex search with `$text` / Atlas Search, add `.lean()` on read queries, and paginate `GET /api/admin/customers`, `/payments`, and `/reviews`.

#### PERF-06 — Mobile Responsiveness
- **Status:** `PASS`
- **Requirement:** Zero horizontal overflow, readable typography, and functional layouts at standard mobile viewport (`390x844`).
- **Current implementation:** Tailwind CSS mobile-first responsive grids, slide-over mobile navigation drawer, and responsive forms.
- **Evidence/file location:** [`client/src/components/common/Navbar.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/components/common/Navbar.jsx), [`client/src/pages/customer/`](file:///c:/Steve%20Projects/Diora%20Website/client/src/pages/customer/).
- **Test performed:** Loaded 10 storefront/auth routes (`/`, `/shop`, `/collections`, `/product/:slug`, `/cart`, `/custom-designs`, `/about`, `/contact`, `/login`, `/admin/login`) in headless Chrome at `390x844` and `1440x900` with live seeded API data, checking `document.documentElement.scrollWidth - window.innerWidth` and console errors.
- **Test result:** **`0px` horizontal overflow across all 20 viewport/route runs** (`10` desktop + `10` mobile) and `0` JS console errors.
- **Risk level:** `Low`
- **Recommended fix:** Also verify mobile admin tables (horizontal scroll wrappers) and optimize mobile LCP by reducing JS bundle & hero image sizes (`PERF-01`, `PERF-04`).

#### PERF-07 — Concurrent Checkout Behavior
- **Status:** `PASS` *(inventory cap)* / `FAIL` *(idempotency & cancellation races)*
- **Requirement:** Parallel buyers purchasing scarce items must never oversell stock, and duplicate/concurrent actions must remain consistent.
- **Current implementation:** Atomic conditional stock update prevents overselling; idempotency and cancellation lack atomic guards.
- **Evidence/file location:** [`server/controllers/paymentAndOrderController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/paymentAndOrderController.js#L72-L88).
- **Test performed:** Fired 6 parallel checkouts against `stock: 2` (`DB-01`), plus parallel cancel race (`DB-04`) and duplicate submission (`PAY-03`).
- **Test result:** Inventory cap held (`2` created, `4` rejected with `409`, `finalStock=0`, `75–79ms` server time); double-cancel and duplicate submit failed (covered in `DB-04` and `PAY-03`).
- **Risk level:** `Critical` *(via PAY-03 & DB-04)*
- **Recommended fix:** Add `Idempotency-Key` enforcement and atomic transactional cancellation.

#### PERF-08 — Local Burst Load Handling
- **Status:** `PARTIAL` *(local burst `PASS`; production cloud load `NOT VERIFIED`)*
- **Requirement:** API handles moderate concurrent read bursts cleanly without 5xx errors or connection-pool exhaustion.
- **Current implementation:** Mongoose `maxPoolSize: 10` per process (`server/config/db.js:69`).
- **Evidence/file location:** [`server/config/db.js`](file:///c:/Steve%20Projects/Diora%20Website/server/config/db.js#L69).
- **Test performed:** Sent `30` concurrent `GET /api/products?limit=12` requests in a safe local burst against the isolated test server (no load sent to production).
- **Test result:** **`30/30` returned HTTP `200 OK`** in **`283.4ms` total wall time** (`78ms–195ms` server latency, `0` errors). However, on Vercel serverless with `maxPoolSize: 10` per lambda instance, high traffic spikes can exhaust MongoDB Atlas M0/M2 connection limits (`500` max connections across all lambdas).
- **Risk level:** `Medium`
- **Recommended fix:** Tune `maxPoolSize` to `3–5` for serverless functions, add CDN edge caching for public catalog GETs, and run staged load tests against a staging deployment before launch.

---

## 9. Legal, Operational & Documentation Gaps (Phase 7 & Compliance)

### 9.1 Legal & Regulatory Compliance (India E-Commerce)

#### LEG-01 — Missing Mandatory E-Commerce Policy Pages
- **Status:** `NOT IMPLEMENTED`
- **Requirement:** Publicly accessible Privacy Policy, Terms & Conditions, Return/Refund/Cancellation Policy, and Shipping Policy linked from the footer and checkout.
- **Current implementation:** `AppRoutes.jsx` and `Footer.jsx` contain **zero** routes or links for `/privacy-policy`, `/terms`, `/refund-policy`, or `/shipping-policy`.
- **Evidence/file location:** [`client/src/routes/AppRoutes.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/routes/AppRoutes.jsx#L41-L93), [`client/src/components/common/Footer.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/components/common/Footer.jsx#L90-L122).
- **Test performed:** Inspected all routes and footer links.
- **Test result:** All 4 mandatory policy pages are missing (payment gateways such as Razorpay also reject merchant KYC activation without live Privacy, Terms, Refund, Shipping, and Contact pages).
- **Risk level:** `Critical` *(business/gateway onboarding blocker)*
- **Recommended fix:** Draft legally reviewed Privacy, Terms, Refund/Cancellation, and Shipping Policy pages, mount routes in `AppRoutes.jsx`, link them in `Footer.jsx`, and require Terms acceptance checkbox at checkout.

#### LEG-02 — India Consumer Protection (E-Commerce) Rules 2020 & DPDP Act 2023 Compliance
- **Status:** `NOT IMPLEMENTED`
- **Requirement:** Display legal entity name, registered physical address, Grievance Officer name/email/contact, country of origin on products, explicit privacy consent, cookie notice, and user data erasure/export mechanisms.
- **Current implementation:** No legal entity name, no Grievance Officer disclosure, no country-of-origin field on products, no cookie consent banner, no privacy consent capture at signup, and no self-service account deletion/export endpoint. Moreover, studio location contradicts itself across pages (`Bengaluru` vs `Mumbai`/`Jaipur`).
- **Evidence/file location:** [`client/src/components/common/Footer.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/components/common/Footer.jsx#L38-L55), [`client/src/pages/customer/RegisterPage.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/pages/customer/RegisterPage.jsx), [`server/models/Product.js`](file:///c:/Steve%20Projects/Diora%20Website/server/models/Product.js).
- **Test performed:** Audited customer pages, schemas, and auth routes.
- **Test result:** None of the statutory disclosures or DPDP workflows exist.
- **Risk level:** `High`
- **Recommended fix:** Add verified entity & Grievance Officer details in Footer/Contact/Terms, add `countryOfOrigin` to `Product`, add explicit consent checkboxes + Cookie Notice, and implement account deletion/anonymization endpoint (`DELETE /api/auth/me`).

#### LEG-03 — Indian GST Tax Invoicing (3% Jewellery GST) & PCI-DSS / RBI Compliance
- **Status:** `NOT IMPLEMENTED`
- **Requirement:** Any Indian business charging 3% GST must display a valid GSTIN, HSN codes (e.g., `7117` imitation jewellery / `7113` precious), CGST/SGST vs IGST split based on customer state vs studio state, sequential invoice numbering, and downloadable PDF tax invoices. Card/UPI processing must comply with PCI-DSS and RBI Card-on-File tokenization rules.
- **Current implementation:** `StoreSettings` charges flat `3%` `taxRate` without GSTIN, HSN code, state-based CGST/SGST vs IGST calculation, or printable/downloadable GST invoice generation. PCI-DSS compliance is N/A today only because no real payment gateway exists (`PAY-01`).
- **Evidence/file location:** [`server/services/pricingService.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/pricingService.js#L111), [`server/models/Order.js`](file:///c:/Steve%20Projects/Diora%20Website/server/models/Order.js), [`server/models/StoreSettings.js`](file:///c:/Steve%20Projects/Diora%20Website/server/models/StoreSettings.js).
- **Test performed:** Audited `pricingService.js`, `Order.js`, and `OrderConfirmationPage.jsx`.
- **Test result:** Only flat `3%` tax integer is stored; zero GSTIN, HSN, CGST/SGST/IGST split, or invoice PDF capability.
- **Risk level:** `High`
- **Recommended fix:** Add `gstin`, `studioState`, product `hsnCode`, intra-state (`1.5% CGST + 1.5% SGST`) vs inter-state (`3% IGST`) calculation, sequential tax invoice numbers, and downloadable PDF invoice generation.

---

### 9.2 Documentation Audit Findings (Phase 7)

#### DOC-01 — Screenshots & Relative Markdown Link Integrity
- **Status:** `PASS`
- **Requirement:** Every relative link and embedded screenshot across `README.md`, `README-LAUNCHER.md`, and `docs/*.md` must resolve to an existing file.
- **Current implementation:** 16 screenshots stored under `docs/screenshots/{desktop,mobile,customer,admin}/` and linked from `README.md`.
- **Evidence/file location:** [`README.md`](file:///c:/Steve%20Projects/Diora%20Website/README.md#L37-L108), `docs/screenshots/`.
- **Test performed:** Automated regex link checker parsed every Markdown link/image across all 6 docs (`README.md`, `README-LAUNCHER.md`, `docs/API-DOCUMENTATION.md`, `docs/ARCHITECTURE.md`, `docs/DATABASE-SCHEMA.md`, `docs/DEPLOYMENT.md`).
- **Test result:** **`brokenRelativeLinks = []` across all 6 documents**; all 16 screenshot PNGs exist on disk.
- **Risk level:** `Low`
- **Recommended fix:** Add a markdown link checker step in CI to preserve zero broken links.

#### DOC-02 — Incorrect GitHub Repository URL & Brand Location Contradictions
- **Status:** `FAIL`
- **Requirement:** Documentation must reference the exact repository URL and maintain a single accurate business location matching the live application.
- **Current implementation:**
  1. **Wrong Repo URL:** `README.md` lines 344 and 514 state `https://github.com/stephen226334/Diora.git` / `.../Diora` instead of the actual repository `https://github.com/stephen226334/Diora-website`.
  2. **Contradictory Business Location:** `README.md` (lines 25, 31, 522) and `server/seeders/seedProduction.js` (line 160) claim DIORA is based in **Indiranagar, Bengaluru, Karnataka**, whereas [`client/src/components/common/Footer.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/components/common/Footer.jsx#L39), [`client/src/pages/customer/AboutPage.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/pages/customer/AboutPage.jsx#L17), [`client/src/context/StoreContext.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/context/StoreContext.jsx#L12), [`server/models/StoreSettings.js`](file:///c:/Steve%20Projects/Diora%20Website/server/models/StoreSettings.js#L45), and `seedDatabase.js` state **14 Kala Ghoda Courtyard, Fort, Mumbai / Jaipur**.
- **Evidence/file location:** [`README.md`](file:///c:/Steve%20Projects/Diora%20Website/README.md#L25-L33), [`README.md`](file:///c:/Steve%20Projects/Diora%20Website/README.md#L344), [`README.md`](file:///c:/Steve%20Projects/Diora%20Website/README.md#L514), [`server/seeders/seedProduction.js`](file:///c:/Steve%20Projects/Diora%20Website/server/seeders/seedProduction.js#L160), [`client/src/components/common/Footer.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/components/common/Footer.jsx#L39).
- **Test performed:** Cross-checked `git remote -v` and searched all source files & docs for location strings.
- **Test result:** Confirmed invalid `git clone` URL in `README.md` and direct city/address contradiction between production seeder/README and hardcoded UI copy/model defaults.
- **Risk level:** `Medium`
- **Recommended fix:** Update `README.md` clone/repo URLs to `https://github.com/stephen226334/Diora-website` and unify the brand's actual studio city/address across all UI components, schema defaults, seeders, and docs.

#### DOC-03 — Outdated Seeder, API, Architecture & Deployment Documentation
- **Status:** `PARTIAL`
- **Requirement:** Technical documentation must accurately reflect current npm scripts, API routes, deployment manifests, and operational limitations.
- **Current implementation:** Multiple drifts found between docs and actual code:
  1. **Seeder drift:** [`README.md`](file:///c:/Steve%20Projects/Diora%20Website/README.md#L181), [`README.md`](file:///c:/Steve%20Projects/Diora%20Website/README.md#L386-L433), and [`docs/DATABASE-SCHEMA.md`](file:///c:/Steve%20Projects/Diora%20Website/docs/DATABASE-SCHEMA.md#L310-L317) state `npm run seed` runs destructive `seedDatabase.js` and creates sample customer `meera.kapoor@example.com` + 12 demo orders. In reality, [`server/package.json`](file:///c:/Steve%20Projects/Diora%20Website/server/package.json#L10-L12) maps `npm run seed` to idempotent `seedProduction.js` (which creates **zero** demo customers/orders); `npm run seed:demo` now runs `seedDatabase.js`.
  2. **API doc drift:** [`docs/API-DOCUMENTATION.md`](file:///c:/Steve%20Projects/Diora%20Website/docs/API-DOCUMENTATION.md) omits `GET /`, `GET /api`, `bestSellers` / `newArrivals` plural query aliases, and the `database.reason` + `runtime` fields in `GET /api/health`.
  3. **Deployment doc drift:** [`docs/DEPLOYMENT.md`](file:///c:/Steve%20Projects/Diora%20Website/docs/DEPLOYMENT.md#L117-L147) omits the root [`vercel.json`](file:///c:/Steve%20Projects/Diora%20Website/vercel.json) unified setup and the hardcoded `/api` proxy rewrite in [`client/vercel.json`](file:///c:/Steve%20Projects/Diora%20Website/client/vercel.json), and inaccurately calls the Dockerfiles "production-ready" despite missing `.dockerignore`, root user, and Nginx `1m` upload cap.
  4. **Architecture doc drift:** [`docs/ARCHITECTURE.md`](file:///c:/Steve%20Projects/Diora%20Website/docs/ARCHITECTURE.md#L200-L208) claims media/email fallback is "production-ready" while serverless local uploads return `503` without Cloudinary and `emailService` silently skips sending emails when SMTP is empty.
  5. **Undocumented limitations:** Missing documentation of demo-only payments, no CSRF protection, no MongoDB transactions, no backups/monitoring/CI, and third-party Pexels/Unsplash image hotlinking.
- **Evidence/file location:** [`README.md`](file:///c:/Steve%20Projects/Diora%20Website/README.md#L386-L433), [`docs/DATABASE-SCHEMA.md`](file:///c:/Steve%20Projects/Diora%20Website/docs/DATABASE-SCHEMA.md#L310-L317), [`docs/API-DOCUMENTATION.md`](file:///c:/Steve%20Projects/Diora%20Website/docs/API-DOCUMENTATION.md#L67-L83), [`docs/DEPLOYMENT.md`](file:///c:/Steve%20Projects/Diora%20Website/docs/DEPLOYMENT.md#L71-L147), [`docs/ARCHITECTURE.md`](file:///c:/Steve%20Projects/Diora%20Website/docs/ARCHITECTURE.md#L200-L208).
- **Test performed:** Line-by-line comparison of all 6 Markdown docs against `server/package.json`, `server/app.js`, `vercel.json`, `client/vercel.json`, and controllers.
- **Test result:** Confirmed 5 concrete documentation/reality mismatches.
- **Risk level:** `Medium`
- **Recommended fix:** Reconcile all 6 docs with actual scripts, endpoints, canonical deployment topology, and explicit pre-production limitations.

---

## 10. Critical Issues (Go-Live Blockers)

| ID | Issue | Status | Primary Evidence | Impact |
|---|---|---|---|---|
| **PAY-01** | Razorpay gateway, signature verification & raw-body webhooks implemented & automated-test verified (`40/40`); live sandbox `NOT VERIFIED`, production credentials not configured, merchant KYC pending | `PARTIAL` *(code verified; external keys/KYC pending)* | `server/services/payments/`, `PaymentCheckoutPage.jsx`, `test:stage4` | Code complete & demo disabled in prod; external Razorpay sandbox test + KYC + live keys required for go-live |
| **INFRA-01 / ARCH-01** | Fresh cloud deployment intentionally deferred until all 7 stages pass *(previous Vercel projects intentionally deleted; obsolete URLs removed & local manifests `PASS`)* | `PASS` *(local config)* / `NOT VERIFIED` *(cloud deferred by policy)* | `vercel.json`, `client/vercel.json`, `server/vercel.json` | No active cloud project required during Stages 1–7; fresh deployment from scratch after Stage 7 approval |
| **DB-07 / INFRA-02** | MongoDB Atlas unreachable (`SSL alert number 80` IP allowlist rejection) & URI omits `/diora` DB path *(Stage 1 hardened `db.js` retry/pool/diagnostics)* | `FAIL` *(Atlas access)* | `server/config/db.js`, TCP/TLS Atlas diagnostic (`2026-12-06`) | All live API routes fail with HTTP `503` until Atlas Network Access is updated |
| **PAY-03** | ~~Zero idempotency / duplicate order protection on checkout~~ *(Stage 2 Remediated & Verified: `IdempotencyKey` + `Order` partial unique index + replay)* | `PASS` | `server/models/IdempotencyKey.js`, `server/controllers/paymentAndOrderController.js`, `test:stage2` | Resolved (`11/11` tests passing) |
| **DB-02 / ARCH-05** | ~~No MongoDB ACID transactions across 5-write checkout sequence~~ *(Stage 2 Remediated & Verified: `session.withTransaction()` + rollback + no silent fallback)* | `PASS` | `server/utils/dbTransaction.js`, `test:stage2` | Resolved (`11/11` tests + live standalone `503` refusal verified) |
| **DB-04** | ~~Concurrent double-cancel race inflates inventory~~ *(Stage 2 Remediated & Verified: atomic conditional cancel claim inside transaction)* | `PASS` | `server/services/orderStateService.js`, `test:stage2` | Resolved (`5` parallel cancels -> `1` `200`, `4` `409`, stock restored once) |
| **PAY-05** | Razorpay full/partial Refunds API + webhooks + idempotency implemented & automated-test verified (`8/8`); live sandbox `NOT VERIFIED` | `PARTIAL` *(code verified; live sandbox pending)* | `server/services/payments/paymentService.js`, `AdminPaymentsPage.jsx`, `test:stage4` | Verify against live Razorpay Test Mode once keys are configured |
| **INFRA-03** | Cloudinary unconfigured; direct uploads return `503` on Vercel serverless; 100% of catalogue images hotlinked to Pexels/Unsplash | `FAIL` | `server/middleware/uploadMiddleware.js:91-96`, `server/seeders/seedData.js` | Product/bespoke image uploads broken in production; external image link rot |
| **SEC-11** | ~~Missing `.dockerignore` files baking `server/.env` into Docker images~~ *(Stage 1 Remediated locally via `.dockerignore` + allowlisted `COPY`; rotate creds if prior image built)* | `PASS` *(config)* / `NOT VERIFIED` *(old local images)* | `.dockerignore`, `server/.dockerignore`, `server/Dockerfile` | Prevented for all future builds; purge/rotate if old images existed |
| **INFRA-09** | Zero MongoDB backup automation, PITR configuration, or verified restore runbook | `NOT IMPLEMENTED` | `docs/DEPLOYMENT.md` | Irrecoverable data loss on accidental deletion or cluster failure |
| **LEG-01** | Missing Privacy Policy, Terms & Conditions, Refund/Cancellation Policy, and Shipping Policy | `NOT IMPLEMENTED` | `client/src/routes/AppRoutes.jsx`, `Footer.jsx` | Blocks Razorpay/Stripe KYC approval and violates Indian e-commerce law |

---

## 11. High-Priority Issues

| ID | Issue | Status | Primary Evidence | Impact |
|---|---|---|---|---|
| **SEC-01 / SEC-02** | ~~Stateless JWT has zero server-side revocation + stored in `localStorage`~~ *(Stage 3 Remediated & Verified: `HS256` pinning, `RevokedToken` TTL store, `tokenVersion`, `HttpOnly` `SameSite=Lax` cookies, zero `localStorage` JWT)* | `PASS` | `server/middleware/authMiddleware.js`, `RevokedToken.js`, `AuthContext.jsx`, `test:stage3` | Resolved (`40/40` security tests passing) |
| **SEC-03** | ~~Zero CSRF protection despite cookie authentication~~ *(Stage 3 Remediated & Verified: double-submit `diora_csrf` + timing-safe `X-CSRF-Token` + `Origin` + `415` Content-Type guard)* | `PASS` | `server/middleware/csrfMiddleware.js`, `client/src/services/api.js`, `test:stage3` | Resolved |
| **SEC-08** | ~~Upload validation checks MIME header only; spoofed text `.jpg` accepted~~ *(Stage 3 Remediated & Verified: binary magic bytes, dimensions, polyglot block, `preservePath: true` traversal block, sandboxed `/uploads` headers)* | `PASS` | `server/utils/imageValidator.js`, `server/middleware/uploadMiddleware.js`, `test:stage3` | Resolved |
| **SEC-04** | ~~HTML injection in outbound emails + missing frontend CSP~~ *(Stage 1 & Stage 3 Remediated locally: `escapeHtml` in `emailService.js`, CSP/headers in `vercel.json`/`nginx.conf`, sandboxed `/uploads`)* | `PASS` *(local)* | `server/services/emailService.js`, `client/vercel.json`, `client/nginx.conf`, `test:stage3` | Resolved locally (re-verify live headers on post-Stage-7 deploy) |
| **SEC-05** | ~~Unescaped `new RegExp` on public `GET /api/products` & silent sanitization~~ *(Stage 3 Remediated & Verified: `escapeRegex` + `400` NoSQL/prototype-pollution rejection)* | `PASS` | `server/middleware/sanitizeMiddleware.js`, `productController.js`, `test:stage3` | Resolved |
| **SEC-06** | Granular endpoint rate limits & distributed store hook added in Stage 3; external Redis/Upstash store still required before serverless production launch | `PARTIAL` *(local `PASS`; external Redis pending)* | `server/middleware/rateLimitMiddleware.js`, `test:stage3` | Single-node enforcement verified (`429`); attach Redis/Upstash for multi-instance serverless |
| **SEC-12** | ~~`client` has 2 production npm audit advisories in `react-router-dom@6.28.1`~~ *(Stage 3 Remediated & Verified: upgraded to `react-router-dom@^7.18.7`, `0` prod vulns, build passes)* | `PASS` | `client/package.json`, `npm audit --omit=dev`, `vite build` | Resolved (`0` prod vulnerabilities across all 3 workspaces) |
| **DB-05** | ~~Order cancellation & checkout rollback fail to recalculate `Product.availability` & increment stock on `made_to_order`~~ *(Stage 2 Remediated & Verified)* | `PASS` | `server/services/inventoryService.js`, `test:stage2` | Resolved (`out_of_stock` recovers to `low_stock` & repurchases cleanly; `made_to_order` preserved) |
| **ADM-07** | ~~Admin order status lacks state-machine guards~~ *(Stage 2 Remediated & Verified)* | `PASS` | `server/services/orderStateService.js`, `test:stage2` | Resolved (explicit transition matrix + terminal-state & permission guards enforced) |
| **CUST-02** | SMTP email credentials unconfigured (`EMAIL_USER`/`EMAIL_PASS` empty) — password resets & order confirmations only print console logs | `PARTIAL` | `server/services/emailService.js:45-50`, `server/.env` | Customers cannot receive password reset links or order receipts |
| **ARCH-02 / INFRA-04** | ~~`server/package.json` `file:..`, Nginx `1m` upload limit, root Docker user, unauthenticated Compose mongo~~ *(Stage 1 Remediated locally; live Docker build `NOT VERIFIED` — daemon offline)* | `PASS` *(static)* / `NOT VERIFIED` *(live build)* | `server/package.json`, `client/nginx.conf`, `server/Dockerfile`, `docker-compose.yml` | Verified via `docker compose config -q` & isolated `npm ci --omit=dev`; run live Docker build once daemon is up |
| **INFRA-10 / INFRA-11** | No CI/CD pipeline, no automated test suite, no Sentry error tracking, no uptime/latency alerting | `NOT IMPLEMENTED` | Missing `.github/workflows/`, `package.json` | Regressions ship unchecked; production outages go undetected |
| **PERF-01 / PERF-04** | Eager `434.85 kB` Recharts bundle loaded on public homepage (`1.12 MB` initial JS+CSS) + `2.59 MB` unoptimized hero JPEGs | `FAIL` | `client/src/routes/AppRoutes.jsx`, `client/public/images/` | Slow mobile First Contentful Paint / LCP on Indian 4G networks |
| **LEG-02 / LEG-03** | Missing India Consumer Protection (E-Commerce) Rules disclosures, DPDP Act workflows, and GST tax invoice compliance (GSTIN/HSN/CGST-SGST-IGST/PDF) | `NOT IMPLEMENTED` | `pricingService.js:111`, `Order.js`, `Footer.jsx` | Statutory non-compliance for Indian online jewellery sales |
| **PAY-06** | On-demand customer recovery & admin reconciliation (`manual_review`) implemented & automated-test verified (`3/3`); scheduled background cron & live sandbox verification pending | `PARTIAL` *(on-demand verified; cron/sandbox pending)* | `server/services/payments/paymentService.js`, `AdminPaymentsPage.jsx`, `test:stage4` | Add scheduled cron reconciliation in operations stage |

---

## 12. Medium-Priority Issues

| ID | Issue | Status | Primary Evidence | Impact |
|---|---|---|---|---|
| **ARCH-04** | Missing `catch` error handling in 4 admin pages; `AdminAnalyticsPage` hangs on infinite loader when API fails | `PARTIAL` | `AdminAnalyticsPage.jsx:29-40`, `AdminCategoriesPage.jsx`, `AdminPaymentsPage.jsx`, `AdminReviewsPage.jsx` | Poor admin UX and silent UI hangs on transient errors |
| **DB-03** | ~~Coupon `usageLimit` check-then-increment TOCTOU race~~ *(Stage 2 Remediated & Verified)* | `PASS` | `server/services/inventoryService.js`, `test:stage2` | Resolved (`5`-buyer `usageLimit=1` race -> `1` redemption, `4` rejected) |
| **DB-06 / PERF-05** | `GET /api/products?search=` scans `70/70` active products ignoring text index; `autoIndex: true` in production; unpaginated `/admin/customers`, `/payments`, `/reviews` | `PARTIAL` | `productController.js:62-71`, `db.js:68`, `adminController.js:265,430,449` | Query latency and memory degradation as catalog/orders scale |
| **DB-08** | Deleting products leaves orphaned Cloudinary/local image files and risks dangling order references | `NOT IMPLEMENTED` | `productController.js:334-344` | Storage bloat and broken historical image links |
| **SEC-09 / SEC-10** | ~~Public `/admin/login` link exposed in storefront `Footer.jsx`~~ *(Stage 3 Remediated: footer link removed, reset `tokenVersion` revocation & strict RBAC/IDOR verified; set explicit `CLIENT_URL` in production)* | `PASS` | `Footer.jsx`, `authController.js`, `test:stage3` | Resolved locally (ensure `CLIENT_URL` is configured at launch) |
| **INFRA-08 / PERF-08** | Unstructured stdout-only logs (no request IDs / log drain); serverless `maxPoolSize: 10` may exceed Atlas free/shared connection limits under bursts | `PARTIAL` | `server/app.js:64-66`, `server/config/db.js:69` | Difficult incident debugging and connection pool pressure at scale |
| **DOC-02 / DOC-03** | Wrong GitHub repo URL in `README.md` (`Diora` vs `Diora-website`); Bengaluru vs Mumbai/Jaipur contradiction; outdated seeder, API, and Vercel deployment docs | `FAIL` | `README.md:25,344,386,514`, `DATABASE-SCHEMA.md:314`, `DEPLOYMENT.md:117` | Developer onboarding confusion and mismatched brand identity |

---

## 13. Recommended Remediation Roadmap

### Phase 0 — Infrastructure Recovery & Core Safety Blockers (Target: Week 1)
1. **Unify & Restore Live Vercel Deployment (`ARCH-01`, `INFRA-01`, `INFRA-06`):** Choose one canonical topology (recommended: root `vercel.json` unified deployment or clean split projects using `VITE_API_URL` without hardcoded dead URLs), deploy to `bom1` (Mumbai), configure custom domain + HTTPS, and verify `GET /api/health` returns `200`.
2. **Restore & Harden MongoDB Atlas (`DB-07`, `INFRA-02`, `INFRA-09`):** Whitelist production egress, target explicit `/diora` database name, upgrade production cluster to M10+ with automated Cloud Backups + Continuous PITR, and test a restore drill.
3. **Configure Production Media & Email (`INFRA-03`, `CUST-02`):** Provision Cloudinary credentials in Vercel env vars, migrate all 70 catalogue & editorial assets off Pexels/Unsplash to DIORA's Cloudinary CDN (`f_auto,q_auto`), and configure production transactional SMTP/Resend with SPF/DKIM/DMARC.
4. **Fix Docker Secret Leakage & Build Bugs (`SEC-11`, `ARCH-02`, `INFRA-04`):** Add `.dockerignore` files, remove `"diora-jewellery-platform": "file:.."` from `server/package.json`, add `USER node` + `HEALTHCHECK`, fix `client/nginx.conf` (`client_max_body_size 30m`, `X-Forwarded-Proto`, gzip, security headers), and enable MongoDB auth in `docker-compose.yml`.

### Phase 1 — Real Payments, Transactions & Race-Condition Elimination (Target: Weeks 2–3)
5. **Integrate Live Payment Gateway (`PAY-01`, `PAY-05`, `PAY-06`):** Integrate Razorpay (or Stripe) with server-side order creation, HMAC-SHA256 webhook verification, automated refund execution (`refundId` tracking), and scheduled payment reconciliation. Disable `/api/payments/simulate` when `NODE_ENV=production`.
6. **Enforce Idempotency & ACID Transactions (`PAY-03`, `DB-02`, `DB-03`):** Require `Idempotency-Key` header with unique MongoDB index on checkout, wrap order placement + coupon redemption + inventory updates inside `session.withTransaction()`, and convert money fields to integer paise or strictly verified INR rounding.
7. **Eliminate Cancellation & Inventory Bugs (`DB-04`, `DB-05`, `ADM-07`):** Unify customer and admin cancellation into one transactional service using atomic state transitions (`orderStatus` precondition), valid state-machine rules, automatic refund initiation/sync, `made_to_order` guards, and `Product.availability` recalculation across cancel and rollback paths.

### Phase 2 — Security Hardening & Legal Compliance (Target: Weeks 3–4)
8. **Auth, Session & CSRF Hardening (`SEC-01`, `SEC-02`, `SEC-03`, `SEC-09`, `SEC-10`):** Add `tokenVersion` revocation on logout/password change/reset, move to same-site `httpOnly` `SameSite=Lax` cookies (remove JWT from `localStorage`), enforce CSRF token / strict `Origin` checks, require explicit `CLIENT_URL` in production, remove public `/admin/login` link from `Footer.jsx`, and add admin MFA + audit logs.
9. **Input, Upload, Email & Dependency Hardening (`SEC-04`, `SEC-05`, `SEC-06`, `SEC-08`, `SEC-12`):** Validate upload magic bytes + strip EXIF via `sharp`/`file-type`, escape all dynamic strings in `emailService.js`, escape `RegExp` inputs in `productController.js:35,60`, back rate limiting with Upstash Redis (tighten auth/guest form limits), upgrade `react-router-dom` to `^7.18.7`, and deploy frontend CSP + security headers.
10. **Legal & Indian GST Compliance (`LEG-01`, `LEG-02`, `LEG-03`):** Publish Privacy Policy, Terms & Conditions, Return/Refund Policy, and Shipping Policy; add Grievance Officer & entity disclosures, DPDP consent/Cookie Notice/account deletion; implement GSTIN, HSN codes, CGST/SGST vs IGST split, and downloadable PDF tax invoices.

### Phase 3 — Observability, CI/CD, Performance & Docs Reconciliation (Target: Week 4–5)
11. **CI/CD & Production Observability (`INFRA-08`, `INFRA-10`, `INFRA-11`):** Add GitHub Actions CI (automated integration/concurrency test suite + `vite build` + `npm audit`), integrate Sentry (React + Express), switch to structured `pino` JSON logs with a Vercel Log Drain, and configure uptime + 5xx + DB alerts.
12. **Performance & UI Resilience (`ARCH-03`, `ARCH-04`, `PERF-01`, `PERF-04`, `DB-06`, `DB-08`):** Lazy-load all admin & secondary pages via `React.lazy()` (removing `435 kB` Recharts from storefront initial load), optimize hero images to `<150 KB` WebP, switch search to `$text`/Atlas Search, paginate admin lists, disable production `autoIndex`, add `catch` + React `ErrorBoundary` across admin pages, and clean up orphaned Cloudinary assets.
13. **Documentation Alignment (`DOC-02`, `DOC-03`):** Fix `README.md` GitHub URL (`Diora-website`), reconcile Bengaluru vs Mumbai/Jaipur branding, and update `DATABASE-SCHEMA.md`, `API-DOCUMENTATION.md`, `ARCHITECTURE.md`, and `DEPLOYMENT.md`.

### Mandatory Go-Live Readiness Gate
DIORA should only be promoted to live commercial production after **all** of the following gates pass verification on a live staging/production environment:
- [ ] Live storefront & API return `200 OK` over custom HTTPS domain with strict CSP, HSTS, and CORS verified.
- [ ] Live MongoDB Atlas M10+ cluster connected (`GET /api/health` -> `200`), PITR enabled, and backup restore drill passed.
- [ ] Live Razorpay/Stripe checkout, webhook verification, idempotency, cancellation, and real refund verified end-to-end (demo simulator disabled in production).
- [ ] Concurrency regression suite passes: `0` oversells, `0` duplicate orders, `0` double-cancel stock inflations, `0` stuck `out_of_stock` statuses.
- [ ] Cloudinary direct uploads verified in production with magic-byte validation; transactional SMTP/Resend emails delivered with valid SPF/DKIM/DMARC.
- [ ] Zero High/Critical `npm audit --omit=dev` advisories across `root`, `server`, and `client`; JWT revocation and CSRF protection verified.
- [ ] Sentry, structured log drain, external uptime monitoring, and GitHub Actions CI active and green.
- [ ] All 4 Indian e-commerce legal policy pages, Grievance Officer disclosures, DPDP workflows, and GST tax invoice PDFs published and verified.

# DIORA — Remediation Stage 4: Payment Gateway Integration, Webhooks, Payment Verification & Refund Reliability

**Project:** DIORA – Handmade Jewellery & Accessories E-Commerce Platform  
**Repository:** `https://github.com/stephen226334/Diora-website` (Branch: `main`)  
**Reference Documents:** [PRODUCTION-READINESS-AUDIT.md](file:///c:/Steve%20Projects/Diora%20Website/docs/PRODUCTION-READINESS-AUDIT.md), [REMEDIATION-STAGE-1.md](file:///c:/Steve%20Projects/Diora%20Website/docs/REMEDIATION-STAGE-1.md), [REMEDIATION-STAGE-2.md](file:///c:/Steve%20Projects/Diora%20Website/docs/REMEDIATION-STAGE-2.md), [REMEDIATION-STAGE-3.md](file:///c:/Steve%20Projects/Diora%20Website/docs/REMEDIATION-STAGE-3.md)  
**Date:** 2026-12-06  
**Status:** **Stage 4 Implementation & Automated Testing Complete (`40/40` Payment Tests Passing, `40/40` Stage 3 Regressions Passing, `11/11` Stage 2 Regressions Passing, `16/16` Stage 1 Regressions Passing, Client Build `PASS`, `0` Production Dependency Vulnerabilities; Live Razorpay Sandbox Execution `NOT VERIFIED` Pending Test Account Keys)**  
**Commit / Deploy Status:** **Not committed, not pushed, not merged, not deployed** (per Deployment Policy & Stage 4 rules). Zero production data touched; zero live credentials configured; no deleted Vercel projects restored.

---

## 1. Selected Gateway & Evaluation

Three Indian payment gateways were evaluated against DIORA's INR luxury handmade jewellery commerce requirements, React SPA architecture, security posture, and operational maturity:

| Evaluation Criterion | **Razorpay (Selected)** | Cashfree Payments | PhonePe Payment Gateway |
|---|---|---|---|
| **INR Payment Methods** | UPI (Intent/Collect/QR), Credit & Debit Cards (Visa/MC/RuPay), Netbanking, Wallets | UPI, Cards, Netbanking, Wallets | UPI, Cards, Netbanking |
| **Checkout UX in React SPA** | Official `Checkout.js` modal overlay (`https://checkout.razorpay.com/v1/checkout.js`) — preserves SPA state without full-page redirect loss | Drop-in JS SDK / redirect | Redirect / iframe flow |
| **Server-Side Verification** | Official HMAC-SHA256 (`order_id\|payment_id` signed with `RAZORPAY_KEY_SECRET`) + `GET /v1/payments/:id` authoritative fetch | Order status fetch + webhook signature | SHA256 X-VERIFY header + status polling |
| **Webhook Authentication** | Raw-body HMAC-SHA256 (`X-Razorpay-Signature`) + unique `X-Razorpay-Event-Id` header | Timestamp + HMAC-SHA256 | Base64 payload + SHA256 checksum |
| **Refund API Support** | Full & partial refunds (`POST /v1/payments/:id/refund`), `normal`/`optimum` speed, `GET /v1/refunds/:id`, `refund.*` webhooks | Full & partial refunds | Full & partial refunds |
| **Idempotency & Minor Units** | Native integer paise (`INR * 100`), receipt binding + local DB `IdempotencyKey` + partial unique `gatewayOrderId`/`gatewayPaymentId` | Decimal rupees + order ID | Paise minor units |
| **Sandbox Availability** | Free self-serve Test Mode (`rzp_test_*`) with test UPI & test cards | Free sandbox account | UAT credentials via onboarding |
| **Dependency Footprint** | Zero new npm dependencies required — clean REST API v1 (`https://api.razorpay.com/v1`) via Node built-in `fetch` + `crypto` | Official SDK or REST | REST + checksum |

**Selection Decision:** **Razorpay** is selected as DIORA's primary payment provider behind a clean provider abstraction ([paymentProvider.js](file:///c:/Steve%20Projects/Diora%20Website/server/services/payments/paymentProvider.js) + [razorpayProvider.js](file:///c:/Steve%20Projects/Diora%20Website/server/services/payments/razorpayProvider.js)) implementing `createPaymentOrder()`, `verifyPayment()`, `verifyWebhook()`, `fetchPayment()`, `fetchOrderPayments()`, `createRefund()`, and `fetchRefund()`. Adding Cashfree or PhonePe in the future requires only registering a new provider implementation without rewriting order, inventory, webhook, or refund domain logic.

---

## 2. Architecture & Payment Lifecycle

### 2.1 Provider Abstraction & Separation of Concerns
- **Gateway Transport & Cryptography Layer:** [`server/services/payments/razorpayProvider.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/payments/razorpayProvider.js) isolates all Razorpay REST API v1 HTTP calls, HTTP Basic Auth, `15s` request timeouts, payload normalization, and constant-time HMAC-SHA256 verification.
- **Provider Registry:** [`server/services/payments/paymentProvider.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/payments/paymentProvider.js) decouples domain services from concrete providers via `getPaymentProvider()` / `registerPaymentProvider()`.
- **Payment State Machine:** [`server/services/payments/paymentStateMachine.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/payments/paymentStateMachine.js) enforces explicit allowed transitions and integrates seamlessly with Stage 2's [`server/services/orderStateService.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/orderStateService.js).
- **Transactional Payment Service:** [`server/services/payments/paymentService.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/payments/paymentService.js) orchestrates checkout order creation, gateway order creation, signature verification, webhook event processing, refunds, and recovery/reconciliation using Stage 2's `runInTransaction()` (`session.withTransaction()`).

### 2.2 Authoritative Checkout & Inventory Flow
1. **Online Gateway Order (`POST /api/orders/checkout`):** Calculates authoritative subtotal, coupon discount, shipping, and GST server-side from MongoDB (`pricingService.js`), creates a local `Order` with `orderStatus: 'pending'`, `paymentStatus: 'pending'`, `inventoryDeducted: false`, and leaves customer cart and product stock intact so payment failures or abandoned tabs never deplete stock or wipe the bag.
2. **COD Order (`POST /api/orders/checkout` with `paymentMethod: 'COD'`):** Atomically deducts stock, redeems coupon, clears cart, creates a non-demo `Payment` (`provider: 'cod'`, `isDemo: false`, `status: 'pending'`), and confirms the order (`orderStatus: 'confirmed'`, `inventoryDeducted: true`) in one ACID transaction.
3. **Gateway Payment Order (`POST /api/payments/orders`):** Verifies customer ownership & order eligibility, computes `amountPaise = Math.round(order.totalAmount * 100)` exclusively from the DB order, prevents multiple active gateway orders for the same local order, calls Razorpay `POST /v1/orders`, persists `Payment` (`status: 'created'`, `gatewayOrderId`, `isDemo: false`), and returns strictly public checkout parameters (`keyId`, `gatewayOrderId`, `amountPaise`, `currency`, `receipt`, `prefill`).
4. **Verified Capture (via `POST /api/payments/verify`, `POST /api/webhooks/razorpay`, or `GET /api/payments/orders/:orderId/status`):** Runs ONE canonical `capturePaymentTransactional()` inside `runInTransaction()` — verifying amount & currency against the DB order, deducting inventory and redeeming coupon **at most once** (`inventoryDeducted: false -> true`), clearing customer cart, setting `Payment.status = 'captured'` and `Order.paymentStatus = 'paid'` + `orderStatus = 'confirmed'`, and recording append-only `statusHistory`.

### 2.3 Enforced Payment State Machine
- **Canonical States:** `created`, `pending`, `authorized`, `captured`, `failed`, `cancelled`, `refund_pending`, `partially_refunded`, `refunded` *(retaining legacy demo/Stage 2 aliases `initiated`, `processing`, `success` cleanly for backwards compatibility)*.
- **Strict Guards:**
  - `created -> pending | authorized | captured | failed | cancelled`
  - `authorized -> captured | failed | cancelled`
  - `captured -> refund_pending | partially_refunded | refunded` *(backward transitions to `failed`, `cancelled`, `authorized`, or `created` are strictly forbidden with `409` or ignored safely on stale webhooks)*
  - `failed`, `cancelled`, and `refunded` are terminal per payment attempt *(a failed attempt preserves the `Order` so the customer can initiate a fresh retry `Payment` attempt cleanly)*.
  - `Order.paymentStatus` stays synchronized across `pending`, `paid`, `failed`, `cancelled`, `refund_pending`, `partially_refunded`, and `refunded`.

### 2.4 Schema & Index Additions
- [`server/models/Payment.js`](file:///c:/Steve%20Projects/Diora%20Website/server/models/Payment.js): Added `provider`, `mode`, `amountPaise`, `gatewayOrderId` (partial unique index `{ provider, gatewayOrderId }`), `gatewayPaymentId` (partial unique index `{ provider, gatewayPaymentId }`), `receipt`, `verifiedAt`, `verificationMethod`, `refundedAmount`, `refundedAmountPaise`, append-only `refunds[]` ledger, and `reconciliation` subdocument. Kept `isDemo` immutable (`default: false`).
- [`server/models/Order.js`](file:///c:/Steve%20Projects/Diora%20Website/server/models/Order.js): Added `paymentProvider`, `inventoryDeducted`, `needsManualReview`, `manualReviewReason`, expanded `paymentMethod` (`NETBANKING`, `WALLET`, `ONLINE`) and `paymentStatus` (`partially_refunded`).
- [`server/models/WebhookEvent.js`](file:///c:/Steve%20Projects/Diora%20Website/server/models/WebhookEvent.js): New model enforcing unique `{ provider: 1, eventId: 1 }` event deduplication, processing status (`processing | processed | failed | ignored`), retry `attempts`, `lastError`, and safe non-PII `payloadSummary`.
- [`server/models/IdempotencyKey.js`](file:///c:/Steve%20Projects/Diora%20Website/server/models/IdempotencyKey.js): Expanded `scope` enum to `['checkout', 'payment_order', 'refund']`.

---

## 3. API Endpoints

| Method | Path | Auth / Protection | Purpose |
|---|---|---|---|
| `GET` | `/api/payments/config` | Public (`no-store`) | Returns strictly public payment capabilities (`provider`, `mode`, `currency`, `gatewayReady`, public `keyId`, `demoEnabled`). Never returns secrets. |
| `POST` | `/api/orders/checkout` | Customer (`protect`, CSRF, `checkoutLimiter`, `Idempotency-Key`) | Creates authoritative pending online `Order` (`inventoryDeducted: false`) or confirmed `COD` order. |
| `POST` | `/api/payments/orders` | Customer (`protect`, CSRF, `checkoutLimiter`, `Idempotency-Key`) | Creates or idempotently reuses an active server-side Razorpay payment order for an owned local order. Rejects client-supplied amounts/currency/status (`400`). |
| `POST` | `/api/payments/verify` | Customer (`protect`, CSRF, `checkoutLimiter`) | Verifies Razorpay HMAC-SHA256 callback signature + authoritative `fetchPayment` amount/order check, then atomically captures payment & confirms order. |
| `GET` | `/api/payments/orders/:orderId/status` | Owner or Admin (`protect`, `no-store`) | Returns authoritative DB payment/order status and safely recovers lost callbacks by querying Razorpay when pending. Ignores any client query claims. |
| `POST` | `/api/webhooks/razorpay` | Raw-body HMAC-SHA256 (`X-Razorpay-Signature`, `webhookLimiter`) | Mounted **before** `express.json()` with `express.raw()`. Idempotently processes `payment.authorized`, `payment.captured`, `order.paid`, `payment.failed`, `refund.created`, `refund.processed`, `refund.failed`. |
| `POST` | `/api/admin/payments/:id/refund` | Admin (`protect`, `authorize('admin')`, CSRF, `Idempotency-Key`) | Initiates full or partial refund via Razorpay Refunds API. Never marks `refunded` before gateway confirmation; never restocks shipped/delivered items. |
| `POST` | `/api/admin/payments/:id/reconcile` | Admin (`protect`, `authorize('admin')`, CSRF) | Idempotently reconciles payment & pending refunds against Razorpay APIs; flags discrepancies as `manual_review` without auto-refunding or auto-cancelling. |
| `POST` | `/api/payments/simulate` | Customer (`protect`, CSRF, `checkoutLimiter`) — **BLOCKED (`403`) in Production & `PAYMENT_MODE=live`** | Retained strictly for local development and automated Stage 2/3 regression tests. |

---

## 4. Environment Variables

Updated [`server/.env.example`](file:///c:/Steve%20Projects/Diora%20Website/server/.env.example) with placeholder entries only (zero real credentials committed; zero secret keys in `client/.env.example` or frontend bundles):

| Variable | Scope | Description |
|---|---|---|
| `PAYMENT_PROVIDER` | Backend | Active gateway provider key (`razorpay`). |
| `PAYMENT_MODE` | Backend | `sandbox` (Razorpay Test Mode), `live` (Production with `rzp_live_*`), or `demo` (local dev/test only; **rejected in production**). |
| `PAYMENT_CURRENCY` | Backend | Authoritative settlement currency (`INR`). |
| `RAZORPAY_KEY_ID` | Backend -> Public Checkout Payload | Razorpay Key ID (`rzp_test_*` in sandbox, `rzp_live_*` in live). |
| `RAZORPAY_KEY_SECRET` | **Backend Secret Only** | Razorpay API Key Secret for Basic Auth and checkout HMAC-SHA256 verification. Never exposed to frontend, logs, or responses. |
| `RAZORPAY_WEBHOOK_SECRET` | **Backend Secret Only** | Razorpay Webhook Signing Secret for raw-body `X-Razorpay-Signature` verification. Never exposed to frontend, logs, or responses. |

**Startup & Readiness Enforcement ([`server/config/paymentConfig.js`](file:///c:/Steve%20Projects/Diora%20Website/server/config/paymentConfig.js), [`server/config/env.js`](file:///c:/Steve%20Projects/Diora%20Website/server/config/env.js), [`server/app.js`](file:///c:/Steve%20Projects/Diora%20Website/server/app.js)):**
- In `NODE_ENV=production` (or Vercel production): `PAYMENT_MODE=demo` is rejected, missing or placeholder `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` / `RAZORPAY_WEBHOOK_SECRET` fail `validateRuntimeEnvironment()` (preventing `server.js` from starting), mode/key-prefix mismatches (`live` requires `rzp_live_*`, `sandbox` requires `rzp_test_*`) are rejected, and `GET /api/health` returns HTTP `503` degraded (`payment.ready: false`).
- In local development and test modes: missing gateway secrets emit non-blocking warnings so local development and automated suites run cleanly without requiring live credentials.

---

## 5. Signature Verification Design

Implemented in [`server/services/payments/razorpayProvider.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/payments/razorpayProvider.js) and [`server/services/payments/paymentService.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/payments/paymentService.js):
1. Validates customer ownership of local `orderId` (`403` otherwise) and confirms the supplied `gatewayOrderId` is bound to that exact local `orderId` (`400` otherwise).
2. Rejects any `Payment` with `isDemo === true` (`400`).
3. Validates `order_*`, `pay_*`, and 64-hex signature formats before cryptography.
4. Computes `HMAC-SHA256("${gatewayOrderId}|${gatewayPaymentId}", RAZORPAY_KEY_SECRET)` and compares digests via `crypto.timingSafeEqual` (constant-time comparison).
5. Calls `provider.fetchPayment(gatewayPaymentId)` server-to-server to verify authoritative `order_id`, `amount` (paise), `currency`, and `status` (`captured` or `authorized`) before atomically marking the order paid.
6. Never logs raw signatures, Basic Auth headers, or `RAZORPAY_KEY_SECRET`.

---

## 6. Webhook Processing & Idempotency

Implemented in [`server/app.js`](file:///c:/Steve%20Projects/Diora%20Website/server/app.js), [`server/routes/webhookRoutes.js`](file:///c:/Steve%20Projects/Diora%20Website/server/routes/webhookRoutes.js), [`server/models/WebhookEvent.js`](file:///c:/Steve%20Projects/Diora%20Website/server/models/WebhookEvent.js), and `processRazorpayWebhook()`:
- **Raw Body Capture:** `/api/webhooks` is mounted **before** `express.json()` with `express.raw({ type: 'application/json', limit: '1mb' })`, ensuring `X-Razorpay-Signature` is verified against the exact raw bytes received over HTTP.
- **Unique Event Idempotency:** Every webhook claims a unique `{ provider: 'razorpay', eventId }` document (`X-Razorpay-Event-Id` header or SHA-256 of raw body). Already `processed` or `ignored` events immediately return `200 { duplicate: true }`.
- **Safe Retries & Non-Acknowledgement on Failure:** `WebhookEvent.status` is only updated to `'processed'` **inside the same MongoDB transaction** as the `Payment`/`Order` mutation. If database persistence fails, the transaction rolls back completely, `WebhookEvent` is recorded as `'failed'`, and the endpoint returns HTTP `500` so Razorpay retries automatically. Subsequent deliveries of the same `eventId` reclaim `'failed'` records (`$inc: { attempts: 1 }`) and complete cleanly.
- **Out-of-Order & Late-Event Protection:** `payment.authorized` arriving after `payment.captured` and `payment.failed` arriving after `payment.captured` are safely logged in `statusHistory` without downgrading captured/paid/refunded states. Unknown events are saved as `'ignored'` and return `200 OK`.

---

## 7. Refund Workflow

Implemented in `initiateAdminRefund()`, `applyRefundUpdateInSession()`, `POST /api/admin/payments/:id/refund`, and [`client/src/pages/admin/AdminPaymentsPage.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/pages/admin/AdminPaymentsPage.jsx):
- **Strict RBAC:** Admin-only (`401` unauthenticated, `403` customer).
- **Eligibility & Amount Bounds:** Requires a non-demo captured Razorpay payment with a `gatewayPaymentId`. Computes remaining refundable balance in integer paise (`capturedPaise - verifiedRefundedPaise - pendingRefundPaise`) and rejects over-refunds with `400` before calling Razorpay.
- **Full & Partial Refunds + Idempotency:** Backed by `IdempotencyKey` (`scope: 'refund'`). Repeated requests with the same `Idempotency-Key` return `X-Idempotent-Replayed: true` without invoking Razorpay a second time; mismatched payloads with the same key return `409`.
- **Verified Confirmation Rule:** A gateway `pending` refund transitions `Payment` & `Order` to `refund_pending` (with `refundedAmount` unchanged). Only gateway `'processed'` confirmation (synchronous response, `refund.processed` webhook, or admin reconciliation `fetchRefund`) increments `refundedAmount` and moves states to `partially_refunded` or `refunded`. Failed refunds remain accurately recorded (`refunds[].status = 'failed'`) without marking the payment refunded.
- **Inventory & Fulfilment Policy Preservation:** Initiating a refund NEVER automatically restocks shipped or delivered inventory; stock restoration occurs only through eligible pre-shipment cancellations (`cancelOrderTransactional`).

---

## 8. Reconciliation & Recovery

Implemented in `getAuthoritativeOrderPaymentStatus()`, `reconcilePaymentCore()`, and `reconcilePaymentAdmin()`:
- **Customer Recovery (`GET /api/payments/orders/:orderId/status`):** Used automatically on page reload at `/payment/:orderId` and via the "Check / Recover Payment Status" button. Ignores any client query claims; when a payment is still `created`/`pending`/`authorized`, queries Razorpay `GET /v1/orders/:id/payments` and atomically recovers verified captures so lost callbacks or closed tabs recover seamlessly.
- **Admin Reconciliation (`POST /api/admin/payments/:id/reconcile`):** Idempotently checks uncaptured payments, pending refunds (`GET /v1/refunds/:id`), and captured payment alignment (`GET /v1/payments/:id`), recording `reconciliation.lastCheckedAt`, `lastCheckedBy`, `status`, and `discrepancy`.
- **Manual Review Safety:** Amount mismatches or multiple captured gateway payments on a single gateway order are flagged `reconciliation.status = 'manual_review'` and `order.needsManualReview = true` without auto-confirming, auto-cancelling, or auto-refunding.

---

## 9. Demo-Mode Separation

- `isDemoPaymentAllowed()` ([`server/config/paymentConfig.js`](file:///c:/Steve%20Projects/Diora%20Website/server/config/paymentConfig.js)) returns `false` whenever `NODE_ENV=production`, `VERCEL` is set, or `PAYMENT_MODE=live`.
- `POST /api/payments/simulate` immediately returns **`403 Forbidden`** when demo mode is disallowed.
- `GET /api/payments/config` reports `demoEnabled: false` in production, causing [`CheckoutPage.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/pages/customer/CheckoutPage.jsx) and [`DemoPaymentGatewayPage.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/pages/customer/DemoPaymentGatewayPage.jsx) to disable demo checkout.
- `Payment.isDemo` is `immutable: true` in Mongoose, and gateway verification/webhooks/refunds/reconciliation explicitly reject `isDemo === true` records (`400`).

---

## 10. Security Controls & Files Changed

- **CSP Updated for Razorpay Checkout:** Updated `Content-Security-Policy` in [`vercel.json`](file:///c:/Steve%20Projects/Diora%20Website/vercel.json), [`client/vercel.json`](file:///c:/Steve%20Projects/Diora%20Website/client/vercel.json), and [`client/nginx.conf`](file:///c:/Steve%20Projects/Diora%20Website/client/nginx.conf) to allow `script-src 'self' https://checkout.razorpay.com` and `frame-src 'self' https://api.razorpay.com https://checkout.razorpay.com` while preserving strict `object-src 'none'`, `frame-ancestors 'none'`, and `form-action 'self'`.
- **Log Redaction:** Extended [`server/middleware/errorMiddleware.js`](file:///c:/Steve%20Projects/Diora%20Website/server/middleware/errorMiddleware.js) to redact `Basic <token>`, `rzp_test_*`/`rzp_live_*`, and `signature=...`.
- **Frontend Bundle Hygiene:** Scanned `client/dist/` after production build — `0` matches for gateway secrets, private keys, or `localStorage` auth token writes.

### Stage 4 Files Created (7)
1. [`server/config/paymentConfig.js`](file:///c:/Steve%20Projects/Diora%20Website/server/config/paymentConfig.js)
2. [`server/services/payments/razorpayProvider.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/payments/razorpayProvider.js)
3. [`server/services/payments/paymentProvider.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/payments/paymentProvider.js)
4. [`server/services/payments/paymentStateMachine.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/payments/paymentStateMachine.js)
5. [`server/services/payments/paymentService.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/payments/paymentService.js)
6. [`server/models/WebhookEvent.js`](file:///c:/Steve%20Projects/Diora%20Website/server/models/WebhookEvent.js)
7. [`server/routes/webhookRoutes.js`](file:///c:/Steve%20Projects/Diora%20Website/server/routes/webhookRoutes.js)
8. [`server/tests/stage4-payment.test.mjs`](file:///c:/Steve%20Projects/Diora%20Website/server/tests/stage4-payment.test.mjs)
9. [`client/src/utils/razorpayLoader.js`](file:///c:/Steve%20Projects/Diora%20Website/client/src/utils/razorpayLoader.js)
10. [`client/src/pages/customer/PaymentCheckoutPage.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/pages/customer/PaymentCheckoutPage.jsx)
11. [`docs/REMEDIATION-STAGE-4.md`](file:///c:/Steve%20Projects/Diora%20Website/docs/REMEDIATION-STAGE-4.md)

### Stage 4 Files Modified (21)
- Backend: [`server/app.js`](file:///c:/Steve%20Projects/Diora%20Website/server/app.js), [`server/config/env.js`](file:///c:/Steve%20Projects/Diora%20Website/server/config/env.js), [`server/.env.example`](file:///c:/Steve%20Projects/Diora%20Website/server/.env.example), [`server/package.json`](file:///c:/Steve%20Projects/Diora%20Website/server/package.json), [`server/models/Payment.js`](file:///c:/Steve%20Projects/Diora%20Website/server/models/Payment.js), [`server/models/Order.js`](file:///c:/Steve%20Projects/Diora%20Website/server/models/Order.js), [`server/models/IdempotencyKey.js`](file:///c:/Steve%20Projects/Diora%20Website/server/models/IdempotencyKey.js), [`server/services/orderStateService.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/orderStateService.js), [`server/controllers/paymentAndOrderController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/paymentAndOrderController.js), [`server/controllers/adminController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/adminController.js), [`server/middleware/rateLimitMiddleware.js`](file:///c:/Steve%20Projects/Diora%20Website/server/middleware/rateLimitMiddleware.js), [`server/middleware/errorMiddleware.js`](file:///c:/Steve%20Projects/Diora%20Website/server/middleware/errorMiddleware.js), [`server/routes/paymentRoutes.js`](file:///c:/Steve%20Projects/Diora%20Website/server/routes/paymentRoutes.js), [`server/routes/orderRoutes.js`](file:///c:/Steve%20Projects/Diora%20Website/server/routes/orderRoutes.js), [`server/routes/adminRoutes.js`](file:///c:/Steve%20Projects/Diora%20Website/server/routes/adminRoutes.js), [`server/seeders/seedProduction.js`](file:///c:/Steve%20Projects/Diora%20Website/server/seeders/seedProduction.js).
- Frontend & Infra/Docs: [`client/src/routes/AppRoutes.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/routes/AppRoutes.jsx), [`client/src/pages/customer/CheckoutPage.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/pages/customer/CheckoutPage.jsx), [`client/src/pages/customer/DemoPaymentGatewayPage.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/pages/customer/DemoPaymentGatewayPage.jsx), [`client/src/pages/customer/OrderConfirmationPage.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/pages/customer/OrderConfirmationPage.jsx), [`client/src/components/common/StatusBadge.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/components/common/StatusBadge.jsx), [`client/src/pages/admin/AdminPaymentsPage.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/pages/admin/AdminPaymentsPage.jsx), [`vercel.json`](file:///c:/Steve%20Projects/Diora%20Website/vercel.json), [`client/vercel.json`](file:///c:/Steve%20Projects/Diora%20Website/client/vercel.json), [`client/nginx.conf`](file:///c:/Steve%20Projects/Diora%20Website/client/nginx.conf), [`docs/PRODUCTION-READINESS-AUDIT.md`](file:///c:/Steve%20Projects/Diora%20Website/docs/PRODUCTION-READINESS-AUDIT.md).

---

## 11. Automated Test & Regression Results

| Suite | Command | Result | Exact Counts | Duration |
|---|---|---|---|---|
| **Stage 4 Payment Suite** | `npm --prefix server run test:stage4` | **`PASS`** | **`40/40` passed**, `0` failed, `0` skipped | `17.64s` |
| **Stage 3 Security Regression** | `npm --prefix server run test:stage3` | **`PASS`** | **`40/40` passed**, `0` failed, `0` skipped | `14.28s` |
| **Stage 2 Concurrency/DB Regression** | `npm --prefix server run test:stage2` | **`PASS`** | **`11/11` passed**, `0` failed, `0` skipped | `9.14s` |
| **Stage 1 Infrastructure Regression** | `validate_stage1.mjs` + `docker compose config -q` | **`PASS`** | **`16/16` passed**, `0` failed, Compose exit `0` | `<3s` |
| **Frontend Production Build** | `npm --prefix client run build` | **`PASS`** | `2472` modules built, `MATCH_COUNT=0` secret scan | `7.83s` |
| **Production Dependency Audits** | `npm audit --omit=dev` (root, server, client) | **`PASS`** | **`0` vulnerabilities** across all 3 workspaces | `<5s` |

### Stage 4 Payment Test Breakdown (40/40 PASS)
- **Gateway Order Creation (Tests 1–7):** `7/7 PASS` — authenticated creation & zero secret leakage, `401` unauthenticated, `403` cross-customer ownership, `400` client amount/currency/status rejection, authoritative paise match (`824000`), `Idempotency-Key` replay (`X-Idempotent-Replayed: true`) & `409` mismatch, duplicate active gateway attempt reuse.
- **Signature Verification (Tests 8–13):** `6/6 PASS` — valid HMAC-SHA256 accepted, invalid/missing/1-char tampered signatures rejected (`400`), wrong gateway order ID rejected (`400`), valid signature bound to wrong local order rejected (`400`).
- **Payment State Consistency (Tests 14–20):** `7/7 PASS` — atomic capture/order-confirm/stock-deduct/cart-clear, failed payment preserves cart & stock, duplicate verify callback idempotent, late `payment.failed` cannot overwrite verified capture, invalid transitions rejected (`409`), mid-transaction fault rolls back Payment + Order + Stock atomically, gateway amount mismatch rejected (`400`).
- **Webhooks (Tests 21–27):** `7/7 PASS` — valid raw-body HMAC-SHA256 capture webhook accepted, invalid/missing signatures rejected (`401`), duplicate `X-Razorpay-Event-Id` processed once, out-of-order `payment.authorized` after capture safely ignored, unknown `subscription.charged` ignored (`200`), interrupted webhook retries cleanly (`attempts: 2`), failed persistence returns `500` (not `200`) and rolls back cleanly.
- **Refunds (Tests 28–35):** `8/8 PASS` — admin refund succeeds without restocking shipped item, customer (`403`) & unauthenticated (`401`) blocked, over-refund rejected (`400`) with zero gateway call, duplicate refund `Idempotency-Key` idempotent (`409` on mismatch), pending refund stays `refund_pending`, failed refund stays `captured`/`paid` with failed attempt logged, `refund.processed` webhook updates Payment & Order consistently, partial refunds tracked accurately with balance cap.
- **Recovery & Environment Separation (Tests 36–40):** `5/5 PASS` — lost frontend callback recovered via `/api/payments/orders/:orderId/status`, delayed webhook after recovery causes zero duplicate payment or stock change, forged client query status ignored & gateway mismatch flagged `manual_review`, demo endpoint rejected (`403`) in production & `live` mode, missing production secrets fail startup (`server.js` exits non-zero) and degrade `/api/health` (`503`).

---

## 12. Sandbox Verification & External Requirements Status

Honest classification of verification status as of `2026-12-06`:

| Verification Dimension | Status | Detail |
|---|---|---|
| **Gateway Contract, Crypto, Webhooks, Refunds & Recovery** | **`IMPLEMENTED & AUTOMATED-TEST VERIFIED`** | Verified `40/40 PASS` via real HTTP requests against an embedded mock Razorpay REST API v1 server + isolated MongoDB 8.0 replica set. |
| **Live Razorpay Test-Mode Sandbox Execution** | **`NOT VERIFIED`** | No Razorpay sandbox credentials (`rzp_test_*`) are present in this local environment. Once test keys are added to `server/.env`, execute the manual sandbox walkthrough in Section 14. |
| **Production Gateway Credentials** | **`NOT CONFIGURED`** | `rzp_live_*` key ID, key secret, and production webhook secret intentionally omitted until post-Stage-7 launch approval. |
| **Razorpay Merchant KYC & Business Verification** | **`EXTERNAL REQUIREMENT PENDING`** | Live Razorpay activation requires business registration, GSTIN, bank settlement account, and live legal policy pages (Privacy, Terms, Refund/Cancellation, Shipping — scheduled in a later stage). |

---

## 13. External Account & Configuration Checklist (Before Production Launch)

1. Create a Razorpay Merchant Account and complete Indian business KYC + settlement bank verification (requires live Privacy Policy, Terms, Refund, Shipping, and Contact pages).
2. Generate **Test Mode** keys (`rzp_test_*`) first to run the live sandbox verification checklist below.
3. Configure a Razorpay Webhook pointing to `https://<your-api-domain>/api/webhooks/razorpay` subscribed to: `payment.authorized`, `payment.captured`, `payment.failed`, `order.paid`, `refund.created`, `refund.processed`, `refund.failed`, and store the generated webhook secret in `RAZORPAY_WEBHOOK_SECRET`.
4. Only after passing all 7 stages and receiving explicit go-live approval, switch `PAYMENT_MODE=live` and configure `rzp_live_*` keys + live webhook secret in production hosting secrets.

---

## 14. Remaining Risks & Manual Verification Steps

### Remaining Risks
- **Live Razorpay Sandbox Handshake Pending:** Real network execution against `https://api.razorpay.com/v1` and browser `checkout.razorpay.com` modal rendering require real `rzp_test_*` keys (currently `NOT VERIFIED`).
- **Scheduled Background Reconciliation Cron:** On-demand customer recovery (`GET /api/payments/orders/:orderId/status`) and admin reconciliation (`POST /api/admin/payments/:id/reconcile`) are implemented; an automated periodic background cron job for abandoned pending orders should be added during the observability/operations stage.
- **Prior Stage External Blockers (Unchanged):** MongoDB Atlas IP allowlist (`BLOCKED`), Docker Desktop daemon offline (`NOT VERIFIED`), Cloudinary/SMTP/Redis provisioning, and Stages 5–7 (legal compliance, performance, CI/CD, monitoring, and post-Stage-7 deployment).

### Manual Sandbox Walkthrough (Once `rzp_test_*` Keys Are Added Locally)
1. Set `PAYMENT_MODE=sandbox`, `RAZORPAY_KEY_ID=rzp_test_...`, `RAZORPAY_KEY_SECRET=...`, and `RAZORPAY_WEBHOOK_SECRET=...` in `server/.env`.
2. Start backend (`npm --prefix server run dev`) and frontend (`npm --prefix client run dev`).
3. Add an item to cart -> `/checkout` -> select UPI or Card -> click **Proceed to Secure Payment** -> click **Pay via Razorpay** -> complete payment using Razorpay Test UPI (`success@razorpay`) or Test Card -> confirm redirect to `/order-confirmation/:id` with real `pay_*` reference and decremented stock.
4. Repeat checkout and close the tab mid-payment -> revisit `/payment/:orderId` and click **Check / Recover Payment Status**.
5. Sign in as Admin -> `/admin/payments` -> test **Reconcile** and partial/full **Refund** on a captured sandbox payment.

---

## 15. Final Stage 4 Verdict

### **STAGE 4 VERDICT: `PASS` (Implemented & Automated-Test Verified; Live Sandbox Execution `NOT VERIFIED` Pending Test Keys)**

All Stage 4 acceptance criteria are met with `40/40` payment tests passing, `0` Stage 1–3 regressions (`107/107` total local checks passing), `0` production dependency vulnerabilities, clean frontend production build (`7.83s`, `0` secret leaks), and strict demo-mode exclusion in production. **Work paused after Stage 4 awaiting your review and explicit approval before Stage 5.**

# DIORA — Remediation Stage 2: Database Integrity, Order Consistency & Concurrency

**Project:** DIORA – Handmade Jewellery & Accessories E-Commerce Platform  
**Repository:** `https://github.com/stephen226334/Diora-website` (Branch: `main`)  
**Reference Documents:** [PRODUCTION-READINESS-AUDIT.md](file:///c:/Steve%20Projects/Diora%20Website/docs/PRODUCTION-READINESS-AUDIT.md), [REMEDIATION-STAGE-1.md](file:///c:/Steve%20Projects/Diora%20Website/docs/REMEDIATION-STAGE-1.md)  
**Date:** 2026-12-06  
**Status:** **All Stage 2 Database Integrity, Concurrency, State Machine & Transaction Requirements Complete (`11/11` Automated Tests Passing)**  
**Commit / Deploy Status:** **Not committed, not pushed, not deployed** (per Deployment Policy & Stage 2 rules). Zero production customer or order data was touched; no real payment gateway was integrated in this stage.

---

## 1. Executive Summary

Stage 2 resolved all critical database integrity, duplicate-order, concurrency race, inventory recovery, payment-history consistency, order state-machine, and multi-document ACID transaction defects identified in the production readiness audit:

1. **Duplicate Order Prevention (`PAY-03` -> `PASS`):** Added `Idempotency-Key` support backed by unique database constraints on both `IdempotencyKey` (`{ user, scope, key }`) and `Order` (`{ user, idempotencyKey }` partial unique index), payload fingerprinting (`409` on mismatched key reuse), post-cart-clear replay (`X-Idempotent-Replayed: true`), 15-second implicit burst deduplication when no header is supplied, CORS header allowlisting, and automatic per-attempt UUID keys in `DemoPaymentGatewayPage.jsx`.
2. **Double-Cancellation Race Elimination (`DB-04` -> `PASS`):** Unified customer and admin cancellation into `cancelOrderTransactional()` using an atomic conditional `Order.findOneAndUpdate` claim (`orderStatus: { $in: allowedStatuses }, inventoryRestored: { $ne: true }`) inside a MongoDB ACID transaction, guaranteeing stock is restored **at most once** even under simultaneous concurrent cancellations.
3. **Inventory & Coupon Consistency (`DB-01`, `DB-03`, `DB-05` -> `PASS`):** Replaced non-atomic stock updates with canonical deadlock-free aggregation-pipeline updates (`inventoryService.js`) that update `stock`, `salesCount`, and `availability` atomically in a single write, preserve `made_to_order` products without inflating stock, recover `out_of_stock` items to `low_stock`/`in_stock` on cancellation/rollback, and enforce `Coupon.usageLimit` atomically (`redeemCouponInTransaction`).
4. **Payment Status Consistency & Verified-Refund Enforcement (`PAY-05` -> `PARTIAL` [Stage 2 local ledger sync `PASS`; live gateway execution deferred to payment-gateway stage]):** Paid orders cancelled by either customer or admin now transition BOTH `Order.paymentStatus` and `Payment.status` to **`refund_pending`** (never blindly marking `refunded` without verified refund execution), preserve immutable `Payment.statusHistory`, and enforce an explicit verified-refund guard (`refundVerification.verified === true` + valid reference) before transitioning `refund_pending -> refunded`. Unpaid COD cancellations consistently set both to `cancelled`; COD delivery atomically syncs both to `paid`/`success`.
5. **Real MongoDB ACID Transactions (`DB-02`, `ARCH-05` -> `PASS`):** Implemented `runInTransaction()` (`server/utils/dbTransaction.js`) using `mongoose.startSession()` + `session.withTransaction()` with transient `WriteConflict`/`TransientTransactionError` jittered retry, full atomic rollback across `Product`, `Coupon`, `Payment`, `Order`, `Cart`, and `IdempotencyKey`, and strict refusal (`503 MONGO_TRANSACTIONS_UNSUPPORTED`) without silently falling back to unsafe sequential writes on standalone `mongod`.
6. **Order State Machine & Permission Enforcement (`ADM-07`, `CUST-11` -> `PASS`):** Implemented `orderStateService.js` defining explicit allowed transitions, terminal states (`delivered`, `cancelled`), strict customer vs. admin cancellation permissions, and append-only `statusHistory`.

---

## 2. MongoDB Atlas & Local Transaction Requirements Evaluation

- **MongoDB Atlas (Production Target):** All MongoDB Atlas tiers (M0, Flex, M10+) run as **replica sets**, natively supporting multi-document ACID transactions (`session.withTransaction()`) with `readConcern: 'majority'` and `writeConcern: { w: 'majority' }`.
- **Collection Pre-Creation:** Under parallel concurrent transactions, implicit collection creation can trigger MongoDB catalog lock contention. `ensureTransactionalCollectionsReady()` in `server/utils/dbTransaction.js` ensures transactional collections exist prior to executing parallel transactions, and `server/seeders/seedProduction.js` creates all schema indexes including `IdempotencyKey.createIndexes()`.
- **Standalone Local `mongod` Behavior (No Unsafe Silent Fallback):** Inspecting the local Windows MongoDB service on `127.0.0.1:27017` confirmed it runs as standalone (`setName: null`), where MongoDB rejects transactions with error code `20` (`IllegalOperation`). Per Stage 2 rules, `runInTransaction()` **refuses to silently fall back to non-transactional sequential writes** and instead returns HTTP `503` (`MONGO_TRANSACTIONS_UNSUPPORTED`). To test locally with transactions, run `mongod --replSet rs0` + `rs.initiate()`, or run the self-contained Stage 2 test suite (`npm --prefix server run test:stage2`), which automatically boots and cleans up an ephemeral local MongoDB 8.0 single-node replica set.

---

## 3. Complete List of Created & Modified Files (Stage 2)

### Newly Created Files (5)
1. [`server/utils/dbTransaction.js`](file:///c:/Steve%20Projects/Diora%20Website/server/utils/dbTransaction.js) — Real `session.withTransaction()` wrapper, transient retry with jitter, collection readiness helper, and strict `503` refusal on non-replica-set MongoDB.
2. [`server/models/IdempotencyKey.js`](file:///c:/Steve%20Projects/Diora%20Website/server/models/IdempotencyKey.js) — Idempotency ledger schema with unique `{ user, scope, key }` index and TTL expiration index.
3. [`server/services/inventoryService.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/inventoryService.js) — Deadlock-free atomic pipeline inventory decrement, restoration (`made_to_order`-safe + `availability` sync), and atomic coupon redemption.
4. [`server/services/orderStateService.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/orderStateService.js) — Deterministic order state machine, unified transactional cancellation (`cancelOrderTransactional`), and admin update / verified-refund enforcement (`updateAdminOrderTransactional`).
5. [`server/tests/stage2-integrity.test.mjs`](file:///c:/Steve%20Projects/Diora%20Website/server/tests/stage2-integrity.test.mjs) — Automated 11-test integrity, concurrency, idempotency, state-machine, and rollback test suite running against an isolated ephemeral MongoDB 8.0 replica set.

### Modified Files (10)
1. [`server/models/Order.js`](file:///c:/Steve%20Projects/Diora%20Website/server/models/Order.js) — Added `idempotencyKey` with partial unique index `{ user, idempotencyKey }`, `inventoryRestored` guard, `refund` tracking subdocument, and `cancelled` / `refund_pending` values in `paymentStatus` enum.
2. [`server/models/Payment.js`](file:///c:/Steve%20Projects/Diora%20Website/server/models/Payment.js) — Added `idempotencyKey`, `refund_pending` status, append-only `statusHistory` audit log, and `refund` tracking subdocument.
3. [`server/controllers/paymentAndOrderController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/paymentAndOrderController.js) — Implemented `Idempotency-Key` claim/replay + 15s burst deduplication, full transactional checkout inside `runInTransaction()`, payment history recording, and delegated `cancelMyOrder` to `cancelOrderTransactional()`.
4. [`server/controllers/adminController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/adminController.js) — Delegated `updateAdminOrderStatus` to `updateAdminOrderTransactional()`.
5. [`server/app.js`](file:///c:/Steve%20Projects/Diora%20Website/server/app.js) — Added `Idempotency-Key` to CORS `allowedHeaders` and `X-Idempotent-Replayed` to `exposedHeaders`.
6. [`server/seeders/seedProduction.js`](file:///c:/Steve%20Projects/Diora%20Website/server/seeders/seedProduction.js) — Added `IdempotencyKey.createIndexes()`.
7. [`server/package.json`](file:///c:/Steve%20Projects/Diora%20Website/server/package.json) — Added `"test:stage2": "node --test tests/stage2-integrity.test.mjs"`.
8. [`client/src/pages/customer/DemoPaymentGatewayPage.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/pages/customer/DemoPaymentGatewayPage.jsx) — Generates stable per-attempt UUID `Idempotency-Key` header on checkout submission (rotates cleanly after completed simulated failure for fresh retry).
9. [`client/src/components/common/StatusBadge.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/components/common/StatusBadge.jsx) — Added `refund_pending` visual badge style.
10. [`client/src/pages/admin/AdminOrdersPage.jsx`](file:///c:/Steve%20Projects/Diora%20Website/client/src/pages/admin/AdminOrdersPage.jsx) — Constrained status dropdown to valid state-machine transitions and displayed `paymentStatus` badge in inspection modal.
11. [`docs/PRODUCTION-READINESS-AUDIT.md`](file:///c:/Steve%20Projects/Diora%20Website/docs/PRODUCTION-READINESS-AUDIT.md) — Updated Stage 2 finding statuses with empirical retest evidence.

---

## 4. Issue-by-Issue Root Cause, Fix & Verification Matrix

### Issue 1 — Duplicate Order Prevention (`PAY-03`)
- **Root cause:** `POST /api/payments/simulate` accepted no `Idempotency-Key`, stored no deduplication state, and had no unique database constraint on `Order`, allowing double-clicks and network retries to create duplicate orders and double-deduct stock.
- **Modified files:** `server/models/IdempotencyKey.js`, `server/models/Order.js`, `server/models/Payment.js`, `server/controllers/paymentAndOrderController.js`, `server/app.js`, `client/src/pages/customer/DemoPaymentGatewayPage.jsx`.
- **Fix implemented:**
  - Added unique DB index `{ user: 1, scope: 1, key: 1 }` on `IdempotencyKey` (with TTL expiration) AND storage-level partial unique index `{ user: 1, idempotencyKey: 1 }` on `Order`.
  - Claim/replay runs **before** inspecting mutable `Cart` state so a network retry after cart clearing replays the exact original `201` order (`X-Idempotent-Replayed: true`).
  - Rejects reusing the same explicit `Idempotency-Key` with different checkout parameters (`409 Conflict`).
  - Adds automatic 15-second burst deduplication (`auto:<hash>`) for repeated identical requests without a header.
  - Updated `DemoPaymentGatewayPage.jsx` to send a stable UUID `Idempotency-Key` per attempt.
- **Test performed:** Stage 2 Tests `1`, `2`, and `3`: (a) sequential cart checkout + post-cart-clear retry with same key; (b) 5 concurrent requests with same key + mismatched payload reuse; (c) back-to-back identical requests without header.
- **Actual result:** **`PASS`** — Exact single order created in all 3 tests, `X-Idempotent-Replayed: true` returned on replay, stock decremented once, and mismatched payload reuse returned `409 Conflict`.

### Issue 2 — Concurrent Double-Cancellation Race (`DB-04`)
- **Root cause:** Both `cancelMyOrder` and `updateAdminOrderStatus` performed a non-atomic read-then-save on `Order`, followed by unconditional `$inc: { stock: qty }`. Concurrent cancel calls both observed `confirmed` and restored stock twice (`7 -> 9`).
- **Modified files:** `server/services/orderStateService.js`, `server/models/Order.js`, `server/controllers/paymentAndOrderController.js`, `server/controllers/adminController.js`.
- **Fix implemented:** Unified customer and admin cancellations through `cancelOrderTransactional()`, executing an atomic conditional `Order.findOneAndUpdate({ ...ownershipFilter, orderStatus: { $in: allowedStatuses }, inventoryRestored: { $ne: true } }, { $set: { orderStatus: 'cancelled', inventoryRestored: true, ... } })` inside `runInTransaction()`. Losing concurrent requests receive `409 Conflict` and never touch inventory.
- **Test performed:** Stage 2 Test `4` (5 simultaneous `PATCH /api/orders/:id/cancel` requests via `Promise.all`) and Test `8` (repeat admin cancellation).
- **Actual result:** **`PASS`** — Exactly `1` request returned `200`, `4` returned `409 Conflict`, stock restored exactly once (`10 -> 8 -> 10`), `inventoryRestored: true`.

### Issue 3 — Inventory Consistency, Out-of-Stock Recovery, `made_to_order` Guard & Coupon Race (`DB-01`, `DB-03`, `DB-05`)
- **Root cause:** (a) Cancellation and checkout rollback used `$inc` via `findByIdAndUpdate`, bypassing `Product.pre('save')` and leaving `availability: 'out_of_stock'` stuck even after stock returned to `>= 1`; (b) `made_to_order` cancellations incremented stock despite checkout never decrementing it; (c) `Coupon.usageLimit` was checked at read time and unconditionally incremented later (TOCTOU race).
- **Modified files:** `server/services/inventoryService.js`, `server/controllers/paymentAndOrderController.js`, `server/services/orderStateService.js`.
- **Fix implemented:**
  - Implemented `decrementInventoryInTransaction()` and `restoreInventoryInTransaction()` using canonical sorted product lock ordering and single atomic MongoDB aggregation-pipeline updates calculating `stock`, `salesCount` (floored at `0`), and `availability` atomically while preserving `made_to_order` stock unchanged.
  - Implemented `redeemCouponInTransaction()` using atomic conditional filter `{ $expr: { $lt: ['$usedCount', '$usageLimit'] } }` inside the checkout transaction.
- **Test performed:** Stage 2 Tests `5` (buy down to `stock: 0 / out_of_stock`, cancel -> verify `stock: 1 / low_stock` + immediate repurchase + `made_to_order` stays `stock: 0`) and `6` (8 distinct buyers racing for `stock: 2` + 5 distinct buyers racing for `usageLimit: 1` coupon).
- **Actual result:** **`PASS`** — OOS recovered to `stock: 1 / low_stock` and repurchased (`201`); `made_to_order` stock stayed `0`; `8`-buyer race produced exactly `2` orders (`201`) and `6` rejections (`409`) with `finalStock: 0 / out_of_stock`; `5`-buyer coupon race produced exactly `1` redemption (`usedCount: 1`) and `4` rejections.

### Issue 4 — Payment Status Consistency & Verified Refund Rule (`PAY-05`)
- **Root cause:** Admin cancellation of a paid order left `Order.paymentStatus === 'paid'` and `Payment.status === 'success'`; meanwhile customer cancellation blindly stamped `paymentStatus = 'refunded'` and `Payment.status = 'refunded'` with zero refund execution and no audit trail.
- **Modified files:** `server/models/Order.js`, `server/models/Payment.js`, `server/services/orderStateService.js`, `client/src/components/common/StatusBadge.jsx`, `client/src/pages/admin/AdminOrdersPage.jsx`.
- **Fix implemented:**
  - Cancelling a `paid` order (by customer OR admin) atomically sets BOTH `Order.paymentStatus` and `Payment.status` to `refund_pending`, populates `refund: { status: 'pending_verification', verified: false, ... }`, and appends an immutable entry to `Payment.statusHistory`.
  - Admin attempts to mark `paymentStatus: 'refunded'` without `order.paymentStatus === 'refund_pending'` AND `refundVerification: { verified: true, reference }` are rejected with HTTP `400`.
  - Unpaid COD cancellations consistently set both `Order.paymentStatus` and `Payment.status` to `cancelled`; COD delivery atomically syncs both to `paid`/`success` with appended `statusHistory`.
- **Test performed:** Stage 2 Tests `4`, `7`, and `8` (customer cancel, payment failure history, admin cancel of paid order, unverified refund rejection `400`, explicit verified refund `200`, and COD delivery sync).
- **Actual result:** **`PASS`** — `Order` and `Payment` remained strictly synchronized across every path; unverified refund attempts rejected (`400`); verified refund transitioned `refund_pending -> refunded` while preserving full `Payment.statusHistory` (`['success', 'refund_pending', 'refunded']`).

### Issue 5 — MongoDB ACID Multi-Document Transactions (`DB-02`, `ARCH-05`)
- **Root cause:** Checkout performed 5 sequential unguarded writes without a MongoDB session/transaction, risking leaked stock and orphan `Payment` documents on mid-checkout failure.
- **Modified files:** `server/utils/dbTransaction.js`, `server/controllers/paymentAndOrderController.js`, `server/services/orderStateService.js`.
- **Fix implemented:** Wrapped all multi-document checkout, cancellation, and admin status/payment mutations in `runInTransaction()` (`session.withTransaction()` with `majority` read/write concern and transient `WriteConflict` retries). Refuses silent fallback (`503 MONGO_TRANSACTIONS_UNSUPPORTED`) if MongoDB is not running as a replica set.
- **Test performed:** Stage 2 Tests `10` (direct mid-transaction crash after stock decrement + coupon redemption + `Payment.create`, AND multi-item HTTP checkout rollback where item 2 lacks stock) and `11` (standalone refusal unit test), plus live probe against local standalone `127.0.0.1:27017`.
- **Actual result:** **`PASS`** — Aborted transactions rolled back `Product.stock`, `Product.availability`, `Coupon.usedCount`, and `Payment`/`Order` counts 100% atomically; live standalone `127.0.0.1:27017` probe returned `503 MONGO_TRANSACTIONS_UNSUPPORTED` without performing unsafe sequential writes.

### Issue 6 — Order State Machine & Permission Enforcement (`ADM-07`, `CUST-11`)
- **Root cause:** `updateAdminOrderStatus` allowed arbitrary status transitions (e.g., `delivered -> cancelled`, `cancelled -> processing`, `confirmed -> delivered`) without validating order lifecycle rules.
- **Modified files:** `server/services/orderStateService.js`, `server/controllers/adminController.js`, `client/src/pages/admin/AdminOrdersPage.jsx`.
- **Fix implemented:** Enforced explicit `ALLOWED_ORDER_TRANSITIONS` (`pending -> confirmed|processing|cancelled`, `confirmed -> processing|shipped|cancelled`, `processing -> shipped|cancelled`, `shipped -> delivered`, terminal `delivered` & `cancelled`), strict customer cancellation window (`pending`/`confirmed` owner-only), and chronological `statusHistory` preservation.
- **Test performed:** Stage 2 Test `9` (non-owner cancel `404`, `confirmed -> delivered` jump `400`, customer cancel on `processing` `400`, admin cancel on `shipped` `400`, terminal `delivered -> cancelled` `409`, `delivered -> shipped` `409`, full history verification).
- **Actual result:** **`PASS`** — All invalid transitions rejected with exact `400`/`409` codes; `statusHistory` preserved `['confirmed', 'processing', 'shipped', 'delivered']`.

---

## 5. Automated Test & Build Execution Results

| Suite / Verification | Command | Result | Exact Metrics |
|---|---|---|---|
| **Stage 2 Integrity, Concurrency & Transaction Suite** | `npm --prefix server run test:stage2` | **`PASS` (`11/11`)** | `11 pass, 0 fail`, duration `12.4s` against ephemeral local MongoDB 8.0 replica set (`diora_stage2_test`, dropped & stopped cleanly; `0` leftover `mongod` processes). |
| **Live Standalone MongoDB Refusal Probe** | Direct `runInTransaction()` probe against standalone `127.0.0.1:27017` | **`PASS`** | Threw `503 MONGO_TRANSACTIONS_UNSUPPORTED` without executing unsafe sequential writes. |
| **Frontend Production Build** | `npm --prefix client run build` | **`PASS`** | Built cleanly in **`7.83s`** (`2462` modules, `0` errors) preserving existing React storefront & admin UI. |

---

## 6. Remaining Out-of-Scope Items (Deferred to Stage 3+)

- **Live Payment Gateway Execution (`PAY-01`, `PAY-06`):** Stage 2 intentionally kept the simulated DEMO payment gateway and enforced the `refund_pending` -> verified `refunded` ledger contract; live Razorpay/Stripe capture, webhooks, and real refund API execution belong to the Payment Gateway stage.
- **Application Security Hardening (`SEC-01`..`SEC-08`, `SEC-12`):** JWT revocation, CSRF protection, upload magic-byte verification, outbound HTML email escaping, unescaped `RegExp` in `productController.js`, distributed rate limiting, and `react-router-dom` upgrade.
- **Performance, Observability, CI/CD, Legal & Documentation Alignment:** Route code-splitting (`React.lazy`), Atlas Network Access / PITR backups, Sentry/CI, Indian e-commerce legal pages, GST invoicing, and final fresh cloud deployment post-Stage 7.

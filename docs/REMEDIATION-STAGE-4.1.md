# DIORA — Remediation Stage 4.1: Payment Inventory Reservation & Concurrent Checkout Verification

**Project:** DIORA – Handmade Jewellery & Accessories E-Commerce Platform  
**Repository:** `https://github.com/stephen226334/Diora-website` (Branch: `main`)  
**Reference Documents:** [PRODUCTION-READINESS-AUDIT.md](file:///c:/Steve%20Projects/Diora%20Website/docs/PRODUCTION-READINESS-AUDIT.md), [REMEDIATION-STAGE-1.md](file:///c:/Steve%20Projects/Diora%20Website/docs/REMEDIATION-STAGE-1.md), [REMEDIATION-STAGE-2.md](file:///c:/Steve%20Projects/Diora%20Website/docs/REMEDIATION-STAGE-2.md), [REMEDIATION-STAGE-3.md](file:///c:/Steve%20Projects/Diora%20Website/docs/REMEDIATION-STAGE-3.md), [REMEDIATION-STAGE-4.md](file:///c:/Steve%20Projects/Diora%20Website/docs/REMEDIATION-STAGE-4.md)  
**Date:** 2026-12-06  
**Status:** **Stage 4.1 Audit, Implementation & Regression Verification Complete (`10/10` Reservation & Concurrency Tests Passing, `40/40` Stage 4 Regressions Passing, `40/40` Stage 3 Regressions Passing, `11/11` Stage 2 Regressions Passing, `16/16` Stage 1 Regressions Passing, Client Production Build `PASS`, `0` Production Dependency Vulnerabilities; Live Razorpay Sandbox Execution `NOT VERIFIED` Pending Test Keys)**  
**Commit / Deploy Status:** **Not committed, not pushed, not merged, not deployed** (per Deployment Policy). Zero production data modified; zero live credentials configured; no deleted Vercel projects restored; Stage 5 not started.

---

## 1. Critical Audit Verdict: Could the Original Stage 4 Implementation Oversell / Double-Sell the Final Unit?

**VERDICT: YES — Unprotected Final-Unit Race Confirmed in Original Stage 4 Implementation.**

Although Stage 4 prevented negative `Product.stock` at capture time (`decrementInventoryInTransaction` guarded `stock >= qty`), **inventory was NOT reserved between online order / payment-order creation and verified payment capture** (`inventoryDeducted: false` with zero hold counter).

### Concrete Failure Trace (Original Stage 4 Behavior)
Given a jewellery piece with `stock = 1`:
1. **Customer A** called `POST /api/orders/checkout` (online) and `POST /api/payments/orders`. `pricingService.js` saw `product.stock === 1`, created Order A (`inventoryDeducted: false`), and returned a live Razorpay payment order — **leaving `product.stock === 1` and `availability === 'low_stock'`**.
2. **Customer B** called `POST /api/orders/checkout` (online) and `POST /api/payments/orders` for the exact same product. Because `product.stock` was still `1`, **Customer B ALSO received a live Razorpay payment order for the final unit** (and a third COD buyer could even steal the unit outright).
3. **Both Customer A and Customer B paid real money on Razorpay.**
4. Customer A's callback/webhook captured first (`stock: 1 -> 0`).
5. When Customer B's verified payment capture arrived (`POST /api/payments/verify` or `POST /api/webhooks/razorpay`), `decrementInventoryInTransaction` threw `409 Conflict` (`Insufficient stock`), aborting the capture transaction while **Razorpay had already debited Customer B's card/UPI** — leaving Customer B charged with an unconfirmed order, a failing webhook loop (`500`/`409`), and no automated `manual_review` / refund path.

---

## 2. Root Cause

1. **No Reservation Layer on `Product` / `Order`:** Stage 4 deferred physical stock deduction until `capturePaymentTransactional()` so abandoned checkouts would not permanently consume stock, but did not introduce a bounded temporary hold (`reservedStock`) or reservation lifecycle state (`Order.inventoryReservation`) during the checkout-to-capture window.
2. **Pricing & Cart Checks Evaluated Raw `stock`:** `pricingService.js`, `cartController.js`, `decrementInventoryInTransaction()` (COD/demo), and `productController.js` checked `product.stock` directly rather than `availableStock = max(0, stock - reservedStock)`.
3. **No Reservation Expiry Sweep or Gateway-Reconciled Release:** There was no configurable TTL (`PAYMENT_RESERVATION_TTL_MINUTES`), no gateway-verified expiry sweep, and no post-expiry late-capture safety handler to record `captured` money as `manual_review` without overselling if a late payment settled after the reservation expired.

---

## 3. Changes Made (Unified Inventory & Transaction Architecture)

All Stage 4.1 changes extend Stage 2's existing [`server/services/inventoryService.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/inventoryService.js), [`server/services/orderStateService.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/orderStateService.js), and [`server/utils/dbTransaction.js`](file:///c:/Steve%20Projects/Diora%20Website/server/utils/dbTransaction.js) — **no conflicting second inventory mechanism was introduced**.

### 3.1 Schema & Configuration Updates
| File | Changes |
|---|---|
| [`server/config/paymentConfig.js`](file:///c:/Steve%20Projects/Diora%20Website/server/config/paymentConfig.js) | Added configurable `reservationTtlMinutes` (`PAYMENT_RESERVATION_TTL_MINUTES`, default `15`, bounded `1..1440`) and `reservationTtlMs` (with `PAYMENT_RESERVATION_TTL_MS` override in `NODE_ENV=test`). |
| [`server/.env.example`](file:///c:/Steve%20Projects/Diora%20Website/server/.env.example) | Documented `PAYMENT_RESERVATION_TTL_MINUTES=15`. |
| [`server/models/Product.js`](file:///c:/Steve%20Projects/Diora%20Website/server/models/Product.js) | Added `reservedStock` (`Number`, default `0`, `min: 0`), `availableStock` virtual (`Math.max(0, stock - reservedStock)`), and updated `pre('validate')` to compute `availability` (`out_of_stock` / `low_stock` / `in_stock`) from `availableStock` while strictly preserving `made_to_order`. |
| [`server/models/Order.js`](file:///c:/Steve%20Projects/Diora%20Website/server/models/Order.js) | Added `inventoryReservation` subdocument (`status: 'none' \| 'reserved' \| 'converted' \| 'released' \| 'expired'`, `reservedAt`, `expiresAt`, `convertedAt`, `releasedAt`, `releaseReason`) + compound index `{ 'inventoryReservation.status': 1, 'inventoryReservation.expiresAt': 1 }`. |

### 3.2 Unified Atomic Inventory Service & Domain Integration
| File | Changes |
|---|---|
| [`server/services/inventoryService.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/inventoryService.js) | Unified two-phase MongoDB aggregation-pipeline updates: `getAvailableStock()`, `computeAvailability()`, `reserveInventoryInTransaction()` (atomic `$expr: { $gte: [{ $subtract: ['$stock', '$reservedStock'] }, qty] }` incrementing `reservedStock` & updating `availability`; `made_to_order` untouched), `releaseReservationInTransaction()` (clamped `reservedStock -= qty` & `availability` recalculation without modifying physical `stock` or `salesCount`), `convertReservationToSaleInTransaction()` (atomic `stock -= qty`, `reservedStock -= qty`, `salesCount += qty`, `availability` recalculation; `made_to_order` increments `salesCount` only). Updated `decrementInventoryInTransaction()` (COD/demo/late-capture) to guard against `stock - reservedStock >= qty` so COD/demo can never steal an online buyer's reserved unit, and updated `restoreInventoryInTransaction()` (paid cancellation) to derive `availability` from `stock - reservedStock`. |
| [`server/services/pricingService.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/pricingService.js) | Updated checkout stock check to validate against `getAvailableStock(product)` (throwing `409 Conflict` when all units are reserved or sold out). |
| [`server/controllers/cartController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/cartController.js) | Updated add/update cart availability checks to evaluate `getAvailableStock(product)`. |
| [`server/controllers/productController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/productController.js) | Blocked admin `updateProduct` from lowering physical `stock` below currently active `reservedStock` (`409 Conflict`). |
| [`server/services/orderStateService.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/orderStateService.js) | Updated `cancelOrderTransactional()` so cancelling an unpaid order with `inventoryReservation.status === 'reserved'` atomically transitions `'reserved' -> 'released'` and invokes `releaseReservationInTransaction()` **exactly once** (never inflating physical `stock`), while paid-order cancellation continues invoking `restoreInventoryInTransaction()`. |

### 3.3 Payment Lifecycle, Expiry Reconciliation & Cancellation Guards
| File | Changes |
|---|---|
| [`server/services/payments/paymentService.js`](file:///c:/Steve%20Projects/Diora%20Website/server/services/payments/paymentService.js) | - `createAuthoritativeCheckoutOrder`: online orders atomically call `reserveInventoryInTransaction()` inside `runInTransaction()` and persist `inventoryReservation: { status: 'reserved', reservedAt, expiresAt }`.<br>- `createGatewayPaymentOrder`: on retry after failure/release, atomically re-reserves available stock **before** calling Razorpay (`409` if sold out), with immediate compensating release if the Razorpay API fails.<br>- `markPaymentFailedTransactional`: atomically releases active `'reserved'` hold (`'reserved' -> 'released'`) **exactly once** on failure while preserving cart and physical `stock`.<br>- `capturePaymentTransactional`: converts active `'reserved'` hold via `convertReservationToSaleInTransaction()` **exactly once**; on late capture after expiry (`payment.status === 'cancelled'` + `inventoryReservation.status === 'expired'`), attempts `decrementInventoryInTransaction()` to claim fresh available stock — if sold out (`409`), catches cleanly and runs `recordLateCaptureOutOfStockTransactional()` (ZERO overselling, `stock` stays `0`, `order.orderStatus` stays `'cancelled'`, `Payment` recorded as `'captured'` with `reconciliation.status = 'manual_review'`, `order.needsManualReview = true` so admin can issue a full gateway refund immediately).<br>- `reconcileAndReleaseExpiredOrderReservation` & `releaseExpiredReservations`: reconciles every expired pending order with Razorpay (`fetchOrderPayments`) **before** releasing: recovers & converts if `captured`, holds if `authorized`, holds + flags `manual_review` if gateway is unreachable, and atomically transitions `'reserved' -> 'expired'` + releases stock **exactly once** only when gateway confirms zero captured/authorized attempts.<br>- `ensureSafeForUnpaidOrderCancellation`: guards customer & admin unpaid cancellations by checking Razorpay first when an active gateway order exists — recovering capture and returning `409` instead of releasing stock if funds were already captured/authorized. |
| [`server/controllers/paymentAndOrderController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/paymentAndOrderController.js) | Wired `ensureSafeForUnpaidOrderCancellation()` into `cancelMyOrder` (after ownership check so non-owners still receive `404` without hitting gateway) and updated `verifyGatewayPaymentHandler` to return `409 { success: false, verified: true, manualReview: true }` on `lateCaptureOutOfStock`. |
| [`server/controllers/adminController.js`](file:///c:/Steve%20Projects/Diora%20Website/server/controllers/adminController.js) & [`server/routes/adminRoutes.js`](file:///c:/Steve%20Projects/Diora%20Website/server/routes/adminRoutes.js) | Wired `ensureSafeForUnpaidOrderCancellation()` into `updateAdminOrderStatus` for unpaid cancellations and added admin-only endpoint `POST /api/admin/payments/reservations/release-expired`. |

---

## 4. Inventory Reservation Lifecycle

### 4.1 Physical Stock vs. Reserved Stock Invariants
For every non-`made_to_order` product:
- `stock >= 0` (authoritative physical warehouse inventory)
- `0 <= reservedStock <= stock` (units held by active unpaid online checkouts)
- `availableStock = max(0, stock - reservedStock)` (units purchasable by new online, COD, or retry checkouts)
- `availability` is derived atomically on every mutation from `availableStock`:
  - `availableStock <= 0` -> `'out_of_stock'`
  - `1 <= availableStock <= lowStockThreshold` -> `'low_stock'`
  - `availableStock > lowStockThreshold` -> `'in_stock'`
- For `made_to_order` products: `stock` and `reservedStock` are never mutated; `availability` remains `'made_to_order'`; `salesCount` increments only upon confirmed sale conversion.

### 4.2 Reservation State Machine (`Order.inventoryReservation.status`)

```mermaid
stateDiagram-v2
    [*] --> none : COD / Demo Order (direct atomic stock decrement)
    [*] --> reserved : Online Checkout (atomic reservedStock += qty, expiresAt = now + TTL)
    reserved --> converted : Verified Payment Capture (stock -= qty, reservedStock -= qty, salesCount += qty)
    reserved --> released : Payment Failed OR Customer/Admin Unpaid Cancel (reservedStock -= qty; gateway checked on cancel)
    released --> reserved : Customer Payment Retry (re-reserves availableStock before Razorpay API call; 409 if sold out)
    reserved --> expired : TTL Expired AND Gateway Confirmed Zero Captured/Authorized (reservedStock -= qty)
    expired --> converted : Late Capture With Fresh Stock Available (stock -= qty, order revived & confirmed)
    expired --> expired : Late Capture When Sold Out (ZERO oversell; Payment=captured, Order=cancelled + manual_review for Admin Refund)
```

### 4.3 Exact-Once & Uncertain-Payment Guarantees
| Event | Inventory Effect | Concurrency / Safety Guard |
|---|---|---|
| Online Checkout (`POST /api/orders/checkout`) | `reservedStock += qty`, `stock` unchanged, `availability` updated | Atomic `$expr: { $gte: [{ $subtract: ['$stock', '$reservedStock'] }, qty] }` inside `runInTransaction()` |
| Payment Verified (`verify`, `webhook`, or `status` recovery) | `stock -= qty`, `reservedStock -= qty`, `salesCount += qty`, `inventoryDeducted: true` | Single transactional `capturePaymentTransactional()` with `isPostCapturePaymentStatus` guard + `inventoryDeducted === false` guard |
| Payment Failed (`payment.failed` webhook or failed `fetchPayment`) | `reservedStock -= qty`, `stock` unchanged, cart preserved | Atomic `Order.findOneAndUpdate({ _id, 'inventoryReservation.status': 'reserved' }, { status: 'released' })` |
| Payment Retry (`POST /api/payments/orders`) | Re-reserves `reservedStock += qty` before calling Razorpay | `409 Conflict` if another customer bought the remaining stock; immediate compensating release if Razorpay API fails |
| Unpaid Customer / Admin Cancel | `reservedStock -= qty`, `stock` unchanged | `ensureSafeForUnpaidOrderCancellation()` checks gateway first (`409` + capture recovery if paid; `503` if gateway unreachable); atomic `inventoryRestored: { $ne: true }` prevents double-release |
| Reservation Expiry (`POST /api/admin/payments/reservations/release-expired`) | `reservedStock -= qty`, `orderStatus: 'cancelled'`, `payment.status: 'cancelled'` | Reconciles with Razorpay `fetchOrderPayments()` **before** releasing: recovers if `captured`, holds if `authorized`, holds + flags `manual_review` if gateway unreachable |
| Late Capture After Expiry (Sold Out) | **Zero inventory mutation (`stock` stays `0`, `reservedStock` stays `0`)** | Records `Payment.status = 'captured'`, `reconciliation.status = 'manual_review'`, `order.needsManualReview = true`, `order.orderStatus = 'cancelled'` so Admin can refund via `POST /api/admin/payments/:id/refund` |
| Refund After Capture | Physical `stock` & `reservedStock` untouched (no blind restocking) | Preserves Stage 4 rule against auto-restocking captured/shipped items; tracks refunds in integer paise |

---

## 5. Exact Automated Verification Results

All tests executed on `2026-12-06` against isolated ephemeral MongoDB 8.0 replica sets (zero changes to real production or development data, zero existing Stage 1–4 assertions weakened):

### 5.1 New Stage 4.1 Reservation & Concurrency Suite (`npm --prefix server run test:stage4.1`)
**Result: `10 / 10 PASS` (`0` failed, `0` skipped, duration `10.54s`)** — [`server/tests/stage4.1-reservation.test.mjs`](file:///c:/Steve%20Projects/Diora%20Website/server/tests/stage4.1-reservation.test.mjs)

| # | Scenario Verified | Outcome |
|---|---|---|
| 1 | **Last-unit protection (`stock = 1`):** Customer A reserves final unit (`reservedStock=1`, `availability='out_of_stock'`); Customer B online & COD checkout attempts rejected (`409`); concurrent 2-buyer race allows exactly 1 winner (`201`) and 1 rejection (`409`); Customer A capture transitions cleanly to `stock=0, reservedStock=0, salesCount=1`. | **`PASS`** |
| 2 | **Concurrent payment orders (`stock = 2`):** 5 parallel buyers race simultaneously (`Promise.all`) -> exactly `2` create orders & Razorpay payment orders, `3` rejected (`409`); after both captures, `stock=0, reservedStock=0, salesCount=2`. | **`PASS`** |
| 3 | **Abandoned checkout & expiry release:** Customer A abandons with expired TTL -> `POST /api/admin/payments/reservations/release-expired` queries gateway (`fetchOrderPayments`), expires order & releases reservation **exactly once** (`releasedCount=1`, `stock=1, reservedStock=0, availability='low_stock'`); second sweep is a no-op (`checked=0`); Customer B immediately buys & captures the unlocked unit. | **`PASS`** |
| 4 | **Uncertain payment expiry guard:** (4a) Gateway unreachable -> reservation **held** (`heldCount=1, releasedCount=0`, flagged `manual_review`); (4b) Gateway reports `authorized` -> reservation **held** (`heldCount=1, releasedCount=0`); (4c) Gateway reports `captured` -> capture **recovered & converted** (`recoveredCount=1, releasedCount=0, stock=0, reservedStock=0`). | **`PASS`** |
| 5 | **Payment failure + retry:** `payment.failed` webhook releases reservation once (`stock=1, reservedStock=0`, cart intact); Customer A retries `POST /api/payments/orders` -> re-reserves & captures cleanly; second failure where Customer B buys final unit before retry causes Customer A retry to fail with `409` **before** calling Razorpay (`createOrder` call count unchanged). | **`PASS`** |
| 6 | **Delayed webhook & lost frontend callback:** (6a) Frontend `verify` captures & converts reservation first, delayed `payment.captured` webhook returns `200` without double deduction; (6b) No frontend callback at all -> `payment.captured` webhook converts reservation, confirms order, and clears cart cleanly. | **`PASS`** |
| 7 | **Concurrent successful callbacks + duplicate webhooks:** 4 simultaneous distinct callbacks (`2x POST /api/payments/verify` + `payment.captured` + `order.paid`) all return `200`; sequential duplicate webhook returns `200 { duplicate: true }`; concurrent identical duplicate webhooks enforce in-flight lock (`200` / `409`); final invariants `stock: 3 -> 1`, `reservedStock: 0`, `salesCount: 2` (converted **exactly once**). | **`PASS`** |
| 8 | **Late payment capture AFTER reservation expiry:** (8a) Sold out to Customer B -> Customer A's late capture returns `409 { verified: true, manualReview: true }`, **ZERO overselling** (`stock=0, reservedStock=0`), Order A stays `cancelled` + `needsManualReview=true`, Payment A recorded `captured` + `manual_review`, and Admin successfully refunds Customer A (`200`, `refunded`); (8b) Fresh stock still available -> Customer A's late capture claims fresh stock atomically, confirms order, decrements `stock` once (`2 -> 1`). | **`PASS`** |
| 9 | **Customer & Admin unpaid order cancellations:** (9a) Customer cancels unpaid reserved order -> `reservedStock: 1 -> 0` without inflating physical `stock` (`1`), repeat cancel `409`; (9b) Admin cancels unpaid reserved order -> `reservedStock: 1 -> 0` without inflating `stock`, unlocking item for Customer B; (9c) Customer attempts cancel when Razorpay already captured -> guarded with `409` and capture recovered automatically. | **`PASS`** |
| 10 | **Refund after capture & `made_to_order` preservation:** Full admin refund after capture leaves `stock` & `reservedStock` intact (no auto-restock); `made_to_order` product (`stock=0`) reserves/converts cleanly across checkout & capture with `stock=0, reservedStock=0, availability='made_to_order', salesCount=2`. | **`PASS`** |

### 5.2 Full Regression, Build & Security Audit Matrix
| Verification Suite / Check | Command | Exact Result |
|---|---|---|
| **Stage 4.1 Reservation & Concurrency** | `npm --prefix server run test:stage4.1` | **`10 / 10 PASS`** (`10.54s`) |
| **Stage 4 Payment Gateway & Refunds** | `npm --prefix server run test:stage4` | **`40 / 40 PASS`** (`16.77s`, zero assertions modified) |
| **Stage 3 Application Security** | `npm --prefix server run test:stage3` | **`40 / 40 PASS`** (`14.21s`, zero assertions modified) |
| **Stage 2 Database Integrity & Concurrency** | `npm --prefix server run test:stage2` | **`11 / 11 PASS`** (`9.20s`, zero assertions modified) |
| **Stage 1 Infrastructure & Config Validation** | `node ".../scratch/validate_stage1.mjs"` + `docker compose config -q` | **`16 / 16 PASS`** + `DOCKER_COMPOSE_EXIT=0` |
| **Client Production Build & Bundle Secret Scan** | `npm --prefix client run build` + regex scan of `client/dist/` | **`PASS`** (`5.94s`, `BUNDLE_SECRET_HITS=0`) |
| **Production Dependency Audits (`--omit=dev`)** | Root + `server/` + `client/` `npm audit --omit=dev` | **`0` vulnerabilities** across all 3 packages |

**Grand Total: `117 / 117` automated checks passing with `0` regressions.**

---

## 6. Remaining Limitations

1. **Automated Background Expiry Scheduler Not Yet Wired:** `releaseExpiredReservations()` is fully implemented, transaction-safe, gateway-reconciled, and exposed via `POST /api/admin/payments/reservations/release-expired`, **but** a scheduled background cron/worker (e.g., Vercel Cron / worker scheduler calling `releaseExpiredReservations()` every 1–5 minutes) is not yet configured and should be wired during the operations/observability stage (Stage 6/7). Until scheduled, expired reservations are released when the admin expiry endpoint or reconciliation service is invoked.
2. **Live Razorpay Test-Mode Sandbox Execution Remains `NOT VERIFIED`:** All Stage 4 and Stage 4.1 tests verified exact Razorpay REST API v1 wire contracts and HMAC cryptography against an embedded local HTTP mock Razorpay server because no `rzp_test_*` keys are configured locally. End-to-end live Razorpay Test Mode verification remains required once sandbox keys are supplied.
3. **Unchanged External Infrastructure Dependencies:** MongoDB Atlas Network Access IP allowlisting (`BLOCKED`), live Docker Desktop container build (`NOT VERIFIED`), Cloudinary credentials, SMTP provider, distributed Redis rate-limit store, and Stages 5–7 remain outside Stage 4.1 scope.

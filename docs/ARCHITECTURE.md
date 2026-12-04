# DIORA — System Architecture

This document describes the technical architecture of the **DIORA – Handmade Jewellery & Accessories** full-stack e-commerce platform, covering its client SPA, REST API server, database layer, request lifecycle, security controls, and deployment topology.

---

## 1. High-Level System Overview

DIORA is structured as a decoupled full-stack JavaScript application using **React 18 + Vite** for the frontend, **Node.js + Express.js** for the REST API backend, and **MongoDB (Atlas or self-hosted) + Mongoose 8** for persistence.

```mermaid
flowchart TB
    subgraph Client["Client Layer (React 18 + Vite + Tailwind CSS)"]
        Storefront["Customer Storefront (17 Pages)"]
        AdminUI["Admin Console (11 Pages)"]
        Contexts["React Contexts: Auth, Cart, Wishlist, Store, Toast"]
        Axios["Axios API Client (JWT Interceptor + Cookies)"]
    end

    subgraph Proxy["Reverse Proxy / Dev Proxy"]
        DevProxy["Vite Dev Server (:5173) / Nginx (:8080)"]
    end

    subgraph Server["API Server (Node.js + Express 4 :5000)"]
        Middleware["Security & Request Pipeline (Helmet, CORS, RateLimit, NoSQL Sanitizer, JWT/RBAC)"]
        Routers["12 Modular REST Routers (/api/*)"]
        Controllers["Domain Controllers"]
        Services["Core Services (Authoritative Pricing Engine, Email Service)"]
        Uploads["Multer Upload Pipeline"]
    end

    subgraph External["Persistence & Optional Integrations"]
        Mongo[("MongoDB Atlas / MongoDB 7+ (12 Collections)")]
        Storage["Local /uploads or Cloudinary CDN"]
        SMTP["Nodemailer SMTP (or Console Preview)"]
    end

    Storefront --> Contexts
    AdminUI --> Contexts
    Contexts --> Axios
    Axios --> DevProxy
    DevProxy --> Middleware
    Middleware --> Routers
    Routers --> Controllers
    Controllers --> Services
    Controllers --> Uploads
    Controllers --> Mongo
    Services --> Mongo
    Services --> SMTP
    Uploads --> Storage
```

---

## 2. Frontend Architecture (`client/`)

### 2.1 Application Shell & Routing

The frontend is a Single-Page Application (SPA) built with **React 18**, **React Router v6**, and **Tailwind CSS 3**, compiled with **Vite 6** using manual bundle chunking (`react`, `motion`, `charts`) defined in `client/vite.config.js`.

Routes (`client/src/routes/AppRoutes.jsx`) are strictly divided into two independent layout trees:

1. **Customer Layout (`CustomerLayout.jsx`)** — Includes announcement bar, responsive `Navbar`, `SearchOverlay`, slide-over `CartDrawer`, toast notifications, and brand `Footer`.
   - **Public routes:** `/`, `/shop`, `/collections`, `/product/:id`, `/custom-designs`, `/cart`, `/about`, `/contact`, `/login`, `/register`, `/forgot-password`, `/reset-password/:token`.
   - **Authenticated customer routes (`<ProtectedRoute>`):** `/checkout`, `/payment/demo`, `/order-confirmation/:id`, `/account` (tabbed: `orders`, `custom-orders`, `wishlist`, `addresses`, `profile`).
2. **Admin Layout (`AdminLayout.jsx`)** — Dedicated back-office sidebar shell isolated from storefront chrome.
   - **Login:** `/admin/login`
   - **Role-guarded routes (`<ProtectedRoute adminOnly>`):** `/admin` (Dashboard), `/admin/products`, `/admin/categories`, `/admin/orders`, `/admin/customers`, `/admin/custom-orders`, `/admin/payments`, `/admin/reviews`, `/admin/analytics`, `/admin/settings`.

### 2.2 Client State Management

State is organized across five composable React Context providers in `client/src/context/`:

| Context | Responsibility |
|---|---|
| `AuthContext` | Session bootstrap (`GET /api/auth/me`), login/register/logout, JWT persistence (`localStorage` + HTTP-only cookie), role flags (`isAuthenticated`, `isAdmin`). |
| `CartContext` | Guest bag persistence in browser storage, automatic guest-to-server merge (`POST /api/cart/sync`) upon sign-in, live server-calculated totals, coupon application, and drawer toggle state. |
| `WishlistContext` | Syncs saved products for signed-in customers (`GET /api/wishlist`, `POST /api/wishlist/toggle/:productId`). |
| `StoreContext` | Loads global store configuration (`GET /api/store/settings`) including free-shipping threshold, GST rate, announcement text, and active banners. |
| `ToastContext` | Transient user feedback notifications (`success`, `error`, `info`). |

### 2.3 API Communication (`client/src/services/api.js`)

A single pre-configured Axios instance handles all HTTP calls:
- Base URL defaults to `VITE_API_URL` (`http://localhost:5000/api` in development, `/api` in Docker/Nginx production builds).
- Sends `withCredentials: true` for HTTP-only cookies and attaches `Authorization: Bearer <token>` from `localStorage` via a request interceptor.
- Automatically clears stale client tokens on `401 Unauthorized` responses (excluding `/auth/login` and `/auth/register`).

---

## 3. Backend Architecture (`server/`)

### 3.1 Layered Modular Structure

The Express application separates HTTP plumbing (`app.js`, `routes/`), request validation & orchestration (`controllers/`), reusable business logic (`services/`), and persistence (`models/`).

```text
HTTP Request
   │
   ▼
Express Global Middleware (app.js)
   ├── app.set('trust proxy', 1)
   ├── helmet({ crossOriginResourcePolicy: 'cross-origin' })
   ├── cors (origin allowlist + credentials)
   ├── morgan('dev')
   ├── express.json({ limit: '2mb' }) & express.urlencoded
   ├── cookieParser()
   ├── mongoSanitizeMiddleware (strips $, ., __proto__, constructor, prototype)
   ├── apiLimiter (800 requests / 15 min on /api)
   └── Static file handler (/uploads)
   │
   ▼
Route-Level Middleware
   ├── authLimiter (50 requests / 15 min on auth write endpoints)
   ├── protect / optionalAuth (JWT verification + active user check)
   ├── authorize('admin') (RBAC enforcement)
   └── Multer file uploaders (MIME whitelist + 5 MB size cap)
   │
   ▼
Controllers (wrapped in asyncHandler)
   ├── pricingService.js (authoritative MongoDB pricing)
   ├── emailService.js (Nodemailer + console fallback)
   └── Mongoose Models (12 collections)
   │
   ▼
Central Error Handling (notFound → errorHandler)
   └── Normalizes AppError, CastError (400), Duplicate Key 11000 (409),
       ValidationError (400), and MulterError (400) into structured JSON
```

### 3.2 Zero-Trust Authoritative Pricing & Checkout Flow

Client-submitted prices, discounts, shipping fees, and taxes are **never trusted**. Both Cart summaries and Checkout/Payment requests compute totals directly from live `Product`, `Coupon`, and `StoreSettings` documents in MongoDB via `server/services/pricingService.js`.

```mermaid
sequenceDiagram
    actor Customer
    participant Client as React Checkout / Demo Gateway
    participant API as Express (/api/payments/simulate)
    participant Pricing as pricingService.js
    participant DB as MongoDB

    Customer->>Client: Select address, payment method & demo scenario
    Client->>API: POST /api/payments/simulate (Bearer JWT)
    API->>API: Reject if real cvv / upiPin / realCardNumber present
    API->>DB: Resolve shipping address & cart items
    API->>Pricing: calculateAuthoritativeOrderTotals(items, couponCode)
    Pricing->>DB: Fetch live Products, Coupon, StoreSettings
    Pricing-->>API: Verified items, subtotal, discount, shipping, 3% GST, total

    alt Simulated Failure or Cancellation
        API->>DB: Record Payment (status: failed / cancelled)
        API-->>Client: 200 { success: false, paymentStatus, payment }
    else Simulated Success or COD
        API->>DB: Atomic stock decrement ($gte qty) with rollback on conflict
        API->>DB: Create Payment (DEMO-TXN-...) & Order (DIORA-YYYY-...)
        API->>DB: Increment Coupon usedCount & clear Cart
        API->>API: Trigger async order confirmation email
        API-->>Client: 201 { success: true, payment, order }
    end
```

### 3.3 Atomic Inventory Safety

During order placement (`decrementInventorySafely` in `server/controllers/paymentAndOrderController.js`):
1. `made_to_order` items increment `salesCount` without touching stock.
2. Standard items use conditional atomic updates: `Product.findOneAndUpdate({ _id, stock: { $gte: quantity } }, { $inc: { stock: -quantity, salesCount: quantity } })`.
3. Product `availability` automatically syncs (`out_of_stock` at `0`, `low_stock` at `<= 5`, otherwise `in_stock`).
4. If any later line item fails due to concurrent stock depletion, every previously decremented item in the order is rolled back before returning HTTP `409 Conflict`.
5. Order cancellations (by customer while `pending`/`confirmed`, or by admin) restore stock and decrement `salesCount`.

---

## 4. Custom Design Commission Lifecycle

Bespoke jewellery requests (`CustomOrder` model) support guest or authenticated submission with up to 5 reference images, quotation issuance by the admin atelier, customer quotation approval/revision, and two-way designer-customer messaging.

```mermaid
stateDiagram-v2
    [*] --> Submitted: Customer submits brief + reference images
    Submitted --> Under_Review: Admin reviews feasibility
    Under_Review --> Quotation_Sent: Admin sends price & timeline
    Submitted --> Quotation_Sent: Admin sends direct quotation
    Quotation_Sent --> Approved: Customer approves quotation
    Quotation_Sent --> Under_Review: Customer requests revision
    Approved --> In_Production: Artisans begin crafting
    In_Production --> Completed: Quality check finished
    Completed --> Delivered: Insured shipment delivered
    Delivered --> [*]

    Submitted --> Rejected: Atelier declines request
    Under_Review --> Rejected: Atelier declines request
    Rejected --> [*]
```

---

## 5. Media Storage & Transactional Email Abstractions

Both external integrations follow a graceful fallback pattern so the platform runs cleanly in local development with zero third-party keys while remaining production-ready:

- **Image Uploads (`server/middleware/uploadMiddleware.js` + `server/config/cloudinary.js`):**
  - Multer writes validated files (`image/jpeg`, `image/png`, `image/webp`, max `5 MB`, up to `6` files for products and `5` for custom designs) to `server/uploads/<folder>`.
  - If `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` are set, `persistUploadedFile()` uploads the image to Cloudinary (`diora/<folder>`) and removes the temporary local file.
  - Otherwise, it serves the local path `/uploads/<folder>/<filename>` directly via Express static middleware.
- **Email Service (`server/services/emailService.js`):**
  - Uses Nodemailer with a branded DIORA HTML email template for welcome emails, order confirmations, password reset links, and bespoke status updates.
  - When `EMAIL_USER` / `EMAIL_PASS` are unset, logs concise email previews to stdout without failing requests.

---

## 6. Security Architecture

| Layer | Implementation |
|---|---|
| **Password Storage** | `bcryptjs` with 12 salt rounds; `password` field marked `select: false` in `User` schema. |
| **Session & Token Auth** | Signed HS256 JWT (`JWT_SECRET`, default expiry `7d`) issued in both JSON response and `httpOnly` cookie (`diora_token`), validated against live user record and `isActive` status on every protected call. |
| **RBAC** | Public registration hardcodes `role: 'customer'`. Admin routes enforce `router.use(protect, authorize('admin'))`. Admin accounts are provisioned solely through CLI seed scripts from `server/.env`. |
| **Input & Query Hygiene** | Recursive `mongoSanitizeMiddleware` strips keys starting with `$`, containing `.`, or matching prototype pollution vectors across `req.body`, `req.query`, and `req.params`. |
| **HTTP Hardening** | `helmet` security headers, explicit `cors` origin allowlist, `2mb` JSON payload limit, global `/api` rate limit (`800/15m`), and auth rate limit (`50/15m`). |
| **Password Reset Security** | 32-byte random reset token stored hashed with SHA-256 (`resetPasswordToken`) and expiring after 30 minutes; `forgot-password` returns a generic response to prevent email enumeration. |
| **Demo Payment Guardrail** | Rejects payloads containing `cvv`, `upiPin`, or `realCardNumber` with HTTP `400` and tags every payment document `isDemo: true` (immutable). |

---

## 7. Runtime & Deployment Topologies

1. **Local Development / One-Click Windows Launcher (`START-DIORA.bat` / `LAUNCH-DIORA.ps1`):**
   - Runs Express (`nodemon`) on port `5000` and Vite dev server on port `5173`.
   - Vite proxies `/api` and `/uploads` requests to `http://localhost:5000`.
   - Launcher validates Node.js, MongoDB readiness, ports, writes timestamped logs to `logs/`, and tracks PID trees in `logs/.diora-pids.json` for safe shutdown.
2. **Containerised Stack (`docker-compose.yml`):**
   - `client` container builds the static React bundle with `VITE_API_URL=/api` and serves it through `nginx:alpine` on port `8080`, proxying `/api/` and `/uploads/` to the internal `server:5000` service with SPA fallback (`try_files $uri $uri/ /index.html`).
   - `server` container runs `node server.js` on port `5000` with `./server/uploads` mounted as a volume.
   - `mongo` container runs `mongo:7` with persistent `diora_mongo_data` volume (replaceable with MongoDB Atlas via `MONGODB_URI`).

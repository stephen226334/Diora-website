# DIORA — REST API Documentation

Complete reference for the **DIORA** Express.js REST API (`server/routes/`).

---

## 1. Base URLs & Conventions

| Environment | API Base URL | Health Check |
|---|---|---|
| Local Development | `http://localhost:5000/api` | `http://localhost:5000/api/health` |
| Docker (Nginx Proxy) | `http://localhost:8080/api` | `http://localhost:8080/api/health` |

### Authentication

Protected routes accept a JWT in **either** of two ways:
1. **Authorization Header:** `Authorization: Bearer <jwt_token>`
2. **HTTP-Only Cookie:** `diora_token=<jwt_token>` (automatically set on login/register/password reset)

Access tiers used throughout this document:
- **Public** — No authentication required.
- **Optional Auth** — Works anonymously; enriches behaviour or links user ID when signed in.
- **Customer (JWT)** — Requires valid JWT (`protect` middleware) for an active account.
- **Admin (RBAC)** — Requires valid JWT with `role: "admin"` (`protect` + `authorize('admin')`).

### Rate Limiting

- **Global API (`/api/*`):** `800` requests per `15 minutes` per IP.
- **Auth Endpoints (`/api/auth/register`, `/login`, `/forgot-password`, `/reset-password`):** `50` requests per `15 minutes` per IP.

### Standard Response Envelope

**Success:**
```json
{
  "success": true,
  "message": "Optional human-readable status",
  "...payload": {}
}
```

**Error:**
```json
{
  "success": false,
  "message": "Human-readable error description",
  "details": ["Optional list of field validation errors"]
}
```

| Status Code | Meaning |
|---|---|
| `200 OK` | Request succeeded |
| `201 Created` | Resource created successfully |
| `400 Bad Request` | Validation error, invalid ObjectId, upload limit/type error, or business rule violation |
| `401 Unauthorized` | Missing, invalid, or expired JWT / invalid credentials |
| `403 Forbidden` | Insufficient role privileges or deactivated account |
| `404 Not Found` | Resource or route does not exist |
| `409 Conflict` | Duplicate unique field (email, SKU, slug, duplicate review) or stock conflict |
| `429 Too Many Requests` | Rate limit exceeded |
| `503 Service Unavailable` | Database disconnected (`/api/health`) |

---

## 2. Health Check

### `GET /api/health`
- **Access:** Public
- **Description:** Reports live Express and MongoDB connection readiness without exposing secrets.
- **Response (`200` when connected, `503` when degraded):**
```json
{
  "success": true,
  "brand": "DIORA",
  "status": "healthy",
  "database": {
    "connected": true,
    "state": "connected"
  },
  "environment": "development",
  "timestamp": "2026-12-04T07:00:00.000Z"
}
```

---

## 3. Authentication (`/api/auth`)

| Method | Endpoint | Access | Description |
|---|---|---|---|
| `POST` | `/api/auth/register` | Public *(rate-limited)* | Register a new `customer` account |
| `POST` | `/api/auth/login` | Public *(rate-limited)* | Authenticate user & issue JWT + cookie |
| `POST` | `/api/auth/logout` | Public | Clear `diora_token` cookie |
| `POST` | `/api/auth/forgot-password` | Public *(rate-limited)* | Issue 30-min reset token & email reset link |
| `POST` | `/api/auth/reset-password` | Public *(rate-limited)* | Reset password using raw token |
| `GET` | `/api/auth/me` | Customer (JWT) | Return currently authenticated user profile |
| `PUT` | `/api/auth/profile` | Customer (JWT) | Update `name`, `phone`, `newsletterSubscribed` |
| `PUT` | `/api/auth/password` | Customer (JWT) | Change password (`currentPassword`, `newPassword`) |

#### Example: `POST /api/auth/register`
```json
{
  "name": "Ananya Rao",
  "email": "ananya@example.com",
  "password": "Password@123",
  "phone": "+91 98450 12345"
}
```

#### Example: `POST /api/auth/login`
```json
{
  "email": "meera.kapoor@example.com",
  "password": "Password@123"
}
```
Response (`200`):
```json
{
  "success": true,
  "message": "Signed in successfully.",
  "token": "<jwt_token>",
  "user": {
    "_id": "...",
    "name": "Meera Kapoor",
    "email": "meera.kapoor@example.com",
    "phone": "+91 98201 44512",
    "role": "customer",
    "avatar": "",
    "newsletterSubscribed": true,
    "createdAt": "2026-12-04T06:00:00.000Z"
  }
}
```

#### Example: `POST /api/auth/reset-password`
```json
{
  "token": "<64_char_hex_reset_token>",
  "password": "NewSecurePassword@2026"
}
```

---

## 4. Products (`/api/products`)

| Method | Endpoint | Access | Description |
|---|---|---|---|
| `GET` | `/api/products` | Public | Paginated, filtered, searchable catalogue |
| `GET` | `/api/products/:id` | Public | Fetch single product by `_id` or `slug` with 4 related products & approved reviews |
| `POST` | `/api/products` | Admin (RBAC) | Create product (`multipart/form-data` up to 6 `imageFiles` or JSON `images`) |
| `PUT` | `/api/products/:id` | Admin (RBAC) | Update product fields and/or append uploaded images |
| `DELETE` | `/api/products/:id` | Admin (RBAC) | Permanently delete product |

### Query Parameters for `GET /api/products`

| Parameter | Type | Default | Description |
|---|---|---|---|
| `category` | string | `all` | Category ObjectId, slug (e.g. `earrings`), or exact name |
| `search` | string | — | Case-insensitive regex match on `name`, `description`, `sku`, `tags`, `materials` |
| `minPrice` | number | — | Minimum regular price (`₹`) |
| `maxPrice` | number | — | Maximum regular price (`₹`) |
| `sort` | string | `newest` | `newest`, `price_asc`, `price_desc`, `popular`, `rating` |
| `featured` | boolean | — | `'true'` to filter featured products |
| `bestSeller` | boolean | — | `'true'` to filter best sellers |
| `newArrival` | boolean | — | `'true'` to filter new arrivals |
| `customizable` | boolean | — | `'true'` to filter customisable pieces |
| `availability` | string | `all` | `in_stock`, `low_stock`, `out_of_stock`, `made_to_order` |
| `tag` | string | — | Regex match inside `tags` array |
| `page` | number | `1` | 1-indexed page number |
| `limit` | number | `12` | Page size (clamped to `1..100`) |

---

## 5. Categories (`/api/categories`)

| Method | Endpoint | Access | Description |
|---|---|---|---|
| `GET` | `/api/categories` | Optional Auth | List active categories sorted by `displayOrder` with virtual `productCount` (admins may pass `?all=true` to include inactive) |
| `GET` | `/api/categories/:id` | Public | Fetch single category by `_id` or `slug` |
| `POST` | `/api/categories` | Admin (RBAC) | Create category (`name`, `image` required; optional `description`, `tagline`, `bannerImage`, `displayOrder`, `featured`, `isActive`) |
| `PUT` | `/api/categories/:id` | Admin (RBAC) | Update category metadata |
| `DELETE` | `/api/categories/:id` | Admin (RBAC) | Delete category (blocked with HTTP `400` if linked products exist) |

---

## 6. Shopping Cart (`/api/cart`)

All endpoints require **Customer (JWT)**. Every response returns an authoritative server-calculated `cart` summary (`items`, `itemCount`, `subtotal`, `discount`, `couponCode`, `shippingFee`, `freeShippingThreshold`, `taxRate`, `tax`, `totalAmount`).

| Method | Endpoint | Body / Params | Description |
|---|---|---|---|
| `GET` | `/api/cart` | — | Get current cart with live prices & totals |
| `POST` | `/api/cart/items` | `{ productId, quantity?, selectedColor?, customNote? }` | Add product (max 20 qty per line, stock checked) |
| `PUT` | `/api/cart/items/:itemId` | `{ quantity }` | Update item quantity (`1..20`, stock checked) |
| `DELETE` | `/api/cart/items/:itemId` | — | Remove specific line item |
| `DELETE` | `/api/cart` | — | Empty cart and clear coupon |
| `POST` | `/api/cart/coupon` | `{ code }` | Validate and apply promo coupon (e.g. `DIORA10`) |
| `DELETE` | `/api/cart/coupon` | — | Remove active coupon |
| `POST` | `/api/cart/sync` | `{ items: [{ productId, quantity, selectedColor?, customNote? }] }` | Merge guest browser cart items into persistent DB cart on login |

---

## 7. Wishlist (`/api/wishlist`)

All endpoints require **Customer (JWT)**.

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/wishlist` | Return populated active wishlisted products |
| `POST` | `/api/wishlist/toggle/:productId` | Add or remove product; returns `{ success, wishlisted, products }` |
| `DELETE` | `/api/wishlist/:productId` | Remove specific product from wishlist |

---

## 8. Addresses (`/api/addresses`)

All endpoints require **Customer (JWT)**.

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/addresses` | List customer's addresses (default first) |
| `POST` | `/api/addresses` | Create address (`fullName`, `phone`, `line1`, `city`, `state`, `postalCode` required; auto-defaults first address) |
| `PUT` | `/api/addresses/:id` | Update address fields |
| `PATCH` | `/api/addresses/:id/default` | Mark address as default (unsets others) |
| `DELETE` | `/api/addresses/:id` | Delete address (promotes most recent remaining address if default deleted) |

---

## 9. Simulated Payment Gateway (`/api/payments`)

All endpoints require **Customer (JWT)**.

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/payments/simulate` | Process simulated UPI, CARD, or COD payment and create confirmed order on success |
| `GET` | `/api/payments/my-payments` | List customer's simulated payment records |
| `GET` | `/api/payments/:id` | Get payment record by `_id` or `transactionId` (`DEMO-TXN-...`) |

### `POST /api/payments/simulate`

**Security Guardrail:** Passing `cvv`, `upiPin`, or `realCardNumber` immediately returns HTTP `400`.

**Request Body:**
```json
{
  "method": "UPI",
  "demoScenario": "SUCCESS",
  "demoReference": "success@diorademo",
  "addressId": "<saved_address_object_id>",
  "couponCode": "DIORA10",
  "notes": "Gift wrap in velvet pouch please"
}
```
- `method`: `'UPI' | 'CARD' | 'COD'`
- `demoScenario`: `'SUCCESS' | 'INSUFFICIENT_FUNDS' | 'DECLINED' | 'NETWORK_ERROR' | 'CANCELLED'`
- Either `addressId` or an inline `shippingAddress` object (`fullName`, `phone`, `line1`, `city`, `state`, `postalCode`) is required.
- Optional `items` array supports direct "Buy Now" checkout; when omitted, items are read from the customer's persistent DB cart.

**Responses:**
- **Success / COD (`201 Created`):** Returns `{ success: true, paymentStatus, message, payment, order }`, decrements inventory atomically, increments coupon `usedCount`, and clears cart.
- **Simulated Failure / Cancellation (`200 OK`):** Returns `{ success: false, paymentStatus: "failed" | "cancelled", message, payment }`. No order is created and the shopping cart is preserved.

---

## 10. Customer Orders (`/api/orders`)

All endpoints require **Customer (JWT)**.

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/orders` | Convenience alias delegating to `simulatePayment` (defaults `method: 'COD'`) |
| `GET` | `/api/orders/my-orders` | List authenticated customer's orders with payment summaries |
| `GET` | `/api/orders/:id` | Get order by `_id` or `orderNumber` (`DIORA-YYYY-...`) — owner or admin only |
| `PATCH` | `/api/orders/:id/cancel` | Cancel own order while `pending` or `confirmed` (`{ reason? }`); marks paid order `refunded` and restores product stock |

---

## 11. Custom Design Requests (`/api/custom-orders`)

| Method | Endpoint | Access | Description |
|---|---|---|---|
| `POST` | `/api/custom-orders` | Optional Auth | Submit bespoke request (`multipart/form-data`, up to 5 `referenceImages` files) |
| `GET` | `/api/custom-orders/my-requests` | Customer (JWT) | List requests matching user ID or account email |
| `GET` | `/api/custom-orders/:id` | Customer (JWT) | Fetch request by `_id` or `requestNumber` (`DIORA-CUST-YYYY-...`) |
| `POST` | `/api/custom-orders/:id/messages` | Customer (JWT) | Append message (`{ text }`) to request thread |
| `PATCH` | `/api/custom-orders/:id/decision` | Customer (JWT) | Respond to quotation (`{ decision: "approved" | "declined", note? }`) |

#### Fields for `POST /api/custom-orders` (`multipart/form-data`)
- Required: `customerName`, `email`, `phone`, `category` (`Earrings`, `Bracelets`, `Keychains`, `Bangles`, `Stone Works`, `Custom Designs`), `designDescription` (10–2500 chars), `budgetRange`.
- Optional: `preferredColor`, `preferredMaterial`, `requiredDeliveryDate` (ISO date), `referenceImages` (up to 5 JPEG/PNG/WEBP files, max 5 MB each).

---

## 12. Reviews (`/api/reviews`)

| Method | Endpoint | Access | Description |
|---|---|---|---|
| `GET` | `/api/reviews/product/:productId` | Public | List approved reviews for a product |
| `POST` | `/api/reviews` | Customer (JWT) | Create review (`{ productId, rating (1-5), title?, comment }`); auto-detects `isVerifiedPurchase` and recalculates product average rating (1 review per user per product) |
| `DELETE` | `/api/reviews/:id` | Customer (JWT) / Admin | Delete own review (or any review if admin) and recalculate product rating |

---

## 13. Public Store & Marketing (`/api/store`)

| Method | Endpoint | Access | Description |
|---|---|---|---|
| `GET` | `/api/store/settings` | Public | Store branding, currency, tax rate, shipping thresholds, active banners, social links |
| `GET` | `/api/store/coupons` | Public | Active non-expired promotional coupons |
| `POST` | `/api/store/newsletter` | Public | Subscribe email (`{ email }`) to DIORA Private Circle |
| `POST` | `/api/store/contact` | Public | Submit contact form (`{ name, email, subject?, message }`) |

---

## 14. Admin Management API (`/api/admin`)

Every route under `/api/admin` strictly enforces **Admin (RBAC)** (`protect` + `authorize('admin')`).

| Method | Endpoint | Query / Body Highlights | Description |
|---|---|---|---|
| `GET` | `/api/admin/dashboard` | — | Live KPIs (`totalRevenue`, `avgOrderValue`, `totalOrders`, `totalProducts`, `totalCustomers`, `pendingOrders`, `customRequestsCount`), recent orders, latest customers, recent custom orders, low-stock products |
| `GET` | `/api/admin/analytics` | — | MongoDB aggregations: `monthlySales` (12m), `orderStats`, `categorySales`, `paymentMethods`, `bestSellers` (top 8) |
| `GET` | `/api/admin/products` | `?search=&category=&availability=&page=1&limit=25` | Paginated product inventory (includes inactive items) |
| `GET` | `/api/admin/orders` | `?status=&paymentStatus=&search=&page=1&limit=20` | Paginated order list searchable by order #, customer name, or city |
| `GET` | `/api/admin/orders/:id` | — | Full order detail with customer and payment record |
| `PATCH` | `/api/admin/orders/:id/status` | `{ orderStatus?, paymentStatus?, trackingNumber?, courierName?, note? }` | Progress order status; restores stock on `cancelled`; marks COD orders `paid` when `delivered` |
| `GET` | `/api/admin/customers` | `?search=` | Customer directory enriched with `orderCount`, `totalSpent`, and `lastOrderAt` |
| `GET` | `/api/admin/customers/:id` | — | Customer profile with full order and bespoke request history |
| `PATCH` | `/api/admin/customers/:id/status` | `{ isActive? }` | Activate or suspend customer account |
| `GET` | `/api/admin/custom-orders` | `?status=` | List all custom design requests filterable by workflow stage |
| `PATCH` | `/api/admin/custom-orders/:id` | `{ status?, adminNotes?, quotation?: { amount, estimatedDays, breakdown, validUntil }, note? }` | Update workflow stage, send quotation (auto-moves `Submitted` → `Quotation Sent`), trigger customer email |
| `POST` | `/api/admin/custom-orders/:id/messages` | `{ text }` | Send designer reply in bespoke request thread |
| `GET` | `/api/admin/payments` | `?status=&method=` | Recent 100 simulated payment transactions |
| `GET` | `/api/admin/reviews` | — | Recent 100 product reviews for moderation |
| `PATCH` | `/api/admin/reviews/:id` | `{ isApproved? }` | Approve/hide review and recalculate product average rating |
| `DELETE` | `/api/admin/reviews/:id` | — | Permanently delete review and recalculate product rating |
| `GET` | `/api/admin/coupons` | — | List all coupons |
| `POST` | `/api/admin/coupons` | `{ code, description?, discountType, discountValue, minOrderAmount?, maxDiscountAmount?, usageLimit?, expiresAt?, isActive? }` | Create coupon |
| `PUT` | `/api/admin/coupons/:id` | Partial coupon fields | Update coupon |
| `DELETE` | `/api/admin/coupons/:id` | — | Delete coupon |
| `GET` | `/api/admin/settings` | — | Full `StoreSettings` document (including newsletter subscribers & inquiries) |
| `PUT` | `/api/admin/settings` | Allowed store configuration fields | Update shipping thresholds, GST rate, banners, contact info, social links |
| `POST` | `/api/admin/upload` | `multipart/form-data` (`image`) | Upload standalone admin image (Cloudinary or `/uploads/products/`) |

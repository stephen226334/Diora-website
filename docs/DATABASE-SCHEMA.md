# DIORA — Database Schema Documentation

DIORA uses **MongoDB** (MongoDB Atlas or self-hosted MongoDB 7+) accessed through **Mongoose 8 ODM** (`strictQuery: true`, `autoIndex: true`) across **12 collections**.

---

## 1. Entity-Relationship Diagram

```mermaid
erDiagram
    USER ||--o| CART : "owns"
    USER ||--o| WISHLIST : "owns"
    USER ||--o{ ADDRESS : "saves"
    USER ||--o{ ORDER : "places"
    USER ||--o{ PAYMENT : "initiates"
    USER ||--o{ CUSTOM_ORDER : "commissions"
    USER ||--o{ REVIEW : "writes"

    CATEGORY ||--o{ PRODUCT : "contains"
    PRODUCT ||--o{ REVIEW : "receives"
    CART }o--o{ PRODUCT : "references"
    WISHLIST }o--o{ PRODUCT : "references"
    ORDER }o--o{ PRODUCT : "snapshots"
    ORDER ||--o| PAYMENT : "linked_to"
    STORE_SETTINGS }o--o{ PRODUCT : "features"
```

---

## 2. Collection Schemas

### 2.1 `users` (`server/models/User.js`)

Stores both customer and administrator accounts.

| Field | Type | Constraints / Default | Notes |
|---|---|---|---|
| `name` | String | required, trim, 2–80 chars | Full name |
| `email` | String | required, unique, lowercase, valid email | Login identifier |
| `password` | String | required, min 8 chars, `select: false` | Auto-hashed via `bcryptjs` (12 rounds) in `pre('save')` |
| `phone` | String | trim, default `""` | Contact number |
| `role` | String | enum `['customer', 'admin']`, default `'customer'`, indexed | RBAC role |
| `avatar` | String | default `""` | Optional avatar URL |
| `isActive` | Boolean | default `true` | Suspension flag |
| `newsletterSubscribed` | Boolean | default `false` | Marketing opt-in |
| `lastLogin` | Date | optional | Updated on sign-in |
| `resetPasswordToken` | String | `select: false` | SHA-256 hash of 32-byte reset token |
| `resetPasswordExpire` | Date | `select: false` | Valid for 30 minutes |
| `timestamps` | Date | `createdAt`, `updatedAt` | Automatic |

- **Indexes:** `{ email: 1 }` (unique), `{ role: 1 }`, `{ createdAt: -1 }`.
- **Instance Methods:** `comparePassword(candidate)`, `createPasswordResetToken()`.

---

### 2.2 `categories` (`server/models/Category.js`)

Stores the six jewellery & accessory categories.

| Field | Type | Constraints / Default |
|---|---|---|
| `name` | String | required, unique, trim, max 60 chars |
| `slug` | String | unique, lowercase, indexed (auto-generated from `name`) |
| `description` | String | trim, max 500 chars, default `""` |
| `tagline` | String | trim, default `""` |
| `image` | String | required |
| `bannerImage` | String | default `""` |
| `displayOrder` | Number | default `0` |
| `featured` | Boolean | default `true` |
| `isActive` | Boolean | default `true`, indexed |
| `timestamps` | Date | `createdAt`, `updatedAt` |

- **Virtuals:** `productCount` (count of `Product` documents referencing `_id`).
- **Hooks:** `pre('validate')` generates `slug` from `name`.

---

### 2.3 `products` (`server/models/Product.js`)

Stores all jewellery & accessory listings.

| Field | Type | Constraints / Default |
|---|---|---|
| `name` | String | required, trim, max 140 chars |
| `slug` | String | unique, lowercase, indexed (`slugify(name)-slugify(sku)`) |
| `sku` | String | required, unique, uppercase, trim, indexed |
| `category` | ObjectId (`Category`) | required, indexed |
| `description` | String | required, trim |
| `shortDescription` | String | trim, default `""` |
| `price` | Number | required, min `1`, indexed (INR `₹`) |
| `discountPrice` | Number | default `null`; validated strictly `< price` |
| `images` | `[ProductImage]` | required non-empty array (`{ url, alt, publicId }`) |
| `stock` | Number | required, min `0`, default `10` |
| `availability` | String | enum `['in_stock', 'low_stock', 'out_of_stock', 'made_to_order']`, default `'in_stock'`, indexed |
| `materials` | `[String]` | default `[]` |
| `colors` | `[Color]` | `[{ name, hex (default '#B89A65') }]` |
| `tags` | `[String]` | default `[]` |
| `featured` | Boolean | default `false`, indexed |
| `isBestSeller` | Boolean | default `false`, indexed |
| `isNewArrival` | Boolean | default `false`, indexed |
| `customizable` | Boolean | default `false` |
| `customizationNote` | String | default `""` |
| `weight` / `dimensions` | String | default `""` |
| `careInstructions` | String | default velvet-pouch care guidance |
| `ratingsAverage` | Number | default `4.8`, min `0`, max `5` |
| `ratingsCount` | Number | default `0` |
| `salesCount` | Number | default `0`, indexed |
| `isActive` | Boolean | default `true`, indexed |
| `timestamps` | Date | `createdAt`, `updatedAt` |

- **Indexes:** Text index on `{ name, description, tags, materials, sku }`, `{ createdAt: -1 }`, compound `{ category: 1, price: 1 }`, plus unique `slug` and `sku`.
- **Virtuals:** `effectivePrice` (discounted price if valid else `price`), `discountPercentage`.
- **Hooks:** `pre('validate')` computes `slug` and automatically syncs `availability` from `stock` (unless `made_to_order`).

---

### 2.4 `carts` (`server/models/Cart.js`)

One persistent shopping cart document per user.

| Field | Type | Constraints / Default |
|---|---|---|
| `user` | ObjectId (`User`) | required, unique, indexed |
| `items` | `[CartItem]` | `[{ _id, product (ObjectId -> Product), quantity (1..20), selectedColor, customNote (max 300) }]` |
| `couponCode` | String | uppercase, trim, default `""` |
| `timestamps` | Date | `createdAt`, `updatedAt` |

---

### 2.5 `orders` (`server/models/Order.js`)

Immutable checkout snapshots with fulfillment tracking history.

| Field | Type | Constraints / Default |
|---|---|---|
| `orderNumber` | String | unique, indexed, auto-generated `DIORA-YYYY-XXXXXX` |
| `user` | ObjectId (`User`) | required, indexed |
| `items` | `[OrderItem]` | non-empty snapshot (`product`, `name`, `sku`, `image`, `categoryName`, `price`, `quantity`, `selectedColor`, `customNote`, `lineTotal`) |
| `shippingAddress` | `ShippingAddress` | required embedded address (`fullName`, `phone`, `line1`, `line2`, `landmark`, `city`, `state`, `postalCode`, `country`) |
| `subtotal` | Number | required, min `0` |
| `discount` | Number | default `0`, min `0` |
| `couponCode` | String | default `""` |
| `shippingFee` | Number | default `0`, min `0` |
| `tax` | Number | default `0`, min `0` |
| `totalAmount` | Number | required, min `0` |
| `paymentMethod` | String | enum `['UPI', 'CARD', 'COD']`, required |
| `paymentStatus` | String | enum `['pending', 'paid', 'failed', 'refunded']`, default `'pending'`, indexed |
| `payment` | ObjectId (`Payment`) | linked payment transaction |
| `orderStatus` | String | enum `['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled']`, default `'pending'`, indexed |
| `trackingNumber` / `courierName` | String | default `""` |
| `estimatedDelivery` | Date | default `+6 days` at creation |
| `statusHistory` | `[StatusHistory]` | `[{ status, note, updatedAt, updatedBy }]` |
| `notes` | String | max 500 chars |
| `cancelledAt` / `cancelReason` | Date / String | populated on cancellation |
| `timestamps` | Date | `createdAt`, `updatedAt` |

- **Indexes:** `{ orderNumber: 1 }` (unique), `{ createdAt: -1 }`, `{ user: 1, createdAt: -1 }`, `{ paymentStatus: 1 }`, `{ orderStatus: 1 }`.

---

### 2.6 `payments` (`server/models/Payment.js`)

Ledger of simulated checkout payment attempts.

| Field | Type | Constraints / Default |
|---|---|---|
| `transactionId` | String | unique, indexed, auto-generated `DEMO-TXN-...` |
| `order` | ObjectId (`Order`) | optional (null on failed/cancelled attempts), indexed |
| `user` | ObjectId (`User`) | required, indexed |
| `amount` | Number | required, min `0` |
| `currency` | String | default `'INR'` |
| `method` | String | enum `['UPI', 'CARD', 'COD']`, required |
| `status` | String | enum `['initiated', 'processing', 'success', 'failed', 'cancelled', 'refunded']`, default `'initiated'`, indexed |
| `isDemo` | Boolean | default `true`, `immutable: true` |
| `demoScenario` | String | default `'SUCCESS'` (e.g. `SUCCESS`, `COD_CONFIRMED`, `DECLINED`, `INSUFFICIENT_FUNDS`, `CANCELLED`) |
| `maskedReference` | String | sanitized display reference (e.g. `DEMO CARD •••• 4242`) |
| `failureReason` | String | default `""` |
| `paidAt` | Date | set on successful payment or COD delivery |
| `metadata` | Mixed | sandbox metadata |
| `timestamps` | Date | `createdAt`, `updatedAt` |

- **Indexes:** `{ transactionId: 1 }` (unique), `{ createdAt: -1 }`, `{ order: 1 }`, `{ user: 1 }`, `{ status: 1 }`.

---

### 2.7 `customorders` (`server/models/CustomOrder.js`)

Bespoke jewellery design inquiries, quotations, and designer messaging threads.

| Field | Type | Constraints / Default |
|---|---|---|
| `requestNumber` | String | unique, indexed, auto-generated `DIORA-CUST-YYYY-XXXXXX` |
| `user` | ObjectId (`User`) | optional (guest submissions supported), indexed |
| `customerName` | String | required, trim |
| `email` | String | required, lowercase, valid email |
| `phone` | String | required, trim |
| `category` | String | required enum of the 6 DIORA categories |
| `designDescription` | String | required, 10–2500 chars |
| `preferredColor` | String | default `'Champagne Gold'` |
| `preferredMaterial` | String | default `'22K Gold-Plated Brass'` |
| `budgetRange` | String | required |
| `requiredDeliveryDate` | Date | optional |
| `referenceImages` | `[ReferenceImage]` | `[{ url, originalName, publicId }]` |
| `status` | String | enum `['Submitted', 'Under Review', 'Quotation Sent', 'Approved', 'In Production', 'Completed', 'Delivered', 'Rejected']`, default `'Submitted'`, indexed |
| `quotation` | Object | `{ amount, estimatedDays, breakdown, validUntil, sentAt }` |
| `adminNotes` | String | max 2000 chars |
| `customerDecision` | String | enum `['pending', 'approved', 'declined']`, default `'pending'` |
| `messages` | `[Message]` | `[{ _id, senderRole ('customer'|'admin'), senderName, text (max 1000), createdAt }]` |
| `statusHistory` | `[StatusEntry]` | `[{ status, note, updatedAt }]` |
| `timestamps` | Date | `createdAt`, `updatedAt` |

- **Indexes:** `{ requestNumber: 1 }` (unique), `{ createdAt: -1 }`, `{ email: 1, createdAt: -1 }`, `{ status: 1 }`.

---

### 2.8 `addresses` (`server/models/Address.js`)

Saved customer shipping addresses.

| Field | Type | Constraints / Default |
|---|---|---|
| `user` | ObjectId (`User`) | required, indexed |
| `label` | String | enum `['Home', 'Work', 'Atelier', 'Other']`, default `'Home'` |
| `fullName` / `phone` | String | required |
| `line1` | String | required |
| `line2` / `landmark` | String | default `""` |
| `city` / `state` / `postalCode` | String | required |
| `country` | String | default `'India'` |
| `isDefault` | Boolean | default `false` |
| `timestamps` | Date | `createdAt`, `updatedAt` |

---

### 2.9 `wishlists` (`server/models/Wishlist.js`)

One wishlist document per user.

| Field | Type | Constraints / Default |
|---|---|---|
| `user` | ObjectId (`User`) | required, unique, indexed |
| `products` | `[ObjectId]` | refs `Product` |
| `timestamps` | Date | `createdAt`, `updatedAt` |

---

### 2.10 `reviews` (`server/models/Review.js`)

Product ratings and verified collector reviews.

| Field | Type | Constraints / Default |
|---|---|---|
| `product` | ObjectId (`Product`) | required, indexed |
| `user` | ObjectId (`User`) | required, indexed |
| `userName` | String | required, trim |
| `rating` | Number | required, `1..5` |
| `title` | String | max 120 chars, default `""` |
| `comment` | String | required, max 1200 chars |
| `isVerifiedPurchase` | Boolean | default `false` |
| `isApproved` | Boolean | default `true`, indexed |
| `timestamps` | Date | `createdAt`, `updatedAt` |

- **Indexes:** Compound unique `{ product: 1, user: 1 }` (one review per customer per product).
- **Hooks & Statics:** `recalculateProductRating(productId)` aggregates approved reviews and updates `Product.ratingsAverage` and `Product.ratingsCount` automatically via `post('save')` and `post('findOneAndDelete')`.

---

### 2.11 `coupons` (`server/models/Coupon.js`)

Promotional discount codes validated server-side.

| Field | Type | Constraints / Default |
|---|---|---|
| `code` | String | required, unique, uppercase, trim, indexed |
| `description` | String | default `""` |
| `discountType` | String | enum `['percentage', 'fixed']`, required, default `'percentage'` |
| `discountValue` | Number | required, min `1` |
| `minOrderAmount` | Number | default `0`, min `0` |
| `maxDiscountAmount` | Number | default `null` (cap for percentage coupons) |
| `usageLimit` | Number | default `null` |
| `usedCount` | Number | default `0` |
| `expiresAt` | Date | default `null` |
| `isActive` | Boolean | default `true`, indexed |
| `timestamps` | Date | `createdAt`, `updatedAt` |

---

### 2.12 `storesettings` (`server/models/StoreSettings.js`)

Singleton document (`key: 'default'`, immutable) controlling global commerce rules and marketing content.

| Field | Type | Default |
|---|---|---|
| `key` | String | `'default'` (unique, immutable) |
| `storeName` / `tagline` | String | `'DIORA'` / `'Handcrafted Jewellery & Bespoke Accessories'` |
| `supportEmail` / `supportPhone` / `studioAddress` | String | Contact metadata |
| `currency` / `currencySymbol` | String | `'INR'` / `'₹'` |
| `freeShippingThreshold` | Number | `2499` |
| `standardShippingFee` | Number | `149` |
| `taxRate` | Number | `3` (3% GST on jewellery in India, `0..28`) |
| `announcementText` | String | Top storefront banner copy |
| `promotionalBanners` | `[Banner]` | `[{ _id, title, subtitle, ctaText, ctaLink, image, isActive }]` |
| `featuredProductIds` | `[ObjectId]` | refs `Product` |
| `socialLinks` | Object | `{ instagram, pinterest, whatsapp }` |
| `newsletterSubscribers` | `[{ email, subscribedAt }]` | Captured newsletter signups |
| `contactInquiries` | `[{ name, email, subject, message, createdAt }]` | Submitted contact inquiries |
| `timestamps` | Date | `createdAt`, `updatedAt` |

---

## 3. Database Seeding

Two CLI seeder scripts live in `server/seeders/`:

| Command | Script | Behaviour |
|---|---|---|
| `npm run seed` | `server/seeders/seedDatabase.js` | Resets catalogue/demo collections and deterministically seeds the admin account (from `.env`), **4 sample customers** (password `Password@123`), **6 categories**, **70 handcrafted products**, **3 coupons** (`DIORA10`, `WELCOME500`, `ATELIER15`), `StoreSettings`, **12 historical orders & simulated payments** across 5 months, **4 custom design requests**, **12 verified reviews**, and a sample wishlist. |
| `npm run seed:admin` | `server/seeders/seedAdmin.js` | Idempotently creates or updates the administrator account using `ADMIN_NAME`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` from `server/.env` without modifying catalogue or order data. |

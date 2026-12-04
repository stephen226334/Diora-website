# DIORA – Handmade Jewellery & Accessories

<p align="center">
  <strong>DIORA</strong><br/>
  Handmade with Love. Designed to Shine.
</p>

<p align="center">
  A premium e-commerce platform for handcrafted jewellery, personalised accessories and custom designs.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/React-Frontend-61DAFB?logo=react&logoColor=black" alt="React Frontend" />
  <img src="https://img.shields.io/badge/Node.js-Backend-339933?logo=node.js&logoColor=white" alt="Node.js Backend" />
  <img src="https://img.shields.io/badge/Express.js-API-000000?logo=express" alt="Express.js API" />
  <img src="https://img.shields.io/badge/MongoDB-Database-47A248?logo=mongodb&logoColor=white" alt="MongoDB Database" />
  <img src="https://img.shields.io/badge/TailwindCSS-Styling-06B6D4?logo=tailwindcss&logoColor=white" alt="Tailwind CSS" />
  <img src="https://img.shields.io/badge/Status-Development-orange" alt="Status Development" />
</p>

---

## About DIORA

DIORA is a handmade jewellery and accessories brand based in **Bengaluru, Karnataka, India**.

The platform provides an elegant online shopping experience for customers looking for handcrafted jewellery, unique accessories and personalised designs.

DIORA combines a minimalist luxury shopping interface with a complete e-commerce management system, enabling customers to discover products, place orders and request customised designs.

**Business Location:** Bengaluru, Karnataka, India  
**Currency:** Indian Rupee (INR ₹)  
**Platform:** Full Stack E-commerce Application

---

## Screenshots

### Customer Website

#### Homepage

![DIORA Homepage](docs/screenshots/desktop/homepage.png)

#### Mobile Homepage

![DIORA Mobile Homepage](docs/screenshots/mobile/homepage-mobile.png)

#### Product Catalogue

![Product Catalogue](docs/screenshots/desktop/shop.png)

#### Product Details

![Product Details](docs/screenshots/desktop/product-details.png)

#### Shopping Cart

![Shopping Cart](docs/screenshots/desktop/cart.png)

#### Checkout

![Checkout](docs/screenshots/desktop/checkout.png)

#### Custom Design Requests

![Custom Designs](docs/screenshots/desktop/custom-designs.png)

### Customer Account

#### Login

![Customer Login](docs/screenshots/customer/customer-login.png)

#### Registration

![Customer Registration](docs/screenshots/customer/customer-register.png)

#### Order History

![Customer Orders](docs/screenshots/customer/order-history.png)

### Admin Dashboard

#### Dashboard Overview

![Admin Dashboard](docs/screenshots/admin/dashboard.png)

#### Product Management

![Admin Products](docs/screenshots/admin/products.png)

#### Order Management

![Admin Orders](docs/screenshots/admin/orders.png)

#### Customer Management

![Admin Customers](docs/screenshots/admin/customers.png)

#### Custom Order Management

![Admin Custom Requests](docs/screenshots/admin/custom-requests.png)

#### Analytics

![Admin Analytics](docs/screenshots/admin/analytics.png)

---

## Key Features

### Customer Features

- Customer registration, JWT authentication, and password recovery.
- Product browsing and debounced live search across the catalogue.
- Six handcrafted jewellery and accessory categories.
- Product filtering (category, price range, availability, customisable) and sorting.
- Rich product detail pages with colour swatches, care instructions, related pieces, and verified reviews.
- Persistent shopping cart with slide-over bag drawer, guest-to-user sync, and promo coupons.
- Wishlist functionality synced to customer accounts.
- Checkout with saved addresses and a simulated DEMO payment gateway.
- Order confirmation, live status tracking timeline, and self-service cancellation.
- Customer account dashboard for profile, password, addresses, orders, wishlist, and bespoke commissions.
- Custom jewellery design requests with reference image uploads (up to 5 images) and designer messaging.

### Admin Features

- Dedicated `/admin/login` portal with JWT + role-based access control (`authorize('admin')`).
- Live admin dashboard with real-time KPIs, recent orders, low-stock alerts, and bespoke request summaries.
- Revenue, order volume, category breakdown, payment method, and best-seller analytics powered by Recharts.
- Full product CRUD with multi-image uploads (local `/uploads` or optional Cloudinary).
- Category CRUD with active/featured controls and product-link deletion safeguards.
- Inventory tracking with automatic `in_stock`, `low_stock`, and `out_of_stock` status syncing.
- Customer management with spend history and account activation/deactivation toggles.
- Order management with status progression, courier/tracking details, and inventory restoration on cancellation.
- Custom design request management with quotation builder, 7-stage status updates, and customer messaging.
- Payment transaction ledger monitoring, review moderation, coupon management, and store configuration (tax, shipping thresholds, banners).

### Custom Design System

Customers can submit personalised jewellery requests with:

- Design descriptions.
- Preferred materials.
- Preferred colours / finishes.
- Budget range.
- Reference images (up to 5 JPEG, PNG, or WEBP uploads, max 5 MB each).
- Required delivery date.

Custom request workflow:

`Submitted → Under Review → Quotation Sent → Approved → In Production → Completed → Delivered` *(with `Rejected` supported if declined by the atelier)*

### Simulated Payment Gateway

A dedicated demonstration payment gateway (`POST /api/payments/simulate`) supporting simulated:

- UPI payments (e.g., `success@diorademo`, `decline@diorademo`, `lowbal@diorademo`).
- Debit and credit card scenarios (e.g., `DEMO CARD •••• 4242`, insufficient funds, bank decline).
- Cash on Delivery (COD).
- Successful transactions (`DEMO-TXN-...` references with atomic inventory decrement).
- Failed transactions (preserves cart for retry).
- Cancelled transactions (records cancelled attempt without creating an order).

This is a demonstration gateway and does not process actual financial transactions. Requests attempting to pass real `cvv`, `upiPin`, or `realCardNumber` fields are explicitly rejected by the API with HTTP `400`.

---

## Product Categories

| Category | Description |
|---|---|
| Earrings | Handcrafted earrings and statement drop designs |
| Bracelets | Handmade cuffs, chains, and charm bracelets |
| Keychains | Personalised brass and artisan keychains |
| Bangles | Decorative handcrafted bangles and kadas |
| Stone Works | Semi-precious stone and polki-inspired jewellery |
| Custom Designs | Personalised and bespoke made-to-order accessories |

The database seeder populates **6 categories** and **70 sample product listings**, along with promo coupons (`DIORA10`, `WELCOME500`, `ATELIER15`), sample customers, historical orders, verified reviews, and bespoke requests.

---

## Technology Stack

### Frontend

- React 18
- Vite 6
- JavaScript (ES Modules)
- Tailwind CSS 3
- React Router v6
- Axios
- Framer Motion
- Lucide React
- Recharts
- React Hook Form

### Backend

- Node.js (v18+)
- Express.js 4
- REST APIs
- JWT Authentication (`jsonwebtoken` + HTTP-only cookies)
- `bcryptjs` (12 salt rounds)
- Multer (local storage + optional Cloudinary)
- Helmet, CORS, `express-rate-limit`, custom NoSQL sanitizer
- Nodemailer (optional SMTP with console preview fallback)

### Database

- MongoDB Atlas (or local MongoDB 7+)
- Mongoose 8

### Tools & Utilities

- Git & GitHub
- VS Code
- Postman
- Playwright
- Docker & Docker Compose

---

## Architecture

```text
                 DIORA E-COMMERCE
                        |
          +-------------+-------------+
          |                           |
     CUSTOMER SIDE                ADMIN SIDE
          |                           |
          +-------------+-------------+
                        |
                 REACT FRONTEND
                        |
                   REST APIs
                        |
                 EXPRESS SERVER
                        |
          +-------------+-------------+
          |             |             |
       AUTH          PRODUCTS       ORDERS
          |             |             |
          +-------------+-------------+
                        |
                  MONGODB ATLAS
                        |
          +-------------+-------------+
          |             |             |
        USERS        PRODUCTS       ORDERS
                        |
                 CUSTOM REQUESTS
```

For full system, request-lifecycle, and security architecture details, see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## Project Structure

```text
Diora/
│
├── client/
│   ├── public/
│   │   └── images/            # Editorial brand visuals
│   ├── src/
│   │   ├── components/common/ # Navbar, Footer, ProductCard, CartDrawer, SearchOverlay, Toasts
│   │   ├── context/           # Auth, Cart, Wishlist, Store, Toast providers
│   │   ├── hooks/             # useDebounce, useDocumentTitle
│   │   ├── layouts/           # CustomerLayout & AdminLayout
│   │   ├── pages/
│   │   │   ├── customer/      # 17 storefront, checkout, demo payment, auth & account pages
│   │   │   └── admin/         # 11 admin login, dashboard, analytics & CRUD pages
│   │   ├── routes/            # AppRoutes & ProtectedRoute (RBAC)
│   │   ├── services/          # Axios API client with JWT interceptor
│   │   ├── styles/            # Tailwind theme & luxury utility classes
│   │   ├── utils/             # INR formatters & workflow constants
│   │   ├── App.jsx
│   │   └── main.jsx
│   ├── Dockerfile
│   ├── nginx.conf
│   ├── vite.config.js
│   ├── .env.example
│   └── package.json
│
├── server/
│   ├── config/                # MongoDB connection & optional Cloudinary config
│   ├── controllers/           # Modular REST route controllers
│   ├── middleware/            # JWT protect/RBAC, NoSQL sanitizer, Multer uploads, error handler
│   ├── models/                # 12 Mongoose schemas with indexes & hooks
│   ├── routes/                # 12 Express routers mounted under /api/*
│   ├── seeders/               # 6 categories, 70 products, orders, reviews & secure admin seeder
│   ├── services/              # Authoritative pricing engine & Nodemailer email service
│   ├── uploads/               # Local image upload storage (products/, custom-orders/)
│   ├── utils/                 # AppError, asyncHandler, ID & INR helpers
│   ├── app.js                 # Express application setup & middleware pipeline
│   ├── server.js              # Entry point & graceful shutdown
│   ├── Dockerfile
│   ├── .env.example
│   └── package.json
│
├── docs/
│   ├── screenshots/
│   │   ├── desktop/
│   │   ├── mobile/
│   │   ├── admin/
│   │   └── customer/
│   ├── ARCHITECTURE.md
│   ├── API-DOCUMENTATION.md
│   ├── DATABASE-SCHEMA.md
│   └── DEPLOYMENT.md
│
├── docker-compose.yml
├── package.json
├── START-DIORA.bat
├── STOP-DIORA.bat
├── LAUNCH-DIORA.ps1
├── README-LAUNCHER.md
├── .gitignore
└── README.md
```

---

## Getting Started

### Prerequisites

Install the following:

- **Node.js** (v18+ recommended)
- **npm**
- **MongoDB Atlas** account (or local MongoDB 7+)
- **Git**
- **Docker** *(optional, for containerised deployment)*

### 1. Clone the repository

```bash
git clone https://github.com/stephen226334/Diora.git
cd Diora
```

### 2. Backend setup

```bash
cd server
npm install
```

Create `server/.env` (from `server/.env.example`):

```env
PORT=5000
MONGODB_URI=your_mongodb_atlas_connection_string
JWT_SECRET=your_secure_64_char_jwt_secret
JWT_EXPIRE=7d
CLIENT_URL=http://localhost:5173
NODE_ENV=development

# Secure Admin Seeding (used by `npm run seed` and `npm run seed:admin`)
ADMIN_NAME=DIORA Atelier Admin
ADMIN_EMAIL=admin@diora.luxury
ADMIN_PASSWORD=ChangeMe@Diora2026!

# Optional: Nodemailer SMTP (prints console previews when left empty)
EMAIL_USER=
EMAIL_PASS=
EMAIL_FROM=DIORA Atelier <atelier@diora.example.com>

# Optional: Cloudinary media hosting (falls back to local server/uploads when empty)
CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=
```

### 3. Seed the database

From the project root (or inside `server/`):

```bash
# Seed 6 categories, 70 products, coupons, sample customers, orders, reviews, and admin
npm run seed

# Or create/update only the admin account without resetting catalogue data
npm run seed:admin
```

### 4. Frontend setup

```bash
cd ../client
npm install
```

Create `client/.env` (from `client/.env.example`):

```env
VITE_API_URL=http://localhost:5000/api
```

### 5. Start the application

Start backend (Terminal 1):

```bash
cd server
npm run dev
```

Start frontend (Terminal 2):

```bash
cd client
npm run dev
```

*(You can also run `npm run dev:server` and `npm run dev:client` directly from the repository root.)*

### 6. Access the application

| Service | URL |
|---|---|
| Customer Website | http://localhost:5173 |
| Admin Login | http://localhost:5173/admin/login |
| Backend API | http://localhost:5000/api |
| API Health | http://localhost:5000/api/health |

For testing the storefront after seeding, a sample customer account is provisioned (`meera.kapoor@example.com` / `Password@123`). Sign in to the admin console using the `ADMIN_EMAIL` and `ADMIN_PASSWORD` defined in `server/.env`.

---

## One-Click Project Launcher

DIORA includes Windows launcher scripts for convenient local development (see [README-LAUNCHER.md](README-LAUNCHER.md) for full details).

| File | Purpose |
|---|---|
| `START-DIORA.bat` | Validates prerequisites, installs missing dependencies, launches Backend & Frontend windows, waits for readiness, and opens the browser |
| `STOP-DIORA.bat` | Surgically terminates only launcher-managed Backend and Frontend process trees |
| `LAUNCH-DIORA.ps1` | PowerShell orchestrator handling startup validation, port checks, health polling, logging, and PID-tree shutdown |

Simply double-click `START-DIORA.bat` to launch the application.

---

## Database

DIORA uses MongoDB Atlas (or local MongoDB) with Mongoose ODM across **12 collections**:

- `users` — Customers and administrators with hashed passwords and reset tokens
- `products` — Jewellery catalogue with SKUs, variants, inventory, and text search indexes
- `categories` — Six storefront categories with display ordering
- `carts` — Persistent per-user shopping bags and applied coupons
- `orders` — Order records with immutable item snapshots, shipping addresses, and status history
- `payments` — Simulated payment transaction ledger (`DEMO-TXN-...`)
- `wishlists` — Per-user saved product lists
- `addresses` — Multi-address book per customer with default address selection
- `customorders` — Bespoke jewellery commissions, reference images, quotations, and message threads
- `reviews` — Verified product ratings with automatic average recalculation hooks
- `coupons` — Percentage and fixed promotional codes with minimum order & usage limits
- `storesettings` — Singleton storefront configuration (shipping thresholds, 3% GST tax rate, banners, inquiries)

Database credentials must always be maintained through environment variables.

---

## Security

- Password hashing with `bcryptjs` (12 salt rounds; password excluded from default queries via `select: false`).
- JWT authentication supporting both `Authorization: Bearer` headers and `httpOnly` `diora_token` cookies.
- Role-based access control (`protect` + `authorize('admin')`) guarding all `/api/admin/*` and catalogue write routes.
- Separate admin portal (`/admin`) enforced on both frontend `ProtectedRoute` and backend middleware.
- HTTP security headers via `helmet` and strict `cors` origin allowlisting.
- Global API rate limiting (`800` req / 15 min) and stricter auth rate limiting (`50` req / 15 min).
- Recursive NoSQL injection sanitization stripping `$`, `.`, `__proto__`, `constructor`, and `prototype` keys.
- Zero-trust server-side price, coupon, shipping, 3% GST calculation, and atomic inventory decrements with rollback safety.
- Validated image uploads via Multer (JPEG/PNG/WEBP MIME whitelist, 5 MB file limit).

Never commit `.env` files or private credentials.

---

## Documentation

Additional technical documentation:

- [Architecture](docs/ARCHITECTURE.md)
- [API Documentation](docs/API-DOCUMENTATION.md)
- [Database Schema](docs/DATABASE-SCHEMA.md)
- [Deployment Guide](docs/DEPLOYMENT.md)

---

## Future Enhancements

- Live payment gateway integration (Razorpay / Stripe).
- Production transactional email notifications via configured SMTP / Resend.
- Real-time shipping carrier API & webhook tracking integration.
- Advanced inventory forecasting and cohort analytics.
- Customer photo & video reviews for handcrafted pieces.
- Loyalty points and referral rewards programme.
- Social media shopping and Instagram catalogue sync.
- Multi-milestone deposit workflow for high-value bespoke commissions.

---

## Repository

GitHub: https://github.com/stephen226334/Diora

---

<p align="center">
  <strong>DIORA</strong><br/>
  Crafted with creativity. Designed with elegance.
  <br/><br/>
  Bengaluru, Karnataka, India
</p>

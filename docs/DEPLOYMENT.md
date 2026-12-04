# DIORA — Deployment & Operations Guide

This guide covers configuring, running, and deploying **DIORA** across local development, Windows one-click launch, Docker Compose, and cloud production environments.

---

## 1. Environment Variables Reference

Never commit `.env` files to source control (already ignored in `.gitignore`).

### Backend (`server/.env`)

| Variable | Required | Example / Default | Purpose |
|---|---|---|---|
| `PORT` | No | `5000` | Express HTTP port |
| `MONGODB_URI` | **Yes** | `mongodb+srv://<user>:<pass>@<cluster>.mongodb.net/diora?retryWrites=true&w=majority` | MongoDB Atlas SRV or local MongoDB URI |
| `JWT_SECRET` | **Yes** | *(64-char random hex string)* | Signing key for JWT auth tokens |
| `JWT_EXPIRE` | No | `7d` | Token lifetime |
| `CLIENT_URL` | **Yes (Prod)** | `http://localhost:5173` or `https://diora.yourdomain.com` | Allowed CORS origin & password-reset base URL |
| `NODE_ENV` | No | `development` / `production` | Enables secure cross-site cookies and hides error stacks in production |
| `ADMIN_NAME` | For seeding | `DIORA Atelier Admin` | Admin display name for `seed` / `seed:admin` |
| `ADMIN_EMAIL` | For seeding | `admin@diora.luxury` | Admin login email |
| `ADMIN_PASSWORD` | For seeding | *(strong unique password)* | Admin password (hashed with bcrypt on seed) |
| `EMAIL_SERVICE` | No | `gmail` | Nodemailer transport service |
| `EMAIL_USER` | No | `atelier@yourdomain.com` | SMTP username (leave blank for console preview fallback) |
| `EMAIL_PASS` | No | *(SMTP app password)* | SMTP password |
| `EMAIL_FROM` | No | `DIORA Atelier <atelier@diora.luxury>` | Outgoing email sender header |
| `CLOUDINARY_CLOUD_NAME` | No | — | Enables cloud image hosting instead of local `/uploads` |
| `CLOUDINARY_API_KEY` | No | — | Cloudinary API key |
| `CLOUDINARY_API_SECRET` | No | — | Cloudinary API secret |

### Frontend (`client/.env`)

| Variable | Required | Example / Default | Purpose |
|---|---|---|---|
| `VITE_API_URL` | **Yes** | `http://localhost:5000/api` (dev) or `/api` (Nginx proxy) or `https://api.yourdomain.com/api` | Base URL baked into Axios client at build time |

---

## 2. Local Development

### Option A: One-Click Windows Launcher

Double-click `START-DIORA.bat` to validate Node.js, dependencies, and MongoDB readiness, launch titled Backend & Frontend windows, wait for health readiness, and open `http://localhost:5173`. Double-click `STOP-DIORA.bat` to stop launcher-managed processes safely.

PowerShell CLI flags (see [README-LAUNCHER.md](../README-LAUNCHER.md)):
```powershell
powershell -ExecutionPolicy Bypass -File .\LAUNCH-DIORA.ps1 -Action Start -NoBrowser
powershell -ExecutionPolicy Bypass -File .\LAUNCH-DIORA.ps1 -Action Status
powershell -ExecutionPolicy Bypass -File .\LAUNCH-DIORA.ps1 -Action Stop
```

### Option B: Manual Terminal Startup

```bash
# 1. Install all dependencies
npm run install:all

# 2. Create server/.env and client/.env from their .env.example templates

# 3. Seed MongoDB (6 categories, 70 products, demo data & admin)
npm run seed

# 4. Run Backend (Terminal 1) and Frontend (Terminal 2)
npm run dev:server
npm run dev:client
```

---

## 3. Docker & Docker Compose Deployment

DIORA includes production-ready multi-stage Dockerfiles (`server/Dockerfile`, `client/Dockerfile`), an Nginx reverse proxy (`client/nginx.conf`), and `docker-compose.yml`.

### Architecture Inside Docker

- **`client` (`nginx:alpine`, port `8080 -> 80`):** Serves compiled React assets (`client/dist`), proxies `/api/*` and `/uploads/*` internally to `http://server:5000`, and handles SPA routing via `try_files $uri $uri/ /index.html`.
- **`server` (`node:22-alpine`, port `5000`):** Runs `node server.js` with production-only dependencies (`npm ci --omit=dev`) and mounts `./server/uploads:/app/uploads`.
- **`mongo` (`mongo:7`, port `27017`):** Persists database files in named volume `diora_mongo_data`.

### Running with Docker Compose

1. Configure `server/.env` (set a strong `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and optionally your MongoDB Atlas `MONGODB_URI`).
2. Build and start containers:
   ```bash
   docker compose up --build -d
   ```
3. Seed the database inside the running server container (first deployment only):
   ```bash
   # Full demo catalogue + admin
   docker compose exec server npm run seed

   # Or admin account only (recommended for clean production databases)
   docker compose exec server npm run seed:admin
   ```
4. Verify services:
   - Storefront: `http://localhost:8080`
   - Admin Login: `http://localhost:8080/admin/login`
   - Health Check: `http://localhost:8080/api/health`

To use **MongoDB Atlas** instead of the bundled `mongo` container, set `MONGODB_URI` in `server/.env` and start only `server` and `client`:
```bash
docker compose up --build -d server client
```

---

## 4. Cloud Production Deployment (Vercel + MongoDB Atlas)

### 4.1 Database (MongoDB Atlas)

1. Create a MongoDB Atlas cluster in the Mumbai (`ap-south-1`) region for low latency in India.
2. Create a dedicated database user with `readWrite` privileges on the `diora` database.
3. Configure **Network Access** in Atlas to allow Vercel serverless egress (`0.0.0.0/0`, protected by strong database credentials & TLS).
4. Copy the `mongodb+srv://...` connection string into `MONGODB_URI` (include `/diora` before the `?` query string).

### 4.2 Backend Project on Vercel (`server/`)

The backend includes a serverless entry point ([server/api/index.js](../server/api/index.js)) and routing configuration ([server/vercel.json](../server/vercel.json)) with cached MongoDB connections and memory-based Multer uploads for read-only serverless filesystems.

- **Root Directory:** `server`
- **Framework Preset:** `Other` (or `Express`)
- **Build Command:** *(leave empty)*
- **Output Directory:** *(leave empty)*
- **Install Command:** `npm install`
- **Environment Variables:**
  - `NODE_ENV=production`
  - `MONGODB_URI=mongodb+srv://<user>:<pass>@<cluster>.mongodb.net/diora?retryWrites=true&w=majority`
  - `JWT_SECRET=<64-char-random-hex-secret>`
  - `JWT_EXPIRE=7d`
  - `CLIENT_URL=https://<your-frontend>.vercel.app` *(comma-separated for multiple domains; no trailing slash)*
  - `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` *(required for direct image uploads on serverless)*
  - Optional SMTP: `EMAIL_SERVICE`, `EMAIL_USER`, `EMAIL_PASS`, `EMAIL_FROM`
- **Verify:** Visit `https://<your-backend>.vercel.app/api/health` and confirm HTTP `200` with `"connected": true`.

### 4.3 Frontend Project on Vercel (`client/`)

The frontend includes SPA rewrite configuration ([client/vercel.json](../client/vercel.json)) so browser refreshes on deep routes (`/shop`, `/product/:id`, `/account`, `/admin`) resolve cleanly to `/index.html`.

- **Root Directory:** `client`
- **Framework Preset:** `Vite`
- **Build Command:** `npm run build`
- **Output Directory:** `dist`
- **Environment Variables:**
  - `VITE_API_URL=https://<your-backend>.vercel.app` *(the API client normalizes trailing slashes and appends `/api` automatically)*
- **Important:** After setting or changing `VITE_API_URL` in Vercel, trigger a **Redeploy** so Vite bakes the production URL into the compiled bundle.

### 4.4 Alternative Non-Serverless Backend Hosts (Render / Railway / VPS)

- **Root Directory:** `server`, **Build:** `npm ci --omit=dev`, **Start:** `npm start` (`node server.js`), **Health Check:** `/api/health`.
- Configure the same environment variables (`NODE_ENV=production`, `MONGODB_URI`, `JWT_SECRET`, `CLIENT_URL`, Cloudinary, optional SMTP).
- Run `npm run seed` (demo catalogue + admin) or `npm run seed:admin` (admin only) once against your production `MONGODB_URI` to provision the database.

---

## 5. Production Verification Checklist

- [ ] `GET /api/health` returns HTTP `200` with `"connected": true` and `"environment": "production"`.
- [ ] HTTPS is enforced on both frontend and backend origins.
- [ ] `JWT_SECRET` is a unique 64+ character cryptographically random secret.
- [ ] Default seed admin password has been replaced with a strong production credential.
- [ ] `CLIENT_URL` matches the live storefront origin and CORS blocks unauthorized origins.
- [ ] Cloudinary credentials are configured if backend storage is ephemeral.
- [ ] Customer registration, login, cart sync, demo checkout, custom request image upload, and `/admin` dashboard KPIs all succeed end-to-end.
- [ ] No `.env` files, API keys, or local logs exist in the Git repository.

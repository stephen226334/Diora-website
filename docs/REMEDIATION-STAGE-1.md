# DIORA — Remediation Stage 1: Infrastructure Recovery & Security Foundation

**Project:** DIORA – Handmade Jewellery & Accessories E-Commerce Platform  
**Repository:** `https://github.com/stephen226334/Diora-website` (Branch: `main`)  
**Reference Audit:** [PRODUCTION-READINESS-AUDIT.md](file:///c:/Steve%20Projects/Diora%20Website/docs/PRODUCTION-READINESS-AUDIT.md)  
**Date:** 2026-12-06  
**Status:** **All Locally Testable Stage 1 Requirements Complete (`PASS`) — Cloud Deployment Intentionally Deferred Until Post-Stage 7**  
**Deployment Policy:** All previous Vercel projects/deployments were **intentionally deleted** and all previous URLs are obsolete. No cloud deployment will be performed during Remediation Stages 1–7; deployment-ready configuration is maintained cleanly for a **fresh deployment from scratch** after all 7 stages pass with explicit approval.  
**Commit / Deploy Status:** **Not committed, not pushed, not deployed** (per Stage 1 approval rules). Zero production database data was modified.

---

## 1. Executive Summary

Stage 1 resolved the foundational infrastructure, container security, secret-isolation, reverse-proxy, and database-resilience issues identified in the production readiness audit while preserving 100% of existing customer and admin functionality:

- **Vercel Deployment Configuration (Task 1):** Eliminated the hardcoded dead backend proxy (`https://diora-website-lvyq.vercel.app`) from `client/vercel.json`, standardized unified (`vercel.json`) vs. split (`client/vercel.json` + `server/vercel.json`) manifests, added production HTTP security headers (CSP, HSTS, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`) and immutable `/assets/` cache headers, and guarded `client/src/services/api.js` against leaking loopback (`localhost`/`127.0.0.1`) API requests on non-local production hosts.
- **MongoDB Atlas Root-Cause Diagnosis & Resilience (Task 2):** Executed a safe, secret-free DNS/TCP/TLS diagnostic against the Atlas cluster in `server/.env` and proved the exact root cause of `MongooseServerSelectionError`: DNS (`IPv4`) and TCP port `27017` connect in **`49ms`**, after which all 3 Atlas nodes terminate TLS with **`SSL alert number 80` (`tlsv1 alert internal error`)** — the signature of an unwhitelisted source IP in MongoDB Atlas Network Access (or a paused cluster). Also identified that `MONGODB_URI` omits an explicit database name (defaulting to `test`). Hardened `server/config/db.js` with secret-free URI validation, missing DB-name warnings + `MONGODB_DB_NAME` override, nested TLS alert 80 classification, bounded retry/backoff, serverless pool sizing (`5`), IPv4 enforcement, production `autoIndex: false`, and clean graceful disconnect.
- **Secret Protection & Docker Build Context Hardening (Task 3):** Created root `.dockerignore`, `server/.dockerignore`, and `client/.dockerignore` excluding `.env*`, `node_modules`, `uploads`, `logs`, `dist`, and `.git`, and replaced wildcard `COPY . .` in both Dockerfiles with explicit allowlisted runtime source `COPY` directives so secrets can never enter Docker image layers.
- **Docker & Package Cleanup (Task 4):** Removed the invalid self-referencing `"diora-jewellery-platform": "file:.."` dependency from `server/package.json` and cleaned the extraneous `".."` entry from `server/package-lock.json` (verified via standalone isolated `npm ci --omit=dev` -> `0 vulnerabilities`, exit `0`). Hardened `server/Dockerfile` (`USER node` + Node `fetch` `HEALTHCHECK`), `client/Dockerfile` (`nginxinc/nginx-unprivileged:1.27-alpine`, `USER nginx`, port `8080`, `/healthz` `HEALTHCHECK`), and `docker-compose.yml` (removed deprecated `version: '3.9'`, enabled MongoDB root auth, loopback-only host port bindings, and `service_healthy` startup ordering).
- **Nginx Reverse Proxy Hardening (Task 5):** Updated `client/nginx.conf` to fix the `1m` default upload cap (`client_max_body_size 32m;` supporting up to 6 × 5 MB product image uploads + multipart overhead), forward `X-Forwarded-Proto $scheme`, enable gzip compression, configure immutable `/assets/` caching and `no-store` on `/index.html`, expose `/healthz`, preserve SPA fallback, and emit production security headers across all frontend location blocks.
- **Environment Configuration & Startup Validation (Task 6):** Added secret-free `validateRuntimeEnvironment()` in `server/config/env.js`, wired it alongside `SIGTERM`/`SIGINT` graceful shutdown in `server/server.js`, and thoroughly documented all backend and frontend variables in `server/.env.example` and `client/.env.example` without any real credentials.

---

## 2. Complete List of Created & Modified Files

### Newly Created Files (4)
1. [`.dockerignore`](file:///c:/Steve%20Projects/Diora%20Website/.dockerignore) — Root Docker context exclusions.
2. [`server/.dockerignore`](file:///c:/Steve%20Projects/Diora%20Website/server/.dockerignore) — Server Docker context exclusions preventing `.env`, `node_modules`, `uploads`, and `logs` leakage.
3. [`client/.dockerignore`](file:///c:/Steve%20Projects/Diora%20Website/client/.dockerignore) — Client Docker context exclusions preventing `.env`, `node_modules`, and `dist` leakage.
4. [`docs/REMEDIATION-STAGE-1.md`](file:///c:/Steve%20Projects/Diora%20Website/docs/REMEDIATION-STAGE-1.md) — This Stage 1 remediation report.

### Modified Files (16)
1. [`vercel.json`](file:///c:/Steve%20Projects/Diora%20Website/vercel.json) — Added production security headers and immutable `/assets/` caching for unified root deployment.
2. [`client/vercel.json`](file:///c:/Steve%20Projects/Diora%20Website/client/vercel.json) — Removed hardcoded dead `https://diora-website-lvyq.vercel.app` proxy rewrites; kept clean SPA fallback + production security & asset cache headers.
3. [`server/vercel.json`](file:///c:/Steve%20Projects/Diora%20Website/server/vercel.json) — Preserved `/api/index` serverless rewrite and added `X-Content-Type-Options: nosniff` + `Cache-Control: no-store` on `/api/*`.
4. [`client/src/services/api.js`](file:///c:/Steve%20Projects/Diora%20Website/client/src/services/api.js) — Added production guard preventing loopback `VITE_API_URL` (`localhost`/`127.0.0.1`) from being called on non-local production hosts, with clean fallback to `/api`.
5. [`server/config/db.js`](file:///c:/Steve%20Projects/Diora%20Website/server/config/db.js) — Added `parseAndValidateMongoUri()`, `disconnectDB()`, nested Atlas TLS alert 80 error classification, bounded retry/backoff, serverless `maxPoolSize: 5`, IPv4 `family: 4`, and production `autoIndex: false`.
6. [`server/config/env.js`](file:///c:/Steve%20Projects/Diora%20Website/server/config/env.js) — Added secret-free `validateRuntimeEnvironment()` and prioritized explicit `CLIENT_URL`/`FRONTEND_URL` in `getPrimaryClientUrl()`.
7. [`server/server.js`](file:///c:/Steve%20Projects/Diora%20Website/server/server.js) — Wired startup environment validation and graceful `SIGTERM`/`SIGINT` HTTP + MongoDB shutdown.
8. [`server/.env.example`](file:///c:/Steve%20Projects/Diora%20Website/server/.env.example) — Documented all backend, database, Cloudinary, SMTP, admin seeding, and Docker Compose variables with safe placeholders only.
9. [`client/.env.example`](file:///c:/Steve%20Projects/Diora%20Website/client/.env.example) — Documented `VITE_API_URL` across local dev, unified Vercel/Docker (`/api`), and split Vercel deployments.
10. [`server/package.json`](file:///c:/Steve%20Projects/Diora%20Website/server/package.json) — Removed invalid `"diora-jewellery-platform": "file:.."` dependency.
11. [`server/package-lock.json`](file:///c:/Steve%20Projects/Diora%20Website/server/package-lock.json) — Removed stale `"diora-jewellery-platform"` and extraneous `".."` parent lockfile entry.
12. [`server/Dockerfile`](file:///c:/Steve%20Projects/Diora%20Website/server/Dockerfile) — Explicit runtime source `COPY` allowlisting, `NODE_ENV=production`, non-root `USER node`, owned upload dirs, and `/api/health` `HEALTHCHECK`.
13. [`client/Dockerfile`](file:///c:/Steve%20Projects/Diora%20Website/client/Dockerfile) — Explicit builder input `COPY`, unprivileged runtime `nginxinc/nginx-unprivileged:1.27-alpine`, `USER nginx`, port `8080`, and `/healthz` `HEALTHCHECK`.
14. [`docker-compose.yml`](file:///c:/Steve%20Projects/Diora%20Website/docker-compose.yml) — Removed deprecated `version: '3.9'`, enabled MongoDB root credentials, bound `mongo`/`server` ports to `127.0.0.1`, mapped `client` `8080:8080`, and added `healthcheck` + `condition: service_healthy`.
15. [`client/nginx.conf`](file:///c:/Steve%20Projects/Diora%20Website/client/nginx.conf) — Switched to unprivileged port `8080`, raised `client_max_body_size` from default `1m` to `32m`, added `X-Forwarded-Proto`, gzip, `/healthz`, caching, SPA fallback, and security headers.
16. [`docs/PRODUCTION-READINESS-AUDIT.md`](file:///c:/Steve%20Projects/Diora%20Website/docs/PRODUCTION-READINESS-AUDIT.md) — Recorded Stage 1 remediation results and updated affected finding statuses honestly.

---

## 3. Before / After Configuration Explanations

### Task 1 — Vercel Deployment & Client API Configuration
- **Before:**
  - `client/vercel.json` hardcoded proxy rewrites to `https://diora-website-lvyq.vercel.app/api/:path*` and `/uploads/:path*`, which returned `404 DEPLOYMENT_NOT_FOUND`.
  - Neither root `vercel.json` nor `client/vercel.json` emitted `Content-Security-Policy`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, or immutable `/assets/` cache headers.
  - `client/src/services/api.js` normalized `VITE_API_URL`, but if a production bundle accidentally had `VITE_API_URL=http://localhost:5000/api` set during build, browsers on a live domain would still attempt requests to `localhost:5000`.
- **After:**
  - **Unified single-project deployment (Recommended, Root Directory: `.`):** Root `vercel.json` builds `client/dist`, routes `/api` and `/api/(.*)` to `/api/index` (`api/index.js`), SPA-rewrites non-API routes to `/index.html`, and applies full security + asset cache headers. Leave `VITE_API_URL` unset (or `/api`) for same-origin cookies/requests.
  - **Split frontend/backend deployment (Frontend Root: `client`, Backend Root: `server`):** `client/vercel.json` contains **zero** hardcoded proxy URLs — only SPA fallback + security headers. Frontend talks to backend via `VITE_API_URL=https://<live-backend>.vercel.app`. `server/vercel.json` routes `/(.*)` -> `/api/index` with `no-store`.
  - `client/src/services/api.js` detects and ignores loopback `VITE_API_URL` values whenever `import.meta.env.PROD` is true on a non-local hostname, falling back safely to `/api`.

### Task 2 — MongoDB Atlas Connection & Root-Cause Diagnosis
- **Diagnosis (Secret-Free):**
  - Parsed `MONGODB_URI` structure in `server/.env`: standard 3-host `mongodb://` Atlas replica-set URI (`ssl=true`, `authSource=admin`, `replicaSet` present, valid non-empty credentials with no unencoded special characters), **missing an explicit database name** (causing Mongoose to default to `test`).
  - Live network probe: `DNS_A_LOOKUP: OK (IPv4)` -> `TCP_CONNECT: OK (port 27017, 49ms)` -> `MongooseServerSelectionError (ReplicaSetNoPrimary)` with all 3 nodes returning `MongoNetworkError: tlsv1 alert internal error (SSL alert number 80)`.
  - **Root cause:** MongoDB Atlas terminates the TLS handshake with alert `80` when the connecting client's IP is not in the Atlas project's **Network Access (IP Access List)** (or when an M0/Flex cluster is paused).
- **Before (`server/config/db.js`):**
  - Single immediate connection attempt (no retry/backoff), `maxPoolSize: 10` even in serverless lambdas, `autoIndex: true` in production, no explicit database-name warning or `MONGODB_DB_NAME` override, and `classifyMongoError` did not inspect nested `err.reason.servers` TLS errors.
- **After (`server/config/db.js`):**
  - Added `parseAndValidateMongoUri()` (validates scheme/host without leaking secrets, warns once if an Atlas URI omits a DB path, supports `MONGODB_DB_NAME` override).
  - Enhanced `classifyMongoError()` to inspect nested `err.reason.servers` errors (`tlsv1 alert internal error` / `SSL alert number 80` -> `MONGO_NETWORK_OR_IP_BLOCKED`).
  - Added bounded exponential retry/backoff (`2` attempts on serverless, `3` on persistent server; fails immediately on non-retryable config/auth errors).
  - Configured `autoIndex: !isProductionEnv()`, `maxPoolSize: isServerlessEnv() ? 5 : 10`, `minPoolSize: 0`, `family: 4`, and `disconnectDB()`.

### Task 3 — Secret Protection & Credential Rotation Assessment
- **Before:**
  - Zero `.dockerignore` files existed anywhere in the repo.
  - `server/Dockerfile` executed `COPY . .` (line 8), which would copy local `server/.env` (containing `MONGODB_URI`, `JWT_SECRET`, `ADMIN_PASSWORD`), `server/node_modules/`, and `server/uploads/` straight into the Docker image layer.
- **After:**
  - Added `.dockerignore`, `server/.dockerignore`, and `client/.dockerignore` explicitly excluding `.env`, `.env.*` (allowing `!.env.example`), `node_modules`, `uploads`, `logs`, `dist`, `.git`, and private keys.
  - Replaced `COPY . .` in both Dockerfiles with explicit allowlisted runtime source copies (`app.js`, `server.js`, `api/`, `config/`, `controllers/`, `middleware/`, `models/`, `routes/`, `seeders/`, `services/`, `utils/` on server; `index.html`, configs, `public/`, `src/` on client).
- **Existing Image Exposure & Credential Rotation Guidance:**
  - Because Docker Desktop's engine daemon is currently stopped on this workstation (`docker info` failed to connect to `npipe:////./pipe/dockerDesktopLinuxEngine`), existing local Docker images could **not** be inspected.
  - **Recommendation:** As soon as Docker Desktop is started (or on any CI/dev host that previously ran `docker build` / `docker compose up --build`), inspect and delete any pre-Stage-1 `diora-server` / `diora-client` images (`docker rmi`). **If any pre-Stage-1 image was ever built while `server/.env` existed on disk — especially if pushed to a container registry — immediately rotate your MongoDB Atlas database user password, `JWT_SECRET`, and `ADMIN_PASSWORD`.**

### Task 4 — Docker & `server/package.json`
- **Before:**
  - `server/package.json` listed `"diora-jewellery-platform": "file:.."` (and `server/package-lock.json` contained an extraneous `".."` parent entry), breaking isolated container `npm ci` builds.
  - `server/Dockerfile` ran as `root` with no `HEALTHCHECK`; `client/Dockerfile` used root `nginx:alpine` on port `80` with no `HEALTHCHECK`.
  - `docker-compose.yml` used deprecated `version: '3.9'`, ran `mongo:7` without authentication on `0.0.0.0:27017`, and used plain `depends_on` without health checks.
- **After:**
  - Removed `"diora-jewellery-platform": "file:.."` from `server/package.json` and `".."` from `server/package-lock.json`.
  - `server/Dockerfile`: `NODE_ENV=production`, `npm ci --omit=dev`, explicit `COPY --chown=node:node`, `USER node`, Node `fetch` `HEALTHCHECK` against `/api/health`.
  - `client/Dockerfile`: multi-stage builder + `nginxinc/nginx-unprivileged:1.27-alpine`, `USER nginx`, port `8080`, `wget` `HEALTHCHECK` against `/healthz`.
  - `docker-compose.yml`: Compose v2 schema without `version:`, authenticated `mongo:7` bound to `127.0.0.1:27017`, `server` bound to `127.0.0.1:5000`, `client` mapped `8080:8080`, and `healthcheck` + `condition: service_healthy` across all 3 services.

### Task 5 — Nginx (`client/nginx.conf`)
- **Before:**
  - Listened on privileged port `80`, left `client_max_body_size` at Nginx default **`1m`** (causing HTTP `413 Request Entity Too Large` on DIORA's 5 MB product/custom-design image uploads), omitted `X-Forwarded-Proto $scheme`, gzip, `/assets/` caching, `/healthz`, and all security headers.
- **After:**
  - Listens on unprivileged port `8080`, disables `server_tokens`, sets **`client_max_body_size 32m;`** (supports up to 6 × 5 MB uploads + multipart overhead), enables gzip, forwards `X-Forwarded-Proto $scheme` + 60s upload timeouts + `proxy_request_buffering off` on `/api/`, proxies `/uploads/` with `nosniff`, caches `/assets/` immutably for 1 year, disables caching on `/index.html`, exposes `/healthz`, preserves React Router SPA fallback `try_files $uri $uri/ /index.html;`, and repeats security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `Content-Security-Policy`) cleanly across frontend `location` blocks.

### Task 6 — Environment Configuration
- **Before:**
  - `server/config/env.js` did not validate missing/placeholder production secrets or warn on missing `CLIENT_URL`/Cloudinary/SMTP; `getPrimaryClientUrl()` could pick `VERCEL_PROJECT_PRODUCTION_URL` before checking explicit origins cleanly.
  - `server/.env.example` omitted `MONGODB_DB_NAME`, `MONGO_CONNECT_RETRIES`, and Docker Mongo auth variables; `client/.env.example` did not clearly explain unified `/api` vs. split Vercel `VITE_API_URL`.
- **After:**
  - Added secret-free `validateRuntimeEnvironment()` invoked in `server/server.js` alongside graceful `SIGTERM`/`SIGINT` shutdown.
  - Updated `server/.env.example` and `client/.env.example` with complete, clearly grouped documentation and zero real credentials.

---

## 4. Validation & Regression Test Results (Task 7)

| Validation Check | Command / Harness | Result | Details |
|---|---|---|---|
| **Frontend production build** | `npm --prefix client run build` | **`PASS`** | Built cleanly in **`6.19s`** (`2462` modules, `0` errors). |
| **Isolated server `npm ci` (Docker simulation)** | Standalone temp dir with only `server/package.json` + `server/package-lock.json` -> `npm ci --omit=dev && npm audit --omit=dev` | **`PASS`** | Added `135` packages in `3s`, **`0 vulnerabilities`**, exit `0`. |
| **JSON & dead-URL config check** | `validate_stage1.mjs` across all 6 JSON manifests (`vercel.json`, `client/vercel.json`, `server/vercel.json`, 3 × `package.json`) | **`PASS`** (`6/6`) | All valid JSON; zero `diora-website-lvyq` references remain. |
| **Nginx config & directive validation** | `validate_stage1.mjs` | **`PASS`** | Balanced braces, `listen 8080`, `client_max_body_size 32m`, `X-Forwarded-Proto $scheme`, SPA `try_files`, CSP/security headers, `/healthz`. |
| **`.dockerignore` verification** | `validate_stage1.mjs` (`.dockerignore`, `server/.dockerignore`, `client/.dockerignore`) | **`PASS`** (`3/3`) | All exclude `.env`, `node_modules`, `logs`, `uploads`. |
| **MongoDB URI parser, Atlas TLS 80 & env validator tests** | `validate_stage1.mjs` | **`PASS`** (`5/5`) | `MONGO_URI_MISSING`, `MONGO_URI_INVALID_FORMAT`, quoted SRV parsing, Atlas TLS alert 80 -> `MONGO_NETWORK_OR_IP_BLOCKED`, prod env validator (`errors=1, warnings=3`). |
| **Backend real `server.js` startup & `/api/health`** | `validate_stage1.mjs` (spawned `node server.js` against disposable local MongoDB `diora_stage1_boot_tmp`, dropped after) | **`PASS`** | Booted in `1365ms`, `GET /api/health` -> **`200`** (`dbConnected: true`, `runtime: "server"`), `GET /api` -> `DIORA`, clean `SIGTERM` shutdown. |
| **Docker Compose schema check** | `docker compose config -q` | **`PASS`** | Exit code **`0`** (valid Compose v2 schema). |
| **Live Docker image build & local image cache audit** | `docker info` / `docker build` | **`NOT VERIFIED`** *(External Blocker)* | Docker CLI `29.6.1` installed, but Docker Desktop daemon is stopped (`npipe:////./pipe/dockerDesktopLinuxEngine` unavailable). Not fabricated. |
| **Git secret scan** | `git ls-files` + `git diff` regex scan | **`PASS`** | Zero `.env` files tracked; zero leaked secrets, URIs, or passwords in diff. |
| **Existing E2E regression suite** | `run_full_audit_qa.mjs` against disposable local MongoDB `diora_audit_qa_tmp` | **`PASS`** *(Zero Regressions)* | Identical baseline **`24 PASS / 5 FAIL / 1 PARTIAL`** (the 5 pre-existing failures are Stage 2+ items intentionally out of scope for Stage 1); 30-request burst `30/30` in `172.9ms`. |

---

## 5. Manual Actions Required in Vercel & MongoDB Atlas

Because Stage 1 strictly prohibits deploying to production or modifying cloud accounts without explicit approval, the following manual steps are required by the operator:

### A. MongoDB Atlas Console (Required to Fix `MongooseServerSelectionError` / `503`)
1. **Verify Cluster Status:** Open MongoDB Atlas -> **Database Deployments** and confirm the cluster is **Active** (resume it if paused).
2. **Configure Network Access (Resolves `SSL alert number 80`):**
   - Go to **Security -> Network Access -> Add IP Address**.
   - Add your current developer public IP (for local dev/seeding).
   - For Vercel serverless compute (which uses dynamic egress IPs unless using Vercel Static IPs / Private Link), add `0.0.0.0/0` protected by strong SCRAM credentials + TLS, **or** configure Vercel Static IPs / AWS PrivateLink for dedicated tiers.
3. **Verify Explicit Database Path:**
   - Update your production `MONGODB_URI` to include `/diora` explicitly before `?` (e.g., `mongodb+srv://<user>:<encoded_pass>@<cluster>.mongodb.net/diora?retryWrites=true&w=majority`), OR set `MONGODB_DB_NAME=diora`.
   - *(Note: earlier seeding targeted the default `test` database because no DB name was in the URI; decide whether to keep existing data or idempotently seed `/diora` after approving connectivity.)*
4. **Rotate Credentials (If Prior Docker Image Existed):**
   - If `docker build` / `docker compose up --build` was ever executed before Stage 1, rotate the Atlas DB user password, `JWT_SECRET`, and `ADMIN_PASSWORD` in Atlas and Vercel.

### B. Fresh Vercel Deployment Plan (Deferred Until After Stage 7 Approval)
All previous Vercel projects and URLs have been **intentionally deleted** and must not be restored or reused. Do **not** deploy to Vercel during Remediation Stages 1–7. Once all 7 stages pass and you grant explicit deployment approval, create a **brand-new** Vercel project from scratch using **one** canonical topology (Option 1 is recommended to keep auth cookies same-site):

- **Option 1 — Unified Single Vercel Project (Recommended):**
  - **Root Directory:** `.` (repository root; uses root `vercel.json` and `api/index.js`)
  - **Environment Variables:**
    - `NODE_ENV=production`
    - `MONGODB_URI=<atlas_srv_uri_with_/diora>`
    - `JWT_SECRET=<unique_64_char_random_hex>`
    - `JWT_EXPIRE=7d`
    - `CLIENT_URL=https://<your-fresh-domain>`
    - `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` *(required for serverless uploads)*
    - `EMAIL_SERVICE`, `EMAIL_USER`, `EMAIL_PASS`, `EMAIL_FROM` *(required for real emails)*
    - Leave `VITE_API_URL` unset (or set `/api`).
- **Option 2 — Split Two Vercel Projects:**
  - **Backend Project:** Root Directory `server` (uses `server/vercel.json`), set the backend env vars above (`CLIENT_URL=https://<fresh-frontend-domain>`).
  - **Frontend Project:** Root Directory `client` (uses `client/vercel.json`), set `VITE_API_URL=https://<fresh-backend-domain>` and build cleanly.
- **Post-Deploy Verification (only after Stage 7 approval & fresh deploy):**
  - Confirm `GET https://<fresh-domain>/api/health` returns HTTP `200` with `"database": { "connected": true }`.
  - Confirm response headers on `/` include `Content-Security-Policy`, `Strict-Transport-Security`, `X-Frame-Options: DENY`, and `X-Content-Type-Options: nosniff`.

---

## 6. Remaining Blockers

### Stage 1 External Blockers (Non-Deployment)
1. **MongoDB Atlas Network Access (`SSL alert number 80`):** Live Atlas connection cannot succeed until IP access / cluster status is updated in the Atlas Console (needed whenever Atlas connectivity is verified).
2. **Docker Desktop Daemon Offline:** Live `docker compose build` / container startup and pre-Stage-1 local image cache inspection remain `NOT VERIFIED` locally until Docker Desktop is started (or verified in CI).
3. **Cloud Deployment Intentionally Deferred (Not a Stage 1 Failure):** Per the updated Deployment Policy, active Vercel projects are intentionally absent during Stages 1–7; a fresh deployment from scratch will be prepared only after all 7 stages pass and explicit approval is given.

### Out-of-Scope Stage 2+ Blockers (Intentionally Untouched in Stage 1)
- Live payment gateway integration (Razorpay/Stripe), payment idempotency, MongoDB ACID transactions, double-cancel stock race, cancel/rollback `availability` desync, admin cancel refund sync (`PAY-01`, `PAY-03`, `PAY-05`, `DB-02`, `DB-04`, `DB-05`, `ADM-07`).
- Auth/application security hardening: JWT revocation, CSRF protection, upload magic-byte verification, outbound email HTML escaping, unescaped `RegExp` in `productController.js`, distributed rate limiting, and `react-router-dom` upgrade (`SEC-01`..`SEC-08`, `SEC-12`).
- CI/CD, Sentry/monitoring, Atlas M10+ PITR backups, frontend route code-splitting (`React.lazy`), media migration off Pexels/Unsplash, Indian legal policy pages, GST invoicing, and documentation alignment.

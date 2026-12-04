# DIORA — One-Click Project Launcher Guide

Launch and stop the complete **DIORA** full-stack e-commerce platform (Express + MongoDB backend and React + Vite storefront) with a single double-click on Windows 10 and Windows 11.

---

## Quick Usage

| Action | File to Double-Click | What Happens |
|---|---|---|
| **Start DIORA** | `START-DIORA.bat` | Checks prerequisites, installs missing dependencies if needed, validates MongoDB configuration, launches separate titled Backend & Frontend terminals, waits for real readiness, and opens DIORA in your default browser. |
| **Stop DIORA** | `STOP-DIORA.bat` | Surgically terminates **only** the DIORA Backend and Frontend process trees started by the launcher (never kills unrelated Node.js processes) and cleans up PID tracking state. |

No manual terminal commands are needed for normal development startup or shutdown.

---

## Application URLs

Once `START-DIORA.bat` reports **DIORA APPLICATION IS RUNNING!**:

- **Customer Website:** `http://localhost:5173` *(automatically opened in your default browser)*
- **Admin Dashboard Login:** `http://localhost:5173/admin/login`
- **Backend API Base:** `http://localhost:5000`
- **Backend Health Check:** `http://localhost:5000/api/health`

> **Security Note:** Admin credentials are never hardcoded in launcher files. Sign in using the administrator account configured through `server/.env` and `npm run seed:admin`.

*(If you customize `PORT` in `server/.env` or `server.port` in `client/vite.config.js`, the launcher automatically detects and uses those ports.)*

---

## Files Included

- `START-DIORA.bat` — Main one-click Windows startup script.
- `STOP-DIORA.bat` — Safe one-click shutdown script.
- `LAUNCH-DIORA.ps1` — PowerShell 5.1/7 compatible orchestrator powering startup validation, dynamic port checks, titled server windows, real health polling, timestamped logging, and surgical PID-tree shutdown.
- `logs/` — Persistent timestamped runtime logs:
  - `logs/launcher.log` — Startup checks, dependency installs, readiness probes, and shutdown history.
  - `logs/backend.log` — Timestamped Express API & MongoDB output.
  - `logs/frontend.log` — Timestamped React + Vite development server output.

---

## Separate Server Terminal Windows

Starting DIORA opens two clearly titled windows so you can monitor live API requests and Vite hot reloads independently:

1. **`DIORA - BACKEND SERVER`** — Runs `npm run dev` inside `server/`
2. **`DIORA - FRONTEND SERVER`** — Runs `npm run dev` inside `client/`

Keep both windows open while using DIORA. If either server encounters a runtime error, the window stays open showing the error instead of closing silently, and the exact output is also written to `logs/`.

---

## Startup Validation & Safety Guarantees

Before launching servers, `LAUNCH-DIORA.ps1` automatically verifies:

1. **Node.js & npm:** Confirms both are installed and prints detected versions.
2. **Project Folders:** Verifies `server/`, `client/`, and both `package.json` files exist.
3. **Dependencies:** Automatically runs `npm install` **only** if `server/node_modules` or `client/node_modules` is missing.
4. **Database Readiness (No Secret Exposure):** Verifies `server/.env` exists and `MONGODB_URI` is configured without ever printing credentials or environment values. If MongoDB is unreachable or placeholder Atlas credentials remain, the launcher explains how to configure MongoDB Atlas and never falsely reports database connectivity.
5. **Duplicate & Port Conflict Protection:**
   - If DIORA is already running and healthy, `START-DIORA.bat` reuses the existing instance and opens the browser without spawning duplicate servers.
   - If an unrelated application occupies port `5000` or `5173`, the launcher identifies the occupying process and stops safely without terminating it.
6. **Targeted Shutdown:** `STOP-DIORA.bat` reads launcher-tracked window PIDs and start timestamps from `logs/.diora-pids.json` and stops only those exact descendant trees—never broad `taskkill /IM node.exe`.

---

## Optional CLI Usage (PowerShell)

Advanced users can also invoke `LAUNCH-DIORA.ps1` directly:

```powershell
# Start DIORA (opens browser automatically)
powershell -ExecutionPolicy Bypass -File .\LAUNCH-DIORA.ps1 -Action Start

# Start DIORA without auto-opening browser
powershell -ExecutionPolicy Bypass -File .\LAUNCH-DIORA.ps1 -Action Start -NoBrowser

# Check live status of Backend, MongoDB, and Frontend
powershell -ExecutionPolicy Bypass -File .\LAUNCH-DIORA.ps1 -Action Status

# Stop DIORA safely
powershell -ExecutionPolicy Bypass -File .\LAUNCH-DIORA.ps1 -Action Stop
```

---

## Troubleshooting

| Symptom | Cause & Fix |
|---|---|
| **`Missing server\.env` or `MONGODB_URI is empty`** | Copy `server\.env.example` to `server\.env` and add your MongoDB Atlas SRV string (or local MongoDB URI). |
| **`Local MongoDB is configured... not responding on port 27017`** | Start the local `MongoDB` Windows service (`services.msc`) or switch `MONGODB_URI` in `server\.env` to your MongoDB Atlas URI. |
| **`Port 5000 / 5173 is already in use by another process`** | Stop the conflicting app or update `PORT` in `server\.env` / `port` in `client/vite.config.js`. |
| **Backend window shows MongoDB auth error** | Inspect `logs\backend.log`, verify Atlas IP whitelist & database user credentials in `server\.env`, then re-run `START-DIORA.bat`. |

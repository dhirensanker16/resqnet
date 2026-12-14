# RESQNET — Real-Time Emergency Communication System

RESQNET is an independent, full-stack emergency communication platform built for real-time coordination between responders and devices over the **Internet (Render HTTPS/WSS + PostgreSQL)** or over a **Local Wi-Fi / Mobile Hotspot network (LAN + SQLite)** without internet access.

Every message is persisted in the configured database (PostgreSQL in production, SQLite locally) and transmitted over real authenticated WebSocket connections with explicit recipient delivery acknowledgements (`Sending` → `Sent to server` / `Pending` → `Delivered` / `Failed`).

---

## Key Features

- **Single-URL Render Production Architecture**: FastAPI serves both the API/WebSockets (`/api/*`, `/ws/*`, `/health`) and the compiled React + Vite frontend (`frontend/dist`) on one public HTTPS origin with automatic `WSS` upgrade.
- **Dual Database Support**:
  - **Production (Render)**: Reads `DATABASE_URL` (`postgres://` or `postgresql://`) via SQLAlchemy + `psycopg` (v3) so message history, users, and devices persist across restarts and deploys.
  - **Local Development**: Automatically falls back to local SQLite (`backend/resqnet.db`, WAL mode) when `DATABASE_URL` is unset.
- **Delivery Lifecycle Confirmation**: Messages only transition to `Delivered` after the recipient device receives the frame and sends a `delivery_ack`.
- **Offline Message Queue & Duplicate Protection**: Messages sent to offline devices are persisted as `pending` and automatically dispatched on WebSocket reconnect; unique client `message_id`s prevent duplicates.
- **Two Communication Modes**:
  - **Mode A — Internet Mode (Render / HTTPS + WSS)**: Devices in different locations/networks communicate through the public Render URL. *(Requires active internet connectivity.)*
  - **Mode B — Local Wi-Fi / Hotspot Mode (LAN)**: Runs on a host computer on `0.0.0.0:8000` so other laptops/phones on the same Wi-Fi router or hotspot communicate without internet. *(Requires an active physical Wi-Fi network or hotspot.)*
- **Emergency & SOS Dispatch**: One-click SOS alert, `Normal` / `Important` / `Emergency` priorities, broadcast channel, real-time alert banner + Web Audio tone, and explicit operator `Acknowledge` tracking.
- **Live Network Visualization & Monitor**: Interactive React Flow topology and Network Monitor displaying strictly real device/message telemetry.

---

## Project Structure

```text
resqnet/
  render.yaml               # Render Blueprint (Web Service + PostgreSQL database)
  .gitignore                # Excludes .env, .dev_secret, *.db, .venv, node_modules, dist
  .env.example              # Environment variable template
  run_local.bat             # Windows 10 local launcher (SQLite + LAN Wi-Fi mode)
  README.md
  backend/
    main.py                 # FastAPI app, /health, REST routes, WebSocket server, static SPA hosting
    database.py             # Dual PostgreSQL (DATABASE_URL) / SQLite engine + init_db()
    models.py               # SQLAlchemy ORM models
    auth.py                 # bcrypt hashing, JWT auth, single-use WS tickets, rate limiting
    device_manager.py       # Device registration, session tracking, LAN IPv4 discovery
    messaging.py            # Messaging, offline queue, SOS dispatch, delivery ACKs, history search
    websocket_manager.py    # Active WebSocket connection registry
    requirements.txt
    tests/
      test_resqnet_e2e.py
      test_security_and_spa.py
  frontend/
    src/
      components/           # AuthScreen, EmergencyToast, NetworkGraph, ResqnetLogo, Sidebar, TopHeader
      pages/                # DashboardPage, MessagesPage, EmergencyAlertsPage, ConnectedDevicesPage, NetworkMonitorPage, MessageHistoryPage, SettingsPage
      hooks/                # useResqnetSocket (auto-reconnecting WS + delivery ACK)
      services/             # REST API client, dynamic origin WS URL & mode helpers, formatters
      App.tsx
      main.tsx
    package.json
    package-lock.json
```

---

## Deploying to Render (Production Internet Mode)

### 1. Push Project to GitHub

Run these commands inside `resqnet/` (never commit `.env`, `backend/.dev_secret`, or `*.db`—they are excluded by `.gitignore`):

```bash
git init
git add .
git status   # Verify .env and *.db are NOT listed
git commit -m "Prepare RESQNET for Render deployment"
git branch -M main
git remote add origin https://github.com/<YOUR_USERNAME>/<YOUR_REPO>.git
git push -u origin main
```

### 2. Deploy Using Render Blueprint (`render.yaml`) — Recommended

1. Log in to [Render](https://dashboard.render.com/).
2. Click **New +** → **Blueprint**.
3. Connect and select your GitHub repository containing `render.yaml`.
4. Render detects both resources from `render.yaml`:
   - PostgreSQL database: `resqnet-db` (`databaseName: resqnet`, `plan: free`)
   - Python Web Service: `resqnet` (`healthCheckPath: /health`)
5. Click **Apply** and wait for the build + deploy to complete.

### 3. Alternative: Manual Render Dashboard Setup

If creating the service manually instead of using Blueprint:

1. **Create PostgreSQL**: **New +** → **PostgreSQL** → name `resqnet-db`, copy its **Internal Database URL**.
2. **Create Web Service**: **New +** → **Web Service** → select your GitHub repo:
   - **Runtime**: `Python 3`
   - **Build Command**:
     ```bash
     pip install --upgrade pip && pip install -r backend/requirements.txt && npm ci --prefix frontend --include=dev && npm run build --prefix frontend
     ```
   - **Start Command**:
     ```bash
     uvicorn backend.main:app --host 0.0.0.0 --port $PORT --workers 1 --proxy-headers --forwarded-allow-ips="*"
     ```
   - **Health Check Path**: `/health`
3. **Environment Variables** to configure in Render → **Environment**:
   - `PYTHON_VERSION` = `3.12.8`
   - `RESQNET_MODE` = `internet`
   - `RESQNET_HTTPS_ENABLED` = `true`
   - `RESQNET_SECRET_KEY` = *(click **Generate** or paste a 64-char hex key)*
   - `RESQNET_TRUSTED_HOSTS` = `*.onrender.com,localhost,127.0.0.1` *(add your custom domain if attached)*
   - `DATABASE_URL` = *(paste the Internal Database URL from `resqnet-db`)*

> **Note on Render Free Tier**:
> - Keep `--workers 1` in the start command so the in-memory WebSocket registry and single-use WebSocket ticket store stay consistent across all connected clients.
> - Render free Web Services spin down after inactivity (waking on the next HTTP request) and free PostgreSQL instances expire after 30 days unless upgraded. For continuous 24/7 emergency availability, use a paid Render instance & managed Postgres plan.

### 4. Two-Device Internet Messaging Test Procedure (After Render Deploy)

1. Verify `https://<your-service>.onrender.com/health` returns `{"status":"ok","service":"resqnet","mode":"internet","database":"postgresql",...}`.
2. **Device A (e.g. Laptop on Home Wi-Fi)**: Open `https://<your-service>.onrender.com`. Confirm **Communication Mode** defaults to **Internet** and **Backend Status** shows `Reachable`. Register `alpha_op` / Device `Command-Laptop`.
3. **Device B (e.g. Phone on Mobile Cellular Data — completely different network)**: Open `https://<your-service>.onrender.com`. Register `bravo_op` / Device `Field-Phone`.
4. Confirm both devices show `Connected (WS Live)` (using automatic `wss://<your-service>.onrender.com/ws/...`).
5. On **Device A**, open **Messages** → select `Field-Phone` → send a message. Verify **Device B** receives it in real time and **Device A** updates from `Sent to server` to `Delivered`.
6. On **Device B**, reply to `Command-Laptop` and verify two-way delivery on **Device A**.
7. Test **Offline Queue**: Close the browser tab on **Device B**, send a message from **Device A** (must show `Pending (recipient offline)`), reopen `https://<your-service>.onrender.com` on **Device B** and sign in with `bravo_op` + Device ID — verify the queued message delivers automatically.
8. Test **SOS Emergency**: Trigger **Send SOS** on **Device A**; verify the emergency alert toast appears on **Device B** and click **Acknowledge Alert**.

---

## Windows 10 Local Development & LAN Wi-Fi Mode

### Option 1: One-Click Launch (`run_local.bat`)

1. Ensure **Python 3.12+** is installed (with `python` in PATH) and **Node.js 18+** if rebuilding `frontend/dist`.
2. Double-click `run_local.bat` (or run `.\run_local.bat`).

`run_local.bat` automatically creates `.env` from `.env.example`, sets up `backend\.venv`, builds `frontend\dist` if needed, initializes local SQLite (`backend\resqnet.db`), prints your **Localhost URL** (`http://localhost:8000`) and **LAN Wi-Fi URL** (`http://<YOUR_LAN_IP>:8000`), and launches Uvicorn on `0.0.0.0:8000`.

### Option 2: Manual Local Setup

```bat
copy .env.example .env
cd backend
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
cd ..
backend\.venv\Scripts\python.exe -c "from backend.database import init_db; init_db()"
cd frontend
npm install
npm run build
cd ..
backend\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 0.0.0.0 --port 8000
```

For frontend hot-reload during development, run `npm run dev -- --host` inside `frontend/` (proxies `/api` and `/ws` to `127.0.0.1:8000`).

### Testing with Two Devices on Local Wi-Fi / Hotspot (No Internet Required)

1. Connect the host PC and a second laptop/phone to the **same Wi-Fi router or mobile hotspot**.
2. Start RESQNET via `run_local.bat` and note the printed **LAN Wi-Fi URL** (e.g. `http://192.168.1.42:8000`).
3. Open `http://localhost:8000` on the host PC and `http://<HOST_LAN_IP>:8000` on the second device.
4. Register two separate operator/device accounts and exchange messages and SOS alerts.

### Windows Firewall Troubleshooting

```powershell
New-NetFirewallRule -DisplayName "RESQNET Port 8000" -Direction Inbound -Protocol TCP -LocalPort 8000 -Action Allow
```
Also ensure the Wi-Fi network profile is set to **Private** (not Public) and router **AP/Client Isolation** is disabled.

---

## Automated Verification

```bat
backend\.venv\Scripts\pytest.exe backend\tests -v
```

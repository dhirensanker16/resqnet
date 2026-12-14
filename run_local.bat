@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"

echo ========================================================
echo   RESQNET - Real-Time Emergency Communication System
echo ========================================================
echo.

REM 1. Ensure .env exists
if not exist ".env" (
    echo [1/5] Creating .env from .env.example...
    copy /Y ".env.example" ".env" >nul
)

REM 2. Locate Python (prefer backend\.venv, fallback to system python)
set "PY_EXE=backend\.venv\Scripts\python.exe"
if not exist "%PY_EXE%" (
    where python >nul 2>nul
    if errorlevel 1 (
        echo [ERROR] Python 3.12+ was not found in PATH.
        echo Please install Python 3.12+ from https://www.python.org/downloads/
        pause
        exit /b 1
    )
    echo [2/5] Creating Python virtual environment in backend\.venv...
    python -m venv "backend\.venv"
    if errorlevel 1 (
        echo [ERROR] Failed to create virtual environment.
        pause
        exit /b 1
    )
    echo [2/5] Installing backend dependencies...
    "%PY_EXE%" -m pip install --upgrade pip >nul
    "%PY_EXE%" -m pip install -r "backend\requirements.txt"
    if errorlevel 1 (
        echo [ERROR] Failed to install backend requirements.
        pause
        exit /b 1
    )
) else (
    echo [2/5] Using existing backend\.venv Python environment.
)

REM 3. Locate Node.js (check PATH first, then fnm installations)
where npm.cmd >nul 2>nul
if errorlevel 1 (
    for /d %%D in ("%APPDATA%\fnm\node-versions\*") do (
        if exist "%%D\installation\npm.cmd" (
            set "PATH=%%D\installation;%PATH%"
        )
    )
)

where npm.cmd >nul 2>nul
if errorlevel 1 (
    echo [WARN] Node.js / npm not found in PATH.
    if not exist "frontend\dist\index.html" (
        echo [ERROR] frontend\dist is missing and Node.js is required to build it.
        echo Install Node.js LTS from https://nodejs.org/ and re-run run_local.bat.
        pause
        exit /b 1
    )
    echo [3/5] Using pre-built frontend\dist.
) else (
    if not exist "frontend\node_modules" (
        echo [3/5] Installing frontend dependencies...
        pushd frontend
        call npm.cmd install
        if errorlevel 1 (
            popd
            echo [ERROR] npm install failed.
            pause
            exit /b 1
        )
        popd
    )
    if not exist "frontend\dist\index.html" (
        echo [3/5] Building frontend production bundle...
        pushd frontend
        call npm.cmd run build
        if errorlevel 1 (
            popd
            echo [ERROR] Frontend build failed.
            pause
            exit /b 1
        )
        popd
    ) else (
        echo [3/5] Frontend bundle ready in frontend\dist.
    )
)

REM 4. Initialize SQLite database and print host LAN IP addresses
echo [4/5] Initializing SQLite database and detecting network interfaces...
"%PY_EXE%" -c "from backend.database import init_db; from backend.device_manager import get_lan_ipv4_addresses; init_db(); ips = get_lan_ipv4_addresses(); print('Localhost URL : http://localhost:8000'); [print(f'LAN Wi-Fi URL : http://{ip}:8000') for ip in ips]; print('Tip: Open the LAN Wi-Fi URL on other devices connected to the same Wi-Fi/hotspot.') if ips else print('No non-loopback LAN IPv4 detected. Connect to Wi-Fi or a hotspot for LAN access.')"

echo.
echo [5/5] Starting RESQNET Backend + Web UI on 0.0.0.0:8000...
echo Press Ctrl+C in this window to stop the server.
echo.

"%PY_EXE%" -m uvicorn backend.main:app --host 0.0.0.0 --port 8000
pause

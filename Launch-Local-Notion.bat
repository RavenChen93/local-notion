@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Local Notion+ (Production Local Engine)
echo Starting Local Notion+ on http://127.0.0.1:8765/ ...
docker info >nul 2>&1
if not errorlevel 1 (
    echo [Office Engine] Docker detected - ensuring ONLYOFFICE container is running...
    docker compose -f "%~dp0docker-compose.office.yml" up -d >nul 2>&1
)
start "" /b "%~dp0.venv\Scripts\python.exe" "%~dp0start.py" --host 0.0.0.0 --port 8765
timeout /t 3 /nobreak >nul
start "" "http://127.0.0.1:8765/"
echo Local Notion+ is running. Keep this window open while using the app, or press Ctrl+C to stop.
pause

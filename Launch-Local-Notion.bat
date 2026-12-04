@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Local Notion+ (Native Office 0-Shift Edition)
echo Starting Local Notion+ on http://127.0.0.1:8765/ ...
start "" /b "%~dp0.venv\Scripts\python.exe" "%~dp0start.py" --host 127.0.0.1 --port 8765
timeout /t 3 /nobreak >nul
start "" "http://127.0.0.1:8765/"
echo Local Notion+ is running. Keep this window open while using the app, or press Ctrl+C to stop.
pause

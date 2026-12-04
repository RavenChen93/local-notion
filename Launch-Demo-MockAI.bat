@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Local Notion+ (Offline Mock AI Demo)
echo Starting Local Notion+ in Offline Demo Mode (--mock-ai) on http://127.0.0.1:8765/ ...
start "" /b "%~dp0.venv\Scripts\python.exe" "%~dp0start.py" --mock-ai --host 127.0.0.1 --port 8765
timeout /t 3 /nobreak >nul
start "" "http://127.0.0.1:8765/"
echo Local Notion+ Demo is running. Press any key to close this launcher window.
pause

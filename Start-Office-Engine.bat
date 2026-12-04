@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================================
echo   Local Notion+  -  ONLYOFFICE 完整單一畫布編輯引擎啟動器
echo ============================================================
echo.
docker info >nul 2>&1
if errorlevel 1 (
    echo [提示] 尚未偵測到運行中的 Docker Desktop。
    echo 請先開啟 Docker Desktop，等左下角顯示綠燈後再重新執行此腳本。
    echo.
    pause
    exit /b 1
)
echo [1/2] 準備台灣常用 Windows 中文字型並啟動 ONLYOFFICE 容器（http://127.0.0.1:8082）...
if not exist ".onlyoffice-fonts" mkdir ".onlyoffice-fonts"
for %%F in (kaiu.ttf msjh.ttc msjhbd.ttc msjhl.ttc mingliu.ttc mingliub.ttc msyh.ttc msyhbd.ttc) do (
    if not exist ".onlyoffice-fonts\%%F" if exist "C:\Windows\Fonts\%%F" copy /y "C:\Windows\Fonts\%%F" ".onlyoffice-fonts\%%F" >nul
)
docker compose -f docker-compose.office.yml up -d
if errorlevel 1 (
    echo [錯誤] 容器啟動失敗，請檢查 Docker Desktop 狀態。
    pause
    exit /b 1
)
echo.
echo [2/2] 等待 ONLYOFFICE 引擎就緒（首次啟動約需 20-40 秒）...
powershell -NoProfile -Command "for ($i=0; $i -lt 45; $i++) { try { $r = Invoke-WebRequest -Uri 'http://127.0.0.1:8082/healthcheck' -UseBasicParsing -TimeoutSec 2; if ($r.Content.Trim() -eq 'true') { Write-Host '[完成] ONLYOFFICE 引擎已就緒！回到 Local Notion+ 按 F5 即可開啟完整 Word / PPT / Excel 畫布。' -ForegroundColor Green; exit 0 } } catch {}; Start-Sleep -Seconds 2 }; Write-Host '[提示] 容器仍在背景初始化中，稍待 30 秒後在 Local Notion+ 點「重新偵測引擎」即可。' -ForegroundColor Yellow"
echo.
pause

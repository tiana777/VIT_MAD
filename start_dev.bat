@echo off
setlocal EnableExtensions
chcp 65001 >nul
title TMS EXPRESS - Demarrage MODE DEVELOPPEMENT

:: 0. Elevation administrateur (necessaire pour arreter les services Windows)
net session >nul 2>&1
if errorlevel 1 (
    echo Demande des droits administrateur...
    powershell -NoProfile -Command "Start-Process -FilePath \"%~f0\" -Verb RunAs"
    exit /b
)

cd /d "%~dp0"

echo =======================================================================
echo          TMS EXPRESS - DEMARRAGE EN MODE DEVELOPPEMENT
echo =======================================================================
echo.

:: 1. Arret des services Windows de production (liberent les ports 3000 et 8000)
echo [1/4] Arret des services de production...
where nssm >nul 2>&1
if errorlevel 1 (
    echo        nssm introuvable : services non arretes.
) else (
    nssm stop TMS-Frontend >nul 2>&1
    nssm stop TMS-Backend >nul 2>&1
    echo        TMS-Frontend : arrete
    echo        TMS-Backend  : arrete
)

:: 2. Attente de liberation des ports
echo [2/4] Attente de liberation des ports 3000 et 8000...
set /a ESSAIS=0
:attente_ports
netstat -ano | findstr /R /C:":8000 .*LISTENING" /C:":3000 .*LISTENING" >nul 2>&1
if errorlevel 1 goto ports_libres
set /a ESSAIS+=1
if %ESSAIS% GEQ 15 (
    echo [ERREUR] Les ports 3000 ou 8000 sont toujours occupes. Lancez stop.bat puis reessayez.
    pause
    exit /b 1
)
ping 127.0.0.1 -n 2 >nul
goto attente_ports
:ports_libres

if not exist "backend\.venv\Scripts\python.exe" (
    echo [ERREUR] backend\.venv introuvable.
    pause
    exit /b 1
)
if not exist "frontend\node_modules" (
    echo [INFO] Installation des dependances frontend...
    pushd frontend
    call npm install
    popd
)

:: 3. Backend avec rechargement automatique
echo [3/4] Lancement du Backend (uvicorn --reload) sur le port 8000...
start "TMS DEV - Backend" /D "%~dp0" cmd /k "set PYTHONPATH=. && backend\.venv\Scripts\python.exe -m uvicorn backend.app.main:app --host 0.0.0.0 --port 8000 --reload"

:: 4. Frontend Next.js en mode dev
echo [4/4] Lancement du Frontend (next dev) sur le port 3000...
start "TMS DEV - Frontend" /D "%~dp0frontend" cmd /k "set NODE_OPTIONS=--max-old-space-size=4096 && npm run dev"

echo.
echo =======================================================================
echo   MODE DEVELOPPEMENT LANCE
echo   - Application : http://localhost:3000
echo   - API Docs    : http://localhost:8000/docs
echo.
echo   Les modifications du code sont prises en compte automatiquement.
echo   Pour revenir en production : fermez les 2 fenetres "TMS DEV",
echo   puis dans frontend : npm run build, et relancez les services :
echo     nssm start TMS-Backend
echo     nssm start TMS-Frontend
echo =======================================================================
ping 127.0.0.1 -n 8 >nul
start http://localhost:3000
pause

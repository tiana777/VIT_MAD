@echo off
setlocal EnableExtensions EnableDelayedExpansion
chcp 65001 >nul
title TMS EXPRESS - Arret MODE DEVELOPPEMENT et retour en PRODUCTION

:: 0. Elevation administrateur (necessaire pour relancer les services Windows)
net session >nul 2>&1
if errorlevel 1 (
    echo Demande des droits administrateur...
    powershell -NoProfile -Command "Start-Process -FilePath \"%~f0\" -Verb RunAs"
    exit /b
)

cd /d "%~dp0"

echo =======================================================================
echo      TMS EXPRESS - ARRET DU MODE DEV ET RETOUR EN PRODUCTION
echo =======================================================================
echo.

:: 1. Fermeture des fenetres ouvertes par start_dev.bat
echo [1/4] Arret des serveurs de developpement...
taskkill /FI "WINDOWTITLE eq TMS DEV - Backend*" /T /F >nul 2>&1
taskkill /FI "WINDOWTITLE eq TMS DEV - Frontend*" /T /F >nul 2>&1

:: Securite : tout processus encore a l'ecoute sur 3000 / 8000 (serveurs dev restants)
for /f "tokens=5" %%p in ('netstat -ano ^| findstr /R /C:":3000 .*LISTENING" /C:":8000 .*LISTENING"') do (
    if not "%%p"=="0" taskkill /PID %%p /T /F >nul 2>&1
)

:: 2. Attente de liberation des ports
echo [2/4] Attente de liberation des ports 3000 et 8000...
set /a ESSAIS=0
:attente_ports
netstat -ano | findstr /R /C:":8000 .*LISTENING" /C:":3000 .*LISTENING" >nul 2>&1
if errorlevel 1 goto ports_libres
set /a ESSAIS+=1
if %ESSAIS% GEQ 15 (
    echo [ERREUR] Les ports 3000 ou 8000 sont toujours occupes.
    pause
    exit /b 1
)
ping 127.0.0.1 -n 2 >nul
goto attente_ports
:ports_libres

:: 3. Compilation du frontend de production
echo [3/4] Compilation du frontend (npm run build)...
pushd frontend
set "NODE_OPTIONS=--max-old-space-size=4096"
call npm run build
if errorlevel 1 (
    popd
    echo.
    echo [ERREUR] La compilation Next.js a echoue : les services ne sont PAS relances.
    echo          Corrigez l'erreur puis relancez stop_dev.bat.
    pause
    exit /b 1
)
popd

:: 4. Relance des services Windows
echo [4/4] Relance des services de production...
nssm start TMS-Backend >nul 2>&1
nssm start TMS-Frontend >nul 2>&1
ping 127.0.0.1 -n 6 >nul
for /f "delims=" %%s in ('nssm status TMS-Backend') do echo        TMS-Backend  : %%s
for /f "delims=" %%s in ('nssm status TMS-Frontend') do echo        TMS-Frontend : %%s

echo.
echo =======================================================================
echo   PRODUCTION RELANCEE
echo   - Application : http://localhost:3000
echo   - API Docs    : http://localhost:8000/docs
echo =======================================================================
pause

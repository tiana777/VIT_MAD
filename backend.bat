@echo off
rem Lance UNIQUEMENT le backend (port 8000) dans cette fenetre, pour voir ses erreurs.
chcp 65001 >nul
title TMS - Backend seul
cd /d "%~dp0"
if not exist "backend\.venv\Scripts\python.exe" (
    echo [ERREUR] backend\.venv absent dans %~dp0 : lancez d'abord installer.bat
    pause
    exit /b 1
)
rem Libere le port 8000 si le service tourne (necessite les droits administrateur).
net session >nul 2>&1 && nssm stop TMS-Backend >nul 2>&1
set "PYTHONPATH=%~dp0"
echo Backend : http://localhost:8000/docs   (Ctrl+C pour arreter)
echo.
"backend\.venv\Scripts\python.exe" -m uvicorn backend.app.main:app --host 0.0.0.0 --port 8000
echo.
echo [ARRET] Le backend s'est arrete. Si une erreur est affichee ci-dessus, copiez-la.
pause

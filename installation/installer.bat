@echo off
setlocal EnableExtensions
chcp 65001 >nul
title TMS EXPRESS - Installation propre (production)

:: Se placer à la racine du projet (dossier parent de installation)
cd /d "%~dp0\.."

set "PY_CMD="
where python >nul 2>&1 && set "PY_CMD=python"
if not defined PY_CMD (
    where py >nul 2>&1 && set "PY_CMD=py -3"
)
if not defined PY_CMD (
    echo [ERREUR] Python 3.10+ introuvable. Installez-le depuis https://www.python.org/downloads/
    echo          en cochant "Add Python to PATH", puis relancez ce fichier.
    pause
    exit /b 1
)

set "PYTHONUTF8=1"
set "PYTHONIOENCODING=utf-8"

:: Mot de passe du compte d'administration systeme (SYSADMIN), cree s'il n'existe pas encore
:: dans la base. ATTENTION : a changer apres la premiere connexion. Ne pas diffuser ce fichier.
if not defined TMS_SYSADMIN_PASSWORD set "TMS_SYSADMIN_PASSWORD=GodMode"

%PY_CMD% installation\installer.py %*
if errorlevel 1 (
    echo.
    echo [ERREUR] L'installation s'est arretee. Lisez le message ci-dessus, corrigez, puis relancez.
    pause
    exit /b 1
)

echo.
pause
exit /b 0

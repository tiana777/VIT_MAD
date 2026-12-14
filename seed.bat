@echo off
setlocal EnableExtensions
chcp 65001 >nul
title TMS EXPRESS - Injection des Donnees de Test (Seed)

cd /d "%~dp0"

REM 1. Detection de l'interpreteur Python
if exist "backend\.venv\Scripts\python.exe" (
    set "PYTHON_EXE=backend\.venv\Scripts\python.exe"
    goto check_args
)

where python >nul 2>&1
if %errorlevel% neq 0 (
    echo [ERREUR] Python est introuvable. Veuillez installer les dependances avec installation_production\installer.bat
    echo.
    pause
    exit /b 1
)
set "PYTHON_EXE=python"

:check_args
REM Definition du PYTHONPATH pour la resolution des modules backend
set "PYTHONPATH=%CD%"

REM 1.B Garde-fou : jamais sur une base de production ; confirmation si la base contient des colis
"%PYTHON_EXE%" "backend/app/infrastructure/database/garde_seed.py"
if errorlevel 1 (
    echo.
    echo [ARRET] seed.bat annule : aucune donnee n'a ete touchee.
    pause
    exit /b 1
)

REM 2. Execution directe si un argument est fourni
if /i "%~1"=="prod" goto seed_prod
if /i "%~1"=="production" goto seed_prod
if /i "%~1"=="all" goto seed_all
if /i "%~1"=="base" goto seed_base
if /i "%~1"=="parcels" goto seed_parcels
if /i "%~1"=="siege" goto seed_siege

:menu
cls
echo =======================================================================
echo     TMS EXPRESS - INJECTION ET SYNCHRONISATION DES DONNEES (SEED)
echo =======================================================================
echo.
echo  Choisissez l'action a executer :
echo.
echo  [P] Base propre - INSTALLATION NEUVE UNIQUEMENT (efface colis et tournees)
echo      - Initialise et synchronise les 16 VRAIS LIVREURS dans la table livreurs
echo      - Base propre : 0 colis, 0 tournee, 0 dette de test
echo      - 9 axes urbains et gares province, personnel Hub operationnel
echo.
echo  [1] Jeu de test complet et realiste (DEVELOPPEMENT / TEST)
echo      - Flotte des 16 vrais livreurs
echo      - 37 colis de demonstration multi-flux (COD, Province, Simple, SAV, B2B)
echo      - 2 encaissements de test au siege (47 000 Ar), tournees du jour
echo.
echo  [2] Donnees de reference de base (Master Data)
echo      - Initialise les tables, 16 vrais livreurs, utilisateurs Hub, axes et zones
echo.
echo  [3] Historique des encaissements au siege (non destructif)
echo      - Ajoute ou actualise 2 colis de test, sans supprimer les donnees
echo.
echo  [4] Reinjection ciblee des colis de test
echo      - Nettoie et reinjecte uniquement les colis pour le pointage
echo.
echo  [5] Quitter
echo.
echo =======================================================================
set "CHOIX="
set /p "CHOIX=Votre choix [P, 1, 2, 3, 4 ou 5] (aucun choix par defaut) : "

if "%CHOIX%"=="" goto menu
if /i "%CHOIX%"=="P" goto seed_prod
if "%CHOIX%"=="1" goto seed_all
if "%CHOIX%"=="2" goto seed_base
if "%CHOIX%"=="3" goto seed_siege
if "%CHOIX%"=="4" goto seed_parcels
if "%CHOIX%"=="5" goto fin

echo.
echo [ATTENTION] Choix invalide. Veuillez reessayer.
ping 127.0.0.1 -n 2 >nul
goto menu

:seed_prod
echo.
echo =======================================================================
echo [LANCEMENT] Initialisation de la base de PRODUCTION (16 vrais livreurs)...
echo =======================================================================
set RECREATE_DB=0
"%PYTHON_EXE%" "backend/app/infrastructure/database/clean_for_production.py"
goto resultat

:seed_all
echo.
echo =======================================================================
echo [LANCEMENT] Injection du jeu de test complet et realiste...
echo =======================================================================
"%PYTHON_EXE%" "backend/app/infrastructure/database/reset_and_seed_real_data.py"
goto resultat

:seed_base
echo.
echo =======================================================================
echo [LANCEMENT] Injection des donnees de reference (Master Data)...
echo =======================================================================
"%PYTHON_EXE%" "backend/app/infrastructure/database/seed.py"
goto resultat

:seed_parcels
echo.
echo =======================================================================
echo [LANCEMENT] Reinjection ciblee des colis de test...
echo =======================================================================
"%PYTHON_EXE%" "backend/app/infrastructure/database/reseed_all_test_parcels.py"
goto resultat

:seed_siege
echo.
echo =======================================================================
echo [LANCEMENT] Injection non destructive des encaissements test au siege...
echo =======================================================================
"%PYTHON_EXE%" "backend/app/infrastructure/database/seed_cash_journal_test_data.py"
goto resultat

:resultat
echo.
if %errorlevel% equ 0 (
    echo =======================================================================
    echo [SUCCES] Les donnees ont ete injectees avec succes dans la base !
    echo =======================================================================
) else (
    echo =======================================================================
    echo [ERREUR] Une erreur est survenue lors de l'execution du script.
    echo =======================================================================
)
echo.
pause
exit /b %errorlevel%

:fin
echo Sortie.
exit /b 0

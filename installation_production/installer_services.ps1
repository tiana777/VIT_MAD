# Installe TMS EXPRESS comme services Windows (backend FastAPI + frontend Next.js) avec NSSM.
# A lancer en ADMINISTRATEUR :  powershell -ExecutionPolicy Bypass -File installation_production\installer_services.ps1
# Prerequis : nssm.exe dans C:\Windows\System32 (https://nssm.cc/download)

$ErrorActionPreference = 'Stop'
$racine = Split-Path -Parent $PSScriptRoot
$python = Join-Path $racine 'backend\.venv\Scripts\python.exe'
$frontend = Join-Path $racine 'frontend'
$log = Join-Path $racine 'log'
$node = (Get-Command node.exe -ErrorAction Stop).Source

$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) { throw 'Lancez ce script dans une session PowerShell administrateur.' }
if (-not (Get-Command nssm.exe -ErrorAction SilentlyContinue)) { throw 'nssm.exe introuvable. Installez NSSM puis relancez.' }
if (-not (Test-Path $python)) { throw "Environnement Python absent : $python (lancez installer.bat d'abord)." }
if (-not (Test-Path (Join-Path $frontend '.next\BUILD_ID'))) { throw 'Frontend non compilé : lancez npm run build dans frontend.' }

New-Item -ItemType Directory -Force -Path $log | Out-Null

function Installer-Service($nom, $exe, $cmdArgs, $dossier, $env, $journal) {
    if (Get-Service -Name $nom -ErrorAction SilentlyContinue) {
        Write-Host "[INFO] $nom existe déjà : arrêt et réinstallation."
        nssm stop $nom | Out-Null
        nssm remove $nom confirm | Out-Null
    }
    nssm install $nom $exe $cmdArgs | Out-Null
    nssm set $nom AppDirectory $dossier | Out-Null
    nssm set $nom AppEnvironmentExtra $env | Out-Null
    nssm set $nom AppStdout $journal | Out-Null
    nssm set $nom AppStderr $journal | Out-Null
    nssm set $nom AppRotateFiles 1 | Out-Null
    nssm set $nom AppRotateBytes 5242880 | Out-Null
    nssm set $nom Start SERVICE_AUTO_START | Out-Null
    nssm set $nom AppExit Default Restart | Out-Null
    nssm set $nom AppRestartDelay 5000 | Out-Null
    nssm start $nom | Out-Null
    Write-Host "[OK] $nom installé et démarré."
}

Installer-Service 'TMS-Backend' $python '-m uvicorn backend.app.main:app --host 0.0.0.0 --port 8000' $racine "PYTHONPATH=$racine" (Join-Path $log 'backend.log')
Installer-Service 'TMS-Frontend' $node 'node_modules\next\dist\bin\next start -p 3000' $frontend 'NODE_OPTIONS=--max-old-space-size=4096' (Join-Path $log 'frontend.log')

Start-Sleep -Seconds 8
Write-Host ''
Write-Host "Backend  : $(nssm status TMS-Backend)   -> http://localhost:8000/docs"
Write-Host "Frontend : $(nssm status TMS-Frontend)  -> http://localhost:3000"

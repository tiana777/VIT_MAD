$scriptRoot = $PSScriptRoot
$backendPath = Join-Path $scriptRoot "backend"
$frontendPath = Join-Path $scriptRoot "frontend"
$pythonExe = Join-Path $backendPath ".venv\Scripts\python.exe"

# 1. Start Backend (Hidden background process)
if (Test-Path $pythonExe) {
    Start-Process -FilePath $pythonExe -ArgumentList "-m uvicorn backend.app.main:app --host 0.0.0.0 --port 8000" -WorkingDirectory $scriptRoot -WindowStyle Hidden
}

# 2. Check Next.js build
$buildIdPath = Join-Path $frontendPath ".next\BUILD_ID"
$needsBuild = -not (Test-Path $buildIdPath)
if (-not $needsBuild) {
    $buildTime = (Get-Item $buildIdPath).LastWriteTime
    $latestMod = (Get-ChildItem (Join-Path $frontendPath "src") -Recurse | Measure-Object -Property LastWriteTime -Maximum).Maximum
    if ($latestMod -gt $buildTime) { $needsBuild = $true }
}

if ($needsBuild) {
    Set-Location $frontendPath
    Start-Process -FilePath "npm" -ArgumentList "run build" -WorkingDirectory $frontendPath -NoNewWindow -Wait
    Set-Location $scriptRoot
}

# 3. Start Frontend (Hidden background process)
Start-Process -FilePath "npm" -ArgumentList "run start" -WorkingDirectory $frontendPath -WindowStyle Hidden

Start-Sleep -Seconds 4
Start-Process "http://localhost:3000"

Stop-Process -Name "python", "node" -Force -ErrorAction SilentlyContinue
Write-Host "Serveurs TMS Express arrêtés avec succès." -ForegroundColor Green
Start-Sleep -Seconds 2

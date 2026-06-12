$host.UI.RawUI.BufferSize = New-Object System.Management.Automation.Host.Size(120, 50)
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "  数据血缘关系图 - 本地服务" -ForegroundColor Cyan
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "正在启动服务，端口 8080..." -ForegroundColor Green
Write-Host ""
Write-Host "本机访问: " -NoNewline
Write-Host "http://localhost:8080" -ForegroundColor Yellow
Write-Host "局域网访问: " -NoNewline
Write-Host "http://192.168.112.95:8080" -ForegroundColor Yellow
Write-Host ""
Write-Host "按 Ctrl+C 停止服务" -ForegroundColor Gray
Write-Host "==========================================" -ForegroundColor Cyan

Set-Location $PSScriptRoot
python -m http.server 8080 --bind 0.0.0.0

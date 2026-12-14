$ErrorActionPreference = "Stop"

Write-Host "============================================" -ForegroundColor Cyan
Write-Host "  TermDock (Wails v3) Windows 构建脚本" -ForegroundColor Cyan
Write-Host "============================================" -ForegroundColor Cyan

if (-not (Get-Command go -ErrorAction SilentlyContinue)) {
    Write-Error "未检测到 Go，请先安装 Go 1.24+"
    exit 1
}
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Error "未检测到 Node.js，请先安装 Node.js 18+"
    exit 1
}

Write-Host "`n[1/4] 构建前端 (React + Vite)..." -ForegroundColor Yellow
Push-Location frontend
npm install
npm run build
Pop-Location

Write-Host "`n[2/4] 整理 Go 模块依赖..." -ForegroundColor Yellow
go mod tidy

Write-Host "`n[3/4] 检查输出目录..." -ForegroundColor Yellow
New-Item -ItemType Directory -Force -Path bin | Out-Null

Write-Host "`n[4/4] 编译 Windows 64位可执行程序..." -ForegroundColor Yellow
$env:GOOS = "windows"
$env:GOARCH = "amd64"
go build -tags production -ldflags "-w -s -H windowsgui" -o "bin\TermDock.exe" .

Write-Host "`n构建完成: $(Resolve-Path bin\TermDock.exe)" -ForegroundColor Green

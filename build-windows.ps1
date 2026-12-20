param(
    [switch]$RebuildFrontend
)

$ErrorActionPreference = "Stop"
Set-Location -LiteralPath $PSScriptRoot

$distIndex = Join-Path $PSScriptRoot "frontend\dist\index.html"
if ($RebuildFrontend -or -not (Test-Path -LiteralPath $distIndex)) {
    Write-Host "[1/2] Building frontend assets..." -ForegroundColor Cyan
    Push-Location (Join-Path $PSScriptRoot "frontend")
    try {
        if (-not (Test-Path -LiteralPath "node_modules")) {
            npm install
            if ($LASTEXITCODE -ne 0) { throw "npm install failed" }
        }
        npm run build
        if ($LASTEXITCODE -ne 0) { throw "npm run build failed" }
    } finally {
        Pop-Location
    }
} else {
    Write-Host "[1/2] Reusing prebuilt frontend\dist (use -RebuildFrontend to rebuild)..." -ForegroundColor DarkCyan
}

$binDir = Join-Path $PSScriptRoot "bin"
if (-not (Test-Path -LiteralPath $binDir)) {
    New-Item -ItemType Directory -Path $binDir | Out-Null
}

Write-Host "[2/2] Compiling pure Windows GUI executable (-H windowsgui, no console window)..." -ForegroundColor Cyan
$env:GOOS = "windows"
go mod tidy
if ($LASTEXITCODE -ne 0) { throw "go mod tidy failed" }

$outExe = Join-Path $binDir "TermDock.exe"
go build -tags production -trimpath -ldflags "-w -s -H windowsgui" -o $outExe .
if ($LASTEXITCODE -ne 0) { throw "go build failed" }

Write-Host "[OK] Built successfully: $outExe" -ForegroundColor Green

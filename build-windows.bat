@echo off
setlocal EnableDelayedExpansion
chcp 65001 >nul 2>&1

cd /d "%~dp0"

if /I "%~1"=="--with-frontend" (
    set "BUILD_FE=1"
) else if not exist "frontend\dist\index.html" (
    set "BUILD_FE=1"
) else (
    set "BUILD_FE=0"
)

if "!BUILD_FE!"=="1" (
    echo [1/2] Building frontend assets...
    pushd frontend
    if not exist "node_modules" (
        call npm install
        if errorlevel 1 (
            popd
            echo [ERROR] Frontend dependency installation failed.
            exit /b 1
        )
    )
    call npm run build
    if errorlevel 1 (
        popd
        echo [ERROR] Frontend build failed.
        exit /b 1
    )
    popd
) else (
    echo [1/2] Reusing prebuilt frontend\dist ^(pass --with-frontend to rebuild^)...
)

if not exist "bin" mkdir "bin"

echo [2/2] Compiling pure GUI executable ^(no console window^)...
set "GOOS=windows"
go mod tidy
if errorlevel 1 (
    echo [ERROR] go mod tidy failed.
    exit /b 1
)

go build -tags production -trimpath -ldflags "-w -s -H windowsgui" -o "bin\TermDock.exe" .
if errorlevel 1 (
    echo [ERROR] Go compilation failed.
    exit /b 1
)

echo [OK] Built successfully: %~dp0bin\TermDock.exe
exit /b 0

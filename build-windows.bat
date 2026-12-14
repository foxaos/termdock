@echo off
chcp 65001 >nul
echo ============================================
echo   TermDock (Wails v3) Windows 一键构建脚本
echo ============================================
echo.

where go >nul 2>&1
if errorlevel 1 (
    echo [错误] 未检测到 Go，请先安装 Go 1.24+ : https://go.dev/dl/
    pause
    exit /b 1
)

where node >nul 2>&1
if errorlevel 1 (
    echo [错误] 未检测到 Node.js，请先安装 Node.js 18+ : https://nodejs.org/
    pause
    exit /b 1
)

echo [1/4] 安装前端依赖并构建前端资源...
cd frontend
call npm install
if errorlevel 1 (
    echo [错误] npm install 失败
    cd ..
    pause
    exit /b 1
)
call npm run build
if errorlevel 1 (
    echo [错误] 前端构建失败
    cd ..
    pause
    exit /b 1
)
cd ..

echo [2/4] 整理 Go 依赖 (go mod tidy)...
go mod tidy
if errorlevel 1 (
    echo [错误] go mod tidy 失败，请检查网络或配置 GOPROXY=https://goproxy.cn,direct
    pause
    exit /b 1
)

echo [3/4] 创建输出目录...
if not exist bin mkdir bin

echo [4/4] 编译 Windows 可执行文件 bin\TermDock.exe ...
set GOOS=windows
set GOARCH=amd64
go build -tags production -ldflags "-w -s -H windowsgui" -o bin\TermDock.exe .
if errorlevel 1 (
    echo [错误] Go 编译失败
    pause
    exit /b 1
)

echo.
echo ============================================
echo   构建成功！输出文件：bin\TermDock.exe
echo ============================================
pause

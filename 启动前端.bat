@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
where npm.cmd >nul 2>&1
if errorlevel 1 (
    echo 未找到 npm，请安装 Node.js 22.12 或更高版本。
    goto :failed
)
if not exist "node_modules\.bin\vite.cmd" goto :install
if not exist "node_modules\yaml\package.json" goto :install
if not exist "node_modules\flag-icons\package.json" goto :install
if not exist "node_modules\undici\package.json" goto :install
if exist "node_modules\.bin\electron.cmd" goto :launch
:install
    echo 正在安装项目依赖...
    call npm.cmd ci --no-audit --no-fund
    if errorlevel 1 goto :failed
:launch
echo 正在启动 Manta，关闭窗口会隐藏到托盘，右键托盘选择「退出 Manta」可停止热更新。
call npm.cmd run dev
if errorlevel 1 goto :failed
popd
exit /b 0

:failed
popd
pause
exit /b 1

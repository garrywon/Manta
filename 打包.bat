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
if not exist "node_modules\resedit\package.json" goto :install
if not exist "node_modules\innosetup-compiler\bin\ISCC.exe" goto :install
if exist "node_modules\@resvg\resvg-js\package.json" goto :build
:install
    echo 正在安装项目依赖...
    call npm.cmd ci --no-audit --no-fund
    if errorlevel 1 goto :failed
:build
echo 正在生成 Manta Windows 安装包...
call npm.cmd run package
if errorlevel 1 (
    echo 打包失败，请查看上方错误。若文件被占用，请退出相同版本的客户端再试。
    goto :failed
)
echo 安装包已生成，输出目录为 "%CD%\release"
pause
popd
exit /b 0

:failed
popd
pause
exit /b 1

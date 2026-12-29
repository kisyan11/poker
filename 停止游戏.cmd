@echo off
setlocal
chcp 65001 >nul
title River Friends
pushd "%~dp0"
if exist "runtime\node.exe" (
  "runtime\node.exe" launch.mjs --stop
) else (
  where.exe node.exe >nul 2>&1
  if errorlevel 1 (
    echo 请先安装 Node.js 24，再重新启动。
    pause
    exit /b 1
  )
  node.exe launch.mjs --stop
)
if errorlevel 1 pause
popd
endlocal

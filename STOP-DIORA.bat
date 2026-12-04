@echo off
setlocal EnableExtensions
title DIORA - STOP SERVICES
cd /d "%~dp0"

set "PS_SCRIPT=%~dp0LAUNCH-DIORA.ps1"
set "NO_PAUSE=0"

for %%A in (%*) do (
    if /I "%%~A"=="--no-pause" set "NO_PAUSE=1"
)

if not exist "%PS_SCRIPT%" (
    echo [ERROR] Could not locate LAUNCH-DIORA.ps1 in "%~dp0".
    if "%NO_PAUSE%"=="0" pause
    exit /b 1
)

powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%PS_SCRIPT%" -Action Stop
set "EXIT_CODE=%ERRORLEVEL%"

if "%NO_PAUSE%"=="0" (
    echo.
    echo Press any key to close this window...
    pause >nul
)

exit /b %EXIT_CODE%

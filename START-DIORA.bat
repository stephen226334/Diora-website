@echo off
setlocal EnableExtensions
title DIORA - LAUNCHER
cd /d "%~dp0"

set "PS_SCRIPT=%~dp0LAUNCH-DIORA.ps1"
set "NO_PAUSE=0"
set "EXTRA_ARGS="

for %%A in (%*) do (
    if /I "%%~A"=="--no-pause" (
        set "NO_PAUSE=1"
    ) else if /I "%%~A"=="--no-browser" (
        set "EXTRA_ARGS=%EXTRA_ARGS% -NoBrowser"
    )
)

if not exist "%PS_SCRIPT%" (
    echo [ERROR] Could not locate LAUNCH-DIORA.ps1 in "%~dp0".
    if "%NO_PAUSE%"=="0" pause
    exit /b 1
)

where powershell.exe >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Windows PowerShell is required to launch DIORA.
    if "%NO_PAUSE%"=="0" pause
    exit /b 1
)

powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%PS_SCRIPT%" -Action Start %EXTRA_ARGS%
set "EXIT_CODE=%ERRORLEVEL%"

if not "%EXIT_CODE%"=="0" (
    echo.
    echo [DIORA LAUNCHER] Startup did not complete cleanly ^(exit code %EXIT_CODE%^).
    echo Review logs\launcher.log, logs\backend.log, and logs\frontend.log for details.
)

if "%NO_PAUSE%"=="0" (
    echo.
    echo Press any key to close this launcher window ^(DIORA servers stay running^)...
    pause >nul
)

exit /b %EXIT_CODE%

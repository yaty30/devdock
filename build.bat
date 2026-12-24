@echo off
setlocal

cd /d "%~dp0"

echo Building and packaging DevDock...
call npm run make
if errorlevel 1 (
  echo Build failed with exit code %errorlevel%.
  exit /b %errorlevel%
)

echo.
echo Build complete. Artifacts are in out\make
endlocal

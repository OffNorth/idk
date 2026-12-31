@echo off
cd /d "%~dp0"
title Blitz demo - tout fermer
if not exist venv\Scripts\python.exe (
  echo Lance d'abord installer.bat
  pause
  exit /b
)
venv\Scripts\python.exe blitz_demo.py tout-fermer
echo.
pause

@echo off
cd /d "%~dp0"
title Blitz demo - test d'un petit ordre
if not exist venv\Scripts\python.exe (
  echo Lance d'abord installer.bat
  pause
  exit /b
)
venv\Scripts\python.exe blitz_demo.py test
echo.
pause

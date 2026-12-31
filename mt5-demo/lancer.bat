@echo off
cd /d "%~dp0"
title Blitz demo - EN MARCHE, ne pas fermer
if not exist venv\Scripts\python.exe (
  echo Lance d'abord installer.bat
  pause
  exit /b
)
:debut
venv\Scripts\python.exe blitz_demo.py lancer
rem 0 : arrete par toi ; 3 : quelque chose a regler ; sinon il s'est arrete tout seul, on le relance
if %errorlevel%==0 goto fin
if %errorlevel%==3 goto fin
echo Le programme s'est arrete tout seul, il repart dans 15 secondes.
timeout /t 15
goto debut
:fin
echo.
pause

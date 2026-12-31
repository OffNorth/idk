@echo off
rem Installe le programme dans son propre dossier "venv" (ne touche pas au relais de bougies)
cd /d "%~dp0"
title Blitz demo - installation
rem Python 64 bits, de 3.8 a 3.14 (le module de MetaTrader ne suit pas tout de suite les versions plus recentes)
set PY=
set BON="import sys; sys.exit(sys.maxsize < 2**32 or not (3, 8) <= sys.version_info[:2] <= (3, 14))"
for %%v in (3.13 3.12 3.14 3.11 3.10 3.9 3.8) do if not defined PY py -%%v -c %BON% >nul 2>nul && set PY=py -%%v
if not defined PY python -c %BON% >nul 2>nul && set PY=python
if not defined PY goto sanspython
if not exist venv\Scripts\python.exe %PY% -m venv venv
venv\Scripts\python.exe -m pip install --disable-pip-version-check --upgrade MetaTrader5
if errorlevel 1 goto rate
venv\Scripts\python.exe -c "import MetaTrader5"
if errorlevel 1 goto rate
echo.
echo C'est installe. Ouvre MT5 sur ton compte demo, puis lance verifier.bat
goto fin
:sanspython
echo Il faut Python 3.13 en 64 bits : installe-le depuis python.org (coche "Add python.exe to PATH"), puis relance installer.bat
goto fin
:rate
echo.
echo L'installation a echoue : copie le texte ci-dessus pour qu'on le regarde.
:fin
echo.
pause

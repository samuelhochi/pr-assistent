@echo off
chcp 65001 >nul
title Heimat und Werte Assistent - lokaler Helfer
cd /d "%~dp0"
where py >nul 2>nul
if %errorlevel%==0 (
  start "" "http://127.0.0.1:8765"
  py -3 server.py
  goto :end
)
where python >nul 2>nul
if %errorlevel%==0 (
  start "" "http://127.0.0.1:8765"
  python server.py
  goto :end
)
echo Python wurde nicht gefunden. Bitte Python 3 von https://www.python.org installieren
echo und bei der Installation "Add python.exe to PATH" ankreuzen.
:end
pause

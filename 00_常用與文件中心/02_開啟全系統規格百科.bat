@echo off
chcp 65001 >nul
cd /d "%~dp0.."
start "" /b pythonw.exe dev_server.py
timeout /t 1 /nobreak >nul
start "" "http://localhost:8770/wiki"

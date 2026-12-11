@echo off
cd /d "d:\Gate_Tactics_Arena"
start "" /b pythonw.exe dev_server.py
timeout /t 1 /nobreak >nul
start "" "http://localhost:8770"

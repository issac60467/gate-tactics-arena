@echo off
chcp 65001 >nul
title Gate Tactics RL Monitor (0-Token)
mode con: cols=64 lines=14
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\tools\rl_monitor.ps1"
pause

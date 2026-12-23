@echo off
chcp 65001 >nul
cd /d "%~dp0..\.."
python tools\gen_daily_briefing.py
echo.
echo Daily briefing updated: DAILY_BRIEFING_LATEST.md
pause

@echo off
chcp 65001 >nul
cd /d "d:\Gate_Tactics_Arena"
echo 正在啟動《界門裂隙》試玩伺服器 (http://localhost:8770)...
start "" "http://localhost:8770"
python dev_server.py
pause

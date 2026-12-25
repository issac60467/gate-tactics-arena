#!/usr/bin/env python3
"""
gen_daily_briefing.py — 0-Token Daily Work Briefing Generator for Gate Tactics Arena
Scans latest UPDATE/*.txt, git status, audit_zones.json, and upload_box/02_當前提案.txt
to produce DAILY_BRIEFING_LATEST.md and logs/daily_briefing/YYYY-MM-DD.md.

Supports --once-per-day for Windows Task Scheduler (07:00 + StartWhenAvailable).
"""

import argparse
import json
import os
import subprocess
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
UPDATE_DIR = ROOT / "UPDATE"
LOG_DIR = ROOT / "logs" / "daily_briefing"
LATEST_FILE = ROOT / "DAILY_BRIEFING_LATEST.md"
AUDIT_FILE = ROOT / "audit_zones.json"
PROPOSAL_FILE = ROOT / "upload_box" / "02_當前提案.txt"
MEMO_FILE = ROOT / "備忘錄.txt"


def run_cmd(args):
    try:
        res = subprocess.run(args, cwd=ROOT, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=10)
        return res.stdout.strip()
    except Exception:
        return ""


def parse_version_key(name: str):
    stem = name.replace(".txt", "")
    parts = []
    for p in stem.split("."):
        digits = "".join(ch for ch in p if ch.isdigit())
        suffix = "".join(ch for ch in p if not ch.isdigit())
        parts.append((int(digits) if digits else 0, suffix))
    return parts


def collect_latest_updates(limit=6):
    if not UPDATE_DIR.exists():
        return []
    files = sorted(
        [f for f in UPDATE_DIR.iterdir() if f.is_file() and f.suffix == ".txt"],
        key=lambda p: parse_version_key(p.name),
        reverse=True,
    )
    items = []
    for f in files[:limit]:
        lines = f.read_text(encoding="utf-8", errors="replace").splitlines()
        title = f.stem
        for l in lines:
            s = l.lstrip("# ").strip()
            if s and not set(s) <= {"=", "-", "*"}:
                title = s
                break
        theme = ""
        for l in lines[:12]:
            s = l.strip()
            if s.startswith("主題："):
                theme = s.replace("主題：", "").strip()
                break
            if "【本次更新主題：" in s:
                theme = s.split("【本次更新主題：", 1)[1].rstrip("】").strip()
                break
        mtime = datetime.fromtimestamp(f.stat().st_mtime).strftime("%Y-%m-%d %H:%M")
        items.append({"file": f.name, "title": title, "theme": theme, "mtime": mtime})
    return items


def collect_audit_status():
    if not AUDIT_FILE.exists():
        return []
    try:
        data = json.loads(AUDIT_FILE.read_text(encoding="utf-8"))
        zones = data.get("zones", data) if isinstance(data, dict) else {}
        out = []
        for zid, info in sorted(zones.items()):
            if isinstance(info, dict):
                out.append((zid, info.get("status", "UNKNOWN"), info.get("name", "")))
        return out
    except Exception:
        return []


def collect_proposal_topics():
    if not PROPOSAL_FILE.exists():
        return []
    topics = []
    for line in PROPOSAL_FILE.read_text(encoding="utf-8", errors="replace").splitlines():
        s = line.strip()
        if s.startswith("主題"):
            topics.append(s)
    return topics


def collect_memo_highlights():
    if not MEMO_FILE.exists():
        return []
    items = []
    in_sec5 = False
    for line in MEMO_FILE.read_text(encoding="utf-8", errors="replace").splitlines():
        s = line.strip()
        if s.startswith("五、"):
            in_sec5 = True
            continue
        if in_sec5 and s.startswith(("1. 【", "2. 【", "3. 【", "4. 【")):
            items.append(s)
    return items


def main():
    parser = argparse.ArgumentParser(description="Generate 0-Token Daily Work Briefing")
    parser.add_argument("--once-per-day", action="store_true", help="Skip if today's briefing already exists")
    args = parser.parse_args()

    now = datetime.now()
    today_str = now.strftime("%Y-%m-%d")
    LOG_DIR.mkdir(parents=True, exist_ok=True)
    dated_file = LOG_DIR / f"{today_str}.md"

    if args.once_per_day and dated_file.exists():
        mtime = datetime.fromtimestamp(dated_file.stat().st_mtime)
        seven_am = now.replace(hour=7, minute=0, second=0, microsecond=0)
        latest_upd_mtime = max(
            (datetime.fromtimestamp(f.stat().st_mtime) for f in UPDATE_DIR.glob("*.txt")),
            default=mtime,
        )
        if not (now >= seven_am and mtime < seven_am) and latest_upd_mtime <= mtime:
            print(f"SKIP: Briefing already up-to-date for {today_str}")
            return

    updates = collect_latest_updates(limit=8)
    audits = collect_audit_status()
    topics = collect_proposal_topics()
    memo_items = collect_memo_highlights()
    git_stat = run_cmd(["git", "-c", "core.quotepath=false", "status", "--short"])
    git_lines = [l for l in git_stat.splitlines() if l.strip()] if git_stat else []

    md = [
        f"# 《界門裂隙》每日工作簡報（{today_str}）",
        f"> 自動生成時間：{now.strftime('%Y-%m-%d %H:%M:%S')} ｜ 0-Token 本地確定性彙整（供新聊天室 1 秒接手）",
        "",
        "## 一、最新完成版本進度（UPDATE/）",
    ]
    for u in updates:
        md.append(f"- **{u['file']}**（{u['mtime']}）：{u['theme'] or u['title']}")

    md.append("")
    md.append("## 二、當前活躍提案與備忘待辦（upload_box/02_當前提案.txt ＆ 備忘錄.txt）")
    if topics:
        for t in topics:
            md.append(f"- {t}")
    else:
        md.append("- 當前提案檔：目前無待討論提案")
    for m in memo_items:
        md.append(f"- 備忘錄待續：{m}")

    md.append("")
    md.append("## 三、Audit Zones 稽核狀態")
    for zid, st, name in audits:
        icon = "✅" if st == "VERIFIED" else "🟡"
        md.append(f"- {icon} `{zid}` [{st}] {name}")

    md.append("")
    md.append(f"## 四、工作區未提交異動摘要（共 {len(git_lines)} 項）")
    if git_lines:
        for l in git_lines[:20]:
            md.append(f"- `{l}`")
        if len(git_lines) > 20:
            md.append(f"- ...（其餘 {len(git_lines) - 20} 項）")
    else:
        md.append("- 工作區乾淨，無未提交異動。")

    md.append("")
    md.append("## 五、近期核心架構定案速查（跨聊天室防失憶基準）")
    md.append("- **大區規模（v0.9.67）**：全遊戲定案為 **4 大區 × 4 層（共 16 層）**，與結晶 `T1–T8` 維持 `2:1` 嚴格對齊。")
    md.append("- **武器天生被動鐵律（v0.9.69）**：6 大武器天生被動一律為「不吃素質、前後期等比例保值」之空間／行動規則（弓【鷹眼精射】：投射命中 `+8%`、距離 `≥4` 格遠程物傷 `+14%`／高地 `+22%`）；吃素質成長效果一律放入鍛造強詞條池。")
    md.append("- **雙軌詠唱與虛擬 CTB 條（v0.9.66 / v0.9.71）**：法術／祈禱詠唱速度 `100 + max(MAG, CHA)×3 + PER×1.5` 脫鉤 `cycleClock`；地面法陣（固定跑速 `280/200/150`）與援軍號角已掛上頂部 CTB 條下軌向量圖示（`formation_ctb_icons.js`），`buffPools/debuffPools` 隱藏衰退。")
    md.append("- **RL 資料庫與 F1 生態（v0.9.68）**：報表統一存放於 `logs/RL資料庫/現行基準/`（舊版封存於 `歷史封存/`），怪物演化規範見 `00_常用與文件中心/怪物RL對抗演化標準_編修稿.txt`，F1 正式實裝 11 怪四象限防禦特化與 `wood_archer` 枯木弓手。")
    md.append("- **像素素材熱替換（v0.9.71）**：`web/assets/pixel_sprites/` 已啟用 Kenney CC0 `16×16` PNG 熱替換（大地圖 14 組 `autoProbeExternalPng: true` ＋ 公會本館／宿舍 23 組地板、木門與工作站家具）。")

    md.append("")
    md.append("## 六、新聊天室快速起手式")
    md.append("- 新聊天室首輪會依 `AGENTS.md` 第 11 條自動讀取本檔 `DAILY_BRIEFING_LATEST.md`，直接下達下一步指令即可無縫接手！")
    md.append("")

    content = "\n".join(md)
    dated_file.write_text(content, encoding="utf-8")
    LATEST_FILE.write_text(content, encoding="utf-8")
    hub_dir = ROOT / "00_常用與文件中心"
    if hub_dir.is_dir():
        hub_copy = hub_dir / "DAILY_BRIEFING_LATEST.md"
        if not hub_copy.exists() or not os.path.samefile(LATEST_FILE, hub_copy):
            hub_copy.write_text(content, encoding="utf-8")
    print(f"GENERATED: {LATEST_FILE} & {dated_file} ({len(content)} chars)")


if __name__ == "__main__":
    main()

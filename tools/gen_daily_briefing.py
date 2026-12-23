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
    git_stat = run_cmd(["git", "status", "--short"])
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
    md.append("## 二、當前活躍提案重點（upload_box/02_當前提案.txt）")
    if topics:
        for t in topics:
            md.append(f"- {t}")
    else:
        md.append("- （目前無待討論提案）")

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
    md.append("## 五、新聊天室快速起手式")
    md.append("- 請直接對新母體說：「請讀 `DAILY_BRIEFING_LATEST.md`，我們從上面未完成的提案／下一步繼續。」")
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

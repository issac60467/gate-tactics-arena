import os
import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
os.chdir(ROOT)


def run(cmd, check=True):
    print(f"> {' '.join(cmd)}")
    res = subprocess.run(cmd, env={**os.environ, "GIT_TERMINAL_PROMPT": "0", "GCM_INTERACTIVE": "never"})
    if check and res.returncode != 0:
        sys.exit(res.returncode)
    return res.returncode


def parse_version_key(name: str):
    parts = []
    for p in name.split("."):
        digits = "".join(ch for ch in p if ch.isdigit())
        suffix = "".join(ch for ch in p if not ch.isdigit())
        parts.append((int(digits) if digits else 0, suffix))
    return parts


def main():
    print("====================================================================")
    print("  《界門裂隙》一鍵檢查並上傳至 GitHub Pages (0-Token)")
    print("====================================================================")

    js_files = sorted((ROOT / "web" / "js").glob("*.js"))
    print(f"\n[1/4] 檢查前端全部 JS 模組語法（共 {len(js_files)} 檔）...")
    for js in js_files:
        run(["node", "--check", str(js.relative_to(ROOT))])
    print("      JS 語法全數通過！")

    print("\n[2/4] 檢查 ESM 重複 Import...")
    ok = True
    for p in js_files:
        t = p.read_text(encoding="utf-8")
        imps = []
        for m in re.finditer(r"import\s*\{([^}]+)\}\s*from", t):
            for name in [x.strip().split(" as ")[-1].strip() for x in m.group(1).split(",") if x.strip()]:
                if name in imps:
                    print(f"  ❌ DUP IMPORT: {p.name} -> {name}")
                    ok = False
                imps.append(name)
    if not ok:
        print("❌ ESM 重複 Import 檢查失敗，已中止上傳！")
        sys.exit(1)
    print("      ESM 檢查通過！")

    print("\n[3/4] 打包全工作區變更（依 .gitignore 自動排除 logs/、影片與同步連結）...")
    run(["git", "add", "-A"])
    run(["git", "reset", "--", "*.mp4", "logs"], check=False)

    status = subprocess.check_output(["git", "status", "-s"], text=True, encoding="utf-8", errors="replace").strip()
    if not status:
        print("\n✅ 目前沒有任何新的變更需要上傳！")
        return

    status_lines = status.splitlines()
    print(f"\n待上傳清單（共 {len(status_lines)} 項變更）：")
    for line in status_lines[:40]:
        print(" ", line)
    if len(status_lines) > 40:
        print(f"  ...（其餘 {len(status_lines) - 40} 項）")

    update_files = sorted((ROOT / "UPDATE").glob("*.txt"), key=lambda p: parse_version_key(p.stem))
    ver = update_files[-1].stem if update_files else "update"
    default_msg = f"v{ver} release"
    print(f"\n最新更新紀錄版本：v{ver}")
    msg = input(f'請輸入提交備註（直接按 Enter 預設為 "{default_msg}"）：').strip() or default_msg

    print("\n[4/4] 提交並推送至 origin main...")
    run(["git", "commit", "-m", msg])
    run(["git", "push", "origin", "main"])
    print("\n✅ 上傳成功！GitHub Pages 約 1–2 分鐘內自動更新。")


if __name__ == "__main__":
    main()

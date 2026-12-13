import glob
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


def main():
    print("====================================================================")
    print("  《界門裂隙》一鍵檢查並上傳至 GitHub Pages (0-Token)")
    print("====================================================================")

    print("\n[1/4] 檢查前端 JS 語法...")
    for js in ["web/js/formulas.js", "web/js/forge_engine.js", "web/js/combat_engine.js", "web/js/app.js"]:
        run(["node", "--check", js])
    print("      JS 語法全數通過！")

    print("\n[2/4] 檢查 ESM 重複 Import...")
    ok = True
    for p in sorted((ROOT / "web" / "js").glob("*.js")):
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

    print("\n[3/4] 打包變更（自動排除 *.mp4 影片與 logs/）...")
    for target in ["docs", "web", "tools", "UPDATE", "可考慮對策.txt", "一鍵上傳到GitHub.bat"]:
        if (ROOT / target).exists():
            run(["git", "add", target])
    run(["git", "reset", "--", "*.mp4", "logs"], check=False)

    status = subprocess.check_output(["git", "status", "-s"], text=True, encoding="utf-8", errors="replace").strip()
    if not status:
        print("\n✅ 目前沒有任何新的變更需要上傳！")
        return

    print("\n待上傳清單：")
    print(status)

    update_files = sorted(glob.glob(str(ROOT / "UPDATE" / "*.txt")), key=os.path.getmtime)
    ver = pathlib.Path(update_files[-1]).stem if update_files else "update"
    default_msg = f"v{ver} release"
    print(f"\n最新更新紀錄版本：v{ver}")
    msg = input(f"請輸入提交備註（直接按 Enter 預設為 \"{default_msg}\"）：").strip() or default_msg

    print("\n[4/4] 提交並推送至 origin main...")
    run(["git", "commit", "-m", msg])
    run(["git", "push", "origin", "main"])
    print("\n✅ 上傳成功！GitHub Pages 約 1–2 分鐘內自動更新。")


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
r"""
vault_borrow.py — 0-Token Physical Librarian Borrow / Return Manager
Master Vault : d:\Gate_Tactics_Arena
Borrowed Work: d:\Gate_Tactics_Arena_Work

Usage:
  python tools/vault_borrow.py --init
  python tools/vault_borrow.py --borrow web/js/guild_sim_engine.js tests/test_guild_sim_f1_f5.mjs --ro web/data/guild_sim_config.json --spec wiki:01:sec_01
  python tools/vault_borrow.py --status
  python tools/vault_borrow.py --return [--dry-run]
  python tools/vault_borrow.py --clean
"""

import argparse
import difflib
import hashlib
import json
import os
import shutil
import stat
import subprocess
import sys
from datetime import datetime
from pathlib import Path

VAULT_ROOT = Path(__file__).resolve().parent.parent
WORK_ROOT = VAULT_ROOT.parent / f"{VAULT_ROOT.name}_Work"
MANIFEST_NAME = ".borrow_manifest.json"

PERMANENT_INDEX_SOURCES = {
    "WORKSPACE_MAP.md": VAULT_ROOT / "docs_wiki" / "WORKSPACE_MAP.md",
    "API_STUBS.md": VAULT_ROOT / "docs_wiki" / "API_STUBS.md",
    "CATALOG.md": VAULT_ROOT / "docs_wiki" / "CATALOG.md",
}

CHILD_AGENTS_MD = """# 《界門裂隙》子體借閱工作區（隔離開發環境）

你目前位於物理隔離的**借閱工作區**（`Gate_Tactics_Arena_Work`），僅能存取圖書館員借出的檔案與導覽索引：
- `WORKSPACE_MAP.md`：全專案 7 區檔案地圖與掛載點總覽（唯讀）
- `API_STUBS.md`：全專案函式簽名表（唯讀，防重複造輪子）
- `CATALOG.md`：百科與資料表切片索引（唯讀）
- `_specs/`：本次任務借入之單一規格書或百科切片（唯讀）

## 開發鐵律（歸還時由腳本自動硬檢核）
1. **嚴禁修改任何唯讀檔**（上述索引、`_specs/`、以及 `.borrow_manifest.json` 中標記為 `readonly` 的依賴檔）；只要動到 1 個字，歸還即拒收。
2. **L0 契約只增不刪**：若本次借出包含 `additive_l0` 檔案，僅允許新增欄位／常數，嚴禁刪除或改寫既有的非空行。
3. **優先獨立開新檔**：新增功能優先開立獨立模組與測試檔，將既有檔案改動壓到最小。
4. **L4 / L2 絕對隔離**：L4 戰後傷勢一律用 `injured / injury_days`（【負傷】），絕不寫入 L2 `grievous`；館內邏輯絕不干涉 Gambit 2.0 決策。
5. **100% 0-Token 驗證**：完成後務必在本工作區跑通 `node --check` / `json.tool` / 對應單元測試，再通知使用者回母體執行 `python tools/vault_borrow.py --return`。
"""


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def set_readonly(path: Path, ro: bool = True) -> None:
    if not path.exists():
        return
    if ro:
        os.chmod(path, stat.S_IREAD | stat.S_IRGRP | stat.S_IROTH)
    else:
        os.chmod(path, stat.S_IWRITE | stat.S_IREAD)


def force_remove_tree(root: Path) -> None:
    if not root.exists():
        return
    for p in sorted(root.rglob("*"), reverse=True):
        try:
            set_readonly(p, False)
            if p.is_file() or p.is_symlink():
                p.unlink()
            elif p.is_dir():
                p.rmdir()
        except Exception:
            pass


def load_manifest() -> dict:
    mf = WORK_ROOT / MANIFEST_NAME
    if not mf.exists():
        return {"initialized_at": None, "borrowed": [], "readonly": {}, "additive_l0": {}, "specs": {}}
    return json.loads(mf.read_text(encoding="utf-8"))


def save_manifest(data: dict) -> None:
    mf = WORK_ROOT / MANIFEST_NAME
    set_readonly(mf, False)
    mf.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def init_workspace(quiet: bool = False) -> None:
    WORK_ROOT.mkdir(parents=True, exist_ok=True)
    force_remove_tree(WORK_ROOT)
    WORK_ROOT.mkdir(parents=True, exist_ok=True)

    readonly_map = {}

    # Write child AGENTS.md
    agents_dst = WORK_ROOT / "AGENTS.md"
    agents_dst.write_text(CHILD_AGENTS_MD.strip() + "\n", encoding="utf-8")
    readonly_map["AGENTS.md"] = sha256_file(agents_dst)
    set_readonly(agents_dst, True)

    # Copy permanent index files
    for name, src in PERMANENT_INDEX_SOURCES.items():
        if src.exists():
            dst = WORK_ROOT / name
            shutil.copy2(src, dst)
            readonly_map[name] = sha256_file(dst)
            set_readonly(dst, True)

    manifest = {
        "initialized_at": datetime.now().isoformat(timespec="seconds"),
        "vault_root": str(VAULT_ROOT),
        "work_root": str(WORK_ROOT),
        "borrowed": [],
        "readonly": readonly_map,
        "additive_l0": {},
        "specs": {},
    }
    save_manifest(manifest)
    if not quiet:
        print(f"[INIT] Clean Borrowed Workspace ready: {WORK_ROOT}")
        print(f"       Permanent RO indexes: {', '.join(sorted(readonly_map.keys()))}")


def normalize_rel(path_str: str) -> str:
    p = Path(path_str)
    if p.is_absolute():
        p = p.relative_to(VAULT_ROOT)
    return p.as_posix()


def cmd_borrow(args) -> int:
    if not (WORK_ROOT / MANIFEST_NAME).exists():
        init_workspace(quiet=True)
    manifest = load_manifest()

    for rel_raw in args.borrow or []:
        rel = normalize_rel(rel_raw)
        src = VAULT_ROOT / rel
        if not src.exists():
            print(f"[ERROR] Borrow target not found in vault: {rel}", file=sys.stderr)
            return 1
        dst = WORK_ROOT / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        set_readonly(dst, False)
        shutil.copy2(src, dst)
        if rel not in manifest["borrowed"]:
            manifest["borrowed"].append(rel)
        print(f"[BORROW WRITABLE] {rel}")

    for rel_raw in args.ro or []:
        rel = normalize_rel(rel_raw)
        src = VAULT_ROOT / rel
        if not src.exists():
            print(f"[ERROR] Read-only dependency not found in vault: {rel}", file=sys.stderr)
            return 1
        dst = WORK_ROOT / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        set_readonly(dst, False)
        shutil.copy2(src, dst)
        manifest["readonly"][rel] = sha256_file(dst)
        set_readonly(dst, True)
        print(f"[BORROW READONLY] {rel}")

    for rel_raw in args.l0 or []:
        rel = normalize_rel(rel_raw)
        src = VAULT_ROOT / rel
        if not src.exists():
            print(f"[ERROR] L0 contract not found in vault: {rel}", file=sys.stderr)
            return 1
        dst = WORK_ROOT / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        set_readonly(dst, False)
        shutil.copy2(src, dst)
        manifest["additive_l0"][rel] = {
            "sha256": sha256_file(src),
            "orig_lines": src.read_text(encoding="utf-8").splitlines(),
        }
        print(f"[BORROW L0 ADDITIVE-ONLY] {rel}")

    for spec_item in args.spec or []:
        specs_dir = WORK_ROOT / "_specs"
        specs_dir.mkdir(parents=True, exist_ok=True)
        if ":" in spec_item and not Path(VAULT_ROOT / spec_item).exists():
            # Librarian slice ID e.g. wiki:01:sec_01
            proc = subprocess.run(
                [sys.executable, str(VAULT_ROOT / "tools" / "librarian.py"), "borrow", spec_item],
                cwd=str(VAULT_ROOT),
                capture_output=True,
                text=True,
                encoding="utf-8",
            )
            if proc.returncode != 0:
                print(f"[ERROR] librarian borrow failed for {spec_item}: {proc.stderr}", file=sys.stderr)
                return 1
            safe_name = spec_item.replace(":", "_") + ".txt"
            dst = specs_dir / safe_name
            set_readonly(dst, False)
            dst.write_text(proc.stdout, encoding="utf-8")
            rel_spec = f"_specs/{safe_name}"
            manifest["specs"][rel_spec] = sha256_file(dst)
            set_readonly(dst, True)
            print(f"[BORROW SPEC SLICE] {spec_item} -> {rel_spec}")
        else:
            rel = normalize_rel(spec_item)
            src = VAULT_ROOT / rel
            if not src.exists():
                print(f"[ERROR] Spec file not found: {rel}", file=sys.stderr)
                return 1
            dst = specs_dir / src.name
            set_readonly(dst, False)
            shutil.copy2(src, dst)
            rel_spec = f"_specs/{src.name}"
            manifest["specs"][rel_spec] = sha256_file(dst)
            set_readonly(dst, True)
            print(f"[BORROW SPEC FILE] {rel} -> {rel_spec}")

    save_manifest(manifest)
    return 0


def find_new_files(manifest: dict) -> list[str]:
    known = set(manifest["borrowed"]) | set(manifest["readonly"].keys()) | set(manifest["additive_l0"].keys()) | set(manifest["specs"].keys()) | {MANIFEST_NAME}
    new_files = []
    if not WORK_ROOT.exists():
        return new_files
    for p in sorted(WORK_ROOT.rglob("*")):
        if not p.is_file():
            continue
        rel = p.relative_to(WORK_ROOT).as_posix()
        if rel.startswith("_specs/") or rel.startswith("__pycache__/") or "/__pycache__/" in rel:
            continue
        if rel not in known:
            new_files.append(rel)
    return new_files


def cmd_status() -> int:
    if not (WORK_ROOT / MANIFEST_NAME).exists():
        print(f"[STATUS] Workspace not initialized: {WORK_ROOT}")
        return 0
    manifest = load_manifest()
    new_files = find_new_files(manifest)
    print(f"=== Borrowed Workspace Status ({WORK_ROOT}) ===")
    print(f"  Writable borrowed ({len(manifest['borrowed'])}): {manifest['borrowed']}")
    print(f"  L0 additive-only  ({len(manifest['additive_l0'])}): {list(manifest['additive_l0'].keys())}")
    print(f"  Read-only locked  ({len(manifest['readonly'])}): {list(manifest['readonly'].keys())}")
    print(f"  Specs slices      ({len(manifest['specs'])}): {list(manifest['specs'].keys())}")
    print(f"  Newly created     ({len(new_files)}): {new_files}")
    return 0


def verify_additive_only(rel: str, orig_lines: list[str], new_lines: list[str]) -> list[str]:
    removed = []
    diff = difflib.unified_diff(orig_lines, new_lines, lineterm="")
    for line in diff:
        if line.startswith("---") or line.startswith("+++") or line.startswith("@@"):
            continue
        if line.startswith("-") and line[1:].strip():
            removed.append(line[1:])
    return removed


def cmd_return(dry_run: bool = False) -> int:
    if not (WORK_ROOT / MANIFEST_NAME).exists():
        print("[ERROR] Workspace not initialized; nothing to return.", file=sys.stderr)
        return 1
    manifest = load_manifest()
    errors = []

    # Guard 1: Verify ALL readonly files & specs untouched
    for group_name, mapping in [("readonly", manifest["readonly"]), ("specs", manifest["specs"])]:
        for rel, expected_hash in mapping.items():
            p = WORK_ROOT / rel
            if not p.exists():
                errors.append(f"[{group_name} MISSING] {rel}")
            else:
                actual = sha256_file(p)
                if actual != expected_hash:
                    errors.append(f"[{group_name} TAMPERED] {rel} (expected {expected_hash[:12]}, got {actual[:12]})")

    # Guard 2: Verify ALL L0 additive-only files did not delete/mutate existing lines
    for rel, info in manifest["additive_l0"].items():
        p = WORK_ROOT / rel
        if not p.exists():
            errors.append(f"[L0 MISSING] {rel}")
            continue
        new_lines = p.read_text(encoding="utf-8").splitlines()
        removed = verify_additive_only(rel, info["orig_lines"], new_lines)
        if removed:
            errors.append(f"[L0 ADDITIVE VIOLATION] {rel} removed/mutated {len(removed)} line(s): {removed[0]!r}")

    if errors:
        print("[RETURN REJECTED] Guardrail violations detected:", file=sys.stderr)
        for e in errors:
            print(f"  - {e}", file=sys.stderr)
        return 2

    # Collect files to return (writable + L0 + new files)
    new_files = find_new_files(manifest)
    return_list = list(manifest["borrowed"]) + list(manifest["additive_l0"].keys()) + new_files

    print(f"[RETURN CHECK OK] Read-only & L0 additive-only guards passed.")
    print(f"  Files to intake into vault ({len(return_list)}): {return_list}")
    if dry_run:
        print("[DRY-RUN] No files written to vault; workspace preserved.")
        return 0

    for rel in return_list:
        src = WORK_ROOT / rel
        if not src.exists():
            print(f"  [SKIP MISSING] {rel}")
            continue
        dst = VAULT_ROOT / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)
        tag = "NEW" if rel in new_files else "UPDATED"
        print(f"  [{tag}] {rel}")

    # Auto-rebuild API stubs, catalog index, and check audit status
    for script, extra in [
        ("tools/gen_api_stubs.py", []),
        ("tools/librarian.py", ["reindex"]),
        ("tools/audit_tracker.py", ["--status"]),
    ]:
        proc = subprocess.run([sys.executable, str(VAULT_ROOT / script), *extra], cwd=str(VAULT_ROOT), text=True, capture_output=True, encoding="utf-8")
        if proc.stdout.strip():
            print(proc.stdout.strip())
        if proc.returncode != 0:
            print(f"[WARN] {script} exited {proc.returncode}: {proc.stderr.strip()}", file=sys.stderr)

    # Reset workspace back to clean 4-index state
    init_workspace(quiet=True)
    print(f"[RETURN COMPLETE] Vault updated, indexes refreshed, and workspace reset clean.")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Gate Tactics Arena 0-Token Physical Borrow/Return Manager")
    parser.add_argument("--init", action="store_true", help="Initialize clean Borrowed Workspace with 4 permanent RO indexes")
    parser.add_argument("--borrow", nargs="*", help="Writable files to borrow into workspace")
    parser.add_argument("--ro", nargs="*", help="Read-only dependency files to lock into workspace")
    parser.add_argument("--l0", nargs="*", help="L0 contract files (additive-only write allowed)")
    parser.add_argument("--spec", nargs="*", help="Spec files or librarian slice IDs (e.g. wiki:01:sec_01)")
    parser.add_argument("--status", action="store_true", help="Show current borrowed workspace status")
    parser.add_argument("--return", dest="do_return", action="store_true", help="Verify guards, intake files to vault, refresh indexes, and clean workspace")
    parser.add_argument("--dry-run", action="store_true", help="Used with --return to validate guards without writing to vault")
    parser.add_argument("--clean", action="store_true", help="Discard workspace edits and reset to clean 4-index state")
    args = parser.parse_args()

    if args.init or args.clean:
        init_workspace(quiet=False)
        return 0
    if args.status:
        return cmd_status()
    if args.do_return:
        return cmd_return(dry_run=args.dry_run)
    if args.borrow or args.ro or args.l0 or args.spec:
        return cmd_borrow(args)

    parser.print_help()
    return 0


if __name__ == "__main__":
    sys.exit(main())

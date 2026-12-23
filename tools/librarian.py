"""0-Token Collection Librarian (index/reindex, search, borrow, update) with
hard path/extension locks and automatic audit_tracker DIRTY propagation.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CATALOG_MD = ROOT / "docs_wiki" / "CATALOG.md"
INDEX_JSON = ROOT / "docs_wiki" / ".librarian_index.json"

ALLOWED_EXTS = {".md", ".txt", ".json"}
FORBIDDEN_EXTS = {".py", ".js", ".mjs", ".ts", ".html", ".css", ".bat"}
ALLOWED_ROOTS = [
    ROOT / "docs_wiki" / "books",
    ROOT / "web" / "data" / "skills",
    ROOT / "web" / "data" / "monsters",
    ROOT / "web" / "data" / "events",
    ROOT / "web" / "data" / "ghosts",
    ROOT / "web" / "data" / "arena",
]


def ensure_collection_path(path: Path) -> None:
    rp = path.resolve()
    ext = rp.suffix.lower()
    if ext in FORBIDDEN_EXTS or ext not in ALLOWED_EXTS:
        raise SystemExit(f"[LIBRARIAN LOCK] Forbidden extension '{ext}': {rp}")
    if not any(rp == r.resolve() or r.resolve() in rp.parents for r in ALLOWED_ROOTS):
        raise SystemExit(f"[LIBRARIAN LOCK] Path outside collection whitelist: {rp}")


def sha16(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]


def rel_posix(path: Path) -> str:
    return path.resolve().relative_to(ROOT.resolve()).as_posix()


def build_index() -> dict:
    entries: dict[str, dict] = {}

    # 1. Skills JSON (web/data/skills/all_90_skills.json -> sk_XXX_Y)
    sk_path = ROOT / "web" / "data" / "skills" / "all_90_skills.json"
    if sk_path.exists():
        ensure_collection_path(sk_path)
        data = json.loads(sk_path.read_text(encoding="utf-8"))
        for idx, sk in enumerate(data.get("skills", [])):
            sid = sk.get("id")
            if not sid:
                continue
            title = f"{sk.get('code','')} 【{sk.get('name','')}】({sk.get('ap','?')}AP/CD{sk.get('cd','?')}/距{sk.get('range','?')})"
            entries[sid] = {
                "id": sid,
                "kind": "json_array_item",
                "file": rel_posix(sk_path),
                "array_key": "skills",
                "item_key": "id",
                "item_val": sid,
                "title": title,
            }

    # 2. Monsters JSON (web/data/monsters/*.json -> mon:<stem>:<id>)
    mon_dir = ROOT / "web" / "data" / "monsters"
    if mon_dir.exists():
        for mp in sorted(mon_dir.glob("*.json")):
            ensure_collection_path(mp)
            data = json.loads(mp.read_text(encoding="utf-8"))
            for m in data.get("monsters", []):
                mid = m.get("id")
                if not mid:
                    continue
                eid = f"mon:{mp.stem}:{mid}"
                entries[eid] = {
                    "id": eid,
                    "kind": "json_array_item",
                    "file": rel_posix(mp),
                    "array_key": "monsters",
                    "item_key": "id",
                    "item_val": mid,
                    "title": f"{mp.stem} {m.get('name', mid)} ({m.get('tier', m.get('role', ''))})",
                }

    # 3. Events JSON (web/data/events/**/*.json -> evt:<event_id>)
    evt_dir = ROOT / "web" / "data" / "events"
    if evt_dir.exists():
        for ep in sorted(evt_dir.rglob("*.json")):
            if ep.name == "manifest.json":
                continue
            ensure_collection_path(ep)
            data = json.loads(ep.read_text(encoding="utf-8"))
            ev_id = data.get("event_id") or data.get("id") or ep.stem
            eid = f"evt:{ev_id}"
            entries[eid] = {
                "id": eid,
                "kind": "json_file",
                "file": rel_posix(ep),
                "title": f"{data.get('title', ev_id)} ({ep.parent.name})",
            }

    # 4. Ghosts & Arena JSON (whole-file or squad items)
    for sub in ("ghosts", "arena"):
        sdir = ROOT / "web" / "data" / sub
        if not sdir.exists():
            continue
        for gp in sorted(sdir.glob("*.json")):
            ensure_collection_path(gp)
            eid = f"data:{sub}:{gp.stem}"
            entries[eid] = {
                "id": eid,
                "kind": "json_file",
                "file": rel_posix(gp),
                "title": f"{sub}/{gp.name}",
            }

    # 5. Wiki Markdown books (docs_wiki/books/01..10_*.md -> wiki:<book_num>:sec_<nn>)
    books_dir = ROOT / "docs_wiki" / "books"
    if books_dir.exists():
        for bp in sorted(books_dir.glob("*.md")):
            if bp.name.startswith("00_"):
                continue  # 00_system_overview.md is in permanent whitelist
            ensure_collection_path(bp)
            bnum = bp.name.split("_", 1)[0]
            lines = bp.read_text(encoding="utf-8").splitlines()
            sec_starts: list[tuple[int, str]] = []
            for i, line in enumerate(lines):
                if re.match(r"^##\s+", line):
                    sec_starts.append((i, line.lstrip("#").strip()))
            if not sec_starts:
                eid = f"wiki:{bnum}:all"
                entries[eid] = {
                    "id": eid,
                    "kind": "md_section",
                    "file": rel_posix(bp),
                    "start_line": 1,
                    "end_line": len(lines),
                    "heading": bp.stem,
                    "title": f"{bp.stem} (L1-L{len(lines)})",
                }
            else:
                if sec_starts[0][0] > 0:
                    eid = f"wiki:{bnum}:sec_00"
                    entries[eid] = {
                        "id": eid,
                        "kind": "md_section",
                        "file": rel_posix(bp),
                        "start_line": 1,
                        "end_line": sec_starts[0][0],
                        "heading": "HEADER",
                        "title": f"{bp.stem} 檔頭 (L1-L{sec_starts[0][0]})",
                    }
                for si, (st, hd) in enumerate(sec_starts):
                    en = sec_starts[si + 1][0] if si + 1 < len(sec_starts) else len(lines)
                    eid = f"wiki:{bnum}:sec_{si + 1:02d}"
                    entries[eid] = {
                        "id": eid,
                        "kind": "md_section",
                        "file": rel_posix(bp),
                        "start_line": st + 1,
                        "end_line": en,
                        "heading": hd,
                        "title": f"{hd} (L{st + 1}-L{en})",
                    }

    return {"version": "1.0", "count": len(entries), "entries": entries}


def write_catalog(index_data: dict) -> None:
    INDEX_JSON.write_text(
        json.dumps(index_data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    entries = index_data["entries"]
    lines = [
        "# 館藏簡易總目錄（CATALOG｜常駐白名單直讀）",
        "",
        f"> 由 `python tools/librarian.py reindex` 自動產生，共 **{len(entries)}** 筆館藏 ID。",
        "> 用法：`python tools/librarian.py search <關鍵字>` ➔ `borrow <ID>` ➔ `update <ID> --hash <HASH> --file <PATCH>`。",
        "",
    ]
    groups = [
        ("一、百科分冊章節（docs_wiki/books/01–10）", lambda k: k.startswith("wiki:")),
        ("二、90 技能條目（web/data/skills/all_90_skills.json）", lambda k: k.startswith("sk_")),
        ("三、魔物條目（web/data/monsters/*.json）", lambda k: k.startswith("mon:")),
        ("四、探索事件（web/data/events/**/*.json）", lambda k: k.startswith("evt:")),
        ("五、幽靈隊與競技場資料（web/data/ghosts, arena）", lambda k: k.startswith("data:")),
    ]
    for gtitle, pred in groups:
        items = [v for k, v in entries.items() if pred(k)]
        if not items:
            continue
        lines.append(f"## {gtitle}（{len(items)}）")
        for it in items:
            lines.append(f"- `{it['id']}` | `{it['file']}` | {it['title']}")
        lines.append("")
    CATALOG_MD.write_text("\n".join(lines), encoding="utf-8")


def load_index() -> dict:
    if not INDEX_JSON.exists():
        idx = build_index()
        write_catalog(idx)
        return idx
    return json.loads(INDEX_JSON.read_text(encoding="utf-8"))


def read_entry_content(entry: dict) -> str:
    fp = ROOT / entry["file"]
    ensure_collection_path(fp)
    kind = entry["kind"]
    if kind == "json_array_item":
        data = json.loads(fp.read_text(encoding="utf-8"))
        arr = data.get(entry["array_key"], [])
        for it in arr:
            if it.get(entry["item_key"]) == entry["item_val"]:
                return json.dumps(it, ensure_ascii=False, indent=2)
        raise SystemExit(f"Item {entry['item_val']} not found in {entry['file']}")
    if kind == "json_file":
        return fp.read_text(encoding="utf-8")
    if kind == "md_section":
        lines = fp.read_text(encoding="utf-8").splitlines()
        s = max(0, entry["start_line"] - 1)
        e = min(len(lines), entry["end_line"])
        return "\n".join(lines[s:e])
    raise SystemExit(f"Unknown entry kind: {kind}")


def trigger_audit_tracker() -> None:
    sys.path.insert(0, str(ROOT / "tools"))
    import audit_tracker

    data = audit_tracker.load_ledger()
    newly_dirty = audit_tracker.refresh_dirty(data)
    if newly_dirty:
        audit_tracker.save_ledger(data)
        print(f"[AUDIT] Propagated DIRTY -> {', '.join(newly_dirty)}")
    else:
        print("[AUDIT] Zone status checked (no newly DIRTY verified zones).")


def cmd_reindex() -> None:
    idx = build_index()
    write_catalog(idx)
    print(f"Indexed {idx['count']} collection items -> {rel_posix(CATALOG_MD)}")


def cmd_search(keyword: str) -> None:
    idx = load_index()
    kw = keyword.lower()
    hits = []
    for eid, entry in idx["entries"].items():
        if kw in eid.lower() or kw in entry["title"].lower():
            hits.append(entry)
            continue
        try:
            content = read_entry_content(entry)
            if kw in content.lower():
                hits.append(entry)
        except SystemExit:
            continue
    print(f"Search '{keyword}': {len(hits)} hit(s)")
    for h in hits[:40]:
        print(f"  {h['id']} | {h['file']} | {h['title']}")
    if len(hits) > 40:
        print(f"  ... ({len(hits) - 40} more)")


def cmd_borrow(eid: str) -> None:
    idx = load_index()
    entry = idx["entries"].get(eid)
    if not entry:
        raise SystemExit(f"Unknown collection ID: {eid} (run `librarian.py reindex` or check CATALOG.md)")
    content = read_entry_content(entry)
    h = sha16(content)
    print(f"=== BORROW {eid} | FILE: {entry['file']} | HASH: {h} ===")
    print(content)
    print(f"=== END {eid} | HASH: {h} ===")


def cmd_update(eid: str, expected_hash: str, patch_file: str | None, use_stdin: bool) -> None:
    idx = load_index()
    entry = idx["entries"].get(eid)
    if not entry:
        raise SystemExit(f"Unknown collection ID: {eid}")
    current = read_entry_content(entry)
    cur_hash = sha16(current)
    if cur_hash != expected_hash:
        raise SystemExit(
            f"[HASH MISMATCH] {eid}: expected {expected_hash}, current is {cur_hash}. Re-borrow before updating."
        )

    if use_stdin:
        new_text = sys.stdin.read()
    elif patch_file:
        new_text = Path(patch_file).read_text(encoding="utf-8")
    else:
        raise SystemExit("Must pass --file <path> or --stdin")

    fp = ROOT / entry["file"]
    ensure_collection_path(fp)
    kind = entry["kind"]

    if kind == "json_array_item":
        new_obj = json.loads(new_text)
        if not isinstance(new_obj, dict) or new_obj.get(entry["item_key"]) != entry["item_val"]:
            raise SystemExit(
                f"[JSON GUARD] Updated object must keep {entry['item_key']} == {entry['item_val']}"
            )
        data = json.loads(fp.read_text(encoding="utf-8"))
        arr = data.get(entry["array_key"], [])
        replaced = False
        for i, it in enumerate(arr):
            if it.get(entry["item_key"]) == entry["item_val"]:
                arr[i] = new_obj
                replaced = True
                break
        if not replaced:
            raise SystemExit(f"Target item {entry['item_val']} vanished from {entry['file']}")
        fp.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    elif kind == "json_file":
        parsed = json.loads(new_text)
        fp.write_text(json.dumps(parsed, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    elif kind == "md_section":
        lines = fp.read_text(encoding="utf-8").splitlines()
        s = max(0, entry["start_line"] - 1)
        e = min(len(lines), entry["end_line"])
        new_lines = new_text.rstrip("\n").splitlines()
        updated = lines[:s] + new_lines + lines[e:]
        fp.write_text("\n".join(updated) + "\n", encoding="utf-8")
    else:
        raise SystemExit(f"Unsupported kind: {kind}")

    # Refresh index & trigger audit_tracker DIRTY propagation
    new_idx = build_index()
    write_catalog(new_idx)
    new_hash = sha16(read_entry_content(new_idx["entries"][eid]))
    print(f"UPDATED {eid} ({entry['file']}) | OLD: {cur_hash} -> NEW: {new_hash}")
    trigger_audit_tracker()


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description="Gate Tactics Arena Collection Librarian")
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("index", help="Build CATALOG.md and internal index")
    sub.add_parser("reindex", help="Alias for index")
    p_s = sub.add_parser("search", help="Search keyword across collection, return IDs only")
    p_s.add_argument("keyword")
    p_b = sub.add_parser("borrow", help="Borrow a single collection fragment and its hash")
    p_b.add_argument("id")
    p_u = sub.add_parser("update", help="Update a borrowed fragment with hash lock")
    p_u.add_argument("id")
    p_u.add_argument("--hash", required=True, dest="expected_hash")
    p_u.add_argument("--file", dest="patch_file")
    p_u.add_argument("--stdin", action="store_true", dest="use_stdin")

    args = parser.parse_args()
    if args.cmd in ("index", "reindex"):
        cmd_reindex()
    elif args.cmd == "search":
        cmd_search(args.keyword)
    elif args.cmd == "borrow":
        cmd_borrow(args.id)
    elif args.cmd == "update":
        cmd_update(args.id, args.expected_hash, args.patch_file, args.use_stdin)


if __name__ == "__main__":
    main()

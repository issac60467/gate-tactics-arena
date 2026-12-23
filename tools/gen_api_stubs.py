"""0-Token API Stub Generator -> docs_wiki/API_STUBS.md
Extracts exported functions/constants and class method signatures with 1-line comments
so upper-layer tasks never need to read full lower-layer source files.
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_MD = ROOT / "docs_wiki" / "API_STUBS.md"

JS_TARGETS = [
    "web/js/hex_engine.js",
    "web/js/formulas.js",
    "web/js/forge_engine.js",
    "web/js/skills_talents.js",
    "web/js/player_legality.js",
    "web/js/dispatch_engine.js",
    "web/js/combat_engine.js",
    "web/js/vfx_engine.js",
]

PY_TARGETS = [
    "engine/schemas.py",
    "engine/constants.py",
    "engine/hex_math.py",
    "engine/los_pathing.py",
]


def grab_prev_comment(lines: list[str], idx: int) -> str:
    if idx <= 0:
        return ""
    prev = lines[idx - 1].strip()
    if prev.startswith("/**") and prev.endswith("*/"):
        return prev[3:-2].strip()
    if prev.startswith("//"):
        return prev[2:].strip()
    if prev.startswith("*/") and idx >= 2:
        for k in range(idx - 2, max(-1, idx - 6), -1):
            t = lines[k].strip().lstrip("/*").strip()
            if t:
                return t
    return ""


def extract_js(path: Path) -> list[str]:
    lines = path.read_text(encoding="utf-8").splitlines()
    out: list[str] = []
    in_class: str | None = None
    for i, raw in enumerate(lines):
        m_cls = re.match(r"^export\s+class\s+(\w+)", raw)
        if m_cls:
            in_class = m_cls.group(1)
            c = grab_prev_comment(lines, i)
            out.append(f"- `class {in_class}` (L{i + 1})" + (f" — {c}" if c else ""))
            continue
        m_fn = re.match(r"^export\s+(?:async\s+)?function\s+(\w+\s*\([^)]*\))", raw)
        if m_fn:
            in_class = None
            c = grab_prev_comment(lines, i)
            out.append(f"- `function {m_fn.group(1)}` (L{i + 1})" + (f" — {c}" if c else ""))
            continue
        m_const = re.match(r"^export\s+const\s+([A-Z0-9_]+)\s*=", raw)
        if m_const:
            out.append(f"- `const {m_const.group(1)}` (L{i + 1})")
            continue
        if in_class:
            m_meth = re.match(r"^  (?:async\s+)?(\w+\s*\([^)]{0,90}\))\s*\{", raw)
            if m_meth:
                sig = m_meth.group(1)
                name = sig.split("(", 1)[0].strip()
                if name not in ("if", "for", "while", "switch", "catch"):
                    c = grab_prev_comment(lines, i)
                    out.append(f"  * `{in_class}.{sig}` (L{i + 1})" + (f" — {c[:70]}" if c else ""))
    return out


def extract_py(path: Path) -> list[str]:
    lines = path.read_text(encoding="utf-8").splitlines()
    out: list[str] = []
    for i, raw in enumerate(lines):
        m_cls = re.match(r"^class\s+(\w+[^:]*):", raw)
        if m_cls:
            out.append(f"- `class {m_cls.group(1)}` (L{i + 1})")
            continue
        m_def = re.match(r"^def\s+(\w+\s*\([^)]*\)(?:\s*->\s*[^:]+)?):", raw)
        if m_def:
            doc = ""
            if i + 1 < len(lines) and '"""' in lines[i + 1]:
                doc = lines[i + 1].strip().strip('"').strip()
            out.append(f"- `def {m_def.group(1)}` (L{i + 1})" + (f" — {doc[:70]}" if doc else ""))
    return out


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    parts = [
        "# API 簽章地圖（API_STUBS｜常駐白名單直讀）",
        "",
        "> 由 `python tools/gen_api_stubs.py` 自動產生。跨層開發時優先查閱本表，避免全文讀取下層實作。",
        "",
    ]
    total = 0
    for rel in JS_TARGETS:
        p = ROOT / rel
        if not p.exists():
            continue
        items = extract_js(p)
        total += len(items)
        parts.append(f"## `{rel}`（{len(items)}）")
        parts.extend(items)
        parts.append("")
    for rel in PY_TARGETS:
        p = ROOT / rel
        if not p.exists():
            continue
        items = extract_py(p)
        total += len(items)
        parts.append(f"## `{rel}`（{len(items)}）")
        parts.extend(items)
        parts.append("")
    OUT_MD.write_text("\n".join(parts), encoding="utf-8")
    print(f"Generated {OUT_MD.relative_to(ROOT).as_posix()} ({total} signatures)")


if __name__ == "__main__":
    main()

"""0-Token Audit Zones SHA-256 Tracker & Downstream DIRTY Propagator."""
from __future__ import annotations

import argparse
import datetime
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LEDGER_PATH = ROOT / "audit_zones.json"


def sha256_file(path: Path) -> str:
    if not path.exists():
        return "MISSING"
    h = hashlib.sha256()
    h.update(path.read_bytes())
    return h.hexdigest()[:16]


def load_ledger() -> dict:
    return json.loads(LEDGER_PATH.read_text(encoding="utf-8"))


def save_ledger(data: dict) -> None:
    LEDGER_PATH.write_text(
        json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )


def refresh_dirty(data: dict) -> list[str]:
    zones = data["zones"]
    newly_dirty: list[str] = []
    for zid, z in zones.items():
        if z["status"] == "VERIFIED":
            current = {f: sha256_file(ROOT / f) for f in z["files"]}
            if current != z.get("hashes", {}):
                z["status"] = "DIRTY"
                newly_dirty.append(zid)
    changed = True
    while changed:
        changed = False
        for zid, z in zones.items():
            if z["status"] == "VERIFIED":
                if any(zones[dep]["status"] != "VERIFIED" for dep in z["depends_on"]):
                    z["status"] = "DIRTY"
                    newly_dirty.append(zid)
                    changed = True
    return newly_dirty


def main() -> None:
    parser = argparse.ArgumentParser(description="Gate Tactics Arena Audit Zone Tracker")
    parser.add_argument("--status", action="store_true", help="Refresh hashes and print status")
    parser.add_argument("--verify", metavar="ZONE_ID", help="Mark a zone VERIFIED with current hashes")
    args = parser.parse_args()

    data = load_ledger()
    newly_dirty = refresh_dirty(data)

    if args.verify:
        zid = args.verify
        if zid not in data["zones"]:
            raise SystemExit(f"Unknown zone: {zid}")
        z = data["zones"][zid]
        z["hashes"] = {f: sha256_file(ROOT / f) for f in z["files"]}
        z["status"] = "VERIFIED"
        z["verified_at"] = datetime.datetime.now().isoformat(timespec="seconds")
        refresh_dirty(data)
        save_ledger(data)
        print(f"VERIFIED {zid} at {z['verified_at']}")
    elif newly_dirty:
        save_ledger(data)

    for zid, z in data["zones"].items():
        missing = [f for f in z["files"] if not (ROOT / f).exists()]
        miss_note = f" (missing: {len(missing)})" if missing else ""
        print(f"[{z['status']:9s}] {zid:9s} | {z['name']}{miss_note}")


if __name__ == "__main__":
    main()

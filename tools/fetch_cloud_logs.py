#!/usr/bin/env python3
"""
fetch_cloud_logs.py — 0-Token helper to fetch recent anonymized battle_logs from Supabase
Usage: python tools/fetch_cloud_logs.py [limit]
"""
import json
import sys
import urllib.error
import urllib.request

SUPABASE_REST_URL = "https://tyrjnggvyeerzgoupgrn.supabase.co/rest/v1"
SUPABASE_ANON_KEY = "sb_publishable_TO_Ss_-y2mT2GenjGxLXSw_-FGzS7T2"


def main():
    limit = int(sys.argv[1]) if len(sys.argv) > 1 else 5
    url = f"{SUPABASE_REST_URL}/battle_logs?order=created_at.desc&limit={limit}"
    req = urllib.request.Request(
        url,
        headers={
            "apikey": SUPABASE_ANON_KEY,
            "Authorization": f"Bearer {SUPABASE_ANON_KEY}",
        },
    )
    try:
        raw = urllib.request.urlopen(req, timeout=10).read().decode("utf-8")
        rows = json.loads(raw)
        print(f"Fetched {len(rows)} battle_logs row(s):")
        for idx, r in enumerate(rows, 1):
            print(
                f"  [{idx}] {r.get('created_at','')} | ver={r.get('version','')} | "
                f"stage={r.get('stage_label','')} | winner={r.get('winner','')} | "
                f"cycles={r.get('cycles',0)} turns={r.get('turns',0)}"
            )
            payload = r.get("payload") or {}
            allies = [f"{a.get('name')}({a.get('hp')}/{a.get('maxHp')})" for a in payload.get("allies", [])]
            enemies = [f"{e.get('name')}({e.get('hp')}/{e.get('maxHp')})" for e in payload.get("enemies", [])]
            if allies:
                print(f"      Allies : {', '.join(allies)}")
            if enemies:
                print(f"      Enemies: {', '.join(enemies)}")
    except urllib.error.HTTPError as e:
        print(f"HTTP {e.code}: {e.reason} (Check if SELECT RLS policy is enabled on public.battle_logs)")
        sys.exit(1)


if __name__ == "__main__":
    main()

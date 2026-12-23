import difflib
import http.server
import json
import os
import re
import socketserver
from datetime import datetime

ROOT_DIR = os.path.dirname(os.path.abspath(__file__))
WEB_DIR = os.path.join(ROOT_DIR, "web")
LOG_DIR = os.path.join(ROOT_DIR, "logs")
TELEMETRY_FILE = os.path.join(LOG_DIR, "playtest_telemetry.jsonl")
WIKI_DIR = os.path.join(ROOT_DIR, "docs_wiki")
WIKI_BOOKS_DIR = os.path.join(WIKI_DIR, "books")
WIKI_CHANGELOG_FILE = os.path.join(WIKI_DIR, "changelog.json")
PORT = 8770


def _read_changelog():
    if not os.path.exists(WIKI_CHANGELOG_FILE):
        return []
    try:
        with open(WIKI_CHANGELOG_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
            return data if isinstance(data, list) else []
    except Exception:
        return []


def _write_changelog(entries):
    os.makedirs(WIKI_DIR, exist_ok=True)
    with open(WIKI_CHANGELOG_FILE, "w", encoding="utf-8", newline="\n") as f:
        json.dump(entries, f, ensure_ascii=False, indent=2)


def _extract_compact_diff(old_lines, new_lines):
    sm = difflib.SequenceMatcher(None, old_lines, new_lines)
    before_chunks = []
    after_chunks = []
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == "equal":
            continue
        if i1 < i2:
            before_chunks.extend(old_lines[i1:i2])
        if j1 < j2:
            after_chunks.extend(new_lines[j1:j2])
    return "\n".join(before_chunks).strip(), "\n".join(after_chunks).strip()


def _safe_book_path(filename):
    if not filename or os.path.basename(filename) != filename or not filename.endswith(".md"):
        return None
    full = os.path.join(WIKI_BOOKS_DIR, filename)
    return full if os.path.isfile(full) else None


class GateDevHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=WEB_DIR, **kwargs)

    def log_message(self, format, *args):
        # Silence console logging so pythonw background server never blocks on stdout/stderr pipe
        return

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        super().end_headers()

    def log_message(self, format, *args):
        # Keep console quiet except errors
        pass

    def _send_json(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path in ("/wiki", "/wiki/"):
            idx_path = os.path.join(WIKI_DIR, "index.html")
            if not os.path.isfile(idx_path):
                self.send_response(404)
                self.end_headers()
                return
            with open(idx_path, "rb") as f:
                raw = f.read()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)
            return

        if path == "/api/wiki/books":
            books = []
            if os.path.isdir(WIKI_BOOKS_DIR):
                for fn in sorted(os.listdir(WIKI_BOOKS_DIR)):
                    if not fn.endswith(".md"):
                        continue
                    fp = os.path.join(WIKI_BOOKS_DIR, fn)
                    if not os.path.isfile(fp):
                        continue
                    with open(fp, "r", encoding="utf-8") as f:
                        content = f.read()
                    first_line = content.lstrip().split("\n", 1)[0]
                    m = re.match(r"^#\s+(.*)$", first_line)
                    title = m.group(1).strip() if m else fn[:-3]
                    books.append({
                        "file": fn,
                        "title": title,
                        "size": os.path.getsize(fp),
                        "content": content,
                    })
            self._send_json({"books": books})
            return

        if path == "/api/wiki/changelog":
            self._send_json({"entries": _read_changelog()})
            return

        if path == "/api/sandbox/list":
            sdir = os.path.join(LOG_DIR, "sandbox_tests")
            files = []
            if os.path.isdir(sdir):
                for fn in sorted(os.listdir(sdir), reverse=True):
                    if fn.endswith(".md"):
                        fp = os.path.join(sdir, fn)
                        files.append({"file": fn, "size": os.path.getsize(fp)})
            self._send_json({"files": files[:30]})
            return

        if path == "/api/guild_trace/list":
            tdir = os.path.join(LOG_DIR, "guild_sim_trace")
            files = []
            if os.path.isdir(tdir):
                for fn in sorted(os.listdir(tdir), reverse=True):
                    if fn.endswith(".jsonl") or fn.endswith(".json"):
                        fp = os.path.join(tdir, fn)
                        files.append({"file": fn, "size": os.path.getsize(fp)})
            self._send_json({"files": files[:30]})
            return

        super().do_GET()

    def do_POST(self):
        path = self.path.split("?", 1)[0]
        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(length).decode("utf-8") if length > 0 else "{}"

        if path == "/api/telemetry":
            try:
                payload = json.loads(raw)
                payload["recorded_at"] = datetime.now().isoformat(timespec="seconds")
                os.makedirs(LOG_DIR, exist_ok=True)
                with open(TELEMETRY_FILE, "a", encoding="utf-8") as f:
                    f.write(json.dumps(payload, ensure_ascii=False) + "\n")
                self.send_response(204)
                self.end_headers()
            except Exception:
                self.send_response(400)
                self.end_headers()
            return

        if path == "/api/wiki/save_section":
            try:
                payload = json.loads(raw)
                fname = payload.get("file", "")
                fp = _safe_book_path(fname)
                if not fp:
                    self._send_json({"error": "Invalid book file"}, 400)
                    return
                start_line = int(payload.get("start_line", -1))
                end_line = int(payload.get("end_line", -1))
                new_text = str(payload.get("new_text", "")).replace("\r\n", "\n")
                section_path = str(payload.get("section_path", "")).strip() or "未命名段落"
                note = str(payload.get("note", "")).strip()

                with open(fp, "r", encoding="utf-8") as f:
                    all_lines = f.read().replace("\r\n", "\n").split("\n")

                if start_line < 0 or end_line < start_line or end_line >= len(all_lines):
                    self._send_json({"error": "Section line range out of bounds"}, 400)
                    return

                old_slice = all_lines[start_line:end_line + 1]
                new_slice = new_text.split("\n")
                before_diff, after_diff = _extract_compact_diff(old_slice, new_slice)

                updated_lines = all_lines[:start_line] + new_slice + all_lines[end_line + 1:]
                with open(fp, "w", encoding="utf-8", newline="\n") as f:
                    f.write("\n".join(updated_lines))

                entry = None
                if before_diff or after_diff:
                    entries = _read_changelog()
                    now = datetime.now()
                    day_prefix = f"chg_{now.strftime('%Y%m%d')}_"
                    today_count = sum(1 for e in entries if str(e.get("id", "")).startswith(day_prefix))
                    entry = {
                        "id": f"{day_prefix}{today_count + 1:03d}",
                        "timestamp": now.strftime("%Y-%m-%d %H:%M"),
                        "file": fname,
                        "section": section_path,
                        "before": before_diff,
                        "after": after_diff,
                        "note": note,
                        "code_synced": False,
                        "web_synced": False,
                    }
                    entries.append(entry)
                    _write_changelog(entries)

                self._send_json({"ok": True, "entry": entry})
            except Exception as e:
                self._send_json({"error": str(e)}, 500)
            return

        if path == "/api/wiki/changelog_status":
            try:
                payload = json.loads(raw)
                cid = payload.get("id")
                entries = _read_changelog()
                target = next((e for e in entries if e.get("id") == cid), None)
                if not target:
                    self._send_json({"error": "Entry not found"}, 404)
                    return
                if "code_synced" in payload:
                    target["code_synced"] = bool(payload["code_synced"])
                if "web_synced" in payload:
                    target["web_synced"] = bool(payload["web_synced"])
                _write_changelog(entries)
                self._send_json({"ok": True, "entry": target})
            except Exception as e:
                self._send_json({"error": str(e)}, 500)
            return

        if path == "/api/sandbox/live":
            try:
                payload = json.loads(raw)
                sdir = os.path.join(LOG_DIR, "sandbox_tests")
                os.makedirs(sdir, exist_ok=True)
                fpath = os.path.join(sdir, "LIVE_LATEST.md")
                markdown = str(payload.get("markdown", ""))
                with open(fpath, "w", encoding="utf-8") as f:
                    f.write(markdown)
                self._send_json({"ok": True, "file": "LIVE_LATEST.md", "path": fpath})
            except Exception as e:
                self._send_json({"error": str(e)}, 500)
            return

        if path == "/api/sandbox/save_log":
            try:
                payload = json.loads(raw)
                sdir = os.path.join(LOG_DIR, "sandbox_tests")
                os.makedirs(sdir, exist_ok=True)
                stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
                raw_tag = str(payload.get("tag", "test")).strip()
                safe_tag = re.sub(r"[^0-9A-Za-z\u4e00-\u9fff_-]+", "_", raw_tag)[:28] or "test"
                fname = f"test_{stamp}_{safe_tag}.md"
                fpath = os.path.join(sdir, fname)
                markdown = str(payload.get("markdown", ""))
                with open(fpath, "w", encoding="utf-8") as f:
                    f.write(markdown)
                self._send_json({"ok": True, "file": fname, "path": fpath})
            except Exception as e:
                self._send_json({"error": str(e)}, 500)
            return

        if path == "/api/guild_trace/append":
            try:
                payload = json.loads(raw)
                entries = payload.get("entries", [])
                if not isinstance(entries, list):
                    entries = [entries]
                tdir = os.path.join(LOG_DIR, "guild_sim_trace")
                os.makedirs(tdir, exist_ok=True)
                day_stamp = datetime.now().strftime("%Y-%m-%d")
                fname = f"trace_{day_stamp}.jsonl"
                fpath = os.path.join(tdir, fname)
                now_iso = datetime.now().isoformat(timespec="seconds")
                with open(fpath, "a", encoding="utf-8") as f:
                    for item in entries:
                        if isinstance(item, dict):
                            rec = {"recorded_at": now_iso, **item}
                        else:
                            rec = {"recorded_at": now_iso, "data": item}
                        f.write(json.dumps(rec, ensure_ascii=False) + "\n")
                self._send_json({"ok": True, "file": fname, "appended": len(entries)})
            except Exception as e:
                self._send_json({"error": str(e)}, 500)
            return

        if path == "/api/guild_trace/export_snapshot":
            try:
                payload = json.loads(raw)
                tdir = os.path.join(LOG_DIR, "guild_sim_trace")
                os.makedirs(tdir, exist_ok=True)
                stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
                fname = f"guild_debug_snapshot_{stamp}.json"
                fpath = os.path.join(tdir, fname)
                with open(fpath, "w", encoding="utf-8") as f:
                    json.dump(payload, f, ensure_ascii=False, indent=2)
                self._send_json({"ok": True, "file": fname, "path": fpath})
            except Exception as e:
                self._send_json({"error": str(e)}, 500)
            return

        self.send_response(404)
        self.end_headers()


class ExclusiveThreadingHTTPServer(http.server.ThreadingHTTPServer):
    allow_reuse_address = False
    daemon_threads = True


if __name__ == "__main__":
    os.makedirs(LOG_DIR, exist_ok=True)
    try:
        httpd = ExclusiveThreadingHTTPServer(("127.0.0.1", PORT), GateDevHandler)
    except OSError:
        # Already running in background — exit cleanly without colliding on port 8770
        raise SystemExit(0)
    with httpd:
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            pass

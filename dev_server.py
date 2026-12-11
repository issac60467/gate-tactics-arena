import http.server
import json
import os
import socketserver
from datetime import datetime

ROOT_DIR = os.path.dirname(os.path.abspath(__file__))
WEB_DIR = os.path.join(ROOT_DIR, "web")
LOG_DIR = os.path.join(ROOT_DIR, "logs")
TELEMETRY_FILE = os.path.join(LOG_DIR, "playtest_telemetry.jsonl")
PORT = 8770


class GateDevHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=WEB_DIR, **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        super().end_headers()

    def log_message(self, format, *args):
        # Keep console quiet except errors
        pass

    def do_POST(self):
        if self.path == "/api/telemetry":
            try:
                length = int(self.headers.get("Content-Length", "0"))
                raw = self.rfile.read(length).decode("utf-8") if length > 0 else "{}"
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
        else:
            self.send_response(404)
            self.end_headers()


if __name__ == "__main__":
    os.makedirs(LOG_DIR, exist_ok=True)
    socketserver.TCPServer.allow_reuse_address = True
    try:
        httpd = socketserver.TCPServer(("127.0.0.1", PORT), GateDevHandler)
    except OSError:
        # Already running in background — exit cleanly
        raise SystemExit(0)
    with httpd:
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            pass

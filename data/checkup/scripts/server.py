# Receives feature records from the check-up analysis page (one JSON object
# per render) and appends them to results.jsonl. GET /done lists the sound
# ids already finished, so the page can resume after reloading itself.
import json, os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
import sys
OUT = os.path.join(HERE, "..", "renders", sys.argv[1] + ".jsonl")
LOG = os.path.join(HERE, "..", "renders", sys.argv[1] + ".log")


def done_ids():
    ids = set()
    if os.path.exists(OUT):
        with open(OUT) as f:
            for line in f:
                try:
                    ids.add(json.loads(line)["id"])
                except Exception:
                    pass
    return ids


class Handler(BaseHTTPRequestHandler):
    def cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def do_OPTIONS(self):
        self.send_response(204)
        self.cors()
        self.end_headers()

    def do_GET(self):
        body = json.dumps(sorted(done_ids())).encode()
        self.send_response(200)
        self.cors()
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        length = int(self.headers.get("Content-Length", 0))
        data = self.rfile.read(length).decode()
        record = json.loads(data)
        with open(OUT, "a") as f:
            f.write(json.dumps(record) + "\n")
        with open(LOG, "a") as f:
            f.write(f"{record['id']} {record.get('elapsed', '')}\n")
        self.send_response(204)
        self.cors()
        self.end_headers()

    def log_message(self, *args):
        pass


ThreadingHTTPServer(("127.0.0.1", 8787), Handler).serve_forever()

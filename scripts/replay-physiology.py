"""Serve synthetic EmotiBit packets to the local dashboard fixture."""
import argparse
from hmac import compare_digest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
from secrets import token_hex
import sys
from threading import Lock, Thread
import time
from types import SimpleNamespace


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--backend", type=Path, required=True, help="Research backend Integration directory")
    parser.add_argument("--participant", required=True, help="Fixture participant ID")
    parser.add_argument("--run", required=True, help="Fixture run ID")
    parser.add_argument("--study-session", help="Top-level study session ID for resumed runs")
    parser.add_argument("--dashboard-port", type=int, default=5173)
    args = parser.parse_args()
    sys.path.insert(0, str(args.backend.resolve()))
    from emotibit_features import RATES_HZ, REQUIRED, Sample
    from emotibit_live_server import LiveEmotiBit

    key = token_hex(16)
    origins = {f"http://{host}:{args.dashboard_port}" for host in ("localhost", "127.0.0.1")}
    lock = Lock()
    channels = {tag: RATES_HZ[tag] for tag in REQUIRED} | {"HR": 1}
    values = dict(PI=100, EA=2, T1=33, AX=0.1, AY=0.2, AZ=1, HR=81)
    live = start = ticks = None
    run, state = args.run, "ready"

    def reset(new_run):
        nonlocal live, start, ticks, run, state
        run, state = new_run, "ready"
        live = LiveEmotiBit(args.participant)
        live.research = SimpleNamespace(context={"active": True, "studySessionId": args.study_session or run}, record_sample=lambda _: None)
        start = time.time() - 121
        live.baseline_start = start
        ticks = dict.fromkeys(channels, 0)

    def snapshot():
        with lock:
            now = time.time()
            if state == "ready":
                for tag, rate in channels.items():
                    ticks[tag] = max(ticks[tag], int(max(0, now - start - 179) * rate))
                    while start + ticks[tag] / rate <= now:
                        live.add(Sample(start + ticks[tag] / rate, tag, values[tag]))
                        ticks[tag] += 1
            live.research.context["active"] = state != "end"
            live.lsl_issue = "no_streams" if state == "disconnect" else None
            packet = live.latest(now)
            packet.update(source="replay", runId=run, hasSkinTemperature=packet["status"] != "disconnected"
                          and packet.get("skinTemperature") is not None)
            return packet

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def respond(self, method):
            origin = self.headers.get("Origin")
            allowed = (self.path == "/api/local/physiology/status" and origin in origins
                       and self.headers.get("Host") == "127.0.0.1:8769")
            if not allowed or (method == "GET" and not compare_digest(
                    self.headers.get("X-ViRLE-Local-Key", "").encode(), key.encode())):
                self.send_response(403)
                self.end_headers()
                return
            body = json.dumps(snapshot(), allow_nan=False).encode() if method == "GET" else b""
            self.send_response(200 if method == "GET" else 204)
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "X-ViRLE-Local-Key")
            self.send_header("Vary", "Origin")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            if body:
                self.wfile.write(body)

        def do_OPTIONS(self):
            self.respond("OPTIONS")

        def do_GET(self):
            self.respond("GET")

    reset(run)
    with ThreadingHTTPServer(("127.0.0.1", 8769), Handler) as server:
        worker = Thread(target=server.serve_forever, daemon=True)
        worker.start()
        print(f"Replay key: {key}", flush=True)
        print("Commands: hold, disconnect, resume, end, switch RUN_ID, quit", flush=True)
        try:
            for line in sys.stdin:
                command, _, value = line.strip().partition(" ")
                with lock:
                    if command in ("hold", "disconnect", "end"):
                        state = command
                    elif command == "resume":
                        reset(run)
                    elif command == "switch" and value:
                        reset(value)
                    elif command == "quit":
                        break
        except KeyboardInterrupt:
            pass
        finally:
            server.shutdown()
            worker.join()


if __name__ == "__main__":
    main()

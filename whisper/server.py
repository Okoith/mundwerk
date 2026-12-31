"""The door to Whisper, only for the app. Needs hardly any memory while nobody records.

GET  /health       says whether the model is loaded and whether it is at work.
POST /transcribe   takes a recording and answers with one line of JSON per event:
                   {"type": "progress", "done", "duration", "seconds"}, all in seconds
                   {"type": "waiting"} now and then, so that a long silence means trouble
                   {"type": "result", "text", "duration", "seconds"}
                   {"type": "error", "code": "unreadable" | "too_long" | "died"}
                   An answer without a result or an error at the end was cut off.
"""

import json
import os
import select
import signal
import subprocess
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

IDLE_SECONDS = float(os.environ.get("IDLE_SECONDS", "300"))
MAX_BYTES = 20 * 1024 * 1024
# Ten minutes of speech take five. Whatever needs this long will not come back.
MAX_WORK_SECONDS = 60 * 60
HEARTBEAT_SECONDS = 10
WORKER = Path(__file__).with_name("worker.py")


def log(text: str) -> None:
    # Never what was said, that is private.
    print(text, flush=True)


def prefer_as_victim() -> None:
    # If memory runs out, this process goes, not the server and nothing else on the machine.
    Path("/proc/self/oom_score_adj").write_text("1000")


class Worker:
    """At most one process with the model. One recording at a time."""

    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.process: subprocess.Popen | None = None
        self.idle_since = time.monotonic()
        self.busy = False
        threading.Thread(target=self._unload_when_idle, daemon=True).start()

    @property
    def is_loaded(self) -> bool:
        return self.process is not None and self.process.poll() is None

    def _unload_when_idle(self) -> None:
        while True:
            time.sleep(min(5, IDLE_SECONDS))
            if not self.lock.acquire(blocking=False):
                continue
            try:
                if self.is_loaded and time.monotonic() - self.idle_since >= IDLE_SECONDS:
                    self.stop()
                    log("Model unloaded")
            finally:
                self.lock.release()

    def _start(self) -> subprocess.Popen:
        if not self.is_loaded:
            self.stop()
            self.process = subprocess.Popen(
                [sys.executable, str(WORKER)],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                preexec_fn=prefer_as_victim,
            )
        return self.process

    def stop(self) -> None:
        if self.process is not None:
            self.process.kill()
            self.process.wait()
            for pipe in (self.process.stdin, self.process.stdout):
                try:
                    pipe.close()
                except OSError:
                    pass
            self.process = None

    def run(self, file: str, hotwords: str, connection, send) -> str:
        """Passes on what the worker says. Returns how it ended."""
        process = self._start()
        try:
            process.stdin.write((json.dumps({"file": file, "hotwords": hotwords}) + "\n").encode())
            process.stdin.flush()
        except OSError:
            self.stop()
            send({"type": "error", "code": "died"})
            return "died"
        deadline = time.monotonic() + MAX_WORK_SECONDS
        pending = b""
        while True:
            ready, _, _ = select.select([process.stdout, connection], [], [], HEARTBEAT_SECONDS)
            if connection in ready:
                # The app says nothing more. If something can be read, it has hung up.
                raise ConnectionError
            if time.monotonic() > deadline:
                self.stop()
                send({"type": "error", "code": "died"})
                return "took too long"
            if not ready:
                send({"type": "waiting"})
                continue
            chunk = os.read(process.stdout.fileno(), 65536)
            if not chunk:
                code = process.wait()
                self.stop()
                send({"type": "error", "code": "died"})
                return f"died ({signal.Signals(-code).name if code < 0 else code})"
            *lines, pending = (pending + chunk).split(b"\n")
            for line in lines:
                event = json.loads(line)
                send(event)
                if event["type"] != "progress":
                    return event.get("code", "done")


worker = Worker()


class Handler(BaseHTTPRequestHandler):
    def do_GET(self) -> None:
        if urlsplit(self.path).path != "/health":
            return self._json(404, {"error": "not_found"})
        self._json(200, {"status": "ok", "loaded": worker.is_loaded, "busy": worker.busy})

    def do_POST(self) -> None:
        address = urlsplit(self.path)
        if address.path != "/transcribe":
            return self._json(404, {"error": "not_found"})
        try:
            size = int(self.headers.get("Content-Length", ""))
        except ValueError:
            return self._json(411, {"error": "length_required"})
        if not 0 < size <= MAX_BYTES:
            return self._json(413, {"error": "size"})
        hotwords = parse_qs(address.query).get("hotwords", [""])[0]
        with tempfile.NamedTemporaryFile() as file:
            left = size
            while left > 0 and (chunk := self.rfile.read(min(left, 65536))):
                file.write(chunk)
                left -= len(chunk)
            if left > 0:
                return
            file.flush()
            # An earlier job whose app has just gone needs a moment to notice that.
            if not worker.lock.acquire(timeout=30):
                return self._json(503, {"error": "busy"})
            started = time.monotonic()
            ending = "cancelled"
            worker.busy = True
            try:
                self.send_response(200)
                self.send_header("Content-Type", "application/x-ndjson")
                self.end_headers()
                self._send({"type": "waiting"})
                ending = worker.run(file.name, hotwords, self.connection, self._send)
            except (ConnectionError, TimeoutError):
                # Nobody waits for the rest, and the next one needs the processor.
                worker.stop()
            finally:
                worker.busy = False
                worker.idle_since = time.monotonic()
                worker.lock.release()
                log(f"Recording with {size // 1024} KB: {ending} after {time.monotonic() - started:.0f} s")

    def _send(self, event: dict) -> None:
        self.wfile.write((json.dumps(event, ensure_ascii=False) + "\n").encode())
        self.wfile.flush()

    def _json(self, status: int, body: dict) -> None:
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *_args) -> None:
        # The address contains nothing secret, but a line per question about the state is too much.
        pass


def main() -> None:
    server = ThreadingHTTPServer((os.environ.get("HOST", "0.0.0.0"), int(os.environ.get("PORT", "8000"))), Handler)
    server.daemon_threads = True

    def shutdown(*_args) -> None:
        worker.stop()
        os._exit(0)

    signal.signal(signal.SIGTERM, shutdown)
    signal.signal(signal.SIGINT, shutdown)
    log("Whisper is ready, the model loads with the first recording")
    server.serve_forever()


if __name__ == "__main__":
    main()

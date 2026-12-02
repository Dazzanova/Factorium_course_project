#!/usr/bin/env python3
import argparse
import json
import re
import subprocess
import sys
import time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit


WEB_ROOT = Path(__file__).resolve().parent
BACKEND_ROOT = WEB_ROOT.parent / "Factorium-2"
DEFAULT_BACKEND = BACKEND_ROOT / "build" / "factorium"
PLOTS_ROOT = BACKEND_ROOT / "benchmarks" / "plots"
MAX_REQUEST_BYTES = 16_384
MAX_U64 = (1 << 64) - 1
MAX_BOUND = 1_000_000
MAX_ITERATIONS = 10_000_000


class FactoriumHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, backend_path, **kwargs):
        self.backend_path = backend_path
        super().__init__(*args, directory=str(WEB_ROOT), **kwargs)

    def translate_path(self, path):
        relative_path = unquote(urlsplit(path).path)
        if relative_path in {"/bench_raw.csv", "/bench_summary.csv"}:
            return str(BACKEND_ROOT / relative_path.lstrip("/"))
        plot_prefix = "/benchmarks/plots/"
        if relative_path.startswith(plot_prefix):
            candidate = (PLOTS_ROOT / relative_path[len(plot_prefix):]).resolve()
            try:
                candidate.relative_to(PLOTS_ROOT.resolve())
            except ValueError:
                return super().translate_path(path)
            return str(candidate)
        return super().translate_path(path)

    def send_json(self, status, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if urlsplit(self.path).path == "/api/health":
            self.send_json(200, {"ok": True, "backend_ready": self.backend_path.is_file()})
            return
        super().do_GET()

    def do_POST(self):
        if urlsplit(self.path).path != "/api/factor":
            self.send_json(404, {"error": "Not found"})
            return

        if self.headers.get_content_type() != "application/json":
            self.send_json(415, {"error": "Content-Type must be application/json"})
            return

        try:
            content_length = int(self.headers.get("Content-Length", ""))
        except ValueError:
            self.send_json(400, {"error": "Invalid Content-Length"})
            return
        if content_length <= 0 or content_length > MAX_REQUEST_BYTES:
            self.send_json(413, {"error": "Request body is empty or too large"})
            return

        try:
            payload = json.loads(self.rfile.read(content_length))
        except (json.JSONDecodeError, UnicodeDecodeError):
            self.send_json(400, {"error": "Request body must contain valid JSON"})
            return
        if not isinstance(payload, dict):
            self.send_json(400, {"error": "Request body must be a JSON object"})
            return

        n = payload.get("n")
        algo = payload.get("algo")
        bound = payload.get("bound")
        iterations = payload.get("iters")
        if not isinstance(n, str) or re.fullmatch(r"[0-9]+", n) is None:
            self.send_json(400, {"error": "n must be a decimal integer string"})
            return
        n_value = int(n)
        if not 2 <= n_value <= MAX_U64:
            self.send_json(400, {"error": "n must be between 2 and 2^64 - 1"})
            return
        if not isinstance(algo, str) or algo not in {"auto", "fermat", "rho", "pminus1"}:
            self.send_json(400, {"error": "Unsupported algorithm"})
            return
        if isinstance(bound, bool) or not isinstance(bound, int) or not 0 <= bound <= MAX_BOUND:
            self.send_json(400, {"error": f"bound must be an integer from 0 to {MAX_BOUND}"})
            return
        if isinstance(iterations, bool) or not isinstance(iterations, int) or not 0 <= iterations <= MAX_ITERATIONS:
            self.send_json(400, {"error": f"iters must be an integer from 0 to {MAX_ITERATIONS}"})
            return
        if not self.backend_path.is_file():
            self.send_json(503, {"error": "Factorium CLI binary is missing", "path": str(self.backend_path)})
            return

        command = [
            str(self.backend_path),
            "factor",
            n,
            "--algo",
            algo,
            "--b",
            str(bound),
            "--iters",
            str(iterations),
            "--json",
        ]
        started = time.perf_counter()
        try:
            completed = subprocess.run(
                command,
                cwd=WEB_ROOT.parent / "Factorium-2",
                capture_output=True,
                text=True,
                timeout=60,
                check=False,
            )
        except subprocess.TimeoutExpired:
            self.send_json(504, {"error": "Factorization timed out", "returncode": 124})
            return
        except OSError as error:
            self.send_json(503, {"error": f"Could not run Factorium CLI: {error}"})
            return

        runtime_ms = round((time.perf_counter() - started) * 1000.0, 3)
        self.send_json(
            200,
            {
                "stdout": completed.stdout,
                "stderr": completed.stderr,
                "returncode": completed.returncode,
                "runtime_ms": runtime_ms,
            },
        )


def main():
    parser = argparse.ArgumentParser(description="Serve Factorium Studio and its local C backend API.")
    parser.add_argument("--host", default="127.0.0.1", help="interface to bind (default: localhost only)")
    parser.add_argument("--port", type=int, default=8000, help="HTTP port (default: 8000)")
    parser.add_argument("--backend", type=Path, default=DEFAULT_BACKEND, help="path to the Factorium CLI binary")
    args = parser.parse_args()

    backend_path = args.backend.expanduser().resolve()
    if not backend_path.is_file():
        print(f"Factorium CLI binary not found: {backend_path}", file=sys.stderr)
        return 1

    handler = partial(FactoriumHandler, backend_path=backend_path)
    try:
        with ThreadingHTTPServer((args.host, args.port), handler) as server:
            print(f"Factorium Studio: http://{args.host}:{args.port}/", flush=True)
            print(f"Factorium CLI: {backend_path}", flush=True)
            server.serve_forever()
    except OSError as error:
        print(f"Could not start Factorium server: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

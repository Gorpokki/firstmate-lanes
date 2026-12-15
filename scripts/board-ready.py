#!/usr/bin/env python3
"""Wait until a freshly started board serves its root page and the expected app bundle on loopback."""
import argparse
import hashlib
import http.client
import http.server
import ipaddress
import json
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

ROOT_MARKER = b'id="root"'
ROOT_LIMIT = 1_000_000
ASSET_LIMIT = 16_000_000
REQUEST_TIMEOUT = 1.0
RETRY_PAUSE = 0.05
# Statuses a reverse proxy or a half-started server returns before the board accepts requests.
TRANSIENT_STATUS = {502, 503, 504}


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect)


def loopback_origin(value):
    split = urllib.parse.urlsplit(value)
    try:
        port = split.port
        host_ok = split.hostname == "localhost" or ipaddress.ip_address(split.hostname or "").is_loopback
    except ValueError:
        host_ok = False
    if split.scheme != "http" or not host_ok or not port or split.username or split.password:
        raise argparse.ArgumentTypeError("origin must be http://<loopback host>:<port>")
    if split.path not in ("", "/") or split.query or split.fragment:
        raise argparse.ArgumentTypeError("origin must not carry a path, query or fragment")
    return f"http://{split.netloc}"


def sha256_hex(value):
    if len(value) != 64 or any(c not in "0123456789abcdef" for c in value):
        raise argparse.ArgumentTypeError("expected a lowercase 64-character SHA-256 hex digest")
    return value


def transport_category(error):
    """Map a transport error to (category, transient); never keep its text."""
    if isinstance(error, urllib.error.URLError) and isinstance(error.reason, BaseException):
        error = error.reason
    if isinstance(error, ConnectionRefusedError):
        return "connection_refused", True
    if isinstance(error, ConnectionResetError):
        return "connection_reset", True
    if isinstance(error, (TimeoutError, socket.timeout)):
        return "timeout", True
    if isinstance(error, http.client.HTTPException):
        return "protocol_error", False
    return "transport_error", False


def fetch(url, limit, timeout):
    """Return (status, body or None when over limit)."""
    request = urllib.request.Request(url, method="GET")
    try:
        response = OPENER.open(request, timeout=timeout)
    except urllib.error.HTTPError as error:
        error.close()
        return error.code, b""
    with response:
        body = response.read(limit + 1)
        return response.status, body if len(body) <= limit else None


def check(probe, status, body, app_sha256):
    if status in TRANSIENT_STATUS:
        return "http_status", True
    if status != 200:
        return "http_status", False
    if body is None:
        return "content_mismatch", False
    if probe == "root" and ROOT_MARKER not in body:
        return "content_mismatch", False
    if probe == "asset" and hashlib.sha256(body).hexdigest() != app_sha256:
        return "content_mismatch", False
    return "ok", False


def attempt(origin, probe, app_sha256, timeout):
    path, limit = ("/", ROOT_LIMIT) if probe == "root" else ("/app.js", ASSET_LIMIT)
    try:
        status, body = fetch(origin + path, limit, timeout)
    except (OSError, http.client.HTTPException) as error:
        return None, *transport_category(error)
    return status, *check(probe, status, body, app_sha256)


def wait_ready(origin, app_sha256, deadline):
    start = time.monotonic()
    end = start + deadline
    attempts = 0
    result = {}
    for probe in ("root", "asset"):
        while True:
            attempts += 1
            status, category, transient = attempt(origin, probe, app_sha256, max(0.01, min(REQUEST_TIMEOUT, end - time.monotonic())))
            result = {"probe": probe, "http": status, "category": category}
            expired = time.monotonic() >= end
            if category == "ok" or not transient or expired:
                break
            time.sleep(min(RETRY_PAUSE, max(0.0, end - time.monotonic())))
        if category != "ok":
            result.update(ready=False, deadline_reached=transient and expired)
            break
    else:
        result.update(ready=True, deadline_reached=False)
    result.update(attempts=attempts, elapsed_ms=round((time.monotonic() - start) * 1000))
    return result


def serve(port, root_body, asset_body, delay):
    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            body = root_body if self.path == "/" else asset_body
            self.send_response(200 if body is not None else 500)
            self.end_headers()
            self.wfile.write(body or b"")

        def log_message(self, *args):
            pass

    time.sleep(delay)
    server = http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


def free_port():
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]


def run_cli(port, digest, deadline):
    args = [sys.executable, __file__, "--origin", f"http://127.0.0.1:{port}", "--app-sha256", digest, "--deadline", str(deadline)]
    done = subprocess.run(args, capture_output=True, text=True, timeout=30)
    return done.returncode, json.loads(done.stdout)


def self_test():
    root, asset = b'<div id="root"></div>', b"synthetic bundle"
    good = hashlib.sha256(asset).hexdigest()
    port = free_port()
    late = threading.Thread(target=lambda: servers.append(serve(port, root, asset, 0.4)))
    servers = []
    late.start()
    code, out = run_cli(port, good, 3)
    late.join()
    assert code == 0 and out["ready"] and out["attempts"] > 2, out
    code, out = run_cli(port, "0" * 64, 3)
    assert code == 1 and out["probe"] == "asset" and out["http"] == 200 and out["category"] == "content_mismatch", out
    assert not out["deadline_reached"] and out["elapsed_ms"] < 1000, out
    servers[0].shutdown()
    servers[0].server_close()
    broken = serve(free_port(), root, None, 0)
    code, out = run_cli(broken.server_address[1], good, 3)
    broken.shutdown()
    broken.server_close()
    assert code == 1 and out["probe"] == "asset" and out["http"] == 500 and not out["deadline_reached"], out
    code, out = run_cli(free_port(), good, 0.3)
    assert code == 1 and out["category"] == "connection_refused" and out["deadline_reached"], out
    assert out["http"] is None and out["elapsed_ms"] < 2000, out
    for origin in ("http://192.0.2.1:80", "http://127.0.0.1", "https://127.0.0.1:1", "http://127.0.0.1:1/x"):
        rejected = subprocess.run([sys.executable, __file__, "--origin", origin, "--app-sha256", good], capture_output=True, timeout=30)
        assert rejected.returncode == 2 and not rejected.stdout, origin
    print("board-ready self-test passed")
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--origin", type=loopback_origin, help="board origin, for example http://127.0.0.1:7777")
    parser.add_argument("--app-sha256", type=sha256_hex, help="SHA-256 of the app.js bytes the board must serve")
    parser.add_argument("--deadline", type=float, default=3.0, help="total seconds to wait (default 3)")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        return self_test()
    if not args.origin or not args.app_sha256 or not 0 < args.deadline <= 60:
        parser.error("--origin, --app-sha256 and a deadline in (0, 60] are required")
    result = wait_ready(args.origin, args.app_sha256, args.deadline)
    print(json.dumps(result, sort_keys=True), flush=True)
    return 0 if result["ready"] else 1


if __name__ == "__main__":
    raise SystemExit(main())

#!/usr/bin/env python3
"""Wait until a freshly started board serves its root page and the expected app bundle on loopback."""
import argparse
import errno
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
# Connection failures a board still starting up can return; every other failure is final.
TRANSIENT_ERRORS = (ConnectionRefusedError, ConnectionResetError, TimeoutError, socket.timeout)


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


def transport_failure(error):
    """Return (detail, transient): the exception class and errno, never its text."""
    if isinstance(error, urllib.error.URLError) and isinstance(error.reason, BaseException):
        error = error.reason
    detail = {"category": "transport_error", "error": type(error).__name__, "errno": getattr(error, "errno", None)}
    return detail, isinstance(error, TRANSIENT_ERRORS)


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
    if status != 200:
        return {"category": "http_status"}
    if body is None:
        return {"category": "content_mismatch"}
    if probe == "root":
        return {"category": "ok" if ROOT_MARKER in body else "mount_marker_missing"}
    if app_sha256 is None:
        return {"category": "ok"}
    digest = hashlib.sha256(body).hexdigest()
    if digest != app_sha256:
        return {"category": "content_mismatch", "observed_sha256": digest}
    return {"category": "ok"}


def attempt(origin, probe, app_sha256, timeout):
    path, limit = ("/", ROOT_LIMIT) if probe == "root" else ("/app.js", ASSET_LIMIT)
    try:
        status, body = fetch(origin + path, limit, timeout)
    except (OSError, http.client.HTTPException) as error:
        detail, transient = transport_failure(error)
        return {"probe": probe, "http": None, **detail}, transient
    return {"probe": probe, "http": status, **check(probe, status, body, app_sha256)}, False


def wait_ready(origin, app_sha256, deadline):
    start = time.monotonic()
    end = start + deadline
    attempts = 0
    for probe in ("root", "asset"):
        while True:
            attempts += 1
            result, transient = attempt(origin, probe, app_sha256, max(0.01, min(REQUEST_TIMEOUT, end - time.monotonic())))
            expired = time.monotonic() >= end
            if result["category"] == "ok" or not transient or expired:
                break
            time.sleep(min(RETRY_PAUSE, max(0.0, end - time.monotonic())))
        if result["category"] != "ok":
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
            self.send_response(200 if body is not None else 503)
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
    args = [sys.executable, __file__, "--origin", f"http://127.0.0.1:{port}", "--deadline", str(deadline)]
    if digest:
        args += ["--app-sha256", digest]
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
    assert code == 0, out
    assert out["ready"] and out["attempts"] > 2, out
    code, out = run_cli(port, "0" * 64, 3)
    assert code == 1, out
    assert out["probe"] == "asset" and out["http"] == 200, out
    assert out["category"] == "content_mismatch" and out["observed_sha256"] == good, out
    assert not out["deadline_reached"], out
    assert out["elapsed_ms"] < 1000, out
    servers[0].shutdown()
    servers[0].server_close()
    bare = serve(free_port(), b"<main></main>", asset, 0)
    code, out = run_cli(bare.server_address[1], good, 3)
    bare.shutdown()
    bare.server_close()
    assert code == 1, out
    assert out["probe"] == "root" and out["category"] == "mount_marker_missing", out
    assert "observed_sha256" not in out, out
    assert not out["deadline_reached"], out
    assert out["elapsed_ms"] < 1000, out
    broken = serve(free_port(), root, None, 0)
    code, out = run_cli(broken.server_address[1], good, 3)
    broken.shutdown()
    broken.server_close()
    assert code == 1, out
    assert out["probe"] == "asset" and out["http"] == 503, out
    assert out["category"] == "http_status" and not out["deadline_reached"], out
    assert out["elapsed_ms"] < 1000, out
    unhashed = serve(free_port(), root, b"another bundle", 0)
    code, out = run_cli(unhashed.server_address[1], None, 3)
    unhashed.shutdown()
    unhashed.server_close()
    assert code == 0 and out["ready"] and "observed_sha256" not in out, out
    broken = serve(free_port(), root, None, 0)
    code, out = run_cli(broken.server_address[1], None, 3)
    broken.shutdown()
    broken.server_close()
    assert code == 1 and out["probe"] == "asset" and out["category"] == "http_status", out
    code, out = run_cli(free_port(), good, 0.3)
    assert code == 1, out
    assert out["probe"] == "root" and out["http"] is None, out
    assert out["category"] == "transport_error" and out["error"] == "ConnectionRefusedError", out
    assert out["errno"] == errno.ECONNREFUSED and out["deadline_reached"], out
    assert out["elapsed_ms"] < 2000, out
    for origin in ("http://192.0.2.1:80", "http://127.0.0.1", "https://127.0.0.1:1", "http://127.0.0.1:1/x"):
        rejected = subprocess.run([sys.executable, __file__, "--origin", origin, "--app-sha256", good], capture_output=True, timeout=30)
        assert rejected.returncode == 2, origin
        assert not rejected.stdout, origin
    print("board-ready self-test passed")
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--origin", type=loopback_origin, help="board origin, for example http://127.0.0.1:7777")
    parser.add_argument("--app-sha256", type=sha256_hex, help="SHA-256 of the app.js bytes the board must serve; without it the bundle hash is not compared")
    parser.add_argument("--deadline", type=float, default=3.0, help="total seconds to wait (default 3)")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        return self_test()
    if not args.origin or not 0 < args.deadline <= 60:
        parser.error("--origin and a deadline in (0, 60] are required")
    result = wait_ready(args.origin, args.app_sha256, args.deadline)
    print(json.dumps(result, sort_keys=True), flush=True)
    return 0 if result["ready"] else 1


if __name__ == "__main__":
    raise SystemExit(main())

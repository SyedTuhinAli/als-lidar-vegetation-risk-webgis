#!/usr/bin/env python3
"""
range_server.py — static file server with HTTP Range support + GeoServer CORS proxy.

Two problems solved:
1. RANGE (Potree):
   Python's built-in http.server ignores the Range header and returns the whole
   file as HTTP 200. Potree 2.x loads octree.bin via byte-range requests and
   needs 206 Partial Content responses. Without this the octree parse fails and
   the 3D panel is black.

2. CORS (GeoServer WFS):
   The HTML is served from :8000. GeoServer runs on :8080. Browsers block
   cross-origin fetches unless the server sends Access-Control-Allow-Origin.
   Default GeoServer does NOT add that header, so fetch() throws "Failed to fetch"
   before any HTTP response arrives.
   Solution: any request to /wfs* or /geoserver/* on :8000 is transparently
   proxied to GeoServer on :8080 and returned with the CORS header added.
   The HTML only needs to talk to :8000 (same origin) — no GeoServer config needed.

Usage (from the pipeline/ folder):
    python range_server.py 8000
"""
import os, re, sys, json, urllib.request, urllib.error, socketserver
from http.server import SimpleHTTPRequestHandler

PORT      = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
GS_URL    = "http://localhost:8080"   # GeoServer base URL (server-side, no CORS issue)
RANGE_RE  = re.compile(r"bytes=(\d*)-(\d*)")


class RangeRequestHandler(SimpleHTTPRequestHandler):
    """
    SimpleHTTPRequestHandler extended with:
    - RFC 7233 single-range 206 Partial Content (for Potree octree.bin)
    - CORS proxy for /wfs and /geoserver paths (solves GeoServer cross-origin)
    """

    # ── paths that are proxied to GeoServer ───────────────────────────────────
    PROXY_PREFIXES = ("/wfs", "/geoserver")

    def end_headers(self):
        self.send_header("Accept-Ranges",              "bytes")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Cache-Control",              "no-cache")
        super().end_headers()

    def do_OPTIONS(self):
        """Pre-flight CORS — browsers send this before cross-origin POSTs."""
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin",  "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.end_headers()

    # ── CORS proxy ─────────────────────────────────────────────────────────────
    def _is_proxy(self):
        return any(self.path.startswith(p) for p in self.PROXY_PREFIXES)

    def do_GET(self):
        if self._is_proxy():
            self._proxy()
            return
        # normal static-file path (with Range support below)
        path = self.translate_path(self.path)
        if not os.path.isfile(path):
            return super().do_GET()
        rng = self.headers.get("Range")
        if not rng:
            return super().do_GET()
        m = RANGE_RE.match(rng.strip())
        if not m:
            return super().do_GET()
        self._serve_range(path, m)

    def _proxy(self):
        """Forward the request to GeoServer and stream the response back."""
        target = GS_URL + self.path
        try:
            req = urllib.request.Request(target)
            # forward essential headers
            for h in ("Accept", "Accept-Language", "Content-Type"):
                v = self.headers.get(h)
                if v:
                    req.add_header(h, v)
            with urllib.request.urlopen(req, timeout=30) as resp:
                body   = resp.read()
                ctype  = resp.headers.get("Content-Type", "application/json")
                self.send_response(resp.status)
                self.send_header("Content-Type",   ctype)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
        except urllib.error.HTTPError as e:
            body = e.read()
            self.send_response(e.code)
            self.send_header("Content-Type",   e.headers.get("Content-Type", "text/plain"))
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        except Exception as exc:
            msg = f"Proxy error: {exc}".encode()
            self.send_response(502)
            self.send_header("Content-Type",   "text/plain")
            self.send_header("Content-Length", str(len(msg)))
            self.end_headers()
            self.wfile.write(msg)

    # ── Range (206 Partial Content) ────────────────────────────────────────────
    def _serve_range(self, path, m):
        size      = os.path.getsize(path)
        start_s, end_s = m.group(1), m.group(2)
        if start_s == "" and end_s == "":   # "bytes=-" -- neither bound given, invalid
            self.send_response(416)
            self.send_header("Content-Range", f"bytes */{size}")
            self.end_headers(); return
        if start_s == "":
            length = int(end_s); start = max(0, size - length); end = size - 1
        else:
            start = int(start_s); end = int(end_s) if end_s else size - 1
        if start >= size or start > end:
            self.send_response(416)
            self.send_header("Content-Range", f"bytes */{size}")
            self.end_headers(); return
        end    = min(end, size - 1)
        length = end - start + 1
        self.send_response(206)
        self.send_header("Content-Type",   self.guess_type(path))
        self.send_header("Content-Range",  f"bytes {start}-{end}/{size}")
        self.send_header("Content-Length", str(length))
        self.end_headers()
        with open(path, "rb") as f:
            f.seek(start); remaining = length
            while remaining > 0:
                data = f.read(min(65536, remaining))
                if not data: break
                try:    self.wfile.write(data)
                except (BrokenPipeError, ConnectionResetError): break
                remaining -= len(data)

    def log_message(self, fmt, *args):
        # suppress the per-request spam; only show proxy calls and errors
        if self._is_proxy() or (args and str(args[1]) not in ("200","206","304")):
            super().log_message(fmt, *args)


class ThreadingServer(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads      = True


if __name__ == "__main__":
    os.chdir(os.path.dirname(os.path.abspath(__file__)))   # serve THIS folder
    with ThreadingServer(("127.0.0.1", PORT), RangeRequestHandler) as httpd:  # localhost only -- not 0.0.0.0
        print(f"Range + CORS-proxy server on http://localhost:{PORT}/")
        print(f"  Static files : {os.getcwd()}")
        print(f"  GeoServer proxy: /wfs* and /geoserver/* -> {GS_URL}")
        print("Press Ctrl+C to stop.")
        try:    httpd.serve_forever()
        except KeyboardInterrupt: print("\nStopped.")

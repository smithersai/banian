"""Serve one private review session on the loopback interface."""

import argparse
import json
import secrets
import sys
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
ASSETS = HERE.parent / "web" / "review"
FILES = {
    "/": ("index.html", "text/html"),
    "/index.html": ("index.html", "text/html"),
    "/review.css": ("review.css", "text/css"),
    "/review.mjs": ("review.mjs", "text/javascript"),
}
MAX_BODY = 8 * 1024 * 1024


class ReviewServer(ThreadingHTTPServer):
    def __init__(self, repo, handle):
        self.repo = repo.resolve(strict=True)
        if not self.repo.is_dir():
            raise NotADirectoryError()
        self.review = handle
        self.token = secrets.token_urlsafe(32)
        super().__init__(("127.0.0.1", 0), Request)
        self.host = f"127.0.0.1:{self.server_port}"
        self.origin = "http://" + self.host
        self.url = self.origin + "/#" + self.token


class Request(BaseHTTPRequestHandler):
    timeout = 10

    def log_message(self, *args):
        # Never log request targets, paths, payloads or session data.
        pass

    def send_bytes(self, status, mime, data):
        self.send_response(status)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Content-Security-Policy",
                         "default-src 'none'; script-src 'self'; style-src 'self'; "
                         "connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def error(self, status, message):
        self.send_bytes(status, "application/json", json.dumps({"error": message}).encode())

    def send_error(self, code, message=None, explain=None):
        self.error(code, "Unsupported request.")

    def same_site(self, require_origin):
        origins = self.headers.get_all("Origin", [])
        return (self.headers.get_all("Host") == [self.server.host]
                and (origins == [self.server.origin] or (not origins and not require_origin)))

    def do_GET(self):
        if not self.same_site(False):
            return self.error(403, "Open the address printed by Banian.")
        if self.path not in FILES:
            return self.error(404, "Unknown review page.")
        name, mime = FILES[self.path]
        try:
            asset = ASSETS / name
            if asset.is_symlink():
                raise OSError()
            data = asset.read_bytes()
        except OSError:
            return self.error(404, "Review asset unavailable. Check the Banian installation.")
        self.send_bytes(200, mime, data)

    def do_POST(self):
        if self.path != "/api":
            return self.error(404, "Unknown review operation.")
        tokens = self.headers.get_all("X-Banian-Token", [])
        if (not self.same_site(True) or len(tokens) != 1 or
                not secrets.compare_digest(tokens[0].encode(), self.server.token.encode())):
            return self.error(403, "Open the current launch link from Banian.")
        if (len(self.headers.get_all("Content-Type", [])) != 1 or
                self.headers.get_content_type() != "application/json"):
            return self.error(415, "Send JSON for this review.")
        lengths = self.headers.get_all("Content-Length", [])
        if ("Transfer-Encoding" in self.headers or len(lengths) != 1 or
                not lengths[0].isascii() or not lengths[0].isdecimal()):
            return self.error(400, "Provide one JSON body with its length.")
        if len(lengths[0]) > 8 or int(lengths[0]) > MAX_BODY:
            return self.error(413, "Review request exceeds 8 MiB.")
        try:
            length = int(lengths[0])
            raw = self.rfile.read(length)
            if len(raw) != length:
                raise ValueError()
            request = json.loads(raw.decode("utf-8"))
            if not isinstance(request, dict):
                raise ValueError()
        except (ValueError, RecursionError, OSError):
            return self.error(400, "Send one complete JSON object.")
        # The engine serializes writes and checks the revision when a slow
        # check returns. New edits must remain possible while it runs.
        request["client"] = "web"
        try:
            reply = self.server.review(self.server.repo, request)
            data = json.dumps(reply, allow_nan=False).encode()
        except Exception:
            return self.error(500, "Review failed. Reopen the review and check its state.")
        self.send_bytes(200, "application/json", data)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", type=Path, required=True, help="Local Git working directory")
    parser.add_argument("--open", action="store_true", help="Open the private link in your browser")
    args = parser.parse_args()
    # Python -I omits the script directory. Import only from the installed sibling.
    if __package__:
        from .engine import handle
    else:
        sys.path.insert(0, str(HERE))
        from engine import handle
    try:
        server = ReviewServer(args.repo, handle)
    except OSError:
        parser.error("Check the repository path and local loopback access.")
    with server:
        print(server.url, flush=True)
        if args.open:
            try:
                webbrowser.open_new_tab(server.url)
            except (webbrowser.Error, OSError):
                print("Open the printed link in a local browser.", file=sys.stderr)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()

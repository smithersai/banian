"""Offline protocol checks. No real working tree or engine required."""

import http.client
import json
from pathlib import Path
import select
import subprocess
import sys
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import Mock, patch
from urllib.parse import urlsplit

if __package__:
    from . import server
else:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import server


class ReviewTransport(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.repo = Path(tmp.name).resolve() / "project"
        self.repo.mkdir()
        (self.repo / "index.html").write_text("project data")
        self.assets = self.repo.parent / "ui"
        self.assets.mkdir()
        for name in ("index.html", "review.css", "review.mjs"):
            (self.assets / name).write_text("bundled " + name)
        replace = patch.object(server, "ASSETS", self.assets)
        replace.start()
        self.addCleanup(replace.stop)
        self.handle = Mock(return_value={"revision": "a"})
        self.app = server.ReviewServer(self.repo, self.handle)
        worker = threading.Thread(target=self.app.serve_forever, args=(0.02,), daemon=True)
        worker.start()
        self.addCleanup(worker.join, 2)
        self.addCleanup(self.app.server_close)
        self.addCleanup(self.app.shutdown)

    def request(self, method="POST", path="/api", body=b'{"action":"state"}', **changes):
        headers = {"Host": self.app.host}
        if method == "POST":
            headers.update({"Content-Type": "application/json", "Origin": self.app.origin,
                            "X-Banian-Token": self.app.token})
        headers.update(changes)
        connection = http.client.HTTPConnection("127.0.0.1", self.app.server_port, timeout=4)
        try:
            connection.request(method, path, body if method == "POST" else None,
                               {k: v for k, v in headers.items() if v is not None})
            response = connection.getresponse()
            self.assertEqual(response.getheader("Cache-Control"), "no-store")
            self.assertIsNone(response.getheader("Access-Control-Allow-Origin"))
            raw = response.read()
            if response.status >= 400 or method == "POST":
                return response.status, json.loads(raw)
            return response.status, raw
        finally:
            connection.close()

    def test_one_private_link_per_launch(self):
        url = urlsplit(self.app.url)
        self.assertEqual(url.hostname, "127.0.0.1")
        self.assertEqual(url.port, self.app.server_port)
        self.assertEqual((url.path, url.query), ("/", ""))
        self.assertEqual(url.fragment, self.app.token)
        self.assertGreaterEqual(len(url.fragment), 40)
        with server.ReviewServer(self.repo, self.handle) as other:
            self.assertNotEqual(other.token, self.app.token)
            self.assertEqual(self.request(**{"X-Banian-Token": other.token})[0], 403)
        self.handle.assert_not_called()

    def test_isolated_launcher_prints_link_to_pipe_before_first_request(self):
        process = subprocess.Popen(
            [sys.executable, "-I", "-B", str(Path(server.__file__).resolve()), "--repo", str(self.repo)],
            cwd=self.repo, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
        )
        try:
            self.assertTrue(select.select([process.stdout], [], [], 5)[0])
            url = urlsplit(process.stdout.readline().strip())
            self.assertEqual((url.scheme, url.hostname, url.path), ("http", "127.0.0.1", "/"))
            self.assertGreaterEqual(len(url.fragment), 40)
            connection = http.client.HTTPConnection(url.hostname, url.port, timeout=3)
            try:
                connection.request("GET", "/")
                response = connection.getresponse()
                self.assertEqual(response.status, 200)
                self.assertIn("frame-ancestors 'none'", response.getheader("Content-Security-Policy"))
                html = response.read()
                self.assertIn(b"review.mjs", html)
                self.assertNotIn(url.fragment.encode(), html)
            finally:
                connection.close()
        finally:
            process.terminate()
            process.communicate(timeout=3)

    def test_only_installed_ui_is_served(self):
        for path, name in [("/", "index.html"), ("/review.css", "review.css"),
                           ("/review.mjs", "review.mjs")]:
            self.assertEqual(self.request("GET", path), (200, ("bundled " + name).encode()))
        self.assertEqual(self.request("GET", "/", Host="localhost")[0], 403)
        for path in ("/api", "/README.md", "/project/index.html"):
            self.assertEqual(self.request("GET", path)[0], 404)
        self.assertEqual(self.request(path="/other")[0], 404)
        self.handle.assert_not_called()

    def test_session_and_json_are_required_before_engine_access(self):
        for changes in ({"Origin": None}, {"Origin": "null"}, {"Origin": "http://localhost"},
                        {"X-Banian-Token": None}, {"X-Banian-Token": "invalid"}, {"Host": "localhost"}):
            self.assertEqual(self.request(**changes)[0], 403)
        self.assertEqual(self.request(**{"Content-Type": "text/plain"})[0], 415)
        self.assertEqual(self.request(**{"Content-Length": str(server.MAX_BODY + 1)})[0], 413)
        for body in (b"null", b"[]", b"{", b"\xff"):
            self.assertEqual(self.request(body=body)[0], 400)
        self.handle.assert_not_called()

    def test_forwards_review_data_in_web_context_only(self):
        review = {"action": "check", "client": "mac", "revision": "a", "tree": "t",
                  "command": "grep -Fxq 'Retries: 3' api/README.md"}
        result = self.request(body=json.dumps(review).encode(),
                              **{"Content-Type": "application/json; charset=utf-8"})
        self.assertEqual(result, (200, {"revision": "a"}))
        self.handle.assert_called_once_with(self.repo, dict(review, client="web"))
        self.handle.return_value = {"error": "Revision changed."}
        self.assertEqual(self.request(), (200, self.handle.return_value))
        self.handle.side_effect = RuntimeError("sensitive detail")
        status, result = self.request()
        self.assertEqual(status, 500)
        self.assertNotIn("sensitive detail", result["error"])

    def test_edits_can_complete_during_a_check(self):
        checking = threading.Event()
        release = threading.Event()

        def handle(repo, request):
            if request["action"] == "check":
                checking.set()
                if not release.wait(3):
                    return {"error": "Edit blocked."}
                return {"revision": "a"}
            return {"revision": "b"}

        self.handle.side_effect = handle
        with ThreadPoolExecutor(max_workers=1) as pool:
            previous = pool.submit(self.request, body=b'{"action":"check"}')
            try:
                self.assertTrue(checking.wait(2))
                self.assertEqual(self.request(body=b'{"action":"edit"}'), (200, {"revision": "b"}))
            finally:
                release.set()
            self.assertEqual(previous.result(), (200, {"revision": "a"}))


if __name__ == "__main__":
    unittest.main()

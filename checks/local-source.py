"""Mac private edits through fresh owner processes and a persistent stdio MCP client."""

from contextlib import contextmanager
import json
import os
from pathlib import Path
import select
import subprocess
import tempfile
import time
import unittest


TARGET = Path(__file__).resolve().parents[1] / "desktop/target"
CLI = TARGET / "core/bin/grove"
if os.environ.get("GROVE_TEST_BUNDLE") == "1":
    CLI = TARGET / "Banian.app/Contents/Helpers/grove"


class MacProject(unittest.TestCase):
    initial_branch = "orchard"

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.repo = self.root / "project"
        self.repo.mkdir()
        self.env = dict(PATH=os.environ["PATH"], HOME=str(self.root), GIT_CONFIG_NOSYSTEM="1",
                        GIT_ALLOW_PROTOCOL="", GIT_CONFIG_GLOBAL=os.devnull)
        self.git("init", "-q", "-b", self.initial_branch, "--template=")

    def git(self, *args, data=None, scratch=False, status=0):
        env = self.env.copy()
        if scratch:
            env["GIT_INDEX_FILE"] = str(self.root / "review.index")
        result = subprocess.run(
            ["git", "-c", "user.name=Test", "-c", "user.email=test@example.invalid", *args],
            cwd=self.repo, env=env, input=data, capture_output=True, timeout=20)
        self.assertEqual(result.returncode, status, (args, result.stderr))
        return result.stdout

    def api(self, action, *, home="private", rejected=False, **fields):
        result = subprocess.run(
            [CLI, "api", "--repo", self.repo], input=json.dumps(dict(action=action, **fields)) + "\n",
            text=True, capture_output=True, timeout=20,
            env=dict(self.env, GROVE_HOME=str(self.root / home)))
        # Owner responses can include a disposable invitation or one-time reply.
        self.assertEqual(result.returncode, 1 if rejected else 0, action)
        response = json.loads(result.stdout)
        self.assertEqual(response["ok"], not rejected)
        return response["error"] if rejected else response["data"]


class LocalSource(MacProject):
    def test_private_edit_preserves_staged_and_working_versions(self):
        git, api = self.git, self.api
        # Same three Git states as the browser fixture. Only the browser opens sprout.
        file = self.repo / "note.txt"
        file.write_bytes(b"seed")
        git("add", "note.txt")
        git("commit", "-qm", "Seed")
        file.write_bytes(b"bud")
        git("add", "note.txt")
        file.write_bytes(b"sprout")
        refs = git("show-ref", "--heads")
        original = api("open", path=file.name)
        self.assertEqual(original["content"], "seed")
        version = dict(path=file.name, head=original["head"], expected_version=original["version"])
        saved = api("edit", body="elm", **version)
        self.assertEqual(saved["content"], "elm")
        self.assertEqual(api("edit", body="older draft", rejected=True, **version), "stale_version")
        self.assertEqual(api("open", path=file.name)["content"], "elm")
        self.assertEqual(api("open", path=file.name, home="independent")["content"], "seed")

        self.assertEqual(file.read_bytes(), b"sprout")
        self.assertEqual(git("show", ":note.txt"), b"bud")
        self.assertEqual(git("symbolic-ref", "--short", "HEAD").strip(), b"orchard")
        self.assertEqual(git("show-ref", "--heads"), refs)

    def test_private_diff_and_export_identify_the_same_tree(self):
        git, api = self.git, self.api
        guide, reference, notice = "guide/README.md", "api/README.md", "NOTICE.txt"
        base = {guide: "\ufeff# Setpu\r\n\r\nOpen the folder.\r\n",
                reference: "# Refernce\n\nRetries: 2\n", notice: "Keep this file unchanged."}
        for path, text in base.items():
            file = self.repo / path
            file.parent.mkdir(exist_ok=True)
            file.write_bytes(text.encode())
        git("add", ".")
        git("commit", "-qm", "Original")
        head = git("rev-parse", "HEAD").decode().strip()
        file = self.repo / reference
        file.write_bytes(base[reference].replace(": 2", ": 7").encode())
        git("add", reference)
        file.write_bytes(base[reference].replace(": 2", ": 9").encode())
        refs, index = git("show-ref"), git("ls-files", "--stage")
        disk = {path: (self.repo / path).read_bytes() for path in base}

        def save(path, body):
            view = api("open", path=path)
            api("edit", path=path, body=body, head=head, expected_version=view["version"])

        def review(edits):
            view = api("tab", tab="changes")
            self.assertEqual((view["branch"], view["head"]), ("orchard", head))
            self.assertFalse(view["edits_stale"])
            self.assertEqual(view["diff_source"], "private")
            exported = api("export", branch="orchard", expected_version=view["version"])
            self.assertEqual(exported["branch"], "orchard")
            self.assertEqual(exported["changes"], [
                dict(path=p, base=head, original=base[p], body=edits[p]) for p in sorted(edits)])

            # Apply the actual review patch to its parent, never to the staging area.
            git("read-tree", head, scratch=True)
            git("apply", "--cached", "--whitespace=nowarn", data=view["diff"].encode(), scratch=True)
            tree = git("write-tree", scratch=True).decode().strip()
            entries = git("ls-tree", "-r", "--format=%(objectmode) %(path)", tree)
            self.assertEqual(entries.decode().splitlines(), ["100644 " + p for p in sorted(base)])
            for path in base:
                self.assertEqual(git("show", f"{tree}:{path}"), edits.get(path, base[path]).encode())
            return view, tree

        def check(revision, status):
            # Independent Git oracle. The built-in runner currently checks the commit.
            git("grep", "-q", "^Retries: 3$", revision, "--", reference, status=status)

        title = "Correct the headings and set retries to three"
        api("issue", title=title, body="Keep the original encoding.")
        a = {guide: base[guide].replace("Setpu", "Setup"),
             reference: "# Reference\n\nRetries: 3\n"}
        for path, body in a.items():
            save(path, body)
        check(head, 1)

        # A matching line alone can't identify the reviewed change.
        save(notice, "Unreviewed change")
        _, other = review({**a, notice: "Unreviewed change"})
        check(other, 0)
        save(notice, base[notice])
        reviewed, tree_a = review(a)
        self.assertNotEqual(tree_a, other)

        # A result can arrive after B is current. Check the captured tree of A.
        b = {**a, reference: a[reference].replace(": 3", ": 2")}
        save(reference, b[reference])
        self.assertEqual(api("export", branch="orchard", expected_version=reviewed["version"],
                             rejected=True), "stale_version")
        current, tree_b = review(b)
        self.assertEqual(current["issues"][0]["title"], title)
        self.assertNotEqual(tree_a, tree_b)
        check(tree_a, 0)
        check(tree_b, 1)
        self.assertEqual(git("show-ref"), refs)
        self.assertEqual(git("ls-files", "--stage"), index)
        self.assertEqual({path: (self.repo / path).read_bytes() for path in base}, disk)

    def test_moved_parent_rejects_save_but_preserves_export(self):
        git, api = self.git, self.api
        path = "note.txt"
        (self.repo / path).write_bytes(b"seed")
        git("add", path)
        git("commit", "-qm", "Original")
        view = api("open", path=path)
        head = view["head"]
        saved = api("edit", path=path, head=head, body="elm", expected_version=view["version"])

        # The files are identical but the original parent no longer names the tip.
        git("commit", "--allow-empty", "-qm", "Moved")
        self.assertEqual(api("edit", path=path, head=head, body="oak",
                             expected_version=saved["version"], rejected=True), "stale_head")
        stale = api("tab", tab="changes")
        self.assertNotEqual(stale["head"], head)
        self.assertTrue(stale["edits_stale"])
        self.assertEqual(api("export", branch="orchard")["changes"], [
            dict(path=path, base=head, original="seed", body="elm")])


class MacAgent(MacProject):
    """The owner API stands in for clicks in the Mac panel."""
    initial_branch = "main"

    def setUp(self):
        super().setUp()
        self.file = self.repo / "note.txt"
        self.file.write_bytes(b"seed")
        self.git("add", "note.txt")
        self.git("commit", "-qm", "Seed")
        self.git("branch", "canopy")

    @contextmanager
    def agent(self, token):
        # Keep the same stdio process alive through the owner's approval and disconnect.
        env = dict(self.env, GROVE_HOME=str(self.root / "private"), GROVE_AGENT_TOKEN=token)
        proc = subprocess.Popen([CLI, "mcp", "--repo", self.repo], stdin=subprocess.PIPE,
                                stdout=subprocess.PIPE, env=env)
        serial = 0

        def rpc(method, **params):
            nonlocal serial
            serial += 1
            packet = dict(jsonrpc="2.0", id=serial, method=method, params=params)
            proc.stdin.write((json.dumps(packet) + "\n").encode())
            proc.stdin.flush()
            deadline = time.monotonic() + 20
            line = bytearray()
            while not line.endswith(b"\n"):
                remaining = deadline - time.monotonic()
                if remaining <= 0 or not select.select([proc.stdout], [], [], remaining)[0]:
                    self.fail(f"No MCP response to {method}")
                chunk = os.read(proc.stdout.fileno(), 65536)
                self.assertTrue(chunk, f"MCP closed during {method}")
                line.extend(chunk)
            reply = json.loads(line)
            self.assertEqual(reply["id"], serial)
            return reply["result"]

        def call(action, *, denied=False, **fields):
            result = rpc("tools/call", name="grove_action", arguments=dict(action=action, **fields))
            self.assertEqual(result["isError"], denied, action)
            reply = json.loads(result["content"][0]["text"])
            self.assertEqual(reply["ok"], not denied, action)
            if denied:
                self.assertEqual(reply["error"], "unauthenticated")
            else:
                return reply["data"]

        try:
            info = rpc("initialize", protocolVersion="2025-06-18", capabilities={},
                       clientInfo={"name": "Fixture", "version": "1"})
            self.assertEqual(info["serverInfo"]["name"], "grove")
            proc.stdin.write(b'{"jsonrpc":"2.0","method":"notifications/initialized"}\n')
            self.assertIn("grove_action", [tool["name"] for tool in rpc("tools/list")["tools"]])
            yield call
        finally:
            try:
                proc.communicate(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.communicate()
                self.fail("MCP did not exit on EOF")
        self.assertEqual(proc.returncode, 0)

    def test_close_keeps_pending_request_until_cancelled(self):
        panel = self.api("dialog", dialog="connect")
        self.assertIsNone(panel["pairing"])
        invitation = self.api("pair")["pairing"]
        self.api("connect", name="Fixture", code=invitation["code"])
        self.api("dialog", dialog="")
        reopened = self.api("dialog", dialog="connect")
        self.assertTrue(reopened["pairing"]["code"] == invitation["code"])
        self.assertEqual(reopened["pairing"]["name"], "Fixture")
        self.api("cancel_pair", expected_version=reopened["version"])
        state = self.api("state")
        self.assertIsNone(state["pairing"])
        self.assertEqual(state["agents"], [])
        self.assertEqual(state["dialog"], "")

    def test_cancel_and_disconnect_leave_other_client_connected(self):
        def approve(name):
            self.api("dialog", dialog="connect")
            code = self.api("pair")["pairing"]["code"]
            pending = self.api("connect", name=name, code=code)
            self.api("approve", code=code)
            return self.agent(pending["token"])

        with approve("Moss") as moss:
            self.api("dialog", dialog="connect")
            code = self.api("pair")["pairing"]["code"]
            self.api("connect", name="Fern", code=code)
            self.assertEqual(self.api("state")["pairing"]["name"], "Fern")
            replacement = self.api("pair")
            self.assertFalse(replacement["pairing"]["name"])
            self.assertEqual([a["name"] for a in replacement["agents"]], ["Moss"])
            self.api("cancel_pair", expected_version=replacement["version"])
            self.assertEqual([a["name"] for a in moss("state")["agents"]], ["Moss"])

            with approve("Fern") as fern:
                fern("state")
                panel = self.api("dialog", dialog="connect")
                clients = {a["name"]: a["id"] for a in panel["agents"]}
                self.assertEqual(set(clients), {"Moss", "Fern"})
                self.api("revoke", id=clients["Fern"], expected_version=panel["version"])
                fern("state", denied=True)
                self.assertEqual([a["name"] for a in moss("state")["agents"]], ["Moss"])

    def test_approve_edit_disconnect_and_return(self):
        refs = self.git("show-ref", "--heads")
        self.api("branch", branch="canopy")
        for before, after in [("seed", "oak"), ("oak", "oak tree")]:
            self.api("dialog", dialog="connect")
            code = self.api("pair")["pairing"]["code"]
            pending = self.api("connect", name="Fixture", code=code)
            self.assertTrue(pending["pending"])
            request = self.api("state")
            self.assertEqual(request["pairing"]["name"], "Fixture")
            self.assertTrue(request["pairing"]["code"] == code)
            self.assertEqual(request["agents"], [])
            with self.agent(pending["token"]) as call:
                call("state", denied=True)
                approved = self.api("approve", code=code, expected_version=request["version"])
                self.assertEqual(approved["dialog"], "")
                self.assertIsNone(approved["pairing"])
                self.assertEqual([a["name"] for a in approved["agents"]], ["Fixture"])
                view = call("state")
                self.assertEqual(view["branch"], "canopy")
                note = call("open", path="note.txt", expected_version=view["version"])
                self.assertEqual(note["content"], before)
                edit = call("edit", path=note["path"], head=note["head"], body=after,
                            expected_version=note["version"])
                self.assertTrue(edit["edited"])
                panel = self.api("dialog", dialog="connect")
                self.api("revoke", id=panel["agents"][0]["id"], expected_version=panel["version"])
                call("state", denied=True)

            self.api("dialog", dialog="")
            reopened = self.api("open", path="note.txt")
            self.assertEqual(reopened["agents"], [])
            self.assertEqual(reopened["branch"], "canopy")
            self.assertEqual(reopened["content"], after)
            self.assertEqual(self.file.read_bytes(), b"seed")
            self.assertEqual(self.git("branch", "--show-current").strip(), b"main")
            self.assertEqual(self.git("show-ref", "--heads"), refs)
            self.assertEqual(self.git("status", "--porcelain"), b"")

        self.api("branch", branch="main")
        self.assertEqual(self.api("open", path="note.txt")["content"], "seed")


if __name__ == "__main__":
    unittest.main()

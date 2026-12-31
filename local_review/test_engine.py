"""Exercise the same Git invariants on both entry paths, using only a disposable Git root."""
import json
import os
import shlex
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import engine

CHECK = "grep -Fxq 'Retries: 3' api/README.md"
FILE = "api/README.md"
GUIDE = "guide/README.md"


class ReviewTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        home = Path(temp.name).resolve()
        env = patch.dict(os.environ, dict(HOME=str(home), PATH=os.environ["PATH"],
                    GIT_CONFIG_NOSYSTEM="1", GIT_CONFIG_GLOBAL=os.devnull, GIT_ALLOW_PROTOCOL="",
                    GIT_AUTHOR_NAME="Fixture", GIT_COMMITTER_NAME="Fixture",
                    GIT_AUTHOR_EMAIL="fixture@example.invalid", GIT_COMMITTER_EMAIL="fixture@example.invalid"),
                    clear=True)
        env.start()
        self.addCleanup(env.stop)
        self.repo = home / "project"
        self.repo.mkdir()
        self.git("init", "-q", "-b", "orchard", "--template=")
        self.guide = b"\xef\xbb\xbf# Setpu\r\n\r\nKeep this.\n"
        for path, data in [(FILE, b"Retries: 2\n"), (GUIDE, self.guide), ("NOTICE", b"keep")]:
            item = self.repo / path
            item.parent.mkdir(exist_ok=True)
            item.write_bytes(data)
        (self.repo / "NOTICE").chmod(0o755)
        self.git("add", ".")
        self.git("commit", "-qm", "Base")
        self.base = self.git("rev-parse", "HEAD").decode().strip()
        self.file = self.repo / FILE
        self.file.write_bytes(b"Retries: 7\n")
        self.git("add", FILE)
        self.file.write_bytes(b"Retries: 9\n")
        self.staged = self.git("ls-files", "--stage")
        self.client = "web"

    def git(self, *args):
        return subprocess.check_output(["git", *args], cwd=self.repo, timeout=10)

    def do(self, action="state", previous=None, reject=False, **params):
        if previous:
            params.setdefault("revision", previous["revision"])
            params.setdefault("tree", previous["tree"])
        out = engine.handle(self.repo, dict(action=action, **params), client=self.client)
        self.assertEqual("error" in out, reject, (action, out))
        return out

    def change(self, state, path=FILE, text="Retries: 3\n"):
        current = self.do("read", state, path=path)
        return self.do("edit", state, path=path, text=text, blob=current["blob"])

    def draft(self):
        start = self.do()
        expected = "9" if self.client == "web" else "2"
        self.assertEqual(self.do("read", start, path=FILE)["text"], f"Retries: {expected}\n")
        return self.change(self.do("issue", start, issue="R3"))

    def keep(self, state, reject=False, branch="kept", command=CHECK):
        return self.do("commit", state, reject=reject, destination=branch, message="Keep R3", command=command)

    def test_review_restart_and_commit(self):
        for self.client in ("web", "mac"):
            edited = self.change(self.draft(), GUIDE, "# Setup\n\nKeep this.\n")
            self.assertIn("-Retries: 2", edited["diff"])
            self.assertIn("+Retries: 3", edited["diff"])
            self.assertEqual(edited["changed"], [FILE, GUIDE])
            self.keep(edited, reject=True)
            approved = self.do("approve", edited)
            self.keep(approved, reject=True)
            passed = self.do("check", approved, command=CHECK)
            self.assertEqual(passed["check"]["exit"], 0)
            self.keep(passed, command="git diff --check", reject=True)
            self.do("approve", passed, tree=self.base, reject=True)
            other = self.change(passed, "NOTICE", "unreviewed")
            self.assertNotEqual(other["tree"], passed["tree"])
            self.assertFalse(other["approved"])
            self.assertIsNone(other["check"])
            self.keep(passed, reject=True)
            self.keep(other, reject=True)
            restored = self.do("restore", other, target=passed["revision"])
            self.assertEqual(restored["tree"], passed["tree"])
            self.assertNotEqual(restored["revision"], passed["revision"])
            self.keep(restored, reject=True)
            self.do("approve", restored)
            self.do("check", restored, command=CHECK)
            kept = self.keep(restored, branch=self.client)
            sha = kept["kept"]["commit"]
            self.assertEqual(self.do()["kept"], kept["kept"])
            self.assertEqual(self.git("rev-parse", self.client+"^{tree}").decode().strip(), passed["tree"])
            self.assertEqual(self.git("rev-list", "--parents", "-1", sha).decode().split(), [sha, self.base])
            self.assertEqual(self.git("show", sha+":"+FILE), b"Retries: 3\n")
            self.assertEqual(self.git("show", sha+":"+GUIDE), self.guide.replace(b"Setpu", b"Setup"))
            self.assertEqual(self.git("show", sha+":NOTICE"), b"keep")
            self.assertEqual(self.git("rev-parse", "HEAD").decode().strip(), self.base)
            self.assertEqual(self.git("ls-files", "--stage"), self.staged)
            self.assertEqual(self.file.read_bytes(), b"Retries: 9\n")
            self.keep(kept, reject=True)

    def test_late_check_does_not_bless_a_second_draft(self):
        a = self.do("approve", self.draft())
        ready, resume = threading.Event(), threading.Event()
        check = engine.Review.check
        def wait(lab, tree, command):
            ready.set()
            if not resume.wait(15):
                raise RuntimeError("check failed to resume")
            return check(lab, tree, command)
        results = []
        with patch.object(engine.Review, "check", wait):
            worker = threading.Thread(target=lambda: results.append(self.do("check", a, command=CHECK, reject=True)))
            worker.start()
            try:
                self.assertTrue(ready.wait(10))
                b = self.change(a, text="Retries: 2\n\n")
            finally:
                resume.set()
                worker.join(15)
        self.assertEqual(results, [dict(error=engine.STALE)])
        self.assertEqual(self.do()["history"][0]["check"]["tree"], a["tree"])
        fail = self.do("check", self.do("approve", b), command=CHECK)
        self.assertEqual(fail["check"]["exit"], 1)
        self.keep(fail, reject=True)

    def test_changed_parent_or_source_and_branch_collision(self):
        a = self.draft()
        read = self.do("read", a, path=GUIDE)
        (self.repo / GUIDE).write_bytes(b"outside")
        self.do("edit", a, path=GUIDE, text="old", blob=read["blob"], reject=True)
        self.do("approve", a)
        passed = self.do("check", a, command=CHECK)
        self.git("branch", "kept")
        self.keep(passed, reject=True)
        self.assertEqual(self.git("rev-parse", "kept"), self.git("rev-parse", "HEAD"))
        self.git("commit", "--only", "--allow-empty", "-qm", "Moved")
        self.assertTrue(self.do()["stale"])
        self.keep(passed, branch="after", reject=True)
        self.assertEqual(self.git("branch", "--list", "after"), b"")
        self.assertEqual(self.do("read", a, path=FILE)["text"], "Retries: 3\n")

    def test_moved_branch_requires_explicit_restart_and_keeps_old_diff_read_only(self):
        a = self.do("approve", self.draft())
        checked = self.do("check", a, command=CHECK)
        self.git("commit", "--only", "--allow-empty", "-qm", "New parent")
        stale = self.do()
        self.assertTrue(stale["stale"])
        self.do("start", stale, source=checked["source"], reject=True)
        fresh = self.do("start", stale, source=stale["source"])
        self.assertEqual(fresh["base"], self.git("rev-parse", "HEAD").decode().strip())
        self.assertFalse(fresh["stale"] or fresh["approved"] or fresh["check"] or fresh["changed"])
        self.assertEqual(fresh["history"][0]["base"], a["base"])
        self.do("restore", fresh, target=a["revision"], reject=True)
        earlier = self.do("compare", fresh, target=a["revision"])
        self.assertEqual(earlier["diff"], a["diff"])
        self.assertEqual(self.do(), fresh)
        self.keep(checked, reject=True)

    def test_custom_check_uses_all_raw_tree_entries_including_export_ignored(self):
        (self.repo / ".git/info").mkdir(exist_ok=True)
        (self.repo / ".git/info/attributes").write_text("NOTICE export-ignore\n")
        command = "python3 -c 'import os; assert os.access(\"NOTICE\", os.X_OK); print(open(\"NOTICE\").read())'"
        with patch.dict(os.environ, BANIAN_REVIEW_CHECK=command):
            a = self.do("approve", self.draft())
            checked = self.do("check", a, command=command)
            self.assertEqual(checked["check"]["output"], "keep\n")
            self.assertEqual(checked["check"]["exit"], 0)
            self.do("check", a, command="another command", reject=True)
            self.keep(checked, command=command, reject=True)

    def test_check_rejects_unapproved_tree_and_mode_changes(self):
        a = self.change(self.draft(), text="Retries: 3  \n")
        self.do("approve", a)
        check = self.do("check", a, command=engine.DEFAULT_CHECK)
        self.assertNotEqual(check["check"]["exit"], 0)
        self.keep(check, command=engine.DEFAULT_CHECK, reject=True)
        self.do("read", a, path="../outside", reject=True)
        self.do("read", a, path=".git/config", reject=True)

    def test_unchanged_working_file_pins_exact_bytes_across_subsequent_edits(self):
        start = self.do()
        working = b"\xef\xbb\xbfRetries: 3\r\nkeep\n"
        self.file.write_bytes(working)
        current = self.do("read", start, path=FILE)
        self.assertTrue(current["workingChange"])
        saved = self.change(start, text="Retries: 3\nkeep\n")
        self.file.write_bytes(b"newer working copy")
        read = self.do("read", saved, path=FILE)
        self.assertEqual(read["text"], "Retries: 3\r\nkeep\n")
        self.assertTrue(read["pinned"])
        self.assertFalse(read["workingChange"])
        same = self.change(saved, text="Retries: 2\n")
        self.assertEqual(self.do("read", same, path=FILE)["text"], "Retries: 2\r\n")
        self.assertEqual(self.file.read_bytes(), b"newer working copy")

    def test_mac_selection_must_match_before_any_import_or_mutation(self):
        script = [sys.executable, "-I", "-B", engine.__file__, "--repo", self.repo, "--client", "mac"]
        before = self.do()
        for branch, head in [("other", self.base), ("orchard", "0" * 40)]:
            output = subprocess.check_output(script + ["--branch", branch, "--head", head],
                                             input=b'{"action":"state"}', timeout=10)
            self.assertEqual(json.loads(output), dict(error=engine.MOVED))
        self.assertEqual(before, self.do())

    def test_both_clients_check_actual_changed_blobs_and_executable_mode(self):
        code = ("import os, pathlib; assert os.access('NOTICE', os.X_OK); "
                "assert pathlib.Path('api/README.md').read_bytes() == b'Retries: 3\\n'")
        command = shlex.join(["python3", "-c", code])
        with patch.dict(os.environ, BANIAN_REVIEW_CHECK=command):
            for self.client in ("mac", "web"):
                a = self.do("approve", self.draft())
                passed = self.do("check", a, command=command)
                self.assertEqual(passed["check"]["exit"], 0)
                b = self.do("approve", self.change(a, text="Retries: 4\n"))
                failed = self.do("check", b, command=command)
                self.assertNotEqual(failed["check"]["exit"], 0)
                self.keep(passed, command=command, reject=True)
                self.keep(failed, command=command, reject=True)
                self.assertEqual(self.git("branch", "--list", "kept"), b"")

    def test_native_import_and_external_change(self):
        self.client = "mac"
        snapshot = [dict(path=FILE, original="Retries: 2\n", body="Retries: 3\n", base=self.base)]
        with patch.object(engine.Review, "native", return_value=snapshot):
            state = self.do()
            self.assertEqual(self.do("read", state, path=FILE)["text"], "Retries: 3\n")
            snapshot[0]["body"] = "Newer draft"
            self.assertTrue(self.do()["stale"])
            self.do("approve", state, reject=True)
            moved = self.do()
            fresh = self.do("start", moved, source=moved["source"])
            self.assertEqual(self.do("read", fresh, path=FILE)["text"], "Newer draft")
            self.assertEqual(fresh["history"][0]["tree"], state["tree"])


if __name__ == "__main__":
    unittest.main()

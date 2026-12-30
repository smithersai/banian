"""Mac counterpart to web/local-source.spec.mjs. Each API call starts a fresh process."""

import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest


CLI = Path(__file__).resolve().parents[1] / "desktop/target/core/bin/grove"


class LocalSource(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.repo = self.root / "project"
        self.repo.mkdir()
        self.env = dict(PATH=os.environ["PATH"], HOME=str(self.root), GIT_CONFIG_NOSYSTEM="1",
                        GIT_ALLOW_PROTOCOL="", GIT_CONFIG_GLOBAL=os.devnull)
        self.git("init", "-q", "-b", "orchard", "--template=")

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
        self.assertEqual(result.returncode, 1 if rejected else 0, (result.stdout, result.stderr))
        response = json.loads(result.stdout)
        self.assertEqual(response["ok"], not rejected)
        return response["error"] if rejected else response["data"]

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


if __name__ == "__main__":
    unittest.main()

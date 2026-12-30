"""Mac counterpart to web/local-source.spec.mjs. Each API call starts a fresh process."""

import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest


CLI = Path(__file__).resolve().parents[1] / "desktop/target/core/bin/grove"


class LocalSource(unittest.TestCase):
    def test_private_edit_preserves_staged_and_working_versions(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name).resolve()
        repo = root / "project"
        repo.mkdir()
        env = dict(PATH=os.environ["PATH"], HOME=str(root), GIT_CONFIG_NOSYSTEM="1",
                   GIT_ALLOW_PROTOCOL="", GIT_CONFIG_GLOBAL=os.devnull)

        def git(*args):
            return subprocess.check_output(["git", *args], cwd=repo, env=env)

        def api(action, *, home="private", rejected=False, **fields):
            data = json.dumps(dict(action=action, path="note.txt", **fields))
            result = subprocess.run(
                [CLI, "api", "--repo", repo], input=data + "\n", text=True,
                capture_output=True, timeout=20, env=dict(env, GROVE_HOME=str(root / home)))
            self.assertEqual(result.returncode, 1 if rejected else 0, result.stdout)
            response = json.loads(result.stdout)
            self.assertEqual(response["ok"], not rejected)
            return response["error"] if rejected else response["data"]

        # Same three Git states as the browser fixture. Only the browser opens sprout.
        git("init", "-q", "-b", "orchard", "--template=")
        file = repo / "note.txt"
        file.write_bytes(b"seed")
        git("add", "note.txt")
        git("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-qm", "Seed")
        file.write_bytes(b"bud")
        git("add", "note.txt")
        file.write_bytes(b"sprout")
        refs = git("show-ref", "--heads")
        original = api("open")
        self.assertEqual(original["content"], "seed")
        version = dict(head=original["head"], expected_version=original["version"])
        saved = api("edit", body="elm", **version)
        self.assertEqual(saved["content"], "elm")
        self.assertEqual(api("edit", body="older draft", rejected=True, **version), "stale_version")
        self.assertEqual(api("open")["content"], "elm")
        self.assertEqual(api("open", home="independent")["content"], "seed")

        self.assertEqual(file.read_bytes(), b"sprout")
        self.assertEqual(git("show", ":note.txt"), b"bud")
        self.assertEqual(git("symbolic-ref", "--short", "HEAD").strip(), b"orchard")
        self.assertEqual(git("show-ref", "--heads"), refs)


if __name__ == "__main__":
    unittest.main()

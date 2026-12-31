#!/bin/bash
# Exercise real bundled resources in a hidden WebKit window with no user state.
set -euo pipefail
cd "$(dirname "$0")"
app="$PWD/target/Banian.app"
codesign --verify --strict "$app"
codesign --verify --strict "$app/Contents/Helpers/BanianReview"
for file in index.html review.css review.mjs; do
    cmp "../web/review/$file" "$app/Contents/Resources/review/$file"
done
cmp ../local_review/engine.py "$app/Contents/Resources/local_review/engine.py"

root="$(mktemp -d "$PWD/target/review.XXXXXXXX")"
trap 'rm -rf "$root"' EXIT
mkdir -p "$root"/{Helpers,Resources,home,private}
chmod 700 "$root"/{home,private}
cp -c "$app/Contents/Helpers/grove" "$root/Helpers/"
cp -Rc "$app/Contents/Resources/"{review,local_review} "$root/Resources/"
MACOSX_DEPLOYMENT_TARGET="${MACOSX_DEPLOYMENT_TARGET:-13.0}" xcrun swiftc -swift-version 5 \
    -D REVIEW_SMOKE review/main.swift review/smoke.swift -o "$root/Helpers/TestReview"

/usr/bin/python3 -I - "$root" <<'PY'
import json
import os
from pathlib import Path
import subprocess
import sys

root = Path(sys.argv[1]).resolve()
repo = root / "review 桜"
repo.mkdir()
env = dict(HOME=str(root / "home"), GROVE_HOME=str(root / "private"), PATH=os.environ["PATH"],
           GIT_CONFIG_NOSYSTEM="1", GIT_CONFIG_GLOBAL=os.devnull, GIT_ALLOW_PROTOCOL="",
           GIT_TERMINAL_PROMPT="0", GIT_AUTHOR_NAME="Test", GIT_COMMITTER_NAME="Test",
           GIT_AUTHOR_EMAIL="test@example.invalid", GIT_COMMITTER_EMAIL="test@example.invalid")

def git(*args):
    return subprocess.check_output(["git", *args], cwd=repo, env=env, timeout=15)

def api(action, **fields):
    output = subprocess.check_output([root / "Helpers/grove", "api", "--repo", repo],
                                     input=json.dumps(dict(action=action, **fields)).encode(),
                                     cwd=repo, env=env, timeout=20)
    result = json.loads(output)
    assert result["ok"]
    return result["data"]

guide = "guide/README.md"
path = "api/README.md"
initial = {guide: b"\xef\xbb\xbf# Setpu\r\n\r\nOpen the folder.\r\n",
           path: b"# Refernce\n\nRetries: 2\n", "NOTICE.txt": b"Keep this file unchanged."}
expected = {**initial, guide: initial[guide].replace(b"Setpu", b"Setup"), path: b"# Reference\n\nRetries: 3\n"}
git("init", "-q", "-b", "orchard", "--template=")
for name, data in initial.items():
    (repo / name).parent.mkdir(exist_ok=True)
    (repo / name).write_bytes(data)
git("add", ".")
git("commit", "-qm", "Seed")
git("branch", "sibling")
head = git("rev-parse", "HEAD").decode().strip()
(repo / path).write_bytes(initial[path].replace(b": 2", b": 7"))
git("add", path)
(repo / path).write_bytes(initial[path].replace(b": 2", b": 9"))
index = git("ls-files", "--stage", "-z")
refs = git("show-ref").splitlines()
opened = api("open", path=guide)
api("edit", path=guide, head=head, expected_version=opened["version"], body=expected[guide].decode())

for phase in ("draft", "reopen"):
    subprocess.run([root / "Helpers/TestReview", repo, "orchard", head], check=True, cwd=root,
                   env=dict(env, REVIEW_PHASE=phase), timeout=90)
    assert git("symbolic-ref", "HEAD") == b"refs/heads/orchard\n"
    assert git("rev-parse", "HEAD").decode().strip() == head
    assert git("ls-files", "--stage", "-z") == index
    for name, data in initial.items():
        assert (repo / name).read_bytes() == (data.replace(b": 2", b": 9") if name == path else data)
    if phase == "draft":
        assert git("show-ref").splitlines() == refs

commit = git("rev-parse", "refs/heads/kept").strip()
assert sorted(git("show-ref").splitlines()) == sorted(refs + [commit + b" refs/heads/kept"])
assert git("rev-list", "--parents", "-1", "kept").split() == [commit, head.encode()]
assert git("ls-tree", "-r", "--name-only", "kept").decode().splitlines() == sorted(expected)
for name, data in expected.items():
    assert git("show", "kept:" + name) == data
assert api("open", path=guide)["content"] == expected[guide].decode()
print("Verified Mac import, failed second draft, restart, restored commit and unchanged source")
PY

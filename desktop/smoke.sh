#!/bin/bash
# Test the GUI on a temporary Git checkout without touching the default Grove home.
set -euo pipefail
cd "$(dirname "$0")"
cli="${GROVE_CLI:-$PWD/target/core/bin/grove}"
if [[ $# == 0 ]]; then
    zig build -Dcapture=true "-Dcore=${GROVE_LIB_DIR:-target/core/lib}/libgrove.a"
    app="$PWD/zig-out/bin/Banian"
else
    app="$1"
fi
mkdir -p target
export GROVE_HOME="$(mktemp -d "$PWD/target/grove-ui-test.XXXXXXXX")"
trap 'rm -rf "$GROVE_HOME"' EXIT
repo="$GROVE_HOME/fixture 桜"
git init -q --initial-branch=main "$repo"
mkdir "$repo/grove"
printf '# Grove fixture\n' > "$repo/README.md"
git -C "$repo" add README.md
git -C "$repo" -c user.name=Grove -c user.email=grove@example.invalid -c commit.gpgSign=false commit -qm "Seed"
head="$(git -C "$repo" rev-parse HEAD)"
# The commit, index, working file and private edit must remain distinct.
printf 'Staged draft\n' > "$repo/README.md"
git -C "$repo" add README.md
git -C "$repo" ls-files --stage -z > "$GROVE_HOME/index.before"
printf 'Local work in progress\n' > "$repo/README.md"
before="$(shasum -a 256 "$repo/README.md")"
git -C "$repo" status --porcelain -z > "$GROVE_HOME/status.before"
unset GROVE_HOST_TEST GROVE_CAPTURE GROVE_SMOKE GROVE_PICK GROVE_METER GROVE_COMPACT GROVE_MOUSE_PICK GROVE_GALLERY_SMOKE GROVE_PAGE GROVE_RECOVERY GROVE_DRAFT_GUARD
GROVE_CAPTURE="$GROVE_HOME/gallery.png" GROVE_HOME="$GROVE_HOME/unused" GROVE_GALLERY_SMOKE=1 "$app" --components
test -s "$GROVE_HOME/gallery.png"
test ! -e "$GROVE_HOME/unused"
"$cli" branch --repo "$repo" --branch main >/dev/null
check_host_window() {
    GROVE_HOST_TEST=1 python3 -c 'import subprocess,sys; subprocess.run(sys.argv[1:], timeout=30, check=True)' "$app" --repo "$repo"
}
check_host_window
"$cli" dialog --repo "$repo" --dialog new_issue >/dev/null
check_host_window
"$cli" dialog --repo "$repo" --dialog '' >/dev/null
GROVE_CAPTURE="$GROVE_HOME/start.png" "$app"
GROVE_CAPTURE="$GROVE_HOME/compact.png" GROVE_COMPACT=1 "$app"
GROVE_CAPTURE="$GROVE_HOME/mouse.png" GROVE_MOUSE_PICK=1 GROVE_PICK="$repo" "$app"
GROVE_CAPTURE="$GROVE_HOME/summary.png" GROVE_COMPACT=1 GROVE_PICK="$repo" GROVE_RECOVERY=1 GROVE_METER=1 "$app"
for shot in start compact mouse summary; do test -s "$GROVE_HOME/$shot.png"; done
"$cli" state --repo "$repo" | python3 -c '
import json, sys
view = json.load(sys.stdin)["data"]
assert view["dialog"] == "storage"
assert view["storage"]["status"] in ("ready", "unavailable")
assert view["storage"]["disk_bytes"] is None
'
"$cli" dialog --repo "$repo" --dialog '' >/dev/null
GROVE_SMOKE=1 GROVE_CAPTURE="$GROVE_HOME/issue.png" "$app" --repo "$repo"
test -s "$GROVE_HOME/issue.png"
"$cli" tab --repo "$repo" --tab code >/dev/null
GROVE_CAPTURE="$GROVE_HOME/reopened.png" GROVE_PICK="$repo" GROVE_COMPACT=1 "$app"
test -s "$GROVE_HOME/reopened.png"
"$cli" state --repo "$repo" | python3 -I -c '
import json, sys
state = json.load(sys.stdin)["data"]
assert (state["branch"], state["tab"], state["path"]) == ("main", "code", "README.md")
assert state["edited"] and state["content"] == "grove\n# Grove fixture\n"
assert state["issues"][0]["title"] == "smoke"
'
# A different private home must see the commit, without the edit or discussion.
other="$(mktemp -d "$GROVE_HOME/other.XXXXXXXX")"
GROVE_HOME="$other" "$cli" open --repo "$repo" --path README.md | python3 -I -c '
import json, sys
state = json.load(sys.stdin)["data"]
assert state["branch"] == "main" and state["content"] == "# Grove fixture\n"
assert not state["edited"] and not state["issues"]
'
test "$(git -C "$repo" symbolic-ref --short HEAD)" = main
test "$(git -C "$repo" rev-parse HEAD)" = "$head"
git -C "$repo" ls-files --stage -z | cmp - "$GROVE_HOME/index.before"
git -C "$repo" status --porcelain -z | cmp - "$GROVE_HOME/status.before"
test "$(shasum -a 256 "$repo/README.md")" = "$before"
echo "Verified private edit after reopen, separate home, unchanged index and working tree"

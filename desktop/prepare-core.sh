#!/usr/bin/env bash
# Explicit build-time fetch only. Never clone or start a server at app launch.
set -euo pipefail
cd "$(dirname "$0")"
pin="$(cat hub-revision)"
[[ "$pin" =~ ^[0-9a-f]{40}$ ]] || { echo "Invalid Hub revision" >&2; exit 1; }
mkdir -p target
if [[ $# == 0 ]]; then
    hub="$PWD/target/hub"
    if [[ ! -e "$hub" ]]; then
        git init -q "$hub"
    fi
    if ! git -C "$hub" cat-file -e "$pin^{commit}" 2>/dev/null; then
        git -C "$hub" fetch --depth=1 --no-tags https://github.com/smithersai/hub.git "$pin"
    fi
    if [[ -n "$(git -C "$hub" status --porcelain)" ]]; then
        echo "The cached Hub checkout has edits. Save them before preparing the core." >&2
        exit 1
    fi
    git -C "$hub" checkout --quiet --detach "$pin"
elif [[ $# == 1 ]]; then
    hub="$(cd "$1" && pwd -P)"
else
    echo "usage: ./prepare-core.sh [path-to-pinned-hub]" >&2
    exit 2
fi
if [[ "$(git -C "$hub" rev-parse HEAD)" != "$pin" || -n "$(git -C "$hub" status --porcelain)" ]]; then
    echo "Use a clean Hub checkout at $pin, or run ./prepare-core.sh without a path." >&2
    exit 1
fi
out="$PWD/target/core"
(cd "$hub" && zig build grove -Doptimize=ReleaseSafe --prefix "$out")
test -s "$out/lib/libgrove.a" && test -x "$out/bin/grove" || {
    echo "Hub did not produce the Grove library and CLI." >&2
    exit 1
}

#!/bin/bash
# Build a locally signed macOS bundle with the native Zig library linked in.
set -euo pipefail
cd "$(dirname "$0")"
if [[ "$#" == 0 ]]; then
    zig build -Doptimize=ReleaseSafe "-Dcore=${GROVE_LIB_DIR:-target/core/lib}/libgrove.a"
    binary="$PWD/zig-out/bin/Banian"
elif [[ "$#" == 1 && -x "$1" ]]; then
    binary="$1"
else
    echo "usage: ./bundle.sh [path-to-built-Banian]" >&2
    exit 2
fi
mkdir -p target
staging="$(mktemp -d "$PWD/target/bundle.XXXXXXXX")"
trap 'rm -rf "$staging"' EXIT
app="$staging/Banian.app"
icons="$staging/Banian.iconset"
mkdir -p "$app/Contents/Helpers" "$app/Contents/MacOS" "$app/Contents/Resources" "$icons"
cp -c "$binary" "$app/Contents/MacOS/Banian"
install -m 755 "${GROVE_CLI:-target/core/bin/grove}" "$app/Contents/Helpers/grove"
codesign --force --sign - "$app/Contents/Helpers/grove"
install -m 644 Info.plist "$app/Contents/Info.plist"
install -m 644 assets/Newsreader-OFL.txt "$app/Contents/Resources/Newsreader-OFL.txt"
install -m 644 assets/zgpui-* "$app/Contents/Resources/"
install -m 644 ../LICENSE "$app/Contents/Resources/Banian-LICENSE"
plutil -lint "$app/Contents/Info.plist"
for size in 16 32 128 256 512; do
    sips -z "$size" "$size" ../web/art/banian.png --out "$icons/icon_${size}x${size}.png" >/dev/null
    sips -z "$((2*size))" "$((2*size))" ../web/art/banian.png --out "$icons/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns -o "$app/Contents/Resources/Banian.icns" "$icons"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
if [[ -e target/Banian.app ]]; then
    mv target/Banian.app "$staging/previous.app"
fi
mv "$app" target/Banian.app
echo "Built $PWD/target/Banian.app"

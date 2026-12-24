#!/usr/bin/env bash
set -euo pipefail
v=$(node -p "require('./src-tauri/tauri.conf.json').version")
app="target/$TARGET/release/bundle/macos/BuddySwitch.app"
name="BuddySwitch_${v}_${ARCH}"
check_app() {
  local bundle="$1"
  test "$(lipo -archs "$bundle/Contents/MacOS/BuddySwitch")" = "$ARCH"
  test "$(plutil -extract CFBundleShortVersionString raw "$bundle/Contents/Info.plist")" = "$v"
  codesign --verify --strict --deep --verbose=2 "$bundle"
  codesign -dv "$bundle" 2>&1 | grep 'Signature=adhoc'
}
codesign --force --sign - --timestamp=none "$app"
check_app "$app"
mkdir -p mac-dist
archive="mac-dist/$name.app.tar.gz"
COPYFILE_DISABLE=1 tar -czf "$archive" -C "$(dirname "$app")" BuddySwitch.app
tmp=$(mktemp -d)
tar -xzf "$archive" -C "$tmp"
check_app "$tmp/BuddySwitch.app"
sh scripts/make-dmg.sh "$v" "$ARCH" "$app"
dmg="mac-dist/$name.dmg"
mv "$name.dmg" "$dmg"
hdiutil verify "$dmg"
mkdir "$tmp/mount"
hdiutil attach -readonly -nobrowse -mountpoint "$tmp/mount" "$dmg"
trap 'hdiutil detach "$tmp/mount"' EXIT
test -L "$tmp/mount/Applications"
check_app "$tmp/mount/BuddySwitch.app"

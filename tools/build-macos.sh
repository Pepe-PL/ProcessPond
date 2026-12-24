#!/bin/bash
# Builds the macOS version into dist/:
#   ProcessPond.app          the wallpaper, for Apple silicon and Intel
#   ProcessPond-macOS.zip    the same, packed for sharing
#
# Usage:  tools/build-macos.sh
# Needs only the Xcode command line tools (xcode-select --install).
#
# SIGN_IDENTITY="Apple Development: ..." signs with your own certificate. Without it the app is signed
# only for this Mac ("ad hoc"), and macOS asks for the sound permission again after each build.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
dist="$root/dist"
app="$dist/ProcessPond.app"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

if pgrep -xq ProcessPond; then
  echo "Quit ProcessPond first (fish icon in the menu bar > Quit)." >&2
  exit 1
fi

# --- program, once per processor type
binaries=()
for arch in arm64 x86_64; do
  # Separate folders: newer Swift versions put both results in the same place.
  options=(--package-path "$root/macos" --scratch-path "$root/macos/.build/$arch" -c release --product ProcessPond --triple "$arch-apple-macosx14.2")
  swift build "${options[@]}"
  binaries+=("$(swift build "${options[@]}" --show-bin-path)/ProcessPond")
done

# --- app
rm -rf "$app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
lipo -create "${binaries[@]}" -output "$app/Contents/MacOS/ProcessPond"
cp "$root/macos/Resources/Info.plist" "$app/Contents/Info.plist"
cp -R "$root/macos/Resources/"*.lproj "$app/Contents/Resources/"
cp "$root/LICENSE" "$app/Contents/Resources/LICENSE.txt"
cp "$root/NOTICE" "$app/Contents/Resources/NOTICE.txt"
# Only the page itself: Lively's preview pictures are not needed here.
rsync -a --exclude .DS_Store --exclude preview.gif --exclude thumbnail.jpg --exclude LivelyInfo.json \
  "$root/wallpaper" "$app/Contents/Resources/"
swift "$root/macos/icon.swift" "$root/docs/images/logo.svg" "$work/AppIcon.iconset"
iconutil -c icns "$work/AppIcon.iconset" -o "$app/Contents/Resources/AppIcon.icns"

codesign --force --sign "${SIGN_IDENTITY:--}" "$app"
codesign --verify --strict "$app"

rm -f "$dist/ProcessPond-macOS.zip"
ditto -c -k --keepParent "$app" "$dist/ProcessPond-macOS.zip"
du -sh "$app" "$dist/ProcessPond-macOS.zip"

#!/usr/bin/env bash
# SPDX-License-Identifier: MIT
# Build only. Do not activate the extension or launch the host.
set -euo pipefail

out=${1:?Pass a new output directory}
team=${CAMERA_TEAM_ID:-UNSIGNED00}
if [[ ! "$team" =~ ^[A-Z0-9]{10}$ ]]; then
  echo "CAMERA_TEAM_ID must contain 10 uppercase letters or digits." >&2
  exit 1
fi
mkdir -p "$(dirname "$out")"
mkdir "$out"
out=$(cd "$out" && pwd)
cd "$(dirname "$0")"

host="$out/Scrcpy Plus Camera.app/Contents"
extension="$host/Library/SystemExtensions/com.monsterxia.scrcpyplus.camera.extension.systemextension/Contents"
bundle() {
  local name="$1" contents="$2"
  mkdir -p "$contents/MacOS" "$contents/Resources"
  sed "s/@TEAM@/$team/g" "$name/Info.plist" > "$contents/Info.plist"
  sed "s/@TEAM@/$team/g" "$name/$name.entitlements" > "$out/$name.entitlements"
  cp -R "$name"/*.lproj "$contents/Resources/"
  plutil -lint "$contents/Info.plist" "$out/$name.entitlements" "$contents"/Resources/*.lproj/*.strings
}
bundle Host "$host"
bundle Extension "$extension"

compile() {
  xcrun --sdk macosx swiftc -swift-version 5 -target "$(uname -m)-apple-macos13.0" \
    -framework Foundation -framework CoreMediaIO -framework CoreMedia -framework CoreVideo \
    -framework CoreAudio -framework Security -framework AVFoundation Shared.swift "$@"
}
compile -O -framework SystemExtensions -framework AppKit Host/*.swift -o "$host/MacOS/CameraHost"
compile -O Extension/*.swift -o "$extension/MacOS/CameraExtension"
compile -parse-as-library Host/Writer.swift Tests/WriterTest.swift -o "$out/WriterTest"
compile -parse-as-library Host/Writer.swift Extension/Frames.swift Extension/Camera.swift Tests/ExtensionTest.swift \
  -o "$out/ExtensionTest"
"$out/WriterTest"
"$out/ExtensionTest"

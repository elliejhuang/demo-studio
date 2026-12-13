#!/usr/bin/env bash
# Builds the macOS recorder and puts it at ./bin/demo-recorder
#
# Compiles with swiftc directly (no SwiftPM) so it works with just the Xcode
# Command Line Tools, even older ones. recorder/Package.swift is there if you'd
# rather open the recorder in Xcode.
set -euo pipefail
cd "$(dirname "$0")/.."

if ! command -v swiftc >/dev/null 2>&1; then
  echo "swiftc not found. Install the Command Line Tools: xcode-select --install" >&2
  exit 1
fi

mkdir -p bin
swiftc -O \
  -target "$(uname -m)-apple-macos13.0" \
  -sdk "$(xcrun --show-sdk-path)" \
  -module-name DemoRecorder \
  recorder/Sources/DemoRecorder/*.swift \
  -o bin/demo-recorder

echo "Built bin/demo-recorder"

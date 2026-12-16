#!/usr/bin/env bash
# Builds the macOS recorder and puts it at ./bin/demo-recorder
#   ./scripts/build-recorder.sh        build
#   ./scripts/build-recorder.sh test   build, then run the recorder's unit tests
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

SWIFTC=(swiftc -target "$(uname -m)-apple-macos13.0" -sdk "$(xcrun --show-sdk-path)" -module-name DemoRecorder)

mkdir -p bin
"${SWIFTC[@]}" -O recorder/Sources/DemoRecorder/*.swift -o bin/demo-recorder
echo "Built bin/demo-recorder"

if [[ "${1:-}" == "test" ]]; then
  # The tests use every source file except main.swift (which starts the CLI).
  mkdir -p recorder/.build
  sources=()
  for f in recorder/Sources/DemoRecorder/*.swift; do
    [[ "$(basename "$f")" == "main.swift" ]] || sources+=("$f")
  done
  "${SWIFTC[@]}" "${sources[@]}" recorder/Tests/main.swift -o recorder/.build/recorder-tests
  echo "Running recorder tests"
  recorder/.build/recorder-tests
fi

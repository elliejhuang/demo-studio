#!/usr/bin/env bash
# One-command setup for Demo Studio.
#
#   ./scripts/setup.sh              check requirements, build the recorder,
#                                   install the editor, then start the editor
#   ./scripts/setup.sh --no-start   do everything except start the editor
#
# Safe to run again any time. It never installs system software for you: if
# something is missing it says what to run and stops.
set -euo pipefail
cd "$(dirname "$0")/.."

START=1
for arg in "$@"; do
  case "$arg" in
    --no-start) START=0 ;;
    -h|--help)
      sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *) echo "Unknown option: $arg (try --help)" >&2; exit 2 ;;
  esac
done

if [ -t 1 ]; then
  GREEN=$'\033[32m'; RED=$'\033[31m'; DIM=$'\033[2m'; BOLD=$'\033[1m'; OFF=$'\033[0m'
else
  GREEN=""; RED=""; DIM=""; BOLD=""; OFF=""
fi
ok()   { echo "  ${GREEN}✓${OFF} $1"; }
bad()  { echo "  ${RED}✗${OFF} $1"; MISSING=1; }
hint() { echo "      ${DIM}$1${OFF}"; }
MISSING=0
NEED_BREW=0

echo "${BOLD}Demo Studio setup${OFF}"
echo
echo "1. Checking requirements"

# macOS 13+
if [ "$(uname -s)" != "Darwin" ]; then
  bad "macOS is required (the recorder uses macOS screen recording)"
else
  MAC_MAJOR="$(sw_vers -productVersion | cut -d. -f1)"
  if [ "$MAC_MAJOR" -ge 13 ]; then
    ok "macOS $(sw_vers -productVersion)"
  else
    bad "macOS 13 or later is required (you have $(sw_vers -productVersion))"
  fi
fi

# Xcode Command Line Tools (swiftc)
# macOS ships a stand-in swiftc even without the tools, so ask xcode-select whether they are really there.
if xcode-select -p >/dev/null 2>&1 && command -v swiftc >/dev/null 2>&1; then
  ok "Swift compiler (Xcode Command Line Tools)"
else
  bad "Xcode Command Line Tools not found"
  hint "install with: xcode-select --install"
fi

# Node 20.19+ or 22.12+ (what Vite needs)
if command -v node >/dev/null 2>&1; then
  NODE_V="$(node -v | sed 's/^v//')"
  NODE_MAJOR="$(echo "$NODE_V" | cut -d. -f1)"
  NODE_MINOR="$(echo "$NODE_V" | cut -d. -f2)"
  NODE_OK=0
  if [ "$NODE_MAJOR" -gt 22 ]; then NODE_OK=1
  elif [ "$NODE_MAJOR" -eq 22 ] && [ "$NODE_MINOR" -ge 12 ]; then NODE_OK=1
  elif [ "$NODE_MAJOR" -eq 20 ] && [ "$NODE_MINOR" -ge 19 ]; then NODE_OK=1
  fi
  if [ "$NODE_OK" -eq 1 ]; then
    ok "Node $NODE_V"
  else
    bad "Node $NODE_V is too old (need 20.19+ or 22.12+)"
    hint "install with: brew install node"
    NEED_BREW=1
  fi
else
  bad "Node not found"
  hint "install with: brew install node"
  NEED_BREW=1
fi

# ffmpeg (MP4 export)
if command -v ffmpeg >/dev/null 2>&1; then
  ok "ffmpeg"
else
  bad "ffmpeg not found (needed for MP4 export)"
  hint "install with: brew install ffmpeg"
  NEED_BREW=1
fi

# Google Chrome (export renders frames in headless Chrome)
if [ -d "/Applications/Google Chrome.app" ]; then
  ok "Google Chrome"
else
  bad "Google Chrome not found in /Applications (needed for MP4 export)"
  hint "download from https://www.google.com/chrome/"
fi

if [ "$NEED_BREW" -eq 1 ] && ! command -v brew >/dev/null 2>&1; then
  echo
  echo "  \"brew\" is Homebrew, which this Mac doesn't have. Get it first from https://brew.sh"
fi

if [ "$MISSING" -eq 1 ]; then
  echo
  echo "${RED}Fix the items marked ✗ above, then run this script again.${OFF}"
  exit 1
fi

echo
echo "2. Building the recorder"
./scripts/build-recorder.sh

echo
echo "3. Installing the editor"
npm --prefix editor install --no-audit --no-fund

echo
echo "4. Checking recorder permissions"
# doctor exits non-zero when a permission is missing; that's information here, not a failure.
if ./bin/demo-recorder doctor; then
  PERMS_OK=1
else
  PERMS_OK=0
fi

echo
echo "${BOLD}Setup done.${OFF}"
if [ "$PERMS_OK" -eq 0 ]; then
  echo
  echo "Before you record, grant the missing permissions above:"
  echo "  ./bin/demo-recorder doctor --fix"
fi
echo
echo "To record:  ./bin/demo-recorder"
echo "To edit:    npm --prefix editor run dev"

if [ "$START" -eq 1 ]; then
  echo
  echo "Starting the editor (press Ctrl+C to stop)..."
  exec npm --prefix editor run dev
fi

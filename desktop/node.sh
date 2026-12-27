#!/bin/sh
# `node` for the scripts the app and Claude Code run: the one inside the app.
ELECTRON_RUN_AS_NODE=1 exec "$DEMO_STUDIO_NODE" "$@"

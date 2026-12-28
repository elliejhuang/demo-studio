# Handoff: the Mac app, 28 December 2026

**Branch:** merged into `main` · **Pull request:** [#32](https://github.com/elliejhuang/demo-studio/pull/32) · **Guide:** [app.md](app.md)

## How it works
- The app (Electron, in `desktop/`) is a window around the same editor. `desktop/server.mjs` stands in for Vite: it serves the built page and runs the routes in `editor/vite.config.ts`, for this Mac only.
- `desktop/main.mjs` has the window, the menus, recording and quitting. The recorder, ffmpeg and `scripts/` are inside the app.
- Files are kept in `Movies/Demo Studio`. `DEMO_STUDIO_HOME` tells the code where that is. Running from Terminal still uses the repo's own folders.
- **Claude → Apply Comments Automatically** (off at first) runs `scripts/watch-reviews.mjs`, using that person's own Claude Code.

## How it's built
- GitHub builds and tests it (`.github/workflows/mac-app.yml`) on pull requests that touch the app, editor, recorder or scripts. To start it by hand: Actions → Mac app → Run workflow. The app is under Artifacts on the run's page.
- If a run fails without starting, GitHub had no Mac free. Run it again.
- On a Mac: `npm --prefix editor install`, `npm --prefix desktop install`, then `npm --prefix desktop run build`.
- Latest build: [run 52211432229](https://github.com/elliejhuang/demo-studio/actions/runs/52211432229), from `main` at `be34875`, kept until 28 March 2027. Apple chips only.

## Next
- Install that build on a Mac and record the screen with a few clicks. Check that the recording appears in the list with zooms.
- List screens with Electron's `screen.getAllDisplays()` in `recordScreen()`. The list it uses now sometimes comes back empty on Linux, which makes the recording test fail there now and then.

## Waiting on Ellie
- Apple's developer membership ($99 a year)? Without it, macOS blocks the app the first time and people have to allow it in System Settings.
- An icon: the app still has Electron's own.

## How it was tested
- On GitHub's Mac, with the built app: opens, imports, exports, applies comments with a stand-in for Claude Code, quits, keeps settings → passed.
- On Linux: recording from the menu with a stand-in recorder → passed, apart from the empty screen list above.
- Not tested: recording a real screen, microphone, computer sound or camera; the permission prompts; the real Claude Code; opening a downloaded copy past the macOS warning.
- Still separate installs: Google Chrome (export), whisper.cpp and its model (captions), Claude Code.

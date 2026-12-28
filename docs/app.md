# The Mac app

Demo Studio as an app you open like any other: no Terminal, Node or ffmpeg to install. It's in `desktop/`.

## Using it

- **Record** from the **Record** menu: a screen or one window, with your microphone, computer sound or camera ticked if you want them. The window hides while you record. Stop with **● Stop** in the menu bar or ⌃⌘R.
- **Your files** are in `Movies/Demo Studio` (**File → Show Demo Studio Folder**): `recordings/`, `projects/`, `outputs/` and `audio/`.
- **Permissions:** macOS asks you to turn on Demo Studio under Screen & System Audio Recording, and under Accessibility for clicks.
- **Exporting** needs Google Chrome in `/Applications`.
- **Captions** need `brew install whisper-cpp`, and the speech model from the README saved in `Movies/Demo Studio/models`.
- **Claude → Apply Comments Automatically** has Claude Code make the changes when you press **Copy for Claude**. It's off until you turn it on. It needs Claude Code installed and signed in on that Mac, and uses that person's account. Without it, paste the comments into any chat with Claude.

## Building it

On a Mac with Node and the Xcode Command Line Tools:

```bash
npm --prefix editor install
npm --prefix desktop install
npm --prefix desktop run build
```

This makes `desktop/dist/Demo-Studio-arm64.zip` (`x64` on an Intel Mac). The app only runs on the kind of Mac it was built on.

`npm --prefix desktop test` opens the app and uses it, after `npm --prefix desktop run bundle`.

**Signing.** Without an Apple Developer ID, macOS stops the app the first time: the person has to allow it in System Settings → Privacy & Security. macOS may also ask for permissions again after each new build. `SIGN_AS="Developer ID Application: …"` signs it; it then still has to be notarized by Apple.

## How it works

The window shows the same editor. `desktop/server.mjs` stands in for Vite: it serves the built page and runs the routes in `editor/vite.config.ts`, for this Mac only. `DEMO_STUDIO_HOME` tells the routes and `scripts/` where your files are. The recorder, ffmpeg and a copy of `scripts/` are inside the app, and scripts run with the app's own Node.

ffmpeg is included as a separate program under the GPL; its license is beside it in the app.

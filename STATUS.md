# Demo Studio: status, usage and next steps

_Last updated 2026-12-13. The README has the full reference for the recorder; this file is the short version of where things stand._

## Where things are

**Phase 1 (Recorder): built, mostly tested.** Phases 2 and 3 are not started.

| Phase | What | State |
|---|---|---|
| 1 | Recorder: records a screen or one window, logs clicks and cursor | Working. One real take made (video + cursor OK). Click logging still needs a clean test |
| 2 | Editor in the browser: auto zoom, tap indicators, smooth cursor, backgrounds, aspect ratios, timeline, MP4 export | Started. Chunk 1 done: `editor/` (Vite + React) lists recordings, plays the video, draws the cursor and click ripples from events.json, and has a scrubber with click ticks. Run with `npm --prefix editor run dev`. Chunk 2 done: auto zoom toward each click (level, zoom in, hold, zoom out, easing; nearby clicks merge into one zoom; shaded bars on the scrubber show each one). Takes with no clicks get optional made-up test clicks. Chunk 3 done: gradient, solid or image background with padding, rounded corners and shadow (the recording is never stretched). Recordings can be deleted from the sidebar (moves to Trash). Chunk 4 done: timeline. Each zoom can be dragged, edited (level, hold, in/out, focus point) or deleted, and you can add your own; trim handles, cut sections and speed-up sections (0.25x to 8x) change playback and the final length shown. The editor has two tabs: Edit (filmstrip timeline with big trim handles, zoom and speed/cut boxes, icon play button, Space to play/pause) and Style (background, frame, and a Chrome-style fake browser header with tab title and address to hide your real tabs and bookmarks). Zooms open into a focused lane split into zoom in, hold and zoom out, with a floating pop-up for level and focus; cutting works like iMovie (⌘B, click a piece, Delete, Restore); speed sections go from 0.25x to 8x. Every edit auto-saves to `projects/<recording>.json` (not in git) and reloads with the page. Chunk 5 done: MP4 export. The Export MP4 button (top right of the player, with a size menu: 1920, 2560 or 3840 wide, at 30 fps) renders the real editor page in headless Google Chrome one frame at a time, honouring trim, cuts, speed sections, zoom, cursor, background and browser header, and pipes the frames into ffmpeg (H.264, yuv420p). Files land in `outputs/` (not in git), with a progress bar, Cancel, and Show in Finder. Needs Google Chrome in /Applications and ffmpeg on the PATH; renders at roughly 12 frames per second, so a 25 s take takes about a minute. Edits are saved before each export. Chunk 6 done: aspect ratios and cleanup. A Shape panel in the Style tab picks Auto, 16:9, 1:1, 4:5 or 9:16; the recording is fitted inside the padded frame and centred, the browser header scales with the recording, and the export size menu is the longest side (so 9:16 comes out 1080×1920). Recordings can be renamed from the sidebar (pencil or double-click; the saved edits move with them). The sidebar no longer shows click, sample or size info. Reset edits and Save sit side by side in the top bar; Save greys out as "All changes saved" (⌘S also saves, and edits still auto-save after 4 s idle). Fixed playback not starting when the playhead sat just outside the trim range. Timeline polish: selecting a zoom outlines it (no × button) and its edges can be dragged to lengthen or shorten it; double-clicking zooms the whole timeline to that zoom with a draggable playhead; any of a zoom's three parts (zoom in, hold, zoom out) can be switched off or dragged to nothing. Each clip has its own outline with a gap between clips; deleting a clip closes the gap, and a selected clip's edges can be dragged to shorten it or bring back cut footage without touching its neighbour (the timeline scale never changes while editing). Deleting a clip at the start or end of the video pulls the trim in, so the playhead can't go back to it. ← / → nudge the playhead a frame (Shift: a second); + / - / 0 or ⌘-scroll zoom the timeline, sideways scroll pans. Export size and Export MP4 now sit in the top bar next to Reset edits and Save. Phase 3 started: the edit spec is now versioned (`docs/edit-spec.md`). `projects/<recording>.json` is version 2 with a review status (Draft, In review, Changes requested, Approved), a server-stamped `revision` and `updatedAt`, and older files upgrade to Draft on load. The top bar has a status picker and a Versions menu to save named snapshots (`projects/<recording>.versions/`) and restore one. Next: pinned comments and the watcher that applies them |
| 3 | Agent review loop: versions, statuses, pinned comments, JSON edit spec, watcher | Not started |

Code is on GitHub (private): https://github.com/elliejhuang/demo-studio

### What's been verified

- Compiles cleanly. Records a window or display to H.264 MP4 (60 fps, full Retina resolution).
- A real 12-second Figma take saved a correct video and 362 cursor positions, with no dropped frames.
- Video length and events.json agree to within one frame, so event times line up with the video.
- Window moves and resizes are logged.
- The click listener and polling fallback both work. The live test caught 4 clicks via polling.

### Known issues and open questions

- **Accessibility is not granted yet.** Without it macOS silently drops click events from the listener, so the recorder uses a polling fallback. That catches normal clicks but can miss very quick trackpad taps. Fix: turn on Accessibility for the app you record from, then quit and reopen that app.
- **Clicks in a real take are untested.** The one real take had 0 clicks, because of the Accessibility problem above. Next take should include clicks, so we can check each click time against the video.
- **Window resize mid-take.** If the recorded window is resized during a take, cursor positions after that point may not match the video pixels. The Phase 2 editor will need to handle this. For now, don't resize the window while recording.
- **Command Line Tools are old (macOS 13 era).** `swift build` doesn't work, so the build script calls `swiftc` directly. It works fine. Updating the tools in Software Update is worth doing eventually.
- **Mac-only, local-only.** Nothing leaves your Mac. `bin/` and `recordings/` are not in git.

## How to use it

### One-time setup

Shortcut: `./scripts/setup.sh` checks requirements, builds the recorder, installs the editor and starts it. The steps below are what it does, plus the permissions you grant yourself.

1. Build: `./scripts/build-recorder.sh`
2. In System Settings → Privacy & Security, turn on these for **the app you run the recorder from** (Terminal, iTerm, VS Code or Claude):
   - **Screen & System Audio Recording** (required)
   - **Accessibility** (needed for reliable clicks)
3. Quit that app with ⌘Q and reopen it.
4. Check: `./bin/demo-recorder doctor --live`, clicking a few times during the 5 seconds. Aim for "click listener active".

Permissions belong to the terminal app, so each terminal app you use needs its own.

### Recording

```bash
./bin/demo-recorder                        # pick a display or window from a list
./bin/demo-recorder record --app Figma     # skip the menu
./bin/demo-recorder record --duration 20   # stops by itself after 20 seconds
./bin/demo-recorder list                   # windows and their IDs
./bin/demo-recorder --help                 # every option
```

1. Get your prototype ready. Don't resize the window.
2. Run the recorder, pick the window, and switch to your prototype during the 3-second countdown.
3. Click through the prototype the way you'd demo it.
4. Press **Enter in the terminal** (or Ctrl-C) to stop.

Each take saves to `recordings/<date>_<app>/` as `recording.mp4` (no cursor drawn in it, on purpose) and `events.json` (clicks, cursor, scrolls, window moves).

### Running it from any terminal

From outside the project folder, use the full path, or add an alias:

```bash
echo 'alias demo-record="\"/Users/elliehuang/Claude Code/Demo studio for design/bin/demo-recorder\""' >> ~/.zshrc
```

Recordings always land in this project's `recordings/` folder.

## Where this is going

### Immediate: finish testing Phase 1

1. Turn on Accessibility, restart the app, and confirm `doctor` says "click listener active".
2. Record a take with 5-10 clicks in your prototype.
3. Check that each click time in events.json matches the moment in the video. This is the foundation everything in Phase 2 builds on.

### Phase 2: the editor (React + Vite + headless Chrome + FFmpeg, on localhost)

- Import a recording folder (video + events.json) into a project.
- **Auto zoom** toward each click, then ease back out, with settings for zoom level, speed and easing.
- **Tap indicators** at each click: circle or ripple, with style and color settings.
- **Smoothed cursor**, drawn from the event log.
- **Background**: gradient, solid color or image, with padding, rounded corners and a shadow.
- **Aspect ratios**: 16:9, 1:1, 4:5 and 9:16, with live preview.
- **Timeline**: trim the start and end, cut sections, drag, edit or delete any auto zoom.
- **Export** MP4 at 1080p or higher.

I'll build it in chunks and stop for testing along the way: import and preview first, then zoom and cursor, then background and aspect ratios, then the timeline, then export (all done). Export used headless Chrome rendering the editor itself instead of Remotion, so it matches the preview exactly.

### Phase 3: agent review loop

- Each video gets versions and a status: draft, in review, requesting changes, approved.
- Pause the preview, click a spot and leave a comment pinned to that time and place.
- Every edit is stored as a readable JSON edit spec (zooms, cuts, overlays, settings) so an AI agent can change it.
- Setting a video to "requesting changes" makes a watcher pick up your comments, apply them by editing the spec, save a new version and set the status back to "in review".

### Decisions to make before Phase 2

- **Window resizing mid-take:** is it something you'll do while recording? If yes, the editor has to follow the window's movement, which is more work. If no, I'll warn about it and keep it simple.
- **Where projects live:** a `projects/` folder next to `recordings/` is the plan (plain files, easy to read). Say so if you'd rather keep them elsewhere.

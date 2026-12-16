# Demo Studio: status, usage and next steps

_Last updated 2026-12-15. The README has the full reference for the recorder; this file is the short version of where things stand._

## Where things are

**All three phases are built:** the recorder, the editor (with audio and MP4 export) and the agent review loop. What's left is mostly testing with real takes.

| Phase | What | State |
|---|---|---|
| 1 | Recorder: records a screen or one window, logs clicks and cursor | Working. One real take made (video + cursor OK). Click logging still needs a clean test |
| 2 | Editor in the browser: auto zoom, tap indicators, smooth cursor, backgrounds, aspect ratios, timeline, MP4 export | Done. `editor/` (Vite + React), run with `./scripts/setup.sh` or `npm --prefix editor run dev`. Edit tab: full-width filmstrip timeline (trim from a clip's edge bars, ⌘B to split, Delete to remove a clip), zoom and speed lanes (drag to move, drag edges to resize, click for a pop-up), a Text lane for text overlays (Text or T; drag the text on the video to move it, double-click to type; pop-up for the words, look, alignment, size and fades), hover to preview, ← / → to nudge, + / - / 0 to zoom the timeline, Undo and ⌘Z. **Import media** (or drop files on the sidebar) brings in any video file as a recording, or an image as a 10-second still; its own sound is kept through cuts and speed changes. Style tab: shape (aspect ratio), background and frame, fake Chrome header (tab title, address, light or dark, and a profile picture: none, a colour dot, an initial or your own image), each with its own Reset. Edit tab also has an Audio panel: Clicks (a sound on every click, one setting for the whole video), Music (one track under the whole video) and Sounds (yours, to put at the playhead), with Find music and Find sounds opening a search box in their row for free Creative Commons audio from Openverse. Edits save to `projects/<recording>.json` after a few quiet seconds, or with ⌘S (a small Saved / Saving… / Unsaved label shows which). Export MP4 renders the editor page in headless Chrome into ffmpeg, then mixes in the audio; files land in `outputs/`. |
| 3 | Agent review loop: versions, statuses, pinned comments, JSON edit spec, watcher | Done. A quiet status label (click it to mark Approved) and Versions menu; comments pinned to a time and spot (Comment button, Comments panel, markers on the ruler); comments wait until you press **Send to agent**, which sets Changes requested. `scripts/review.mjs` is the agent's checked edit tool (show, draft, apply, status; it validates text overlays and audio too), the `apply-comments` skill in `.claude/skills/` tells Claude Code how to turn comments into edits, and `scripts/watch-reviews.mjs` runs it headless when a video is waiting. The editor picks up the agent's revision live and asks before overwriting if you had unsaved changes. Spec: `docs/edit-spec.md`. |

**Multi-clip projects (phase 1 of clips): built.** A project is an ordered list of up to 50 clips (recordings, imported videos, images). Import several files at once to make one project, add more by dropping them on the timeline, drag clips to reorder, Delete to remove, trim from a clip's edge bars, and edit each clip's cuts, speed and zooms in its own timeline. Text, sounds, music and comments run along the whole video and follow their footage when clips change. Clips of another shape sit on a blurred copy of themselves (or black bars, or crop). Export renders the whole sequence with each clip's sound. Specs are now version 3 (`docs/edit-spec.md`); version 1 and 2 files open as one-clip projects and export identically (checked byte for byte), and are upgraded on their next save with the old file kept as a version. `scripts/review.mjs` and the `apply-comments` skill work with clips.

**Editor additions (Dec 2026):** pans inside a zoom (Pan in the zoom's pop-up or P; the camera glides sideways at the same zoom level), aiming a zoom or pan by dragging the video, markers (M, on the ruler, saved in the project), a timeline scale that stays put while you trim and cut (a clip's timeline always spans its whole recording), and a purple playhead. Spec: `markers` and `zooms[].pans` in `docs/edit-spec.md`; `scripts/review.mjs` validates and keeps both, and the `apply-comments` skill turns "pan to …" comments into pans.

**Layers (phase 2 of clips): built.** Dragging a clip up, or dropping a file on the strip above the clips row or on the video, adds a layer: a project clip, any other recording or an imported file on top of the video for a stretch of time. One-click layouts: picture in picture in each corner, side by side (the main video glides into its half), above/below, full frame. A Layers lane to move and trim them, drag and corner-resize on the video with snapping, and a pop-up for layout, fit, sound, corners, shadow, start point and speed. Layers play in sync in the preview and export identically with their sound mixed in; zooms stay on the main video and text stays on top. Spec: `layers` in `docs/edit-spec.md` (still version 3; files without layers export byte for byte as before). `scripts/review.mjs` shows and validates layers and fills in boxes from a layout name; the `apply-comments` skill handles "put the phone video next to this", "picture in picture in the corner" and "remove the overlay".

**One timeline (Dec 2026): built.** The separate per-clip timeline is gone: one timeline in project time has the ruler with markers (drag to move them, the playhead follows), overlay tracks above the clips row, the clips as filmstrip tiles, then the Zoom, Speed, Text and Sound lanes. Clips edit like iMovie: click to select (double-click, or the ⋯ on it, for its settings), drag the edge bars to trim (the clip holds still and greys out what will go until you let go, then closes up), ⌘B splits the clip under the playhead into two clips, Delete removes, drag left or right to reorder. Dragging a tile up onto the overlay track makes it a layer at that time (higher tracks draw on top); dragging a layer down puts it back in the sequence. Any selected clip, main or layer, gets a box on the video to move and resize anywhere in the output frame (the padding around the recording area included), with a light grid over the whole frame, margin guides and snapping to the grid, margins, centre lines, the recording area's edges and the other pictures' edges (a snapped edge holds until you pull it about 10px away, so it doesn't flick between lines; Shift frees the shape, Option stops snapping, Escape puts it back, and a whole drag undoes in one step). A clip dragged up onto a track, or a layer moved along one, can start anywhere in the video (what runs past the end is cut off), snapping lightly to the playhead and clip and layer edges; layer blocks are as tall as the clips row. The Audio panel lists the sounds you've added under Sounds (Add at playhead, ×), with Find sounds in the row itself. Shift- or ⌘-click selects several clips (or layers): Delete removes them together, a drag moves them together, and clips share a "3 clips" settings card. Right-click the timeline or the video for the tools; a sun / moon button switches the timeline between dark and light; the top bar moves into slim icon columns beside the video when there's about 60px either side. Dragging a clip or layer shows a copy under the pointer and an empty slot where it lands (Esc or letting go off the timeline puts it back); clips and layers can also be picked and moved on the video itself. Clip names no longer show on the tiles. Comments: Mark done / Reopen / Delete in the panel and in a pin's note. A How it works card at the foot of the sidebar has the commands to get going and the shortcuts. Each click of a take is a dot on its tile; Delete takes a click out (no ripple, click sound or auto zoom).  Spec: `clips[].box`, `clips[].edit.hiddenClicks` and `layers[].track` in `docs/edit-spec.md`, all optional; `scripts/review.mjs` shows and validates them and the `apply-comments` skill uses them. Untouched projects export byte for byte as before, and a split alone doesn't change the export.

**Timeline and text additions (Dec 2026): built.** Drag a row by its name to reorder the timeline rows (remembered on this Mac, not in the project; Reset row order on right-click), and the video stays pinned in view while you scroll down to the timeline. Text can go anywhere in the frame, padding included, snaps to the frame, pictures and other text (and they to it), and has a colour (five swatches or any colour) and a Shadow switch; preview and export match. ⌘C / ⌘V / ⌘D copy, paste at the playhead and duplicate text, zooms, speed sections, sounds, layers and clips, one undo step each. A title with a part in brackets keeps that part visible. Spec: overlay `color` and `shadow` in `docs/edit-spec.md`; `scripts/review.mjs` validates them and lets text sit anywhere in the frame.

**Vlog tools (Dec 2026): built.** Simplest-possible, iMovie-like versions:
- **Remove pauses** (Edit toolbar) cuts only the short pauses inside talking (0.5 to 1 s of quiet in the 300-3400 Hz voice band, below -35 dB, with at least 0.6 s of sound in the 2 s on each side; 0.1 s kept each side) in the selected clip, or all clips, as ordinary cuts, in one undo step, with a "Removed N pauses · Xs saved" message. Longer quiet, a clip's start and end, and clips with no talking are left alone. **Split at scene changes** (a clip's right-click menu or settings) splits a clip at each hard cut (a scene score worked out on 96x54 frames, black bars left out; 0.2 normal, Fewer 0.3, More 0.14), in one undo step. Waveforms on the clips row and on layer blocks (peaks worked out once by ffmpeg and cached outside the repo).
- **Sound per clip and layer:** Sound on / Muted and a Volume stepper in each one's pop-up; nothing is muted automatically. **Clean up voice** per clip (ffmpeg noise reduction, export only) and **Even out loudness** in the Export MP4 panel (-14 LUFS, on by default).
- **Ready-made titles** from the Text button's menu: Big title, Name and place (lower third), Small note.
- **Transitions:** a marker on each join between clips: None, Dissolve or Dip to black, with a length; Fade in from black and Fade out to black in the Style tab. Audio crossfades across a dissolve.
- **Colour:** Brightness, Contrast, Saturation and Warmth steppers in each clip's pop-up; six looks for the whole video in the Style tab (None, Warm, Soft film, Clean, Cool, B&W).
- **Simpler editor:** no Overlay or Add clips buttons (drag a clip up or drop files on the timeline instead), Split and Comment only in the toolbar, a quiet Saved label instead of a Save button, and a quiet status label (comments set Changes requested; you mark Approved).

Spec: `clips[].cleanVoice`, `clips[].color`, `clips[].transition`, `fades`, `loudness`, `look.grade` and overlay `template` in `docs/edit-spec.md`, all optional; `scripts/review.mjs` validates and shows them and the `apply-comments` skill uses them. Projects that don't use them export frame for frame as before (checked by video md5); the one change for every project is that loudness is evened out on export unless turned off (with it off, the audio is sample for sample as before).

Vlog limits: transitions hold the last and first frames (no extra footage is used for the picture); Clean up voice isn't heard in the preview, and a dissolve's sound in the preview fades each clip rather than overlapping them (the export overlaps them). The colour look grades the clips and layers, not the background or text.

Timeline limits: a zoom that runs across a split shows as two blocks (one per clip), and moving one doesn't move the other; a clip's box keeps the clip's shape (its whole picture fits inside), so a box of another shape letterboxes it.

Layer limits: comments pin to the main video's picture, not to a layer; a layer's recording that no project uses as a clip stays in the sidebar as its own project.

Known gaps: a file imported as a clip and later removed from every project stays in `recordings/`, hidden from the sidebar (deleting a project trashes only the clips it still uses). Credits files for multi-clip exports and very long projects (50 clips of real footage) haven't been tried yet.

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
- **Window resize mid-take.** If the recorded window is resized during a take, cursor positions after that point may not match the video pixels. The editor doesn't handle this yet, so don't resize the window while recording.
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

Built in chunks, in that order, with a test stop after each. Two things differ from the plan: recordings show up in the editor by themselves (no import step), and tap indicators are a fixed white ripple, with no style or color settings yet. Export uses headless Chrome rendering the editor itself instead of Remotion, so it matches the preview exactly. Audio (music, click sounds, sound effects) was added after the plan.

### Phase 3: agent review loop

- Each video gets versions and a status: draft, in review, requesting changes, approved.
- Pause the preview, click a spot and leave a comment pinned to that time and place.
- Every edit is stored as a readable JSON edit spec (zooms, cuts, overlays, settings) so an AI agent can change it.
- Setting a video to "requesting changes" makes a watcher pick up your comments, apply them by editing the spec, save a new version and set the status back to "in review".

Built as planned, with Claude Code as the agent (no API key): see "Review loop" in the README. Tested end to end with a real headless run: it resolved a "speed this up" comment with a 2× section and left a "add music" comment open with an explanation.

### Open decisions

- **Window resizing mid-take:** is it something you'll do while recording? If yes, the editor has to follow the window's movement, which is more work. If no, I'll warn about it and keep it simple.
- **Where projects live:** settled. Edits are plain JSON files in `projects/`, next to `recordings/`.

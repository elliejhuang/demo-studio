# Demo Studio

A local studio for turning Mac screen recordings of design prototypes into polished demo videos.
Everything runs on your Mac, and everything it saves is a plain file you can open and read. Nothing is uploaded anywhere.

You record a prototype with a small command-line recorder that also logs every click and cursor move. You then edit the take in a browser-based editor: auto zoom toward each click, a smoothed cursor, backgrounds and rounded frames, a fake browser header, trim, cut and speed sections, and export to MP4.

## Requirements

- **macOS 13 or later.** The recorder uses ScreenCaptureKit, so it is Mac-only.
- **Xcode Command Line Tools** (`xcode-select --install`) to build the recorder. Full Xcode isn't needed.
- **Node.js 20.19 or later** (or 22.12+) for the editor.
- **Google Chrome** (installed in `/Applications`) and **ffmpeg** on your PATH, for MP4 export. Export renders the editor page frame by frame in headless Chrome and pipes the frames into ffmpeg.

## Quick start

```bash
./scripts/setup.sh
```

That checks the requirements above, builds the recorder, installs the editor, shows which recorder permissions you still need to grant, and starts the editor. Open the URL it prints (usually http://localhost:5173). If something is missing it tells you what to install and stops, and it's safe to run again. Use `./scripts/setup.sh --no-start` to skip starting the editor.

Then grant the recorder its permissions and record (details in "Phase 1" below):

```bash
./bin/demo-recorder doctor --fix
./bin/demo-recorder
```

Prefer to do it by hand? The setup script just runs these:

```bash
./scripts/build-recorder.sh
npm --prefix editor install
npm --prefix editor run dev
```

Pick a project in the sidebar (every recording shows up as one), edit it, then press **Export MP4**. Exports land in `outputs/`.

## What's here

| Part | What | Status |
|---|---|---|
| **Recorder** | A macOS command-line tool that records the screen or one window and logs every click and cursor position | Working |
| **Editor** | React + Vite app on localhost: auto zoom, smoothed cursor, backgrounds, aspect ratios, timeline, text overlays, MP4 export | Working |
| **Agent review loop** | Pin comments on the video, send them to Claude Code, and it changes the edit for you, saving a version you can roll back | Working: see [Review loop](#review-loop) |

```
demo-studio/
  recorder/            Swift source for the recorder
  editor/              the browser editor (Vite + React + TypeScript)
  scripts/             setup.sh (one-command setup), build-recorder.sh,
                       review.mjs (the agent's edit tool), watch-reviews.mjs
  .claude/skills/      apply-comments, the Claude Code skill that applies review comments
  docs/edit-spec.md    the format of a saved edit
  bin/demo-recorder    the built recorder (created by the build script)
  recordings/          one folder per recording: recording.mp4 + events.json (not in git)
  projects/            your saved edits, one JSON file per project (not in git)
  outputs/             exported MP4s (not in git)
  audio/               your music and sound effects library (not in git)
```

Your recordings, edits, exports and audio stay in the folders marked "not in git", which are ignored by version control.

## Audio

In the **Edit** tab:

- **Sound** puts a sound effect at the playhead: click, pop, whoosh or ding, or one of your own. Drag it along the **Sound** lane; click it to change the sound or volume.
- **Audio panel → Clicks** plays a sound on every click of the recording.
- **Audio panel → Music** puts one track under the whole video. Click its bar on the Sound lane for volume, fades and where the track starts.
- **Find music / Find sound effects** searches free Creative Commons audio ([Openverse](https://openverse.org): Freesound, Jamendo and others), limited to CC0 and CC BY. You can also drop your own audio files on the panel.

Music and sounds you add are kept in `audio/` (not in git) and are mixed into the MP4 on export. Tracks whose license needs a credit get a `-credits.txt` file next to the export.

- **Each clip's and layer's own sound:** click it on the timeline. Its pop-up has **Sound on / Muted** and a **Volume** stepper (in %). Nothing is muted for you: a layer's sound plays over the clip's until you turn one of them down. The clips row draws each clip's sound as a waveform.
- **Clean up voice** (in a clip's pop-up) takes background hiss, hum and rumble out of that clip's sound in the export. The preview plays it as recorded.
- **Even out loudness** (beside Export, on by default) brings the whole video to YouTube's loudness (-14 LUFS) in the export, so it isn't quieter or louder than other videos.

## Vlog tools

- **Remove pauses** (Edit toolbar) takes out the silences longer than half a second in the selected clip, or in every clip when none is selected, keeping a tenth of a second on each side so words don't get clipped. Each pause becomes an ordinary cut: it shows as a gap with a small ✕ marker on the timeline, which you can click to **Put it back**, or drag the clips' edges to take out less. ⌘Z undoes the whole thing in one step. A short message says how many it took out and how much time that saved.
- **Titles:** the **Text** button opens a small menu: plain **Text** (what **T** adds), **Big title**, **Name and place** (a label low on the left, the second line smaller) and **Small note**. Each is ordinary text afterwards, so everything about it can be changed.
- **Transitions:** each join between two clips has a small marker on the timeline. Click it for **None**, **Dissolve** or **Dip to black**, and its **Length** (0.5 s to start with). In the Style tab, **Colour and fades** has **Fade in from black** and **Fade out to black** for the start and end of the video.
- **Colour:** a clip's pop-up has a **Colour** section with Brightness, Contrast, Saturation and Warmth steppers. The Style tab's **Colour and fades** has looks for the whole video: None, Warm, Soft film, Clean, Cool, B&W.

The preview and the MP4 show transitions, fades, colour and titles the same way.

## Imported videos and images

You can edit any video file, not just recordings from the recorder. Press **Import media** in the sidebar, or drop files on it (mp4, mov, m4v, webm, mkv or avi). The editor copies the video into `recordings/`, converting it to H.264 first if it needs to (phone HEVC, rotated video, webm).

Imported videos have no cursor or click data, so there are no auto zooms, click ripples or click sounds. Trim, cuts, speed, zooms you add with **Zoom**, text, music, sound effects, styling and export all work. If the video has sound, the Audio panel gets a **Video** row to mute it or turn it down, and the export keeps it in step with your cuts and speed changes.

Images (png, jpg, heic, webp, tiff or bmp) become a 10-second still clip, up to 3840 px on the long side. Add zooms to pan around a screenshot, trim it shorter, or slow it down with a speed section to hold it longer.

## Projects with several clips

A project can be a sequence of up to 50 clips (recordings, imported videos and images), played one after another.

- **Make one:** pick several files at once with **Import media** (or drop them on the sidebar). They become one project, with a clip per file in file-name order ("Step 2" before "Step 10"). One file still makes a project of its own.
- **Add to one:** drop files on the clips row of the timeline: they go in where you drop them (a line shows where), or at the end if you drop them on the dashed **Drop videos or images here** space after the last clip.
- **One timeline**, along the finished video, from the top: the ruler with markers, the overlay tracks (once something is on one), the clips as filmstrip tiles, then the Zoom, Speed, Text and Sound lanes. Zooms and speed sections belong to their clip's footage, so they move with it when clips are trimmed or reordered.
- **Editing clips, like iMovie:** click a tile to select it (purple outline and edge bars). Drag its bars to trim it, **Split** (⌘B) cuts the clip under the playhead into two clips, Delete (or **Remove** in its pop-up) takes it out, and dragging a tile left or right moves it (the others make room). ⌘Z undoes any of these. A clip with cuts from before shows each kept piece as its own tile.
- **Clicks:** each click of a recorded take is a small dot on its tile. Click a dot, then Delete (or **Take out this click**) if you didn't mean to tap there: that click gets no ripple, no click sound and no auto zoom. It stays as a hollow ring you can click to bring it back.
- **Resize a clip on the video:** with a clip selected and the playhead on it, its box shows on the video. Drag it to move it and a corner to resize it (it keeps its shape; Shift changes the shape). While you drag, a light grid and the margins show and the box snaps to the grid, the margins, the centre lines and the other clip's edges (Option skips snapping). **Full size** in its pop-up puts it back.
- **Text, sound effects, music and comments** belong to the project, so a label or a sound can run across a join. When you trim, cut, speed up or reorder clips, they stay on the footage they were on.
- **Mixed shapes:** the frame takes the first clip's shape (the Style tab's shape still sets the outer frame). A clip of another shape gets a blurred copy of itself behind it; its **Fit** buttons switch to black bars or crop.
- **Export** renders the whole sequence, with each clip's own sound in its place.
- **Overlays** put another clip, recording or image on top: see below.

The sidebar lists projects; a file brought in as a clip doesn't show up on its own. Double-click a project to rename it, or right-click it for **Rename** and **Delete**. Deleting a project (you confirm in the row) moves it to the Trash with the clips no other project uses. Projects saved before multi-clip support open as one-clip projects and look and export exactly as they did; the first save keeps the old file as a version.

## Overlays: picture in picture and side by side

A layer shows another video or image on top of the project for a while: a small picture in a corner, two videos side by side, one above the other, or full frame.

- **Add one:** drop a video or image file on the strip above the clips row (it says where and when it will start), or on the video itself (from the playhead). It goes in as a picture in the bottom-right corner, running for its own length (4 s for an image).
- **Drag a clip up:** drag a tile up from the clips row onto the overlay track to play it on top of the video at that time (the main row closes up behind it). Drag it higher to make another track above; a higher track is drawn on top. Drag a layer down into the clips row to put it back in the sequence at that spot.
- **Overlay tracks** sit above the clips row and show each layer as a filmstrip block. Drag it to move it in time or to another track; drag its edges to choose when it comes on and goes (the playhead follows the edge, and the left edge also moves where it starts in its recording). Delete removes the selected one; ⌘Z undoes anything.
- **On the video:** with a layer selected and the playhead on it, drag it to move it and drag a corner to resize it (it keeps its shape; hold Shift to change the shape, Option to skip snapping). A light grid and the margins show while you drag, and it snaps to the grid, the margins, the centre lines and the main video's edges. For two clips side by side, shrink the main clip into one half and the layer into the other, or use the side-by-side layout chip.
- **Its pop-up** (click the layer on the lane or on the video): layout chips (each corner, side by side either way, above or below, full frame), Whole or Crop, its sound and volume, corners, shadow, where it starts in its recording, its speed, and Remove.
- **Side by side and above/below** move the main video into its own half while the layer shows: it glides over in 0.4 s and back at the end, as a rounded card with the frame's shadow. The two halves are sized by the two pictures' shapes, so a phone video next to a wide screen recording both show whole.
- Zooms apply to the main video only; text always sits on top of layers. A layer's sound plays in its place in the preview and the export.

## Zooms, pans and markers

- **Zoom** adds a zoom at the playhead; recordings with clicks get one at every click. Click a zoom on the Zoom lane to select it (the playhead stays where you clicked) and open its pop-up; double-click to open it on a closer timeline.
- **Aim a zoom by dragging the video.** With a zoom selected and the playhead inside it, the video shows a hand and a small crosshair: drag the picture to move where the zoom looks, the way you'd slide a photo under a magnifier.
- **Pans.** With the playhead in a zoom's hold, press **Pan** in its pop-up (or **P**) to add a pan there, then drag the video to choose where it goes. The camera stays at the zoom's level and glides over to the new spot, arriving at the pan's mark, then holds there. Pans show as small diamonds on the zoom; drag one to change when it arrives, click it to pick it (its pop-up sets how long the glide takes), Delete removes it.
- **Markers.** Press **M** to drop a marker at the playhead, like iMovie. Markers sit on the ruler as small flags; click one to jump there, drag it along the ruler to move it (the playhead follows), Delete removes it, ⌘Z brings it back. They stay on the footage they were on when clips change.
- **The timeline's scale** doesn't move while you edit: it keeps the scale it opened with, so trimming or removing clips leaves empty room at the end until the next open. + / − / 0 (or ⌘-scroll) zoom the timeline.
- **Saving.** Changes save by themselves after a few quiet seconds, or right away with ⌘S. A small label beside Undo reads **Unsaved**, **Saving…** or **Saved**; if a save fails it reads **Not saved · Retry**.

## Text

In the **Edit** tab, **T** puts a label in the middle of the video at the playhead, ready to type into. Press Enter to keep it. The **Text** button also offers ready-made titles (Big title, Name and place, Small note), see Vlog tools.

- Drag the text on the video to move it. Double-click it to change the words there.
- Drag its block along the **Text** lane to move it in time (across clips too), or drag the block's edges to choose when it shows and goes.
- Click the block (or the text) for its pop-up: the words, a look (Plain, Dark label, Light label), alignment, bold, size and fades.
- Delete removes it; ⌘Z undoes any of these.

Text stays put on the frame when the video zooms, and keeps its place when you change the shape or padding. It's drawn into the MP4 exactly as you see it.

## Review loop

Leave notes on the video and let Claude Code make the changes. It uses your normal Claude Code login, so no API key is needed.

1. In the editor, press **Comment**, click the spot in the video you want changed, and type what should change ("zoom in more on this button", "speed this part up"). Not sure what to ask? Open **Example comments** under Comments and pick one: it starts a comment with those words, and you click the spot it's about.
2. Leaving a comment sets the video's status to **Changes requested** by itself. (The status shows as a small label beside Versions; click it to mark the video **Approved** when you're happy.)
3. Have Claude Code apply them, either way:
   - leave the watcher running in a terminal: `node scripts/watch-reviews.mjs`. It notices the status change and, once you've stopped commenting for about 20 seconds, runs Claude Code headless (about a minute per video), or
   - in a Claude Code session in this folder, run `/apply-comments`.
4. The open editor loads the new edit by itself. Each comment shows what the agent did, or why it couldn't. The status goes back to **In review**, and the edit from before is saved in the **Versions** menu, so you can undo or restore it.

The agent only changes the edit through `scripts/review.mjs`, which checks the change, refuses to overwrite edits it didn't see, and snapshots the old edit first. It can add music and sound effects too, including finding free ones online, and text: a comment like "add a label here saying Upload your photo" becomes a text overlay at that moment and spot. Things the editor can't do yet (new footage) are left open with a note.

## Contributing

Issues and pull requests are welcome. This is a small project with a roadmap, so for anything bigger than a bug fix or a small improvement, please open an issue first to talk it through. Check that `npm --prefix editor run build` passes before sending a pull request. There are no automated tests yet, so describe how you checked your change.

## License

[MIT](LICENSE)

---

## Phase 1: Recorder

### 1. Build it

You need the Xcode Command Line Tools (`xcode-select --install` if `swiftc` is missing). Full Xcode isn't needed.

```bash
./scripts/build-recorder.sh
```

This creates `bin/demo-recorder`. The script calls `swiftc` directly instead of `swift build`, because SwiftPM doesn't work with some older Command Line Tools versions.

### 2. Grant permissions

macOS grants permissions to **the app you run the recorder from**, not to the recorder itself. Run it from **Terminal** (or iTerm), and grant these to that app:

| Permission | Needed? | Why |
|---|---|---|
| **Screen & System Audio Recording** | **Required** | Records the video |
| **Accessibility** | **Needed for clicks** | Without it, macOS starts the click listener but silently sends it nothing. The recorder then falls back to polling the mouse buttons, which can miss quick trackpad taps |
| Input Monitoring | Alternative | Granting this instead of Accessibility also works for clicks |
| Cursor position | No permission | Reading where the cursor is needs no permission |

The quick way:

```bash
./bin/demo-recorder doctor --fix
```

This shows what's missing and opens the right System Settings panes (Privacy & Security → Screen & System Audio Recording, and → Accessibility). Switch on **Terminal** in both. If Terminal isn't listed, add it with **+** (it's in Applications → Utilities).

Then **quit Terminal completely (⌘Q) and reopen it**. Screen Recording only takes effect after a restart. Check it worked, including a live 5-second click test:

```bash
./bin/demo-recorder doctor --live
```

Two things to know:
- If you launch the recorder from another app (VS Code's terminal, the Claude app, etc.), that app is the one that needs the permissions. `doctor` tells you which app macOS sees.
- Recent macOS versions sometimes re-ask whether Terminal may keep recording the screen. Choose Allow.

### 3. Record

```bash
./bin/demo-recorder
```

You get a numbered list of displays and windows. Pick one, and recording starts after a 3-second countdown, giving you time to switch to your prototype. **Press Enter in Terminal (or Ctrl-C) to stop.**

Other ways to start:

```bash
./bin/demo-recorder list                               # show displays and windows with IDs
./bin/demo-recorder record --app Figma                 # largest Figma window
./bin/demo-recorder record --app Chrome --title "Prototype"
./bin/demo-recorder record --window 4821
./bin/demo-recorder record --display 1 --duration 20   # whole screen, stops after 20s
./bin/demo-recorder --help                             # every option
```

Useful options: `--countdown 0`, `--fps 30`, `--name checkout-flow`, `--out ~/Movies/demos`, `--show-cursor`, `--codec hevc`.

### What you get

```
recordings/2026-12-13_14-03-22_figma/
  recording.mp4
  events.json
```

**recording.mp4**
- H.264 at your screen's full Retina resolution, 60 fps.
- **The macOS cursor is hidden on purpose.** The editor draws a smoothed, scalable cursor from `events.json`. That's what makes auto zoom and smooth cursor motion possible. Add `--show-cursor` if you want the real cursor baked in.
- It's variable frame rate: frames are only stored when something on screen changes, which keeps files small.
- H.264 tops out at 4096 px wide, so recordings from 5K/6K displays are scaled down to fit. Add `--codec hevc` to keep full size.

**events.json** is a header describing the recording, then one event per line:

```json
{
  "version" : 1,
  "video" : { "file" : "recording.mp4", "width" : 3024, "height" : 1964, "fps" : 60, "duration" : 12.48, ... },
  "source" : { "kind" : "window", "app" : "Figma", "title" : "Checkout v3", "frame" : { ... }, "scale" : 2 },
  "stats" : { "clicks" : 6, "cursorSamples" : 812, "clickSource" : "event-tap", "droppedFrames" : 0 },
  "units" : { ... plain-English explanation of every field ... },
  "events" : [
    {"t": 0.000, "type": "move", "x": 0.4120, "y": 0.6388},
    {"t": 1.532, "type": "down", "x": 0.7051, "y": 0.2210, "button": "left", "clicks": 1},
    {"t": 1.611, "type": "up", "x": 0.7051, "y": 0.2210, "button": "left", "clicks": 1},
    {"t": 3.020, "type": "scroll", "x": 0.5, "y": 0.5, "dx": 0.0, "dy": -24.0},
    {"t": 4.100, "type": "window", "frame": {"x": 120.0, "y": 80.0, "width": 1440.0, "height": 900.0}}
  ]
}
```

| Field | Meaning |
|---|---|
| `t` | Seconds from the first video frame. Video and events use the same clock, so they line up exactly |
| `x`, `y` | Where the cursor is, as a fraction of the video frame: 0–1 from the top-left. Values outside 0–1 mean the cursor was outside what's being recorded |
| `move` | Cursor position, sampled up to 120×/s (only when it moves) |
| `down` / `up` | Mouse button pressed / released. `clicks` is 2 for the second click of a double-click |
| `scroll` | Scroll wheel or trackpad scroll, in screen points |
| `window` | (Window recordings) the window moved or resized. Positions stay relative to the window |

### Troubleshooting

| Problem | Fix |
|---|---|
| "Screen Recording permission is missing" | Run `doctor --fix`, switch on Terminal, **⌘Q Terminal**, reopen it |
| `stats.clickSource` is `"polling"` | Grant Accessibility to Terminal, ⌘Q, reopen |
| Recording shows a black window | The window is minimized or on another Space. Bring it on screen first |
| Window closed mid-recording | The recorder stops and saves what it captured |
| Build fails | Update the Command Line Tools (Software Update, or `xcode-select --install`) |

### How it works

- `recorder/Sources/DemoRecorder/VideoWriter.swift` captures frames with ScreenCaptureKit and encodes them to MP4 with AVAssetWriter. It writes frames itself, rather than letting macOS write the file, so it knows the exact timestamp of the first frame. That timestamp is `t = 0`.
- `EventLogger.swift` polls the cursor position 120×/s and listens for clicks and scrolls with a listen-only event tap. It can only observe input, never change or block it. It never records keystrokes.
- `EventsFile.swift` writes `events.json`. `Doctor.swift` and `Permissions.swift` handle the permission checks.

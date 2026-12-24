# Demo Studio: the recorder

## 1. Build it

You need the Xcode Command Line Tools (`xcode-select --install` if `swiftc` is missing). Full Xcode isn't needed.

```bash
./scripts/build-recorder.sh
```

This creates `bin/demo-recorder`. The script calls `swiftc` directly instead of `swift build`, because SwiftPM doesn't work with some older Command Line Tools versions.

## 2. Grant permissions

macOS grants permissions to **the app you run the recorder from**, not to the recorder itself. Run it from **Terminal** (or iTerm), and grant these to that app:

| Permission | Needed? | Why |
|---|---|---|
| **Screen & System Audio Recording** | **Required** | Records the video |
| **Accessibility** | **Needed for clicks** | Without it, macOS starts the click listener but silently sends it nothing. The recorder then falls back to polling the mouse buttons, which can miss quick trackpad taps |
| Input Monitoring | Alternative | Granting this instead of Accessibility also works for clicks (and `--keys`) |
| **Microphone** | Only for `--mic` | Records your voice to `mic.wav`. macOS asks the first time (or `doctor --fix` asks) |
| **Camera** | Only for `--camera` | Records your camera to `camera.mp4`. macOS asks the first time |
| Cursor position | No permission | Reading where the cursor is (and its shape) needs no permission |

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

## 3. Record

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

Sound, camera and shortcuts (each off unless you ask for it):

| Option | What you get | In the editor |
|---|---|---|
| `--mic` | `mic.wav`, your voice (run with no options at all and you're asked "Record your mic too?") | Plays with the video in step, through trims, cuts and speed changes. **Mic** on/off and volume in the clip's settings; Remove pauses, Clean up voice and the waveform use it |
| `--system-audio` | `system.wav`, the computer's sound (not the recorder's own) | **Computer sound** on/off and volume in the clip's settings |
| `--camera` | `camera.mp4` | A round camera bubble in the bottom-left corner, added once when the recording is first opened: an ordinary layer you can move, resize or delete. It stays in step with the clip and shrinks while a zoom is in |
| `--keys` | Shortcuts in `events.json` (⌘, ⌃ or ⌥ combos only; plain typing is never logged) | Each shows as a key-cap pill at the bottom of the video for a moment. **Style → Shortcuts** turns them off or resizes them; select one's mark on the clip and press Delete to take it out |

Every recording also logs the cursor's shape, so the editor draws the pointing hand over links and buttons and the I-beam over text. The format is in [docs/recorder-events.md](recorder-events.md).

## What you get

```
recordings/2026-12-13_14-03-22_figma/
  recording.mp4
  events.json
  mic.wav, system.wav, camera.mp4   (with --mic, --system-audio, --camera)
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

## Troubleshooting

| Problem | Fix |
|---|---|
| "Screen Recording permission is missing" | Run `doctor --fix`, switch on Terminal, **⌘Q Terminal**, reopen it |
| `stats.clickSource` is `"polling"` | Grant Accessibility to Terminal, ⌘Q, reopen |
| Recording shows a black window | The window is minimized or on another Space. Bring it on screen first |
| Window closed mid-recording | The recorder stops and saves what it captured |
| Build fails | Update the Command Line Tools (Software Update, or `xcode-select --install`) |

## How it works

- `recorder/Sources/DemoRecorder/VideoWriter.swift` captures frames with ScreenCaptureKit and encodes them to MP4 with AVAssetWriter. It writes frames itself, rather than letting macOS write the file, so it knows the exact timestamp of the first frame. That timestamp is `t = 0`.
- `EventLogger.swift` polls the cursor position 120×/s and listens for clicks and scrolls with a listen-only event tap. It can only observe input, never change or block it. It records no typing: with `--keys` it logs only shortcuts (a key pressed with ⌘ or ⌃ held, or a non-typing key with ⌥), and nothing at all while a password field is focused.
- `EventsFile.swift` writes `events.json`. `Doctor.swift` and `Permissions.swift` handle the permission checks.

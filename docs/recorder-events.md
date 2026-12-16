# Recorder output: events.json, sound, camera and shortcuts

What `bin/demo-recorder` writes into each recording folder, for anyone reading it (the editor,
scripts, the review agent). Everything here is added on top of the original format. A recording
made before these fields existed has none of them, and should load exactly as it always did.

## The folder

```
recordings/2026-12-16_10-04-51_figma/
  recording.mp4   the screen, no sound (always)
  events.json     clicks, cursor, scrolls, cursor types, shortcuts, and where the files below sit
  mic.wav         with --mic (or "y" to "Record your mic too?")
  system.wav      with --system-audio
  camera.mp4      with --camera
```

`recording.mp4` never has a sound track. Sound is always in the separate files.

## Timing: one clock

Every `t` and every `start` is in **seconds of video time**: 0 is the first frame of
`recording.mp4`. The recorder stamps the screen, mic, computer sound, camera and input on the
same host clock, and converts them all to video time when it saves.

A separate file's own time 0 sits at video time `start`:

```
video time = start + file time
file time  = video time − start     (before `start`, the file has nothing: play silence / no camera)
```

`start` is never negative. Nothing from before the first video frame is kept. It is usually a
few milliseconds: the first buffer that began after the first frame.

## events.json: new fields

```json
{
  "version" : 1,
  "video" : { "file" : "recording.mp4", "duration" : 12.48, ... },
  "source" : { ... },
  "stats" : { ... },
  "units" : { ... },
  "audio" : [
    { "file" : "mic.wav", "source" : "mic", "start" : 0.006, "duration" : 12.47,
      "sampleRate" : 48000, "channels" : 1, "device" : "MacBook Pro Microphone", "silenceFilled" : 0 },
    { "file" : "system.wav", "source" : "system", "start" : 0.011, "duration" : 12.46,
      "sampleRate" : 48000, "channels" : 2, "silenceFilled" : 0 }
  ],
  "camera" : { "file" : "camera.mp4", "start" : 0.021, "duration" : 12.43,
               "width" : 1920, "height" : 1080, "device" : "FaceTime HD Camera" },
  "cursorTypes" : [
    {"t": 0.000, "type": "arrow"},
    {"t": 1.204, "type": "pointingHand"},
    {"t": 2.950, "type": "iBeam"}
  ],
  "keys" : [
    {"t": 3.512, "label": "⌘C"},
    {"t": 4.101, "label": "⌥⇧↑"}
  ],
  "events" : [ ... unchanged ... ]
}
```

| Field | When it's there | Meaning |
|---|---|---|
| `audio` | `--mic` or `--system-audio` | One entry per sound file that was saved. `source` is `"mic"` or `"system"`. `[]` if you asked for sound but none came (no file then either) |
| `audio[].start` | | Video time where the file begins (see Timing) |
| `audio[].duration` | | Length of the file in seconds |
| `audio[].device` | mic only | The microphone's name |
| `audio[].silenceFilled` | | Seconds of silence the recorder put in where the source sent nothing. Normally 0; a little for a busy Mac; more for the computer's sound, which macOS sometimes stops sending while nothing plays |
| `camera` | `--camera` | `camera.mp4`: `start`, `duration`, `width`, `height`, `device` |
| `cursorTypes` | always (new recordings) | The cursor's look from `t` on, logged when it changes. The first entry is at `t` 0 |
| `keys` | `--keys` only | Shortcuts pressed. Missing = not logged; `[]` = logged, none pressed |

`version` stays 1: nothing existing changed meaning. Treat every new field as optional.

## Sound files

- **Format:** WAV, 16-bit PCM, the source's sample rate (48 kHz in practice). The mic is mono
  (or stereo for a stereo interface); the computer's sound is stereo. About 5.8 MB a minute
  mono, 11.5 MB stereo, small next to the screen video.
- **Why WAV and not AAC (m4a):** an AAC file starts with about 44 ms of encoder "priming" that is
  marked only in iTunes metadata. ffmpeg and Safari skip it; Chrome and Firefox don't, so the
  sound would play 44 ms late in the editor's preview and on time in the export. WAV is
  sample-exact everywhere.
- **Why not audio tracks inside recording.mp4:** browsers play only the first audio track of an
  MP4, so the mic and the computer's sound couldn't be set separately; and writing sound and
  picture through one writer can stall the video when a sound source goes quiet. A separate file
  can fail without costing the screen recording.
- **Gaps are filled with silence**, so file time stays in step with video time all the way
  through. If the computer plays nothing at the start, `system.wav` may begin later (its
  `start` says when).
- **The file ends with the video**: anything after you stop is dropped.
- **System audio** comes from ScreenCaptureKit with the recorder's own sound excluded. It uses the
  Screen & System Audio Recording permission the video already needs.

### Playing and mixing them

Browser preview: one `<audio>` per file, kept at `audio.currentTime = video.currentTime − start`
(muted while that is negative or past `duration`). Each gets its own volume.

ffmpeg export: delay each file by its `start`, then mix, for example

```bash
ffmpeg -i recording.mp4 -i mic.wav -i system.wav -filter_complex \
  "[1:a]adelay=6:all=1[m];[2:a]adelay=11:all=1[s];[m][s]amix=inputs=2:normalize=0[a]" \
  -map 0:v -map "[a]" -c:v copy -c:a aac out.mp4
```

(`adelay` takes milliseconds: `start × 1000`.)

## Camera

`camera.mp4` is H.264 from the default camera at its "high" preset (usually 1280×720 or
1920×1080), about 30 fps, not mirrored. Its time 0 is video time `camera.start`. It has no sound
(use `mic.wav`). macOS asks for Camera permission the first time `--camera` is used.

## Cursor types

Read from `NSCursor.currentSystem` 20 times a second and compared with AppKit's standard
cursors. It needs no permission and works while the recorder is in the background.

Values: `arrow`, `pointingHand` (links, buttons), `iBeam` (text), `iBeamVertical`, `crosshair`,
`openHand`, `closedHand`, `resizeLeftRight`, `resizeUpDown`, `resizeLeft`, `resizeRight`,
`resizeUp`, `resizeDown`, `notAllowed`, `dragCopy`, `dragLink`, `contextualMenu`,
`disappearingItem`, and `other` for anything else.

`other` covers an app's own cursors (Figma's pen, a game's crosshair) and every cursor when
**Accessibility → Display → Pointer size** is enlarged, since the images then no longer match.
Draw the arrow for `other`.

## Shortcuts (`--keys`): what is and isn't logged

Off unless you pass `--keys`. It uses the same listen-only event tap as click logging, so it
needs the same permission (Accessibility, or Input Monitoring). The tap can observe keys but
never change or block them.

**Logged:** a key pressed while **⌘ or ⌃** is held (⌘C, ⌃⇥, ⇧⌘4), and a key that doesn't type a
character pressed while **⌥** is held (⌥⇧↑, ⌥⌫, ⌥←).

**Never logged:**

- Plain typing: letters, digits, symbols, Space, Return, Delete, arrows and F-keys with no
  modifier, or with only Shift. These are dropped before the recorder even looks at which key it
  was.
- **⌥ + a letter, digit, symbol or Space.** On a Mac that types a character (⌥E → ´, ⌥2 → ™),
  so it's typing, not a shortcut.
- Key repeats from holding a key down.
- Anything while a password field is focused (macOS's Secure Input blocks it, and the recorder
  checks for it too).
- Modifier keys pressed on their own.

Labels use Apple's symbols in Apple's order, ⌃ ⌥ ⇧ ⌘, then the key: letters upper-cased, and
`↩ ⌤ ⇥ Space ⌫ ⌦ ⎋ ← → ↓ ↑ ↖ ↘ ⇞ ⇟ F1…F20` for special keys. The key is the one on your
keyboard layout, unshifted (⇧⌘/ rather than ⌘?).

The rule lives in `recorder/Sources/DemoRecorder/KeyLabel.swift` and is covered by the unit
tests (`./scripts/build-recorder.sh test`).

## Permissions

| Flag | Permission (for the app you run the recorder from) | Asked |
|---|---|---|
| `--mic` | Microphone | the first time you use it (or by `doctor --fix`) |
| `--camera` | Camera | the first time you use it |
| `--system-audio` | Screen & System Audio Recording (already needed) | — |
| `--keys` | Accessibility (already used for clicks) | — |

`demo-recorder doctor` lists Microphone and Camera. `doctor --fix` shows macOS's microphone
prompt if it hasn't been asked yet, or opens Privacy & Security → Microphone (and → Camera) if
they were turned off. `doctor --live` also prints the cursor types and shortcuts it saw.

## Asking about the mic

Running `demo-recorder` (or `demo-recorder record`) with no options at all, in a terminal, asks
once before the target list: `Record your mic too? (y/N)`. Anything but y/yes means no. Any
option, or a non-interactive run (a script, the editor), skips the question; add `--mic` there.

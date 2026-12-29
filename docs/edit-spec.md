# Edit spec

Every project's edit lives in one JSON file, `projects/<project>.json` (gitignored). It is the single source of truth the editor, the MP4 export and the review agent all read and write.

A project is an ordered list of **clips** played one after another. A clip is one recording folder in `recordings/` (a recorder take, an imported video, or an imported image), so the same recording can be a clip in more than one project. A recording that has no project file yet opens as a one-clip project named after it.

## Two clocks

- **Recording time:** seconds into one clip's `recording.mp4`. A clip's own edit is in this time.
- **Project time:** seconds into the finished video, after every clip's trim, cuts and speed changes, with the clips end to end. Everything that spans clips is in this time.

| Belongs to a clip (recording time) | Belongs to the project (project time) |
| --- | --- |
| trim, splits, cuts, speed sections, zooms and their pans (auto zoom from its clicks), click sounds, cursor and ripples, the video's own sound, the browser header (`cover`), the device frame (`device`), how it fits the frame (`fit`) | text overlays, blur and spotlight boxes, sound effects, music, comments, markers, `zoom` defaults, `look` (background, frame, shape), the export |

When clips change (trimmed, cut, sped up, reordered, removed), the editor moves text, blur and spotlight boxes, sound effects, comments and markers so each stays on the footage it was on. Text that runs across a join keeps following only while those clips still play next to each other in the same order; otherwise it keeps its length. Something on a clip that's removed moves to where that clip was. The logic is `followFootage` in `editor/src/sequence.js`, shared by the editor and `scripts/review.mjs`.

## Shape (version 3)

```jsonc
{
  "version": 3,
  "status": "draft",          // draft | in_review | changes_requested | approved
  "revision": 7,              // stamped by the server; +1 on every save that changes something
  "updatedAt": "2026-12-14T…", // stamped by the server
  "clips": [                  // played in this order
    {
      "id": "c1",             // unique within the project
      "media": "2026-12-14_Chrome", // a folder in recordings/
      "edit": { "trim", "splits", "cuts", "speeds", "zooms",  // this clip's recording time
                "clickSound", "videoSound",
                "hiddenClicks",    // clicks taken out, see Clicks (optional)
                "micSound", "systemSound", "hiddenKeys" },  // a recorder take's sound files and shortcuts, see Recorder takes (optional)
      "fit": "blur",          // a clip of another shape than the frame: blur | bars | crop
      "useTest": false,       // use made-up test clicks when the take has none
      "cover": { … },         // fake browser header on this clip, see Browser header
      "device": { "kind": "iphone", "color": "dark" },  // drawn inside an iPhone or iPad (optional), see Device frames
      "box": { "x", "y", "w", "h" },  // where this clip sits on the frame while it plays (optional)
      "cleanVoice": true,     // noise reduction on its sound in the export (optional), see Audio
      "color": { "brightness", "contrast", "saturation", "warmth" },  // -100 to 100 each (optional), see Colour
      "transition": { "kind": "dissolve", "duration": 0.5,  // the join before this clip (optional), see Transitions
                      "soundEarly": 1, "soundLate": 0 },  // J- and L-cuts (optional)
      "endScreen": true       // a card made by Add end screen (optional), see End screen
    }
  ],
  "edit": { "overlays", "sounds", "music", "boxes" },  // project time, see Audio, Overlays, and Blur and spotlight boxes
  "zoom":  { … },             // auto-zoom defaults, see Zooms and pans
  "look":  { … },             // background, padding, corners, shadow, aspect ratio; "grade", "gradeStrength", "grain", "texture"
                              // (optional), see Colour; "fill" (optional), see The frame; "endColor" (optional), see
                              // End screen; "cursor" (optional), see Cursor; "keys" (optional), see Recorder takes
  "fades": { "in": 1, "out": 1 },  // fade from and to black at the ends, seconds (optional), see Transitions
  "loudness": false,          // left out (or true): the export evens the sound out to -14 LUFS, see Audio
  "joinFades": true,          // left out: off. 10 ms fades at every audio cut in the export, see Audio
  "markers": [                // places to come back to, dropped with M (optional)
    { "id", "t", "label" }    // t: project time; label (optional): its name, used for YouTube chapters
  ],
  "comments": [               // review notes pinned to a moment and a spot
    { "id", "t", "x", "y",    // t: project time; x, y from 0 to 1 across the frame's recording area
      "text", "createdAt",
      "resolved": false,
      "reply": "…",           // what the agent did, or why it couldn't
      "resolvedAt": "…" }
  ],
  "layers": [                 // recordings shown on top of the sequence, see Layers (optional)
    { "id", "media", "start", "end", "offset", "rate", "box", "mainBox", "fit",
      "radius", "shadow", "opacity", "sound", "layout", "track", "color",
      "follow" }              // a camera bubble, see Recorder takes (optional)
  ]
}
```

A clip saved without `edit` (just added to a project) opens untrimmed, with zooms from its clicks. Missing `fit` is the project's `look.fill` (left out: `blur`).

**Splitting and the same recording twice.** Two clips may use the same `media`. Splitting a clip in the editor (⌘B) makes two clips: the first keeps the id and the stretch before the split, the second gets a new id and the stretch after, and each keeps the cuts, speed sections and zooms that touch its own stretch (ids kept). When the second starts exactly where the first ended in the same recording, a zoom still running at the split carries on in the second clip as if nothing was split (`zoomLimit` in `sequence.js` lets the first clip's zooms run on to the end of that run of clips), so a split alone changes nothing in the export. Text, sounds, comments, markers and layers on the footage after the split follow it into the new clip (`followFootage`). A clip's `cuts` still work as before: each kept piece shows as its own tile on the timeline, and an older file with cuts looks and exports exactly as it did.

**`box`** (optional) moves and resizes the clip on the frame while it plays: fractions of the recording area, like a layer's `box`. The clip's picture is fitted whole inside the box (keeping its shape), becomes a card with the look's corner rounding and shadow, and the background shows around it. Left out, the clip fills the recording area as before. A layer's `mainBox` takes over while that layer shows (the clip glides from its own box into it and back).

**Clicks.** `hiddenClicks` (optional) lists the recording times of clicks taken out of a clip, as the take's `events.json` gives them (matched to the millisecond). A hidden click has no ripple, no click sound and no auto zoom ("Put a zoom on every click" skips it too); its cursor movement stays. Left out, every click shows.

**Pauses.** **Remove pauses** (the timeline's Tools menu) finds the pauses inside talking in the selected clip's sound, or every clip's when none is selected (`editor/src/pauses.ts`). The server lists the quiet stretches in the voice band, 300 to 3400 Hz, quieter than -35 dB for at least 0.25 s (ffmpeg `highpass`, `lowpass` and `silencedetect`, `GET /api/recordings/<name>/silences?band=voice`). The Gentle / Tight / Custom chips under it set which (kept on this Mac, not in the project), and say their lengths: **Gentle** takes quiet stretches of 0.5 to 1 s, keeping 0.1 s of quiet on each side; **Tight** takes 0.4 to 3 s, keeping 0.075 s on each side (about 0.15 s left in all); **Custom** shows two steppers, **Shortest** and **Longest** (0.3 to 5 s in 0.1 s steps, shortest below longest; 0.5 to 2 s at first), and keeps 0.1 s on each side like Gentle. A quiet stretch within 0.01 s of a length counts as that length (the measured ones come out a few ms short). Either way a pause needs at least 0.6 s of sound in the 2 s on each side, inside the clip's trim. Longer quiet stretches, the quiet at a clip's start or end, and clips with hardly any sound (under 1 s, or under 15% of the clip: silent b-roll, montages) are never touched. Each pause becomes an ordinary cut, keeping that little quiet on each side so words don't start or stop abruptly. Nothing new is saved: the result is just `cuts`, each one visible on the timeline as a wider gap, whose hover card can undo it, or narrowed like any cut. The whole action is one undo step.

**Transcript.** **Transcript** (Edit's tool list) shows what every clip says, in timeline order, and cuts by the words: pick some (drag, Shift-click, Shift and the arrows) and press Delete. **⌘F** or the magnifier finds a word or phrase: Return and Shift-Return go through the matches. The words are the captions' (`/transcribe`), their overlapping times settled into one stretch each, with a shared edge moved to a quiet dip in the waveform within 0.1 s when there is one (`settleWords` in `editor/src/transcript.ts`). Nothing new is saved: the result is ordinary `cuts`, each from the quiet before its first word to 0.1 s (or half the gap, if that is less) before the next word. A gap over 2.5 s after the words is footage and stays; cuts of words that meet, or leave a wordless piece under 0.5 s between them, become one; a pause cut beside them stays its own cut, so putting the words back leaves it. When either edge isn't in a real pause (quiet for 0.25 s or more, as Remove pauses hears it), the panel says the cut is mid-sentence and the playhead waits 1 s before it, to be played back: whisper's word times are too rough to promise more. At a clip's start or end the trim moves in, as with any cut there, and a clip with nothing left goes. **Put back** takes the words out of the cuts over them, moving the trim out again if need be; cuts over none of the picked words (a pause) are left alone. Cut words stay, struck through, whoever cut them, and so do words trimmed off or deleted between two clips of one recording (more than 40 in a row fold away behind a count). Something said again within 40 s (4 or more words) is marked, both times, until one of them is cut. Each change is one undo step.

**Quiet parts.** **Speed up quiet parts** (the timeline's Tools menu) plays the selected clips' quiet stretches, or every clip's when none is selected, at 4×, in one undo step, and says "Sped up N parts (saved X s)". A stretch is quiet when for over 2 s nothing happens: no click or scroll within 0.4 s (0.3 s for a scroll), the cursor moving less than 1.2% of the picture's width in any half second, the picture changing little (`GET /api/recordings/<name>/motion`: the mean change between 64x36 grey copies of the frames 10 times a second, 0 to 255, at most 1.2; typing is about 0.1), no scene change of 0.2 or more within 0.5 s (the scenes route), and no talking within 0.3 s (anything that isn't a quiet stretch on the voice-band silences route; a clip with sound that can't be read counts as all talking). Stretches already cut or sped up are left alone. 0.15 s at each end of a stretch stays at normal speed. The logic is `quietParts` in `editor/src/quiet.ts`. Nothing new is saved: the result is ordinary speed sections (`rate: 4`).

**Scene changes.** **Split at scene changes** (the timeline's Tools menu: the selected clip, or the clip at the playhead) splits a clip wherever the picture changes all at once, exactly like ⌘B at each place, in one undo step. The server scores every frame (`GET /api/recordings/<name>/scenes`, `[{ t, score }]` for scores of 0.1 or more, cached like the waveform): ffmpeg's scene score, worked out on a 96x54 copy of each frame with black bars left out. The editor splits at scores of 0.2 or more (Fewer: 0.3, More: 0.14), taking the biggest of changes less than 0.5 s apart and none within 0.3 s of the clip's trimmed ends (`editor/src/scenes.ts`). Nothing new is saved: the result is just more clips.

**Markers** (`markers`, optional) are the editor's bookmarks: `{ id, t, label? }` with `t` in project time. Press M to drop one at the playhead. A file without them has none. They follow their footage like comments do. Click a marker to name it (`label`, left out when empty).

**YouTube chapters.** **Copy chapters** (a marker's pop-up) puts the markers on the clipboard as chapter lines for the video's description: `0:00 Intro`, then each marker's `label` (unnamed ones are `Chapter N`) at its project time, as `m:ss` (or `h:mm:ss`), seconds rounded down. A marker in the first second takes Intro's place. YouTube only shows chapters when the first is at 0:00, there are at least 3 and each is 10 s or longer; the pop-up lists what breaks those rules (`editor/src/chapters.ts`). Nothing is saved.

## Zooms and pans

`clips[].edit.zooms[]`, in that clip's recording time:

```jsonc
{
  "id": "auto-6470",
  "t": 6.47,                  // fully zoomed in at this moment
  "x": 0.44, "y": 0.64,       // the point it zooms toward, 0 to 1 across the clip's picture
  "level": 1.7,               // optional; left out, these follow the project's `zoom` defaults
  "easeIn": 2.45,             // seconds zooming in, ending at t
  "hold": 5.58,               // seconds held at `level` after t
  "easeOut": 6.76,            // seconds zooming back out after the hold
  "follow": true,             // optional: follow the cursor while zoomed in; left out, `zoom.follow`
  "pans": [                   // optional: move sideways during the hold, at the same level
    { "id": "p1", "t": 11.0, "x": 0.7, "y": 0.57, "glide": 0.8 }
  ]
}
```

**Zooming out.** A `level` below 1 (down to 0.5; the editor's stepper goes 0.5 to 3 in 0.1 steps, the file allows up to 5) zooms out: the clip's picture shrinks to `level` of its size around the zoom's `x`, `y` (that point stays where it is in the frame), with the background showing around it and the look's corners and shadow on the smaller picture. It doesn't follow the cursor. The preview and the export draw it the same way (`cameraAt`, `cameraTransform` and `shrinkBox` in `editor/src/zoom.ts`).

A **pan** keeps the zoom's level and glides the camera from where it was looking (the zoom's own `x`, `y`, or the pan before it) to its own `x`, `y`, arriving at `t`, then holds there until the next pan or the zoom out. `t` is inside the hold (`t` to `t + hold` of the zoom); a pan outside it is pulled to the nearest end. The glide takes `glide` seconds (left out: the zoom's `easeIn`, at least 0.3 s) with the project's zoom easing, and starts no earlier than the previous pan arrives. The zoom out starts from the last pan's point. A zoom with no pans behaves exactly as before. The preview and the export use the same camera function (`cameraAt` in `editor/src/zoom.ts`).

**Defaults** (`zoom`, project-wide): `{ enabled, level, easeIn, hold, easeOut, easing, follow }`. `easing` is how zooms and pans move: `spring` (shown as **Smooth**: a critically damped spring, starting gently, moving most of the way early and settling without overshoot, still fully in at `t`), `smooth` (shown as **Classic**: the older cubic ease in and out), `snappy` or `linear`. `follow` (true or false) is whether zooms follow the cursor unless a zoom says otherwise. A new project (no `zoom` saved) starts with `spring` and `follow: true`; a saved `zoom` that leaves them out means `smooth` and `false`, so older projects move exactly as before.

**Follow cursor.** While a zoom with `follow` is held, the camera keeps the cursor inside the middle 60% of the view: when the cursor leaves that zone, the camera glides after it on a critically damped spring until the cursor is back at the zone's edge, never letting it closer than 5% to the view's edge, and never showing past the frame. It moves along with the zoom's pans, and the zoom out starts from wherever following left it. The camera is stepped on a fixed 1/120 s grid from the start of the hold (`followFocus` in `editor/src/spring.ts`), so any moment, asked in any order, gives the same picture in the preview and the export. A clip with no cursor, or a cursor off the picture, holds still.

**The frame.** The recording area takes the first clip's shape (the Style tab's shape control still sets the outer frame). A clip of another shape is fitted inside it: `blur` puts a blurred, enlarged copy of the clip behind it, `bars` leaves black bars, `crop` fills the area and cuts off the overflow. The preview and the export draw it the same way. **`look.fill`** (optional, left out: `blur`) is the project's choice, **Other shapes** in the Style tab's Shape panel (shown when clips differ in shape): a clip without its own `fit` uses it. A clip whose `fit` is the same as the project's follows it: the editor doesn't save it, and changing the project's fill moves it too. Files from before `fill` have `fit: "blur"` on every clip, so they follow a new fill. A clip's zoom `x`, `y` are on the clip's own picture; text and comment `x`, `y` are on the frame's recording area.

## Cursor

`look.cursor` (optional) is how the drawn cursor looks, project-wide:

```jsonc
"cursor": {
  "smoothing": "smooth",  // off | smooth | smoother
  "size": 1,              // 0.5 to 3, times the normal arrow
  "hideIdle": false,      // fade out after 1.5 s without moving or clicking
  "press": true           // shrink to 0.85x on each click, alongside the ripple
}
```

- **Smoothing** runs the recorded path through a critically damped spring forwards and then backwards in time, so it loses hand shake and rounds sharp turns without lagging behind the picture (`smooth` is gentler, `smoother` stronger). Within 0.25 s of each press and release it eases back onto the recorded path, so the cursor is exactly on the click's spot at the click's time. Zooms that follow the cursor follow the smoothed one.
- **Hide when idle** fades the cursor out over 0.3 s once it has been still for 1.5 s, and back in over the 0.2 s before it next moves. Only stills of 2 s or more hide it; a click counts as moving.
- **Press** shrinks the arrow over the 0.06 s before a click and lets it grow back over 0.22 s. Hidden clicks (`hiddenClicks`) don't press.

A new project (no `look` saved) gets the values above. A saved `look` without `cursor`, or with fields left out, means `off`, `1`, `false`, `false`: the cursor exactly as it was before these settings. Set in the Style tab under **Cursor**. Everything is worked out from the recording time alone (`editor/src/cursor.ts`), so the preview and the export draw the same cursor.

## Recorder takes

A recording made with `--mic`, `--system-audio`, `--camera` or `--keys` has extra files and fields (`docs/recorder-events.md`). A take without them, and every project from before, loads and exports exactly as before. The logic is in `editor/src/recorder.ts`.

**Mic and computer sound.** `mic.wav` and `system.wav` play as part of their clip, like the video's own sound: the same kept stretches at the same speeds (`keptRuns`), so they follow the trim, cuts and speed sections, and a file's time 0 sits at recording time `audio[].start`. Each has its own setting in the clip's edit:

```jsonc
"micSound":    { "on": true, "volume": 1 },   // mic.wav; volume 0 to 1 (left out: on, 1)
"systemSound": { "on": true, "volume": 1 }    // system.wav, shown as "Computer sound"
```

Set as **Mic** and **Computer sound** in the clip's settings card (a row for each file the take has). In the audio plan each is a source with `file` and `start`: the export delays the file by `start` (`adelay`), pads it with silence (`apad`) so its time is the recording's, then cuts and speeds the runs exactly like a clip's own sound, with the clip's fades at transitions. The preview plays one `<audio>` per file kept on the video element's moment minus `start` and its speed, nudged back into step when it drifts and put straight back after a cut or seek (`RecorderAudio`). **Clean up voice** (`cleanVoice`) goes on the mic. The waveform on the timeline, **Remove pauses** and `GET /api/recordings/<name>/peaks` and `/silences` read `mic.wav` when the take has one, moved to recording time (peaks padded with `start` of silence, silences shifted by it). Loudness evens out the whole mix, the mic and computer sound included.

**Shortcuts.** Each `keys[]` entry shows as a pill of key caps (the modifiers on their own, then the key: ⇧ ⌘ 4) at the bottom centre of the recording area, dark and translucent with white text, from its `t` for 1.2 s of recording time: it fades and grows in over 0.15 s (from 90%) and fades out over its last 0.25 s. A shortcut pressed while the last one is still up replaces it at once, with a small pop from 95% (`keyPillAt`). `look.keys` (optional): `{ show, size }`, left out meaning shown at size 1 (0.5 to 2); the Style tab's **Shortcuts** panel (only when a clip has shortcuts) sets them. `clips[].edit.hiddenKeys` (optional) lists the recording times of shortcuts taken out, matched to the millisecond like `hiddenClicks`: each shortcut is a small dark mark on its clip's tile; select it and press Delete (or **Take out this shortcut** in its pop-up), and select it again to bring it back. The pill is part of the page the export renders, so both draw it the same.

**Cursor shape.** With `cursorTypes`, the cursor is drawn as the pointing hand (`pointingHand`) or the I-beam (`iBeam`) from each entry's `t` to the next one's, and as the arrow for everything else (`other` and the rest). The hand and I-beam are vector shapes with the arrow's outline weight and shadow, scaled by the cursor's size and press around their hot spot (the fingertip, the I-beam's middle) (`cursorTypeAt`, `drawCursor` in `editor/src/cursor.ts`).

**Camera bubble.** A take's `camera.mp4` becomes an ordinary layer, so it moves, resizes and deletes like any layer. The server makes it a recording of its own, `<take> camera` (`POST /api/recordings/<take>/camera`: the same file hard-linked as its `recording.mp4`, with `source.kind` `camera` and `source.clip: true`, so it isn't a project in the sidebar). The layer has:

```jsonc
"follow": { "media": "<take>", "start": 0.021 }  // camera.start
```

A layer with `follow` plays in step with that take: while a clip of it plays at recording time `r`, it shows its own time `r - start` (its `offset` and `rate` aren't used), so it follows the clip's trims, cuts and speed changes; while another recording plays it's hidden. While the main clip's zoom is in, a following layer shrinks toward its nearest corner, to 70% at the project's zoom level, moving with the zoom (`bubbleScale`). The editor adds the bubble when the take is first opened in a project, meaning a project with no file yet or a clip saved without an `edit` (just added): a circle (`fit: crop`, corners half its width) in the bottom-left corner, 18% of the recording area's height, 4% in from the edges, with a shadow, from the start to the end of the take's clips. It is saved then, so a bubble you delete stays gone.

## Layers

`layers[]` puts another recording (a project clip's recording, any other recording, or an imported video or image) on top of the main sequence for a stretch of project time: picture-in-picture, side by side, stacked, or full frame. A file without `layers` has none; `layers` is only written once a project has had one.

```jsonc
{
  "id": "ly-k3f9x2",
  "media": "Phone take",          // a recording in recordings/
  "start": 4.0, "end": 9.0,       // project time; never makes the video longer
  "offset": 0.5,                  // seconds into its recording where it starts
  "rate": 1,                      // its speed (0.1 to 16)
  "box": { "x": 0.81, "y": 0.54, "w": 0.16, "h": 0.42 },  // where it sits, fractions of the recording area
  "mainBox": null,                // where the main sequence sits while it shows (left out: unchanged)
  "fit": "fit",                   // fit: its whole picture, centred in the box | crop: fills the box
  "radius": 2,                    // corner rounding, % of the recording area's width
  "shadow": 0.5,                  // 0 to 1
  "opacity": 1,                   // 0 to 1
  "color": { "brightness": -10 },  // like a clip's color (left out: as recorded)
  "sound": { "on": true, "volume": 1 },  // its own sound, volume 0 to 1
  "layout": "pip-bottom-right"    // the preset it was placed with (a label; box and mainBox are what count)
}
```

Only `id`, `media`, `start` and `end` are required, plus a `box`; everything else left out gets the default shown (an editor file with no `box` gets a picture-in-picture box).

- **Space.** `box` and `mainBox` are fractions of the frame's recording area, the same space as text and comments, so they keep their place when the look's shape, padding or export size changes. A box (a layer's `box` or `mainBox`, or a clip's `box`) may go anywhere in the whole output frame, into the padding around the recording area too, so its values can run below 0 and past 1: the frame spans `frameBounds(look, areaAspect)` in `sequence.js` (`x0` to `x1`, `y0` to `y1`; `scripts/review.mjs show` prints it as `frame`). While every box stays inside the recording area, the area clips what's on it to its rounded corners, as it always has; once one reaches outside, nothing on it is clipped by the area any more (the main video and text still clip to it), and anything past the frame's own edge is cut off. A box left outside a frame that later got smaller (less padding, another shape) is cut off at the frame's edge.
- **When it plays.** At project time `T` it shows `offset + (T - start) × rate` of its recording, from `start` to `end` (clamped to the video's length). It stops on its last frame if its recording runs out. An image is a still for the whole stretch.
- **Tracks and order.** `track` (optional, a whole number from 0) is the row the layer sits on in the editor, 0 just above the main video. Higher tracks are drawn over lower ones; on the same track, later layers over earlier ones. A layer without `track` goes on the lowest track where it doesn't overlap an earlier layer in time (`assignTracks` in `sequence.js`), which for files written before tracks keeps the same drawing order. Text is always above layers, and comment pins above both.
- **Zoom.** The clip's zoom camera moves the main sequence only; layers keep their box.
- **`mainBox`** moves the main sequence (its picture, cursor and zoom) into that box while the layer shows, which is how side by side and top and bottom work. The main sequence glides into the box over the layer's first 0.4 s and back over its last 0.4 s (`MAIN_GLIDE`). While it's moved it becomes a card of its own, with the look's corner rounding and shadow, on the background. If several layers with a `mainBox` show at once, the topmost one decides. Comment pins, and comment `x`, `y`, stay on the main sequence's picture.
- **Sound.** A layer with sound and `sound.on` plays its own stretch (`offset` onward, at `rate`) from `start`, mixed with the clips' sound, sound effects and music in the preview and the export.

**Layouts.** `layoutBoxes(name, areaAspect, mediaAspect)` in `sequence.js` turns a preset into `box`, `mainBox`, `fit`, `radius` and `shadow`. The editor's layout chips and the review tool both use it. The margin is 4% of the area's height.

| `layout` | What it does |
| --- | --- |
| `pip-top-left`, `pip-top-right`, `pip-bottom-left`, `pip-bottom-right` | a small picture in that corner (up to 30% of the width, 42% of the height), rounded, with a shadow; the main sequence stays put |
| `side-right` / `side-left` | the main sequence moves to the left / right and the layer takes the other side. The room is split by the two pictures' shapes, so both show whole at the same height |
| `below` / `above` | the main sequence on top / underneath, the layer in the other half, split the same way by width |
| `full` | the layer fills the whole area (cropped), no corners or shadow |

**Older shape.** A layer written as `{ id, clip, start, rect }` (the reserved shape from before layers were built) is read with `media` from that clip and `rect` as its `box`.

### Older files (version 1 and 2)

A version 1 or 2 file edits one recording, the one with the project's name, and everything in it is in that recording's time. It is read as version 3 when it's opened, without changing the file:

- the old `edit` (trim, splits, cuts, speeds, zooms, clickSound, videoSound), `cover` and `useTest` become clip `c1` with `media` = the project's name;
- text, sound effects and comments move to project time (`outputTime` of their recording time, which for one clip is the same moment). Text and sounds that were wholly in trimmed or cut footage never showed or played, so they are left out;
- music, `zoom`, `look`, `status`, `revision` and `updatedAt` carry over.

Version 1 files (no `status`) come up as `draft`. The file on disk only becomes version 3 the next time it's saved; that save first keeps the old file as a version, "Before the multi-clip upgrade (version 2 file)", so nothing is lost. A migrated project previews and exports exactly as before (checked frame for frame and sample for sample against the version 2 export).

## Audio

Inside `edit`:

- `sounds[]`: `{ id, t, sound, volume }`. A sound effect at project time `t`. `volume` runs 0 to 2, where 1 is the file as recorded.
- `music`: a list of tracks, `[{ id, sound, start, end?, volume, fadeIn, fadeOut, offset }]`, in project time. Each plays from `start` to `end` (left out: the end of the video), looping if the file is shorter, starting `offset` seconds into the file, and fades in over `fadeIn` from its start and out over `fadeOut` to its end. Tracks may overlap: they're simply mixed, so overlapping fades are a crossfade. `volume` runs 0 to 2. Older files have one track, `{ sound, volume, fadeIn, fadeOut, offset }` (or `null`), under the whole video: it's read as one item with `start` 0 and no `end`, which plays exactly as before (`normalizeMusic` in `sequence.js`). Music tracks follow their footage when clips change, like sound effects (one at 0 stays at 0), keeping their length.

  In the Audio panel, the Music row is about the track at the playhead: picking a track changes it (or, with none there, starts one; with no music at all, at 0), None takes it out, and **Add at playhead** starts another track there: the one playing ends 2 s later (`end`, `fadeOut` 2) while the new one fades in over the same 2 s (`fadeIn` 2) and carries on to where the old one would have ended (`addMusicAt` in `audio.ts`). On the timeline each track is a block on the Sound lane: drag it to move it, its left edge to start it later (its `offset` moves with it, so the song stays in place), its right edge to change `end` (pulled to the video's end, `end` is left out). Its pop-up sets volume, fades and where the track starts. There's no automatic ducking under talking: set each track's level yourself.
- `clickSound` (per clip, in `clips[].edit`): `{ on, sound, volume }`. A sound on every click of that clip's recording (the same clicks that make zooms).

A `sound` is `builtin/<click|pop|whoosh|ding>` (files in `editor/public/sounds/`) or `library/<file>`, a file in the sound library: the `audio/` folder at the repo root, kept out of git and listed in `audio/library.json` (`{ file, title, kind, duration, license?, creator?, credit?, sourceUrl? }`).

Each layer with sound (see Layers) plays its own stretch from its `start`, at its `rate`, while it shows.

**Every clip and layer has its own sound level.** A clip's own sound is `clips[].edit.videoSound` (`{ on, volume }`, volume 0 to 8, 1 as recorded); a layer's is its `sound` (same shape). Both are set from the item's settings on the timeline (double-click it) (Sound on / Muted and a Volume stepper in %), from the volume line drawn across the item on the timeline (drag it up or down), or Mute / Unmute in its right-click menu. Nothing is muted automatically: a layer's sound plays over the clip's unless you turn one of them down.

**Detached clip audio** (`edit.audio`, optional; left out: none). **Detach audio** (⌥⌘B, or right-click a clip) turns a clip's own sound, and a take's mic and computer sound, into blocks of their own on the **Clip audio** row, and silences the clip (`videoSound.on` and the take's tracks off, and `soundDetached: true` on the clip's `edit`, which is what keeps it from being detached twice). One block per sound per kept stretch of the clip (cuts and muted speed sections split it), each placed where that stretch plays:

```jsonc
"audio": [
  {
    "id": "au-k3f9x2",
    "media": "Screen 2026-05-01",  // the recording the sound is from
    "start": 4.0, "end": 9.0,      // project time
    "offset": 12.5,                // seconds into the recording where it starts
    "rate": 1,                     // the clip's speed over that stretch (0.1 to 16)
    "volume": 1,                   // 0 to 8, 1 as recorded
    "fadeIn": 0.5, "fadeOut": 1,   // optional: seconds it takes to come up and to go
    "muted": true,                 // optional
    "track": "mic"                 // optional: a take's mic.wav or system.wav instead of the video's sound
  }
]
```

It plays `offset + (T - start) × rate` of its recording from `start` to `end` (stopping at the recording's end), in the preview (an audio element per block) and the export (mixed like a layer's sound, `clipAudioSources` in `editor/src/detach.ts`). Blocks move, trim (the left edge moves `offset` with it, so the sound stays on the same moments), mute, change volume and delete on their own, and follow their footage when clips change (`followFootage`).

**Clean up voice** (`clips[].cleanVoice`, optional): the export runs that clip's sound through a gentle noise reduction (`highpass=f=80,afftdn=nr=18:nf=-50`), taking out hiss, hum and rumble. The preview plays the sound as recorded.

**Loudness** (`loudness`, left out means on): the export evens the whole mix out to YouTube's level, -14 LUFS integrated with peaks kept under -1 dB. The mix is measured (EBU R128, ffmpeg `ebur128`), turned up or down by the difference through a limiter, measured again and nudged by what the limiter took off, so it lands within a few tenths of -14. `false` keeps the mix exactly as before (the same audio, sample for sample, as an export from before this setting existed). The editor shows it as **YouTube loudness** in the Export panel, under More. A (nearly) silent mix is left alone.

**Soft joins** (`joinFades`, left out means off): the export fades each kept piece of a clip's sound in and out over 10 ms (`JOIN_FADE`, at most half a piece), so a cut that lands on a word, breath or room noise doesn't click. It is per project and off by default, so projects whose click sounds or hard audio cuts should stay crisp are unchanged, sample for sample. The preview plays the joins as they are (10 ms isn't heard as a fade). The editor shows it as **Soften audio cuts** in the Export MP4 panel.

Click sounds are placed in each clip's recording time, so they move with its cuts and speed changes; a click inside a cut or outside the trim doesn't play. Sound effects and music run in project time (sound effects follow their footage when clips change, see Two clocks). Each clip's own sound plays its kept stretches at their speeds, starting where the clip starts. The export renders one frame per 1/fps of project time, so the MP4 is as long as the plan and every sound lands on its frame. The editor turns all of this into one plan (`audioPlan` in `editor/src/audio.ts`) that both the preview and the export use. The export renders the video first, then mixes the plan under it with ffmpeg, padding with silence to the video's length. When a library track's license asks for a credit, the export writes `outputs/<name>-credits.txt` next to the MP4.

Library routes: `GET /api/audio` (the list), `GET`/`DELETE /api/audio/file/<file>`, `POST /api/audio/upload?name=&kind=music|sound` (raw file body), `POST /api/audio/fetch` (`{ url, title, kind, license?, creator?, credit?, sourceUrl? }`, https only), and `GET /api/audio/search?q=&kind=` (free CC0 and CC BY audio from Openverse).

## Transitions

**`clips[].transition`** (optional, not on the first clip) is how the join before that clip looks: `{ kind: "dissolve" | "dip", duration }`, duration in seconds (0.1 to 3; the editor offers 0.2 to 2, 0.5 by default). Left out, it's a straight cut. The transition is centred on the join and never longer than either clip allows (half of each): for half its length the clip before holds its last frame, for the other half the clip after holds its first, so it never eats into the footage you kept.

- **dissolve**: the clip after fades in over the clip before. Its sound crossfades too: where the recordings have footage past the trim, each clip's sound runs on into the join and they cross over the whole transition; otherwise each fades out and in over its half.
- **dip**: the picture fades to black and back up, with the sound fading out and in with it.

**Sound across a join: J- and L-cuts.** A transition may also shift the sound: `soundEarly` (seconds, 0 to 2, **Sound starts early**: a J-cut) and `soundLate` (0 to 2, **Sound runs on**: an L-cut), set with steppers (0.25 s steps) on the join's pop-up. For a straight cut with a shift the transition is `{ kind: "cut", duration: 0, soundEarly, soundLate }`; a cut with neither is left out. With `soundEarly`, the clip after's sound starts that long before the picture cuts, from its recording just before its trim (as much as there is, and never longer than the clip before), under the end of the clip before, whose sound is lowered to 25% under it (0.15 s ramps). With `soundLate`, the clip before's sound runs on that long past the cut, from its recording just after its trim (as much as there is, never longer than the clip after), with the clip after's sound lowered to 25% under it. The extra stretch fades in (or out) over 0.1 s at its far end. Shifted joins use these instead of a dissolve's or dip's own sound blend (the picture transition still shows). `audioPlan` in `audio.ts` works it out; the export mixes it (the lowering is an ffmpeg `volume` expression on that clip's sound), and the preview plays the extra stretch from a second audio element on the project clock (`OverhangPlayer`), one per sound shifted. A recorder take's mic and computer sound (`mic.wav`, `system.wav`) shift and are lowered together with its video's sound.

**`fades`** (optional): `{ in, out }`, seconds (0 to 5; the editor's switches use 1 s). The video fades up from black at the start and down to black at the end, sound with it. Left out or 0: no fade.

Dips and fades are a black layer over everything (text and layers included); a dissolve's clip-before still is drawn under the playing clip. Both are part of the editor's picture, so the preview and the export show them the same way. Click the small marker on a join between clips on the timeline to choose. (A wider gap *inside* a clip is a cut, e.g. a pause taken out; hovering it shows how long it was, with **Undo cut**.)

## Colour

**`clips[].color`** (optional): `{ brightness, contrast, saturation, warmth }`, whole numbers -100 to 100, 0 or left out meaning unchanged. Set from the **Colour** disclosure in the clip's settings. Brightness, contrast and saturation are CSS filters (±100 is ×0.5 to ×1.5 for brightness and contrast, ×0 to ×2 for saturation); warmth is an SVG colour matrix that lifts red and lowers blue (or the reverse).

**`look.grade`** (optional): a look over every clip and layer: `none` (default) | `warm` | `film` (soft film) | `clean` | `cool` | `bw` (black and white). Chosen in the Style tab under **Colour and fades**. It applies after the clip's own colour. The background and text aren't graded. **`look.gradeStrength`** (optional, 0 to 100, left out: 100) scales the look: each of its brightness, contrast, saturation and warmth values by that share, and black and white as `grayscale` of that amount; 100 is exactly the look as before.

**`look.texture`** (optional, 0 to 100, %; left out: none): light and dark specks over the backdrop, behind the video, on any background and on top of `look.blur` (the specks stay sharp). They sit loosely on a fine grid (one per 0.36% of the frame's width) and are blended with `overlay`, so each is a tint of the colour under it. They never move and come from a fixed seed (`editor/src/texture.ts`), so the preview and the export match. Set with **Texture** in the Style tab, under Canvas. Not to be confused with `look.grain`, which is over the video.

**`look.grain`** (optional, `true`): subtle film grain over the picture (clips and layers, not the background or text): a 480×270 grey noise texture blended with `overlay` at 14% that changes 24 times a second. Each grain frame comes from its frame number, `floor(T × 24)`, through a seeded random sequence (`editor/src/grain.ts`), so the export, which renders the same project times, shows exactly the grain the preview did.

**Style presets.** The top of the Style tab has **None**, **Week in my life** and **Cozy**. A preset only sets existing controls, in one undo step, and everything stays editable after; a preset shows as picked while everything it set still holds. Nothing new is saved (`editor/src/presets.ts`).

| Preset | Sets |
| --- | --- |
| None | no look, no grain, `fill` blur |
| Week in my life | `grade` warm at 40%, no grain, `fill` bars, Remove pauses on Tight, every music track at 0.3 (Quiet) with 2 s fades, `endColor` `#f4c9cf` |
| Cozy | `grade` film at 60%, grain, `fill` blur, a 0.5 s dissolve on every join (sound shifts kept), captions lowercase (overlays with `caption: true` get `lowercase: true`, when captions exist) |

**Time-lapse.** A speed section's pop-up has a **Time-lapse** chip: `rate` 8 and **`mute: true`** on the section (`clips[].edit.speeds[]`), which silences the clip's own sound (and a take's mic and computer sound) for that section (0.05 s ramps; a **Sound** switch turns it back on). The speed changes straight to 8× and back: there are no eased speed ramps, because the preview plays footage at one rate per section and every timing function (`keptRuns`, `outputTime`) assumes that.

Like transitions, these are drawn by the editor's page, so the export carries them exactly.

**Auto** (in the clip's Colour section, for imported video and photos) just fills in `color`: the server measures five frames across the clip's trim (`GET /api/recordings/<name>/colorstats`, ffmpeg `signalstats`), and `autoColor` in `editor/src/vlog.ts` turns that into gentle values, multiples of 5 within ±30, changing only what is clearly off (mean luma outside 0.35 to 0.65, a squashed or very wide spread of levels, washed-out colour, or a colour cast). Nothing new is saved.

## Freeze frames

**Freeze frame** (⌥F) adds nothing new to the format: the server grabs the frame (`POST /api/recordings/<name>/freeze?t=<recording time>`) as a 10-second still recording of its own (`source.kind: "image"`, `title: "Freeze frame"`, `clip: true`, named `<recording> frame`), and the editor puts it in as an ordinary clip trimmed to 2 s, right after the playhead (splitting the clip there), with the clip's `fit`, `cover`, `box` and `color`. A blur or spotlight over that frame stays over the still, where it was, and carries on after it (`boxesHeld` in `editor/src/carryBlurs.ts`).

## End screen

**End screen** and **End screen on last frame** (the Text menu) put a 15-second still card after the last clip, for YouTube's end-screen elements: a PNG of the frame's recording-area shape in `look.endColor` (optional, left out: soft pink `#f4c9cf`), or the last clip's last frame blurred and a little dimmed. It's imported like any image (`POST /api/recordings/import?…&clip=1&seconds=15`) and added as an ordinary clip with **`endScreen: true`**, with a "Thanks for watching" big title over its top (an ordinary text overlay, so it can be changed or deleted). While it plays, the editor draws faint guides where YouTube's end-screen elements usually go (two video tiles side by side across the middle and a subscribe circle under them); they're never in the export. `endScreen` only turns the guides on.

## Overlays

`edit.overlays[]` is the text on the video, in project time, so a text block can run across clips. Files from before overlays existed have no `overlays` and load with none.

```jsonc
{
  "id": "k3f9x2ab",
  "start": 12.2, "end": 14.7,  // project time, seconds
  "text": "Upload your photo",  // \n starts a new line
  "x": 0.5, "y": 0.88,          // 0 to 1 across and down the recording area (below 0 or past 1: out in the frame's padding)
  "size": 3,                    // text height, % of the recording area's width
  "weight": "bold",             // light | regular | bold, or a number from 100 to 900
  "tracking": 0.3,              // letter spacing in em, -0.05 to 0.5 (optional; left out: 0)
  "leading": 1.04,              // line height, 0.9 to 1.6 times the size (optional; left out: 1.2)
  "font": "Helvetica Neue",     // a font family on this Mac (optional; left out: the system font)
  "preset": "dark",             // plain (white, soft shadow) | dark (dark label) | light (light label)
  "align": "center",            // left | center | right
  "fadeIn": 0.3, "fadeOut": 0.3, // seconds of finished video
  "template": "lower-third",    // which ready-made title it came from (optional)
  "color": "#ff8a3d",           // the text's colour, #rrggbb (optional; left out: the preset's, white or near-black)
  "shadow": false,              // false: no soft shadow under the text or around its label (optional; left out: a shadow)
  "caption": true,              // an auto caption, see Captions (optional)
  "lowercase": true             // shows the text in lowercase; the words are kept as written (optional)
}
```

**Ready-made titles.** The **Text** button opens a small menu: plain **Text** (what T adds), **Big title** (large, centred, plain white with a soft shadow, 3 s), **Name and place** (`lower-third`: a dark label low on the left, the first line as a name and the lines after it smaller, for a place or role, 4 s) and **Small note** (small, light label in the top-right corner, 3 s). Each is an ordinary overlay with its style filled in; `template` only records where it came from, and for `lower-third` it also draws the lines after the first one at about two thirds size.

Only `id`, `start`, `end`, `text`, `x` and `y` are required; anything else left out gets the default shown above.

- **Where it sits.** `y` is the middle of the text. `x` is its left edge, middle or right edge, by `align`, so left-aligned text grows to the right of `x`. Because `x`, `y` and `size` are measured against the recording area, an overlay stays in the same place on the recording when you change the shape, padding or export size. Text isn't held inside the recording area: it can go anywhere in the frame, padding included, so `x` and `y` run from the frame's left and top edges (below 0 when there's padding) to its right and bottom edges (past 1), the same range `show` gives for boxes. Dragging it on the video keeps a little of it inside the frame.
- **Weight.** `light` is a thin face (CSS 300), `regular` 450 and `bold` 650. A number is a CSS weight, 100 (thinnest) to 900; a font draws the nearest one it has. The editor's **Boldness** slider saves a number. A light Name and place title has a light second line too.
- **Letter spacing.** `tracking` adds space between letters, in em (0.3 is a wide, airy label, -0.02 a slightly tighter one). The space that would trail the last letter is allowed for, so centred and right-aligned text stays where it is.
- **Zoom.** Overlays are pinned to the frame: a zoom moves and enlarges the recording under the text, but the text keeps its place and size. The preview and the export draw them the same way.
- **When it shows.** `start` and `end` are project time: the text is on screen for exactly that stretch of the finished video, fading in and out over `fadeIn` and `fadeOut` seconds.

### Captions

Captions are ordinary overlays with `caption: true`, so they sit on the Text lane and are edited, moved, retimed and deleted like any text, follow their footage when clips change, and are burned into the export. There is no separate captions list.

- **Making them.** **Captions** (the timeline's Tools menu, or the right-click menu) captions the selected clips, or every clip when none is selected. The editor asks the server for the words in each clip's recording (see below), moves them into project time through the clip's trim, cuts and speed sections and its place in the sequence (a word whose middle is trimmed or cut away is left out), and groups them into lines (`editor/src/captions.ts`): at most 32 characters and 7 words, a new line after a pause over 0.4 s, at the end of a sentence, and at a comma once the line is half full. Each line shows from its first word to its last, held for at least 0.8 s where the next line leaves room, never more than 4 s, and never past the clip's end; a gap under 0.3 s to the next line is closed so captions don't flicker. One undo step.
- **Again.** A clip's captions are the ones whose middle falls in its place in the sequence (the first clip's reach back before 0, the last one's on past the end). Running Captions on a clip that has some asks first ("Replace the 12 captions on this clip?") and replaces them; other text is never touched.
- **The look.** New captions are bottom centre (`x` 0.5, `y` 0.87, `align` center), with no fades, in the look the project's captions already have (left out: Clean). A caption's pop-up offers three looks and a **lowercase** switch, and each applies to every caption: **Clean** (`preset` plain, `size` 3.4, `weight` bold: white with a soft shadow), **Boxed** (`preset` dark, `size` 3: white on a dark label) and **Bold** (`preset` plain, `size` 5). A look sets only `preset`, `size` and `weight` (and clears `color` and `shadow`), so captions moved by hand stay where they are. The pop-up also finds a word in the captions (Enter jumps the playhead to the next caption that has it) and removes all captions, after asking.
- **The .srt.** When a project has captions, the Export panel shows **Captions file (.srt)**, on by default. The export then writes `<name>.srt` next to the MP4 (`POST /api/export?…&srt=1`): every caption in time order, in project time, cut off at the video's end, lowercase if shown lowercase (`toSrt`, `server/captions.ts`).
- **Hearing the words.** `POST /api/recordings/<name>/transcribe` replies `{ words: [{ t, end, text, at }], source }` in recording time (`at`: a moment inside the word, from whisper's DTW alignment). The sound is the recording's `mic.wav` if it has one (moved by its `start`, see `docs/recorder-events.md`), else the video's own sound, else `system.wav`; none gives `{ words: [], source: null }`. It is made into a 16 kHz mono WAV and run through whisper.cpp (`whisper-cli -m models/ggml-base.en.bin -dtw base.en -nfa -ojf`; `$DEMO_STUDIO_WHISPER` and `$DEMO_STUDIO_WHISPER_MODEL` override the program and the model, and a worktree under `.claude/worktrees/` also looks in the main checkout's `models/`). whisper's own word times drift by up to a second around pauses, so they are tidied with the quiet stretches of the voice band (300 to 3400 Hz under -35 dB for 0.2 s): a word never starts or ends inside a pause on the far side of its `at`. The words are cached like the waveform. One transcription runs at a time; `GET` on the same route gives `{ state: 'running', progress }` (0 to 1) while it runs. About 40 times faster than real time on Apple silicon: a 23-minute video takes about 40 s the first time, and no time after.

## Browser header

`clips[].cover` draws a fake Chrome window header over the top of that clip:

```jsonc
"cover": {
  "enabled": true,
  "height": 13,               // the bar's height, % of the recording's height (new clips: 9% of its width)
  "cut": 242,                 // recording pixels hidden from the top, usually the real browser's header (optional)
  "y": 0,                     // gap to the recording in its pixels; negative overlaps it (optional)
  "theme": "light",           // light | dark
  "label": "Joy Cards",       // tab title
  "url": "joycards.com",      // address bar
  "avatar": {                 // profile picture at the right (optional)
    "kind": "dot",            // none | dot | initial | image
    "color": "#8ab4f8",       // the dot, or the circle behind the letter
    "letter": "J",            // for initial: one letter
    "image": null             // for image: a data URL (the editor saves a 128 px square)
  }
}
```

**Placement.** The bar sits right on top of the part of the recording that shows, and the two are fitted together in the recording area (`editor/src/frameRect.ts`, shared by preview and export). `cut` is clipped off the picture, not moved: zooms, clicks, the cursor and blur boxes keep their places on the recording. `y` counts from the part that shows.

**Which clips start with one** (`editor/src/cover.ts`). A browser window recorded here gets the clean header in place of its own: `GET /api/recordings/<name>/header` finds where the real one ends (the first line across the whole width that stays on the same row in five frames; kept in the recording's `header.json`). When there is no clear edge, the header starts off. A saved clip with no `cut` gets the automatic one too, unless it has a `y` (placed by hand): that one stays as it was. `cut: 0` means nothing is hidden, and is kept.

**Imports** start with no header. Under Frame, Browser: **Add on top** hides nothing, **Replace browser** suggests a `cut` and shows a line to drag on the video. Setting it applies to the other clips of the same recording too, except ones with a `y`.

Without `avatar` (every file saved before it existed), or with fields left out, the header shows the light blue dot (`dot`, `#8ab4f8`), the avatar older files always had. (The small coloured favicon dot next to the tab title is gone from every header.) An `image` avatar with no image falls back to the dot.

## Device frames

`clips[].device` (optional): `{ kind: "iphone" | "ipad", color: "dark" | "light" }`. The clip is drawn as the screen of a clean iPhone (15 Pro proportions: 393 pt screen with 55 pt corners, a 17 pt bezel, the Dynamic Island, side buttons) or iPad (11" Pro proportions: 834 pt, 18 pt corners, a 34 pt bezel, the camera) instead of filling the recording area. `dark` is a graphite edge with a black bezel, `light` a silver edge with a white bezel. Left out: no device.

- The screen always takes the recording's own shape, so a phone recording fills it with no gaps, and the cursor, clicks and zooms stay on the same spots. A wide recording turns the device on its side (island to the left).
- The device (buttons included) is fitted inside the recording area with 6% of its height left around it, centred (`devicePlacement` in `editor/src/device.ts`). While a device clip plays, the recording area is see-through (no black card, no card shadow): the device has its own soft shadow on the background.
- The device is in the zooming layer, so a zoom moves it with the picture. The picture is cut to the screen's rounded corners. The clip's `fit` doesn't apply.
- The Style tab's **Frame** section picks None, Browser (the `cover` header), iPhone or iPad per clip, and Dark or Light for a device. Choosing a device turns the browser header off.

## Blur and spotlight boxes

`edit.boxes[]` (optional; left out: none), in project time like text:

```jsonc
{
  "id": "k3f9x2ab",
  "kind": "blur",          // blur: blurs what's under it (an email, client data) | spotlight: dims everything outside it
  "start": 4.2, "end": 7.2, // project time
  "x": 0.61, "y": 0.23,     // the box, as fractions of the clip's picture (0 to 1 across and down)
  "w": 0.24, "h": 0.09,
  // Blur only, all optional:
  "shape": "ellipse",       // rect | ellipse | pill | heart | star | flower | cloud (left out: rect). An oval for a face, a box for a label or an email
  "amount": 15,             // strength 1 to 100: the blur's radius as a percent of the box's shorter side (left out: 15)
  "feather": 0.25,          // the soft edge, outside the box, as a fraction of its shorter side, 0 to 1 (left out: 0.25, or 0.08 for a heart, star, flower or cloud)
  "keys": [                 // the box moving over time, to follow a face (left out: it stays put)
    { "t": 4.2, "x": 0.61, "y": 0.23, "w": 0.24, "h": 0.09 },  // t in project time
    { "t": 6.0, "x": 0.40, "y": 0.25, "w": 0.26, "h": 0.10 }
  ]
}
```

- **Pinned to the recording, not the frame.** The box is drawn inside the playing clip's picture, in the layer the zoom camera moves, so a zoom enlarges and moves it exactly as it does the pixels under it: a blurred email stays covered however far in the camera goes, and while it pans. Whichever clip is playing, the box is on that clip's picture. `maskToArea` in `editor/src/masks.ts` gives where it lands on the recording area through the clip's place, the camera and a moved main sequence (for the handles over the video), and `areaToMask` turns a dragged box back.
- **Blur** is the picture under the box blurred (`backdrop-filter`), fully on for its whole stretch (never half on). Its strength scales with the box: `amount` is the blur radius as a percent of the box's shorter side on screen, so a close face and a small far one look equally soft. The default, 15, is subtle but leaves a face unrecognisable; text and labels (an email, a shipping label) want about 35. The edge is soft: the blur fades out over `feather` (a fraction of the shorter side) *outside* the box, so everything inside it is fully blurred. `shape: "ellipse"` is an oval filling the box (for faces), `rect` a box with soft corners, and `pill`, `heart`, `star`, `flower` and `cloud` fill the box with that outline (`editor/src/blurShapes.ts`), leaving its corners clear. No tint. **Spotlight** dims the picture outside the box to 45% (black at 0.55) with round corners, fading in and out over 0.3 s; `shape`, `amount`, `feather` and `keys` are for a blur only.
- **Keys** move a blur. Each is where the box is at project time `t`, in the same picture fractions; between two keys it moves in a straight line (position and size), before the first key and after the last it holds still. Keys are in time order, one per moment, each inside the video; a key outside `start`..`end` only holds the box there. With keys, `x`, `y`, `w`, `h` are the first key's (the editor keeps them so). `boxAt` in `editor/src/masks.ts` (shared `keyedBox` in `sequence.js`) gives the box at a time; the paint loop places it every frame, so the export gets the same frames.
- Added at the playhead, for 3 s: from the **Text** menu (**Blur**, an oval in the middle) or the right-click menu on the video, around the spot clicked (**Blur face**, an oval; **Blur area**, a box at strength 35; **Spotlight**). They show in the Text lane (striped, with a small diamond at each key), where they move and stretch like text: moving one moves its keys with it, stretching it leaves them on their footage. On the video they move and resize like layers. Picking a blur opens its pop-up under the Text lane: its shape (**Oval**, **Circle**, **Box**, **Pill**, **Heart**, **Star**, **Flower** or **Cloud**; a circle is saved as an ellipse in a square box, and a changed shape is sized to go on covering what the blur covered), **Strength**, **Soft edge** (0 is a crisp edge that stops at the box), and **Add key here** / **Remove key** at the playhead. With no keys the box stays put. After the first key, moving or resizing the box on the video changes the key at the playhead (within 0.05 s), or adds one there, so following a face is: add a key, move the playhead, move the box, and so on. Delete removes the selected one.
- They follow their footage when clips change, like text (`followFootage`). A blur's keys go with it: moved as a whole, they shift with it; when the footage under it is trimmed, cut, split or sped up, its path is read along its old stretch every 1/60 s, footage that still plays keeps its place at its new time, footage that's gone is dropped, and keys go at each side of a gap and where the pace changes. The box stays on the face it was on. A blur whose footage is all gone stays still where it was at its start. The preview and the export draw them the same way: the export renders the editor's own page (headless Chrome), so the blur is the same element at the same place.
- A copied, pasted or duplicated clip brings the boxes over it (`boxesOver` and `boxesFrom` in `editor/src/carryBlurs.ts`): each is cut to the clip, gets a new id, and a moving one keeps its path. A clip dragged up to an overlay track loses its blurs, since a box is only ever on the main row's picture; a message says so.

## Default look

**Save as default** (the **Default** menu at the top of the Style tab, beside **Reset all**; **Reset default** is there too) writes `projects/.default-look.json`:

```jsonc
{
  "look": { … },                        // the whole look: background, shape, padding, corners, shadow, colour look and its strength, grain, fill, end screen colour, cursor, shortcut pills
  "cover": { "theme", "height", "avatar" }, // the browser header's style (whether it's on is still worked out per recording)
  "device": { "kind", "color" } | null  // the device frame of the clip it was saved from
}
```

A project with no saved `look` (a fresh recording, an import, a project made from several files) opens with it: the look over the built-in one, fields it leaves out getting a new project's values (`newProjectLook` in `editor/src/defaultLook.ts`); each of its clips without a saved `cover` gets the header style, and the device when it suits the recording: never on a browser recording, and an iPhone only on a tall one (`newClipFrame`). Projects already saved never change. **Reset default** deletes the file. Routes: `GET`, `PUT` and `DELETE /api/default-look`. The sidebar and `review.mjs list` skip files starting with a dot.

## Imported videos

`POST /api/recordings/import?name=<file name>` takes a video file as the raw request body (mp4, mov, m4v, webm, mkv or avi) and makes it a recording: `recordings/<name>/recording.mp4` plus an `events.json` with `source.kind` `import`, an empty `events` list and `video.hasAudio` saying whether it has sound. H.264 4:2:0 mp4/mov files are copied as they are; anything else, and rotated phone video, is converted to H.264. Sound becomes AAC. It replies `{ name }`, choosing a free name from the file name.

The same route takes images (png, jpg, jpeg, heic, heif, webp, tif, tiff, bmp). Each becomes a 10-second (or `&seconds=` 1 to 60), 30 fps still clip, scaled to fit 3840 px; `source.kind` is `image`. HEIC is converted with macOS `sips` first.

With `&clip=1` the recording is marked as a clip (`source.clip: true` in its events.json): it doesn't show in the sidebar as a project of its own, even after it's taken out of every project. The editor sets this for files dropped on the timeline (as clips or layers) and for several files imported at once.

With no cursor or clicks, an imported video gets no auto zooms, cursor, click ripples or click sounds. Everything else works.

- `clips[].edit.soundDetached`: `true` once the clip's sound was detached to `edit.audio` (left out: not).
- `clips[].edit.videoSound`: `{ on, volume }`, volume 0 to 8 (default on, 1: as recorded). Over 1 it plays through Web Audio in the preview. The video's own sound. The preview plays it from the video element; the export cuts, speeds up or slows down the same stretches the picture plays (`atempo`) and mixes it under music and sounds.

## Versions

`projects/<project>.versions/v<N>.json` holds named snapshots: `{ n, label, createdAt, spec }`, where `spec` is the full file above at that moment. Snapshots are taken on request ("Save version") and by the review agent before it applies changes. The server also keeps some by itself, marked `auto: true`: the file as it was before the first save in 10 minutes, so there's always one from before you started. The newest 20 stay, plus the last of each day for two weeks. Other saves just bump `revision`. Restoring a version writes its spec back as the current edit but keeps the current review status.

## API (dev server)

| Route | What it does |
| --- | --- |
| `GET /api/projects` | the sidebar: `[{ name, clips, created, thumb }]`, every project file plus each recording with no file that isn't a clip in another project or marked as a clip, newest first. `created` (ms) is when the project's earliest clip recording was made (its folder's creation time, which saves and renames leave alone), so the order doesn't change while you edit. `thumb` is what its small picture needs (`{ v, padded, bg, bgV }`, or null) |
| `GET /api/projects/<name>/thumb?v=` | that picture: a 192 px wide JPEG frame of the project's longest clip, a quarter into its trim. With `part=bg`, its background picture instead. Kept in `projects/.thumbs/` |
| `GET`, `PUT /api/project-folders` | the sidebar's folders, `[{ id, name, projects: [<name>] }]`, saved in `projects/.folders.json`. A project is in one folder or none; renaming or deleting a project updates them. PUT replaces the whole list |
| `POST /api/projects` | make a version 3 project from recordings that exist, body `{ name, clips: [<recording>, …] }` (up to 200). The name is made free of other projects and recordings; replies `{ name }` |
| `GET /api/projects/<name>` | the spec, or 404 |
| `PUT /api/projects/<name>` | write the spec and reply `{ revision, updatedAt }`; a write that changes nothing keeps `revision`. With an `X-Base-Revision` header, the write is refused (409, with what's on disk) if someone else saved since that revision. Refused (404) when there's neither a project file nor a recording by that name. Writing version 3 over a version 1 or 2 file keeps the old file as a version first |
| `PATCH /api/projects/<name>` | rename, body `{ to }`. A version 3 project's file and versions move; its clips keep their recordings. An older project (or a recording with no file) is its recording, so the recording folder moves with it, unless another project uses that recording as a clip (409). Refused (409) if `to` is taken by a project or a recording |
| `POST /api/projects/<name>/trash` | delete a project: its file and versions go to the Trash (as `edit.json` and `edit.versions/`), with every recording it uses that no other project needs (a layer's recording only when it was imported for the project, `source.clip`). The project's own recording becomes the folder in the Trash, as before; other clips go in its `clips/` folder. Nothing is deleted for good |
| `DELETE /api/projects/<name>` | delete the spec only (the editor then starts from a fresh edit) |
| `GET /api/projects/<name>/versions` | list snapshots, newest first, each with its length, number of clips and whether it was kept by itself |
| `POST /api/projects/<name>/versions` | snapshot the current spec, body `{ "label": "…" }` |
| `GET /api/projects/<name>/versions/<n>` | one snapshot |
| `GET /api/recordings/<name>/peaks` | the recording's sound as peaks for the timeline's waveform: `{ rate: 100, peaks: [0..1, …] }` (100 per second; empty when it has no sound). Worked out once with ffmpeg and cached in the system's temp folder (`demo-studio-analysis/`), keyed by file, size and time, so nothing is written into `recordings/` |
| `GET /api/recordings/<name>/silences?noise=-35&min=0.5` | the quiet stretches of its sound, `[{ start, end }]` in recording time (ffmpeg `silencedetect`; `noise` in dB, `min` in seconds; `band=voice` listens to 300 to 3400 Hz only), cached the same way. Remove pauses uses it with `band=voice` |
| `GET /api/recordings/<name>/scenes` | where its picture changes at once, `[{ t, score }]` in recording time, every frame scoring 0.1 or more, cached the same way. Split at scene changes uses it |
| `GET /api/recordings/<name>/colorstats?from=&to=` | five frames between `from` and `to` (recording time) measured for Auto colour: `[{ yavg, ylow, yhigh, satavg, uavg, vavg }]`, ffmpeg `signalstats` on 8-bit video (luma 16 to 235, chroma 128 neutral) |
| `GET /api/recordings/<name>/faces?spans=a-b,a-b&fps=3` | the faces in those stretches (recording time): `[{ t, x, y, w, h, c }]`, the box in fractions of the picture and how sure it is. `editor/server/faces.swift` (Apple's Vision), compiled with `swiftc` the first time and kept in `~/Library/Caches/demo-studio/tools`; 501 without `swiftc`. Used by `useFaceCheck.ts`, with the rule in `faces.ts` |
| `POST /api/recordings/<name>/camera` | a recorder take's `camera.mp4` as the recording `<name> camera` (made once), for its bubble layer (see Recorder takes); replies `{ name }`, or 404 when the take has no camera |
| `GET /api/recordings/<name>/header` | where a real browser's header ends in it, `{ px }` in its pixels from the top, or null. See Browser header |
| `POST /api/recordings/<name>/freeze?t=` | the frame at recording time `t` as a new still recording (see Freeze frames); replies `{ name }` |
| `POST /api/recordings/<name>/transcribe` | the words its speech says, `{ words: [{ t, end, text, at }], source }` in recording time (whisper.cpp, cached the same way); `GET` the same route for `{ state, progress }` while it runs. See Captions |
| `POST /api/export?name=<project>&width=&fps=&blur=1&srt=1&format=gif` | render the project to `outputs/` (one at a time); `fps` is 24, 25, 30, 50 or 60 (default 30; the editor's Match uses the clips' highest, at most 60); `srt=1` also writes the captions as `<name>.srt` next to it. The editor's sizes are 720p (1280), Standard (1920), Large (2560) and 4K (3840), the longest side. `format=gif` makes a looping GIF with no sound (and no `.srt`) instead: rendered at 15 fps and `width` (at most 1080; the editor offers 640, 800 and 1080), then ffmpeg's `palettegen` and `paletteuse` (Bayer dithering) in two passes (`gifArgs` in `editor/src/gif.ts`). `GET /api/export` for progress (`phase: "gif"` while the GIF is made, `srtFile` when one was written), `DELETE` to cancel |
| `POST /api/export/copy?file=` | puts a file from `outputs/` on the clipboard (`osascript`: `set the clipboard to (POSIX file …)`), to paste into Slack, Figma or Finder |
| `GET /api/recordings/<name>/motion` | how much the picture changes: `{ step: 0.1, diffs: [0..255, …] }`, the mean change between 64x36 grey copies of the frames 10 times a second (kept in memory). Speed up quiet parts uses it |
| `GET`, `PUT`, `DELETE /api/default-look` | the look new projects start with, see Default look |
| `POST /api/export/frame?name=<project>&width=&t=` | one frame of the finished video at project time `t`, drawn by the export's renderer, as `outputs/<project> frame <m-ss.s>.png`; replies `{ file }` |

## Saves from more than one place

The editor and the review agent can both change a spec. Every editor save says which revision it started from; if the file moved on, the save is refused and the editor asks whether to load the new version or keep yours. The editor also checks the file every few seconds and loads a newer revision by itself when you have no unsaved changes.

## The review agent's tool

`node scripts/review.mjs` is the only way the agent changes a spec. It reads version 1, 2 and 3 files the way the editor does:

| Command | What it does |
| --- | --- |
| `list` | every saved edit with its status, clip count and open comments |
| `show <name>` | read only: the video's length; each clip with its recording (length, size, imported, image, sound), clicks (`hidden: true` on the ones taken out), a recorder take's sound files, camera, `takeSound` settings and `shortcuts` (`hidden: true` on those taken out), its `box` if it has one, and where it plays in project time; the sounds and text styles it can use; the text overlays; the blur and spotlight boxes (a blur with its `shape`, `amount` and `feather` filled in, and its `keys`); each clip's `device` if it has one; the layers (track, time, offset, rate, layout, box, mainBox, sound, and their recording's length, size, shape and sound); the layer layouts; every recording a layer can show; the open comments, each with the clip it's on, the recording time there and its spot on that clip; the spec (version 3, every clip's edit filled in) |
| `draft <name>` | writes an editable copy to `projects/.review/<name>.json` (a large background image is replaced by `__image_kept__`) |
| `apply <name>` | checks the draft (version 3; clips only from recordings already in the project, unique ids, each clip's edit inside its own recording, `hiddenClicks` and `hiddenKeys` inside it too, `micSound` and `systemSound` like `videoSound`, a clip `box` inside the output frame, see Layers → Space (a box the draft didn't change passes); zoom pans with their own ids, `t` inside the zoom's hold and x, y 0 to 1; text and sounds inside the video's length; overlays with words, x and y inside the frame, a known preset and, if given, a known `template`, a `color` like `#ffffff`, `shadow` false, `caption` true and `lowercase` true; a clip's `cleanVoice` true or false, `color` with only the four keys each -100 to 100, `transition` kind dissolve or dip with duration 0.1 to 3 (or kind `cut` with a sound shift), `soundEarly` and `soundLate` 0 to 2, and none on the first clip, `endScreen` true or false, speed sections' `mute` true or false; `edit.music` a list of tracks with their own ids, known sounds, `start` inside the video, `end` after it and inside the video, volume 0 to 2; `fades` in and out 0 to 5; `loudness` true or false; `look.grade` a known look, `look.gradeStrength` 0 to 100, `look.grain` true or false, `look.fill` blur, bars or crop, `look.endColor` a colour; `look.cursor` with only `smoothing` (off, smooth or smoother), `size` 0.5 to 3, `hideIdle` and `press` true or false; `look.keys` with only `show` true or false and `size` 0.5 to 2; `zoom.easing` spring, smooth, snappy or linear, `zoom.follow` and each zoom's `follow` true or false, `zoom.level` 0.5 to 5 (each zoom's `level` too) and its times 0 to 30 s; `edit.audio` blocks with their own ids, a recording that exists, `start` inside the video, `end` after it, `offset` inside the recording, rate 0.1 to 16, volume 0 to 1, `muted` true or absent and `track` mic or system; a clip's `soundDetached` true or absent; a clip's `device` with kind iphone or ipad and color light or dark; `edit.boxes` with their own ids, kind blur or spotlight, start < end inside the video and x, y, w, h as fractions of the picture, and for a blur only: `shape` rect or ellipse, `amount` 1 to 100, `feather` 0 to 1, `keys` a non-empty list of `{ t, x, y, w, h }` in time order with each `t` inside the video and x, y, w, h like the box's; no `edit.blurs` (blurs go in `edit.boxes`, and a list under that name is refused so a blur is never quietly left out); layers with their own ids, a recording that exists, a time inside the video, an offset inside their recording, rate 0.1 to 16, a `box` or a known `layout`, boxes inside the output frame, `track` a whole number 0 to 50, fit, corners, shadow, opacity and sound in range, and a `follow` on one of the clips' recordings; `markers` unchanged; no comments added, removed or reworded; same `revision` as on disk). A layer with a `layout` and no `box` gets that layout's `box`, `mainBox`, fit, corners and shadow. Text, blur and spotlight boxes, sounds, music, layers and comments the draft didn't change, and markers, follow their footage if clips changed. Then it snapshots the file as it was as a version, writes the new one as version 3 with `revision + 1` and status `in_review` (`--keep-status` keeps it) |
| `status <name> <status>` | sets the status (an older file keeps its version) |
| `search-audio <music\|sound> <words>` | finds free CC0 and CC BY audio on Openverse |
| `add-audio <music\|sound> <words> <n>` | adds result `n` of that search to the sound library and prints its `library/<file>` id |

`node scripts/watch-reviews.mjs` watches for specs with status `changes_requested` and open comments, (the editor's Copy for Claude button sets that status once the comments are all in; the watcher waits 2 seconds for the save to settle), and runs `claude -p` with the `apply-comments` skill (`.claude/skills/apply-comments/SKILL.md`), allowed only to run `scripts/review.mjs` and read and edit files. `--once` checks once and exits; `--dry-run` prints the command instead of running it.

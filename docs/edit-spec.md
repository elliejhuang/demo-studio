# Edit spec

Every project's edit lives in one JSON file, `projects/<project>.json` (gitignored). It is the single source of truth the editor, the MP4 export and the review agent all read and write.

A project is an ordered list of **clips** played one after another. A clip is one recording folder in `recordings/` (a recorder take, an imported video, or an imported image), so the same recording can be a clip in more than one project. A recording that has no project file yet opens as a one-clip project named after it.

## Two clocks

- **Recording time:** seconds into one clip's `recording.mp4`. A clip's own edit is in this time.
- **Project time:** seconds into the finished video, after every clip's trim, cuts and speed changes, with the clips end to end. Everything that spans clips is in this time.

| Belongs to a clip (recording time) | Belongs to the project (project time) |
| --- | --- |
| trim, splits, cuts, speed sections, zooms and their pans (auto zoom from its clicks), click sounds, cursor and ripples, the video's own sound, the browser header (`cover`), how it fits the frame (`fit`) | text overlays, sound effects, music, comments, markers, `zoom` defaults, `look` (background, frame, shape), the export |

When clips change (trimmed, cut, sped up, reordered, removed), the editor moves text, sound effects, comments and markers so each stays on the footage it was on. Text that runs across a join keeps following only while those clips still play next to each other in the same order; otherwise it keeps its length. Something on a clip that's removed moves to where that clip was. The logic is `followFootage` in `editor/src/sequence.js`, shared by the editor and `scripts/review.mjs`.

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
                "hiddenClicks" },  // clicks taken out, see Clicks (optional)
      "fit": "blur",          // a clip of another shape than the frame: blur | bars | crop
      "useTest": false,       // use made-up test clicks when the take has none
      "cover": { … },         // fake browser header on this clip, see Browser header
      "box": { "x", "y", "w", "h" },  // where this clip sits on the frame while it plays (optional)
      "cleanVoice": true,     // noise reduction on its sound in the export (optional), see Audio
      "color": { "brightness", "contrast", "saturation", "warmth" },  // -100 to 100 each (optional), see Colour
      "transition": { "kind": "dissolve", "duration": 0.5,  // the join before this clip (optional), see Transitions
                      "soundEarly": 1, "soundLate": 0 },  // J- and L-cuts (optional)
      "endScreen": true       // a card made by Add end screen (optional), see End screen
    }
  ],
  "edit": { "overlays", "sounds", "music" },  // project time, see Audio and Overlays
  "zoom":  { … },             // auto-zoom defaults
  "look":  { … },             // background, padding, corners, shadow, aspect ratio; "grade", "gradeStrength", "grain"
                              // (optional, see Colour); "fill" (optional, see The frame); "endColor" (optional, see End screen)
  "fades": { "in": 1, "out": 1 },  // fade from and to black at the ends, seconds (optional), see Transitions
  "loudness": false,          // left out (or true): the export evens the sound out to -14 LUFS, see Audio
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
      "radius", "shadow", "opacity", "sound", "layout", "track" }
  ]
}
```

A clip saved without `edit` (just added to a project) opens untrimmed, with zooms from its clicks. Missing `fit` is the project's `look.fill` (left out: `blur`).

**Splitting and the same recording twice.** Two clips may use the same `media`. Splitting a clip in the editor (⌘B) makes two clips: the first keeps the id and the stretch before the split, the second gets a new id and the stretch after, and each keeps the cuts, speed sections and zooms that touch its own stretch (ids kept). When the second starts exactly where the first ended in the same recording, a zoom still running at the split carries on in the second clip as if nothing was split (`zoomLimit` in `sequence.js` lets the first clip's zooms run on to the end of that run of clips), so a split alone changes nothing in the export. Text, sounds, comments, markers and layers on the footage after the split follow it into the new clip (`followFootage`). A clip's `cuts` still work as before: each kept piece shows as its own tile on the timeline, and an older file with cuts looks and exports exactly as it did.

**`box`** (optional) moves and resizes the clip on the frame while it plays: fractions of the recording area, like a layer's `box`. The clip's picture is fitted whole inside the box (keeping its shape), becomes a card with the look's corner rounding and shadow, and the background shows around it. Left out, the clip fills the recording area as before. A layer's `mainBox` takes over while that layer shows (the clip glides from its own box into it and back).

**Clicks.** `hiddenClicks` (optional) lists the recording times of clicks taken out of a clip, as the take's `events.json` gives them (matched to the millisecond). A hidden click has no ripple, no click sound and no auto zoom ("Put a zoom on every click" skips it too); its cursor movement stays. Left out, every click shows.

**Pauses.** **Remove pauses** (Edit toolbar) finds the pauses inside talking in the selected clip's sound, or every clip's when none is selected (`editor/src/pauses.ts`). The server lists the quiet stretches in the voice band, 300 to 3400 Hz, quieter than -35 dB for at least 0.25 s (ffmpeg `highpass`, `lowpass` and `silencedetect`, `GET /api/recordings/<name>/silences?band=voice`). The small choice beside the button sets how many (kept on this Mac, not in the project): **Gentle** takes quiet stretches of 0.5 to 1 s, keeping 0.1 s of quiet on each side; **Tight** takes 0.4 to 3 s, keeping 0.075 s on each side (about 0.15 s left in all). Either way a pause needs at least 0.6 s of sound in the 2 s on each side, inside the clip's trim. Longer quiet stretches, the quiet at a clip's start or end, and clips with hardly any sound (under 1 s, or under 15% of the clip: silent b-roll, montages) are never touched. Each pause becomes an ordinary cut, keeping that little quiet on each side so words don't start or stop abruptly. Nothing new is saved: the result is just `cuts`, each one visible on the timeline as a wider gap, whose hover card can undo it, or narrowed like any cut. The whole action is one undo step.

**Scene changes.** **Split at scene changes** (a clip's right-click menu or settings card) splits a clip wherever the picture changes all at once, exactly like ⌘B at each place, in one undo step. The server scores every frame (`GET /api/recordings/<name>/scenes`, `[{ t, score }]` for scores of 0.1 or more, cached like the waveform): ffmpeg's scene score, worked out on a 96x54 copy of each frame with black bars left out. The editor splits at scores of 0.2 or more (Fewer: 0.3, More: 0.14), taking the biggest of changes less than 0.5 s apart and none within 0.3 s of the clip's trimmed ends (`editor/src/scenes.ts`). Nothing new is saved: the result is just more clips.

**Markers** (`markers`, optional) are the editor's bookmarks: `{ id, t, label? }` with `t` in project time. Press M to drop one at the playhead. A file without them has none. They follow their footage like comments do. Click a marker to name it (`label`, left out when empty).

**YouTube chapters.** **Copy chapters** (a marker's pop-up, or the right-click menu when there are markers) puts the markers on the clipboard as chapter lines for the video's description: `0:00 Intro`, then each marker's `label` (unnamed ones are `Chapter N`) at its project time, as `m:ss` (or `h:mm:ss`), seconds rounded down. A marker in the first second takes Intro's place. YouTube only shows chapters when the first is at 0:00, there are at least 3 and each is 10 s or longer; the pop-up lists what breaks those rules (`editor/src/chapters.ts`). Nothing is saved.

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
  "pans": [                   // optional: move sideways during the hold, at the same level
    { "id": "p1", "t": 11.0, "x": 0.7, "y": 0.57, "glide": 0.8 }
  ]
}
```

A **pan** keeps the zoom's level and glides the camera from where it was looking (the zoom's own `x`, `y`, or the pan before it) to its own `x`, `y`, arriving at `t`, then holds there until the next pan or the zoom out. `t` is inside the hold (`t` to `t + hold` of the zoom); a pan outside it is pulled to the nearest end. The glide takes `glide` seconds (left out: the zoom's `easeIn`, at least 0.3 s) with the project's zoom easing, and starts no earlier than the previous pan arrives. The zoom out starts from the last pan's point. A zoom with no pans behaves exactly as before. The preview and the export use the same camera function (`cameraAt` in `editor/src/zoom.ts`).

**The frame.** The recording area takes the first clip's shape (the Style tab's shape control still sets the outer frame). A clip of another shape is fitted inside it: `blur` puts a blurred, enlarged copy of the clip behind it, `bars` leaves black bars, `crop` fills the area and cuts off the overflow. The preview and the export draw it the same way. **`look.fill`** (optional, left out: `blur`) is the project's choice, **Other shapes** in the Style tab's Shape panel (shown when clips differ in shape): a clip without its own `fit` uses it. A clip whose `fit` is the same as the project's follows it: the editor doesn't save it, and changing the project's fill moves it too. Files from before `fill` have `fit: "blur"` on every clip, so they follow a new fill. A clip's zoom `x`, `y` are on the clip's own picture; text and comment `x`, `y` are on the frame's recording area.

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

**Every clip and layer has its own sound level.** A clip's own sound is `clips[].edit.videoSound` (`{ on, volume }`, volume 0 to 1); a layer's is its `sound` (same shape). Both are set from the item's settings on the timeline (double-click it) (Sound on / Muted and a Volume stepper in %). Nothing is muted automatically: a layer's sound plays over the clip's unless you turn one of them down.

**Clean up voice** (`clips[].cleanVoice`, optional): the export runs that clip's sound through a gentle noise reduction (`highpass=f=80,afftdn=nr=18:nf=-50`), taking out hiss, hum and rumble. The preview plays the sound as recorded.

**Loudness** (`loudness`, left out means on): the export evens the whole mix out to YouTube's level, -14 LUFS integrated with peaks kept under -1 dB. The mix is measured (EBU R128, ffmpeg `ebur128`), turned up or down by the difference through a limiter, measured again and nudged by what the limiter took off, so it lands within a few tenths of -14. `false` keeps the mix exactly as before (the same audio, sample for sample, as an export from before this setting existed). The editor shows it as **Even out loudness** in the Export MP4 panel. A (nearly) silent mix is left alone.

Click sounds are placed in each clip's recording time, so they move with its cuts and speed changes; a click inside a cut or outside the trim doesn't play. Sound effects and music run in project time (sound effects follow their footage when clips change, see Two clocks). Each clip's own sound plays its kept stretches at their speeds, starting where the clip starts. The export renders one frame per 1/fps of project time, so the MP4 is as long as the plan and every sound lands on its frame. The editor turns all of this into one plan (`audioPlan` in `editor/src/audio.ts`) that both the preview and the export use. The export renders the video first, then mixes the plan under it with ffmpeg, padding with silence to the video's length. When a library track's license asks for a credit, the export writes `outputs/<name>-credits.txt` next to the MP4.

Library routes: `GET /api/audio` (the list), `GET`/`DELETE /api/audio/file/<file>`, `POST /api/audio/upload?name=&kind=music|sound` (raw file body), `POST /api/audio/fetch` (`{ url, title, kind, license?, creator?, credit?, sourceUrl? }`, https only), and `GET /api/audio/search?q=&kind=` (free CC0 and CC BY audio from Openverse).

## Transitions

**`clips[].transition`** (optional, not on the first clip) is how the join before that clip looks: `{ kind: "dissolve" | "dip", duration }`, duration in seconds (0.1 to 3; the editor offers 0.2 to 2, 0.5 by default). Left out, it's a straight cut. The transition is centred on the join and never longer than either clip allows (half of each): for half its length the clip before holds its last frame, for the other half the clip after holds its first, so it never eats into the footage you kept.

- **dissolve**: the clip after fades in over the clip before. Its sound crossfades too: where the recordings have footage past the trim, each clip's sound runs on into the join and they cross over the whole transition; otherwise each fades out and in over its half.
- **dip**: the picture fades to black and back up, with the sound fading out and in with it.

**Sound across a join: J- and L-cuts.** A transition may also shift the sound: `soundEarly` (seconds, 0 to 2, **Sound starts early**: a J-cut) and `soundLate` (0 to 2, **Sound runs on**: an L-cut), set with steppers (0.25 s steps) on the join's pop-up. For a straight cut with a shift the transition is `{ kind: "cut", duration: 0, soundEarly, soundLate }`; a cut with neither is left out. With `soundEarly`, the clip after's sound starts that long before the picture cuts, from its recording just before its trim (as much as there is, and never longer than the clip before), under the end of the clip before, whose sound is lowered to 25% under it (0.15 s ramps). With `soundLate`, the clip before's sound runs on that long past the cut, from its recording just after its trim (as much as there is, never longer than the clip after), with the clip after's sound lowered to 25% under it. The extra stretch fades in (or out) over 0.1 s at its far end. Shifted joins use these instead of a dissolve's or dip's own sound blend (the picture transition still shows). `audioPlan` in `audio.ts` works it out; the export mixes it (the lowering is an ffmpeg `volume` expression on that clip's sound), and the preview plays the extra stretch from a second audio element on the project clock (`OverhangPlayer`).

**`fades`** (optional): `{ in, out }`, seconds (0 to 5; the editor's switches use 1 s). The video fades up from black at the start and down to black at the end, sound with it. Left out or 0: no fade.

Dips and fades are a black layer over everything (text and layers included); a dissolve's clip-before still is drawn under the playing clip. Both are part of the editor's picture, so the preview and the export show them the same way. Click the small marker on a join between clips on the timeline to choose. (A wider gap *inside* a clip is a cut, e.g. a pause taken out; hovering it shows how long it was, with **Undo cut**.)

## Colour

**`clips[].color`** (optional): `{ brightness, contrast, saturation, warmth }`, whole numbers -100 to 100, 0 or left out meaning unchanged. Set from the **Colour** disclosure in the clip's settings. Brightness, contrast and saturation are CSS filters (±100 is ×0.5 to ×1.5 for brightness and contrast, ×0 to ×2 for saturation); warmth is an SVG colour matrix that lifts red and lowers blue (or the reverse).

**`look.grade`** (optional): a look over every clip and layer: `none` (default) | `warm` | `film` (soft film) | `clean` | `cool` | `bw` (black and white). Chosen in the Style tab under **Colour and fades**. It applies after the clip's own colour. The background and text aren't graded. **`look.gradeStrength`** (optional, 0 to 100, left out: 100) scales the look: each of its brightness, contrast, saturation and warmth values by that share, and black and white as `grayscale` of that amount; 100 is exactly the look as before.

**`look.grain`** (optional, `true`): subtle film grain over the picture (clips and layers, not the background or text): a 480×270 grey noise texture blended with `overlay` at 14% that changes 24 times a second. Each grain frame comes from its frame number, `floor(T × 24)`, through a seeded random sequence (`editor/src/grain.ts`), so the export, which renders the same project times, shows exactly the grain the preview did.

**Style presets.** The top of the Style tab has **None**, **Week in my life** and **Cozy**. A preset only sets existing controls, in one undo step, and everything stays editable after; a preset shows as picked while everything it set still holds. Nothing new is saved (`editor/src/presets.ts`).

| Preset | Sets |
| --- | --- |
| None | no look, no grain, `fill` blur |
| Week in my life | `grade` warm at 40%, no grain, `fill` bars, Remove pauses on Tight, every music track at 0.3 (Quiet) with 2 s fades, `endColor` `#f4c9cf` |
| Cozy | `grade` film at 60%, grain, `fill` blur, a 0.5 s dissolve on every join (sound shifts kept), captions lowercase (overlays with `caption: true` get `lowercase: true`, when captions exist) |

**Time-lapse.** A speed section's pop-up has a **Time-lapse** chip: `rate` 8 and **`mute: true`** on the section (`clips[].edit.speeds[]`), which silences the clip's own sound for that section (0.05 s ramps; a **Sound** switch turns it back on). The speed changes straight to 8× and back: there are no eased speed ramps, because the preview plays footage at one rate per section and every timing function (`keptRuns`, `outputTime`) assumes that.

Like transitions, these are drawn by the editor's page, so the export carries them exactly.

## End screen

**Add end screen** (the Text menu, and the right-click menu, which also has **Add end screen on last frame**) puts a 15-second still card after the last clip, for YouTube's end-screen elements: a PNG of the frame's recording-area shape in `look.endColor` (optional, left out: soft pink `#f4c9cf`), or the last clip's last frame blurred and a little dimmed. It's imported like any image (`POST /api/recordings/import?…&clip=1&seconds=15`) and added as an ordinary clip with **`endScreen: true`**, with a "Thanks for watching" big title over its top (an ordinary text overlay, so it can be changed or deleted). While it plays, the editor draws faint guides where YouTube's end-screen elements usually go (two video tiles side by side across the middle and a subscribe circle under them); they're never in the export. `endScreen` only turns the guides on.

## Overlays

`edit.overlays[]` is the text on the video, in project time, so a text block can run across clips. Files from before overlays existed have no `overlays` and load with none.

```jsonc
{
  "id": "k3f9x2ab",
  "start": 12.2, "end": 14.7,  // project time, seconds
  "text": "Upload your photo",  // \n starts a new line
  "x": 0.5, "y": 0.88,          // 0 to 1 across and down the recording area (below 0 or past 1: out in the frame's padding)
  "size": 3,                    // text height, % of the recording area's width
  "weight": "bold",             // regular | bold
  "preset": "dark",             // plain (white, soft shadow) | dark (dark label) | light (light label)
  "align": "center",            // left | center | right
  "fadeIn": 0.3, "fadeOut": 0.3, // seconds of finished video
  "template": "lower-third",    // which ready-made title it came from (optional)
  "color": "#ff8a3d",           // the text's colour, #rrggbb (optional; left out: the preset's, white or near-black)
  "shadow": false               // false: no soft shadow under the text or around its label (optional; left out: a shadow)
}
```

**Ready-made titles.** The **Text** button opens a small menu: plain **Text** (what T adds), **Big title** (large, centred, plain white with a soft shadow, 3 s), **Name and place** (`lower-third`: a dark label low on the left, the first line as a name and the lines after it smaller, for a place or role, 4 s) and **Small note** (small, light label in the top-right corner, 3 s). Each is an ordinary overlay with its style filled in; `template` only records where it came from, and for `lower-third` it also draws the lines after the first one at about two thirds size.

Only `id`, `start`, `end`, `text`, `x` and `y` are required; anything else left out gets the default shown above.

- **Where it sits.** `y` is the middle of the text. `x` is its left edge, middle or right edge, by `align`, so left-aligned text grows to the right of `x`. Because `x`, `y` and `size` are measured against the recording area, an overlay stays in the same place on the recording when you change the shape, padding or export size. Text isn't held inside the recording area: it can go anywhere in the frame, padding included, so `x` and `y` run from the frame's left and top edges (below 0 when there's padding) to its right and bottom edges (past 1), the same range `show` gives for boxes. Dragging it on the video keeps a little of it inside the frame.
- **Zoom.** Overlays are pinned to the frame: a zoom moves and enlarges the recording under the text, but the text keeps its place and size. The preview and the export draw them the same way.
- **When it shows.** `start` and `end` are project time: the text is on screen for exactly that stretch of the finished video, fading in and out over `fadeIn` and `fadeOut` seconds.

## Browser header

`clips[].cover` draws a fake Chrome window header over the top of that clip:

```jsonc
"cover": {
  "enabled": true,
  "height": 13,               // % of the recording's height it covers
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

Without `avatar` (every file saved before it existed), or with fields left out, the header shows the light blue dot (`dot`, `#8ab4f8`), the avatar older files always had. (The small coloured favicon dot next to the tab title is gone from every header.) An `image` avatar with no image falls back to the dot.

## Imported videos

`POST /api/recordings/import?name=<file name>` takes a video file as the raw request body (mp4, mov, m4v, webm, mkv or avi) and makes it a recording: `recordings/<name>/recording.mp4` plus an `events.json` with `source.kind` `import`, an empty `events` list and `video.hasAudio` saying whether it has sound. H.264 4:2:0 mp4/mov files are copied as they are; anything else, and rotated phone video, is converted to H.264. Sound becomes AAC. It replies `{ name }`, choosing a free name from the file name.

The same route takes images (png, jpg, jpeg, heic, heif, webp, tif, tiff, bmp). Each becomes a 10-second (or `&seconds=` 1 to 60), 30 fps still clip, scaled to fit 3840 px; `source.kind` is `image`. HEIC is converted with macOS `sips` first.

With `&clip=1` the recording is marked as a clip (`source.clip: true` in its events.json): it doesn't show in the sidebar as a project of its own, even after it's taken out of every project. The editor sets this for files dropped on the timeline (as clips or layers) and for several files imported at once.

With no cursor or clicks, an imported video gets no auto zooms, cursor, click ripples or click sounds. Everything else works.

- `clips[].edit.videoSound`: `{ on, volume }`, volume 0 to 1 (default on, 1). The video's own sound. The preview plays it from the video element; the export cuts, speeds up or slows down the same stretches the picture plays (`atempo`) and mixes it under music and sounds.

## Versions

`projects/<project>.versions/v<N>.json` holds named snapshots: `{ n, label, createdAt, spec }`, where `spec` is the full file above at that moment. Snapshots are taken on request ("Save version") and by the review agent before it applies changes; ordinary saves just bump `revision`. Restoring a version writes its spec back as the current edit but keeps the current review status.

## API (dev server)

| Route | What it does |
| --- | --- |
| `GET /api/projects` | the sidebar: `[{ name, clips, created }]`, every project file plus each recording with no file that isn't a clip in another project or marked as a clip, newest first. `created` (ms) is when the project's earliest clip recording was made (its folder's creation time, which saves and renames leave alone), so the order doesn't change while you edit |
| `POST /api/projects` | make a version 3 project from recordings that exist, body `{ name, clips: [<recording>, …] }` (up to 200). The name is made free of other projects and recordings; replies `{ name }` |
| `GET /api/projects/<name>` | the spec, or 404 |
| `PUT /api/projects/<name>` | write the spec and reply `{ revision, updatedAt }`; a write that changes nothing keeps `revision`. With an `X-Base-Revision` header, the write is refused (409, with what's on disk) if someone else saved since that revision. Refused (404) when there's neither a project file nor a recording by that name. Writing version 3 over a version 1 or 2 file keeps the old file as a version first |
| `PATCH /api/projects/<name>` | rename, body `{ to }`. A version 3 project's file and versions move; its clips keep their recordings. An older project (or a recording with no file) is its recording, so the recording folder moves with it, unless another project uses that recording as a clip (409). Refused (409) if `to` is taken by a project or a recording |
| `POST /api/projects/<name>/trash` | delete a project: its file and versions go to the Trash (as `edit.json` and `edit.versions/`), with every recording it uses that no other project needs (a layer's recording only when it was imported for the project, `source.clip`). The project's own recording becomes the folder in the Trash, as before; other clips go in its `clips/` folder. Nothing is deleted for good |
| `DELETE /api/projects/<name>` | delete the spec only (the editor then starts from a fresh edit) |
| `GET /api/projects/<name>/versions` | list snapshots, newest first |
| `POST /api/projects/<name>/versions` | snapshot the current spec, body `{ "label": "…" }` |
| `GET /api/projects/<name>/versions/<n>` | one snapshot |
| `GET /api/recordings/<name>/peaks` | the recording's sound as peaks for the timeline's waveform: `{ rate: 100, peaks: [0..1, …] }` (100 per second; empty when it has no sound). Worked out once with ffmpeg and cached in the system's temp folder (`demo-studio-analysis/`), keyed by file, size and time, so nothing is written into `recordings/` |
| `GET /api/recordings/<name>/silences?noise=-35&min=0.5` | the quiet stretches of its sound, `[{ start, end }]` in recording time (ffmpeg `silencedetect`; `noise` in dB, `min` in seconds; `band=voice` listens to 300 to 3400 Hz only), cached the same way. Remove pauses uses it with `band=voice` |
| `GET /api/recordings/<name>/scenes` | where its picture changes at once, `[{ t, score }]` in recording time, every frame scoring 0.1 or more, cached the same way. Split at scene changes uses it |
| `POST /api/export?name=<project>&width=&fps=` | render the project to `outputs/` (one at a time); `GET /api/export` for progress, `DELETE` to cancel |

## Saves from more than one place

The editor and the review agent can both change a spec. Every editor save says which revision it started from; if the file moved on, the save is refused and the editor asks whether to load the new version or keep yours. The editor also checks the file every few seconds and loads a newer revision by itself when you have no unsaved changes.

## The review agent's tool

`node scripts/review.mjs` is the only way the agent changes a spec. It reads version 1, 2 and 3 files the way the editor does:

| Command | What it does |
| --- | --- |
| `list` | every saved edit with its status, clip count and open comments |
| `show <name>` | read only: the video's length; each clip with its recording (length, size, imported, image, sound), clicks (`hidden: true` on the ones taken out), its `box` if it has one, and where it plays in project time; the sounds and text styles it can use; the text overlays; the layers (track, time, offset, rate, layout, box, mainBox, sound, and their recording's length, size, shape and sound); the layer layouts; every recording a layer can show; the open comments, each with the clip it's on, the recording time there and its spot on that clip; the spec (version 3, every clip's edit filled in) |
| `draft <name>` | writes an editable copy to `projects/.review/<name>.json` (a large background image is replaced by `__image_kept__`) |
| `apply <name>` | checks the draft (version 3; clips only from recordings already in the project, unique ids, each clip's edit inside its own recording, `hiddenClicks` inside it too, a clip `box` inside the output frame, see Layers → Space (a box the draft didn't change passes); zoom pans with their own ids, `t` inside the zoom's hold and x, y 0 to 1; text and sounds inside the video's length; overlays with words, x and y inside the frame, a known preset and, if given, a known `template`, a `color` like `#ffffff` and `shadow` false; a clip's `cleanVoice` true or false, `color` with only the four keys each -100 to 100, `transition` kind dissolve or dip with duration 0.1 to 3 (or kind `cut` with a sound shift), `soundEarly` and `soundLate` 0 to 2, and none on the first clip, `endScreen` true or false, speed sections' `mute` true or false; `edit.music` a list of tracks with their own ids, known sounds, `start` inside the video, `end` after it and inside the video, volume 0 to 2; `fades` in and out 0 to 5; `loudness` true or false; `look.grade` a known look, `look.gradeStrength` 0 to 100, `look.grain` true or false, `look.fill` blur, bars or crop, `look.endColor` a colour; layers with their own ids, a recording that exists, a time inside the video, an offset inside their recording, rate 0.1 to 16, a `box` or a known `layout`, boxes inside the output frame, `track` a whole number 0 to 50, fit, corners, shadow, opacity and sound in range; `markers` unchanged; no comments added, removed or reworded; same `revision` as on disk). A layer with a `layout` and no `box` gets that layout's `box`, `mainBox`, fit, corners and shadow. Text, sounds, music, layers and comments the draft didn't change, and markers, follow their footage if clips changed. Then it snapshots the file as it was as a version, writes the new one as version 3 with `revision + 1` and status `in_review` (`--keep-status` keeps it) |
| `status <name> <status>` | sets the status (an older file keeps its version) |
| `search-audio <music\|sound> <words>` | finds free CC0 and CC BY audio on Openverse |
| `add-audio <music\|sound> <words> <n>` | adds result `n` of that search to the sound library and prints its `library/<file>` id |

`node scripts/watch-reviews.mjs` watches for specs with status `changes_requested` and open comments, (the editor's Send to agent button sets that status once the comments are all in; the watcher waits 2 seconds for the save to settle), and runs `claude -p` with the `apply-comments` skill (`.claude/skills/apply-comments/SKILL.md`), allowed only to run `scripts/review.mjs` and read and edit files. `--once` checks once and exits; `--dry-run` prints the command instead of running it.

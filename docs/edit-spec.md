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
                "hiddenClicks" },  // clicks taken out, see Clicks (optional)
      "fit": "blur",          // a clip of another shape than the frame: blur | bars | crop
      "useTest": false,       // use made-up test clicks when the take has none
      "cover": { … },         // fake browser header on this clip, see Browser header
      "device": { "kind": "iphone", "color": "dark" },  // drawn inside an iPhone or iPad (optional), see Device frames
      "box": { "x", "y", "w", "h" },  // where this clip sits on the frame while it plays (optional)
      "cleanVoice": true,     // noise reduction on its sound in the export (optional), see Audio
      "color": { "brightness", "contrast", "saturation", "warmth" },  // -100 to 100 each (optional), see Colour
      "transition": { "kind": "dissolve", "duration": 0.5 }  // the join before this clip (optional), see Transitions
    }
  ],
  "edit": { "overlays", "sounds", "music", "boxes" },  // project time, see Audio, Overlays, and Blur and spotlight boxes
  "zoom":  { … },             // auto-zoom defaults, see Zooms and pans
  "look":  { … },             // background, padding, corners, shadow, aspect ratio; "grade": a colour look (optional), see Colour; "cursor" (optional), see Cursor
  "fades": { "in": 1, "out": 1 },  // fade from and to black at the ends, seconds (optional), see Transitions
  "loudness": false,          // left out (or true): the export evens the sound out to -14 LUFS, see Audio
  "markers": [                // places to come back to, dropped with M (optional)
    { "id", "t" }             // t: project time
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

A clip saved without `edit` (just added to a project) opens untrimmed, with zooms from its clicks. Missing `fit` is `blur`.

**Splitting and the same recording twice.** Two clips may use the same `media`. Splitting a clip in the editor (⌘B) makes two clips: the first keeps the id and the stretch before the split, the second gets a new id and the stretch after, and each keeps the cuts, speed sections and zooms that touch its own stretch (ids kept). When the second starts exactly where the first ended in the same recording, a zoom still running at the split carries on in the second clip as if nothing was split (`zoomLimit` in `sequence.js` lets the first clip's zooms run on to the end of that run of clips), so a split alone changes nothing in the export. Text, sounds, comments, markers and layers on the footage after the split follow it into the new clip (`followFootage`). A clip's `cuts` still work as before: each kept piece shows as its own tile on the timeline, and an older file with cuts looks and exports exactly as it did.

**`box`** (optional) moves and resizes the clip on the frame while it plays: fractions of the recording area, like a layer's `box`. The clip's picture is fitted whole inside the box (keeping its shape), becomes a card with the look's corner rounding and shadow, and the background shows around it. Left out, the clip fills the recording area as before. A layer's `mainBox` takes over while that layer shows (the clip glides from its own box into it and back).

**Clicks.** `hiddenClicks` (optional) lists the recording times of clicks taken out of a clip, as the take's `events.json` gives them (matched to the millisecond). A hidden click has no ripple, no click sound and no auto zoom ("Put a zoom on every click" skips it too); its cursor movement stays. Left out, every click shows.

**Pauses.** **Remove pauses** (Edit toolbar) finds the short pauses inside talking in the selected clip's sound, or every clip's when none is selected (`editor/src/pauses.ts`). The server lists the quiet stretches in the voice band, 300 to 3400 Hz, quieter than -35 dB for at least 0.25 s (ffmpeg `highpass`, `lowpass` and `silencedetect`, `GET /api/recordings/<name>/silences?band=voice`). A pause is one of those lasting 0.5 to 1 s, with at least 0.6 s of sound in the 2 s on each side, inside the clip's trim. Longer quiet stretches, the quiet at a clip's start or end, and clips with hardly any sound (under 1 s, or under 15% of the clip) are never touched. Each pause becomes an ordinary cut, keeping 0.1 s of quiet on each side so words don't start or stop abruptly. Nothing new is saved: the result is just `cuts`, each one visible on the timeline as a wider gap, whose hover card can undo it, or narrowed like any cut. The whole action is one undo step.

**Quiet parts.** **Speed up quiet parts** (Edit toolbar, and the right-click menu) plays the selected clips' quiet stretches, or every clip's when none is selected, at 4×, in one undo step, and says "Sped up N parts (saved X s)". A stretch is quiet when for over 2 s nothing happens: no click or scroll within 0.4 s (0.3 s for a scroll), the cursor moving less than 1.2% of the picture's width in any half second, the picture changing little (`GET /api/recordings/<name>/motion`: the mean change between 64x36 grey copies of the frames 10 times a second, 0 to 255, at most 1.2; typing is about 0.1), no scene change of 0.2 or more within 0.5 s (the scenes route), and no talking within 0.3 s (anything that isn't a quiet stretch on the voice-band silences route; a clip with sound that can't be read counts as all talking). Stretches already cut or sped up are left alone. 0.15 s at each end of a stretch stays at normal speed. The logic is `quietParts` in `editor/src/quiet.ts`. Nothing new is saved: the result is ordinary speed sections (`rate: 4`).

**Scene changes.** **Split at scene changes** (a clip's right-click menu or settings card) splits a clip wherever the picture changes all at once, exactly like ⌘B at each place, in one undo step. The server scores every frame (`GET /api/recordings/<name>/scenes`, `[{ t, score }]` for scores of 0.1 or more, cached like the waveform): ffmpeg's scene score, worked out on a 96x54 copy of each frame with black bars left out. The editor splits at scores of 0.2 or more (Fewer: 0.3, More: 0.14), taking the biggest of changes less than 0.5 s apart and none within 0.3 s of the clip's trimmed ends (`editor/src/scenes.ts`). Nothing new is saved: the result is just more clips.

**Markers** (`markers`, optional) are the editor's bookmarks: `{ id, t }` with `t` in project time. Press M to drop one at the playhead. A file without them has none. They follow their footage like comments do.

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

A **pan** keeps the zoom's level and glides the camera from where it was looking (the zoom's own `x`, `y`, or the pan before it) to its own `x`, `y`, arriving at `t`, then holds there until the next pan or the zoom out. `t` is inside the hold (`t` to `t + hold` of the zoom); a pan outside it is pulled to the nearest end. The glide takes `glide` seconds (left out: the zoom's `easeIn`, at least 0.3 s) with the project's zoom easing, and starts no earlier than the previous pan arrives. The zoom out starts from the last pan's point. A zoom with no pans behaves exactly as before. The preview and the export use the same camera function (`cameraAt` in `editor/src/zoom.ts`).

**Defaults** (`zoom`, project-wide): `{ enabled, level, easeIn, hold, easeOut, easing, follow }`. `easing` is how zooms and pans move: `spring` (shown as **Smooth**: a critically damped spring, starting gently, moving most of the way early and settling without overshoot, still fully in at `t`), `smooth` (shown as **Classic**: the older cubic ease in and out), `snappy` or `linear`. `follow` (true or false) is whether zooms follow the cursor unless a zoom says otherwise. A new project (no `zoom` saved) starts with `spring` and `follow: true`; a saved `zoom` that leaves them out means `smooth` and `false`, so older projects move exactly as before.

**Follow cursor.** While a zoom with `follow` is held, the camera keeps the cursor inside the middle 60% of the view: when the cursor leaves that zone, the camera glides after it on a critically damped spring until the cursor is back at the zone's edge, never letting it closer than 5% to the view's edge, and never showing past the frame. It moves along with the zoom's pans, and the zoom out starts from wherever following left it. The camera is stepped on a fixed 1/120 s grid from the start of the hold (`followFocus` in `editor/src/spring.ts`), so any moment, asked in any order, gives the same picture in the preview and the export. A clip with no cursor, or a cursor off the picture, holds still.

**The frame.** The recording area takes the first clip's shape (the Style tab's shape control still sets the outer frame). A clip of another shape is fitted inside it: `blur` puts a blurred, enlarged copy of the clip behind it, `bars` leaves black bars, `crop` fills the area and cuts off the overflow. The preview and the export draw it the same way. A clip's zoom `x`, `y` are on the clip's own picture; text and comment `x`, `y` are on the frame's recording area.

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
- `music`: `null`, or `{ sound, volume, fadeIn, fadeOut, offset }`. One track under the whole finished video. It loops if it's shorter, fades in from the start and out at the end (seconds), and starts `offset` seconds into the file.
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

**`fades`** (optional): `{ in, out }`, seconds (0 to 5; the editor's switches use 1 s). The video fades up from black at the start and down to black at the end, sound with it. Left out or 0: no fade.

Dips and fades are a black layer over everything (text and layers included); a dissolve's clip-before still is drawn under the playing clip. Both are part of the editor's picture, so the preview and the export show them the same way. Click the small marker on a join between clips on the timeline to choose. (A wider gap *inside* a clip is a cut, e.g. a pause taken out; hovering it shows how long it was, with **Undo cut**.)

## Colour

**`clips[].color`** (optional): `{ brightness, contrast, saturation, warmth }`, whole numbers -100 to 100, 0 or left out meaning unchanged. Set from the **Colour** disclosure in the clip's settings. Brightness, contrast and saturation are CSS filters (±100 is ×0.5 to ×1.5 for brightness and contrast, ×0 to ×2 for saturation); warmth is an SVG colour matrix that lifts red and lowers blue (or the reverse).

**`look.grade`** (optional): a look over every clip and layer: `none` (default) | `warm` | `film` (soft film) | `clean` | `cool` | `bw` (black and white). Chosen in the Style tab under **Colour and fades**. It applies after the clip's own colour. The background and text aren't graded.

Like transitions, these are drawn by the editor's page, so the export carries them exactly.

**Auto** (in the clip's Colour section, for imported video and photos) just fills in `color`: the server measures five frames across the clip's trim (`GET /api/recordings/<name>/colorstats`, ffmpeg `signalstats`), and `autoColor` in `editor/src/vlog.ts` turns that into gentle values, multiples of 5 within ±30, changing only what is clearly off (mean luma outside 0.35 to 0.65, a squashed or very wide spread of levels, washed-out colour, or a colour cast). Nothing new is saved.

## Freeze frames

**Freeze frame** (⌥F) adds nothing new to the format: the server grabs the frame (`POST /api/recordings/<name>/freeze?t=<recording time>`) as a 10-second still recording of its own (`source.kind: "image"`, `title: "Freeze frame"`, `clip: true`, named `<recording> frame`), and the editor puts it in as an ordinary clip trimmed to 2 s, right after the playhead (splitting the clip there), with the clip's `fit`, `cover`, `box` and `color`.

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
  "w": 0.24, "h": 0.09
}
```

- **Pinned to the recording, not the frame.** The box is drawn inside the playing clip's picture, in the layer the zoom camera moves, so a zoom enlarges and moves it exactly as it does the pixels under it: a blurred email stays covered however far in the camera goes, and while it pans. Whichever clip is playing, the box is on that clip's picture. `maskToArea` in `editor/src/masks.ts` gives where it lands on the recording area through the clip's place, the camera and a moved main sequence (for the handles over the video), and `areaToMask` turns a dragged box back.
- **Blur** is the picture under the box blurred by 1.3% of the area's width (`backdrop-filter`), fully on for its whole stretch (never half on). **Spotlight** dims the picture outside the box to 45% (black at 0.55) with round corners, fading in and out over 0.3 s.
- Added from the right-click menu on the video (**Blur area**, **Spotlight**) at the playhead, around the spot clicked, for 3 s. They show in the Text lane (striped), where they move and stretch like text; on the video they move and resize like layers. Delete removes the selected one.
- They follow their footage when clips change, like text (`followFootage`). The preview and the export draw them the same way.

## Default look

**Save as default** (top of the Style tab) writes `projects/.default-look.json`:

```jsonc
{
  "look": { … },                        // the whole look: background, shape, padding, corners, shadow, colour look, cursor
  "cover": { "theme", "height", "avatar" }, // the browser header's style (whether it's on is still worked out per recording)
  "device": { "kind", "color" } | null  // the device frame of the clip it was saved from
}
```

A project with no saved `look` (a fresh recording, an import, a project made from several files) opens with it: the look over the built-in one, fields it leaves out getting a new project's values (`newProjectLook` in `editor/src/defaultLook.ts`); each of its clips without a saved `cover` gets the header style, and the device when it suits the recording: never on a browser recording, and an iPhone only on a tall one (`newClipFrame`). Projects already saved never change. **Reset default** deletes the file. Routes: `GET`, `PUT` and `DELETE /api/default-look`. The sidebar and `review.mjs list` skip files starting with a dot.

## Imported videos

`POST /api/recordings/import?name=<file name>` takes a video file as the raw request body (mp4, mov, m4v, webm, mkv or avi) and makes it a recording: `recordings/<name>/recording.mp4` plus an `events.json` with `source.kind` `import`, an empty `events` list and `video.hasAudio` saying whether it has sound. H.264 4:2:0 mp4/mov files are copied as they are; anything else, and rotated phone video, is converted to H.264. Sound becomes AAC. It replies `{ name }`, choosing a free name from the file name.

The same route takes images (png, jpg, jpeg, heic, heif, webp, tif, tiff, bmp). Each becomes a 10-second, 30 fps still clip, scaled to fit 3840 px; `source.kind` is `image`. HEIC is converted with macOS `sips` first.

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
| `GET /api/recordings/<name>/colorstats?from=&to=` | five frames between `from` and `to` (recording time) measured for Auto colour: `[{ yavg, ylow, yhigh, satavg, uavg, vavg }]`, ffmpeg `signalstats` on 8-bit video (luma 16 to 235, chroma 128 neutral) |
| `POST /api/recordings/<name>/freeze?t=` | the frame at recording time `t` as a new still recording (see Freeze frames); replies `{ name }` |
| `POST /api/export?name=<project>&width=&fps=&blur=1&format=gif` | render the project to `outputs/` (one at a time); `fps` is 24, 25, 30, 50 or 60 (default 30; the editor's Match uses the clips' highest, at most 60). The editor's sizes are 720p (1280), Standard (1920), Large (2560) and 4K (3840), the longest side. `format=gif` makes a looping GIF with no sound instead: rendered at 15 fps and `width` (at most 1080; the editor offers 640, 800 and 1080), then ffmpeg's `palettegen` and `paletteuse` (Bayer dithering) in two passes (`gifArgs` in `editor/src/gif.ts`). `GET /api/export` for progress (`phase: "gif"` while the GIF is made), `DELETE` to cancel |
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
| `show <name>` | read only: the video's length; each clip with its recording (length, size, imported, image, sound), clicks (`hidden: true` on the ones taken out), its `box` if it has one, and where it plays in project time; the sounds and text styles it can use; the text overlays; the blur and spotlight boxes; each clip's `device` if it has one; the layers (track, time, offset, rate, layout, box, mainBox, sound, and their recording's length, size, shape and sound); the layer layouts; every recording a layer can show; the open comments, each with the clip it's on, the recording time there and its spot on that clip; the spec (version 3, every clip's edit filled in) |
| `draft <name>` | writes an editable copy to `projects/.review/<name>.json` (a large background image is replaced by `__image_kept__`) |
| `apply <name>` | checks the draft (version 3; clips only from recordings already in the project, unique ids, each clip's edit inside its own recording, `hiddenClicks` inside it too, a clip `box` inside the output frame, see Layers → Space (a box the draft didn't change passes); zoom pans with their own ids, `t` inside the zoom's hold and x, y 0 to 1; text and sounds inside the video's length; overlays with words, x and y inside the frame, a known preset and, if given, a known `template`, a `color` like `#ffffff` and `shadow` false; a clip's `cleanVoice` true or false, `color` with only the four keys each -100 to 100, `transition` kind dissolve or dip with duration 0.1 to 3 and none on the first clip; `fades` in and out 0 to 5; `loudness` true or false; `look.grade` a known look; `look.cursor` with only `smoothing` (off, smooth or smoother), `size` 0.5 to 3, `hideIdle` and `press` true or false; `zoom.easing` spring, smooth, snappy or linear, `zoom.follow` and each zoom's `follow` true or false, `zoom.level` 1 to 5 and its times 0 to 30 s; a clip's `device` with kind iphone or ipad and color light or dark; `edit.boxes` with their own ids, kind blur or spotlight, start < end inside the video and x, y, w, h as fractions of the picture; layers with their own ids, a recording that exists, a time inside the video, an offset inside their recording, rate 0.1 to 16, a `box` or a known `layout`, boxes inside the output frame, `track` a whole number 0 to 50, fit, corners, shadow, opacity and sound in range; `markers` unchanged; no comments added, removed or reworded; same `revision` as on disk). A layer with a `layout` and no `box` gets that layout's `box`, `mainBox`, fit, corners and shadow. Text, sounds, layers and comments the draft didn't change, and markers, follow their footage if clips changed. Then it snapshots the file as it was as a version, writes the new one as version 3 with `revision + 1` and status `in_review` (`--keep-status` keeps it) |
| `status <name> <status>` | sets the status (an older file keeps its version) |
| `search-audio <music\|sound> <words>` | finds free CC0 and CC BY audio on Openverse |
| `add-audio <music\|sound> <words> <n>` | adds result `n` of that search to the sound library and prints its `library/<file>` id |

`node scripts/watch-reviews.mjs` watches for specs with status `changes_requested` and open comments, (the editor's Send to agent button sets that status once the comments are all in; the watcher waits 2 seconds for the save to settle), and runs `claude -p` with the `apply-comments` skill (`.claude/skills/apply-comments/SKILL.md`), allowed only to run `scripts/review.mjs` and read and edit files. `--once` checks once and exits; `--dry-run` prints the command instead of running it.

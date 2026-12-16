---
name: apply-comments
description: Apply the open review comments on a Demo Studio video by editing its JSON edit spec. Use when asked to apply comments, address review notes, or process a video whose status is "Changes requested". Takes a project name; with none, handles every video marked Changes requested.
---

# Apply review comments

Demo Studio stores each video's edit in `projects/<name>.json` (format: `docs/edit-spec.md`). A video is a project: one or more clips (recordings) played one after another. People pin comments to a moment and a spot in the video; when they're done commenting they press **Send to agent**, which sets the status to **Changes requested**. Your job: make the change each open comment asks for, answer every comment, and hand the video back for review.

Only ever change the edit through `node scripts/review.mjs`. Never edit `projects/<name>.json` directly, and never touch `recordings/`.

## Steps

1. **Pick the videos.** If you were given a name, use it. Otherwise run `node scripts/review.mjs list` and take every video whose status is `changes_requested` and has open comments.
2. **Read the context:** `node scripts/review.mjs show "<name>"`. It prints the video's `length`, every clip (its recording's length and size, its clicks `t`, `x`, `y` in that recording's time, with `hidden: true` on clicks taken out, its `box` if it has one, and `plays`: where it sits in the video), the sounds the edit can use (`sounds`), the text overlays (`textOverlays`) and the looks they can have (`textStyles`), the layers (`layers`), the layer layouts (`layouts`), the finishing settings (`finish`: fades, loudness, the colour look and the choices for each) and every recording a layer can show (`recordings`), the open comments, and the current spec. Each open comment also says which `clip` it's on, the `recordingTime` there and its `spotOnClip` (`x`, `y` on that clip's picture, or null if it's outside it).
3. **Make a draft:** `node scripts/review.mjs draft "<name>"`. It prints the draft's path, `projects/.review/<name>.json`. Read it, then edit it with the Edit tool. Keep `revision` exactly as it is.
4. **Apply each open comment** (`"resolved": false`), using the guide below. Then, on that comment:
   - if you made the change: set `"resolved": true` and a short `"reply"` saying what you changed, in plain words ("Zoomed in to 2.2× on the Buy button").
   - if you can't (it needs new footage, or it's unclear): leave `"resolved": false` and set `"reply"` to why, briefly.
   Never delete a comment, add one, or change its `text`, `t`, `x` or `y`.
5. **Save it:** `node scripts/review.mjs apply "<name>"`. It checks the draft, saves the old edit as a version (so it can be restored from the Versions menu), writes the new one and sets the status to **In review**. If it lists problems, fix the draft and run `apply` again. If it says the edit changed since the draft, start again from step 2.
6. **Report** in two or three lines per video: what you changed, and any comments you left open and why.

## The spec, in short

There are two clocks:

- **Project time** is seconds into the finished video, the same clock as a comment's `t`. Text (`edit.overlays`), sound effects (`edit.sounds`), music and layers (`layers`) are in project time.
- **Recording time** is seconds into one clip's recording. Each clip's own edit, `clips[n].edit` (trim, cuts, speeds, zooms, click sound, video sound), is in that clip's recording time. To change a clip at a comment, use the comment's `clip` and `recordingTime` from `show`, not its `t`.

`clips[]` is the order the clips play in: `{ id, media, edit, fit, useTest, cover, box?, cleanVoice?, color?, transition? }`. You can reorder clips or remove one (when a comment asks), but `media` must stay one of the recordings already in the project: you can't add a clip of new footage (show it as a layer instead). The same recording can appear in more than one clip: that's how a split clip looks (two clips with the same `media`, the second's `trim.start` where the first's `trim.end` is). To split a clip, copy it, give the copy a new id, end the first at the split (`trim.end`) and start the copy there (`trim.start`), and keep in each the cuts, speeds and zooms that touch its own part. `fit` is how a clip of another shape sits in the frame: `blur` (blurred copy behind it, the default), `bars` (black bars) or `crop` (fills the frame).

When you change a clip's timing (trim, cut, speed, order, removal), text, sounds, layers and comments you didn't touch move with their footage by themselves when you `apply`, so don't shift them by hand. Anything you do change in `edit.overlays`, `edit.sounds` or `layers` is taken exactly as you wrote it, in the new project time: work out where its footage lands (each clip's `plays` from `show` tells you where it starts before your change).

`x` and `y` run from 0 to 1. For zooms they're on the clip's own picture (`spotOnClip`); for text they're on the frame, the same space as a comment's `x`, `y`. With one clip that fills the frame, both are the same.

The rest, by field (`clips[n].edit.…` is per clip; `edit.…` is the project's):

- `clips[n].edit.zooms[]`: `{ id, t, x, y, level?, easeIn?, hold?, easeOut?, pans? }`. `t` is when the zoom is fully in; it starts `easeIn` seconds earlier, holds for `hold`, then zooms out over `easeOut`. `x`, `y` is the point it zooms toward. Missing fields use the `zoom` defaults (`level`, `easeIn`, `hold`, `easeOut`, `easing`, `enabled`). New ids: any unique short string, like `z-` plus a few random letters.
- `clips[n].edit.zooms[].pans[]`: `{ id, t, x, y, glide? }`, a pan during that zoom's hold: at the same zoom level the camera glides from where it was looking to `x`, `y` (on the clip's picture), arriving at `t`, and stays there until the next pan or the zoom out. `t` must be inside the hold (from the zoom's `t` to `t + hold`, recording time); make the hold longer if it needs room. `glide` is how many seconds the glide takes (left out: the zoom's `easeIn`, at least 0.3). Keep pans in time order, with their own ids.
- `markers[]`: the editor's own bookmarks. Leave them exactly as they are (they move with their footage by themselves).
- `clips[n].edit.trim`: `{ start, end }`, the part of the recording that's kept.
- `clips[n].edit.cuts[]`: `{ id, start, end }`, footage removed from the middle. `clips[n].edit.splits[]` are the piece boundaries that clip's timeline shows; when you add a cut, add its `start` and `end` to `splits` too (keep the list sorted).
- `clips[n].edit.speeds[]`: `{ id, start, end, rate }`, where `rate` 2 is twice as fast and 0.5 half speed.
- `clips[n].edit.hiddenClicks`: recording times of clicks taken out (copy `t` from that clip's `clicks` in `show`). A hidden click has no ripple, no click sound and no auto zoom. Leave the list out when it's empty.
- `clips[n].box`: `{ x, y, w, h }` on the frame (fractions, like a layer's `box`): the clip shrinks into that box while it plays, its whole picture fitted inside. Leave it out for the full frame. Only set it when a comment asks to move or resize that clip itself.
- `look`: `ratio` (`auto`, `16:9`, `1:1`, `4:5`, `9:16`), `kind` (`gradient`, `solid`, `image`), `colorA`, `colorB`, `angle`, `solid`, `padding` (% of the frame), `radius`, `shadow` (0 to 1), `blur`. If `look.image` reads `__image_kept__`, leave it: it stands in for the uploaded image.
- `clips[n].cover`: the fake browser header on that clip: `enabled`, `height` (% of the recording), `label` (tab title), `url`, `theme` (`light` or `dark`).
- `edit.sounds[]`: `{ id, t, sound, volume }`, a sound effect at project time `t`. `volume` runs 0 to 2 (1 is as recorded; 0.6 to 0.8 sits well under a demo).
- `edit.music`: `null`, or `{ sound, volume, fadeIn, fadeOut, offset }`: one track under the whole video, looping if it's shorter. Music should sit low, around `volume` 0.3. `offset` is where in the track to start.
- `clips[n].edit.clickSound`: `{ on, sound, volume }`, a sound on every click of that clip's recording.
- `clips[n].edit.videoSound`: `{ on, volume }` (volume 0 to 1), the clip's own sound (`show` lists it as the clip's `sound`). Only matters when `show` says that clip's `recording.hasSound`. It follows trims, cuts and speed sections by itself.
- `clips[n].cleanVoice`: `true` runs that clip's sound through noise reduction in the export (hiss, hum, rumble). Leave it out otherwise.
- `clips[n].color`: `{ brightness?, contrast?, saturation?, warmth? }`, whole numbers -100 to 100 (0 or left out: unchanged). Steps of 10 to 30 are noticeable; warmth below 0 is cooler (bluer). Leave the whole object out when everything is 0.
- `clips[n].transition`: how the join *before* this clip looks: `{ kind: "dissolve" | "dip", duration }` (seconds, 0.1 to 3; 0.5 is usual). `dip` fades to black and back. Never on the first clip. Left out: a straight cut. `show` gives each clip after the first a `joinBefore`.
- `fades`: `{ in?, out? }`, seconds (0 to 5; 1 is usual) of fading up from black at the start and down to black at the end, sound with it.
- `loudness`: left out (or `true`), the export evens the sound out to -14 LUFS; `false` keeps the mix as it is. Only change it when a comment asks.
- `look.grade`: a colour look over the whole video: `none`, `warm`, `film` (soft film), `clean`, `cool` or `bw` (black and white). Delete it for none.
- Imported videos and images (`recording.imported` in `show`) have no cursor or click data: `clicks` is empty, so there are no auto zooms or click sounds. Zooms, cuts, speed, text and audio still work; place zooms from the comment's `recordingTime` and `spotOnClip`.
- `edit.overlays[]`: text on the video. `{ id, start, end, text, x, y, size?, weight?, preset?, align?, fadeIn?, fadeOut? }`. `start`/`end` are project time; `x`, `y` place it on the frame's recording area (0 to 1); `y` is the middle of the text and `x` is its left edge, middle or right edge by `align` (`left`, `center`, `right`; default `center`). `preset` is `dark` (white on a dark label, the default), `light` (dark on a light label) or `plain` (white text with a shadow, for dark footage). `size` is the text height as a percent of the video's width (default 3; 2 is a small label, 5 a title). `weight` is `bold` (default) or `regular`. Fades default to 0.3 s. `\n` in `text` starts a new line. Text stays fixed to the frame when the video zooms. `template` (optional) marks a ready-made title: `title` (big centred title: `size` 7, `preset` plain, centred, 3 s), `lower-third` (a name and place label: `x` 0.05, `y` 0.84, `size` 3.2, `preset` dark, `align` left, the words as `Name\nPlace`, whose second line shows smaller, 4 s) or `note` (a small note: `x` 0.95, `y` 0.1, `size` 2.2, `weight` regular, `preset` light, `align` right).
- `layers[]`: another recording shown on top of the video for a while, as a picture-in-picture or next to the main video. `{ id, media, start, end, layout?, box?, mainBox?, offset?, rate?, fit?, radius?, shadow?, opacity?, sound?, track? }`.
  - `media` is any name from `recordings` in `show` (a project clip, another recording, or an imported video or image). Check its `shape` (portrait/landscape) and `hasSound`.
  - `start`/`end` are project time, inside the video's `length`. A layer never makes the video longer.
  - `layout` is one of `layouts`: `pip-top-left`, `pip-top-right`, `pip-bottom-left`, `pip-bottom-right` (a small picture in that corner), `side-right` (the main video moves to the left half and the layer takes the right), `side-left` (the reverse), `below` (main video on top, layer underneath), `above` (the reverse), `full` (the layer covers the whole frame).
  - To place a layer, set `layout` and leave out `box` and `mainBox`: `apply` works out both, plus `fit`, `radius` and `shadow`, for the two shapes. To change a layer's layout, set the new `layout` and delete its `box` and `mainBox`. Only write `box` (`{ x, y, w, h }`, fractions of the frame's recording area, the same space as text) when the comment asks for a specific size or spot. A box can also go out into the padding around the recording area, anywhere inside `show`'s `frame` (`x0` to `x1`, `y0` to `y1`, which run past 0 and 1).
  - `mainBox` is where the main video sits while the layer shows (side by side and top/bottom have one; picture-in-picture and full don't). The main video glides into it and back.
  - `offset` is where in its recording the layer starts (seconds), `rate` its speed (1 is normal). `sound` is `{ on, volume }` (0 to 1), its own sound; it only matters when its recording `hasSound`. `radius` is the corner rounding (percent of the frame's width, about 2), `shadow` 0 to 1, `fit` `fit` (whole picture) or `crop` (fills its box).
  - `track` is the row the layer sits on in the editor's timeline (0 is just above the main video). A higher track is drawn on top; on the same track, later layers on top of earlier ones. Leave `track` out on a new layer unless the comment wants it above or below another one: it then goes on the lowest free track. Text is always on top of layers. Layers aren't zoomed by the clip's zooms.
- A `sound` is an id from the `sounds` list that `show` prints: `builtin/click`, `builtin/pop`, `builtin/whoosh`, `builtin/ding`, or `library/<file>` for something in the sound library.

## Turning comments into changes

- **"Zoom in here" / "zoom on this"**: in the comment's clip, add a zoom at its `recordingTime` and `spotOnClip`, or move that clip's nearest zoom there.
- **"More / less zoom"**: change that zoom's `level` (defaults are around 1.8; 1.2 is subtle, 2.5 is tight).
- **"Hold longer" / "zoom out sooner"**: change `hold`; "zoom in slower" is a bigger `easeIn`.
- **"Pan to the right" / "pan over to this button" / "then show the menu on the left"**: add a pan to the zoom that covers the comment's `recordingTime` (in its clip): `t` at the `recordingTime` (or a little after the zoom's `t`, inside its hold), `x`, `y` at the comment's `spotOnClip`, or for a direction, the zoom's current point moved about 0.2 that way (kept between 0 and 1). If no zoom covers that moment, add one there first. Lengthen the hold if the pan needs more time to be seen; a pan that should be slow gets a bigger `glide`.
- **"No zoom here"**: remove the zoom in the comment's clip that covers its `recordingTime`.
- **"I didn't mean to click there" / "remove this click" / "no ripple here"**: add that click's `t` (the click in the comment's clip nearest its `recordingTime`) to the clip's `edit.hiddenClicks`, and remove the auto zoom made for it (id `auto-` plus its time in milliseconds) if there is one.
- **"Split this clip here"**: split it as described under `clips[]` at the comment's `recordingTime`.
- **"Make this clip smaller" / "move the video to the left"**: set that clip's `box` (for example `{ x: 0, y: 0.25, w: 0.5, h: 0.5 }` for the left half). For side by side with another recording, prefer a layer with a `side-*` layout.
- **"Remove the pauses" / "cut the silences"** (in general, not at one spot): you can't hear the sound, so say in the reply that the editor's **Remove pauses** button does this, leave the comment open, and change nothing for it.
- **"Cut this" / "remove this pause"**: a cut in the comment's clip around its `recordingTime`. Use the clicks and cursor timing to find a sensible start and end, and keep cuts short unless the comment says otherwise. At the very start or end, move `trim` instead.
- **"Too slow" / "speed this up"**: a speed section at `rate` 2 in the comment's clip around its `recordingTime`, ending before the next click so the click itself plays at normal speed.
- **Background, frame or header requests**: change `look` or `cover`.
- **"Add a sound here"**: a cue in `edit.sounds` at the comment's `t` (project time). Pick the built-in that fits: `pop` for something appearing, `whoosh` for a transition or swipe, `ding` for success, `click` for a tap.
- **"Click sounds"**: turn on `clickSound` in each clip that has clicks.
- **"Add music" / "use different music"**: use a track already in `sounds` if one fits. Otherwise find one: `node scripts/review.mjs search-audio music "<a few mood words>"`, pick the best match by title and length, then `node scripts/review.mjs add-audio music "<same words>" <n>`, which prints the id to use. For a sound effect, the same with `sound`. Do this before making the draft, so `apply` knows the new sound. Mention in the reply when a track needs a credit (the export saves it automatically).
- **"Fade between these clips" / "smoother transition here"**: set `transition` `{ kind: "dissolve", duration: 0.5 }` on the clip *after* the join nearest the comment's `t`. "Fade to black between them" is `dip`. "Hard cut" removes it.
- **"Fade in at the start" / "fade out at the end"**: set `fades.in` / `fades.out` to 1.
- **"Too dark / brighter", "more contrast", "more colourful / washed out", "warmer / cooler"**: change that clip's `color` (`brightness`, `contrast`, `saturation`, `warmth`) by about 20 per step asked; every clip if the comment means the whole video. For a whole-video style ("make it black and white", "film look", "warmer overall") set `look.grade`.
- **"Background noise" / "hiss" / "clean up the audio"**: set `cleanVoice: true` on that clip (every clip with sound if it means the whole video).
- **"Add a title" / "name and place here"**: an overlay with `template` `title` or `lower-third` and its style as listed under `edit.overlays[]`, `start` at the comment's `t`.
- **"Mute the video" / "the voice is too loud"**: set that clip's `edit.videoSound.on` false, or lower its `volume` (every clip with sound, if the comment means the whole video).
- **"Move this clip earlier / later", "swap these", "remove this clip"**: reorder or remove entries in `clips`. Keep at least one clip.
- **"Don't crop this" / "fill the frame" / "no blur"**: change that clip's `fit`.
- **"Music too loud / quiet"**: change `edit.music.volume`; "fade out sooner" is a longer `fadeOut`.
- **"Add a label here saying X" / "put a caption: X"**: add an overlay with `text` X (exactly the words asked for, without the quotes), `start` at the comment's `t` and `end` about 2.5 s later (longer for long text, about 1 s per 3 words), before the video's `length`. For a label, put `x`, `y` at the comment's spot, nudged so it doesn't cover what it points at (e.g. `y` 0.06 above or below), and keep both between 0.05 and 0.95. When the comment was made during a zoom, its spot is on the zoomed-in recording while text is pinned to the frame, so use the spot as a guide and keep the label clear of the frame's edges. For a caption or title ("caption", "subtitle", "title"), use `x` 0.5, `y` 0.88 (caption) or 0.5 (title, `size` 5). Use the default `dark` preset unless the comment asks for a look; `plain` suits dark footage.
- **"Put the phone video next to this" / "show X side by side"**: add a layer of that recording (match the words to `recordings` in `show`: the title, `shape: portrait` for a phone, `image` for a picture) with `layout` `side-right` (or `side-left` if the comment says left), `start` at the comment's `t` and `end` about 4 s later or the length of its recording, whichever is shorter, and before the video's `length`. Give it a short unique `id` like `ly-` plus a few letters. If it has sound and the main video talks, turn its `sound.on` off unless the comment asks for its sound.
- **"Picture in picture in the corner" / "put my camera in the corner"**: a layer with a `pip-*` layout. Pick the corner the comment names; with none, the corner farthest from the comment's spot (the spot is usually what they want to keep visible). If a layer already covers the comment's `t`, change that layer's `layout` instead (and delete its `box` and `mainBox`).
- **"Stacked" / "above and below"**: layout `below` or `above`. **"Full screen"**: `full`.
- **"Show it longer / shorter / from later in the clip"**: change that layer's `end`, or `offset` for where it starts in its recording.
- **"Remove the overlay" / "no picture in picture here"**: delete the layer whose time covers the comment's `t` from `layers`. In a comment, "overlay" means a layer (a video or picture on top); only when no layer is near the comment but a text is does it mean the text. If no layer covers the moment, remove the nearest one and say so in the reply.
- **"Mute the overlay"**: set that layer's `sound.on` false.
- **"Change the text / move it / make it bigger / show it longer"**: edit that overlay (the one whose time covers the comment's `t`, nearest to its spot): `text`, `x`/`y`, `size`, or `end`. "Remove the text" deletes it from the list. Check `textOverlays` in `show`: an overlay with a `note` never shows because it starts after the video ends.

When a comment is ambiguous, make the smallest change that clearly answers it and say what you assumed in the reply.

---
name: apply-comments
description: Apply the open review comments on a Demo Studio video by editing its JSON edit spec. Use when asked to apply comments, address review notes, or process a video whose status is "Changes requested". Takes a recording name; with none, handles every video marked Changes requested.
---

# Apply review comments

Demo Studio stores each video's edit in `projects/<name>.json` (format: `docs/edit-spec.md`). People pin comments to a moment and a spot in the video, then set the status to **Changes requested**. Your job: make the change each open comment asks for, answer every comment, and hand the video back for review.

Only ever change the edit through `node scripts/review.mjs`. Never edit `projects/<name>.json` directly, and never touch `recordings/`.

## Steps

1. **Pick the videos.** If you were given a name, use it. Otherwise run `node scripts/review.mjs list` and take every video whose status is `changes_requested` and has open comments.
2. **Read the context:** `node scripts/review.mjs show "<name>"`. It prints the recording's length and size, every click (`t`, `x`, `y`), the sounds the edit can use (`sounds`), the text overlays (`textOverlays`) and the looks they can have (`textStyles`), the open comments, and the current spec.
3. **Make a draft:** `node scripts/review.mjs draft "<name>"`. It prints the draft's path, `projects/.review/<name>.json`. Read it, then edit it with the Edit tool. Keep `revision` exactly as it is.
4. **Apply each open comment** (`"resolved": false`), using the guide below. Then, on that comment:
   - if you made the change: set `"resolved": true` and a short `"reply"` saying what you changed, in plain words ("Zoomed in to 2.2× on the Buy button").
   - if you can't (it needs new footage, or it's unclear): leave `"resolved": false` and set `"reply"` to why, briefly.
   Never delete a comment, add one, or change its `text`, `t`, `x` or `y`.
5. **Save it:** `node scripts/review.mjs apply "<name>"`. It checks the draft, saves the old edit as a version (so it can be restored from the Versions menu), writes the new one and sets the status to **In review**. If it lists problems, fix the draft and run `apply` again. If it says the edit changed since the draft, start again from step 2.
6. **Report** in two or three lines per video: what you changed, and any comments you left open and why.

## The spec, in short

All times are **recording time**: seconds into the original recording, the same clock as a comment's `t`. `x` and `y` run from 0 to 1 across and down the recording.

- `edit.zooms[]`: `{ id, t, x, y, level?, easeIn?, hold?, easeOut? }`. `t` is when the zoom is fully in; it starts `easeIn` seconds earlier, holds for `hold`, then zooms out over `easeOut`. `x`, `y` is the point it zooms toward. Missing fields use the `zoom` defaults (`level`, `easeIn`, `hold`, `easeOut`, `easing`, `enabled`). New ids: any unique short string, like `z-` plus a few random letters.
- `edit.trim`: `{ start, end }`, the part of the recording that's kept.
- `edit.cuts[]`: `{ id, start, end }`, footage removed from the middle. `edit.splits[]` are the clip boundaries the timeline shows; when you add a cut, add its `start` and `end` to `splits` too (keep the list sorted).
- `edit.speeds[]`: `{ id, start, end, rate }`, where `rate` 2 is twice as fast and 0.5 half speed.
- `look`: `ratio` (`auto`, `16:9`, `1:1`, `4:5`, `9:16`), `kind` (`gradient`, `solid`, `image`), `colorA`, `colorB`, `angle`, `solid`, `padding` (% of the frame), `radius`, `shadow` (0 to 1), `blur`. If `look.image` reads `__image_kept__`, leave it: it stands in for the uploaded image.
- `cover`: the fake browser header: `enabled`, `height` (% of the recording), `label` (tab title), `url`, `theme` (`light` or `dark`).
- `edit.sounds[]`: `{ id, t, sound, volume }`, a sound effect at recording time `t`. `volume` runs 0 to 2 (1 is as recorded; 0.6 to 0.8 sits well under a demo).
- `edit.music`: `null`, or `{ sound, volume, fadeIn, fadeOut, offset }`: one track under the whole video, looping if it's shorter. Music should sit low, around `volume` 0.3. `offset` is where in the track to start.
- `edit.clickSound`: `{ on, sound, volume }`, a sound on every click of the recording.
- `edit.videoSound`: `{ on, volume }` (volume 0 to 1), the video's own sound. Only matters when `show` says `recording.hasSound`. It follows trims, cuts and speed sections by itself.
- Imported videos (`recording.imported` in `show`) have no cursor or click data: `clicks` is empty, so there are no auto zooms or click sounds. Zooms, cuts, speed, text and audio still work; place zooms from the comment's `t`, `x`, `y`.
- `edit.overlays[]`: text on the video. `{ id, start, end, text, x, y, size?, weight?, preset?, align?, fadeIn?, fadeOut? }`. `start`/`end` are recording time; `x`, `y` place it on the recording area (0 to 1); `y` is the middle of the text and `x` is its left edge, middle or right edge by `align` (`left`, `center`, `right`; default `center`). `preset` is `dark` (white on a dark label, the default), `light` (dark on a light label) or `plain` (white text with a shadow, for dark footage). `size` is the text height as a percent of the video's width (default 3; 2 is a small label, 5 a title). `weight` is `bold` (default) or `regular`. Fades default to 0.3 s. `\n` in `text` starts a new line. Text stays fixed to the frame when the video zooms.
- A `sound` is an id from the `sounds` list that `show` prints: `builtin/click`, `builtin/pop`, `builtin/whoosh`, `builtin/ding`, or `library/<file>` for something in the sound library.

## Turning comments into changes

- **"Zoom in here" / "zoom on this"**: add a zoom at the comment's `t`, `x`, `y`, or move the nearest zoom there.
- **"More / less zoom"**: change that zoom's `level` (defaults are around 1.8; 1.2 is subtle, 2.5 is tight).
- **"Hold longer" / "zoom out sooner"**: change `hold`; "zoom in slower" is a bigger `easeIn`.
- **"No zoom here"**: remove the zoom that covers the comment's `t`.
- **"Cut this" / "remove this pause"**: a cut around the comment's `t`. Use the clicks and cursor timing to find a sensible start and end, and keep cuts short unless the comment says otherwise. At the very start or end, move `trim` instead.
- **"Too slow" / "speed this up"**: a speed section at `rate` 2 around the comment's `t`, ending before the next click so the click itself plays at normal speed.
- **Background, frame or header requests**: change `look` or `cover`.
- **"Add a sound here"**: a cue in `edit.sounds` at the comment's `t`. Pick the built-in that fits: `pop` for something appearing, `whoosh` for a transition or swipe, `ding` for success, `click` for a tap.
- **"Click sounds"**: turn on `edit.clickSound`.
- **"Add music" / "use different music"**: use a track already in `sounds` if one fits. Otherwise find one: `node scripts/review.mjs search-audio music "<a few mood words>"`, pick the best match by title and length, then `node scripts/review.mjs add-audio music "<same words>" <n>`, which prints the id to use. For a sound effect, the same with `sound`. Do this before making the draft, so `apply` knows the new sound. Mention in the reply when a track needs a credit (the export saves it automatically).
- **"Mute the video" / "the voice is too loud"**: set `edit.videoSound.on` false, or lower its `volume`.
- **"Music too loud / quiet"**: change `edit.music.volume`; "fade out sooner" is a longer `fadeOut`.
- **"Add a label here saying X" / "put a caption: X"**: add an overlay with `text` X (exactly the words asked for, without the quotes), `start` at the comment's `t` and `end` about 2.5 s later (longer for long text, about 1 s per 3 words), still inside the trim and before any cut. For a label, put `x`, `y` at the comment's spot, nudged so it doesn't cover what it points at (e.g. `y` 0.06 above or below), and keep both between 0.05 and 0.95. When the comment was made during a zoom, its spot is on the zoomed-in recording while text is pinned to the frame, so use the spot as a guide and keep the label clear of the frame's edges. For a caption or title ("caption", "subtitle", "title"), use `x` 0.5, `y` 0.88 (caption) or 0.5 (title, `size` 5). Use the default `dark` preset unless the comment asks for a look; `plain` suits dark footage.
- **"Change the text / move it / make it bigger / show it longer"**: edit that overlay (the one whose time covers the comment's `t`, nearest to its spot): `text`, `x`/`y`, `size`, or `end`. "Remove the text" deletes it from the list. Check `textOverlays` in `show`: an overlay with a `note` never shows because it's in cut footage.

When a comment is ambiguous, make the smallest change that clearly answers it and say what you assumed in the reply.

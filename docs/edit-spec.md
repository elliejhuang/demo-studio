# Edit spec

Every recording's edit lives in one JSON file, `projects/<recording>.json` (gitignored). It is the single source of truth the editor, the MP4 export and the review agent all read and write.

## Shape (version 2)

```jsonc
{
  "version": 2,
  "status": "draft",          // draft | in_review | changes_requested | approved
  "revision": 7,              // stamped by the server; +1 on every save that changes something
  "updatedAt": "2026-12-13T…", // stamped by the server
  "edit":  { "trim", "splits", "cuts", "speeds", "zooms",   // recording time, seconds
             "sounds", "music", "clickSound",                 // audio, see below
             "overlays",                                      // text on the video, see below
             "videoSound" },                                  // the recording's own sound, see Imported videos
  "zoom":  { … },             // auto-zoom defaults
  "look":  { … },             // background, padding, corners, shadow, aspect ratio
  "cover": { … },             // fake browser header
  "useTest": false,           // use made-up test clicks when the take has none
  "comments": [               // review notes pinned to a moment and a spot
    { "id", "t", "x", "y",    // recording time; x, y from 0 to 1 across the recording
      "text", "createdAt",
      "resolved": false,
      "reply": "…",           // what the agent did, or why it couldn't
      "resolvedAt": "…" }
  ]
}
```

Times in `edit` are always **recording time** (seconds into `recording.mp4`), never output time, so speed changes and cuts don't shift anything else.

`version` 1 files (no `status`) are upgraded when loaded: they come up as `draft`.

## Audio

Inside `edit`:

- `sounds[]`: `{ id, t, sound, volume }`. A sound effect at recording time `t`. `volume` runs 0 to 2, where 1 is the file as recorded.
- `music`: `null`, or `{ sound, volume, fadeIn, fadeOut, offset }`. One track under the whole finished video. It loops if it's shorter, fades in from the start and out at the end (seconds), and starts `offset` seconds into the file.
- `clickSound`: `{ on, sound, volume }`. A sound on every click of the recording (the same clicks that make zooms).

A `sound` is `builtin/<click|pop|whoosh|ding>` (files in `editor/public/sounds/`) or `library/<file>`, a file in the sound library: the `audio/` folder at the repo root, kept out of git and listed in `audio/library.json` (`{ file, title, kind, duration, license?, creator?, credit?, sourceUrl? }`).

Sound effects and clicks are placed in recording time, so they move with cuts and speed changes; a sound inside a cut or outside the trim doesn't play. Music runs in finished-video time. The export renders one frame per 1/fps of finished-video time on the same clock, so the MP4 is as long as the plan and every sound lands on its frame. The editor turns all of this into one plan (`audioPlan` in `editor/src/audio.ts`) that both the preview and the export use. The export renders the video first, then mixes the plan under it with ffmpeg. When a library track's license asks for a credit, the export writes `outputs/<name>-credits.txt` next to the MP4.

Library routes: `GET /api/audio` (the list), `GET`/`DELETE /api/audio/file/<file>`, `POST /api/audio/upload?name=&kind=music|sound` (raw file body), `POST /api/audio/fetch` (`{ url, title, kind, license?, creator?, credit?, sourceUrl? }`, https only), and `GET /api/audio/search?q=&kind=` (free CC0 and CC BY audio from Openverse).

## Overlays

`edit.overlays[]` is the text on the video. Files from before overlays existed have no `overlays` and load with none.

```jsonc
{
  "id": "k3f9x2ab",
  "start": 12.2, "end": 14.7,  // recording time, seconds
  "text": "Upload your photo",  // \n starts a new line
  "x": 0.5, "y": 0.88,          // 0 to 1 across and down the recording area
  "size": 3,                    // text height, % of the recording area's width
  "weight": "bold",             // regular | bold
  "preset": "dark",             // plain (white, soft shadow) | dark (dark label) | light (light label)
  "align": "center",            // left | center | right
  "fadeIn": 0.3, "fadeOut": 0.3 // seconds of finished video
}
```

Only `id`, `start`, `end`, `text`, `x` and `y` are required; anything else left out gets the default shown above.

- **Where it sits.** `y` is the middle of the text. `x` is its left edge, middle or right edge, by `align`, so left-aligned text grows to the right of `x`. Because `x`, `y` and `size` are measured against the recording area, an overlay stays in the same place on the recording when you change the shape, padding or export size.
- **Zoom.** Overlays are pinned to the frame: a zoom moves and enlarges the recording under the text, but the text keeps its place and size. The preview and the export draw them the same way.
- **When it shows.** Like everything in `edit`, `start` and `end` are recording time. Text inside trimmed or cut footage doesn't show, and in a speed section it's on screen for less (or more) finished time. Fades are measured in finished-video seconds, so a fade inside a 2× section isn't rushed.

## Imported videos

`POST /api/recordings/import?name=<file name>` takes a video file as the raw request body (mp4, mov, m4v, webm, mkv or avi) and makes it a recording: `recordings/<name>/recording.mp4` plus an `events.json` with `source.kind` `import`, an empty `events` list and `video.hasAudio` saying whether it has sound. H.264 4:2:0 mp4/mov files are copied as they are; anything else, and rotated phone video, is converted to H.264. Sound becomes AAC. It replies `{ name }`, choosing a free name from the file name.

The same route takes images (png, jpg, jpeg, heic, heif, webp, tif, tiff, bmp). Each becomes a 10-second, 30 fps still clip, scaled to fit 3840 px; `source.kind` is `image`. HEIC is converted with macOS `sips` first.

With no cursor or clicks, an imported video gets no auto zooms, cursor, click ripples or click sounds. Everything else works.

- `edit.videoSound`: `{ on, volume }`, volume 0 to 1 (default on, 1). The video's own sound. The preview plays it from the video element; the export cuts, speeds up or slows down the same stretches the picture plays (`atempo`) and mixes it under music and sounds.

## Versions

`projects/<recording>.versions/v<N>.json` holds named snapshots: `{ n, label, createdAt, spec }`, where `spec` is the full file above at that moment. Snapshots are taken on request ("Save version") and by the review agent before it applies changes; ordinary saves just bump `revision`. Restoring a version writes its spec back as the current edit but keeps the current review status.

## API (dev server)

| Route | What it does |
| --- | --- |
| `GET /api/projects/<name>` | the spec, or 404 |
| `PUT /api/projects/<name>` | write the spec and reply `{ revision, updatedAt }`; a write that changes nothing keeps `revision`. With an `X-Base-Revision` header, the write is refused (409, with what's on disk) if someone else saved since that revision. Refused (404) when there's no recording by that name |
| `DELETE /api/projects/<name>` | delete the spec (the editor then starts from a fresh edit) |
| `GET /api/projects/<name>/versions` | list snapshots, newest first |
| `POST /api/projects/<name>/versions` | snapshot the current spec, body `{ "label": "…" }` |
| `GET /api/projects/<name>/versions/<n>` | one snapshot |

Renaming a recording moves its spec and its versions with it. Deleting a recording moves its folder to the Trash with the spec and versions inside it, as `edit.json` and `edit.versions/`.

## Saves from more than one place

The editor and the review agent can both change a spec. Every editor save says which revision it started from; if the file moved on, the save is refused and the editor asks whether to load the new version or keep yours. The editor also checks the file every few seconds and loads a newer revision by itself when you have no unsaved changes.

## The review agent's tool

`node scripts/review.mjs` is the only way the agent changes a spec:

| Command | What it does |
| --- | --- |
| `list` | every saved edit with its status and open comments |
| `show <name>` | read only: recording length and size, clicks, the sounds and text styles it can use, the text overlays (flagging any that never show), open comments, the spec |
| `draft <name>` | writes an editable copy to `projects/.review/<name>.json` (a large background image is replaced by `__image_kept__`) |
| `apply <name>` | checks the draft (shape, ranges, overlays with words, start < end inside the recording, x and y 0 to 1 and a known preset, no comments added, removed or reworded, same `revision` as on disk), snapshots the current spec as a version, writes the new one with `revision + 1` and status `in_review` (`--keep-status` keeps it) |
| `status <name> <status>` | sets the status |
| `search-audio <music\|sound> <words>` | finds free CC0 and CC BY audio on Openverse |
| `add-audio <music\|sound> <words> <n>` | adds result `n` of that search to the sound library and prints its `library/<file>` id |

`node scripts/watch-reviews.mjs` watches for specs with status `changes_requested` and open comments and runs `claude -p` with the `apply-comments` skill (`.claude/skills/apply-comments/SKILL.md`), allowed only to run `scripts/review.mjs` and read and edit files. `--once` checks once and exits; `--dry-run` prints the command instead of running it.

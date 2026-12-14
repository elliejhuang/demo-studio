# Edit spec

Every recording's edit lives in one JSON file, `projects/<recording>.json` (gitignored). It is the single source of truth the editor, the MP4 export and, in Phase 3, the review agent all read and write.

## Shape (version 2)

```jsonc
{
  "version": 2,
  "status": "draft",          // draft | in_review | changes_requested | approved
  "revision": 7,              // stamped by the server; +1 on every save that changes something
  "updatedAt": "2026-12-13T…", // stamped by the server
  "edit":  { "trim", "splits", "cuts", "speeds", "zooms" },  // recording time, seconds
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

## Versions

`projects/<recording>.versions/v<N>.json` holds named snapshots: `{ n, label, createdAt, spec }`, where `spec` is the full file above at that moment. Snapshots are only taken on request ("Save version"); ordinary saves just bump `revision`.

## API (dev server)

| Route | What it does |
| --- | --- |
| `GET /api/projects/<name>` | the spec, or 404 |
| `PUT /api/projects/<name>` | write the spec and reply `{ revision, updatedAt }`; a write that changes nothing keeps `revision`. With an `X-Base-Revision` header, the write is refused (409, with what's on disk) if someone else saved since that revision |
| `DELETE /api/projects/<name>` | reset to a fresh edit |
| `GET /api/projects/<name>/versions` | list snapshots, newest first |
| `POST /api/projects/<name>/versions` | snapshot the current spec, body `{ "label": "…" }` |
| `GET /api/projects/<name>/versions/<n>` | one snapshot |

Renaming a recording moves its spec and its versions with it.

## Saves from more than one place

The editor and the review agent can both change a spec. Every editor save says which revision it started from; if the file moved on, the save is refused and the editor asks whether to load the new version or keep yours. The editor also checks the file every few seconds and loads a newer revision by itself when you have no unsaved changes.

## The review agent's tool

`node scripts/review.mjs` is the only way the agent changes a spec:

| Command | What it does |
| --- | --- |
| `list` | every saved edit with its status and open comments |
| `show <name>` | read only: recording length and size, clicks, open comments, the spec |
| `draft <name>` | writes an editable copy to `projects/.review/<name>.json` (a large background image is replaced by `__image_kept__`) |
| `apply <name>` | checks the draft (shape, ranges, no comments added, removed or reworded, same `revision` as on disk), snapshots the current spec as a version, writes the new one with `revision + 1` and status `in_review` (`--keep-status` keeps it) |
| `status <name> <status>` | sets the status |

`node scripts/watch-reviews.mjs` watches for specs with status `changes_requested` and open comments and runs `claude -p` with the `apply-comments` skill (`.claude/skills/apply-comments/SKILL.md`), allowed only to run `scripts/review.mjs` and read and edit files. `--once` checks once and exits; `--dry-run` prints the command instead of running it.

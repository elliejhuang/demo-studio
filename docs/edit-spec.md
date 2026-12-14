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
  "useTest": false            // use made-up test clicks when the take has none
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
| `PUT /api/projects/<name>` | write the spec; a write that changes nothing keeps `revision` |
| `DELETE /api/projects/<name>` | reset to a fresh edit |
| `GET /api/projects/<name>/versions` | list snapshots, newest first |
| `POST /api/projects/<name>/versions` | snapshot the current spec, body `{ "label": "…" }` |
| `GET /api/projects/<name>/versions/<n>` | one snapshot |

Renaming a recording moves its spec and its versions with it.

# Timeline feel test

`feel.mjs` checks whether the timeline meets an iMovie / Final Cut Pro standard, plus the owner's own requests (thin purple handles, a shorter clip row, live ripple, detach audio, volume lines and so on). It drives the real editor in headless Chrome at 1440×900, 2× pixel density, and measures real geometry, cursors, pointer drags, keys, frame timing and the saved project. It doesn't just look for strings.

```sh
cd editor
npm run test:feel                    # every check, about 1 minute
FEEL_ONLY=2,11,18 npm run test:feel  # just these checks
FEEL_URL=http://localhost:5195 npm run test:feel  # use a Vite that's already running
```

Each check prints one line, `PASS|FAIL|SKIP  <id> <name> — measured: … (target: …)`. The run ends with `N/M passed`, and the exit code is 1 if anything failed.

**What it touches.** It starts its own Vite on a free port from 5195 (never 5173) and stops it at the end. It makes its own media with ffmpeg: a 20 s test pattern with a tone that has quiet gaps, a 4 s second clip, a PNG and a JPG. These go in `recordings/zz-feel-*`, with a project `projects/zz-feel-project.json` that has five clips (one 0.3 s sliver, one cut, one 2× section), a zoom, text, a sound, a marker and a layer. Everything named `zz-feel-*` is deleted at the end, also on failure or Ctrl-C. Before most checks the project file is rewritten and the page reloaded, so the checks don't affect each other. In the browser, the sidebar only lists the test project. Writes to any other project, the default look, export and clipboard routes are blocked.

**Needs.** Google Chrome at `/Applications/Google Chrome.app` (or set `FEEL_CHROME`), ffmpeg on the PATH, and `playwright-core` (already a dev dependency).

**Caveats.**
- A trim zone (checks 2 and 3) is found from the cursor the page shows at each pixel (`ew-resize`, `col-resize` or anything named trim). It isn't found by pressing.
- Check 8's paint time runs from the pointermove to the first animation frame after the DOM changed. It also prints the time a direct DOM write takes in the same browser, for comparison.
- Check 21 reads the timeline's movement from the first clip's on-screen position. This works whether the timeline scrolls or redraws a window.
- Check 20 detaches the third clip and expects the audio at 12.75 s, which is where the fixture puts that clip.

## Jaezen polish test

`polish.mjs` (`npm run test:polish`, about 20 s) checks the editor's own interface against what Jaezen's product demos have in common, as written up in `docs/design-refs/`: a short type scale (≤6 sizes, weights 400/500/600), a small radius set, hairline borders and soft shadows, warm off-white neutrals with near-black ink, enough text contrast, a 4px spacing rhythm, one solid accent button, 150ms ease-out transitions, eased hover, menus that enter with opacity and scale, and no transform motion under `prefers-reduced-motion`. Thresholds are frozen in the `T` object at the top: fix the interface, not the number. `POLISH_VERBOSE=1` lists the offending elements; `POLISH_ONLY=1,5` runs some checks; `POLISH_SHOT=file.png` saves a screenshot. It measures the editor chrome, not the video stage.

## Transcript test

`transcript.mjs` (`npm run test:transcript`, about 2 minutes) checks editing by transcript: reading, jumping, following, cutting, putting back, repeats, every state, 7,000 words, keys, layout, and one real sentence (macOS `say`) cut, exported and listened to again with whisper. Its words are made up and answered by the test itself, except for that last check, which needs `whisper-cli` and `models/ggml-base.en.bin`. Locked: `shasum -a 256 -c test/feel/LOCK-transcript.sha256` (in `editor/`). `TR_ONLY=3,8` runs some checks; `TR_URL` uses a Vite that's already running.

`transcript2.mjs` (`npm run test:transcript2`, about 2 minutes) has the second round, not locked: every word of a spoken clip can be cut, cuts away from a pause say so, Put back beside a pause cut, the footer after Undo, small windows, Esc after a repeat arrow, the repeat count and the focus ring.

`find.mjs` (`npm run test:find`, under a minute) checks finding a word in the transcript (Command-F): typing, Enter and Shift-Enter, cutting a match and carrying on, Esc, small windows.

## Long export test

`longexport.mjs` (`npm run test:long`, 1 to 4 minutes depending on how busy the Mac is) checks that replacing the export's Chromes (`server/exportPages.ts`) leaves the video as it was: every frame of a normal export against one with a fresh Chrome every 25 pictures, one with a Chrome killed and one with a Chrome frozen, plus motion blur, a GIF, footage taken straight from the recording, the thumbnail and Cancel. `LONG_ONLY=kill,cancel` runs some checks; `LONG_JOBS=1` runs them one at a time.

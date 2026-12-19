# Ramp layout test: what happened, in order

Test: `npm run test:ramp` (editor/test/feel/ramp.mjs). Thresholds were frozen before any layout work.

| Run | Result | Notes |
|---|---|---|
| Baseline (`ramp-round1-baseline.txt`) | 3/19 | before any layout change |
| Round 2 (`ramp-round2.txt`) | 13/19 | layout restructure; 4 (gap 116px), 11, 12, 14, 15, 18 failing |
| Round 3 (`ramp-round3-15of19-failures-only.txt`) | 15/19 | colour sweep; 4 (still 116px), 14, 15, 18 failing |
| Targeted reruns of 4, 8, 14, 15, 18 | 3/5, then 2/2 | spacing and animation timing tuned (check 4: 116 → 88 → 82px) |
| Full run (`ramp-19of19-before-extra-checks.txt`) | 19/19 | |
| Checks 20, 21, 22 added afterwards | see `ramp-final-22checks.txt` | 20, 21 (alignment) were added after the first rounds and pass; 22 (tall video) fails |

Check 4 read 116px in two consecutive full runs; by the "same finding twice" rule that was the stop signal. It was fixed in a later targeted pass, not by relaxing the 84px limit.

## Edits to tests that existed before this round (and why)

- feel check 4: clips row 48–56px → 80–120px. Ellie asked for taller clips.
- feel check 17: halving is measured on the clip's slot (box + the 14px gap), not on the painted box. The gap is deliberate.
- feel check 22: skim sampling covers the clips, not the empty add-media slot at the end of the row, which is a larger share of a narrower timeline.
- feel check 2: unchanged (fixture kept at the 0.3 s sliver). Clips under 8px painted width now have no trim zones instead.
- polish check 7: "warm off-white" → "neutral grey page" (R−B within 3, luma ≥ 0.84). Ellie asked for the grey/white scheme.

## 17 Dec follow-up: full-width timeline, short On top, draggable lanes

New direction from Ellie: the timeline runs edge to edge and only the video scales; On top is a short title-label strip; lane rows and blocks must drag; Edit/Style must not look like the tool list.

- Baseline (`ramp-v2-baseline-21of28.txt`): 21/28 (checks 1, 2 rewritten for the new requirement; 23, 25, 26, 27, 28 new and failing). Check 27 failed first only because the lanes sat below the fold; the test now scrolls the timeline into view (a test fix, not a loosening).
- Round 2 (`ramp-v2-round2.txt`): 28/28. Check 26 found a real bug: the lane-name label stopped pointer moves from reaching the window, so row reordering did not work. The same handler is on `main` (not run there), so it probably never worked.
- Review pass: three checks did not prove enough and were strengthened. Check 24 (zoom keeps the timeline full width) could not fail; it now requires the clips to grow ≥1.5× and fails when the zoom keys are skipped (`RAMP_SKIPZOOM=1`, verified FAIL). Check 25 only measured height; it now also requires the layer's name inside the block (there was no name at all, and the hide rule used a wrong class; both fixed). Check 20 stays at 9 items.
- Round 3 (`ramp-v2-round3-27of28.txt`): 27/28. Check 28 (Edit/Style is a switch) failed: an older rule made the track transparent. Round 4 (`ramp-v2-round4.txt`) and final (`ramp-v2-final-28checks.txt`): 28/28; feel 26/26; polish 15/15.
- Her checker on the new layout (`her-checker-v2.json`): 11 of 25 AUTO rules pass (13 before this round). Newly failing: J14 (89% on the 4px grid) and J21 (layout shift 0.032). Not fixed in this round.

One run of the screenshot mode (`RAMP_SHOTS_DIR`) is not a test and must be run with `RAMP_ONLY=99`: it changes the video size, which the browser remembers, and contaminated one full run (8 false failures, discarded).

Superseded checks: the old "video as wide as the timeline" (1, 2) is replaced by "timeline stretches edge to edge"; 17 now says the video is centred over a full-width timeline; 20 now treats the Edit/Style switch as one box.

## 18 Dec: viewport never snaps, mixed multi-select, numbered rows, purple landing shadow

Ellie's asks: selecting text must not re-centre the page (the viewport must never snap); text and the picture it labels can be picked together and moved on the canvas; On top becomes Clips 1 / Clips 2; overlapping text gets Text 1 / Text 2 rows; a purple shadow replaces the drop line.

- Baseline (`ramp-v3-baseline-29-33.txt`): the five new checks (29-33) passed on their first run in isolation, so each was checked against the thing it guards. Check 29 was run with the old `scrollIntoView` put back: FAIL (page scroll 40 to 161px), then restored. Check 30 cannot pass without group dragging (a plain drag moves only the one pressed).
- Round 1 (`ramp-v3-round1.txt`): 32/33. Check 30 failed in the full run only. Cause was in the test, not the interface: an earlier check leaves the video bigger (remembered in the browser), pushing the picture below the window. Fixed by starting these checks from the default video size.
- Round 2 (`ramp-v3-round2.txt`): 32/33. Check 30 failed again, different cause: earlier checks drag blocks and the editor saves that to the fixture, so the picture was no longer showing at 2.5 s. Fixed by rewriting the fixture before each of the new checks. Two fails on the same check, both test set-up: no frozen threshold was changed.
- Round 3 (`ramp-v3-round3.txt`): 33/33. Feel 26/26 (`feel-v3.txt`), polish 15/15 (`polish-v3.txt`), build, 91 unit tests.
- Review pass: check 33 was too weak. Its clip drag never moved past the neighbour's middle, so a shadow stuck at the start would pass. It now drags a row (the shadow's top must match where the row lands, 0.0px), a clip past its neighbour (the shadow is in the first slot and the other clip starts right after it), and a layer into the clips row (a purple box as long as the layer). My first guess for where the displaced clip sits was wrong (the shadow is narrower than the clip because of its speed section); I fixed the assertion to "starts just after the shadow", not a looser number. Check 31 also reads a project with no layers (it shows "Clips", never "Clips 2" alone). New check 34: a group move undoes in one ⌘Z.
- Round 4 (`ramp-v3-round4.txt`): 34/34.
- Existing checks edited: 25 and 27 had "On top" in their titles, now "Layer" (name only). The rich fixture gained a second overlapping text and the layer now starts at 2 s (was 5 s) so both show on the video at once. No threshold changed.
- Screenshots: `v3/group-picked.png`, `v3/rows-numbered.png`, `v3/clip-drag-shadow.png`.

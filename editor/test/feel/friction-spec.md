# Friction pass: scope (orchestrator, overrides the items below where they differ)

In this pass: items 1, 2, 3, 4, 5, 6, 8, with these changes:
- 2: KEEP the Sound row's chevron "Audio settings: music and sounds" (Ellie chose it). Add the "Music" row, open the search focused, and add the "From my Mac" label. Drop the acceptance line "button.tool-more[aria-label^=Audio] count is 0".
- 3: on-screen rule only. Drop "at most 6 fields". Popovers must stay inside the viewport with every input visible.
- 4: icon column stability only. Export progress, Finder and Copy take Export's own slot, so Versions and Export keep their y within 1px before, during and after an export. Do NOT move Skimming, Snapping, Undo or Light timeline. Do NOT merge Saved. Drop those acceptance lines.
- 7: NOT this pass. It conflicts with frozen test:youtube Y6, and with the Look/column-height question waiting on Ellie.

# Demo Studio friction pass: spec (dogfood at 1440x900, 21 Dec 2026)

Method: first-time-user run in Chrome against `vite --port 5193` in the `feat/friction-pass` worktree, fixture `zz-friction-main` (20 s, 1280x720, with audio). Screenshots in `/private/tmp/claude-503/s/910917109452/scratchpad/dogfood/` (01 to 51). Fixtures, outputs/ and the library entry were removed afterwards.

## Click count (1440x900)
| Task | Actions | Notes |
|---|---|---|
| Open project | 0 | Only project auto-opens |
| Trim start | 1 drag | Edge handle is 12 px wide, no cue it exists. Works, ripple closes the gap |
| Cut a middle section | 6 | click timeline, Split, click timeline, Split, click middle clip, Delete key. No visible Delete anywhere; only the clip tooltip says so |
| Add zoom | 1 | Popover opens and covers the Speed, Text and Sound lanes |
| Add text | 2 (+ type) | Text, then "Text / A label in the middle". The menu covers Split, Comment and Tools. Typing goes straight to the stage |
| Add music | 3 + a file dialog | Sound chevron, "Find music", the unlabeled download glyph. Via search: chevron, Find music, type, Enter, Use (4) |
| Style: look, background, browser frame | 7 | Style tab, swatch, Canvas, gradient dot, Frame, Browser |
| Export for YouTube | 2 | Export icon, "YouTube 1080p" |
| Total | about 22 | |

## Ranked fixes

### 1. Export panel tells the truth (two known items)
**Problem.**
- (a) With More open, `[data-export-youtube]` ("YouTube 1080p") ignores Format, Size (4K), GIF, Frame rate, Loudness and Motion blur. `onGo(true)` calls `startExport(true)`, which forces `YOUTUBE_WIDTH` and the source fps. Only More's own "Export" button uses the settings, and that one skips the thumbnail, description and captions files. Pick 4K, press the big purple button, get 1080p.
- (b) `[data-export-thumb]` is an empty grey box until the server frame arrives. `save()` runs first, then the POST, so it is blank for 0.8 s on a 20 s fixture and a few seconds on a real project.

**Fix.**
- (a) There is one export. The YouTube button honours every More choice (size, fps, loudness, blur, captions) and still writes thumbnail, description and .srt. Delete the second "Export" button in More. If GIF is chosen, the primary button becomes "GIF" and writes only the GIF (the YouTube extras need MP4). The primary label follows the size: "YouTube 1080p", "YouTube 4K".
- (b) Fill `[data-export-thumb]` at once from the stage's current frame (a canvas snapshot of the preview stage, or the `<video>` frame drawn to a canvas). Swap to the server render when it lands, with no size change.

**Acceptance (Playwright).**
- (a) Open Export, click `.more-toggle`, click the "4K" chip (`.chips button` with text "4K"). Click `[data-export-youtube]` and capture the POST to `/api/export`: its width is 3840, not 1920. `[data-export-youtube]` text contains "4K". Inside `[role=dialog][aria-label="Export settings"]` there is exactly 1 button whose text is "Export", "YouTube..." or "GIF" (count the `.export-go` elements: 1).
- (b) At 100 ms and 300 ms after clicking `button[aria-label="Export"]`, `getComputedStyle(document.querySelector('[data-export-thumb]')).backgroundImage !== 'none'`, or it contains a canvas or img child with non-zero natural size. Box stays 160x90 throughout.

### 2. Music is findable from the Edit list
**Problem.** "Music" appears nowhere in the Edit list. The only way in is the small chevron beside "Sound" (aria "Audio settings: music and sounds"), which a first-timer reads as the Sound button's own arrow. Inside, the panel shows "Music: None" and "Find music". Importing your own track is an unlabeled download glyph that only appears after Find music (`button[aria-label="Import music from your Mac"]`). The panel is 300 px of mostly empty white.

**Fix.**
- Add a "Music" row to the Edit list (beside "Sound", sound effects stay there). It opens the same panel with the search field already open and focused.
- Give the import glyph a text label, "From my Mac", always visible in that panel.
- Drop the Sound chevron (`button.tool-more[aria-label^="Audio"]`), since Music replaces it.

**Acceptance.**
- At 1440x900 on the Edit tab, a visible button with text exactly "Music" exists in the tool list (same column as "Zoom", x within 1 px of "Sound").
- Click it: `input[aria-label="Search free music"]` is visible and `document.activeElement` is that input. No "Find music" click needed.
- A visible button containing "From my Mac" exists in the panel and opens a filechooser (`page.waitForEvent('filechooser')`).
- `button.tool-more[aria-label^="Audio"]` count is 0.

### 3. Popovers stay on screen and off the lanes
**Problem.**
- The music popover opened after adding a track is 1.6 screens tall at its anchor: it is cut at y=900 and "Start the track at" cannot be reached (screenshot 16).
- A text block that spans the whole video (20 s) opens its popover at y=716 and loses the Size, Fade in and Fade out inputs (screenshot 40).
- The zoom popover (y=632 to 890) covers the Speed, Text and Sound lanes you want next.
- All three rest on the timeline, the area the user is working in.

**Fix.** One rule for the zoom, text and music popovers:
- Open upward when the space below is under the popover height, and clamp to `[8, innerHeight - 8]`.
- Keep each popover to at most 6 fields (music: volume, fade in, fade out, a "Start at" field, Remove).

**Acceptance.**
- At 1440x900, add a text (`.text-btn`, then the first menu item), a zoom (button "Zoom"), and music. For each popover (`[class*=pop]` anchored to the lane), `getBoundingClientRect().bottom <= 892` and `top >= 8`.
- Every `input` inside it has `getBoundingClientRect().bottom <= innerHeight`.
- The text popover on a full-length (0 to 20 s) block shows `input[aria-label="Fade out"]` fully visible.

### 4. The right-hand icon column stops moving and sits next to what it controls
**Problem.**
- During an export the progress ("4%") and a cancel X insert at the top and push every icon down 40 px (screenshot 32). After export, "Show in Finder" and "Copy to clipboard" appear above Export and push it another 40 px (screenshot 33), so a second click lands on the wrong icon.
- The column holds 11 icon-only buttons: Export, Versions, Review status (a dot), Saved (a dot or check), Skimming, Snapping, Undo, Light timeline, plus the two after-export icons. The two dots look alike.
- The four timeline tools (Skimming, Snapping, Undo, Light timeline) sit beside the video, 200 px from the timeline they control.

**Fix.**
- Export progress, Finder and Copy replace the Export button in its own slot (no height change).
- Move Skimming, Snapping, Undo and Light timeline into the transport row, right-aligned beside the Play button, above the timeline (there are 550 px of empty space there at 1440).
- Merge "Saved" into the title row: a small text "Saved" next to `.title-btn`.

**Acceptance.**
- Record `getBoundingClientRect().y` of `button[aria-label="Versions"]` and `button[aria-label="Export"]` before, during (poll `/api/export` state `running`) and after an export. All identical within 1 px.
- `button[aria-label="Snapping"]`, `"Skimming"`, `"Undo"` and `"Light timeline"` have `y` greater than the video stage bottom and less than the top of `.ptl`, and `x` greater than the Play button's right edge.
- The right column (`.side-icon` parent) contains at most 4 buttons at rest.

### 5. Lanes keep their order when you add things
**Problem.** The lane order is Zoom, Speed, Text, Sound when empty. Adding a text moves Text above Zoom (Zoom y 606 to 648). Adding music moves Sound to the top and shifts Text, Zoom and Speed down 42 px. Labels you were aiming at move under the mouse and the clip row stays put, so the layout reads as random.

**Fix.** Fixed lane order Zoom, Speed, Text, Sound, whatever has content. (Drag-to-reorder by the grip still works; the default order no longer depends on insertion.)

**Acceptance.** Read the y of `.ptl` lane labels (text "Zoom", "Speed", "Text", "Sound" in the label column) at rest, after adding a zoom, after adding a text, and after importing music. Order is identical (Zoom < Speed < Text < Sound) and each y matches its value at rest within 1 px.

### 6. Safe-area guides do not stack on the snap grid (known item)
**Problem.** While dragging text, 21 `.grid-line` elements (the 12 x 8 grid in `.box-grid`) plus `.safe-guides` (`[data-guide="title-safe"]`, `[data-guide="controls"]`) are visible at once (screenshot 40). It reads as a blueprint.

**Fix.** While `[data-safe-guides]` is present, show only the grid line a snap is currently holding (or the centre line when centred), not the full grid. Keep the guides as they are (frozen by test:youtube Y3).

**Acceptance.** Seed a text overlay and drag it with the mouse. During the drag, `[data-safe-guides]` exists and the count of `.grid-line` elements with computed `opacity > 0.05` and `display != none` is at most 2. At rest after the drop: `[data-safe-guides]` count 0 and visible `.grid-line` count 0.

### 7. Canvas ratios: all five visible, no inner scroll (known item)
**Problem.** At 1280x800 with Style, Canvas and More open, `.acc-scroll.more` has `clientHeight 136` against `scrollHeight 216`. The Gradient, Solid, Image row and the colour dots are cut off and need an inner scroll, while 400 px below the panel is empty (screenshot 41). The ratios 1:1 and 4:5 are hidden behind "More" in any case.

**Fix.** Show Auto, 16:9, 9:16, 1:1, 4:5 in one row (text and a small icon, 5 x about 56 px in 300 px). Remove the "More" disclosure. Remove the inner scroll cap on `.acc-scroll` for Canvas.
- Heads-up: `npm run test:youtube` check Y6 depends on `[data-ratios-more]` and is frozen. Removing it changes that check, so tell Ellie which check and why. A fallback that keeps the hook: keep the button, but remove the cap so the opened body grows the panel.

**Acceptance.** At 1280x800 and 1440x900, open Style then Canvas:
- Buttons with text "Auto", "16:9", "9:16", "1:1", "4:5" are all visible with no click on More.
- `document.querySelectorAll('[data-ratios-more]').length === 0` (or, in the fallback, the button exists and after clicking it every `.acc-scroll` has `scrollHeight - clientHeight <= 1`).
- The "Gradient" button's bottom is at most `.style-panel` bottom.
- No element in `.style-panel` has overflow auto or scroll with scrollHeight over clientHeight.

### 8. Deleting a clip is visible where Split lives
**Problem.** Cutting a middle section takes 6 steps, and the last (Delete key on a selected clip) is announced only in the clip tile's tooltip, which is a 5-line wall of text that opens in the corner (screenshot 02). Nothing visible says Delete exists.

**Fix.** When a clip is selected, the Edit list shows a "Delete" row (key hint) right under "Split". Shorten the clip tile tooltip to "Drag to move. Double-click for settings."

**Acceptance.** Click a clip tile in `.ptl-clip` after two Splits. A visible button with text "Delete" exists in the Edit list at x within 1 px of "Split". Clicking it reduces the `.ptl-clip` count by 1 and the total time label by that clip's length. With nothing selected, the button is absent or disabled. The tile tooltip is 60 characters or fewer.

## Not this pass
- Style: "Look" row shows the five colour looks (Warm, Soft film, Clean, Cool, B&W) as unlabeled dots with names only in a tooltip, while "None" has a text label. Show the selected look's name in the Look header.
- Style: "Canvas" holds the background but nothing is called Background. "Window" (padding, corners, shadow) vs "Frame" (browser, iPad, iPhone) is hard to tell apart. Rename ("Background", "Corners", "Device frame").
- Zoom chevron opens Auto zoom, while the Zoom label adds a manual zoom. Two meanings for one word.
- Text popover: the field and the stage hold the same string, and the popover field kept "Your text" after typing on the stage.
- Seeking by clicking a clip tile also selects it, so a following Delete removes the clip. (Undo exists.)
- Zoom pops over lanes with no on-video target. Preview shows the zoom only after playing, so adding it appears to do nothing.
- Browser frame fields: "Height 94" and "Y 0" have placeholder-style labels, "Y" unclear.
- Export finishing has no message saying where the files went. After export only a Finder icon.
- Export panel covers the top-right of the video while open (300 x 660 px at 1440x900).
- Empty lanes (Zoom, Speed, Text, Sound) carry no hint of how to add. Trim edge handles have no affordance at rest.
- Text menu (6 items) covers Split, Comment, Tools while open.

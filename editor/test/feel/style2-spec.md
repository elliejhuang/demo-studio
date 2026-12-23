# Style pass 2 — spec (Ellie, 20 Dec 2026)

Repo: /Users/elliehuang/Developer/demo-studio, app in `editor/`, branch `feat/control-panels` (PR #21).
Read first: `~/Desktop/Design/Inspiration/checks/jaezen/RULES.md` (J1–J27, D1–D18). Her screenshot of the timeline bug:
`/private/tmp/claude-503/-Users-elliehuang-Developer-demo-studio/b684268a-2278-4586-90ef-911c86b128e2/images/1.png`.
Main files: `src/Preview.tsx` (layout, timeline, frame/window rendering), `src/StylePanel.tsx`, `src/stylepanel.css`, `src/App.css`, `src/ui.tsx`, `src/AudioPanel.tsx`.

## Layout (both Edit and Style)
L1. Top row = [320px left column][video][icon column]. The video's size and position are identical in Edit and Style (≤1px), and equal to today's Edit size (the max size).
L2. The left column's top lines up with the video's top (±4px) and its bottom never goes past the video's bottom. The column's height = the video's height.
L3. The timeline shows in Style too (for scrubbing), the same timeline as Edit, below the top row, stretching from the left column's left edge to the icon column's right edge.
L4. Nothing sits below the timeline (today Audio and "Auto zoom settings" sit in a scroll area under it, Preview.tsx ~4976). The Audio panel (music, sounds) moves into the left column under Edit's "Sound" tool, and Auto zoom moves under Edit's "Zoom" tool, so neither looks isolated. No function is lost.
L5. No page scroll at 1440×900 or 1280×800, in either mode.

## Timeline
T1. Ellie: "don't cut off the purple line on the edge there" (see screenshot). The selected clip's purple outline and the purple playhead (line and knob) must never be clipped by any timeline container, at any edge, including at time 0 and at the end, light and dark timeline themes.

## Style sections: accordion
S1. Look, Canvas, Window, Frame (and Cursor when present) become an accordion: each is a header button with aria-expanded; exactly one open at a time; opening one closes the other. Section headers stay in the column; the open body sits under its header.
S2. Measured: the video is 396px tall at 1440×900 and 330px at 1280×800, so the column is that tall. All section headers stay visible inside the column at all times; only the open section's body may scroll, inside the column, never below the video's bottom. The page never scrolls.
S3. Every section with a Reset puts one small Reset text button at the bottom-right of its body, same style everywhere. Look, Canvas, Window and Frame each have one (Window is new).

## Frame
F1. No "Type" label. One segmented control: None · Browser · iPad · iPhone.
F2. Browser options sit under it with no "Browser bar" label: Tab title and Address (keep), the light/dark style as one small icon toggle button (aria-pressed, aria-label "Dark browser bar"), the profile picture as one small avatar button whose choices (none / colours / etc.) open in a popover (no always-visible colour dots or picture-colour row), Bar height as a small number field (input type=number, aria-label "Bar height", not a slider), and a new Y field (input type=number, aria-label "Browser Y offset", default 0).
F3. Placement: with Y = 0 the browser bar sits directly on top of the recording, touching it, not covering it (today it covers the top of the image). Y = −1 overlaps the recording by 1px, −2 by 2px, etc.; positive values leave a gap. Must match in export (find the export/render path that draws the browser frame and keep it in sync with the preview). Test hooks: the bar element has `data-frame-bar`, the recording media box has `data-frame-media`.
F4. Reset bottom-right (S3).

## Window
W1. Add a Reset (S3) that puts window settings back to their defaults.

## Canvas
C1. Solid: just the colour swatch and its hex code. No "Colour"/"Color" label.
C2. Gradient: two swatches side by side, no "From"/"To" labels. Remove the gradient angle control (new gradients use 135°; keep any stored angle).
C3. Image: no separate label.
C4. No leftover small labels in Canvas apart from the section header (Shape/Background segment controls may keep their visible option text).

## Look
K1. Remove the "Default" button and its menu. Instead each preset chip can be starred (a small star button, aria-label "Star <preset>", aria-pressed); the starred preset is what new projects start with (same storage the old Default used). Unstarring clears it.
K2. Remove the "Fades" heading. Fade in from black, Fade out to black and Film grain sit on one line as small on/off toggles (aria-pressed buttons or switches).
K3. Clean up the preset row so it doesn't look odd (the "None"/Reset/Default combination); Reset goes bottom-right (S3).

## Constraints
- Visible labels go, accessible names stay: every control keeps an aria-label (Colour, From, To, Type, Height, Picture colour, etc.). Only gradient Angle and the Default look menu leave `panel-baseline.json`, with a dated comment naming Ellie.
- Frozen size limits: `Preview.tsx` ≤ 5100 lines (it is 5087 now) and must not grow overall; any new src file ≤ 400 lines; `StylePanel.tsx` is new and capped at 400 (368 now). Put new code in new files (e.g. `FrameControls.tsx`, `LookControls.tsx`, `Accordion.tsx`), each ≤ 400 lines.
- F3 units: Bar height and Y are in recording/output pixels. One shared pure function computes the bar and media rects and is used by both preview and export. Add a unit test to `npm test` for Y = 0, −1, −2, +3.
- K3 note: Ellie's phrase about "none … only have cozy" is unclear: do not remove any preset. Checkable form: every preset chip fully visible, no truncation; no Default control; Reset bottom-right.
- Edit's video rect today: 1440×900 → x672 y16 w676 h396; 1280×800 → x624 y16 w564 h330. Keep these (±2px) in both modes.

## Keep
- Everything else in the frozen `npm run test:panel` stays true except checks Ellie's asks replace (section tabs → accordion; removed controls: gradient Angle, Default look menu). Say which check changed and why in a comment that names Ellie and today.
- polish, ramp, feel, `npm test`, build stay green (dark and `TIMELINE_THEME=light`).
- Never touch her dev server on port 5173. Tests run on 5190.

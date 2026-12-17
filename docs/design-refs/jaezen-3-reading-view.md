# Jaezen demo (j3): measurable UI and motion spec

Source: 19 frames at 1 fps, 1600px wide, about 1600x1130. All px values are at 1600px frame width unless stated. Frame-to-frame timing is only resolvable to about 1 s, so durations are [inferred].

## 1. Layout and spacing

- [observed] Desktop backdrop: blurred sage/olive botanical photo, visible on the right edge (x 1543 to 1600) and bottom-left.
- [observed] App window: x 62 to 1543 (inset 62px left, 57px right; 3.9% and 3.6% of width), y 67 to 1113 (top inset 67px, about 5.9% of height 1130; bottom inset about 17px). Window width is about 1481px (92.6% of frame).
- [observed] Traffic lights: centres at (80,84), (106,84), (131,84). Diameter about 14px, pitch 26px. Top-left inset is about 17px from the window edge.
- [observed] Normal-state content column: x 475 to 1130 (about 655px wide, 41% of frame, about 44% of window). Column centre is x 802, which matches the window centre (802). The column is horizontally centred.
- [observed] Heading "What is Ramp?" top at y about 240. That is about 173px below the window top, or about 15% of frame height.
- [observed] Split state (frame 18): main column x 323 to 935 (612px). Side note x 1024 to 1265 (241px). Gutter 89px. The two-column group is centred (group centre about 794 vs window centre 798).
- [observed] Close "x" glyph sits at x 451, about 24px left of the heading, at roughly 10px size and grey.
- [observed] Body line pitch 28px (lines at y 288, 316, 344, 372). Heading-to-body first-line pitch 40px. Paragraph break adds about 15px (last line 457, next paragraph first line 500 = 43px pitch).
- [observed] Side note line pitch about 22.5px (20 lines spanning y 318 to 792).
- [inferred] Base unit appears to be 4px (28, 40, 22.5 are not all 4-multiples, so treat as line-height ratios: body about 1.6, side note about 1.6).

## 2. Typography

- [observed] Single grotesk sans (Inter/Söhne-like). No serif, no monospace visible.
- [observed] Three text sizes in the main view, plus a footer label:
  - Heading: about 20px, weight about 500, near-black.
  - Body: about 17px, weight about 400, line-height about 28px (about 1.65).
  - Side note / callout: about 14px, line-height about 22.5px (1.6).
  - Footer "Claude Haiku": about 13px, grey.
- [observed] Size ratio body:side note is about 1.2. Heading:body is about 1.18.
- [inferred] Letter-spacing is default or slightly tight on the heading. No all-caps labels.
- [observed] Colours (approx): heading and body near-black (#1a1a1a to #333). Body text in the "highlight" passage turns blue (about #3d5b99). Side note in grey (about #6b6b6b), changing to blue (about #3d5b99) while streaming. Footer about #8f8f8f.
- [inferred] Contrast: #333 on white about 12:1. #6b6b6b on white about 5.3:1. Footer #8f8f8f about 3.4:1 (fails AA for small text; this is a point where the designer accepts lower contrast).
- [observed] No numerals in a monospace face. Numerals (e.g. "2019") use the same sans.

## 3. Colour

- [observed] Neutrals: window #FFFFFF. Page under the window is a light grey-green gradient (about #E8EBE4 to #F4F4F2). The window is not tinted.
- [observed] Accent 1: blue text/caret, about #3d5b99 and caret about #4a6fc0. Used for streaming or "active" text, not for buttons.
- [observed] Accent 2: highlight yellow-lime about #E4F83A, used as a text-highlight behind a selected phrase. Only saturated colour in the UI besides the blue.
- [observed] Traffic lights use the stock macOS red/yellow/green. Other chrome is grey.
- [inferred] Two accents total (blue for state/streaming, lime for emphasis/selection). Colour marks state, not decoration.
- [observed] Background behind content is flat white; no panel fills, no cards.
- [observed] During zoom and blur transitions the window takes on a grey gradient (about #E9E9E9 at top-left to #FFFFFF bottom-right), which is a "dimmed" state.

## 4. Shape and depth

- [observed] Window corner radius about 16 to 18px (outer). Circular glass lens in the zoom frames has radius about 370px (centre x about 90, y about 590).
- [observed] Click-feedback ring: about 60px grey circle around the cursor (frame 9).
- [observed] "+" add button beside the paragraph (frame 8/9): about 36px circle, hairline grey border, white fill.
- [observed] Window shadow: soft, large, grey, extending about 20 to 30px beyond the window edge on the left/bottom. Not a hard shadow.
- [observed] Glass lens (frames 7, 9, 13, 15): near-white radial gradient with a soft inner edge and a bright rim, a 3D-looking sphere. Shadow under it is soft.
- [observed] Callout panel has no border or background; it is separated only by whitespace (x gap about 100px from the text column).
- [inferred] Dividers: none visible.

## 5. Components

- [observed] Heading row: small grey "x" (dismiss) + heading. Minimal.
- [observed] Text paragraphs: plain text. Phrase highlight is a rectangle of lime fill (about 24px tall at 1x) that is not rounded.
- [observed] Side note / callout: plain text in a narrow column, a grey "x" top-right, and a text link "More" / "Less" at the bottom. No button chrome.
- [observed] Lens-TOC (left, frames 7, 9, 10, 18): a vertical rail of 6 to 7 horizontal dashes (lengths decreasing from about 56px to 24px, spaced about 22px apart in the lens) with a blue pill indicator (about 8x16px) to the left marking the current section, and the current item drawn black. It is a scroll-spy table of contents inside a glass lens.
- [observed] Visible controls per screen: about 2 (dismiss x and the link). Almost no toolbars or buttons.
- [observed] Cursor: standard arrow plus a fixed hand cursor at bottom-right (about x 980, y 1090) across frames. Likely a recording artefact, not a UI element.

## 6. Motion and interaction (inferred from frame sequences)

- [observed] Typing: caret is a 2px blue bar. Heading types character-by-character (frames 1, 14: "What is" then "What i"), then body appears in one or two chunks (frames 2, 15).
- [observed] Streaming text: body appears roughly line-by-line; in frame 2 the first two lines appear at once.
- [observed] Blur-in: after typing, the newly arrived paragraph is blurred and fades in (frames 4 to 5: blur about 4 to 8px, then sharp). The lens opens during the blur (frame 3).
- [observed] Lens entry: the circular glass lens slides/scales in from the left edge; in frame 3 its right edge is at x 455, in frame 4 it is partly off-screen. Entry takes about 1 to 2 frames (about 0.5 to 1.0 s [inferred]).
- [observed] Camera zoom: frames 9 to 13 show a scale of about 1.5x (body line pitch goes from 28px to about 42px) with the camera panned to the highlighted phrase. Zoom-out at frames 15 to 19 is a blurred motion transition.
- [observed] Highlight: lime fill sweeps in left-to-right over the phrase (frame 6 shows a partial fill, frame 7 full). Phrase fill appears after the cursor reaches it.
- [observed] Callout entry: the side note fades in with a blur at the first line (frame 11 to 12) and a slight vertical offset; text is drawn progressively.
- [observed] "More" expands the callout in place (frames 12 to 14): collapsed text is clamped at about 8 lines with a bottom gradient fade (lines 7 and 8 fade to transparent). On expand, the panel grows downward and the blur clears (frame 14 is still blurred, frame 15 sharp). "Less" collapses it.
- [observed] Hover: no visible hover state captured. The click ring (frame 9) suggests a press feedback of about 60px circle, grey, at about 15% opacity.
- [observed] Nothing visibly jumps. Transitions are blur + scale + fade.
- [inferred] Easing: ease-out for entry, ease-in-out for camera zoom. No overshoot or spring visible in still frames; bounce cannot be ruled out.
- [inferred] Stagger: paragraphs appear with small per-block delays (about 0.1 to 0.2 s), not per-word.

## 7. Video presentation

- [observed] Framing: app window centred on a blurred botanical backdrop. Window fills about 93% of width.
- [observed] Macbook menu bar appears in frame 19 (top 24px black). Not present otherwise, so the video crops it out (window starts at y 67).
- [observed] Zoom-ins on details (1.5x) to show the highlight and the callout, then zoom-out to full window.
- [observed] Pacing: about 19 s total. Cycles through: type question, answer, zoom to highlight, click, callout appears, "More", "Less", zoom out, loop back to type.
- [observed] Loop: frame 1 ("What is") and frame 14 ("What i") show the demo restarts.

## 8. The 10 most important rules (testable)

1. Content column is horizontally centred in the window within 2px (frame: centre 802 = window centre 802).
2. Body line-height is 1.55 to 1.7 of font size (observed 28/17 = 1.65); side note 1.55 to 1.7.
3. Only 3 text sizes per screen in a 1.15 to 1.25 ratio (heading 20, body 17, side note 14); footer label 13.
4. Only 2 accent colours: blue (streaming/active text) and lime (highlight). No others in the UI chrome.
5. Neutrals are untinted white (#FFFFFF) and near-black; grey only for secondary text (contrast at least 4.5:1 for body-size text; footer may be lower).
6. Window corner radius 16 to 18px; traffic-light diameter about 14px with 26px pitch.
7. Visible interactive controls per screen: 2 or fewer (dismiss x, expand link) plus an optional scroll-spy rail.
8. Motion uses blur + fade + scale only; no hard cuts, no jumps, no spring overshoot visible.
9. Text streams in and blurs in (blur 4 to 8px to 0); the newly typed caret is 2px wide and blue.
10. Camera zooms 1.5x on the highlighted detail, then returns to 1.0x; zoom is eased and takes about 1 s [inferred].

## What I cannot tell from still frames

- Exact durations and easing curves (1 fps capture).
- Hover and focus states.
- Whether the lens TOC is scroll-linked or hover-driven.
- Exact font family and weights (sans, weight inferred).
- Whether the zoom is a true camera move in the video editor or a zoom in the app.

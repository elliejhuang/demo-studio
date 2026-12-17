# Recent inspiration references: UI and motion analysis (non-Jaezen)

Source: /private/tmp/claude-503/s/956129518760/scratchpad/frames/ (a1-a6 = video frames, s = stills).
All 38 images were read.

Conventions:
- Px values are at a 1600px-wide frame unless marked "native". Websets stills are 1815px wide native (x0.88 gives 1600-equivalent).
- [observed] = read directly from pixels in the stills. [inferred] = derived from several frames or from typical values.
- Frame rates: a1-a4 are 2 fps (0.5 s between frames). a5 and a6 are sampled every 2 s. Durations below are inferred ranges, not measured.
- Font names are descriptors ("serif like Libre Baskerville", "grotesk like Inter/Geist"), not confirmed families.

---

## G1. Case-study header template (a1 poker coach, a4 Notion Custom Agents)

**What it is.** A long-form case-study cover: a square-cornered media panel with a looping product animation, then a serif headline. The Notion version adds a three-column meta row (Collaborators / Timeline / Scope).

**Layout (1600 frame)**
- [observed] a1 media panel x 209-1306 (w 1097, about 68.6% of frame), y 50-783 (h 733). Aspect 1.50 (3:2). Corners are sharp (radius 0).
- [observed] a4 media panel x 277-1321 (w 1044, 65%), y 30-851 (h 821). Aspect 1.27 (about 5:4). Sharp corners.
- [observed] a4 meta row columns at x 277, 631, 985 (stride 354). Meta label y about 984, value y about 1012.
- [observed] a1 headline baseline near y 865, left edge x 209 (same as panel). a4 headline left edge x 277.
- [inferred] Vertical rhythm: panel bottom to headline top about 40-50 px.

**Type**
- [observed] Headline: serif (Libre Baskerville-like), regular weight, dark slate. Cap height about 28-30 px, so size about 40 px (inferred), line height about 1.1.
- [observed] Chat body text in a1 is grotesk sans (DM Sans-like), about 18-22 px, weight 400.
- [observed] Meta labels: grey (#7A7F88), about 15 px. Values: dark (#262B33), about 16 px.

**Palette (approx)**
- Page bg #F2F2F2 with fine grain noise. Headline #262B33.
- a1 media panel #E3E1EA (lavender-grey) with a soft purple radial glow (#C9B6F0 at about 30% opacity) in the middle.
- a1 spade tile #D0C4F0, spade glyph #6A45D0.
- a1 chat table header #CDBEF3; rows #F0EFF5 / #E9E8F0 alternating.
- a1 input card background #F4F3F8 with lavender placeholder chips #D9CFF5 (text #5D3FD3).
- a4 dark stage #3C3C3C; light stage #F2F2F2; pale blue stage #C3D6E4; action blue #1A8CDD; avatar blue #6CA6E3.

**Radii and shadows**
- [observed] Spade tile radius about 24 px (1600 frame). Hand-history card radius about 16 px with a soft shadow (about 0 8 24 rgba(0,0,0,0.08), inferred). Chat table outer radius about 8 px.
- [observed] a4 input pill radius about 36 px (h 344 px). Send circle 80 px diameter.

**Motion**
- [observed] a1 sequence: spade tile (frame 1) → chat response with table (frames 2-3) → hand-history input card (frame 4). Each beat is about 0.5-1 s apart in the stills.
- [observed] a1 frames 2 and 3 differ by about 4-5 px vertical drift and a fade in the glow. This reads as a settle or float, not a cut.
- [observed] a4 sequence: prompt typed in a dark pill with a word highlight ("answer" lights up blue) → the pill morphs into a light card with a lightbulb avatar and two grey skeleton bars → empty state "+ Create your agent" fades in.
- [inferred] Stage change about 0.5-1.0 s with ease-out. Total clip under about 2-3 s in the samples.

**Five testable rules (G1)**
1. Headline font is a serif with size 36-44 px at 1600 width, and its left edge aligns to the media panel's left edge (+/-2 px).
2. Media panel corner radius is 0 for the case-study cover, and its aspect ratio is 1.50 +/- 0.03 (a1) or 1.27 +/- 0.03 (a4).
3. Media panel width is 60-70% of the 1600 frame width.
4. A meta row, when present, has three equal-stride columns (stride about 354 px at 1600) with a grey label above a dark value.
5. Each animation stage transition is <= 1.0 s, and during a fade-in an element moves no more than about 6 px vertically.

**Cannot tell from stills:** exact duration, easing curve (spring vs bezier), whether the glow is animated, font family confirmation, shadow values, and what happens after frame 4.

---

## G2. Phone "Holdings" accordion walkthrough with camera pull-back (a3)

**What it is.** A 9:41 iOS-style phone (dark UI) on a blue sky gradient panel. The screen shows a Holdings list with a segmented allocation bar and accordion rows. A tap indicator ring shows where the user taps. The camera pulls back and pushes in.

**Layout (1600 frame, a3 f1-f2 scale)**
- [observed] Stage panel x 234-1469 (w 1235), y 47-973 (h 926), radius about 40 px. Sky gradient top #1C54A0 to bottom #A7BED8.
- [observed] Phone in f1-f2: x 563-1143 (w 580), top y 105. Screen inset about 16 px. Dynamic island at top centre.
- [observed] Phone in f3-f6 (pulled back): w about 330 (scale about 0.57 of f1). Phone in f7 zoomed in: w about 980 (about 1.7x).
- [observed] Allocation bar: x 593-1107 (w 514), y 357-401 (h 44), 6 segments (5 + green tail), gap about 3 px, radius about 6 px.
- [observed] Accordion rows: text left x 634, percent right-aligned x 1061, chevron circle x 1075-1105 (about 30 px diameter). Row pitch 80 px. Hairline divider between rows.
- [observed] Detail card: x 593-1105, radius about 16 px, bg #141414-ish. Row inside: label left, value right, dividers.

**Type**
- [observed] "Holdings" title: grotesk, semibold, about 28 px in f1 scale, white.
- [observed] Row labels: medium weight, about 18 px, white. Percent: regular, about 17 px, #C8C8C8.
- [observed] Description: regular, about 16 px, #BDBDBD, line height about 28 px.
- [observed] Net return "+0.62% (all time)": green (#3FD17F-ish), about 18 px.

**Palette (approx)**
- Phone screen #000 / #0A0A0A. Detail card #141414. Primary text #FFFFFF. Secondary text #9B9B9B.
- Selected segment #6B8FE0 (light blue). Unselected segments #151C2B / #0F1624 (navy-black). Green tail segment #1F4A2C.
- Chevron circle #1E1E1E with white chevron.

**Radii and shadows**
- [observed] Phone bezel with large soft drop shadow (dark, about 0 30 60 rgba(0,0,0,0.35), inferred). Stage panel radius about 40 px.

**Motion**
- [observed] Tap ring: about 78 px diameter at 1600, white stroke about 2-3 px with a translucent fill, sits on the tapped control (chevron f1, percent area f2).
- [observed] Selection sync: the allocation-bar segment matching the open row turns light blue (#6B8FE0); the others stay navy. f1 segment 2 lit, f2 segment 1 lit, f3 segment 3 lit, f4 segment 4 lit, f5 segment 1 lit.
- [observed] Accordion: one row open at a time (f3 EAFE open, f4 Global factor open, f5 U.S. open). Opening reveals the detail card under the row; the chevron flips from down to up.
- [observed] Camera: f1-f2 close-up (phone about 580 px wide). f3-f6 pulled back (phone about 330-360 px) with the background blur and clouds more visible. f7 push-in (phone about 980 px).
- [inferred] Expand/collapse about 250-350 ms, ease-out. Camera move about 0.6-1.0 s, with the phone scaled through a single transform (no re-layout).

**Five testable rules (G2)**
1. Only one accordion row is expanded at a time (open another row, the first one collapses).
2. The allocation-bar segment whose index matches the open row is the only segment at the highlight colour (#6B8FE0 +/- 10 per channel), and it changes when the open row changes.
3. Chevron rotates 180 degrees on expand, over 200-350 ms.
4. The camera pull-back scales the phone to about 0.55-0.6x and the zoom-in to about 1.6-1.8x, with the stage background blur increasing during pull-back.
5. The stage panel has a 40 px radius and a vertical gradient from about #1C54A0 (top) to about #A7BED8 (bottom).

**Cannot tell from stills:** exact camera easing, timing between accordion tap and camera move, whether the blur is a real blur or a pre-rendered image, the actual font, and exact shadows.

---

## G3. Hover-indent list, "Work" (a5 "Smooth interaction")

**What it is.** A plain list of work entries (name left, year right), with a section heading and a muted "View all" link. Hovering a row indents it, reveals a chevron, and dims its siblings.

**Layout (1600 frame, a5 crop)**
- [observed] Heading "Work" at x 83, y about 110, about 38 px, dark #111.
- [observed] Heading rule x 83-1280, y 157, 1 px, #DCDCDC.
- [observed] Rows: pitch 95 px (rules at y 252, 347, 442, 537). Row text left at x 101 (resting). Year right edge x 1279.
- [observed] "View all" at x 102, y about 585, muted grey.
- [inferred] If the capture is 2x (likely for a screen recording), CSS row height is about 47-48 px and text about 19 px.

**Type**
- [observed] Row names: grotesk regular (Inter-like), about 38 px at 1600 (about 19 px CSS if 2x). Year: same size, grey #8F8F8F.
- [observed] "Work" heading: same family, regular or medium.

**Palette (approx)**
- Bg #F5F5F5. Hovered row text #333 to #111. Resting rows #3A3A3A (f1) and #333 (f10). Dimmed siblings #BDBDBD (about 30-35% of the active colour).
- Dividers #DCDCDC, 1 px. Year and "View all" #8F8F8F / #A0A0A0.

**Radii and shadows:** none. Pointer is a macOS hand cursor (screen recording).

**Motion**
- [observed] Hover on a row: title slides right, from x 101 to about 150-153 (about +50 px) on a fully hovered row. A chevron (›) appears at x 104-121, left of the title.
- [observed] Intermediate positions seen: title x 130 (f2), x 120 (f8), x 110-115 (f9). So the slide is continuous and eased, not a snap.
- [observed] Siblings dim at the same moment the hover starts (f2-f7, f8-f9). Dim applies to all non-hovered rows, including "View all".
- [observed] Hover ends (f10): every row returns to x 101 and full colour. Hover on the heading does nothing.
- [observed] Hover on "View all" moves the link to x 110-138 with a chevron (f7). Its offset is smaller than a row's.
- [inferred] Slide and dim about 200-300 ms, ease-out. No stagger seen; all siblings dim together.

**Five testable rules (G3)**
1. Row pitch is 95 px at 1600 width (or 2x equivalent), with 1 px dividers between rows and a flush-right year column.
2. On hover, the row title's left offset increases by 40-55 px from resting, and the row shows a chevron at its left.
3. While any row is hovered, every other row's text colour is at most about 35% of the hovered row's contrast (for example #BDBDBD vs #333).
4. On hover exit, the offset and colour return to resting in <= 300 ms, and no row keeps a stale state.
5. Hover transitions are continuous (intermediate offsets are visible), with no step change in one frame.

**Cannot tell from stills:** actual durations, whether dim uses opacity or colour, the exact easing, keyboard focus style, and whether the chevron fades or slides.

---

## G4. Card-deck "Shuffle" (a6 tweet video, 1600 frame)

**What it is.** A profile card (character persona with two action buttons) stacked on colour slabs. A black pill "Shuffle" button sends the top card to the back. The clip is a tweet embed showing a screen recording, ending in a countdown overlay.

**Layout (1600 frame, tweet embed)**
- [observed] Video frame x 68-1497 (w 1429), y 87-714 (h 627), radius about 24 px, 1 px border #8FA6A6-ish.
- [observed] Card: x 557-1004 (w 447), y 278-478 (h 200). Aspect about 2.2:1. Radius about 24 px.
- [observed] Stack slabs under the card: each about 6-7 px tall, offset down, in colour order cyan, orange, green, purple, then black at the back (about 30 px total).
- [observed] Card internals: top row label (small caps, grey) at y 315 left and time with alarm icon right; avatar 50 px circle at x 587-637, y 342-392; name about 22 px bold at x 647; status line with green dot (6 px, #2EE06C) at y 379; buttons y 412-451 (h 39). "Hire Me" x 587-775 (w 188), dark #252525 with outline icon; "Send Telegraph" x 787-975 (w 188), orange-red #D24B1E. Button gap 12 px, radius about 8 px.
- [observed] Shuffle pill x 731-832 (w 101), y 546-588 (h 42), radius 21 (full pill), bg #111, white label about 15 px with shuffle icon.

**Palette (approx)**
- Video stage bg #F4F4F4. Joker card #141414. Moriati card cyan #14B5D6. Slab colours: cyan #14B5D6, orange #E0461D, green #5DBB47, purple #9B7FE0, black #111.
- Status dot #2EE06C. Button orange-red #D24B1E. Recording overlay scrim about #474747 (dark grey).

**Motion**
- [observed] Shuffle: f1 at rest (Joker top). f2 mid-flight: the top card is tilted about -8 to -10 degrees and raised about 190 px, and the next card (cyan) is in place beneath it. f3 settled with cyan on top and the slab stack re-coloured (Joker now at back). f4 cyan top, black slab visible at bottom, pill slightly scaled up (about +1.5%, x 728-834 vs 731-832) as a hover state.
- [observed] Cursor sits on the Shuffle pill in f1-f2 and moves off in f3-f4.
- [observed] f5 (0:19) shows a countdown overlay "Recording will start in 1" over a grey scrim. This is screen-recorder chrome, not app UI.
- [inferred] A full shuffle takes about 0.6-1.0 s (a single mid-flight frame was caught). Ease: the card lifts and tilts, then drops to the back of the stack (ease-in-out or spring with slight overshoot, cannot confirm).

**Radii and shadows**
- Card and buttons radius 8-24 px. Pill fully rounded. Soft card shadow visible under the stack (inferred).

**Five testable rules (G4)**
1. Shuffle sends the top card to the back of the stack; the next card becomes top (the stack order rotates by one).
2. The card's visual stack shows 4-5 colour slabs offset 6-7 px each, in the same order every time for a given stack.
3. Shuffle transition completes in <= 1.0 s, with the top card rotated through a tilt of about 5-10 degrees at its midpoint.
4. The shuffle button is a black full pill (radius >= half its height), 101 x 42 at 1600, with a white label and a leading icon.
5. Any countdown or recording overlay is excluded from the exported video (no "Recording will start in" text in the output).

**Cannot tell from stills:** exact tilt curve, spring vs bezier, number of slabs in a longer loop, whether the button is pressed with a depth animation, and the 2 s gap between frames.

---

## G5. Product tiles with progress and connector mapping (a2 Exa/Warp grid, s Websets stills)

**What it is.** A 2x2 product-showcase grid. Left: an Exa "Webset" flow (blue gradient, an input modal, a progress pill, a column-mapping modal, a "Map your webset output" popover with a curved connector). Right: a Warp terminal/code-diff tile and an "Answer" source panel on a blurred photo. The Websets still shows the same mapping UI at full product size.

**Layout (1600 frame, a2)**
- [observed] Grid: left column x 87-814 (w 727); right column x 828-1557 (w 729). Gutter 14 px. Tile top y 25.
- [observed] Exa tile: y 25-717 (h 692). Caption row "Exa" (left, bold) and "Product, 2025, San Francisco" (right, grey) at y 752. Caption left edge aligned to tile.
- [observed] Warp tile: y 25-598 (h 573). Caption at y 632. Blurred-photo tile starts at y 684.
- [observed] Webset Input modal x 281-622 (w 341), y 120-625 (h 505). White, radius about 8 px.
- [observed] Webset Output modal x 256-647 (w 391), y 107-635 (h 528). Field label cells x 272-447 (w 175) with grey bg; input x 455-629 (w 174). Row pitch 32 px with 8 px gap (40 px pitch in native Websets still).
- [observed] Progress pill x 221-681 (w 460), y 1044-1136 (h 92), radius about 16 px, bg #1D1C1A. Ring diameter about 56 px, stroke about 5 px.
- [observed] Warp sidebar x 961-1125 (w 164). Code font monospace about 13 px, line pitch about 18 px. Line numbers muted, pink removed-line bg, mint added-line bg.
- [observed] Websets native still (1815 wide): left sidebar 108-326 (w 218), top bar h 40, Webset Output card x 804-1260 (w 456), y 238-852 (h 614). Field rows at 40 px pitch, label cells #E3E5E4 (w 204), input w 194, input border #D0D0D0, radius about 4 px.

**Palette (approx)**
- Exa gradient: top #0000E0 (saturated blue) to #000 at top-right, mid #3B73E8, bottom-left light #B9D0F5.
- Exa modal white #FFFFFF; label text #111; chip bg #DDEBFB with text #2F6FD0; "+ Custom" chip outline.
- Exa primary blue (Map popover button) about #2D5BE3. Connector white (#FFFFFF), stroke about 3 px.
- Progress ring green #2ECC71-ish; pill bg #1D1C1A; scraping label #9A9A9A; count text #FFFFFF.
- Warp tile bg #F3EEFB (lavender) with purple dash/plus pattern (#B58BE8). Code diff: removed #F8D4D4, added #D6EFD9.
- Websets bg #F6F7F5 with flow-field line glyphs (grey-green #9AA59B). Add Enrichment button blue #3D6BF2.

**Radii and shadows**
- Exa modals radius about 8 px, soft shadow. Progress pill radius about 16 px. Websets output card radius about 6 px, soft shadow.

**Motion**
- [observed] Progress counter advances through the clip: 261/897 (29%), 451/897 (50%), 672/897 (75%), 862/897 (96%), 877/897 (98%). Ring percent always equals round(count / 897 x 100). Check: 261/897=29.1, 451/897=50.3, 672/897=74.9, 862/897=96.1, 877/897=97.8.
- [observed] Input modal fields fill in sequence across frames: "A|" (typing) → "After January 14, 2024" → mapping fields filled one by one (event_title first, then description and so on).
- [observed] Connector: a white curved line from a small square node (about 10 px, at x 227, y 390 in the Exa tile) draws toward the modal over about 0.5 s (partial curve in f2, longer curve in f3).
- [observed] Sources panel count rises 0 → 4 → 5 as the query runs; the chevron on source 2 rotates to down (expanded quote below).
- [inferred] Progress updates are about 0.4 s apart in the sampled frames, so the counter is driven by timeline code, not real network data. Connector draw about 400-600 ms.

**Five testable rules (G5)**
1. Tile grid: two columns with a 14 px gutter at 1600 width; captions sit 30-40 px under each tile.
2. Progress pill percent equals round(count/total x 100), and the ring's visual fill matches that percent (+/- 1%).
3. Mapping rows use a 32 px pitch with an 8 px gap at 1600 width (40 px pitch at native 1815), label cells grey and inputs white with a light border and radius <= 4 px.
4. Connector curves are drawn over <= 0.6 s and end at the modal's left edge (no jump).
5. Code diffs use a red-tint removed line and green-tint added line, with a monospace font and about 18 px line pitch at 1600 width.

**Cannot tell from stills:** real durations, ease of the counter (linear vs stepped), whether modal fields type character by character, the exact shadow, the font families (monospace in Warp likely a code font; Exa UI looks like Inter), and whether the grid animates on scroll.

---

## G6. Editorial footers (s: Nexera and Navvatic screenshots)

**What it is.** Two tweet screenshots of footer designs: Nexera (cream paper, engraved navy illustration, mono type) and Navvatic (royal blue, painted car illustration, sans type). Both are static references; no motion is visible.

**Layout**
- [observed] Nexera card (814-wide image): x 27-803 (w 776), y 37-474 (h 437), radius about 10-12 px. Link columns at x 381, 491, 593, 703 (stride about 105). Headings top y about 90. Link rows pitch about 19 px.
- [observed] Nexera hairline at y 203 (about 38% down the card). Copyright and "Made with" row below. Illustration fills the bottom about half of the card (y 260-474).
- [observed] Navvatic card (811-wide image): x 35-811 (w 776), y 32-552 (h 520), radius about 12 px. Link columns at x 378, 483, 589, 694 (stride about 105). Hairline about 40% down. Illustration fills about the bottom 55%.

**Type**
- [observed] Nexera: monospace (IBM Plex Mono-like). Logo "Nexera" bold mono about 22 px, navy. Headings bold mono about 13 px, navy #1E3A6E. Links about 11-12 px, #2C3E6B. Copyright about 11 px.
- [observed] Navvatic: grotesk sans (Inter-like). Logo about 18 px white with an X-like mark. Headings about 12 px, light blue-white. Links about 11 px, #C7D0FF-ish.

**Palette (approx)**
- Nexera: paper #F1EAD4 with grain; navy #1E3A6E; orange-tan tree accent #D98A2B; red heart accent #D9453B.
- Navvatic: royal blue #2A3DB5 with paint grain; car #D65A2A; golden field #E8A23A; sky #3F5BD0.

**Radii and shadows:** card radius about 10-12 px. Nexera's floating icon button (56 px dark circle #2B2B2B) is a screenshot UI element, not part of the design.

**Motion:** none visible. Stills only.

**Five testable rules (G6)**
1. Footer uses a four-column link grid with a 105 px column stride at 1600 width and headings in a bolder weight than links.
2. A 1 px hairline separates the link block from the copyright row, at about 38-40% of footer height.
3. Illustration or painted artwork occupies the bottom 45-55% of the footer and is clipped to the card radius (10-12 px).
4. Footer text colour stays at least 4.5:1 contrast against its background (navy on cream, light on royal blue).
5. Footer palette uses at most one accent colour besides its base colours (Nexera: orange tree; Navvatic: orange car).

**Cannot tell from stills:** whether the artwork animates, real fonts (mono and grotesk descriptors only), the exact hairline opacity, responsive behaviour, and hover states.

---

## What cannot be determined from these stills (applies to all groups)

- Animation durations and easing curves (2 fps and 2 s sampling; only one mid-transition frame per clip).
- Spring vs bezier, stagger amounts, and interrupt behaviour.
- Exact shadows, blur radii, gradients, and grain textures.
- Hover and focus states beyond those visible in a5 and a6.
- Real font families and weights (descriptors given only).
- Audio, timing synced to audio, and export settings for the source videos.
- Whether a3's camera zoom is a real transform or a pre-rendered cut.

## Cross-group rules for a video-editor UI and exported demo videos

1. Motion durations for UI transitions fall in 200-600 ms with ease-out; camera/scene moves fall in 0.6-1.0 s.
2. Counters and progress rings derive from a single source number (percent = round(count / total x 100)).
3. Lists and accordions open one item at a time, with the chevron rotating 180 degrees.
4. Hover states indent or dim siblings; they never leave a stale state after pointer exit.
5. Exported videos exclude recorder chrome (countdowns, scrims, "Recording will start in").
6. Case-study covers use sharp-cornered media panels with a serif headline aligned to the panel's left edge.

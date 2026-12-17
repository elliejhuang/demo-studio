# Jaezen j1 frame analysis (Glass / "Your Glass" AI inbox demo)

Source: 18 frames at 1 fps, 1600px wide (f_001 to f_018). All px values are estimates read from the JPEGs (about +/-2px at 1600 width, +/-0.1% for fractions). Tags: [observed] = visible in frames; [inferred] = deduced from frame sequence or typical practice.

Frame geometry used as the reference: the app window sits inside a 1600px frame. Window outer edge at f_001: x 117 to 1490, y 70 to 1113. So window width = 1373px (85.8% of frame), height = 1043px (65.2%).

## 1. Layout & spacing

- Video letterbox: black bars x 0 to 46 and x 1560 to 1600 (46px = 2.9% each side) [observed]. Background behind window: blurred sage/grey wallpaper [observed].
- Window chrome: no visible title bar in the app frames (only the macOS menu bar in f_016/f_017). Window corner radius ~16 to 18px [inferred from rounded corners].
- Sidebar: x 117 to 368 = 251px wide (15.7% of frame, 18.3% of window). Nav rows at y 98, 132, 166, 200, 234 = 34px pitch [observed]. Selected row fill y 83 to 114 (31px tall), inset ~8px from sidebar edge [observed].
- Sidebar section gap: "Q1 board prep" row at y 280, "Pinned" label at y 356 (76px from nav bottom) [observed].
- Main panel: x 369 to 1487 (1118px). Top toolbar icons at y 97, sidebar-toggle at x 394, "Chat" pill top-right x 1399 to 1462 at y 97 [observed].
- Main content column: x 655 to 1198 = 543px wide (33.9% of frame, 48.6% of main panel). Centered within main panel [observed]. Center x of column = 926.5; center of main panel = 928. So column is centred within ~1px.
- Greeting baseline area: "Good evening, Jayson." at y ~226 [observed].
- Composer ("Work on anything"): x 656 to 1198 (543 wide), y 266 to 358 (92px tall) [observed]. Inner padding: placeholder starts x 670 (14px from left edge), plus button at y 333 (left x 684). Send arrow circle at x 1168 (right edge 1183, so ~15px inset).
- Filter chips row: y 403 to 433 (30px tall). Chip x-ranges: General 656-730, Glass 737-798, Design 806-875, Diego 884-946, "..." circle 956-986 (30x30). Inter-chip gap ~7 to 8px [observed].
- Feed cards: x 656 to 1198 (543 wide). Card header y 450 to 493 (43px). Card gap: card 1 bottom y 833, card 2 top y 849, gap = 16px [observed].
- Inside card: user message bubble x 701 to 1181 (inset 45px from card left, 15px from card right) [observed]. Bubble padding ~12px vertical, text line-height ~18px [inferred from 2-line bubble 508 to 560 tall ~52px].
- Chart block inside card: x 701 to 1181, y 650 to 775 (125px tall). Bar rows pitch 25px (y 675, 700, 725, 751) [observed].
- Action buttons row: y ~790 to 818 (28px tall buttons), right-aligned to x 1181 [observed]. Button gap ~8px [observed].
- Detail (Inbox) view split: list column x 380 to 700 (320px = 20% of frame); 1px divider at x ~711; detail column x 712 to 1487 [observed].
- Segmented tabs ("Needs you 4 / In progress 2 / Closed 1") y 146 to 168 (~22px pill), first at x 387 to 472 [observed].
- List row height: rows at y 189 to 243 (~54px per row with two lines), selected row fill x 380 to 700, radius ~8px [observed].
- Detail title "Reply to Maya about the CFO summary": x 813 start, y 186 center; detail content column x 813 to 1384 (571px = 35.7% of frame) [observed].
- Reply-to-steer bar (bottom of detail): x 870 to 1327 (457px wide), y 1050 to 1090 (40px tall, pill) [observed].
- Spacing rhythm: values seen are 6, 7-8, 12, 14-15, 16, 22, 25, 30, 34, 43, 54, 92. Best fit is a 4px base with 8/12/16 as the working steps, and 2px used for hairlines [inferred].
- Alignment: card header text, bubble left edge and composer left edge all align to the same column (x 656 / 701 offset); chip row starts at the column's left edge (x 656) [observed].

## 2. Typography

- Family: a neo-grotesk sans with tight, near-neutral letterforms (looks like Inter / Söhne-class) [inferred; cannot confirm font from JPEG].
- Sizes (estimated at 1600 frame scale; in f_015 the zoom is ~2.37x so 1600-frame px divided by 2.37 gives the same numbers):
  - Greeting: ~26 to 28px, regular/medium, near-black [inferred from cap height ~19px].
  - Detail title: ~22px, medium (500) [inferred].
  - Card titles, sidebar items, chip labels, button labels, body copy: ~13 to 14px, regular (400) [observed, x-height matches].
  - Chart labels and secondary metadata ("40m", "12m ago", "+7%"): ~11px, grey [observed].
  - Smallest meta (the "1d", "Alpha" badge): ~10 to 11px [observed].
  - Distinct sizes visible per screen: 4 to 5 (28, 22, 14, 13, 11). No size between 14 and 22 appears [observed].
- Weights: primarily 400, with 500 for titles and the selected tab. No bold (700) visible anywhere [observed].
- Tracking: looks neutral to slightly tight on the large title (~-0.01em) [inferred].
- Line height: body ~1.35 to 1.4 (bubble line spacing 18px at 13-14px) [inferred].
- Colours (approx): primary text #1C1C1A on background #FBFAF6 => contrast ~16:1. Secondary text (metadata, "Awaiting action", placeholder) #8E8D88 on #FBFAF6 => ~3.4:1 [inferred from grey value]. Placeholder "Work on anything" ~#A9A8A3 (~2.3:1, below WCAG) [inferred].
- Numerals: chart values (+7%, -6%) right-aligned in a fixed column, same font, no monospace visible [observed]. Hint of tabular figures but not confirmed.

## 3. Colour

- Background (main panel): warm off-white ~#FBFAF6 [inferred from render; a slight cream tint, not pure white].
- Sidebar background: very slightly darker/greyer ~#F3F2EE [inferred].
- Divider/inner-card background: ~#F1F0EC (user bubble and chart blocks) [inferred].
- Window border and composer: pure white-ish #FFFFFF or #FEFEFD with hairline border ~#E6E4DE [inferred].
- Primary CTA: saturated lime-yellow ~#E8FF4A (Send, Send to owners, Create readout, Post update) [observed; hue/value estimated].
- Chart data: pale blue ~#9DB7EA for positive bars; neutral grey ~#A3A2A0 for negative bars; dark tick marker ~#1E1E1C at target position [observed].
- Brand/app accents: Gmail red/multicolour logo, Slack multicolour logo (third-party marks, not design tokens) [observed].
- Accent count: 1 saturated UI accent (lime) + 1 data accent (blue) + neutrals. Two accent hues total, plus third-party logos [observed].
- Neutrals are warm-tinted (cream background, warm grey text) rather than cool grey [inferred].
- State vs decoration: blue dot (~6px, #3F6FD6-ish) marks unread/needs-you state in the list [observed]; grey "Closed" and "Done" states drop saturation [observed]. Colour is not used for decoration in the panels; it is used on the CTA and the chart data [inferred].
- Background treatment: flat cream panel, no gradient, no texture. The only texture is the blurred wallpaper outside the window [observed].

## 4. Shape & depth

- Radii (estimated):
  - Window outer: ~16 to 18px [inferred].
  - Feed cards and composer: ~16 to 18px [observed visually at 1600 width].
  - Inner bubbles, chart blocks, inbox detail email box: ~12px [observed].
  - Sidebar selected row, list selected row: ~8px [observed].
  - Pills (chips, buttons, tabs, reply bar, "Chat" pill, "..." circle): full pill (radius = height/2) [observed].
  - So the radius set is about {8, 12, 16 to 18, pill}. Four values, three non-pill.
- Borders: 1px hairline, roughly #E6E4DE on cream, about 8 to 10% black alpha [inferred]. Chips have a 1px border; selected chip has a filled grey background (#EAE9E4) with no border change [observed].
- Dividers: 1px hairline between list and detail (x 711) and between card header and body (y 493 region) [observed].
- Shadows: very soft and low-opacity. Composer and cards show only a faint lift at the edge; the window has a soft outer shadow over the wallpaper [observed at edges; exact values inferred]. Estimated shadow: blur 16 to 32px, y-offset 2 to 8px, opacity 4 to 8% [inferred]. Single layer (no hard second shadow visible).
- Glass/blur: the window background is not frosted; the wallpaper is blurred behind the window (video effect) rather than backdrop-filter in the UI [inferred]. Blur is applied to whole frames during transitions (see f_012).
- Layers: at most 2 elevation levels visible: the window (lifted off wallpaper) and cards (flat on cream with hairline). No nested shadows [inferred].

## 5. Components

- Sidebar nav item: icon (~14px) + label 13px, row 31px tall, no border, selected = grey fill. [observed]
- Filter chip: pill, 30px tall, 1px border, label 13px. Selected = darker grey fill, same border. [observed]
- Feed card: white-ish panel, 16 to 18px radius, 1px hairline, header row (app logo 16px + title 14px) 43px tall, body padding ~12 to 15px. [observed]
- User message bubble: grey (#F1F0EC) rounded rectangle, left-aligned under the agent avatar, no tail. [observed]
- Agent avatar: small rounded square ~22px with two-dot face glyph in light grey, sits at the bottom-left of the body. [observed]
- Field (email "To" row): 1px outlined rounded box, 34px tall, label "To" in grey then value 13px. [observed]
- Textarea (email body): outlined box with resize grip bottom-right, 13px body, ~18px line height. [observed]
- Action buttons: three per card max: "Done" (ghost, check icon), "Steer" (ghost, pencil icon), primary (lime fill, rightmost). Ghost buttons have a 1px border or grey fill. [observed]
- Tabs (inbox): segmented, 22px pill, selected = grey fill, count in same weight [observed].
- List row: two lines (title 13px medium, preview 12px grey), right meta 11px grey. Selected = light grey fill. [observed]
- Chart (inline bars): row = label (left, 11px grey) + track (6 to 8px tall, rounded ends) + value (right, 11px). Positive = blue, negative = grey. Dark vertical marker on each track. [observed]
- Mini stat cards (chart tiles in f_003 / f_011): three tiles, equal width (~140px each at 1600), 1px border, label 9 to 10px, value large "+14" [observed].
- Composer: pill-shaped at bottom of detail (40px); mention chip "@Glass" in blue text (#3F6FD6-ish). [observed]
- Minimal count: per card at rest, 1 header, 1 bubble, 1 body block, 1 button row with 3 buttons. Total visible controls per screen at rest: about 12 to 15 (sidebar 9, chips 5, composer 3, plus cards). [inferred from frames]

## 6. Motion & interaction

Caution: 1 fps sampling means no motion under ~1s can be timed. Durations below are upper bounds inferred from how many frames show a given state.

- Entrance (greeting): f_009 shows greeting and composer in a faded grey state (text opacity ~35 to 50%) with no cards; f_010 shows the greeting fully dark and cards visible. Suggests greeting fades in first, feed fades in next, within ~1s. [inferred]
- Feed reveal: cards appear with light-grey (faded) text in f_010 for the Glass tab, then full. [inferred fade]
- Tab switch (chip change): f_010 (Glass selected) shows the card at ~50% opacity; f_011 (Design selected) shows full opacity. Content swaps by crossfade, not by sliding. [observed]
- Hover on chips: f_010 shows pointer hand over "Glass" and the chip's grey fill; cursor changes from arrow to hand on interactive elements. [observed]
- Blur transition: f_013 (blurred 6 to 8px, slightly scaled) shows the camera or the view blurring while switching state. Likely a 200 to 400ms blur-to-sharp [inferred].
- Camera zoom: f_013 to f_015 zoom ~2.4x onto the reply card (General tab stays readable and cards scale up). f_016/f_017 show the window pulsing back to full view with the macOS menu bar visible; window scale ~1.04 at f_016 relative to f_017 [observed scale, inferred camera move].
- Steer / text edit: f_014 "@Glass make more" typed in a comment box. f_015 shows "Jayson Tian now / @Glass make more detailed / Your Glass replying..." state. f_016 shows the email text rewritten in-place ("...by Wednesday at noon, so you have a full day before Thursday.") with no card height change. Text swap is in-place. [observed]
- Button states: "Done" and "Send" show a pressed/hover fill on the cursor frame (f_016 "Done" grey fill with pointer, f_017 "Send" lime with pointer on it). Press feedback appears to be a background darkening, no scale visible at this frame rate. [inferred]
- Cursor: macOS-style arrow with black fill and white outline, ~20px tall; hand cursor on buttons. Cursor drawn by the recorder, not hidden. [observed]
- Chart bars: in f_002 the Engineering bar is 1100px long; in f_003/f_011 same bar is same length. No bar growth animation observed in sampled frames. Cannot confirm [inferred: no bar animation]. Note the tick markers are static.
- Nothing jumps: consecutive frames show the same element positions except during the camera zoom (f_013 to f_015) and the menubar reveal (f_016 to f_017). [observed]
- Exit: no element exits by slide in the sampled frames. Items disappear by fade (the "Closed" card in f_005 fades in as the tab changes). [inferred]
- Reduced-motion/hover: no visible hover scale on cards; hover affects only fill colour on chips and buttons. [inferred]

## 7. Video presentation

- Frame: 16:9 capture (1600x900 implied by 1600x1172 JPEG? height 1172 incl. letterbox; app window 1373x1043). Black bars at left and right, wallpaper behind window, window centred with ~117px left/right margin and ~70px top, ~59px bottom (1172 - 1113) [observed].
- Background: blurred sage-green and grey wallpaper, slight vignette at edges [observed].
- Window chrome: rounded corners, a soft shadow, no traffic-light buttons visible in the app region. Cream panel fills the window [observed].
- Zooms: detail zooms to ~2.4x on the reply card for the typing and steer sequence (f_013 to f_015), then zooms out to the full window (f_016 to f_017, which also reveals the macOS menu bar at top = screen-level framing change) [observed].
- Pacing: the video is 18 seconds at 1 fps; sequence roughly: 0 to 2s greeting and feed; 2 to 6s inbox list tabs (Needs you / In progress / Closed); 6 to 9s back to home and tab chips (Glass, Design); 9 to 16s steer and edit with zoom; 16 to 18s send and pull back. [inferred from frame content]
- A thin 2px progress line runs along the bottom of the frame (x 46 to ~1060 at f_001 to ~1175 at f_003) [observed]. This is a player artifact, not design.

## 8. The 10 most important rules (testable)

1. The UI uses at most 5 distinct font sizes on any screen, and none between 14px and 22px. Greeting/title text is the largest; body and controls are 13 to 14px. [observed]
2. Every corner radius is one of {8, 12, 16 to 18, pill (radius >= height/2)}. Panels and cards use 16 to 18px; bubbles 12px; selected rows 8px. [observed]
3. The main content column is 540 to 580px wide at 1600px frame width (about 34% of frame), centred in the main panel to within 2px. [observed]
4. Vertical gap between stacked cards is 16px (accept 12 to 16). Chip-to-chip gap is 7 to 8px. Card header height is about 43px. [observed]
5. Sidebar nav rows are 34px apart (pitch) and 31px tall; sidebar width is about 16% of frame. [observed]
6. Each feed card shows at most 3 action buttons; the primary action is the only saturated-fill control (lime #E8FF4A-ish), and it sits rightmost. [observed]
7. Background is warm off-white (approximately #FBFAF6; luminance >= 97%). Text is near-black (contrast >= 14:1 on background). Secondary text is grey and above 3:1. Only one UI accent hue (lime) plus one data hue (blue) are used. [observed/inferred]
8. Borders are 1px hairlines at 8 to 10% opacity; shadows are single-layer, blur 16 to 32px, opacity <= 8%. There are no hard shadows and no more than 2 elevation levels. [inferred]
9. Transitions are crossfades (opacity ramp) with optional light blur; nothing slides or jumps. Tab switches fade content in place. Text edits replace copy in place without changing layout height outside the card. [observed]
10. Edits and steering happen in place: a typed command appears as a comment row inside the card, the card shows a "replying..." state, and the updated content replaces the old content without reflow of other cards. Camera zooms to ~2.4x for detail moments and pulls back to full window. [observed]

## Can't tell from still frames

- Exact easing curves and durations (1 fps sampling). Duration and spring/overshoot claims are inferred only.
- Exact hex values (estimated from JPEG; expect +/-6 per channel).
- Whether the font is a specific commercial face; whether numerals are tabular.
- Whether charts animate on mount (no frame catches bars mid-growth).
- Keyboard/focus styles (no focus rings seen).
- Dark mode, responsive behaviour, and any hover animation beyond fill colour changes.

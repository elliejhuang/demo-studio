# Jaezen demo j4: UI and motion spec (measured from 21 frames, 1 fps, 1600px wide)

Method and limits: every frame was viewed. Values are estimates read by eye from the 1600px JPEG (roughly +/-3px and +/-10% on colours). Nothing was pixel-sampled. Motion is inferred from 1 fps samples, so durations are bounds, not measurements. The clip appears to contain two takes: frames 001-014 show the chat/canvas flow, and frames 015-021 repeat the sidebar-to-pane drag, this time with the macOS menu bar auto-revealed at the top. Treat the exact order of 015-021 as [inferred].

## 1. Layout and spacing (px at 1600 wide; fraction of width)

Frame structure [observed]:
- Top strip 0-48px (about 3% of height): desktop wallpaper, or macOS menu bar in the menu-bar-revealed takes. Browser chrome row at y 50-108 (URL bar text centred at y 78).
- App body starts at y about 110 and runs to the bottom edge (about 1115 of 1130).
- Left sidebar: x 0-287 (18% of width). Its inner list uses x 6-278 for row hover pills (6px inset each side).
- Main chat column: x 288-970 when the right panel is open (682px, 43%). Full width x 288-1600 (1312px) when closed.
- Right inspector panel: x 971-1600 (629px, 39%), with a 1px divider at x 970.
- Inner panel padding: content x 1010-1561, so 39-40px inset each side (about 2.5% of width). Use 40px.
- Chat message column: text x 557-1318 (761px, 48% of width) when the panel is closed, and x 313-935 (622px) when it's open. The column is centred and capped at about 760px.

Vertical rhythm [observed]:
- Sidebar nav rows (Today, Jobs, Agents, Artifacts, Discover): centres at y 194, 234, 275, 316, 357. Pitch 40-41px.
- Sidebar Sections rows: pitch about 41px (440, 481, 521, 562, 603, 644, 685).
- Expanded sub-items: pitch 39px (519, 558, 597, 635, 674).
- Inspector: header row (avatar tile, title, subtitle) about 60px tall. Segmented control 306-348 (42px). Caption line 365. Seats field 397-456 (59px). Billing segmented control 506-548 (42px). Add-on rows pitch about 47-48px (617, 665, 712). Dark price card starts y 887.
- Chat: assistant paragraph line pitch 24px (737 to 761). User bubble 642-690 (48px high). Composer 986-1097 (111px high).
- Canvas bottom toolbar: 44px high, x 1087-1486 (400px wide), 22px radius.
- Toast: 41px high, 265px wide, bottom-centred, 1052-1093.
- Recents rows pitch 41px.

Control heights [observed or inferred from the boxes]:
- Segmented control 42px. Share pill about 30-32px. Toggle about 38 x 22px. Icon tiles 36px square (inferred). App card 342 x 64px.

Spacing rhythm [inferred]: values look like multiples of 4 (40, 48, 24, 16, 8). Nothing measured lands on 6 or 10 except the radius and row inset.

Alignment [observed]: the inspector's left edge (1010), the segmented control, the seats field and the add-on labels all sit on x 1010. Price card, Seats field and segmented controls share the same right edge (1561). Sidebar nav icons sit at x about 22 and labels at x 40. Section folder icons are at x 14-35. The breadcrumb row is pinned to y 139, the same line as the Share button and the sidebar toggle.

## 2. Typography

Family [inferred]: a neo-grotesque sans, close to Inter or SF. Not a monospace.

Sizes visible at once [observed, by cap-height estimate]:
- About 13px: timestamp "Today 2:19PM", sub-labels ("App", "Writing...", "Per month"), "Seats" field label.
- 14px: section headings "Sections" and "Recents" (grey), toast text, subtitle "Ramp plans for Australian customers".
- 15px: nav labels, breadcrumb, segmented control labels, add-on labels, Share.
- 16px: chat body (line-height 24px, so 1.5).
- About 22px, semibold: panel title "AU pricing".
- About 36-40px, bold: price "$1,122.00" in the dark card (tabular numerals, lime accent).
- So about 6 sizes on the most complex frame (13, 14, 15, 16, 22, 40). Ratio 1.2 to 1.45 between neighbours.

Weights [observed]: regular 400 for body and sidebar; medium 500 for nav and buttons; semibold 600 for the panel title and card titles; bold 700 for the price.

Letter-spacing: no tracking is visibly applied to body text. The large price looks tight, about -0.02em [inferred].

Text colours on background (rough, by eye) [inferred]:
- Primary ink around #1C1B18 on #FBFAF6, contrast about 16:1.
- Secondary grey around #8A8880 on #FBFAF6, contrast about 3.5:1. Section headers ("Sections", "Recents") look lighter, about 2.9:1.
- On the dark price card: white and lime text on about #1D1C19, contrast above 12:1.

Numerals are used throughout the price and the seats count. Dates and times stay in the same sans, no monospace.

## 3. Colour

Neutrals [observed, approx]:
- Canvas/chat background: #FBFAF6 (warm off-white, not pure white).
- Sidebar background: slightly darker and cooler, about #F3F2EE.
- Hover fill on rows: about #E9E8E3 (neutral warm grey).
- Dark card: about #1D1C19 (warm near-black, not pure black).
- Ink: about #1C1B18.

Accents [observed]: one lime accent about #D4F55A (price figure, "AU" avatar tile, "Annual billing -$180" line, "Include GST" toggle). One blue for the user bubble, about #4F7BDB, and for the selected canvas tool and drop-target outline. One green for on-toggles and the drag "+" badge, about #2FAE55. So roughly three state or brand accents plus neutrals.

Folder/section identity colours [observed]: six pastel hues on the section folder icons: pink (about #E58FB0), blue (about #7C9BE8), yellow (about #E8C86A), purple (about #B49AE0), green (about #7BD19B), red-orange (about #F07D5B). Colour is used as identity (categorical), not as state.

Canvas card tints [observed]: the phone cards in the canvas tint their header by time of day: beige/peach (Morning), light blue (Afternoon), pink (Evening).

Background treatment [observed]: the app area is flat solid. No gradient wash behind the panels. The only gradient is a soft purple-to-white wash on the App card right half, and a faint lavender tile icon.

State vs decoration: state is carried by colour (blue dashed = drop target, green = add/on, lime = highlight number) and by weight (selected segment is white on grey track). Decoration is almost absent.

## 4. Shape and depth

Corner radii [observed, approx]:
- Small: 6-8px (hover pills in the sidebar, tab chips, sub-item rows).
- Medium: 10-12px (segmented-control track, inputs, App card about 12px, ghost drag card about 12px).
- Large: 16-20px (dark price card about 16px, chat composer about 20px, canvas phone frames about 20px).
- Pill: 22px or fully round (canvas toolbar, toast, user bubble, toggles, Share button).
- Proposed radius set: {6, 10, 16, 20, 999}. Not all values are verified individually.

Borders [observed]: 1px hairlines at about 6-8% black (inputs and cards). The drop-zone outlines are 1.5-2px dashed blue (top) and dashed grey (bottom). Dividers are single 1px lines at x 970 (panel edge) and between the composer and chat.

Shadows [inferred, weakly visible]: cards and the composer carry a soft low shadow. Nothing reads as a hard shadow. The drag ghost card has the strongest shadow, roughly 0 8px 24px at about 12-15% opacity. I can't measure this reliably from stills.

Glass/blur [observed]: during the drop-target overlay, the underlying panel content is visibly blurred (about 4-6px) and washed out, behind a light tinted overlay. Blur is used for context, not as decoration.

## 5. Components

- Segmented control (Starter / Team / Business; Monthly / Annual): grey track (about #ECEBE6), selected segment is white with a faint shadow and dark text, unselected segments are grey text. About 42px high.
- Text field (Seats 25): white field, 1px hairline border, small grey label on top, value below, 59px high. No focus ring visible.
- Toggle: green track when on (white thumb on right), light grey when off. About 38 x 22px.
- Slider (Partner discount 0%): a single thin track with a dark round thumb at the left. Track is almost invisible.
- Dark summary card: near-black with lime figure and white/grey line items with right-aligned values. It is the only high-contrast block on the screen.
- Chat app card: 342 x 64px, 36px gradient tile with an icon, title 15px medium, subtitle 13px grey ("Writing..." then "App"), trailing "..." button (appears on completion).
- User bubble: right-aligned pill, blue, white text, 48px high.
- Composer: white card, placeholder "Work on anything", plus button left, mic and send right; send becomes a black stop square while the model is working.
- Tabs (canvas pane): small pill tabs with a close x. The active tab has a white bg and a dark label; inactive labels are grey.
- Canvas bottom toolbar: floating pill, 400 x 44px, about 8 tool icons (select, hand, frame, rectangle, ellipse, pen, text, comment) plus a zoom label "70%". Selected tool has a blue filled tile.
- Toast: dark pill, white 14px label, inline "Undo" text button.
- Sidebar section: a folder glyph (pastel), name, and a "+" that fades in on hover at x about 259. Expanding shows a grey panel with the child rows and a "View all" link.

Restraint [observed]: the most complex frame shows about 9 clearly interactive groups (sidebar nav, 7 sections, recents, breadcrumb actions, segmented x2, seats, toggles x3, slider, price card). Visible on-screen controls are kept small; secondary actions appear on hover (the "+" in the sidebar, the "..." on the card).

## 6. Motion and interaction (inferred from 1 fps samples)

- Right inspector opens (frames 002 to 003): the panel appears on the right and the chat column reflows from 1312px to 682px within one sample. The App card keeps its 342px width and moves left, so its content does not stretch. Duration <= 1s. Likely ease-out, 250-350ms [inferred].
- Sidebar section expand (frames 004 to 005): the Canada list opens in place. Five child rows (195px) push the sections below down within one sample. Duration <= 1s. A grey container fades in behind the children [inferred].
- Hover: sidebar rows get a full-width grey pill (6px inset, 6-8px radius) with no scale change. The "+" fades in on the right. Hover appears to be immediate [inferred].
- Drag from sidebar to pane (frames 007 to 008): the ghost card (about 115 x 140px, white, rounded, soft shadow) follows the cursor with a fixed offset of about +28px right and about -3px up over 1 s. The inspector pane dims and blurs, then splits into two drop zones: top half "New tab" (blue dashed) and bottom half "Replace" (grey dashed), with a 14px gap. The hovered tab gets a blue dashed outline.
- Drop (frame 009): the canvas appears in a new tab, and the tab strip gains a second tab that becomes the selected one. A green circular "+" (about 22px) sits at the cursor over the card while dragging. It is shown on drop, not persistent.
- Canvas zoom (frames 010 to 011): camera zoom from 70% to 101% (scale 1.44 measured on card width, 163 to 234px) centred near the middle of the viewport, not on the cursor. Duration <= 1s. Smooth, no overshoot visible [inferred].
- Star action (frames 012 to 013): clicking a sidebar star shows a dark toast with "Undo" at bottom centre of the chat column. It appears in one sample and is still visible one sample later [inferred: fade plus small rise, about 200ms].
- Chat generation (frames 013 to 017): "Working" status with an animated dot-grid glyph, then the card shows "Writing..." with a slow shimmer that sweeps the title ("AU pricing" is darker than "calculator" in some frames). Completion changes the subtitle to "App", adds a purple-to-white gradient wash on the card's right half, and reveals the "..." button. Loop is roughly 1 to 3 s [inferred].
- Cursor: standard macOS arrow and pointer hand. A translucent grey circle (about 45px radius around the click point, about 25px on smaller clicks) appears on click. This is a recording overlay (click halo), not app UI.
- Nothing visibly jumps. Each state change is caught mid-transition in some frame (the ghost card, the drop-zone overlay, the zoom), which suggests transitions rather than cuts [inferred].
- Hover-to-open and drag feedback use scale-free changes. No bounce or overshoot is visible in any frame.

## 7. Video presentation

- Framing: full-screen capture, the browser window fills the frame edge to edge. No device mockup, no background padding, no gradient backdrop around the window.
- Chrome: browser toolbar visible (nav arrows, URL bar text "http://127.0.0.1 / Your Glass / AU pricing calculator", extension icons), about 60px high. Window corners are square in these frames.
- Zoom-ins: only one canvas zoom (70% to 101%) in the clip. There is no UI zoom-in on details.
- Pacing: roughly one meaningful action every 1 to 2 s, with a 1-2 s pause on the result state. The clip is about 21 s.
- The app is not shown in a second window or device; the cursor is the only "presenter".

## 8. Ten rules that make it feel like Jaezen's work (testable)

1. Spacing rhythm: all panel paddings and vertical row pitches are multiples of 4px. Inspector inner padding = 40px (+/-2). Sidebar row pitch 40-41px. Pass if measured pitches fall in {40, 41, 48} within 1px.
2. Inspector content aligns to one left edge (x = panel_left + 40) and one right edge (panel_right - 40). Pass if all child boxes share those two x values within 1px.
3. Type scale is short: at most 6 distinct font sizes per screen, from {13, 14, 15, 16, 22, 40}. Body text is 16px with 24px line-height (ratio 1.5).
4. Only 2 font weights on a typical screen (400 and 500/600), plus 1 bold reserved for the key figure. Pass if at most 3 distinct weights per screen and bold appears only on one numeric figure.
5. Neutrals are warm, not pure. Background #FBFAF6 (not #FFFFFF), ink #1C1B18 (not #000). Pass if the page bg hue is between 40 and 60 degrees with saturation under 15%.
6. Accent count: at most 3 saturated hues per screen (one brand lime, one blue for user and selection, one green for on/add). Pass if the count of distinct saturated fills (chroma > 40) is at most 3, not counting content such as folder icons.
7. Radii set is {6, 10, 16, 20, 999}. Inputs and cards use 10-12px, large containers 16-20px, pills fully round. Pass if every radius in the UI is in that set (tolerance 2px).
8. Borders are 1px hairlines at 6-8% black, never a coloured or 2px border except for drag and drop states. Pass if no border is thicker than 1px except dashed drop-zone outlines.
9. Shadows are soft and sparse: only on floating or dragged elements (composer, tabs, drag ghost, toolbar, toast). Pass if at most 3 elements on a screen carry a shadow and each has blur >= 20px and opacity <= 15%.
10. Motion: state changes use transitions of 150-350ms ease-out with no overshoot; panels reflow rather than cut; zoom changes are <= 1s. Pass if no element's position jumps more than 1 frame and no keyframe overshoots its end value.

Unknowns: exact pixel values, real easing curves (no frames at finer than 1 fps), real shadow parameters, and whether the blur on drop-target overlays is a backdrop-filter or a pre-rendered effect. These need a higher-fps or original-source capture to verify.

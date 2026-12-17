# Jaezen (j2) UI/motion analysis

Source: 26 frames, 1 fps, 1600 px wide (frame height about 1172 px). Window and layout measurements are estimated by eye from the stills, so expect +/-4 px at 1600 px width. Anything not directly visible in a still is marked [inferred]. Everything else is [observed].

Scene: a "Create Agent" flow in a web app called Mercury (sidebar, chat column on the left, live preview panel on the right). The sequence is: pick a foundation from a 4-column grid (f_002-f_004), rename the agent (f_005-f_008), send a prompt (f_009-f_010), review generated Instructions (f_011-f_014), choose hosting (f_015-f_019), choose tools (f_020-f_023), then land on an agents list (f_025-f_026).

---

## 1. Layout and spacing

Frame reference: 1600 x 1172. Window (the app inside the video) spans x 60-1547, y 60-1122.

| Element | px @1600 | fraction of frame width |
|---|---|---|
| App window width | 1487 | 0.929 [observed] |
| App window left inset | 60 | 0.0375 |
| Sidebar column (nav) | x 64-338, about 274 wide | 0.171 |
| Gap sidebar to main panel | about 4-6 | 0.003 |
| Main content panel | x 340-1530, about 1190 | 0.744 |
| Chat column | x 352-768, about 416 | 0.260 |
| Gap chat to preview | about 21 | 0.013 |
| Preview panel | x 789-1524, about 735 | 0.459 |
| Preview right inset to frame edge | about 76 | 0.048 |
| Floating agent card (preview) | about 263 x 325 (f_004) | 0.164 x 0.203 |
| Floating card, compact (top state, f_012+) | about 203 x 187 | 0.127 x 0.160 |
| Instructions / Hosting / Tools panel | x 813-1500, about 687 wide, y 455-1075 | 0.429 |
| Inner padding of that panel to its container | 24 on left, right, bottom [observed] | 0.015 |
| Top gap preview top to card top (compact) | about 32 | 0.020 |
| Gap compact card to panel | about 23-24 | 0.015 |
| Chat input box | x 352-768, y 985-1095, about 110 tall | 0.069 tall-ish |
| Sidebar nav row pitch | 34 (Rooms 230, Agents 264, Teams 298) | 0.021 |
| Sidebar search field | x 81-320, y 170-200, about 240 x 30 | |
| Agents grid card width | about 358 | 0.224 |
| Agents grid gutter (horizontal) | 14-15 | 0.009 |
| Agents grid card height | about 96 | |
| Agents grid row pitch | about 110-111 (card 96 + 14-15 gap) | |
| Selection grid card (create agent) | about 154 x 155 | 0.096 x 0.132 |
| Selection grid gutter | about 25 | 0.016 |
| Selection grid padding inside preview | about 20-25 from preview edge | 0.014 |

Spacing rhythm [inferred]: the values cluster on a 4 px base (4, 8, 12, 16, 20, 24, 32). Observed values that fit that base: 24 (panel inset), 32 (top inset), 34 (nav row, close to 32+2), 14-15 (grid gutter, close to 12-16). Use 4 px multiples as the base and accept +/-2 px.

Alignment [observed]:
- The Instructions/Hosting/Tools panel left edge (x 813) sits 24 px inside the preview panel left edge (x 789).
- Its right edge (x 1500) sits 24 px from the preview right edge (x 1524).
- The compact floating card is horizontally centred over the panel (card centre about 1156, panel centre about 1156).
- The sidebar text left edge (x 89 for nav labels) is inset about 16-18 px from the sidebar container left.
- The "Agents" page title and the grid share the same left edge (x 384).

---

## 2. Typography

Font family: a neo-grotesk with a Inter/SF-like feel. The family itself is [inferred]; only the look is [observed].

Sizes [observed by relative cap height and x-height; px estimates at 1600 wide]:
- About 11 px: "Complete" badge, small status labels.
- About 13 px: card subtitles ("Mercury Recruiting", "0 tools"), descriptions, timestamps.
- About 14 px: chat message body, instruction body, tool descriptions.
- About 15 px: sidebar nav items, card titles, tool names (Gmail, Slack).
- About 16 px: floating card name ("PRD Drafter"), section titles ("Instructions", "Hosting", "Tools").
- About 22 px: page title ("Agents").

That is about 6 sizes. Ratios: 22/16 = 1.375, 16/14 = 1.14, 14/11 = 1.27. The body/heading jump is small (1.14). Hierarchy comes from weight and colour more than size.

Weights [observed]: 400 (body, descriptions), 500 (nav, titles, tool names), 600 (page title, card name, "Complete" label). Never 700 or 800 in this flow.

Line height [observed]: instruction body line pitch about 23 px at about 14 px font, so line-height about 1.6. Paragraph break = one blank line (about 46 px pitch between paragraph blocks, so about 2 lines).

Letter-spacing: not visible at this resolution. Labels look normal or very slightly tight. [inferred] no uppercase labels at all; sentence case everywhere.

Numerals: the stars and counts ("77", "78", "17k", "84k") use the same face in grey, no monospace anywhere. The instruction text is proportional, not monospace.

Colour and contrast (approximate, [observed] by eye):
- Primary text about #1A1A1A on white: contrast about 17:1.
- Secondary text (subtitles, "Remove", placeholders) about #8A8A8A on white: contrast about 3.5:1. Placeholder text is lighter still (about #B0B0B0).
- Nav inactive text about #6B6B6B on about #F4F4F4.
- Green "Complete" about #2EA35B on white, about 3:1 [inferred].
- Blue "Recommended" about #2F6FE4 on pale blue pill about #E8F0FD.

---

## 3. Colour

Neutrals [observed]:
- Page/main background: #FFFFFF to about #FAFAFA.
- Sidebar background: about #F5F5F5 (very slightly grey against the white main panel).
- Card / panel surface: #FFFFFF, sitting on the tinted preview.
- Dividers: about #EBEBEB, 1 px.
- Input and button fills in the instruction area: about #F3F3F3.
- Neutrals are neutral grey, not blue-tinted [inferred]. The only tint is in the preview.

Accents [observed]:
- Primary action: near black, about #161616 ("Create" button, selected chips). This is the dominant interactive colour, not a brand hue.
- Success state: green about #2EA35B (only on "Complete" badges).
- Info/recommendation: blue about #2F6FE4 (only on the "Recommended" pill and links).
- Brand/decorative: the Claude Code logo is coral about #D9785C. Agent logos are their own colours. These are content, not chrome.

Count of chromatic chrome colours visible in one screen: 3 (green, blue, near-black as a non-chromatic action) [observed]. Coloured chrome is restricted to status.

Preview background [observed]: a fluid, animated gradient. Colours run from about #1EC3EA (cyan) through about #4DB3F2 (sky) and about #0AA6CF (teal) into near-white haze about #FFFFFF. It is the only saturated area on screen. The rest of the UI is greyscale plus three status colours.

Background treatment [observed]: the preview gradient is always full-bleed inside its panel, with no pattern, no grid, and no stroke around it.

---

## 4. Shape and depth

Corner radii [observed, estimated +/-2 px]:
- Preview panel: about 12 px.
- Floating agent card: about 20 px.
- Selection grid cards: about 16 px.
- Instructions / Hosting / Tools panel: about 16 px.
- Agents list cards: about 12 px.
- Chat bubbles ("You"): about 12 px.
- Buttons ("Create"): about 8-10 px.
- Input fields (name field, search): about 8 px.
- Pills ("Recommended", "Complete", "Claude Code" chip): fully rounded (radius about height/2).

Recommended token set [inferred]: {8, 12, 16, 20} with pills as the exception. Only four radii, so no 6 px or 10 px variants.

Borders [observed]: 1 px hairlines, colour about #E9E9E9 on white (about 7-8% dark). No coloured borders, no 2 px focus rings visible (the focused name field uses a thin 1 px border, f_005).

Shadows [observed]:
- The floating card has one soft shadow, large blur (about 24-32 px), low opacity (about 8-12%), offset down about 6-8 px. It is very soft and reads as lift, not as an edge.
- Selection grid cards have an almost invisible shadow (under about 4% opacity) or none.
- The chat input has a soft shadow, similar to the card but smaller.
- Hard shadows: none.
- Layers: one shadow per element, so 1 layer.

Glass / blur [observed]: during the grid-to-card transition (f_003), the grid cards go translucent (about 60-70% opacity, roughly 6-10 px backdrop blur). The gradient shows through them. No other glass treatment in the flow.

Dividers [observed]: horizontal hairlines between tool rows (f_020-f_023) and between grid rows. No thick dividers.

---

## 5. Components

- Sidebar nav items: plain text with a small icon, 34 px pitch, no bullets. Active item (Agents) has a light grey fill about #EDEDED, radius about 8 px, height about 32 px. Inactive items have no fill.
- Search field: white, 1 px hairline border, radius about 8, placeholder grey, a right-aligned shortcut hint ("Cmd K") in grey.
- Segmented control ("All / Yours / Shared"): grey track about #F0F0F0, active segment white with a 1 px border or very soft shadow, radius about 8. [observed f_026]
- Primary button ("+ Create", "Create"): near-black fill about #161616, white text 14 px weight 500, height about 36, radius about 8-10. Disabled state (f_010-f_011): opacity about 0.35-0.45 while the agent is responding.
- Secondary/text button ("Remove", "I'll connect these later"): no fill, grey text, 14 px.
- Ghost/outlined button ("Connect" on tool rows): near-black fill is used for the primary "Connect"; the secondary action is a text link.
- Pills: "Recommended" (blue on pale blue), "Complete" (green text, pale green-ish tint or none), "Claude Code" model chip (grey fill, small icon).
- Floating agent card: white, radius about 20, shadow as above. Contains a circular logo tile (about 110 px diameter, light grey fill about #F2F2F2), a name field (about 200 x 37, 1 px border, radius about 8), and a pill button with a pencil icon ("Claude Code").
- Selection grid cards: white on the gradient, radius about 16, logo tile about 60-70 px with a name (15 px, weight 500) and a sub-label (13 px, grey).
- Accordion/section panels: a single white surface with stacked sections. Each collapsed section is a single row (title on left, "Complete" pill on right). The expanded section shows its content below. Only one section is expanded at a time [observed f_015-f_019; with Hosting open, Instructions is collapsed].
- Radio-like choice rows (Cloud-managed / Local): a row with an icon, bold title, grey description, and an optional right-aligned pill. Rows are separated by hairlines. Hover state (f_018, f_021): the hovered row gets a faint grey fill about #F6F6F6.
- Chat messages: assistant messages are plain text with a small gradient avatar (about 24 px) above the name. User messages are right-aligned grey bubbles (about #F1F1F1, radius about 12) with the label "You".
- Chat input: a white card with a text line, a model selector chip ("Claude Code") at bottom-left, a mic icon, and a near-black "Create" send button at bottom-right.
- Typing/loading indicator: three small teal dots that pulse (f_010-f_011, f_018-f_019).
- Agents list cards: white, radius about 12, 1 px hairline, logo tile about 36-40 px at left, title (15 px, weight 500), two grey lines (13 px). No shadows.

Restraint (visible controls per screen) [observed]:
- Create-agent flow: about 4 interactive controls visible at once in the main panel (2-4 rows or choices plus one primary button). The sidebar adds about 12 nav/list items, which are low-emphasis.
- Agents list: 3 columns x 4 rows = 12 visible cards, one "Create" primary button, one search field, one segmented control. The page has no other chrome.
- Primary button count per screen: 1.

---

## 6. Motion and interaction (inferred from frame sequences)

The frame rate (1 fps) means every duration below is an estimate. Use the ranges to set test tolerances, not exact values.

What animates [observed]:
1. The gradient background moves continuously. Its fluid shapes change between every frame in every section (f_001 vs f_002 vs f_004 vs f_026). Slow flow, roughly 0.5-2 cycles per 10 s [inferred].
2. Cursor-influenced warp: in f_001 a white ridge bends toward the cursor. [inferred] the background reacts to pointer position.
3. Selection grid to card (f_002 -> f_003 -> f_004): the grid fades and blurs (opacity to about 0.6, blur about 6-8 px) and the card appears in the centre. Total transition about 0.5-1 s [inferred from one-frame overlap in f_003].
4. Name editing (f_005-f_008): the name field gets a thin border on focus; the text is replaced by typing (about 3-4 characters per frame, so roughly 0.2-0.3 s per character in playback).
5. Prompt send (f_009-f_010): the input clears instantly, the "You" bubble appears, the send button greys out, and a three-dot loader appears under "Chief of Staff".
6. Streaming text (f_011-f_013): assistant text reveals character by character (for example "I've drafted instructi" then "...Review them on the right."). Roughly 40-60 characters per second [inferred].
7. Panel appears (f_011-f_012): the Instructions panel rises or fades in below the compact card. The compact card moves up and shrinks from its centred position (f_004 about 263 x 325 at y 493) to its top position (about 203 x 187 at y 245). This is a layout transition, not a cut. Duration about 0.5-0.8 s [inferred].
8. Section completion (f_014-f_015): the section header changes to "Complete" (green pill), the section collapses to its header row, and the next section (Hosting) expands below it. The panel content slides or fades (about 200-300 ms [inferred]).
9. Choice row hover (f_017-f_018): hovered row gets a light grey fill. The cursor is a standard macOS arrow with a soft drop shadow.
10. Button press: not observed in these stills. The Create button's disabled state is a fade to about 0.4 opacity [observed].
11. Page transition to the agents list (f_024-f_026): the create view fades to white (f_025 is empty white), then the list fades in. Crossfade or fade-through-white, total about 0.6-1 s [inferred].
12. Staggered entry of the agent cards: not visible in a single frame, so unknown. Treat as unknown.

Easing feel [inferred]: no overshoot or bounce is visible. The card move and panel reveal look like ease-out (fast start, soft landing), with no visible spring. The gradient flow is slow and linear-ish.

Jumps: no frame shows an element popping in with a hard cut except the agents list at f_026. Everything else transitions across at least one frame. Nothing jumps within the card region.

Hover and cursor: the cursor moves in arcs toward targets (f_013 -> f_017 -> f_020). Hovered grid cards do not lift or scale [observed: no visible change in f_002-f_003 hover].

Press feedback: not captured.

---

## 7. Video presentation

- Framing: the app window sits centred with equal margins (left 60, right 53 at 1600 px; about 3.7% and 3.3%). Fixed camera, no zoom-in or zoom-out at any point [observed]. The whole flow is one static shot.
- Background behind the window: light warm-grey gradient, about #E6E3E6 at the top to about #F4F3F4, with a thin pinkish-violet rim around the window [observed]. A darker grey band at the bottom (y about 1150-1172) suggests a dock or desktop edge.
- Window chrome: a browser-style toolbar (back/forward/reload, URL "http://localhost / Mercury Intelligence Inc.") and a bookmarks bar (Rho, X, Fonts, Influcio, Azimov, Manage your Head...). Toolbar height about 100 px (y 60-160). Window corner radius about 14-16 px [inferred].
- macOS menu bar: absent in f_001-f_002, present from f_003 onward (black bar, y 0-24). This suggests either a cut or a recording that switched modes [inferred]. Treat as a recording artefact, not a design element.
- Zoom-ins on details: none in these 26 frames [observed].
- Pacing: about 26 s total. Rough beat sheet [inferred from frames]: 0-2 s gradient idle and hover; 2-4 s pick foundation; 4-8 s rename; 8-9 s send prompt; 9-13 s instructions stream; 13-17 s hosting; 17-21 s tools; 21-25 s "Welcome" and card; 25-26 s agents list. Each beat is roughly 2-4 s.
- The cursor is visible the whole time and is always the actor. There is no keyboard shortcut overlay or caption.

---

## 8. The 10 most important rules (testable)

1. Preview and main content share one 24 px inset rule: any floating panel inside a container sits 24 px +/-2 from each edge of its container (observed on the instructions panel, left, right and bottom).
2. Radius set: all container radii fall in {8, 12, 16, 20} px, with pills fully rounded (radius >= half of height). No other radii.
3. Font size set: at most 6 distinct font sizes per screen, with sizes in {11, 13, 14, 15, 16, 22} px. Body is 14 px, line-height 1.6 (about 23 px).
4. Weights: only 400, 500 and 600 appear. No 700 or 800 in UI text.
5. Neutral palette: greys are neutral (R, G, B within 3 units of each other), except the preview gradient. No blue-tinted greys.
6. Colour budget: at most 3 non-neutral UI colours on screen (green status, blue info, plus the near-black primary button); the preview gradient is the only saturated area.
7. Shadows: at most one shadow per element; floating cards have blur >= 20 px, offset y 4-10 px, opacity <= 12%. No hard (0 blur) shadows.
8. Borders: 1 px hairlines at about #E9E9E9 on white; no 2 px borders except none. Dividers are 1 px hairlines.
9. Grid rhythm: card grid gutters 12-16 px; the horizontal and vertical gutter are equal (within 2 px). Card height about 96 for a two-line card, about 155 for a logo tile card.
10. Restraint: at most 1 primary (near-black) button visible per screen; at most 12 interactive list items visible at once; loader is a three-dot pulse; state changes use fade/blur/slide transitions of 200-800 ms [inferred], never a hard cut except through a full page transition (fade through white).

---

## Honest limits of still frames

- Durations, easing curves, and spring physics cannot be measured at 1 fps. Ranges above are estimates.
- Hover and press states are only partly visible (the cursor often covers the target).
- Pixel values are estimates by eye on a 1600 px JPEG; add +/-4 px.
- Colour hex values are approximations from visual reading, not sampled pixels.
- The font family cannot be identified from a still.
- Staggered entry, scroll behaviour and keyboard focus rings are not visible.

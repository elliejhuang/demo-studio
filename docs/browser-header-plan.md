# Browser header plan (22 Dec 2026)

Status: built 22 Dec 2026. How it works now: `edit-spec.md`, Browser header. This page is why.

## Goal

1. A recording of a browser made in Demo Studio gets the clean header automatically, in place of the real one.
2. Any imported video, of any size, can get the clean header: covering a browser that's in it, or added on top.

## What is wrong now

- **Doubled header.** Since 581dc53 (20 Dec), Y = 0 puts the bar on top of the recording. Browser recordings turn the bar on by themselves, but nothing hides the real header, so both show (seen in "Add Image Demo").
- **The Y box.** `NumField` (`editor/src/StyleBits.tsx`) saves on every key press. A lone "-" isn't a number yet, so the box goes back to the old value. Only the arrow keys can reach -1, and digits typed after it make -1xx. Height has the same fault: typing 174 gives 512.
- **Y can't hide a tall header.** A real header taller than the bar sticks out above it.
- **The bar is 13% of the video's height**, so it is squashed on a wide, short video and too tall on a phone-shaped one.

Measured: the real Chrome header is 242 px in all five browser recordings (2x screen, bookmarks bar showing). The 13% bar is 222 to 265 px, so going back to simply covering the top would leave a strip showing on three of the five.

## The idea

Two separate numbers, where Height and Y now do both jobs:

- **Hide top** (`cover.cut`): how many pixels of the recording's top to hide.
- **Bar height**: how tall the clean bar is.

| Video | Bar | Hide top |
| --- | --- | --- |
| Recorded here, a browser window | on, automatic | the real header's height, automatic |
| Imported, has a browser in it | on, "Replace browser" | suggested, then dragged to fit |
| Imported, only part of a page | on, "Add on top" | 0 |

## Steps

1. **Number boxes.** Keep what is typed while typing; save valid values; limit to the range on Enter or on leaving the box. Fixes Y and Height. Can ship alone.
2. **Hide top.** In `frameRect.ts`, keep the recording's full rectangle and clip its top, so zooms, clicks, cursor and blur boxes stay on their spots. The window shadow, dissolves and export use the same numbers. Y keeps its meaning, measured from the visible top.
3. **Bar height from the video's width** (about 9%, what it is now on a normal window), for new clips. Saved projects keep their height.
4. **Automatic for recordings made here.** Find the header's bottom edge: the lowest full-width line that is in the same place in every sampled frame. Save it in the clip. No clear line: leave the header off and show the drag line instead of guessing.
5. **Imports.** Under Browser: **Replace browser** or **Add on top**. Replace shows a line on the video to drag to the bottom of the old header, with the pixel box beside it. Detection only suggests a place, because it also fires on ordinary video (a Zoom call).
6. **Small things.** An import's address starts empty, not made from its file name. Hide top applies to every clip cut from the same recording. Document `y` and `cut` in `edit-spec.md`.

## Checks

- Type -174, 174 and an empty value in Y and Height.
- The five browser recordings: one header, no strip of the old one, preview and export the same.
- Imports at 16:9, 4:3, 9:16 and very wide, in both modes.
- A zoom, a click ripple and a blur box land on the same pixels before and after.
- The Markbot projects (Y set to -216 by hand) look exactly the same.

## Limits

- Only the top edge. A browser window floating on a desktop needs a crop on all four sides: a later step.
- Detection was tried only on the owner's Chrome with the bookmarks bar on, not Safari, Arc, full screen or whole-display recordings.

## Decided

Older projects that show both headers are fixed too, but only browser recordings made here where Y was never set.

# Demo Studio

A local studio for turning Mac screen recordings of design prototypes into polished demo videos.
Everything runs on your Mac, and everything it saves is a plain file you can open and read. Nothing is uploaded anywhere.

You record a prototype with a small command-line recorder that also logs every click and cursor move. You then edit the take in a browser-based editor: auto zoom toward each click, a smoothed cursor, backgrounds and rounded frames, a fake browser header, trim, cut and speed sections, and export to MP4.

## Requirements

- **macOS 13 or later.** The recorder uses ScreenCaptureKit, so it is Mac-only.
- **Xcode Command Line Tools** (`xcode-select --install`) to build the recorder. Full Xcode isn't needed.
- **Node.js 20.19 or later** (or 22.12+) for the editor.
- **Google Chrome** (installed in `/Applications`) and **ffmpeg** on your PATH, for MP4 export. Export renders the editor page frame by frame in headless Chrome and pipes the frames into ffmpeg.

## Quick start

```bash
./scripts/setup.sh
```

That checks the requirements above, builds the recorder, installs the editor, shows which recorder permissions you still need to grant, and starts the editor. Open the URL it prints (usually http://localhost:5173). If something is missing it tells you what to install and stops, and it's safe to run again. Use `./scripts/setup.sh --no-start` to skip starting the editor.

Then grant the recorder its permissions and record (details in "Phase 1" below):

```bash
./bin/demo-recorder doctor --fix
./bin/demo-recorder
```

Prefer to do it by hand? The setup script just runs these:

```bash
./scripts/build-recorder.sh
npm --prefix editor install
npm --prefix editor run dev
```

Pick a project in the sidebar (every recording shows up as one, newest at the top), edit it, then press **Export MP4**. Exports land in `outputs/`.

## What's here

| Part | What | Status |
|---|---|---|
| **Recorder** | A macOS command-line tool that records the screen or one window and logs every click and cursor position | Working |
| **Editor** | React + Vite app on localhost: auto zoom, smoothed cursor, backgrounds, aspect ratios, timeline, text overlays, MP4 export | Working |
| **Agent review loop** | Pin comments on the video, send them to Claude Code, and it changes the edit for you, saving a version you can roll back | Working: see [Review loop](#review-loop) |

```
demo-studio/
  recorder/            Swift source for the recorder
  editor/              the browser editor (Vite + React + TypeScript)
  scripts/             setup.sh (one-command setup), build-recorder.sh,
                       review.mjs (the agent's edit tool), watch-reviews.mjs
  .claude/skills/      apply-comments, the Claude Code skill that applies review comments
  docs/edit-spec.md    the format of a saved edit
  bin/demo-recorder    the built recorder (created by the build script)
  recordings/          one folder per recording: recording.mp4 + events.json (not in git)
  projects/            your saved edits, one JSON file per project (not in git)
  outputs/             exported MP4s (not in git)
  audio/               your music and sounds library (not in git)
```

Your recordings, edits, exports and audio stay in the folders marked "not in git", which are ignored by version control.

## The editor

- **Beside the video:** when there's a little room either side of the video (about 60px), the project's name and Edit / Style sit in a slim column to its left, and icon buttons for Export and Versions, the review status dot and a saved tick in a slim column to its right (hover any of them for its name), so the timeline starts right under the video. Without that room they stay in a bar above it. The video stays the same size either way. A 16:9 video in a 1440×900 window fills the width when the project list is open, so fold the list away (the button at its top) to get the columns.
- **Right-click** the timeline or the video for what acts on that moment or spot: **Split** (⌘B), **Freeze frame** (⌥F), **Delete** (⌫; **Delete range** when there is one), **Copy** (⌘C), **Paste** (⌘V), **Blur area**, **Spotlight** and **Captions** (the selected clips, or every clip). On a clip, detached audio or a layer it also has **Mute** / **Unmute**, **Detach audio** (⌥⌘B) and **Speed** chips (0.5×, 1×, 1.5×, 2×, 4×) that set the whole clip's speed in one undo step. Duplicate isn't in the menu: ⌘D does it. On the timeline the playhead moves there first; on the video, a blur or spotlight goes around the spot you clicked. Zoom, Speed, Sound, Text, Comment and Marker are on the toolbar and keys instead. Esc, a click elsewhere or scrolling closes it.
- **Tools** (the last button on the timeline toolbar) holds the whole-clip helpers: **Remove pauses** (**Gentle** 0.5–1 s, **Tight** 0.4–3 s, or **Custom** with your own shortest and longest pause), **Speed up quiet parts**, **Split at scene changes** and **Captions**. Each works on the selected clip (or clips), or on every clip when none is selected; Split at scene changes on the clip at the playhead.
- **Copy, paste, duplicate:** ⌘C copies what's selected (a text, zoom, speed section, sound, layer or clip, or several selected clips or layers). ⌘V pastes it at the playhead; several keep their timing to each other. A zoom or speed section goes into the clip under the playhead, and clips go in at the join nearest the playhead. ⌘D puts a copy right after the original (a clip goes in right after it). What's made is selected, and each is one ⌘Z. In a text field these keys do their usual thing.
- **Playing, like Final Cut:** Space plays and pauses. **L** plays forward; press it again for 2×, then 4×. **J** does the same backwards. **K** stops; hold K and press J or L to step one frame back or forward. The speed shows by the time for a moment. At 2× and 4× the clips' own sound plays fast and music and sound effects stay quiet.
- **Ranges:** **I** marks where a range starts and **O** where it ends, at the playhead (one alone runs to the end, or from the start); **X** marks the clip under the playhead. The range shows as a band across every row with its length. **Delete** takes that stretch out of the video and closes the gap, as if you had split at both ends and deleted what's between: text, sounds, comments, markers and layers inside it go, ones running into it are cut short at its edge, and everything after it moves up. One ⌘Z brings it all back. Esc or ⌥X clears the range.
- **Trim to the playhead:** ⌥[ trims the start of the clip under the playhead to the playhead, ⌥] its end, exactly like dragging that edge there (the rest closes up). One undo step.
- **Nudge:** comma and period move the selected zoom, speed section, text, sound, layer or marker one frame earlier or later (Shift: 10 frames), held inside the video. With nothing like that selected they move the playhead. ← → move the playhead a frame (Shift: a second). A frame is one of the clips' own frame rate.
- **Skimming and snapping:** the two small switches left of Undo and the sun / moon button (or **S** and **N**) turn off skimming (the playhead following the pointer over the timeline) and snapping (on the timeline and on the video). They're remembered. With snapping on, holding Option or ⌘ while dragging on the video still skips it once. Skimming shows the top-most picture at that moment (a layer over the clip too) and keeps up when you sweep fast. Like Final Cut, while the video plays the pointer only draws a thin line with its time, and the viewer keeps showing playback; Space while skimming plays from the skimmer.
- **Following the playhead:** on a zoomed-in timeline the playhead moves to the middle while playing and stays there as the clips slide under it (Final Cut's continuous scrolling); it never jumps back while playing. Scrolling the timeline yourself leaves it alone for a moment.
- **Split** keeps the first half selected, like Final Cut.
- **Volume line:** every clip's sound, detached audio, layer with sound and music bar has a thin line across it at its volume. Drag it up or down (Shift: finer) to dim or boost it; the level shows in % and dB while you drag. One undo step. A muted one shows dashed. **Control =** and **Control −** turn the selected clips, detached audio or layers up or down 1 dB, as in Final Cut.
- **Detach audio** (⌥⌘B, or right-click): the clip's own sound (and a take's mic and computer sound) becomes green blocks on a **Clip audio** row under the clips, and the clip goes quiet. Move, trim, mute or turn them down on their own; Delete removes one. They follow the footage when clips change, save with the project and export where they sit.
- **Speed sections:** dragging one or its edges draws an outline with the new length; the clips take the new timing when you let go (one undo step).
- **Transitions** sit on the top edge of the clips row at each join; a join without one shows its button only while the pointer is over the clips.
- **New rows come up:** adding a zoom, speed section, text, sound or detached audio moves its row to just under the clips (the order is remembered, like dragging a row).
- **Freeze frame** (⌥F, or right-click): 2 seconds of the frame at the playhead, put in right after it (the clip is split there). It's a still clip of its own, with the clip's fit, colour and browser header: trim it, or drag its end out to hold it for up to 10 seconds. One undo step.
- **Save frame as PNG** (Export panel, under **More**): the frame at the playhead exactly as the export draws it (background, frame, text and all), at the Export panel's size, saved in `outputs/`, with **Show in Finder**. Good for YouTube thumbnails.
- **Undo:** the curved-arrow button just left of the sun / moon button (or ⌘Z). It's faded when there's nothing to undo.
- **Light or dark timeline:** the sun / moon button at the right of the timeline's top row. It's remembered.
- **After an export**, **Show in Finder** opens its folder.
- **How it works** (bottom of the sidebar, or the **?** on the folded rail) opens a small card above the link with the three commands to get going (each with a **Copy** button), the review loop in one line, and Shortcuts and Files you can open.
- **Long names** keep a part in brackets at the end visible: "Demo (v2) – final" shortens in the middle, not the end, and the column beside the video shows the whole name.

## Audio

In the **Edit** tab:

- **Sound** puts a sound at the playhead: click, pop, whoosh or ding, or one of your own. Drag it along the **Sound** lane; click it to change the sound or volume.
- **Audio panel → Clicks** plays a sound on every click, in every clip with logged clicks: one switch, one sound and one volume for the whole video (saved on each of those clips). If the clips were set differently, the parts that differ show as mixed until you set them.
- **Audio panel → Music** puts one track under the whole video; tracks you've added are in its menu. **Adjust** (or clicking its bar on the Sound lane) sets volume, fades and where the track starts.
- **Audio panel → Sounds** lists the sounds you've added: listen, **Add at playhead**, or × to remove one.
- **Find music / Find sounds** turns into a search box in that row (Enter searches, Esc or × closes it), with the results listed under it: free Creative Commons audio from [Openverse](https://openverse.org) (Freesound, Jamendo and others), limited to CC0 and CC BY. **Use** puts a track under the video; **Add** puts a sound in your list. The arrow button beside the box imports files from your Mac, and audio files dropped on the Music or Sounds row go into that row.

Music and sounds you add are kept in `audio/` (not in git) and are mixed into the MP4 on export. Tracks whose license needs a credit get a `-credits.txt` file next to the export.

- **Each clip's and layer's own sound** (not in the Audio panel): double-click it on the timeline (or click it and press the **⋯** on it) to open its settings, which have **Sound on / Muted** and a **Volume** stepper (in %). Nothing is muted for you: a layer's sound plays over the clip's until you turn one of them down. The clips row draws each clip's sound as a waveform.
- **Clean up voice** (in a clip's settings) takes background hiss, hum and rumble out of that clip's sound in the export. The preview plays it as recorded On a recording made with `--mic` it cleans the mic.
- **Mic and Computer sound** (in a recording's settings, when it was made with `--mic` or `--system-audio`): each has its own on/off and volume, and plays in step with the picture through trims, cuts and speed changes, in the preview and the export.
- **Frame rate** (Export panel, under **More**, for MP4): **Match** (the clips' own: the highest of them, at most 60; screen recordings are 60), 24, 30 or 60 fps.
- **Even out loudness** (Export panel, under **More**, for MP4; on by default) brings the whole video to YouTube's loudness (-14 LUFS) in the export, so it isn't quieter or louder than other videos.

## Vlog tools

- **Remove pauses** (timeline **Tools**) takes out only the short pauses inside talking, in the selected clip or in every clip when none is selected: quiet stretches of half a second to a second with talking on both sides (or, with **Tight**, 0.4 to 3 s; with **Custom**, between the shortest and longest you set, in 0.1 s steps) (it listens to the voice range, 300 to 3400 Hz, so a hum or music underneath doesn't hide them). It keeps a tenth of a second on each side so words don't get clipped, and never touches a longer quiet stretch (a montage, a time-lapse, making something without talking) or the quiet at a clip's start or end. A clip with no talking is left alone ("No talking found in this clip"). Each pause becomes an ordinary cut: it shows as a wide blank gap on the timeline; hover it to see how much was cut and press **Undo cut**, or drag the clips' edges to take out less. ⌘Z undoes the whole thing in one step. A short message says how many it took out and how much time that saved.
- **Split at scene changes** (timeline **Tools**: the selected clip, or the clip at the playhead) finds where the picture changes all at once (a cut, or where several videos were joined into one file) and splits the clip there, like ⌘B at each one, in one undo step: "Split into 4 clips". **Fewer** and **More** in that message redo it less or more eagerly. Camera moves, pans and people moving don't count; changes less than half a second apart count once, and none within 0.3 s of the clip's ends. A long file takes a while the first time (about 30 s for 20 minutes of 1080p), then it's instant.
- **Titles:** the **Text** button opens a small menu: plain **Text** (what **T** adds), **Big title**, **Name and place** (a label low on the left, the second line smaller) and **Small note**. Each is ordinary text afterwards, so everything about it can be changed.
- **Transitions:** each join between two clips has a small marker on the timeline. Hover it (or click it) for **None**, **Dissolve** or **Dip to black**, and its **Length** (0.5 s to start with). In the Style tab, **Colour and fades** has **Fade in from black** and **Fade out to black** for the start and end of the video.
- **Colour:** a clip's settings have a **Colour** section with Brightness, Contrast, Saturation and Warmth steppers. For imported video and photos, **Auto** beside them looks at a few frames and sets them to even out the exposure and white balance, gently (footage that already looks right is left alone; ⌘Z undoes it). The Style tab's **Colour and fades** has looks for the whole video: None, Warm, Soft film, Clean, Cool, B&W.

The preview and the MP4 show transitions, fades, colour and titles the same way.

## Imported videos and images

You can edit any video file, not just recordings from the recorder. Press **Import media** in the sidebar, or drop files on it (mp4, mov, m4v, webm, mkv or avi). The editor copies the video into `recordings/`, converting it to H.264 first if it needs to (phone HEVC, rotated video, webm).

Imported videos have no cursor or click data, so there are no auto zooms, click ripples or click sounds. Trim, cuts, speed, zooms you add with **Zoom**, text, music, sounds, styling and export all work. If the video has sound, its settings (double-click it on the timeline) mute it or turn it down, and the export keeps it in step with your cuts and speed changes.

Images (png, jpg, heic, webp, tiff, bmp, and gif, avif or svg, which the editor turns into a PNG first) become a 10-second still clip. Click the dashed box at the end of the clips row to add videos or images to a project (or drop them there); a file dropped anywhere else on the page is ignored instead of opening in the tab, up to 3840 px on the long side. Add zooms to pan around a screenshot, trim it shorter, or slow it down with a speed section to hold it longer.

**Zoom level** runs from 0.5× to 3× in steps of 0.1. Below 1× it zooms out: the recording shrinks around the zoom's spot with the background showing around it, in the preview and the export. On the timeline, drag the middle of a zoom to move it (its length stays) and its edges to resize it; on the video, drag inside a zoom's frame to move where it looks.

## Projects with several clips

A project can be a sequence of up to 50 clips (recordings, imported videos and images), played one after another.

- **Make one:** pick several files at once with **Import media** (or drop them on the sidebar). They become one project, with a clip per file in file-name order ("Step 2" before "Step 10"). One file still makes a project of its own.
- **Add to one:** drop files on the clips row of the timeline: they go in where you drop them (a line shows where), or at the end if you drop them on the dashed space with a picture icon after the last clip.
- **One timeline**, along the finished video, from the top: the ruler with markers, the overlay tracks (once something is on one), the clips as filmstrip tiles, then the Zoom, Speed, Text and Sound lanes. Zooms and speed sections belong to their clip's footage, so they move with it when clips are trimmed or reordered.
- **Put the rows in your own order:** drag a row by its name (On top, Clips, Zoom, Speed, Text or Sound; a grip shows on hover) up or down, say Text to the top while you work on titles. The others slide aside and a line shows where it will go; Esc puts it back. The order is remembered on this Mac (it isn't part of the project, so the export and the review agent don't see it). Right-click a row's name for **Reset row order**.
- **The video stays in view:** scrolling down to the timeline or the panels below it keeps the video pinned at the top, with everything else scrolling under it.
- **Editing clips, like iMovie:** click a tile to select it (purple outline and thin edge bars); Shift-click (or ⌘-click) more tiles to select several, and again to take one out. Several selected clips delete together (Delete), drag together along the clips row (keeping their order), and share one settings card ("3 clips": what you change applies to them all, and a control they differ on shows as mixed); trimming an edge still trims just that clip. Click empty timeline or press Esc to clear the selection; double-click it, or press the **⋯** on it, for its settings (sound, fit, colour, Remove). Drag either edge of any clip to trim it, like Final Cut (the pointer turns into a trim cursor within about 7px of an edge, less on a very narrow clip; pressing an edge selects that clip): the clips after it slide along as you drag, with the new length and the change shown by the edge and the video showing the frame at the new edge. With snapping on, the edge snaps to the playhead and markers within 8px (Option skips it). Esc while dragging leaves it as it was; dragging outward brings back footage trimmed earlier. **Split** (⌘B) cuts the clip under the playhead into two clips, Delete (or **Remove** in its settings) takes it out, and dragging a tile moves it: a copy follows the pointer anywhere, the others make room, and an empty slot and a line show where it will land. Let go off the timeline, or press Esc, and it slides back and nothing changes. ⌘Z undoes any of these. A clip with cuts from before shows each kept piece as its own tile.
- **Clicks:** each click of a recorded take is a small dot on its tile. Click a dot, then Delete (or **Take out this click**) if you didn't mean to tap there: that click gets no ripple, no click sound and no auto zoom. It stays as a hollow ring you can click to bring it back.
- **Resize a clip on the video:** with a clip selected and the playhead on it, its box shows on the video. Drag it to move it and a corner to resize it (it keeps its shape; Shift changes the shape; the opposite corner stays put). While you drag, a light grid shows and the box snaps lightly to the frame's edges and centre lines and the other pictures' edges (and, when moving, the margins); Option or ⌘ skips snapping. **Full size** in its settings puts it back.
- **Text, sounds, music and comments** belong to the project, so a label or a sound can run across a join. When you trim, cut, speed up or reorder clips, they stay on the footage they were on.
- **Mixed shapes:** the frame takes the first clip's shape (the Style tab's shape still sets the outer frame). A clip of another shape gets a blurred copy of itself behind it; its **Fit** buttons switch to black bars or crop.
- **Export** renders the whole sequence, with each clip's own sound in its place.
- **Overlays** put another clip, recording or image on top: see below.

The sidebar lists projects; a file brought in as a clip doesn't show up on its own. The button beside **Demo Studio** folds the sidebar to a slim rail (and back), and it stays that way next time. Double-click a project to rename it, or right-click it for **Rename** and **Delete**. Deleting a project (you confirm in the row) moves it to the Trash with the clips no other project uses. Projects saved before multi-clip support open as one-clip projects and look and export exactly as they did; the first save keeps the old file as a version.

## Overlays: picture in picture and side by side

A layer shows another video or image on top of the project for a while: a small picture in a corner, two videos side by side, one above the other, or full frame.

- **Add one:** drop a video or image file on the strip above the clips row (it says where and when it will start), or on the video itself (from the playhead). It goes in as a picture in the bottom-right corner, running for its own length (4 s for an image).
- **Drag a clip up:** drag a tile from the clips row onto the overlay track (the **On top** row) to play it on top of the video at that time (the main row closes up behind it). Drag it higher to make another track above; a higher track is drawn on top. Drag a layer down into the clips row to put it back in the sequence at that spot.
- **Overlay tracks** sit above the clips row and show each layer as a filmstrip block. Drag it to move it in time or to another track; drag its edges to choose when it comes on and goes (the playhead follows the edge, and the left edge also moves where it starts in its recording). A layer can't run past the end of the video (the end of the clips row); when the last clip is a still picture, pulling a layer's end further holds the picture longer, so the video grows with it. Delete removes the selected one; ⌘Z undoes anything. Shift-click (or ⌘-click) selects several layers: Delete removes them all and dragging one moves them all in time (each keeps its track); settings stay one layer at a time.
- **Pick on the video:** click the video to select the clip on screen, or a layer to select it, just like clicking it on the timeline; Shift- or ⌘-click adds or takes one out, and dragging one of several selected layers moves them all. Double-click opens its settings. (Space or the play button plays; clicking the video no longer does.)
- **On the video:** with a layer selected and the playhead on it, drag it to move it and drag a corner to resize it (it keeps its shape; hold Shift to change the shape, Option or ⌘ to skip snapping). A light grid shows while you drag, and it snaps lightly to the frame's edges and centre lines and the other pictures' edges (and, when moving, the margins). For two clips side by side, shrink the main clip into one half and the layer into the other, or use the side-by-side layout chip.
- **Its settings** (double-click the layer on its track, or select it and press the **⋯** on it): layout chips (each corner, side by side either way, above or below, full frame), Whole or Crop, its sound and volume, corners, shadow, where it starts in its recording, its speed, and Remove.
- **Side by side and above/below** move the main video into its own half while the layer shows: it glides over in 0.4 s and back at the end, as a rounded card with the frame's shadow. The two halves are sized by the two pictures' shapes, so a phone video next to a wide screen recording both show whole.
- Zooms apply to the main video only; text always sits on top of layers. A layer's sound plays in its place in the preview and the export.

## Zooms, pans and markers

- **Zoom** adds a zoom at the playhead; recordings with clicks get one at every click. Click a zoom on the Zoom lane to select it (the playhead goes where you clicked) and open its pop-up; double-click to open it on a closer timeline. Clicking a speed, text, box or music block does the same; with snapping on, a click just inside either end puts the playhead on that end, and a sound puts it at the sound's start.
- **Aim a zoom by dragging the video.** With a zoom selected and the playhead inside it, the video shows a hand and a small crosshair: drag the picture to move where the zoom looks, the way you'd slide a photo under a magnifier.
- **Pans.** With the playhead in a zoom's hold, press **Pan** in its pop-up (or **P**) to add a pan there, then drag the video to choose where it goes. The camera stays at the zoom's level and glides over to the new spot, arriving at the pan's mark, then holds there. Pans show as small diamonds on the zoom; drag one to change when it arrives, click it to pick it (its pop-up sets how long the glide takes), Delete removes it.
- **Markers.** Press **M** to drop a marker at the playhead, like iMovie. Markers sit on the ruler as small flags; click one to jump there, drag it along the ruler to move it (the playhead follows), Delete removes it, ⌘Z brings it back. They stay on the footage they were on when clips change.
- **The timeline's scale** doesn't move while you edit: it keeps the scale it opened with, so trimming or removing clips leaves empty room at the end until the next open. + / − / 0 (or a pinch or ⌘-scroll anywhere over the timeline) zoom the timeline, down to a second on screen (an eighth of the video, for one shorter than 8 seconds). Zoomed in, clicking or dragging the playhead past either end of what's on screen stops it at that end.
- **Saving.** Changes save by themselves after a few quiet seconds, or right away with ⌘S. A small label at the top reads **Unsaved**, **Saving…** or **Saved**; if a save fails it reads **Not saved · Retry**.

## Text

In the **Edit** tab, **T** puts a label in the middle of the video at the playhead, ready to type into. Press Enter to keep it. The **Text** button also offers ready-made titles (Big title, Name and place, Small note), see Vlog tools.

- Drag the text on the video to move it, anywhere in the frame: over the recording or out in the padding around it (a little of it always stays inside the frame). It snaps lightly to the frame's edges and centre lines, the recording area's edges, the pictures' edges and middles and the other text, with a thin purple line; Option or ⌘ skips snapping. Pictures and boxes snap to text the same way. Double-click it to change the words there.
- Drag its block along the **Text** lane to move it in time (across clips too), or drag the block's edges to choose when it shows and goes.
- Click the block (or the text) for its pop-up: the words, a look (Plain, Dark label, Light label), alignment, bold, colour (white, black, purple, orange, blue or any colour from the last swatch), **Shadow** on or off, size and fades.
- Delete removes it; ⌘Z undoes any of these.

Text stays put on the frame when the video zooms, and keeps its place when you change the shape or padding. It's drawn into the MP4 exactly as you see it.

## Review loop

Leave notes on the video and let Claude Code make the changes. It uses your normal Claude Code login, so no API key is needed.

1. In the editor, press **Comment**, click the spot in the video you want changed, and type what should change ("zoom in more on this button", "speed this part up"). Click a pin on the video to read its note and **Mark done**, **Reopen** or **Delete** it there (the same buttons are on each comment in the Comments panel); a done comment shows a tick. Pins sit above everything else on the video.
2. Leave as many comments as you like, then press **Send to agent** in the Comments panel. That sets the video's status to **Changes requested**. (The status shows as a small label beside Versions; click it to mark the video **Approved** when you're happy.)
3. Have Claude Code apply them, either way:
   - leave the watcher running in a terminal: `node scripts/watch-reviews.mjs`. It notices the status change within a few seconds and runs Claude Code headless (about a minute per video), or
   - in a Claude Code session in this folder, run `/apply-comments`.
4. The open editor loads the new edit by itself. Each comment shows what the agent did, or why it couldn't. The status goes back to **In review**, and the edit from before is saved in the **Versions** menu, so you can undo or restore it.

The agent only changes the edit through `scripts/review.mjs`, which checks the change, refuses to overwrite edits it didn't see, and snapshots the old edit first. It can add music and sounds too, including finding free ones online, and text: a comment like "add a label here saying Upload your photo" becomes a text overlay at that moment and spot. Things the editor can't do yet (new footage) are left open with a note.

## Contributing

Issues and pull requests are welcome. This is a small project with a roadmap, so for anything bigger than a bug fix or a small improvement, please open an issue first to talk it through. Check that `npm --prefix editor run build` and `npm --prefix editor test` pass before sending a pull request, and describe how you checked your change.

## License

[MIT](LICENSE)

---

## Phase 1: Recorder

### 1. Build it

You need the Xcode Command Line Tools (`xcode-select --install` if `swiftc` is missing). Full Xcode isn't needed.

```bash
./scripts/build-recorder.sh
```

This creates `bin/demo-recorder`. The script calls `swiftc` directly instead of `swift build`, because SwiftPM doesn't work with some older Command Line Tools versions.

### 2. Grant permissions

macOS grants permissions to **the app you run the recorder from**, not to the recorder itself. Run it from **Terminal** (or iTerm), and grant these to that app:

| Permission | Needed? | Why |
|---|---|---|
| **Screen & System Audio Recording** | **Required** | Records the video |
| **Accessibility** | **Needed for clicks** | Without it, macOS starts the click listener but silently sends it nothing. The recorder then falls back to polling the mouse buttons, which can miss quick trackpad taps |
| Input Monitoring | Alternative | Granting this instead of Accessibility also works for clicks (and `--keys`) |
| **Microphone** | Only for `--mic` | Records your voice to `mic.wav`. macOS asks the first time (or `doctor --fix` asks) |
| **Camera** | Only for `--camera` | Records your camera to `camera.mp4`. macOS asks the first time |
| Cursor position | No permission | Reading where the cursor is (and its shape) needs no permission |

The quick way:

```bash
./bin/demo-recorder doctor --fix
```

This shows what's missing and opens the right System Settings panes (Privacy & Security → Screen & System Audio Recording, and → Accessibility). Switch on **Terminal** in both. If Terminal isn't listed, add it with **+** (it's in Applications → Utilities).

Then **quit Terminal completely (⌘Q) and reopen it**. Screen Recording only takes effect after a restart. Check it worked, including a live 5-second click test:

```bash
./bin/demo-recorder doctor --live
```

Two things to know:
- If you launch the recorder from another app (VS Code's terminal, the Claude app, etc.), that app is the one that needs the permissions. `doctor` tells you which app macOS sees.
- Recent macOS versions sometimes re-ask whether Terminal may keep recording the screen. Choose Allow.

### 3. Record

```bash
./bin/demo-recorder
```

You get a numbered list of displays and windows. Pick one, and recording starts after a 3-second countdown, giving you time to switch to your prototype. **Press Enter in Terminal (or Ctrl-C) to stop.**

Other ways to start:

```bash
./bin/demo-recorder list                               # show displays and windows with IDs
./bin/demo-recorder record --app Figma                 # largest Figma window
./bin/demo-recorder record --app Chrome --title "Prototype"
./bin/demo-recorder record --window 4821
./bin/demo-recorder record --display 1 --duration 20   # whole screen, stops after 20s
./bin/demo-recorder --help                             # every option
```

Useful options: `--countdown 0`, `--fps 30`, `--name checkout-flow`, `--out ~/Movies/demos`, `--show-cursor`, `--codec hevc`.

Sound, camera and shortcuts (each off unless you ask for it):

| Option | What you get | In the editor |
|---|---|---|
| `--mic` | `mic.wav`, your voice (run with no options at all and you're asked "Record your mic too?") | Plays with the video in step, through trims, cuts and speed changes. **Mic** on/off and volume in the clip's settings; Remove pauses, Clean up voice and the waveform use it |
| `--system-audio` | `system.wav`, the computer's sound (not the recorder's own) | **Computer sound** on/off and volume in the clip's settings |
| `--camera` | `camera.mp4` | A round camera bubble in the bottom-left corner, added once when the recording is first opened: an ordinary layer you can move, resize or delete. It stays in step with the clip and shrinks while a zoom is in |
| `--keys` | Shortcuts in `events.json` (⌘, ⌃ or ⌥ combos only; plain typing is never logged) | Each shows as a key-cap pill at the bottom of the video for a moment. **Style → Shortcuts** turns them off or resizes them; select one's mark on the clip and press Delete to take it out |

Every recording also logs the cursor's shape, so the editor draws the pointing hand over links and buttons and the I-beam over text. The format is in [docs/recorder-events.md](docs/recorder-events.md).

### What you get

```
recordings/2026-12-13_14-03-22_figma/
  recording.mp4
  events.json
  mic.wav, system.wav, camera.mp4   (with --mic, --system-audio, --camera)
```

**recording.mp4**
- H.264 at your screen's full Retina resolution, 60 fps.
- **The macOS cursor is hidden on purpose.** The editor draws a smoothed, scalable cursor from `events.json`. That's what makes auto zoom and smooth cursor motion possible. Add `--show-cursor` if you want the real cursor baked in.
- It's variable frame rate: frames are only stored when something on screen changes, which keeps files small.
- H.264 tops out at 4096 px wide, so recordings from 5K/6K displays are scaled down to fit. Add `--codec hevc` to keep full size.

**events.json** is a header describing the recording, then one event per line:

```json
{
  "version" : 1,
  "video" : { "file" : "recording.mp4", "width" : 3024, "height" : 1964, "fps" : 60, "duration" : 12.48, ... },
  "source" : { "kind" : "window", "app" : "Figma", "title" : "Checkout v3", "frame" : { ... }, "scale" : 2 },
  "stats" : { "clicks" : 6, "cursorSamples" : 812, "clickSource" : "event-tap", "droppedFrames" : 0 },
  "units" : { ... plain-English explanation of every field ... },
  "events" : [
    {"t": 0.000, "type": "move", "x": 0.4120, "y": 0.6388},
    {"t": 1.532, "type": "down", "x": 0.7051, "y": 0.2210, "button": "left", "clicks": 1},
    {"t": 1.611, "type": "up", "x": 0.7051, "y": 0.2210, "button": "left", "clicks": 1},
    {"t": 3.020, "type": "scroll", "x": 0.5, "y": 0.5, "dx": 0.0, "dy": -24.0},
    {"t": 4.100, "type": "window", "frame": {"x": 120.0, "y": 80.0, "width": 1440.0, "height": 900.0}}
  ]
}
```

| Field | Meaning |
|---|---|
| `t` | Seconds from the first video frame. Video and events use the same clock, so they line up exactly |
| `x`, `y` | Where the cursor is, as a fraction of the video frame: 0–1 from the top-left. Values outside 0–1 mean the cursor was outside what's being recorded |
| `move` | Cursor position, sampled up to 120×/s (only when it moves) |
| `down` / `up` | Mouse button pressed / released. `clicks` is 2 for the second click of a double-click |
| `scroll` | Scroll wheel or trackpad scroll, in screen points |
| `window` | (Window recordings) the window moved or resized. Positions stay relative to the window |

### Troubleshooting

| Problem | Fix |
|---|---|
| "Screen Recording permission is missing" | Run `doctor --fix`, switch on Terminal, **⌘Q Terminal**, reopen it |
| `stats.clickSource` is `"polling"` | Grant Accessibility to Terminal, ⌘Q, reopen |
| Recording shows a black window | The window is minimized or on another Space. Bring it on screen first |
| Window closed mid-recording | The recorder stops and saves what it captured |
| Build fails | Update the Command Line Tools (Software Update, or `xcode-select --install`) |

### How it works

- `recorder/Sources/DemoRecorder/VideoWriter.swift` captures frames with ScreenCaptureKit and encodes them to MP4 with AVAssetWriter. It writes frames itself, rather than letting macOS write the file, so it knows the exact timestamp of the first frame. That timestamp is `t = 0`.
- `EventLogger.swift` polls the cursor position 120×/s and listens for clicks and scrolls with a listen-only event tap. It can only observe input, never change or block it. It records no typing: with `--keys` it logs only shortcuts (a key pressed with ⌘ or ⌃ held, or a non-typing key with ⌥), and nothing at all while a password field is focused.
- `EventsFile.swift` writes `events.json`. `Doctor.swift` and `Permissions.swift` handle the permission checks.

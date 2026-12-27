# Demo Studio

Turn a screen recording into a demo you can post. Demo Studio records your Mac's screen, zooms in on what you click, and lets you cut, caption and style the video in your browser.

Everything runs on your Mac, and every edit is a plain file you can open and read. Your videos are never uploaded.

## What it does

- **Records** the screen or one window, and logs every click and cursor move, with your mic, computer sound or camera if you want them.
- **Zooms by itself** toward each click. Move, resize or remove any zoom.
- **Cuts like a video editor:** trim, split, speed up, remove pauses, and put up to 50 clips in one project.
- **Edits by transcript:** delete words and the video skips them.
- **Adds captions and text,** with a choice of fonts.
- **Styles the frame:** backgrounds, padding, rounded corners, a browser bar or a phone around the picture.
- **Hides private things** with a blur you can aim and time.
- **Exports MP4,** up to 4K, on your Mac.
- **Takes notes:** pin comments on the video and have Claude Code make the changes. Optional.

Imported videos and photos work too, though automatic zooms need clicks recorded with Demo Studio.

## What you need

- **macOS 13 or later**
- **Xcode Command Line Tools:** `xcode-select --install`
- **Node.js** 20.19 or later in version 20, or 22.12 or later
- **Google Chrome** in `/Applications`, and **ffmpeg:** `brew install ffmpeg` (both are for exporting)

## Start

```bash
git clone https://github.com/elliejhuang/demo-studio.git
cd demo-studio
./scripts/setup.sh
```

The script checks the list above, builds the recorder, installs the editor and opens it at the address it prints, usually http://localhost:5173. If something is missing, it says what to install and stops. It's safe to run again. Next time, start the editor with `npm --prefix editor run dev`.

**Already have a video?** Press **Import media** and start editing.

**To record your screen,** allow it once, then quit Terminal (⌘Q) and open it again:

```bash
./bin/demo-recorder doctor --fix
```

After that, record with:

```bash
./bin/demo-recorder
```

Pick a screen or window, use your app, and press Enter in Terminal to stop. The recording appears at the top of the editor's sidebar. When you're done, press the export button at the top right, then **YouTube 1080p**. The video lands in `outputs/`.

### Captions

Captions and editing by transcript listen to your video on your Mac, in English. They need whisper.cpp and a speech model (about 150 MB):

```bash
brew install whisper-cpp
```

```bash
curl -L --create-dirs -o models/ggml-base.en.bin https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin
```

## More

- [The Mac app](docs/app.md): building Demo Studio as an app that needs no Terminal
- [The editor, in detail](docs/editor.md): every tool, and the keyboard shortcuts
- [The recorder](docs/recorder.md): permissions, options and fixes
- [The edit file](docs/edit-spec.md) and [the click log](docs/recorder-events.md), if you want to read or write them yourself

Your recordings, edits, exports and music stay in `recordings/`, `projects/`, `outputs/` and `audio/`. Git ignores all four, so they never leave your Mac with the code.

## Contributing

Issues and pull requests are welcome. For anything bigger than a bug fix or a small improvement, please open an issue first to talk it through. Check that `npm --prefix editor run build` and `npm --prefix editor test` pass before sending a pull request, and describe how you checked your change.

## License

[MIT](LICENSE)

import AppKit
import CoreMedia
import Foundation

struct CLIError: Error, CustomStringConvertible {
    let message: String
    init(_ message: String) { self.message = message }
    var description: String { message }
}

enum CLI {
    static let version = "0.1.0"

    static func main(_ arguments: [String]) async -> Int32 {
        var args = arguments
        if args.contains("--version") || args.first == "version" {
            print("demo-recorder \(version)")
            return 0
        }
        if args.contains("--help") || args.contains("-h") || args.first == "help" {
            printUsage()
            return 0
        }

        let command: String
        if let first = args.first, !first.hasPrefix("-") {
            command = first
            args.removeFirst()
        } else {
            command = "record"
        }

        do {
            switch command {
            case "record":
                return try await Session.run(try RecordOptions.parse(args))
            case "list":
                return try await Targets.printList()
            case "doctor":
                return await Doctor.run(fix: args.contains("--fix"), live: args.contains("--live"))
            default:
                printError("Unknown command '\(command)'.\n")
                printUsage()
                return 2
            }
        } catch let error as CLIError {
            printError(error.message)
            return 1
        } catch {
            printError(error.localizedDescription)
            return 1
        }
    }

    static func printUsage() {
        print("""
        demo-recorder \(version) — records your screen or one window, plus every click and
        cursor position, for Demo Studio.

        USAGE
          demo-recorder                     Pick a display or window from a list, then record
          demo-recorder record [options]    Record (same as above when no target is given)
          demo-recorder list                Show displays and windows with their IDs
          demo-recorder doctor [--fix] [--live]
                                            Check permissions. --fix opens the right System
                                            Settings panes; --live runs a 5-second click test.

        RECORD OPTIONS
          --display <id>       Record a whole display (IDs from `list`)
          --window <id>        Record a single window (IDs from `list`)
          --app <name>         Record the largest window of an app, e.g. --app Figma
          --title <text>       With --app: pick the window whose title contains <text>
          --out <folder>       Where recordings go (default: <studio>/recordings)
          --name <name>        Name for this recording's folder
          --fps <n>            Frame rate, default 60
          --countdown <sec>    Countdown before recording starts, default 3 (0 to skip)
          --duration <sec>     Stop automatically after this many seconds
          --show-cursor        Bake the macOS cursor into the video. Off by default, because
                               the editor draws its own smoothed cursor from events.json.
          --codec <h264|hevc>  Default h264. H.264 caps at 4096 px wide, so 5K/6K displays
                               are scaled down; use hevc to keep full resolution.

        SOUND, CAMERA AND SHORTCUTS (each off unless you ask for it)
          --mic                Record your microphone to mic.wav. macOS asks for Microphone
                               permission the first time. Run with no options at all and
                               you're asked "Record your mic too?" instead.
          --system-audio       Record the computer's sound to system.wav (not the recorder's own)
          --camera             Record your camera to camera.mp4 (asks for Camera permission)
          --keys               Log keyboard shortcuts (⌘, ⌃ or ⌥ combos, like ⌘D) so the editor
                               can show them. Plain typing is never logged.

        STOP RECORDING
          Press Enter (or Ctrl-C). Each recording is a folder with:
            recording.mp4   the video
            events.json     clicks, cursor positions and types, scrolls (and shortcuts with
                            --keys), timed to the video
            mic.wav, system.wav, camera.mp4   with --mic, --system-audio, --camera
        """)
    }
}

// MARK: - Options

struct RecordOptions {
    var displayID: CGDirectDisplayID?
    var windowID: CGWindowID?
    var app: String?
    var title: String?
    var out: String?
    var name: String?
    var fps = 60
    var countdown = 3
    var duration: Double?
    var showCursor = false
    var codec = "h264"
    var mic = false
    var systemAudio = false
    var camera = false
    var keys = false
    /// `demo-recorder` / `demo-recorder record` with no options: ask about the mic.
    var noOptions = false

    var hasExplicitTarget: Bool { displayID != nil || windowID != nil || app != nil }

    static func parse(_ args: [String]) throws -> RecordOptions {
        var options = RecordOptions()
        options.noOptions = args.isEmpty
        var i = 0

        func value() throws -> String {
            i += 1
            guard i < args.count else { throw CLIError("Missing value after \(args[i - 1]).") }
            return args[i]
        }
        func number<T: LosslessStringConvertible>(_ flag: String) throws -> T {
            let raw = try value()
            guard let n = T(raw) else { throw CLIError("\(flag) expects a number, got '\(raw)'.") }
            return n
        }

        while i < args.count {
            let flag = args[i]
            switch flag {
            case "--display": options.displayID = try number(flag)
            case "--window": options.windowID = try number(flag)
            case "--app": options.app = try value()
            case "--title": options.title = try value()
            case "--out": options.out = try value()
            case "--name": options.name = try value()
            case "--fps": options.fps = try number(flag)
            case "--countdown": options.countdown = try number(flag)
            case "--duration": options.duration = try number(flag)
            case "--show-cursor": options.showCursor = true
            case "--mic": options.mic = true
            case "--system-audio": options.systemAudio = true
            case "--camera": options.camera = true
            case "--keys": options.keys = true
            case "--codec":
                let codec = try value().lowercased()
                guard codec == "h264" || codec == "hevc" else {
                    throw CLIError("--codec must be h264 or hevc.")
                }
                options.codec = codec
            default:
                throw CLIError("Unknown option '\(flag)'. Run `demo-recorder --help`.")
            }
            i += 1
        }

        guard (1...120).contains(options.fps) else { throw CLIError("--fps must be between 1 and 120.") }
        guard options.countdown >= 0 else { throw CLIError("--countdown can't be negative.") }
        if let d = options.duration, d <= 0 { throw CLIError("--duration must be positive.") }
        let targets = [options.displayID != nil, options.windowID != nil, options.app != nil].filter { $0 }
        guard targets.count <= 1 else { throw CLIError("Choose one of --display, --window or --app.") }
        if options.title != nil && options.app == nil { throw CLIError("--title only works with --app.") }
        return options
    }
}

// MARK: - Small shared helpers

enum HostClock {
    /// Seconds on the host clock — the same clock ScreenCaptureKit stamps video frames with,
    /// so cursor events and frames line up exactly.
    static var now: CMTime { CMClockGetTime(CMClockGetHostTimeClock()) }
    static var seconds: Double { now.seconds }
}

enum Terminal {
    static let isInteractive = isatty(STDIN_FILENO) != 0
    static let isOutputTTY = isatty(STDOUT_FILENO) != 0
}

func printError(_ message: String) {
    FileHandle.standardError.write(("Error: " + message + "\n").data(using: .utf8)!)
}

func printWarning(_ message: String) {
    FileHandle.standardError.write(("Note: " + message + "\n").data(using: .utf8)!)
}

/// Routes Ctrl-C / SIGTERM: during a recording they stop and save it; otherwise they quit.
final class SignalRouter: @unchecked Sendable {
    static let shared = SignalRouter()
    private let lock = NSLock()
    private var handler: (() -> Void)?
    private var sources: [DispatchSourceSignal] = []

    func install() {
        for sig in [SIGINT, SIGTERM] {
            signal(sig, SIG_IGN)
            let source = DispatchSource.makeSignalSource(signal: sig, queue: .main)
            source.setEventHandler { [weak self] in
                guard let self else { return }
                self.lock.lock()
                let handler = self.handler
                self.lock.unlock()
                if let handler {
                    handler()
                } else {
                    print("")
                    exit(130)
                }
            }
            source.resume()
            sources.append(source)
        }
    }

    func setHandler(_ handler: (() -> Void)?) {
        lock.lock()
        self.handler = handler
        lock.unlock()
    }
}

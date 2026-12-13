import AppKit
import ScreenCaptureKit

/// What we're recording: a whole display or one window.
struct CaptureTarget {
    enum Kind: String { case display, window }

    let kind: Kind
    let filter: SCContentFilter
    let displayID: CGDirectDisplayID?
    let windowID: CGWindowID?
    let appName: String?
    let title: String?
    /// Area being captured, in global screen points (origin top-left of the main display).
    let frame: CGRect
    /// Pixels per point of the screen the target is on (2 on Retina).
    let scale: CGFloat

    var label: String {
        switch kind {
        case .display:
            return "Display \(displayID ?? 0)"
        case .window:
            let name = appName ?? "Window"
            if let title, !title.isEmpty { return "\(name) — \(title)" }
            return name
        }
    }
}

enum Targets {
    private static let ignoredApps: Set<String> = [
        "Window Server", "Dock", "Control Center", "Notification Center", "SystemUIServer",
        "Wallpaper", "Spotlight", "TextInputMenuAgent", "Screenshot", "universalAccessAuthWarn",
    ]

    static func shareableContent() async throws -> SCShareableContent {
        do {
            return try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true)
        } catch {
            throw CLIError("""
            macOS refused to list screens and windows (\(error.localizedDescription)).
            This almost always means Screen Recording permission is missing.
            Run `demo-recorder doctor --fix`, grant it, then quit and reopen \(Permissions.hostAppName).
            """)
        }
    }

    /// Normal app windows big enough to be worth recording, largest first within each app.
    static func recordableWindows(_ content: SCShareableContent) -> [SCWindow] {
        let ownPID = ProcessInfo.processInfo.processIdentifier
        return content.windows
            .filter { window in
                guard window.windowLayer == 0, window.isOnScreen,
                      window.frame.width >= 200, window.frame.height >= 120,
                      let app = window.owningApplication,
                      app.processID != ownPID,
                      !ignoredApps.contains(app.applicationName)
                else { return false }
                return true
            }
            .sorted { a, b in
                let appA = a.owningApplication?.applicationName ?? ""
                let appB = b.owningApplication?.applicationName ?? ""
                if appA != appB { return appA.localizedCaseInsensitiveCompare(appB) == .orderedAscending }
                return a.frame.width * a.frame.height > b.frame.width * b.frame.height
            }
    }

    static func sortedDisplays(_ content: SCShareableContent) -> [SCDisplay] {
        let main = CGMainDisplayID()
        return content.displays.sorted { a, b in
            if a.displayID == main { return true }
            if b.displayID == main { return false }
            return a.displayID < b.displayID
        }
    }

    // MARK: Building targets

    static func target(for display: SCDisplay) -> CaptureTarget {
        CaptureTarget(
            kind: .display,
            filter: SCContentFilter(display: display, excludingWindows: []),
            displayID: display.displayID,
            windowID: nil,
            appName: nil,
            title: nil,
            frame: CGDisplayBounds(display.displayID),
            scale: displayScale(display.displayID)
        )
    }

    static func target(for window: SCWindow) -> CaptureTarget {
        CaptureTarget(
            kind: .window,
            filter: SCContentFilter(desktopIndependentWindow: window),
            displayID: nil,
            windowID: window.windowID,
            appName: window.owningApplication?.applicationName,
            title: window.title,
            frame: window.frame,
            scale: scale(containing: window.frame)
        )
    }

    static func displayScale(_ id: CGDirectDisplayID) -> CGFloat {
        guard let mode = CGDisplayCopyDisplayMode(id), mode.width > 0 else { return 2 }
        return CGFloat(mode.pixelWidth) / CGFloat(mode.width)
    }

    static func scale(containing rect: CGRect) -> CGFloat {
        var id = CGDirectDisplayID()
        var count: UInt32 = 0
        let center = CGPoint(x: rect.midX, y: rect.midY)
        if CGGetDisplaysWithPoint(center, 1, &id, &count) != .success || count == 0 {
            id = CGMainDisplayID()
        }
        return displayScale(id)
    }

    /// Native pixel size, capped to what the encoder can handle. Always even (H.264 requires it).
    static func outputSize(for target: CaptureTarget, codec: String) -> (width: Int, height: Int, downscaled: Bool) {
        var w = Double(target.frame.width * target.scale)
        var h = Double(target.frame.height * target.scale)
        var factor = 1.0
        if codec == "h264" {
            // H.264 level 5.2: max 4096 px per side and 9,437,184 px per frame.
            factor = min(1, 4096 / w, 4096 / h, (9_437_184 / (w * h)).squareRoot())
        } else {
            factor = min(1, 8192 / w, 8192 / h)
        }
        w *= factor
        h *= factor
        return (Int(w) & ~1, Int(h) & ~1, factor < 0.999)
    }

    // MARK: Resolving what to record

    static func resolve(_ options: RecordOptions) async throws -> CaptureTarget {
        let content = try await shareableContent()

        if let id = options.displayID {
            guard let display = content.displays.first(where: { $0.displayID == id }) else {
                throw CLIError("No display with ID \(id). Run `demo-recorder list` to see IDs.")
            }
            return target(for: display)
        }

        if let id = options.windowID {
            guard let window = content.windows.first(where: { $0.windowID == id }) else {
                throw CLIError("No on-screen window with ID \(id). Run `demo-recorder list` to see IDs.")
            }
            return target(for: window)
        }

        if let appQuery = options.app {
            let matches = recordableWindows(content).filter {
                ($0.owningApplication?.applicationName ?? "").localizedCaseInsensitiveContains(appQuery)
            }
            let picked: SCWindow?
            if let titleQuery = options.title {
                picked = matches.first { ($0.title ?? "").localizedCaseInsensitiveContains(titleQuery) }
            } else {
                picked = matches.first
            }
            guard let window = picked else {
                let what = options.title.map { "'\(appQuery)' with a title containing '\($0)'" } ?? "'\(appQuery)'"
                throw CLIError("No visible window found for \(what). Is it open and not minimized?")
            }
            return target(for: window)
        }

        if Terminal.isInteractive {
            return try pickInteractively(content)
        }

        // Non-interactive with no target (e.g. launched by another program): main display.
        guard let main = sortedDisplays(content).first else { throw CLIError("No displays found.") }
        return target(for: main)
    }

    private static func pickInteractively(_ content: SCShareableContent) throws -> CaptureTarget {
        let displays = sortedDisplays(content)
        let windows = recordableWindows(content)
        var choices: [CaptureTarget] = []

        print("What do you want to record?\n")
        print("  Displays")
        for display in displays {
            let t = target(for: display)
            choices.append(t)
            let main = display.displayID == CGMainDisplayID() ? "  (main)" : ""
            print(String(format: "  %3d  ", choices.count) + "Display \(display.displayID) — \(sizeText(t))\(main)")
        }
        if !windows.isEmpty {
            print("\n  Windows")
            for window in windows {
                let t = target(for: window)
                choices.append(t)
                print(String(format: "  %3d  ", choices.count) + "\(t.label)  ·  \(sizeText(t))")
            }
        }

        while true {
            print("\nNumber to record (Enter = 1, q = quit): ", terminator: "")
            guard let line = readLine()?.trimmingCharacters(in: .whitespaces) else {
                throw CLIError("No selection made.")
            }
            if line.lowercased() == "q" { exit(0) }
            if line.isEmpty { return choices[0] }
            if let n = Int(line), (1...choices.count).contains(n) { return choices[n - 1] }
            print("Please type a number from 1 to \(choices.count).")
        }
    }

    static func sizeText(_ t: CaptureTarget) -> String {
        let scale = t.scale == t.scale.rounded() ? "\(Int(t.scale))x" : String(format: "%.2fx", t.scale)
        return "\(Int(t.frame.width))×\(Int(t.frame.height)) pt @\(scale)"
    }

    // MARK: list command

    static func printList() async throws -> Int32 {
        let content = try await shareableContent()
        print("Displays")
        for display in sortedDisplays(content) {
            let t = target(for: display)
            let main = display.displayID == CGMainDisplayID() ? " (main)" : ""
            print("  --display \(display.displayID)".padding(toLength: 22, withPad: " ", startingAt: 0)
                  + "\(sizeText(t))\(main)")
        }
        print("\nWindows")
        let windows = recordableWindows(content)
        if windows.isEmpty { print("  (no visible app windows)") }
        for window in windows {
            let t = target(for: window)
            print("  --window \(window.windowID)".padding(toLength: 22, withPad: " ", startingAt: 0)
                  + "\(t.label)  ·  \(sizeText(t))")
        }
        return 0
    }
}

import AppKit
import AVFoundation
import Foundation

/// `demo-recorder doctor`: shows which permissions are granted and how to fix the rest.
enum Doctor {
    static func run(fix: Bool, live: Bool) async -> Int32 {
        let host = Permissions.hostAppName
        let screen = Permissions.screenRecording
        let accessibility = Permissions.accessibility
        let inputMonitoring = Permissions.inputMonitoring
        let tap = Permissions.canListenForClicks && EventLogger.canCreateTap()

        print("demo-recorder \(CLI.version) · macOS \(ProcessInfo.processInfo.operatingSystemVersionString)\n")
        print("macOS gives these permissions to the app you run the recorder from: \(host).\n")
        row(screen, "Screen Recording", screen ? "granted" : "MISSING — required to record video")
        row(accessibility, "Accessibility", accessibility ? "granted" : "missing — recommended for reliable click logging")
        row(inputMonitoring, "Input Monitoring", inputMonitoring ? "granted" : "not granted — only needed if click logging fails",
            optional: true)
        row(tap, "Click logging", tap
            ? "click listener active"
            : "using polling fallback (can miss quick trackpad taps) — grant Accessibility to fix")
        row(true, "Cursor tracking", "works (needs no permission)")
        let mic = Permissions.microphone
        row(mic == .authorized, "Microphone", statusText(mic, "only needed for --mic"), optional: true)
        let camera = Permissions.camera
        row(camera == .authorized, "Camera", statusText(camera, "only needed for --camera"), optional: true)

        let missing = !screen || !accessibility || !tap
        if fix {
            print("")
            if !screen {
                Permissions.requestScreenRecording()
                Permissions.open(.screenRecording)
                print("→ Opened Screen & System Audio Recording. Turn on \(host).")
            }
            if !accessibility {
                Permissions.requestAccessibility()
                Permissions.open(.accessibility)
                print("→ Opened Accessibility. Turn on \(host).")
            }
            if !tap && accessibility {
                Permissions.requestInputMonitoring()
                Permissions.open(.inputMonitoring)
                print("→ Opened Input Monitoring. Turn on \(host).")
            }
            var openedOptional = false
            if mic == .notDetermined {
                // Shows macOS's own "Allow microphone?" prompt, for \(host).
                let granted = await AVCaptureDevice.requestAccess(for: .audio)
                print(granted ? "→ Microphone allowed." : "→ Microphone not allowed (only needed for --mic).")
            } else if mic != .authorized {
                Permissions.open(.microphone)
                print("→ Opened Microphone. Turn on \(host) (only needed for --mic).")
                openedOptional = true
            }
            if camera == .denied || camera == .restricted {
                Permissions.open(.camera)
                print("→ Opened Camera. Turn on \(host) (only needed for --camera).")
                openedOptional = true
            }
            if missing || openedOptional {
                print("\nAfter switching them on, quit \(host) completely (⌘Q), reopen it and run `demo-recorder doctor` again.")
            } else {
                print("Nothing to fix.")
            }
        } else if missing {
            print("\nRun `demo-recorder doctor --fix` to open the right System Settings panes.")
        }

        if live {
            await liveClickTest()
        }
        return screen ? 0 : 1
    }

    private static func statusText(_ status: AVAuthorizationStatus, _ use: String) -> String {
        switch status {
        case .authorized: return "granted"
        case .notDetermined: return "not asked yet — \(use); macOS asks the first time"
        case .restricted: return "blocked by a device policy — \(use)"
        default: return "denied — \(use)"
        }
    }

    private static func row(_ ok: Bool, _ name: String, _ detail: String, optional: Bool = false) {
        let mark = ok ? "\u{1B}[32m✓\u{1B}[0m" : (optional ? "·" : "\u{1B}[31m✗\u{1B}[0m")
        print("  \(mark) \(name.padding(toLength: 18, withPad: " ", startingAt: 0))\(detail)")
    }

    private static func liveClickTest() async {
        let logger = EventLogger(frame: CGDisplayBounds(CGMainDisplayID()), windowID: nil, logKeys: true)
        logger.start()
        print("\nLive test: in the next 5 seconds, click a few times, point at a link and some text,")
        print("and press a shortcut or two (⌘C, ⌥⇧↑…). Plain typing isn't logged.")
        try? await Task.sleep(nanoseconds: 5_000_000_000)
        let events = logger.stop()
        let downs = events.filter { $0.kind == .down }.count
        let moves = events.filter { $0.kind == .move }.count
        print("  Logged \(downs) click\(downs == 1 ? "" : "s") and \(moves) cursor positions"
              + " (via \(logger.usingEventTap ? "event tap" : "polling")).")
        var types: [String] = []
        for sample in logger.recordedCursorTypes where !types.contains(sample.value) { types.append(sample.value) }
        print("  Cursor types: \(types.isEmpty ? "none seen" : types.joined(separator: ", "))")
        let keys = logger.recordedKeys.map(\.value)
        print("  Shortcuts: " + (logger.loggingKeys
            ? (keys.isEmpty ? "none pressed" : keys.joined(separator: " "))
            : "can't be logged — grant Accessibility to \(Permissions.hostAppName)"))
        if downs == 0 {
            print("  No clicks seen. If you did click, grant Accessibility (and Input Monitoring) to \(Permissions.hostAppName).")
        }
    }
}

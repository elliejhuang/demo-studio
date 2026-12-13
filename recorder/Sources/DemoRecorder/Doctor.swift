import AppKit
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
            if missing {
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

    private static func row(_ ok: Bool, _ name: String, _ detail: String, optional: Bool = false) {
        let mark = ok ? "\u{1B}[32m✓\u{1B}[0m" : (optional ? "·" : "\u{1B}[31m✗\u{1B}[0m")
        print("  \(mark) \(name.padding(toLength: 18, withPad: " ", startingAt: 0))\(detail)")
    }

    private static func liveClickTest() async {
        let logger = EventLogger(frame: CGDisplayBounds(CGMainDisplayID()), windowID: nil)
        logger.start()
        print("\nLive test: move the mouse and click anywhere a few times in the next 5 seconds…")
        try? await Task.sleep(nanoseconds: 5_000_000_000)
        let events = logger.stop()
        let downs = events.filter { $0.kind == .down }.count
        let moves = events.filter { $0.kind == .move }.count
        print("  Logged \(downs) click\(downs == 1 ? "" : "s") and \(moves) cursor positions"
              + " (via \(logger.usingEventTap ? "event tap" : "polling")).")
        if downs == 0 {
            print("  No clicks seen. If you did click, grant Accessibility (and Input Monitoring) to \(Permissions.hostAppName).")
        }
    }
}

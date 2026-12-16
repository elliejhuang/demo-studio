import AppKit
import ApplicationServices
import AVFoundation

/// macOS privacy permissions. They belong to the app that launched this tool
/// (Terminal, iTerm, VS Code…), not to demo-recorder itself.
enum Permissions {
    static var screenRecording: Bool { CGPreflightScreenCaptureAccess() }
    static var accessibility: Bool { AXIsProcessTrusted() }
    static var inputMonitoring: Bool { CGPreflightListenEventAccess() }
    /// Only needed for --mic / --camera. Checking never prompts.
    static var microphone: AVAuthorizationStatus { AVCaptureDevice.authorizationStatus(for: .audio) }
    static var camera: AVAuthorizationStatus { AVCaptureDevice.authorizationStatus(for: .video) }

    /// Without one of these, macOS lets a click listener start but silently delivers it nothing
    /// (seen on macOS 27), so the listener is only trusted when one is granted.
    static var canListenForClicks: Bool { accessibility || inputMonitoring }

    static func requestScreenRecording() { _ = CGRequestScreenCaptureAccess() }
    static func requestInputMonitoring() { _ = CGRequestListenEventAccess() }
    static func requestAccessibility() {
        let options = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary
        _ = AXIsProcessTrustedWithOptions(options)
    }

    enum Pane: String {
        case screenRecording = "Privacy_ScreenCapture"
        case accessibility = "Privacy_Accessibility"
        case inputMonitoring = "Privacy_ListenEvent"
        case microphone = "Privacy_Microphone"
        case camera = "Privacy_Camera"
    }

    static func open(_ pane: Pane) {
        if let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?\(pane.rawValue)") {
            NSWorkspace.shared.open(url)
        }
    }

    /// Best guess at the app macOS will attribute permissions to.
    static var hostAppName: String {
        let env = ProcessInfo.processInfo.environment
        if let bundleID = env["__CFBundleIdentifier"],
           let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier: bundleID) {
            return url.deletingPathExtension().lastPathComponent
        }
        switch env["TERM_PROGRAM"] {
        case "Apple_Terminal": return "Terminal"
        case "iTerm.app": return "iTerm"
        case "vscode": return "Visual Studio Code"
        case "WarpTerminal": return "Warp"
        case "ghostty": return "Ghostty"
        case let other?: return other
        case nil: return "your terminal app"
        }
    }
}

import AppKit
import Foundation

// Unbuffered stdout so the live "● REC" status line updates in place.
setvbuf(stdout, nil, _IONBF, 0)

// ScreenCaptureKit needs a window-server connection, which a bare CLI process
// doesn't have until something from AppKit opens one.
_ = NSApplication.shared
NSApp.setActivationPolicy(.prohibited)

SignalRouter.shared.install()

let cliArguments = Array(CommandLine.arguments.dropFirst())
Task.detached {
    let code = await CLI.main(cliArguments)
    exit(code)
}

// The main run loop drives the mouse event tap and signal handling.
RunLoop.main.run()

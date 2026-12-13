import AppKit
import CoreGraphics

/// One logged input event, timed on the host clock (converted to video time when saved).
struct RawEvent {
    enum Kind: String { case move, down, up, scroll, window }

    var host: Double
    var kind: Kind
    /// Position as a fraction of the captured area (0–1, top-left origin). Outside 0–1 = off-target.
    var x: Double = 0
    var y: Double = 0
    var button: String?
    var clicks: Int?
    var dx: Double?
    var dy: Double?
    /// For `window` events: the window's new frame in global screen points.
    var frame: CGRect?
}

/// Logs cursor positions, clicks and scrolls while recording.
///
/// - Cursor position: polled 120×/s. Reading the cursor position needs no permission.
/// - Clicks & scrolls: a listen-only event tap. If macOS blocks the tap, clicks fall back to
///   polling the mouse buttons, which works but can miss very quick trackpad taps.
/// - Window recordings: the window's frame is polled 10×/s so positions stay relative to the
///   window even if you move it.
final class EventLogger: @unchecked Sendable {
    private let queue = DispatchQueue(label: "demo-recorder.events", qos: .userInteractive)
    private let windowID: CGWindowID?
    private var frame: CGRect
    private var events: [RawEvent] = []
    private var lastCursor: CGPoint?
    private var tap: CFMachPort?
    private var tapSource: CFRunLoopSource?
    private var cursorTimer: DispatchSourceTimer?
    private var windowTimer: DispatchSourceTimer?
    private var polledButtonsDown: Set<String> = []
    private var clicks = 0
    private var cursorSamples = 0

    private(set) var usingEventTap = false

    init(frame: CGRect, windowID: CGWindowID?) {
        self.frame = frame
        self.windowID = windowID
    }

    var clickCount: Int { queue.sync { clicks } }
    var cursorSampleCount: Int { queue.sync { cursorSamples } }
    var currentFrame: CGRect { queue.sync { frame } }

    func start() {
        usingEventTap = Permissions.canListenForClicks && installTap()
        cursorTimer = makeTimer(hz: 120) { [weak self] in self?.pollCursor() }
        if windowID != nil {
            windowTimer = makeTimer(hz: 10) { [weak self] in self?.pollWindow() }
        }
    }

    /// Stops logging and returns everything captured, in time order.
    func stop() -> [RawEvent] {
        cursorTimer?.cancel()
        windowTimer?.cancel()
        if let tap {
            CGEvent.tapEnable(tap: tap, enable: false)
            if let tapSource { CFRunLoopRemoveSource(CFRunLoopGetMain(), tapSource, .commonModes) }
            CFMachPortInvalidate(tap)
        }
        tap = nil
        tapSource = nil
        return queue.sync { events.sorted { $0.host < $1.host } }
    }

    /// Whether macOS currently allows a listen-only mouse event tap for this process.
    static func canCreateTap() -> Bool {
        let mask = CGEventMask(1) << CGEventMask(CGEventType.leftMouseDown.rawValue)
        guard let tap = CGEvent.tapCreate(
            tap: .cgSessionEventTap, place: .headInsertEventTap, options: .listenOnly,
            eventsOfInterest: mask, callback: { _, _, event, _ in Unmanaged.passUnretained(event) },
            userInfo: nil
        ) else { return false }
        CFMachPortInvalidate(tap)
        return true
    }

    // MARK: Event tap (clicks + scroll)

    private func installTap() -> Bool {
        let types: [CGEventType] = [
            .leftMouseDown, .leftMouseUp, .rightMouseDown, .rightMouseUp,
            .otherMouseDown, .otherMouseUp, .scrollWheel,
        ]
        let mask = types.reduce(CGEventMask(0)) { $0 | (CGEventMask(1) << CGEventMask($1.rawValue)) }
        guard let tap = CGEvent.tapCreate(
            tap: .cgSessionEventTap,
            place: .headInsertEventTap,
            options: .listenOnly,
            eventsOfInterest: mask,
            callback: eventTapCallback,
            userInfo: Unmanaged.passUnretained(self).toOpaque()
        ) else { return false }

        let source = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, tap, 0)
        CFRunLoopAddSource(CFRunLoopGetMain(), source, .commonModes)
        CGEvent.tapEnable(tap: tap, enable: true)
        self.tap = tap
        self.tapSource = source
        return true
    }

    fileprivate func handleTap(type: CGEventType, event: CGEvent) {
        if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
            if let tap { CGEvent.tapEnable(tap: tap, enable: true) }
            return
        }
        let host = HostClock.seconds
        let location = event.location
        let clickState = Int(event.getIntegerValueField(.mouseEventClickState))

        var kind: RawEvent.Kind
        var button: String?
        var dx: Double?
        var dy: Double?
        switch type {
        case .leftMouseDown: kind = .down; button = "left"
        case .leftMouseUp: kind = .up; button = "left"
        case .rightMouseDown: kind = .down; button = "right"
        case .rightMouseUp: kind = .up; button = "right"
        case .otherMouseDown, .otherMouseUp:
            kind = type == .otherMouseDown ? .down : .up
            let number = event.getIntegerValueField(.mouseEventButtonNumber)
            button = number == 2 ? "middle" : "button\(number)"
        case .scrollWheel:
            kind = .scroll
            dy = event.getDoubleValueField(.scrollWheelEventPointDeltaAxis1)
            dx = event.getDoubleValueField(.scrollWheelEventPointDeltaAxis2)
            if dx == 0 && dy == 0 { return }
        default:
            return
        }

        queue.async {
            var e = RawEvent(host: host, kind: kind)
            (e.x, e.y) = self.normalized(location)
            e.button = button
            e.dx = dx
            e.dy = dy
            if kind == .down || kind == .up { e.clicks = max(clickState, 1) }
            if kind == .down { self.clicks += 1 }
            self.events.append(e)
        }
    }

    // MARK: Polling (cursor, fallback buttons, window frame)

    private func pollCursor() {
        guard let location = CGEvent(source: nil)?.location else { return }
        let host = HostClock.seconds

        if let last = lastCursor, abs(last.x - location.x) < 0.05, abs(last.y - location.y) < 0.05 {
            // unchanged
        } else {
            lastCursor = location
            var e = RawEvent(host: host, kind: .move)
            (e.x, e.y) = normalized(location)
            events.append(e)
            cursorSamples += 1
        }

        guard !usingEventTap else { return }
        let buttons: [(String, CGMouseButton)] = [("left", .left), ("right", .right)]
        for (name, button) in buttons {
            let isDown = CGEventSource.buttonState(.combinedSessionState, button: button)
            let wasDown = polledButtonsDown.contains(name)
            guard isDown != wasDown else { continue }
            if isDown { polledButtonsDown.insert(name); clicks += 1 } else { polledButtonsDown.remove(name) }
            var e = RawEvent(host: host, kind: isDown ? .down : .up)
            (e.x, e.y) = normalized(location)
            e.button = name
            events.append(e)
        }
    }

    private func pollWindow() {
        guard let windowID,
              let info = CGWindowListCopyWindowInfo([.optionIncludingWindow], windowID) as? [[String: Any]],
              let boundsDict = info.first?[kCGWindowBounds as String] as? NSDictionary,
              let bounds = CGRect(dictionaryRepresentation: boundsDict as CFDictionary),
              bounds.width > 0, bounds.height > 0
        else { return }
        guard bounds != frame else { return }
        frame = bounds
        var e = RawEvent(host: HostClock.seconds, kind: .window)
        e.frame = bounds
        events.append(e)
    }

    // MARK: Helpers

    /// Must be called on `queue`.
    private func normalized(_ point: CGPoint) -> (Double, Double) {
        (Double((point.x - frame.minX) / frame.width), Double((point.y - frame.minY) / frame.height))
    }

    private func makeTimer(hz: Double, _ block: @escaping () -> Void) -> DispatchSourceTimer {
        let timer = DispatchSource.makeTimerSource(flags: .strict, queue: queue)
        timer.schedule(deadline: .now(), repeating: 1.0 / hz, leeway: .milliseconds(1))
        timer.setEventHandler(handler: block)
        timer.resume()
        return timer
    }
}

private func eventTapCallback(
    proxy: CGEventTapProxy, type: CGEventType, event: CGEvent, refcon: UnsafeMutableRawPointer?
) -> Unmanaged<CGEvent>? {
    if let refcon {
        Unmanaged<EventLogger>.fromOpaque(refcon).takeUnretainedValue().handleTap(type: type, event: event)
    }
    return Unmanaged.passUnretained(event)
}

import Foundation

/// Writes events.json: a readable header, then one event per line.
enum EventsFile {
    struct Rect: Encodable {
        let x, y, width, height: Double
        init(_ r: CGRect) {
            x = (r.minX * 10).rounded() / 10
            y = (r.minY * 10).rounded() / 10
            width = (r.width * 10).rounded() / 10
            height = (r.height * 10).rounded() / 10
        }
    }

    struct Header: Encodable {
        struct Video: Encodable {
            let file: String
            let width: Int
            let height: Int
            let fps: Int
            let codec: String
            let duration: Double
            let cursorInVideo: Bool
        }
        struct Source: Encodable {
            let kind: String
            let displayID: UInt32?
            let windowID: UInt32?
            let app: String?
            let title: String?
            let frame: Rect
            let scale: Double
        }
        struct Stats: Encodable {
            let clicks: Int
            let cursorSamples: Int
            let clickSource: String
            let droppedFrames: Int
        }

        /// A separate audio file (mic.wav or system.wav). Its time 0 is video time `start`.
        struct AudioTrack: Encodable {
            let file: String
            /// "mic" or "system"
            let source: String
            let start: Double
            let duration: Double
            let sampleRate: Double
            let channels: Int
            let device: String?
            /// Seconds of silence put in where the source sent nothing (0 normally).
            let silenceFilled: Double
        }
        /// camera.mp4. Its time 0 is video time `start`.
        struct Camera: Encodable {
            let file: String
            let start: Double
            let duration: Double
            let width: Int
            let height: Int
            let device: String
        }

        var version = 1
        let recorder: String
        let createdAt: String
        let video: Video
        let source: Source
        let stats: Stats
        var audio: [AudioTrack]?
        var camera: Camera?
        let units: [String: String]
    }

    static let units: [String: String] = [
        "t": "seconds from the first video frame",
        "x, y": "fraction of the video frame, 0–1 from the top-left; outside 0–1 means the cursor was outside the recorded area",
        "dx, dy": "scroll distance in screen points",
        "frame": "window position and size in macOS screen points",
        "cursorTypes": "the cursor's type from t on: arrow, pointingHand, iBeam, … or other",
        "keys": "shortcuts pressed (⌘, ⌃ or ⌥ combos only; plain typing is never logged), with --keys",
        "audio, camera": "separate files next to the video; file time 0 is video time `start` (seconds)",
    ]

    /// - Parameters:
    ///   - cursorTypes: always written (an empty list from old-style loggers).
    ///   - keys: written only when shortcut logging was on, so "no shortcuts pressed" (`[]`)
    ///     differs from "not logged" (no `keys` field).
    static func write(to url: URL, header: Header, events: [RawEvent], t0: Double, duration: Double,
                      cursorTypes: [Timeline.Sample<String>] = [], keys: [Timeline.Sample<String>]? = nil) throws {
        var lines: [String] = []
        // Events from just before the first frame still matter: the last cursor position
        // (and window frame) before recording is where things are at t = 0.
        var pendingMove: RawEvent?
        var pendingWindow: RawEvent?

        func flushPending() {
            if let w = pendingWindow { lines.append(line(w, t: 0)); pendingWindow = nil }
            if let m = pendingMove { lines.append(line(m, t: 0)); pendingMove = nil }
        }

        for event in events {
            let t = event.host - t0
            if t < 0 {
                if event.kind == .move { pendingMove = event }
                if event.kind == .window { pendingWindow = event }
                continue
            }
            if t > duration + 0.0005 { break }
            flushPending()
            lines.append(line(event, t: t))
        }
        flushPending()

        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
        guard var json = String(data: try encoder.encode(header), encoding: .utf8) else {
            throw CLIError("Couldn't encode events.json.")
        }
        // Splice the arrays in by hand so each entry stays on one readable line.
        if json.hasSuffix("}") { json.removeLast() }
        while json.last?.isWhitespace == true { json.removeLast() }

        func labelled(_ samples: [Timeline.Sample<String>], key: String, carryIn: Bool) -> [String] {
            Timeline.align(samples, t0: t0, duration: duration, carryIn: carryIn, dropRepeats: carryIn)
                .map { "{\"t\": \(fixed($0.t, 3)), \"\(key)\": \(quoted($0.value))}" }
        }
        json += array("cursorTypes", labelled(cursorTypes, key: "type", carryIn: true))
        if let keys {
            json += array("keys", labelled(keys, key: "label", carryIn: false))
        }
        json += array("events", lines)
        json += "\n}\n"
        try json.write(to: url, atomically: true, encoding: .utf8)
    }

    private static func array(_ name: String, _ lines: [String]) -> String {
        lines.isEmpty
            ? ",\n  \"\(name)\" : []"
            : ",\n  \"\(name)\" : [\n    " + lines.joined(separator: ",\n    ") + "\n  ]"
    }

    /// A JSON string literal.
    static func quoted(_ s: String) -> String {
        let encoder = JSONEncoder()
        encoder.outputFormatting = .withoutEscapingSlashes
        let data = (try? encoder.encode([s])) ?? Data("[\"\"]".utf8)
        let array = String(decoding: data, as: UTF8.self)
        return String(array.dropFirst().dropLast())
    }

    private static func line(_ e: RawEvent, t: Double) -> String {
        var parts = ["\"t\": \(fixed(t, 3))", "\"type\": \"\(e.kind.rawValue)\""]
        switch e.kind {
        case .move:
            parts += ["\"x\": \(fixed(e.x, 4))", "\"y\": \(fixed(e.y, 4))"]
        case .down, .up:
            parts += ["\"x\": \(fixed(e.x, 4))", "\"y\": \(fixed(e.y, 4))"]
            if let b = e.button { parts.append("\"button\": \"\(b)\"") }
            if let c = e.clicks { parts.append("\"clicks\": \(c)") }
        case .scroll:
            parts += ["\"x\": \(fixed(e.x, 4))", "\"y\": \(fixed(e.y, 4))",
                      "\"dx\": \(fixed(e.dx ?? 0, 1))", "\"dy\": \(fixed(e.dy ?? 0, 1))"]
        case .window:
            if let f = e.frame {
                let r = Rect(f)
                parts.append("\"frame\": {\"x\": \(r.x), \"y\": \(r.y), \"width\": \(r.width), \"height\": \(r.height)}")
            }
        }
        return "{" + parts.joined(separator: ", ") + "}"
    }

    private static func fixed(_ value: Double, _ places: Int) -> String {
        let s = String(format: "%.\(places)f", value)
        return s == "-0.0" || s.hasPrefix("-0.") && Double(s) == 0 ? String(s.dropFirst()) : s
    }
}

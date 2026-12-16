import AppKit
import Foundation

/// Runs one recording from start to saved files.
enum Session {
    static func run(_ options: RecordOptions) async throws -> Int32 {
        var options = options
        guard Permissions.screenRecording else {
            Permissions.requestScreenRecording()
            throw CLIError("""
            Screen Recording permission is missing for \(Permissions.hostAppName).
              1. System Settings → Privacy & Security → Screen & System Audio Recording
              2. Turn on \(Permissions.hostAppName) (add it with + if it isn't listed)
              3. Quit and reopen \(Permissions.hostAppName), then run this again.
            """)
        }

        // Plain `demo-recorder` in a terminal: ask once. Scripts and flags never see this.
        if options.noOptions && Terminal.isInteractive {
            print("Record your mic too? (y/N) ", terminator: "")
            let answer = readLine()?.trimmingCharacters(in: .whitespaces).lowercased() ?? ""
            options.mic = answer == "y" || answer == "yes"
        }
        // Ask for Microphone / Camera permission before anything is created.
        if options.mic { try await DeviceCapture.ensurePermission(.audio) }
        if options.camera { try await DeviceCapture.ensurePermission(.video) }

        let target = try await Targets.resolve(options)
        let size = Targets.outputSize(for: target, codec: options.codec)
        let folder = try OutputPaths.newRecordingFolder(options: options, target: target)
        let videoURL = folder.appendingPathComponent("recording.mp4")
        let eventsURL = folder.appendingPathComponent("events.json")

        print("\nRecording  \(target.label)")
        print("Video      \(size.width)×\(size.height) · \(options.fps) fps · \(options.codec)"
              + (size.downscaled ? " (scaled down to fit H.264; use --codec hevc for full size)" : ""))
        let extras = [options.mic ? "mic" : nil, options.systemAudio ? "system audio" : nil,
                      options.camera ? "camera" : nil, options.keys ? "shortcuts" : nil].compactMap { $0 }
        if !extras.isEmpty { print("Also       \(extras.joined(separator: " · "))") }
        print("Saving to  \(folder.path)")

        let logger = EventLogger(frame: target.frame, windowID: target.windowID, logKeys: options.keys)
        logger.start()
        if !logger.usingEventTap {
            printWarning("""
            macOS is blocking the click listener, so clicks are detected by polling instead \
            (quick trackpad taps may be missed). Run `demo-recorder doctor --fix` to fix.
            """)
        }
        if options.keys && !logger.loggingKeys {
            printWarning("""
            Shortcuts can't be logged: grant Accessibility to \(Permissions.hostAppName) \
            (`demo-recorder doctor --fix`). Recording without them.
            """)
        }

        let video = VideoWriter(url: videoURL, width: size.width, height: size.height,
                                fps: options.fps, codec: options.codec)
        let videoStart = { video.firstFrameHostTime }
        func track(_ file: String, _ media: TrackWriter.Media) -> TrackWriter {
            TrackWriter(url: folder.appendingPathComponent(file), media: media, videoStart: videoStart)
        }
        let systemAudio = options.systemAudio ? track("system.wav", .audio) : nil
        // Mic and camera start now, so they're warmed up by the first frame. Nothing from before
        // the first video frame is kept.
        var mic: DeviceCapture?
        var camera: DeviceCapture?
        do {
            if options.mic {
                mic = try DeviceCapture(media: .audio, writer: track("mic.wav", .audio))
                mic?.start()
            }
            if options.camera {
                camera = try DeviceCapture(media: .video, writer: track("camera.mp4", .video))
                camera?.start()
            }
        } catch {
            mic?.stop()
            _ = logger.stop()
            try? FileManager.default.removeItem(at: folder)
            throw error
        }
        let devices = [mic, camera].compactMap { $0 }

        if options.countdown > 0 {
            for n in stride(from: options.countdown, through: 1, by: -1) {
                print("\rStarting in \(n)…  ", terminator: "")
                try await Task.sleep(nanoseconds: 1_000_000_000)
            }
            print("\r", terminator: "")
        }

        let stop = StopSignal()
        video.onError = { stop.fire(.error($0)) }
        do {
            try await video.start(filter: target.filter, showsCursor: options.showCursor, systemAudio: systemAudio)
        } catch {
            devices.forEach { $0.stop() }
            _ = logger.stop()
            try? FileManager.default.removeItem(at: folder)
            throw error
        }

        SignalRouter.shared.setHandler { stop.fire(.user) }
        listenForEnter(stop)
        if let duration = options.duration {
            DispatchQueue.global().asyncAfter(deadline: .now() + duration) { stop.fire(.duration) }
        }
        let status = StatusLine(logger: logger, video: video, duration: options.duration)
        status.start()

        let reason = await stop.wait()
        let stopTime = HostClock.now
        for writer in [mic?.writer, camera?.writer, systemAudio] { writer?.stop(at: stopTime.seconds) }
        status.stop()
        SignalRouter.shared.setHandler(nil)

        if case .error(let error) = reason {
            print("\nCapture stopped: \(error.localizedDescription). Saving what was recorded…")
        } else {
            print("\nSaving…")
        }

        let rawEvents = logger.stop()
        let result: VideoWriter.Result
        do {
            result = try await video.finish(at: stopTime)
        } catch {
            devices.forEach { $0.stop() }
            try? FileManager.default.removeItem(at: folder)
            throw error
        }
        devices.forEach { $0.stop() }

        // The extra files. One failing never costs the screen recording.
        var audioTracks: [EventsFile.Header.AudioTrack] = []
        var cameraInfo: EventsFile.Header.Camera?
        var extraFiles: [URL] = []
        func finish(_ writer: TrackWriter?, ifEmpty: String) async -> TrackWriter.Info? {
            guard let writer else { return nil }
            do {
                guard let info = try await writer.finish(stopAt: stopTime.seconds) else {
                    printWarning("\(ifEmpty), so \(writer.url.lastPathComponent) wasn't saved.")
                    return nil
                }
                extraFiles.append(writer.url)
                return info
            } catch {
                printWarning("Couldn't save \(writer.url.lastPathComponent): \(error.localizedDescription)")
                return nil
            }
        }
        if let info = await finish(mic?.writer, ifEmpty: "Nothing came from the microphone") {
            audioTracks.append(.init(file: info.file, source: "mic", start: info.start, duration: info.duration,
                                     sampleRate: info.sampleRate ?? 0, channels: info.channels ?? 0,
                                     device: mic?.deviceName, silenceFilled: info.silenceFilled))
        }
        if let info = await finish(systemAudio, ifEmpty: "The computer played no sound") {
            audioTracks.append(.init(file: info.file, source: "system", start: info.start, duration: info.duration,
                                     sampleRate: info.sampleRate ?? 0, channels: info.channels ?? 0,
                                     device: nil, silenceFilled: info.silenceFilled))
        }
        if let info = await finish(camera?.writer, ifEmpty: "Nothing came from the camera"), let camera {
            cameraInfo = .init(file: info.file, start: info.start, duration: info.duration,
                               width: info.width ?? 0, height: info.height ?? 0, device: camera.deviceName)
        }

        var header = EventsFile.Header(
            recorder: "demo-recorder \(CLI.version)",
            createdAt: ISO8601DateFormatter().string(from: Date()),
            video: .init(file: videoURL.lastPathComponent, width: size.width, height: size.height,
                         fps: options.fps, codec: options.codec,
                         duration: (result.duration * 1000).rounded() / 1000,
                         cursorInVideo: options.showCursor),
            source: .init(kind: target.kind.rawValue, displayID: target.displayID, windowID: target.windowID,
                          app: target.appName, title: target.title, frame: .init(target.frame),
                          scale: Double(target.scale)),
            stats: .init(clicks: rawEvents.filter { $0.kind == .down && $0.host >= result.firstFrameHostTime }.count,
                         cursorSamples: rawEvents.filter { $0.kind == .move }.count,
                         clickSource: logger.usingEventTap ? "event-tap" : "polling",
                         droppedFrames: result.dropped),
            units: EventsFile.units
        )
        if options.mic || options.systemAudio { header.audio = audioTracks }
        header.camera = cameraInfo
        try EventsFile.write(to: eventsURL, header: header, events: rawEvents,
                             t0: result.firstFrameHostTime, duration: result.duration,
                             cursorTypes: logger.recordedCursorTypes,
                             keys: logger.loggingKeys ? logger.recordedKeys : nil)

        print("""
        Saved \(String(format: "%.1f", result.duration))s · \(result.frames) frames\
        \(result.dropped > 0 ? " (\(result.dropped) dropped)" : "") · \(header.stats.clicks) clicks
          \(videoURL.path)
          \(eventsURL.path)
        """)
        for file in extraFiles { print("  \(file.path)") }
        return 0
    }

    /// Enter on stdin stops the recording. (Also lets another program stop it by writing "\n".)
    private static func listenForEnter(_ stop: StopSignal) {
        let thread = Thread {
            guard readLine() != nil else { return } // stdin closed: rely on Ctrl-C / --duration
            stop.fire(.user)
        }
        thread.start()
    }
}

/// Fires once, from whichever stop trigger happens first.
final class StopSignal: @unchecked Sendable {
    enum Reason {
        case user, duration
        case error(Error)
    }

    private let lock = NSLock()
    private var reason: Reason?
    private var continuation: CheckedContinuation<Reason, Never>?

    func fire(_ reason: Reason) {
        lock.lock()
        guard self.reason == nil else { lock.unlock(); return }
        self.reason = reason
        let continuation = self.continuation
        self.continuation = nil
        lock.unlock()
        continuation?.resume(returning: reason)
    }

    func wait() async -> Reason {
        await withCheckedContinuation { continuation in
            lock.lock()
            if let reason {
                lock.unlock()
                continuation.resume(returning: reason)
            } else {
                self.continuation = continuation
                lock.unlock()
            }
        }
    }
}

/// The live "● REC 00:12 · 3 clicks" line.
final class StatusLine: @unchecked Sendable {
    private let logger: EventLogger
    private let video: VideoWriter
    private let duration: Double?
    private var timer: DispatchSourceTimer?

    init(logger: EventLogger, video: VideoWriter, duration: Double?) {
        self.logger = logger
        self.video = video
        self.duration = duration
    }

    func start() {
        let hint = duration.map { "stops after \(Int($0))s, or press Enter" } ?? "press Enter to stop"
        guard Terminal.isOutputTTY else {
            print("● Recording — \(hint)")
            return
        }
        let timer = DispatchSource.makeTimerSource(queue: .main)
        timer.schedule(deadline: .now(), repeating: 0.25)
        timer.setEventHandler { [weak self] in
            guard let self else { return }
            let elapsed = self.video.firstFrameHostTime.map { HostClock.seconds - $0 } ?? 0
            let clicks = self.logger.clickCount
            let time = String(format: "%02d:%02d", Int(elapsed) / 60, Int(elapsed) % 60)
            print("\r\u{1B}[2K\u{1B}[31m●\u{1B}[0m REC \(time) · \(clicks) click\(clicks == 1 ? "" : "s") · \(hint)",
                  terminator: "")
        }
        timer.resume()
        self.timer = timer
    }

    func stop() {
        timer?.cancel()
        timer = nil
    }
}

enum OutputPaths {
    /// <studio>/recordings when run from <studio>/bin, else $DEMO_STUDIO_RECORDINGS, else ./recordings.
    static func recordingsRoot(_ override: String?) -> URL {
        if let override {
            return URL(fileURLWithPath: (override as NSString).expandingTildeInPath)
        }
        if let env = ProcessInfo.processInfo.environment["DEMO_STUDIO_RECORDINGS"], !env.isEmpty {
            return URL(fileURLWithPath: (env as NSString).expandingTildeInPath)
        }
        if let exe = Bundle.main.executableURL?.resolvingSymlinksInPath() {
            let binDir = exe.deletingLastPathComponent()
            let studio = binDir.deletingLastPathComponent()
            if binDir.lastPathComponent == "bin",
               FileManager.default.fileExists(atPath: studio.appendingPathComponent("recorder/Package.swift").path) {
                return studio.appendingPathComponent("recordings")
            }
        }
        return URL(fileURLWithPath: FileManager.default.currentDirectoryPath).appendingPathComponent("recordings")
    }

    static func newRecordingFolder(options: RecordOptions, target: CaptureTarget) throws -> URL {
        let root = recordingsRoot(options.out)
        let formatter = DateFormatter()
        formatter.dateFormat = "yyyy-MM-dd_HH-mm-ss"
        let stamp = formatter.string(from: Date())
        let label = options.name ?? target.appName ?? "display-\(target.displayID ?? 0)"
        let base = "\(stamp)_\(slug(label))"

        var folder = root.appendingPathComponent(base)
        var n = 2
        while FileManager.default.fileExists(atPath: folder.path) {
            folder = root.appendingPathComponent("\(base)-\(n)")
            n += 1
        }
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        return folder
    }

    static func slug(_ s: String) -> String {
        let allowed = CharacterSet.alphanumerics
        let mapped = s.lowercased().unicodeScalars.map { allowed.contains($0) ? Character($0) : "-" }
        let collapsed = String(mapped).split(separator: "-").joined(separator: "-")
        return collapsed.isEmpty ? "recording" : String(collapsed.prefix(40))
    }
}

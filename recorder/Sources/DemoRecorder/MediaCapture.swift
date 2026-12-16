import AVFoundation
import CoreMedia

/// Writes one extra stream (mic, system audio or camera) to its own file next to recording.mp4.
///
/// Why separate files rather than audio tracks inside recording.mp4: browsers only play the first
/// audio track of an MP4, so the editor couldn't set the mic and system sound separately; and one
/// AVAssetWriter interleaving video with audio can stall the video when an audio source goes quiet.
/// A separate file can fail without costing the screen recording.
///
/// Timing: nothing from before the first video frame is kept. The file's time 0 is video time
/// `start` (seconds, ≥ 0, normally a few ms). Audio gaps are filled with silence, so file time
/// stays in step with video time for the whole recording.
final class TrackWriter: @unchecked Sendable {
    enum Media { case audio, video }

    struct Info {
        let file: String
        let start: Double
        let duration: Double
        let sampleRate: Double?
        let channels: Int?
        let width: Int?
        let height: Int?
        let silenceFilled: Double
        let dropped: Int
    }

    let url: URL
    let media: Media
    /// Every append happens on this queue (hand it to the capture output as its callback queue).
    let queue: DispatchQueue
    /// Host-clock seconds of the first video frame, once there is one.
    private let videoStart: () -> Double?

    private var writer: AVAssetWriter?
    private var input: AVAssetWriterInput?
    private var t0: Double?
    private var fileStartHost: Double?
    private var stopAt: Double?
    private var failed = false
    private var dropped = 0
    // Audio
    private var sampleRate: Double = 0
    private var channels = 0
    private var format: CMAudioFormatDescription?
    private var framesWritten = 0
    private var silenceFramesWritten = 0
    // Video
    private var lastVideoPTS: CMTime?
    private var videoSize: (Int, Int)?

    init(url: URL, media: Media, videoStart: @escaping () -> Double?) {
        self.url = url
        self.media = media
        self.videoStart = videoStart
        self.queue = DispatchQueue(label: "demo-recorder.\(url.deletingPathExtension().lastPathComponent)",
                                   qos: .userInitiated)
    }

    /// Call on `queue`. `host` is the buffer's start on the host clock (the video's clock).
    func append(_ sample: CMSampleBuffer, host: Double) {
        guard !failed, CMSampleBufferIsValid(sample), CMSampleBufferDataIsReady(sample) else { return }
        if let stopAt, host > stopAt { return }
        if t0 == nil {
            // Wait for the first video frame; drop anything that starts before it.
            guard let start = videoStart(), host >= start else { return }
            t0 = start
        }
        switch media {
        case .audio: appendAudio(sample, host: host)
        case .video: appendVideo(sample, host: host)
        }
    }

    /// Drops anything after `host` (host seconds). Call the moment the recording is stopped,
    /// so the file ends with the video even though the device runs a little longer.
    func stop(at host: Double) {
        queue.async { if self.stopAt == nil { self.stopAt = host } }
    }

    /// Stops accepting samples after `stopAt` (host seconds) and closes the file.
    /// Returns nil if nothing was recorded (the file is removed).
    func finish(stopAt: Double) async throws -> Info? {
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Info?, Error>) in
            queue.async {
                if self.stopAt == nil { self.stopAt = stopAt }
                guard let writer = self.writer, let input = self.input, let t0 = self.t0,
                      let fileStart = self.fileStartHost, !self.failed
                else {
                    let error = self.writer?.error
                    self.writer?.cancelWriting()
                    try? FileManager.default.removeItem(at: self.url)
                    if let error {
                        continuation.resume(throwing: error)
                    } else {
                        continuation.resume(returning: nil)
                    }
                    return
                }
                let duration: Double
                switch self.media {
                case .audio:
                    duration = Double(self.framesWritten) / self.sampleRate
                case .video:
                    let last = self.lastVideoPTS ?? .zero
                    let end = last + CMTime(value: 1, timescale: 30)
                    writer.endSession(atSourceTime: end)
                    duration = end.seconds
                }
                input.markAsFinished()
                writer.finishWriting {
                    guard writer.status == .completed else {
                        continuation.resume(throwing: writer.error ?? CLIError("Couldn't finish \(self.url.lastPathComponent)."))
                        return
                    }
                    continuation.resume(returning: Info(
                        file: self.url.lastPathComponent,
                        start: Timeline.startOffset(fileStartHost: fileStart, t0: t0),
                        duration: (duration * 1000).rounded() / 1000,
                        sampleRate: self.media == .audio ? self.sampleRate : nil,
                        channels: self.media == .audio ? min(self.channels, 2) : nil,
                        width: self.videoSize?.0,
                        height: self.videoSize?.1,
                        silenceFilled: (Double(self.silenceFramesWritten) / max(self.sampleRate, 1) * 1000).rounded() / 1000,
                        dropped: self.dropped
                    ))
                }
            }
        }
    }

    // MARK: Audio

    private func appendAudio(_ sample: CMSampleBuffer, host: Double) {
        guard let format = CMSampleBufferGetFormatDescription(sample),
              let asbd = CMAudioFormatDescriptionGetStreamBasicDescription(format)?.pointee,
              asbd.mFormatID == kAudioFormatLinearPCM, asbd.mSampleRate > 0
        else { return }

        if writer == nil {
            sampleRate = asbd.mSampleRate
            channels = Int(asbd.mChannelsPerFrame)
            self.format = format
            fileStartHost = host
            guard startWriter(fileType: .wav, settings: audioSettings(), hint: format) else { return }
            writer?.startSession(atSourceTime: .zero)
        }
        guard asbd.mSampleRate == sampleRate, Int(asbd.mChannelsPerFrame) == channels,
              let fileStart = fileStartHost, let input
        else { dropped += 1; return } // the device changed format mid-recording

        let gap = Timeline.silenceFrames(fileStartHost: fileStart, framesWritten: framesWritten,
                                         sampleRate: sampleRate, bufferHost: host)
        if gap > 0, let format = self.format {
            var remaining = gap
            while remaining > 0 {
                let n = min(remaining, Int(sampleRate))
                guard let silence = Self.silence(like: format, frames: n, pts: pts(framesWritten)),
                      waitUntilReady(input), input.append(silence)
                else { break }
                framesWritten += n
                silenceFramesWritten += n
                remaining -= n
            }
        }

        let frames = CMSampleBufferGetNumSamples(sample)
        var timing = CMSampleTimingInfo(duration: CMTime(value: 1, timescale: CMTimeScale(sampleRate)),
                                        presentationTimeStamp: pts(framesWritten), decodeTimeStamp: .invalid)
        var copy: CMSampleBuffer?
        guard CMSampleBufferCreateCopyWithNewTiming(allocator: nil, sampleBuffer: sample, sampleTimingEntryCount: 1,
                                                    sampleTimingArray: &timing, sampleBufferOut: &copy) == noErr,
              let copy
        else { dropped += 1; return }
        // If the encoder is busy, skip this buffer: the next one's gap check fills it with silence.
        if input.isReadyForMoreMediaData, input.append(copy) {
            framesWritten += frames
        } else {
            dropped += 1
            checkFailure()
        }
    }

    private func pts(_ frames: Int) -> CMTime {
        CMTime(value: CMTimeValue(frames), timescale: CMTimeScale(sampleRate))
    }

    /// 16-bit PCM WAV. Not AAC: an AAC file starts with ~44 ms of encoder "priming" that's only
    /// marked in iTunes metadata, which Chrome and Firefox ignore, so the editor's preview would
    /// play the sound late. WAV is sample-exact everywhere (browsers, ffmpeg) and still far
    /// smaller than the screen video (5.8 MB a minute for a mono mic, 11.5 MB for stereo).
    private func audioSettings() -> [String: Any] {
        let outChannels = min(max(channels, 1), 2)
        var layout = AudioChannelLayout()
        layout.mChannelLayoutTag = outChannels == 1 ? kAudioChannelLayoutTag_Mono : kAudioChannelLayoutTag_Stereo
        return [
            AVFormatIDKey: kAudioFormatLinearPCM,
            AVSampleRateKey: sampleRate,
            AVNumberOfChannelsKey: outChannels,
            AVLinearPCMBitDepthKey: 16,
            AVLinearPCMIsFloatKey: false,
            AVLinearPCMIsBigEndianKey: false,
            AVLinearPCMIsNonInterleaved: false,
            AVChannelLayoutKey: Data(bytes: &layout, count: MemoryLayout<AudioChannelLayout>.size),
        ]
    }

    /// A buffer of zeros in the same PCM format as the incoming audio.
    static func silence(like format: CMAudioFormatDescription, frames: Int, pts: CMTime) -> CMSampleBuffer? {
        guard let asbd = CMAudioFormatDescriptionGetStreamBasicDescription(format)?.pointee, frames > 0 else { return nil }
        let planes = asbd.mFormatFlags & kAudioFormatFlagIsNonInterleaved != 0 ? Int(asbd.mChannelsPerFrame) : 1
        let bytes = frames * Int(asbd.mBytesPerFrame) * planes
        guard bytes > 0 else { return nil }
        var block: CMBlockBuffer?
        guard CMBlockBufferCreateWithMemoryBlock(allocator: nil, memoryBlock: nil, blockLength: bytes,
                                                 blockAllocator: nil, customBlockSource: nil, offsetToData: 0,
                                                 dataLength: bytes, flags: kCMBlockBufferAssureMemoryNowFlag,
                                                 blockBufferOut: &block) == noErr,
              let block,
              CMBlockBufferFillDataBytes(with: 0, blockBuffer: block, offsetIntoDestination: 0, dataLength: bytes) == noErr
        else { return nil }
        var sample: CMSampleBuffer?
        guard CMAudioSampleBufferCreateReadyWithPacketDescriptions(
            allocator: nil, dataBuffer: block, formatDescription: format, sampleCount: frames,
            presentationTimeStamp: pts, packetDescriptions: nil, sampleBufferOut: &sample) == noErr
        else { return nil }
        return sample
    }

    // MARK: Video (camera)

    private func appendVideo(_ sample: CMSampleBuffer, host: Double) {
        if writer == nil {
            guard let format = CMSampleBufferGetFormatDescription(sample) else { return }
            let dims = CMVideoFormatDescriptionGetDimensions(format)
            videoSize = (Int(dims.width), Int(dims.height))
            fileStartHost = host
            guard startWriter(fileType: .mp4, settings: cameraSettings(width: Int(dims.width), height: Int(dims.height)),
                              hint: nil) else { return }
            writer?.startSession(atSourceTime: .zero)
        }
        guard let fileStart = fileStartHost, let input else { return }
        let pts = CMTime(seconds: max(host - fileStart, 0), preferredTimescale: 600)
        if let last = lastVideoPTS, pts <= last { return }
        var timing = CMSampleTimingInfo(duration: .invalid, presentationTimeStamp: pts, decodeTimeStamp: .invalid)
        var copy: CMSampleBuffer?
        guard CMSampleBufferCreateCopyWithNewTiming(allocator: nil, sampleBuffer: sample, sampleTimingEntryCount: 1,
                                                    sampleTimingArray: &timing, sampleBufferOut: &copy) == noErr,
              let copy
        else { dropped += 1; return }
        if input.isReadyForMoreMediaData, input.append(copy) {
            lastVideoPTS = pts
        } else {
            dropped += 1
            checkFailure()
        }
    }

    private func cameraSettings(width: Int, height: Int) -> [String: Any] {
        let bitrate = min(max(Double(width * height * 30) * 0.12, 3_000_000), 16_000_000)
        return [
            AVVideoCodecKey: AVVideoCodecType.h264,
            AVVideoWidthKey: width,
            AVVideoHeightKey: height,
            AVVideoCompressionPropertiesKey: [
                AVVideoAverageBitRateKey: Int(bitrate),
                AVVideoMaxKeyFrameIntervalDurationKey: 1.0,
                AVVideoAllowFrameReorderingKey: false,
                AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
            ] as [String: Any],
        ]
    }

    // MARK: Shared

    private func startWriter(fileType: AVFileType, settings: [String: Any], hint: CMFormatDescription?) -> Bool {
        try? FileManager.default.removeItem(at: url)
        do {
            let writer = try AVAssetWriter(outputURL: url, fileType: fileType)
            let input = AVAssetWriterInput(mediaType: media == .audio ? .audio : .video,
                                           outputSettings: settings, sourceFormatHint: hint)
            input.expectsMediaDataInRealTime = true
            guard writer.canAdd(input) else { throw CLIError("can't add the \(media) input") }
            writer.add(input)
            guard writer.startWriting() else { throw writer.error ?? CLIError("couldn't start writing") }
            self.writer = writer
            self.input = input
            return true
        } catch {
            failed = true
            printWarning("Couldn't record \(url.lastPathComponent): \(error.localizedDescription)")
            return false
        }
    }

    private func waitUntilReady(_ input: AVAssetWriterInput) -> Bool {
        for _ in 0..<200 where !input.isReadyForMoreMediaData { usleep(1000) }
        return input.isReadyForMoreMediaData
    }

    private func checkFailure() {
        if writer?.status == .failed, !failed {
            failed = true
            printWarning("Recording \(url.lastPathComponent) failed: \(writer?.error?.localizedDescription ?? "unknown error").")
        }
    }
}

/// The default microphone or camera, captured with AVCaptureSession into a TrackWriter.
final class DeviceCapture: NSObject, AVCaptureAudioDataOutputSampleBufferDelegate,
    AVCaptureVideoDataOutputSampleBufferDelegate, @unchecked Sendable {
    let writer: TrackWriter
    let deviceName: String
    private let session = AVCaptureSession()
    private let hostClock = CMClockGetHostTimeClock()

    init(media: TrackWriter.Media, writer: TrackWriter) throws {
        self.writer = writer
        let type: AVMediaType = media == .audio ? .audio : .video
        let what = media == .audio ? "microphone" : "camera"
        guard let device = AVCaptureDevice.default(for: type) else {
            throw CLIError("No \(what) found.")
        }
        deviceName = device.localizedName
        super.init()

        session.beginConfiguration()
        if media == .video, session.canSetSessionPreset(.high) { session.sessionPreset = .high }
        let input: AVCaptureDeviceInput
        do { input = try AVCaptureDeviceInput(device: device) } catch {
            throw CLIError("Couldn't open the \(what) (\(deviceName)): \(error.localizedDescription)")
        }
        guard session.canAddInput(input) else { throw CLIError("Couldn't use the \(what) (\(deviceName)).") }
        session.addInput(input)

        if media == .audio {
            let output = AVCaptureAudioDataOutput()
            output.setSampleBufferDelegate(self, queue: writer.queue)
            guard session.canAddOutput(output) else { throw CLIError("Couldn't read the microphone.") }
            session.addOutput(output)
        } else {
            let output = AVCaptureVideoDataOutput()
            output.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange]
            output.alwaysDiscardsLateVideoFrames = true
            output.setSampleBufferDelegate(self, queue: writer.queue)
            guard session.canAddOutput(output) else { throw CLIError("Couldn't read the camera.") }
            session.addOutput(output)
        }
        session.commitConfiguration()
    }

    /// Blocks until the device is running (a fraction of a second).
    func start() { session.startRunning() }
    func stop() { session.stopRunning() }

    func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection) {
        // Capture timestamps are on the session's clock (for audio, often the device's own clock);
        // convert to the host clock that ScreenCaptureKit stamps video frames with.
        let pts = CMSampleBufferGetPresentationTimeStamp(sampleBuffer)
        let clock = session.synchronizationClock ?? hostClock
        let host = CMSyncConvertTime(pts, from: clock, to: hostClock)
        writer.append(sampleBuffer, host: host.seconds)
    }

    // MARK: Permission

    static func ensurePermission(_ media: TrackWriter.Media) async throws {
        let type: AVMediaType = media == .audio ? .audio : .video
        let (name, pane, flag) = media == .audio
            ? ("Microphone", "Microphone", "--mic")
            : ("Camera", "Camera", "--camera")
        switch AVCaptureDevice.authorizationStatus(for: type) {
        case .authorized:
            return
        case .notDetermined:
            if await AVCaptureDevice.requestAccess(for: type) { return }
        default:
            break
        }
        throw CLIError("""
        \(name) permission is missing for \(Permissions.hostAppName), so \(flag) can't record.
          1. System Settings → Privacy & Security → \(pane)
          2. Turn on \(Permissions.hostAppName), then quit and reopen it (⌘Q).
          Or run `demo-recorder doctor --fix`. Record without \(flag) to skip it.
        """)
    }
}

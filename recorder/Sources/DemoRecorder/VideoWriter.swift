import AVFoundation
import CoreMedia
import ScreenCaptureKit

/// Captures frames with ScreenCaptureKit and encodes them straight to an MP4.
///
/// We write frames ourselves (rather than letting macOS write the file) so we know the exact
/// host-clock timestamp of the first frame. That timestamp is "t = 0" in events.json.
final class VideoWriter: NSObject, SCStreamOutput, SCStreamDelegate, @unchecked Sendable {
    struct Result {
        let firstFrameHostTime: Double
        let duration: Double
        let frames: Int
        let dropped: Int
    }

    let url: URL
    let width: Int
    let height: Int
    let fps: Int
    let codec: String

    /// Called once if capture or encoding fails mid-recording (e.g. the window was closed).
    var onError: ((Error) -> Void)?

    private let queue = DispatchQueue(label: "demo-recorder.video", qos: .userInteractive)
    private var scStream: SCStream?
    private var writer: AVAssetWriter?
    private var input: AVAssetWriterInput?
    private var firstPTS: CMTime?
    private var lastPTS: CMTime?
    private var lastSample: CMSampleBuffer?
    private var stopAt: CMTime?
    private var frames = 0
    private var dropped = 0
    private var reportedFailure = false
    /// With --system-audio: where ScreenCaptureKit's audio buffers go.
    private var systemAudio: TrackWriter?

    init(url: URL, width: Int, height: Int, fps: Int, codec: String) {
        self.url = url
        self.width = width
        self.height = height
        self.fps = fps
        self.codec = codec
    }

    /// Host-clock seconds of the first written frame, once there is one.
    var firstFrameHostTime: Double? { queue.sync { firstPTS?.seconds } }

    func start(filter: SCContentFilter, showsCursor: Bool, systemAudio: TrackWriter? = nil) async throws {
        try? FileManager.default.removeItem(at: url)
        let writer = try AVAssetWriter(outputURL: url, fileType: .mp4)
        // Puts the index at the front of the file so browsers can seek immediately.
        writer.shouldOptimizeForNetworkUse = true

        let input = AVAssetWriterInput(mediaType: .video, outputSettings: videoSettings())
        input.expectsMediaDataInRealTime = true
        guard writer.canAdd(input) else {
            throw CLIError("The \(codec) encoder can't handle \(width)×\(height). Try --codec hevc.")
        }
        writer.add(input)
        guard writer.startWriting() else {
            throw CLIError("Couldn't start the video file: \(writer.error?.localizedDescription ?? "unknown error").")
        }
        self.writer = writer
        self.input = input

        let config = SCStreamConfiguration()
        config.width = width
        config.height = height
        config.minimumFrameInterval = CMTime(value: 1, timescale: CMTimeScale(fps))
        config.pixelFormat = kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange
        config.colorSpaceName = CGColorSpace.sRGB
        config.showsCursor = showsCursor
        config.queueDepth = 6
        // System audio goes to its own file (see TrackWriter), never into this MP4.
        config.capturesAudio = systemAudio != nil
        if systemAudio != nil {
            config.excludesCurrentProcessAudio = true
            config.sampleRate = 48_000
            config.channelCount = 2
        }

        let stream = SCStream(filter: filter, configuration: config, delegate: self)
        try stream.addStreamOutput(self, type: .screen, sampleHandlerQueue: queue)
        if let systemAudio {
            self.systemAudio = systemAudio
            try stream.addStreamOutput(self, type: .audio, sampleHandlerQueue: systemAudio.queue)
        }
        do {
            try await stream.startCapture()
        } catch {
            writer.cancelWriting()
            throw CLIError("""
            Screen capture didn't start: \(error.localizedDescription)
            If this is a permissions problem, run `demo-recorder doctor`.
            """)
        }
        self.scStream = stream
    }

    /// Stops capture, finalizes the MP4 and returns timing info.
    /// `host` is the moment the user asked to stop; the video ends there.
    func finish(at host: CMTime) async throws -> Result {
        queue.sync { stopAt = host }
        if let scStream {
            try? await scStream.stopCapture()
        }
        scStream = nil

        return try await withCheckedThrowingContinuation { continuation in
            queue.async {
                guard let writer = self.writer, let input = self.input, let first = self.firstPTS else {
                    self.writer?.cancelWriting()
                    try? FileManager.default.removeItem(at: self.url)
                    continuation.resume(throwing: CLIError("No video frames were captured, so nothing was saved."))
                    return
                }
                let frameDuration = CMTime(value: 1, timescale: CMTimeScale(self.fps))
                var end = host
                if let last = self.lastPTS, end <= last {
                    end = last + frameDuration
                }
                // ScreenCaptureKit sends no frames while the screen is still, and an MP4 ends one
                // frame after its last sample. So if nothing changed before you stopped, repeat
                // the last frame at the stop time: the video then lasts as long as the recording.
                if let sample = self.lastSample, let last = self.lastPTS, end - last > frameDuration {
                    if VideoWriter.appendCopy(of: sample, at: end - frameDuration, to: input) {
                        self.frames += 1
                    }
                }
                self.lastSample = nil
                input.markAsFinished()
                writer.endSession(atSourceTime: end)
                writer.finishWriting {
                    if writer.status == .completed {
                        continuation.resume(returning: Result(
                            firstFrameHostTime: first.seconds,
                            duration: (end - first).seconds,
                            frames: self.frames,
                            dropped: self.dropped
                        ))
                    } else {
                        continuation.resume(throwing: CLIError(
                            "Finishing the video failed: \(writer.error?.localizedDescription ?? "unknown error")."))
                    }
                }
            }
        }
    }

    // MARK: SCStreamOutput

    func stream(_ stream: SCStream, didOutputSampleBuffer sampleBuffer: CMSampleBuffer, of type: SCStreamOutputType) {
        if type == .audio {
            // Runs on the system-audio queue. ScreenCaptureKit stamps audio on the host clock too.
            systemAudio?.append(sampleBuffer, host: CMSampleBufferGetPresentationTimeStamp(sampleBuffer).seconds)
            return
        }
        guard type == .screen,
              CMSampleBufferIsValid(sampleBuffer),
              CMSampleBufferGetImageBuffer(sampleBuffer) != nil,
              let attachments = CMSampleBufferGetSampleAttachmentsArray(sampleBuffer, createIfNecessary: false)
                as? [[SCStreamFrameInfo: Any]],
              let rawStatus = attachments.first?[.status] as? Int,
              SCFrameStatus(rawValue: rawStatus) == .complete,
              let writer, let input
        else { return }

        if writer.status == .failed {
            if !reportedFailure {
                reportedFailure = true
                onError?(writer.error ?? CLIError("The video encoder failed."))
            }
            return
        }
        guard writer.status == .writing else { return }

        let pts = CMSampleBufferGetPresentationTimeStamp(sampleBuffer)
        if let stopAt, pts > stopAt { return }
        if firstPTS == nil {
            writer.startSession(atSourceTime: pts)
            firstPTS = pts
        }
        if input.isReadyForMoreMediaData {
            if input.append(sampleBuffer) {
                frames += 1
                lastPTS = pts
                lastSample = sampleBuffer
            }
        } else {
            dropped += 1
        }
    }

    /// Appends `sample` again with a new timestamp. Waits briefly for the encoder if it's busy.
    static func appendCopy(of sample: CMSampleBuffer, at pts: CMTime, to input: AVAssetWriterInput) -> Bool {
        var timing = CMSampleTimingInfo(duration: .invalid, presentationTimeStamp: pts, decodeTimeStamp: .invalid)
        var copy: CMSampleBuffer?
        guard CMSampleBufferCreateCopyWithNewTiming(
            allocator: nil, sampleBuffer: sample, sampleTimingEntryCount: 1,
            sampleTimingArray: &timing, sampleBufferOut: &copy) == noErr, let copy
        else { return false }
        for _ in 0..<500 where !input.isReadyForMoreMediaData { usleep(1000) }
        return input.isReadyForMoreMediaData && input.append(copy)
    }

    // MARK: SCStreamDelegate

    func stream(_ stream: SCStream, didStopWithError error: Error) {
        queue.async {
            guard !self.reportedFailure else { return }
            self.reportedFailure = true
            self.onError?(error)
        }
    }

    // MARK: Encoder settings

    func videoSettings() -> [String: Any] {
        let hevc = codec == "hevc"
        // Screen content compresses well; this is generous so text stays crisp when zoomed.
        let pixelsPerSecond = Double(width * height * fps)
        let bitrate = min(max(pixelsPerSecond * (hevc ? 0.06 : 0.1), 8_000_000), 80_000_000)

        var compression: [String: Any] = [
            AVVideoAverageBitRateKey: Int(bitrate),
            AVVideoExpectedSourceFrameRateKey: fps,
            // A keyframe every second makes scrubbing in the editor fast.
            AVVideoMaxKeyFrameIntervalKey: fps,
            AVVideoMaxKeyFrameIntervalDurationKey: 1.0,
            AVVideoAllowFrameReorderingKey: false,
        ]
        if !hevc {
            compression[AVVideoProfileLevelKey] = AVVideoProfileLevelH264HighAutoLevel
        }

        return [
            AVVideoCodecKey: hevc ? AVVideoCodecType.hevc : AVVideoCodecType.h264,
            AVVideoWidthKey: width,
            AVVideoHeightKey: height,
            AVVideoCompressionPropertiesKey: compression,
            AVVideoColorPropertiesKey: [
                AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2,
                AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
                AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2,
            ],
        ]
    }
}

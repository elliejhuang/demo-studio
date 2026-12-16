// Unit tests for the recorder. No XCTest (it isn't in the Command Line Tools), so this is a
// small runner: `./scripts/build-recorder.sh test` compiles it with every recorder source except
// main.swift and runs it. Nothing here needs Screen Recording, Accessibility or the microphone.
import AVFoundation
import CoreMedia
import Foundation

var failures = 0
var passes = 0

func check(_ ok: Bool, _ name: String, _ detail: @autoclosure () -> String = "") {
    if ok {
        passes += 1
        print("  ✓ \(name)")
    } else {
        failures += 1
        let d = detail()
        print("  ✗ \(name)\(d.isEmpty ? "" : " — \(d)")")
    }
}

func near(_ a: Double, _ b: Double, _ tolerance: Double) -> Bool { abs(a - b) <= tolerance }

// MARK: - Shortcut labels and the privacy filter

print("Shortcut labels")
typealias M = KeyLabel.Modifiers
func label(_ m: M, _ code: Int, _ ch: String?) -> String? { KeyLabel.label(modifiers: m, keyCode: code, character: ch) }

check(label(.command, 2, "d") == "⌘D", "⌘D")
check(label([.option, .shift], 126, nil) == "⌥⇧↑", "⌥⇧↑ (arrow with ⌥ is a shortcut)")
check(label([.control, .option, .command], 40, "k") == "⌃⌥⌘K", "⌃⌥⌘K in Apple's modifier order")
check(label([.command, .shift], 44, "/") == "⇧⌘/", "⇧⌘/ uses the unshifted key")
check(label(.command, 49, " ") == "⌘Space", "⌘Space")
check(label(.option, 51, nil) == "⌥⌫", "⌥⌫ (delete word)")
check(label(.control, 48, nil) == "⌃⇥", "⌃⇥")
check(label(.command, 122, nil) == "⌘F1", "⌘F1")
check(label(.command, 18, "1") == "⌘1", "⌘1")

print("Privacy filter: plain typing is never logged")
let letters = Array("abcdefghijklmnopqrstuvwxyz0123456789-=[];',./`\\").map(String.init)
check(letters.allSatisfy { label([], 0, $0) == nil }, "plain letters, digits and symbols")
check(letters.allSatisfy { label(.shift, 0, $0) == nil }, "Shift + letters, digits and symbols")
check(label([], 36, nil) == nil && label([], 49, " ") == nil && label([], 51, nil) == nil,
      "plain Return, Space, Delete")
check(label(.shift, 126, nil) == nil, "Shift-only arrow")
check(label([], 122, nil) == nil, "F1 with no modifier")
check(letters.allSatisfy { label(.option, 0, $0) == nil }, "⌥ + character (types é, ™, π…)")
check(letters.allSatisfy { label([.option, .shift], 0, $0) == nil }, "⌥⇧ + character")
check(label(.option, 49, " ") == nil, "⌥Space (types a non-breaking space)")
check(!KeyLabel.mightLog([]) && !KeyLabel.mightLog(.shift), "no ⌘/⌃/⌥: dropped before the key is read")
check(KeyLabel.mightLog(.command) && KeyLabel.mightLog(.control) && KeyLabel.mightLog(.option), "⌘, ⌃, ⌥ pass the first gate")
check(label(.command, 0, nil) == nil && label(.command, 0, "\u{1B}") == nil && label(.command, 0, "\u{F704}") == nil,
      "unknown or control characters give no label")

// MARK: - Timeline

print("Timeline alignment")
typealias S = Timeline.Sample<String>
let samples = [S(host: 9.0, value: "arrow"), S(host: 9.5, value: "iBeam"), S(host: 10.2, value: "iBeam"),
               S(host: 11.0, value: "pointingHand"), S(host: 20.0, value: "arrow")]
let carried = Timeline.align(samples, t0: 10, duration: 5, carryIn: true, dropRepeats: true)
check(carried.map(\.value) == ["iBeam", "pointingHand"], "carry-in keeps the latest earlier value, repeats dropped",
      "\(carried.map(\.value))")
check(carried.first?.t == 0 && near(carried[1].t, 1.0, 1e-9), "carried value is at t = 0, the rest are shifted by t0")
let plain = Timeline.align(samples, t0: 10, duration: 5)
check(plain.map(\.value) == ["iBeam", "pointingHand"] && near(plain[0].t, 0.2, 1e-9),
      "without carry-in, earlier samples are dropped", "\(plain.map { ($0.t, $0.value) })")
check(Timeline.align([S(host: 9, value: "a")], t0: 10, duration: 5, carryIn: true).map(\.t) == [0],
      "carry-in with nothing after the first frame")
check(Timeline.align(samples, t0: 10, duration: 0.5).count == 1, "samples after the end are dropped")
check(Timeline.startOffset(fileStartHost: 100.0123, t0: 100) == 0.012, "start offset to the millisecond")
check(Timeline.silenceFrames(fileStartHost: 0, framesWritten: 48_000, sampleRate: 48_000, bufferHost: 1.01) == 0,
      "jitter under 50 ms fills nothing")
check(Timeline.silenceFrames(fileStartHost: 0, framesWritten: 48_000, sampleRate: 48_000, bufferHost: 1.5) == 24_000,
      "a 0.5 s gap fills 0.5 s of silence")
check(Timeline.silenceFrames(fileStartHost: 0, framesWritten: 48_000, sampleRate: 48_000, bufferHost: 0.9) == 0,
      "early buffers fill nothing")

// MARK: - events.json

print("events.json")
let tmp = FileManager.default.temporaryDirectory.appendingPathComponent("demo-recorder-tests-\(getpid())")
try? FileManager.default.removeItem(at: tmp)
try FileManager.default.createDirectory(at: tmp, withIntermediateDirectories: true)

func header(audio: [EventsFile.Header.AudioTrack]? = nil) -> EventsFile.Header {
    var h = EventsFile.Header(
        recorder: "test", createdAt: "now",
        video: .init(file: "recording.mp4", width: 100, height: 50, fps: 60, codec: "h264", duration: 5, cursorInVideo: false),
        source: .init(kind: "display", displayID: 1, windowID: nil, app: nil, title: nil,
                      frame: .init(CGRect(x: 0, y: 0, width: 100, height: 50)), scale: 2),
        stats: .init(clicks: 1, cursorSamples: 1, clickSource: "event-tap", droppedFrames: 0),
        units: EventsFile.units)
    h.audio = audio
    return h
}
let raw = [RawEvent(host: 10.5, kind: .move, x: 0.5, y: 0.5), RawEvent(host: 11, kind: .down, x: 0.5, y: 0.5, button: "left", clicks: 1)]

func load(_ url: URL) -> [String: Any] {
    guard let data = try? Data(contentsOf: url),
          let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return [:] }
    return obj
}

let withKeys = tmp.appendingPathComponent("with-keys.json")
let mic = EventsFile.Header.AudioTrack(file: "mic.wav", source: "mic", start: 0.004, duration: 4.99,
                                       sampleRate: 48_000, channels: 1, device: "Test Mic", silenceFilled: 0)
try EventsFile.write(to: withKeys, header: header(audio: [mic]), events: raw, t0: 10, duration: 5,
                     cursorTypes: samples, keys: [S(host: 9, value: "⌘A"), S(host: 12, value: "⌘/"), S(host: 13, value: "⌥⇧↑")])
let a = load(withKeys)
check(a["version"] as? Int == 1 && (a["events"] as? [Any])?.count == 2, "old fields unchanged (version 1, events)")
let keys = a["keys"] as? [[String: Any]] ?? []
check(keys.map { $0["label"] as? String ?? "" } == ["⌘/", "⌥⇧↑"], "keys: [{t, label}], ones before t = 0 dropped",
      "\(keys)")
check(keys.first.map { near($0["t"] as? Double ?? -1, 2, 1e-9) } == true, "key t is seconds from the first frame")
let types = a["cursorTypes"] as? [[String: Any]] ?? []
check(types.map { $0["type"] as? String ?? "" } == ["iBeam", "pointingHand"], "cursorTypes: [{t, type}]", "\(types)")
let audio = (a["audio"] as? [[String: Any]])?.first
check(audio?["file"] as? String == "mic.wav" && audio?["start"] as? Double == 0.004 && audio?["source"] as? String == "mic",
      "audio: [{file, source, start, …}]", "\(String(describing: audio))")
check(a["camera"] == nil, "no camera field without --camera")
let text = (try? String(contentsOf: withKeys)) ?? ""
check(text.contains("{\"t\": 2.000, \"label\": \"⌘/\"}"), "one readable line per key, slashes unescaped")

let noKeys = tmp.appendingPathComponent("no-keys.json")
try EventsFile.write(to: noKeys, header: header(), events: raw, t0: 10, duration: 5)
let b = load(noKeys)
check(b["keys"] == nil, "no keys field without --keys")
check(b["audio"] == nil, "no audio field without --mic / --system-audio")
check((b["cursorTypes"] as? [Any])?.isEmpty == true, "cursorTypes is an empty list when nothing was seen")

// MARK: - Audio file timing (TrackWriter, no microphone needed)

print("Audio file timing")
func toneBuffer(frames: Int, rate: Double, host: Double, phase: inout Double) -> CMSampleBuffer? {
    var asbd = AudioStreamBasicDescription(
        mSampleRate: rate, mFormatID: kAudioFormatLinearPCM,
        mFormatFlags: kAudioFormatFlagIsFloat | kAudioFormatFlagIsPacked | kAudioFormatFlagIsNonInterleaved,
        mBytesPerPacket: 4, mFramesPerPacket: 1, mBytesPerFrame: 4, mChannelsPerFrame: 2, mBitsPerChannel: 32, mReserved: 0)
    var format: CMAudioFormatDescription?
    guard CMAudioFormatDescriptionCreate(allocator: nil, asbd: &asbd, layoutSize: 0, layout: nil, magicCookieSize: 0,
                                         magicCookie: nil, extensions: nil, formatDescriptionOut: &format) == noErr,
          let format, let silent = TrackWriter.silence(like: format, frames: frames,
                                                       pts: CMTime(seconds: host, preferredTimescale: 48_000))
    else { return nil }
    // Fill both channel planes with a quiet 440 Hz tone.
    if let block = CMSampleBufferGetDataBuffer(silent) {
        var samples = [Float](repeating: 0, count: frames * 2)
        for i in 0..<frames {
            let v = Float(sin(phase + Double(i) * 2 * .pi * 440 / rate) * 0.2)
            samples[i] = v
            samples[frames + i] = v
        }
        phase += Double(frames) * 2 * .pi * 440 / rate
        _ = samples.withUnsafeBytes { CMBlockBufferReplaceDataBytes(with: $0.baseAddress!, blockBuffer: block,
                                                                    offsetIntoDestination: 0, dataLength: $0.count) }
    }
    return silent
}

let t0 = 100.0
let audioWriter = TrackWriter(url: tmp.appendingPathComponent("mic.wav"), media: .audio, videoStart: { t0 })
var phase = 0.0
let rate = 48_000.0
// Buffers of 1024 frames from 99.95 s; a 0.5 s hole after 1 s (as if the device skipped).
var host = 99.95
var skipped = false
audioWriter.stop(at: 101.9)
audioWriter.queue.sync {
    while host < 102.0 {
        if !skipped && host >= 101.0 { host += 0.5; skipped = true }
        if let b = toneBuffer(frames: 1024, rate: rate, host: host, phase: &phase) {
            audioWriter.append(b, host: host)
        }
        host += 1024 / rate
    }
}
let audioInfo = try await audioWriter.finish(stopAt: 101.9)
if let info = audioInfo {
    check(info.start >= 0 && info.start < 0.03, "file starts at the first buffer after the first frame",
          "start \(info.start)")
    check(near(info.silenceFilled, 0.5, 0.03), "the 0.5 s hole is filled with silence", "filled \(info.silenceFilled)")
    let expected = 101.9 - t0 - info.start
    check(near(info.duration, expected, 0.03), "duration matches the clock (\(String(format: "%.3f", info.duration)) s)",
          "expected \(expected)")
    let asset = AVURLAsset(url: tmp.appendingPathComponent("mic.wav"))
    let fileDuration = try await asset.load(.duration).seconds
    check(near(fileDuration, info.duration, 0.05), "the wav plays for that long (\(String(format: "%.3f", fileDuration)) s)")
    check(info.channels == 2 && info.sampleRate == 48_000, "stereo 48 kHz kept")
    // The hole sits where it happened on the clock: tone before 101.0 s and after 101.5 s host time.
    if let file = try? AVAudioFile(forReading: tmp.appendingPathComponent("mic.wav")),
       let pcm = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: AVAudioFrameCount(file.length)),
       (try? file.read(into: pcm)) != nil, let ch = pcm.floatChannelData?[0] {
        func loud(atHost h: Double) -> Bool {
            let i = Int((h - t0 - info.start) * rate)
            return (i..<(i + 480)).contains { abs(ch[$0]) > 0.01 }
        }
        check(loud(atHost: 100.5) && !loud(atHost: 101.25) && loud(atHost: 101.75),
              "the silence is at the right moment (tone, gap, tone)")
    } else {
        check(false, "read mic.wav back")
    }
} else {
    check(false, "audio file written")
}

let emptyWriter = TrackWriter(url: tmp.appendingPathComponent("system.wav"), media: .audio, videoStart: { nil })
let emptyInfo = try await emptyWriter.finish(stopAt: 1)
check(emptyInfo == nil && !FileManager.default.fileExists(atPath: tmp.appendingPathComponent("system.wav").path),
      "no audio → no file, no entry")

// MARK: - Camera file timing

print("Camera file timing")
let cameraWriter = TrackWriter(url: tmp.appendingPathComponent("camera.mp4"), media: .video, videoStart: { t0 })
func frame(host: Double) -> CMSampleBuffer? {
    var pixels: CVPixelBuffer?
    guard CVPixelBufferCreate(nil, 320, 240, kCVPixelFormatType_32BGRA, nil, &pixels) == kCVReturnSuccess, let pixels
    else { return nil }
    var format: CMVideoFormatDescription?
    CMVideoFormatDescriptionCreateForImageBuffer(allocator: nil, imageBuffer: pixels, formatDescriptionOut: &format)
    var timing = CMSampleTimingInfo(duration: CMTime(value: 1, timescale: 30),
                                    presentationTimeStamp: CMTime(seconds: host, preferredTimescale: 600),
                                    decodeTimeStamp: .invalid)
    var sample: CMSampleBuffer?
    guard let format else { return nil }
    CMSampleBufferCreateReadyWithImageBuffer(allocator: nil, imageBuffer: pixels, formatDescription: format,
                                             sampleTiming: &timing, sampleBufferOut: &sample)
    return sample
}
cameraWriter.queue.sync {
    for i in 0..<45 {
        let h = 99.9 + Double(i) / 30 // first 3 frames are before the first video frame
        if let f = frame(host: h) {
            cameraWriter.append(f, host: h)
            usleep(2000)
        }
    }
}
if let info = try await cameraWriter.finish(stopAt: 200) {
    check(near(info.start, 0.0, 0.034), "camera.mp4 starts at the first frame after t = 0", "start \(info.start)")
    check(info.width == 320 && info.height == 240, "camera size recorded")
    let asset = AVURLAsset(url: tmp.appendingPathComponent("camera.mp4"))
    let tracks = try await asset.loadTracks(withMediaType: .video)
    let fileDuration = try await asset.load(.duration).seconds
    check(tracks.count == 1 && near(fileDuration, info.duration, 0.05),
          "camera.mp4 has a video track of \(String(format: "%.3f", fileDuration)) s", "info \(info.duration)")
} else {
    check(false, "camera file written")
}

if ProcessInfo.processInfo.environment["KEEP_TEST_FILES"] == nil {
    try? FileManager.default.removeItem(at: tmp)
} else {
    print("\nKept test files in \(tmp.path)")
}
print("\n\(passes) passed, \(failures) failed")
exit(failures == 0 ? 0 : 1)

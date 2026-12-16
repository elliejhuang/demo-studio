import Foundation

/// Converting host-clock timestamps to video time (t = 0 at the first video frame).
/// Pure, so it can be unit tested.
enum Timeline {
    struct Sample<Value> {
        let host: Double
        let value: Value
    }

    struct Aligned<Value> {
        let t: Double
        let value: Value
    }

    /// Video-time entries for `samples` (sorted by host time).
    /// - Samples after the end of the video are dropped.
    /// - Samples before the first frame are dropped, unless `carryIn` is set: then the latest one
    ///   moves to t = 0, because it's the state at the start (e.g. the cursor type on screen).
    /// - With `dropRepeats`, an entry equal to the one before it is dropped.
    static func align<Value: Equatable>(
        _ samples: [Sample<Value>], t0: Double, duration: Double,
        carryIn: Bool = false, dropRepeats: Bool = false
    ) -> [Aligned<Value>] {
        var out: [Aligned<Value>] = []
        var pending: Value?
        for sample in samples {
            let t = sample.host - t0
            if t < 0 {
                if carryIn { pending = sample.value }
                continue
            }
            if t > duration + 0.0005 { break }
            if let p = pending {
                out.append(Aligned(t: 0, value: p))
                pending = nil
            }
            out.append(Aligned(t: t, value: sample.value))
        }
        if let p = pending { out.append(Aligned(t: 0, value: p)) }
        guard dropRepeats else { return out }
        var deduped: [Aligned<Value>] = []
        for entry in out where deduped.last?.value != entry.value {
            deduped.append(entry)
        }
        return deduped
    }

    /// Where a separate file (mic.wav, camera.mp4…) starts, in video seconds, to the millisecond.
    static func startOffset(fileStartHost: Double, t0: Double) -> Double {
        ((fileStartHost - t0) * 1000).rounded() / 1000
    }

    /// How many frames of silence to insert before an audio buffer so the file stays in step
    /// with the clock: audio devices skip buffers now and then, and ScreenCaptureKit sends no
    /// system audio at all for a while in some cases. Small jitter (under `tolerance` seconds)
    /// is ignored.
    static func silenceFrames(fileStartHost: Double, framesWritten: Int, sampleRate: Double,
                              bufferHost: Double, tolerance: Double = 0.05) -> Int {
        let expected = fileStartHost + Double(framesWritten) / sampleRate
        let gap = bufferHost - expected
        guard gap > tolerance else { return 0 }
        // Cap at 10 minutes so a clock jump can't allocate gigabytes of zeros.
        return Int((min(gap, 600) * sampleRate).rounded())
    }
}

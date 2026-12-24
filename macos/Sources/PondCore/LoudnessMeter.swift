import Foundation

/// Measures how loud the sound is, about 100 times a second: the bass, everything except high sounds
/// (for the tempo, because cymbals often play between the beats and would pull the plants away from
/// the drums), and the notes above the bass in three bands. The same filters as in helper/src/Audio.cs.
/// The sound itself is never kept: only these five numbers leave this class.
public final class LoudnessMeter {
    public struct Reading {
        /// Below 150 Hz.
        public var bass = 0.0
        /// Everything below 2 kHz.
        public var mid = 0.0
        /// 350 Hz to 1 kHz, 1 to 3 kHz, above 3 kHz.
        public var low = 0.0, middle = 0.0, top = 0.0
    }

    /// Two simple filters one after another. They let through what is below the given frequency, or above it.
    private struct Filter {
        let k: Double
        var a = 0.0, b = 0.0
        init(_ hz: Double, _ sampleRate: Double) { k = 1 - exp(-2 * .pi * hz / sampleRate) }
        mutating func below(_ s: Double) -> Double {
            a += (s - a) * k
            b += (a - b) * k
            return b
        }
        mutating func above(_ s: Double) -> Double {
            a += (s - a) * k
            let h = s - a
            b += (h - b) * k
            return h - b
        }
    }

    private let block: Int
    private var bass, mid, notes, low, middleFrom, middleTo, top: Filter
    private var sum = Reading()
    private var count = 0, quiet = 1000

    public init(sampleRate: Double) {
        let filter = { Filter($0, sampleRate) }
        (bass, mid, notes) = (filter(150), filter(2000), filter(350))
        (low, middleFrom, middleTo, top) = (filter(1000), filter(1000), filter(3000), filter(3000))
        block = max(1, Int(sampleRate / 100))
    }

    /// Takes interleaved samples and calls `emit` for every 10 ms of sound.
    /// After 0.6 s of silence nothing is reported until something plays again.
    public func add(_ samples: UnsafeBufferPointer<Float>, channels: Int, emit: (Reading) -> Void) {
        guard channels > 0 else { return }
        var i = 0
        while i + channels <= samples.count {
            var s = 0.0
            for c in 0..<channels { s += Double(samples[i + c]) }
            s /= Double(channels)
            i += channels
            let b = bass.below(s), m = mid.below(s), n = notes.above(s)
            let l = low.below(n), d = middleTo.below(middleFrom.above(n)), t = top.above(n)
            sum.bass += b * b
            sum.mid += m * m
            sum.low += l * l
            sum.middle += d * d
            sum.top += t * t
            count += 1
            guard count == block else { continue }
            let level = { (sum: Double) in (sum / Double(self.block)).squareRoot() }
            let r = Reading(bass: level(sum.bass), mid: level(sum.mid), low: level(sum.low), middle: level(sum.middle), top: level(sum.top))
            // Zeros are sent for 0.6 s, so a short silence between two beats is seen as such.
            quiet = max(r.mid, r.top) > 1e-5 ? 0 : min(quiet + 1, 1000)
            if quiet < 60 { emit(r) }
            sum = Reading()
            count = 0
        }
    }
}

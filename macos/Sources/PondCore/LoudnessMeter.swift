import Foundation

/// Measures how loud the sound is, about 100 times a second: the bass alone, and everything except
/// high sounds. Cymbals and hisses are left out, because they often play between the beats and would
/// pull the plants away from the drums. The same filters as in helper/src/Audio.cs.
/// The sound itself is never kept: only these two numbers leave this class.
public final class LoudnessMeter {
    private static let bassHz = 150.0, midHz = 2000.0
    private let kBass: Double, kMid: Double, block: Int
    private var low1 = 0.0, low2 = 0.0, mid1 = 0.0, mid2 = 0.0
    private var bass = 0.0, mid = 0.0
    private var count = 0, quiet = 1000

    public init(sampleRate: Double) {
        kBass = 1 - exp(-2 * .pi * Self.bassHz / sampleRate)
        kMid = 1 - exp(-2 * .pi * Self.midHz / sampleRate)
        block = max(1, Int(sampleRate / 100))
    }

    /// Takes interleaved samples and calls `emit` for every 10 ms of sound.
    /// After 0.6 s of silence nothing is reported until something plays again.
    public func add(_ samples: UnsafeBufferPointer<Float>, channels: Int, emit: (_ bass: Double, _ mid: Double) -> Void) {
        guard channels > 0 else { return }
        var i = 0
        while i + channels <= samples.count {
            var s = 0.0
            for c in 0..<channels { s += Double(samples[i + c]) }
            s /= Double(channels)
            i += channels
            low1 += (s - low1) * kBass
            low2 += (low1 - low2) * kBass
            bass += low2 * low2
            mid1 += (s - mid1) * kMid
            mid2 += (mid1 - mid2) * kMid
            mid += mid2 * mid2
            count += 1
            guard count == block else { continue }
            let b = (bass / Double(count)).squareRoot(), m = (mid / Double(count)).squareRoot()
            // Zeros are sent for 0.6 s, so a short silence between two beats is seen as such.
            quiet = m > 1e-5 ? 0 : min(quiet + 1, 1000)
            if quiet < 60 { emit(b, m) }
            bass = 0
            mid = 0
            count = 0
        }
    }
}

import AudioToolbox
import CoreAudio
import Foundation
import PondCore

/// Listens to how loud the sound playing on this Mac is, only while the music option is on.
/// macOS asks the user for permission the first time. The sound is measured and forgotten at once.
final class SystemSound {
    /// Five numbers for every 10 ms, the newest last, see LoudnessMeter.Reading.
    var onReadings: (([Float]) -> Void)?
    private(set) var problem: String?

    var on = false {
        didSet {
            guard on != oldValue else { return }
            retry?.cancel()
            retry = nil
            problem = nil
            let on = on
            control.async { [self] in on ? start() : close() }
        }
    }

    /// Opening and closing the sound can take a while. On the main thread it would freeze the picture.
    private let control = DispatchQueue(label: "ProcessPond.sound.control", qos: .userInitiated)
    private let queue = DispatchQueue(label: "ProcessPond.sound", qos: .userInteractive)
    private var retry: DispatchWorkItem?
    // Used only on `control`:
    private var tap = AudioObjectID(kAudioObjectUnknown)
    private var device = AudioObjectID(kAudioObjectUnknown)
    private var procedure: AudioDeviceIOProcID?

    private struct Failure: Error { let step: String, status: OSStatus }

    private func start() {
        do {
            try open()
        } catch {
            close()
            NSLog("ProcessPond: sound: %@", String(describing: error))
            let status = (error as? Failure)?.status ?? 0
            DispatchQueue.main.async { [self] in failed(status) }
        }
    }

    private func failed(_ status: OSStatus) {
        guard on else { return }
        problem = T("Nie słychać dźwięku systemu (błąd \(status))", "Cannot hear the system sound (error \(status))")
        let work = DispatchWorkItem { [weak self] in
            guard let self, self.on else { return }
            self.problem = nil
            self.control.async { self.start() }
        }
        retry?.cancel()
        retry = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 10, execute: work)
    }

    /// A "tap" gets a copy of what all programs play; a private virtual device lets us read it.
    /// It belongs to no speakers, so nothing changes when headphones are plugged in.
    private func open() throws {
        let description = CATapDescription(monoGlobalTapButExcludeProcesses: [])
        description.name = "ProcessPond"
        description.isPrivate = true
        description.muteBehavior = .unmuted
        try check("tap", AudioHardwareCreateProcessTap(description, &tap))

        var format = AudioStreamBasicDescription()
        var size = UInt32(MemoryLayout<AudioStreamBasicDescription>.size)
        var address = AudioObjectPropertyAddress(mSelector: kAudioTapPropertyFormat, mScope: kAudioObjectPropertyScopeGlobal,
                                                 mElement: kAudioObjectPropertyElementMain)
        try check("format", AudioObjectGetPropertyData(tap, &address, 0, nil, &size, &format))
        guard format.mFormatID == kAudioFormatLinearPCM, format.mFormatFlags & kAudioFormatFlagIsFloat != 0,
              format.mBitsPerChannel == 32, format.mSampleRate > 0 else { throw Failure(step: "format", status: kAudioFormatUnsupportedDataFormatError) }

        try check("device", AudioHardwareCreateAggregateDevice([
            kAudioAggregateDeviceNameKey: "ProcessPond",
            kAudioAggregateDeviceUIDKey: UUID().uuidString,
            kAudioAggregateDeviceIsPrivateKey: true,
            kAudioAggregateDeviceTapAutoStartKey: false,
            kAudioAggregateDeviceTapListKey: [[kAudioSubTapUIDKey: description.uuid.uuidString]],
        ] as CFDictionary, &device))

        let meter = LoudnessMeter(sampleRate: format.mSampleRate)
        var waiting: [Float] = [] // sent in twos: half the work, and still sooner than the next frame
        try check("procedure", AudioDeviceCreateIOProcIDWithBlock(&procedure, device, queue) { [weak self] _, input, _, _, _ in
            for buffer in UnsafeMutableAudioBufferListPointer(UnsafeMutablePointer(mutating: input)).prefix(1) {
                let samples = UnsafeBufferPointer<Float>(buffer)
                meter.add(samples, channels: Int(buffer.mNumberChannels)) { r in
                    waiting += [r.bass, r.mid, r.low, r.middle, r.top].map(Float.init)
                    guard waiting.count >= 10 else { return }
                    let readings = waiting
                    waiting.removeAll(keepingCapacity: true)
                    DispatchQueue.main.async { self?.onReadings?(readings) }
                }
            }
        })
        try check("start", AudioDeviceStart(device, procedure))
    }

    private func check(_ step: String, _ status: OSStatus) throws {
        if status != noErr { throw Failure(step: step, status: status) }
    }

    private func close() {
        if let procedure {
            AudioDeviceStop(device, procedure)
            AudioDeviceDestroyIOProcID(device, procedure)
        }
        if device != kAudioObjectUnknown { AudioHardwareDestroyAggregateDevice(device) }
        if tap != kAudioObjectUnknown { AudioHardwareDestroyProcessTap(tap) }
        procedure = nil
        device = AudioObjectID(kAudioObjectUnknown)
        tap = AudioObjectID(kAudioObjectUnknown)
    }
}

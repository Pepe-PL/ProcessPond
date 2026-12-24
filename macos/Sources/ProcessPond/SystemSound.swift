import AudioToolbox
import CoreAudio
import Foundation
import PondCore

/// Listens to how loud the sound playing on this Mac is, only while the music option is on.
/// macOS asks the user for permission the first time. The sound is measured and forgotten at once.
final class SystemSound {
    var onReading: ((_ bass: Double, _ mid: Double) -> Void)?
    private(set) var problem: String?

    var on = false {
        didSet {
            guard on != oldValue else { return }
            on ? start() : stop()
        }
    }

    private let queue = DispatchQueue(label: "ProcessPond.sound", qos: .userInteractive)
    private var tap = AudioObjectID(kAudioObjectUnknown)
    private var device = AudioObjectID(kAudioObjectUnknown)
    private var procedure: AudioDeviceIOProcID?
    private var retry: DispatchWorkItem?

    private struct Failure: Error { let step: String, status: OSStatus }

    private func start() {
        do {
            try open()
            problem = nil
        } catch {
            close()
            problem = T("Nie słychać dźwięku systemu (błąd \((error as? Failure)?.status ?? 0))", "Cannot hear the system sound (error \((error as? Failure)?.status ?? 0))")
            NSLog("ProcessPond: sound: %@", String(describing: error))
            let work = DispatchWorkItem { [weak self] in if self?.on == true { self?.start() } }
            retry = work
            DispatchQueue.main.asyncAfter(deadline: .now() + 10, execute: work)
        }
    }

    private func stop() {
        retry?.cancel()
        retry = nil
        problem = nil
        close()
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
        try check("procedure", AudioDeviceCreateIOProcIDWithBlock(&procedure, device, queue) { [weak self] _, input, _, _, _ in
            for buffer in UnsafeMutableAudioBufferListPointer(UnsafeMutablePointer(mutating: input)).prefix(1) {
                let samples = UnsafeBufferPointer<Float>(buffer)
                meter.add(samples, channels: Int(buffer.mNumberChannels)) { bass, mid in
                    DispatchQueue.main.async { self?.onReading?(bass, mid) }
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

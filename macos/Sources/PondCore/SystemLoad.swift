import Darwin
import Foundation
import IOKit

/// How busy the whole computer is. Not thread-safe: call it from one place at a time.
public final class SystemLoad {
    /// Each value is nil when it is not known.
    public struct Reading {
        public var cpu: Double?      // 0..1
        public var memory: Double?   // 0..1
        public var download: Double? // bytes per second
        public var gpu: Double?      // 0..1
        public init(cpu: Double? = nil, memory: Double? = nil, download: Double? = nil, gpu: Double? = nil) {
            self.cpu = cpu
            self.memory = memory
            self.download = download
            self.gpu = gpu
        }
    }

    private var idleBefore: UInt64 = 0, totalBefore: UInt64 = 0
    private var lastCPU: Double?
    private var received: [UInt16: UInt64] = [:]
    private var receivedAt = 0.0

    public init() {}

    public func read() -> Reading { Reading(cpu: cpu(), memory: Self.memory(), download: download(), gpu: Self.gpu()) }

    /// Load of all cores since the previous call.
    private func cpu() -> Double? {
        var info = host_cpu_load_info()
        var count = mach_msg_type_number_t(MemoryLayout<host_cpu_load_info>.stride / MemoryLayout<integer_t>.stride)
        let host = mach_host_self()
        defer { mach_port_deallocate(mach_task_self_, host) }
        let status = withUnsafeMutablePointer(to: &info) {
            $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { host_statistics(host, HOST_CPU_LOAD_INFO, $0, &count) }
        }
        guard status == KERN_SUCCESS else { return nil }
        let t = info.cpu_ticks
        let idle = UInt64(t.2), total = UInt64(t.0) + UInt64(t.1) + UInt64(t.2) + UInt64(t.3)
        // macOS refreshes the counters now and then, so two quick readings may be the same.
        if total == totalBefore { return lastCPU }
        defer { idleBefore = idle; totalBefore = total }
        if totalBefore > 0, total > totalBefore, idle >= idleBefore { // the counters wrap around after months
            lastCPU = max(0, min(1, 1 - Double(idle - idleBefore) / Double(total - totalBefore)))
        }
        return lastCPU
    }

    /// Share of memory that cannot be freed. Unlike Windows, macOS fills all memory with things it
    /// can drop at once, so "used memory" is nearly always high; this is what its own warnings go by.
    private static func memory() -> Double? {
        guard let free = sysctl("kern.memorystatus_level") else { return nil }
        return memory(free: Double(free) / 100, pressure: sysctl("kern.memorystatus_vm_pressure_level") ?? 1)
    }

    /// pressure: 1 = normal, 2 = warning, 4 = critical (yellow and red in Activity Monitor).
    static func memory(free: Double, pressure: Int32) -> Double {
        let used = max(0, min(1, 1 - free))
        return pressure >= 4 ? max(used, 0.97) : pressure >= 2 ? max(used, 0.88) : used
    }

    private static func sysctl(_ name: String) -> Int32? {
        var value: Int32 = 0
        var size = MemoryLayout<Int32>.size
        return sysctlbyname(name, &value, &size, nil, 0) == 0 ? value : nil
    }

    /// The busiest network card counts, not the sum: with a VPN the same data passes through several of them.
    private func download() -> Double? {
        let now = ProcessInfo.processInfo.systemUptime
        let seconds = now - receivedAt
        let current = Self.receivedBytes()
        defer { received = current; receivedAt = now }
        guard receivedAt > 0, seconds > 0, seconds < 10 else { return nil }
        return current.reduce(0) { best, card in
            guard let before = received[card.key], card.value > before else { return best }
            return max(best, Double(card.value - before) / seconds)
        }
    }

    private static func receivedBytes() -> [UInt16: UInt64] {
        var mib = [CTL_NET, PF_ROUTE, 0, 0, NET_RT_IFLIST2, 0]
        var size = 0
        guard Darwin.sysctl(&mib, 6, nil, &size, nil, 0) == 0, size > 0 else { return [:] }
        var buffer = [UInt8](repeating: 0, count: size)
        guard Darwin.sysctl(&mib, 6, &buffer, &size, nil, 0) == 0 else { return [:] }
        var out: [UInt16: UInt64] = [:]
        buffer.withUnsafeBytes { raw in
            var at = 0
            while at + MemoryLayout<if_msghdr>.size <= size {
                let header = raw.loadUnaligned(fromByteOffset: at, as: if_msghdr.self)
                if header.ifm_msglen == 0 { break }
                if Int32(header.ifm_type) == RTM_IFINFO2, at + MemoryLayout<if_msghdr2>.size <= size {
                    let card = raw.loadUnaligned(fromByteOffset: at, as: if_msghdr2.self)
                    if card.ifm_flags & IFF_LOOPBACK == 0, card.ifm_flags & IFF_UP != 0 { out[card.ifm_index] = card.ifm_data.ifi_ibytes }
                }
                at += Int(header.ifm_msglen)
            }
        }
        return out
    }

    /// The busiest graphics card.
    private static func gpu() -> Double? {
        var list: io_iterator_t = 0
        guard IOServiceGetMatchingServices(kIOMainPortDefault, IOServiceMatching("IOAccelerator"), &list) == KERN_SUCCESS else { return nil }
        defer { IOObjectRelease(list) }
        var best: Double?
        while case let card = IOIteratorNext(list), card != 0 {
            defer { IOObjectRelease(card) }
            let stats = IORegistryEntryCreateCFProperty(card, "PerformanceStatistics" as CFString, kCFAllocatorDefault, 0)?.takeRetainedValue() as? [String: Any]
            if let percent = stats?["Device Utilization %"] as? NSNumber {
                best = max(best ?? 0, max(0, min(1, percent.doubleValue / 100)))
            }
        }
        return best
    }
}

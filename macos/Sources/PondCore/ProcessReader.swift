import Darwin
import Foundation

public struct Proc: Equatable {
    public var pid: pid_t
    public var name: String
    public var path: String       // "" when macOS gives none (the kernel)
    public var bytes: Int64       // the figure Activity Monitor shows; for other users' processes the resident size
    public var cpu: Double        // share of the whole processor since the previous reading, 0..1
    public var responsible: pid_t // the process it works for (Safari for its web pages), or its own pid

    public init(pid: pid_t, name: String, path: String, bytes: Int64 = 0, cpu: Double = 0, responsible: pid_t? = nil) {
        self.pid = pid
        self.name = name
        self.path = path
        self.bytes = bytes
        self.cpu = cpu
        self.responsible = responsible ?? pid
    }
}

/// Reads the macOS process list. One sysctl call returns all processes. No admin rights needed.
/// Read-only: it never changes or stops another process.
/// Not thread-safe: call it from one place at a time.
public final class ProcessReader {
    /// What is remembered about a process between readings.
    private struct Known {
        var started: UInt64 // guards against a reused pid
        var comm: String    // changes when a process turns into another program (exec)
        var path: String
        var responsible: pid_t
        var bytes: Int64 = 0
        var cpuTime: Double = -1 // seconds, -1 = not read yet
        var cpu: Double = 0
    }

    private var known: [pid_t: Known] = [:]
    private var readAt = 0.0
    private var foreignAt = 0.0
    private let processors = Double(max(1, ProcessInfo.processInfo.activeProcessorCount))

    /// After a longer break (the wallpaper was paused) an average would mean little, so it is skipped.
    private static let longBreak = 10.0
    private static let foreignInterval = 10.0

    public init() {}

    public func read() -> [Proc] {
        let now = ProcessInfo.processInfo.systemUptime
        let elapsed = readAt > 0 ? now - readAt : 0
        readAt = now

        var alive: [pid_t: Known] = [:]
        var foreign: [pid_t] = []
        let table = Self.table()
        alive.reserveCapacity(table.count)
        for info in table where info.kp_proc.p_stat != SZOMB {
            let pid = info.kp_proc.p_pid
            let start = info.kp_proc.p_un.__p_starttime
            let started = UInt64(start.tv_sec) * 1_000_000 + UInt64(start.tv_usec)
            let comm = Self.string(info.kp_proc.p_comm)
            var k: Known
            if let old = known[pid], old.started == started, old.comm == comm {
                k = old
            } else {
                let path = Self.path(of: pid)
                k = Known(started: started, comm: comm, path: path, responsible: Self.responsible(for: pid, path: path))
            }
            if let use = Self.usage(of: pid) {
                k.bytes = use.bytes
                k.cpu = Self.share(from: k.cpuTime, to: use.cpuTime, elapsed: elapsed, limit: Self.longBreak, processors: processors)
                k.cpuTime = use.cpuTime
            } else if pid != 0 {
                foreign.append(pid)
            }
            alive[pid] = k
        }
        known = alive
        if !foreign.isEmpty { readForeign(foreign, now: now) }

        return known.map { pid, k in
            Proc(pid: pid, name: k.path.isEmpty ? k.comm : (k.path as NSString).lastPathComponent,
                 path: k.path, bytes: k.bytes, cpu: k.cpu, responsible: k.responsible)
        }.sorted { $0.pid < $1.pid }
    }

    /// macOS does not tell an ordinary program how much memory the processes of other users take
    /// (mostly parts of the system). The `ps` that comes with macOS may ask, so it is run now and then.
    private func readForeign(_ pids: [pid_t], now: Double) {
        let elapsed = foreignAt > 0 ? now - foreignAt : 0
        // New processes wait for the next round: they are specks of plankton, so it does not show.
        guard foreignAt == 0 || elapsed >= Self.foreignInterval else { return }
        foreignAt = now
        let usage = Self.parsePS(Self.runPS())
        for pid in pids {
            guard let use = usage[pid], var k = known[pid] else { continue }
            k.bytes = use.bytes
            k.cpu = Self.share(from: k.cpuTime, to: use.cpuTime, elapsed: elapsed, limit: Self.foreignInterval * 2, processors: processors)
            k.cpuTime = use.cpuTime
            known[pid] = k
        }
    }

    static func share(from before: Double, to after: Double, elapsed: Double, limit: Double, processors: Double) -> Double {
        guard before >= 0, elapsed > 0, elapsed < limit else { return 0 }
        return max(0, min(1, (after - before) / (elapsed * processors)))
    }

    // MARK: - macOS calls

    private static func table() -> [kinfo_proc] {
        var mib = [CTL_KERN, KERN_PROC, KERN_PROC_ALL]
        let stride = MemoryLayout<kinfo_proc>.stride
        for _ in 0..<5 { // the list may grow between the two calls
            var size = 0
            guard sysctl(&mib, 3, nil, &size, nil, 0) == 0 else { return [] }
            var list = [kinfo_proc](repeating: kinfo_proc(), count: size / stride + 64)
            size = list.count * stride
            if sysctl(&mib, 3, &list, &size, nil, 0) == 0 { return Array(list.prefix(size / stride)) }
        }
        return []
    }

    private static func path(of pid: pid_t) -> String {
        var buffer = [CChar](repeating: 0, count: 4 * Int(MAXPATHLEN))
        let length = proc_pidpath(pid, &buffer, UInt32(buffer.count))
        return length > 0 ? Paths.normalized(String(cString: buffer)) : ""
    }

    private static func usage(of pid: pid_t) -> (bytes: Int64, cpuTime: Double)? {
        var info = rusage_info_v4()
        let status = withUnsafeMutablePointer(to: &info) {
            $0.withMemoryRebound(to: rusage_info_t?.self, capacity: 1) { proc_pid_rusage(pid, RUSAGE_INFO_V4, $0) }
        }
        guard status == 0 else { return nil }
        return (Int64(clamping: info.ri_phys_footprint), Double(info.ri_user_time + info.ri_system_time) * secondsPerTick)
    }

    /// Processor time comes in ticks, which are not nanoseconds on Apple silicon.
    private static let secondsPerTick: Double = {
        var base = mach_timebase_info_data_t()
        mach_timebase_info(&base)
        return Double(base.numer) / Double(base.denom) / 1e9
    }()

    private typealias ResponsibleFunction = @convention(c) (pid_t) -> pid_t
    /// Activity Monitor uses it to show whose helper a process is. It is not documented,
    /// so if a future macOS drops it, such helpers simply stay part of the system.
    private static let responsibleFunction: ResponsibleFunction? = {
        guard let symbol = dlsym(UnsafeMutableRawPointer(bitPattern: -2), "responsibility_get_pid_responsible_for_pid") else { return nil }
        return unsafeBitCast(symbol, to: ResponsibleFunction.self)
    }()

    /// Asked only about the system's shared helpers (.xpc). Asking about everything would, for example,
    /// put every program started from Terminal inside Terminal.
    private static func responsible(for pid: pid_t, path: String) -> pid_t {
        guard Paths.isSystem(path), path.contains(".xpc/"), let ask = responsibleFunction else { return pid }
        let owner = ask(pid)
        return owner > 0 ? owner : pid
    }

    private static func runPS() -> String {
        let ps = Process()
        ps.executableURL = URL(fileURLWithPath: "/bin/ps")
        ps.arguments = ["-axo", "pid=,rss=,time="]
        ps.environment = ["LC_ALL": "C"]
        let pipe = Pipe()
        ps.standardOutput = pipe
        ps.standardError = FileHandle.nullDevice
        do { try ps.run() } catch { return "" }
        let data = pipe.fileHandleForReading.readDataToEndOfFile()
        ps.waitUntilExit()
        return String(decoding: data, as: UTF8.self)
    }

    /// Lines such as "  352  49008   1:08.82": pid, kilobytes, processor time.
    static func parsePS(_ text: String) -> [pid_t: (bytes: Int64, cpuTime: Double)] {
        var out: [pid_t: (bytes: Int64, cpuTime: Double)] = [:]
        for line in text.split(separator: "\n") {
            let parts = line.split(separator: " ")
            guard parts.count == 3, let pid = pid_t(parts[0]), let kilobytes = Int64(parts[1]) else { continue }
            // [[days-]hours:]minutes:seconds
            var seconds = 0.0
            for piece in parts[2].replacingOccurrences(of: "-", with: ":").split(separator: ":") {
                seconds = seconds * 60 + (Double(piece) ?? 0)
            }
            out[pid] = (kilobytes * 1024, seconds)
        }
        return out
    }

    private static func string<T>(_ tuple: T) -> String {
        withUnsafeBytes(of: tuple) { String(decoding: $0.prefix { $0 != 0 }, as: UTF8.self) }
    }
}

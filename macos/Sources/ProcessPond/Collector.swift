import AppKit
import PondCore

/// Puts together one message for the aquarium.
final class Collector {
    private let reader = ProcessReader()
    private let classifier = Classifier()
    private let load = SystemLoad()

    /// Not thread-safe: call it from one place at a time.
    func read(apps: [pid_t: RunningApp]) -> Snapshot {
        classifier.snapshot(reader.read(), apps: apps, load: load.read())
    }

    /// Call on the main thread: that is where macOS updates this list.
    static func runningApps() -> [pid_t: RunningApp] {
        var out: [pid_t: RunningApp] = [:]
        for app in NSWorkspace.shared.runningApplications { // asking each one whether it has ended is slow, and such a one matches no process
            let regular = app.activationPolicy == .regular
            out[app.processIdentifier] = RunningApp(name: app.localizedName, regular: regular,
                                                    hung: regular && Responsiveness.isHung(app.processIdentifier),
                                                    bundle: app.bundleURL.map { Paths.normalized($0.path) })
        }
        return out
    }
}

/// "Application Not Responding", as in Activity Monitor and the Force Quit window.
/// macOS has no documented way to ask, so the functions are looked up at run time:
/// if a future version drops them, no fish turns into a skeleton and everything else works.
private enum Responsiveness {
    private typealias MainConnection = @convention(c) () -> Int32
    private typealias ProcessForPID = @convention(c) (pid_t, UnsafeMutablePointer<ProcessSerialNumber>) -> OSStatus
    private typealias IsUnresponsive = @convention(c) (Int32, UnsafePointer<ProcessSerialNumber>) -> Bool

    private static func find<T>(_ name: String, as type: T.Type) -> T? {
        dlsym(UnsafeMutableRawPointer(bitPattern: -2), name).map { unsafeBitCast($0, to: type) }
    }
    private static let connection = find("CGSMainConnectionID", as: MainConnection.self)
    private static let process = find("GetProcessForPID", as: ProcessForPID.self)
    private static let unresponsive = find("CGSEventIsAppUnresponsive", as: IsUnresponsive.self)

    static func isHung(_ pid: pid_t) -> Bool {
        guard let connection, let process, let unresponsive else { return false }
        var psn = ProcessSerialNumber()
        return process(pid, &psn) == noErr && unresponsive(connection(), &psn)
    }
}

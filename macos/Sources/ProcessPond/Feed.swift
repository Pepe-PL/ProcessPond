import AppKit
import PondCore

/// Sends readings to the wallpapers that asked for them. While none does (all are covered
/// or paused) nothing is collected.
final class Feed {
    private static let interval = 2.0

    private let collector = Collector()
    private let queue = DispatchQueue(label: "ProcessPond.collector", qos: .utility)
    private var timer: Timer?
    private var busy = false
    private let wallpapers = NSHashTable<Wallpaper>.weakObjects()
    /// Programs shown as fish and all processes, for the menu.
    private(set) var counts: (programs: Int, processes: Int)?

    func set(_ wallpaper: Wallpaper, wants: Bool) {
        if wants {
            wallpapers.add(wallpaper)
            if timer == nil {
                let timer = Timer(timeInterval: Self.interval, repeats: true) { [weak self] _ in self?.poll() }
                timer.tolerance = 0.2
                RunLoop.main.add(timer, forMode: .common)
                self.timer = timer
            }
            poll()
        } else {
            wallpapers.remove(wallpaper)
            if wallpapers.allObjects.isEmpty {
                timer?.invalidate()
                timer = nil
            }
        }
    }

    private func poll() {
        if busy { return } // the previous round is still running
        busy = true
        let apps = Collector.runningApps()
        queue.async { [self] in
            let snapshot = collector.read(apps: apps)
            let text = snapshot.json()
            DispatchQueue.main.async { [self] in
                busy = false
                counts = (snapshot.processes.filter { $0.kind != "system" }.count,
                          snapshot.processes.reduce(0) { $0 + ($1.count ?? 1) })
                for wallpaper in wallpapers.allObjects { wallpaper.send(snapshot: text) }
            }
        }
    }
}

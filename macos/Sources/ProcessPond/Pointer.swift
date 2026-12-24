import AppKit

/// Tells the aquarium where the mouse is, for the tooltips. The wallpaper window lets all events
/// through to the desktop, so the pointer is followed from outside. Only its position is used,
/// and macOS needs no permission for that.
final class Pointer {
    private static let interval = 0.04
    private let wallpapers: () -> [Wallpaper]
    private var monitor: Any?
    private var checkedAt = 0.0
    private var pending = false

    init(wallpapers: @escaping () -> [Wallpaper]) {
        self.wallpapers = wallpapers
        monitor = NSEvent.addGlobalMonitorForEvents(matching: [.mouseMoved, .leftMouseDragged]) { [weak self] _ in self?.moved() }
    }

    deinit { monitor.map(NSEvent.removeMonitor) }

    private func moved() {
        if pending { return }
        let wait = Self.interval - (ProcessInfo.processInfo.systemUptime - checkedAt)
        if wait <= 0 { check(); return }
        pending = true // so the last position is never lost
        DispatchQueue.main.asyncAfter(deadline: .now() + wait) { [weak self] in
            self?.pending = false
            self?.check()
        }
    }

    private func check() {
        checkedAt = ProcessInfo.processInfo.systemUptime
        let mouse = NSEvent.mouseLocation
        let free = Self.isOverDesktop(mouse)
        for wallpaper in wallpapers() {
            let frame = wallpaper.window.frame
            wallpaper.send(pointer: free && !wallpaper.paused && NSMouseInRect(mouse, frame, false)
                ? CGPoint(x: mouse.x - frame.minX, y: frame.maxY - mouse.y) : nil)
        }
    }

    /// True when a click here would land on the desktop and not on a window, widget or the Dock.
    private static func isOverDesktop(_ point: NSPoint) -> Bool {
        let number = NSWindow.windowNumber(at: point, belowWindowWithWindowNumber: 0)
        guard number > 0 else { return true }
        let info = CGWindowListCopyWindowInfo(.optionIncludingWindow, CGWindowID(number)) as? [[CFString: Any]]
        guard let layer = info?.first?[kCGWindowLayer] as? Int else { return true }
        return layer <= Int(CGWindowLevelForKey(.desktopIconWindow))
    }
}

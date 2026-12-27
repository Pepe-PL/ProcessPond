import AppKit

/// The aquarium as a normal window. Its place is remembered. Closing it ends the program, as on Windows:
/// the wallpaper has no window to close, only the icon in the menu bar.
final class PondWindow: NSWindow, NSWindowDelegate {
    private static let savedPlace = "windowPlace"
    var onFullScreen: (() -> Void)?
    private(set) var isFullScreen = false
    private var changing = false // full screen is an animation; the sizes on the way are not worth remembering
    private var afterwards: (() -> Void)?

    init() {
        let area = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1280, height: 800)
        super.init(contentRect: NSRect(x: 0, y: 0, width: area.width * 2 / 3, height: area.height * 3 / 4),
                   styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        title = "ProcessPond"
        isReleasedWhenClosed = false
        minSize = NSSize(width: 480, height: 350)
        collectionBehavior = .fullScreenPrimary
        backgroundColor = Wallpaper.water
        contentView = NSView()
        center()
        // AppKit can remember this too, but it brings the window back on the screen in use, not on its own.
        let saved = NSRectFromString(UserDefaults.standard.string(forKey: Self.savedPlace) ?? "")
        if saved.width >= minSize.width, saved.height >= minSize.height,
           NSScreen.screens.contains(where: { $0.visibleFrame.intersects(saved.insetBy(dx: 40, dy: 40)) }) { // the display may be gone
            setFrame(saved, display: false)
        }
        delegate = self
    }

    func bringToFront() {
        if isMiniaturized { deminiaturize(nil) }
        NSApp.activate(ignoringOtherApps: true)
        makeKeyAndOrderFront(nil)
    }

    /// Leaves full screen first when necessary: macOS gives a full-screen window a space of its own.
    func whenNotFullScreen(_ action: @escaping () -> Void) {
        guard isFullScreen else { action(); return }
        afterwards = action
        if !changing { toggleFullScreen(nil) }
    }

    /// Once closed it never comes back; the next time there is a new one.
    private var closed = false
    override func close() {
        closed = true
        super.close()
    }
    override func order(_ place: NSWindow.OrderingMode, relativeTo other: Int) {
        if !closed || place == .out { super.order(place, relativeTo: other) }
    }

    private func savePlace() {
        if !isFullScreen, !changing, isVisible { UserDefaults.standard.set(NSStringFromRect(frame), forKey: Self.savedPlace) }
    }

    func windowDidMove(_ notification: Notification) { savePlace() }
    func windowDidResize(_ notification: Notification) { savePlace() }

    func windowWillEnterFullScreen(_ notification: Notification) { changing = true }
    func windowWillExitFullScreen(_ notification: Notification) { changing = true }
    func windowDidEnterFullScreen(_ notification: Notification) {
        changed(to: true)
        if afterwards != nil { toggleFullScreen(nil) }
    }
    func windowDidExitFullScreen(_ notification: Notification) { changed(to: false) }
    func windowDidFailToEnterFullScreen(_ window: NSWindow) { changed(to: false) }
    func windowDidFailToExitFullScreen(_ window: NSWindow) { changed(to: true) }

    private func changed(to full: Bool) {
        changing = false
        isFullScreen = full
        onFullScreen?()
        if !full, let action = afterwards {
            afterwards = nil
            // AppKit is still finishing here, and would show a window closed now once more.
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.4, execute: action)
        }
    }

    func windowShouldClose(_ sender: NSWindow) -> Bool {
        NSApp.terminate(nil)
        return false
    }
}

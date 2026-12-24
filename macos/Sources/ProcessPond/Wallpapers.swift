import AppKit
import PondCore

/// Keeps one aquarium on every screen and stops those that nobody can see.
final class Wallpapers: WallpaperOwner {
    private let files: URL
    private let settings: Settings
    private let feed = Feed()
    private let sound = SystemSound()
    private let songs = SongWatcher()
    private var pointer: Pointer?
    private var all: [Wallpaper] = []
    private var timer: Timer?
    private var activity: NSObjectProtocol?

    /// Less than this can be seen: not worth drawing. Even a narrow strip of the desktop is more.
    private static let worthDrawing = 0.005

    var pausedByUser = false { didSet { updatePaused() } }

    init(files: URL, settings: Settings) {
        self.files = files
        self.settings = settings
        settings.onChange = { [weak self] name, value in self?.all.forEach { $0.send(setting: name, value) } }
        settings.onScreensChange = { [weak self] in self?.arrange() }
        sound.onReading = { [weak self] bass, mid in self?.all.forEach { $0.send(bass: bass, mid: mid) } }
        songs.onChange = { [weak self] track in self?.all.forEach { $0.send(track: track) } }
        pointer = Pointer { [weak self] in self?.all ?? [] }

        NotificationCenter.default.addObserver(self, selector: #selector(arrange), name: NSApplication.didChangeScreenParametersNotification, object: nil)
        let workspace = NSWorkspace.shared.notificationCenter
        for name in [NSWorkspace.didActivateApplicationNotification, NSWorkspace.didHideApplicationNotification,
                     NSWorkspace.didTerminateApplicationNotification, NSWorkspace.activeSpaceDidChangeNotification] {
            workspace.addObserver(self, selector: #selector(updatePaused), name: name, object: nil)
        }
        arrange()
        let timer = Timer(timeInterval: 1, repeats: true) { [weak self] _ in self?.updatePaused() }
        timer.tolerance = 0.3
        RunLoop.main.add(timer, forMode: .common)
        self.timer = timer
    }

    @objc private func arrange() {
        let screens = settings.allScreens ? NSScreen.screens : Array(NSScreen.screens.prefix(1)) // the first has the menu bar
        var kept: [Wallpaper] = []
        for screen in screens {
            if let old = all.first(where: { $0.screen.id == screen.id }) {
                old.move(to: screen)
                kept.append(old)
            } else {
                kept.append(Wallpaper(screen: screen, files: files, owner: self))
            }
        }
        let gone = all.filter { old in !kept.contains { $0 === old } }
        all = kept
        gone.forEach { $0.close() }
        updatePaused()
    }

    // MARK: - Pause

    @objc private func updatePaused() {
        let windows = all.contains(where: \.mayBeVisible) && !pausedByUser ? Self.coveringWindows() : []
        for wallpaper in all {
            let area = Self.fromTopLeft(wallpaper.screen.visibleFrame)
            wallpaper.paused = pausedByUser || !wallpaper.mayBeVisible
                || Coverage.visibleShare(of: area, under: windows) < Self.worthDrawing
        }
        keepAwake(all.contains { !$0.paused })
    }

    /// Without this macOS slows down the timers of programs that have no active window.
    /// The computer may still go to sleep as usual.
    private func keepAwake(_ on: Bool) {
        if on, activity == nil {
            activity = ProcessInfo.processInfo.beginActivity(options: .userInitiatedAllowingIdleSystemSleep, reason: "Animated wallpaper")
        } else if !on, let old = activity {
            ProcessInfo.processInfo.endActivity(old)
            activity = nil
        }
    }

    /// Ordinary windows of ordinary apps. Overlays that only dim the screen are not in the way.
    private static func coveringWindows() -> [CGRect] {
        let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[CFString: Any]] ?? []
        let windows: [(owner: pid_t, frame: CGRect)] = list.compactMap { window in
            guard window[kCGWindowLayer] as? Int == 0, (window[kCGWindowAlpha] as? Double ?? 0) > 0.99,
                  let owner = window[kCGWindowOwnerPID] as? pid_t, let bounds = window[kCGWindowBounds] as? NSDictionary,
                  let frame = CGRect(dictionaryRepresentation: bounds) else { return nil }
            return (owner, frame)
        }
        let owners = Set(windows.map(\.owner)).filter { NSRunningApplication(processIdentifier: $0)?.activationPolicy == .regular }
        return windows.filter { owners.contains($0.owner) }.map(\.frame)
    }

    /// Windows are measured from the top left corner of the main screen, screens from the bottom left.
    static func fromTopLeft(_ r: NSRect) -> CGRect {
        CGRect(x: r.minX, y: (NSScreen.screens.first?.frame.maxY ?? 0) - r.maxY, width: r.width, height: r.height)
    }

    // MARK: - WallpaperOwner

    func ready(_ wallpaper: Wallpaper) {
        for property in settings.properties { wallpaper.send(setting: property.id, settings.value(of: property)) }
        wallpaper.send(track: songs.current)
    }
    func visibilityChanged(of wallpaper: Wallpaper) { updatePaused() }
    func wallpaper(_ wallpaper: Wallpaper, wantsProcesses on: Bool) { feed.set(wallpaper, wants: on) }
    func soundWishChanged() { sound.on = all.contains(where: \.wantsSound) }

    // MARK: - For the menu

    var status: String {
        if let problem = sound.problem { return problem }
        if pausedByUser { return T("Wstrzymane", "Paused") }
        if all.allSatisfy(\.paused) { return T("Odpoczywa, bo zasłaniają ją okna", "Resting while windows cover it") }
        guard let counts = feed.counts else { return T("Uruchamianie…", "Starting…") }
        return T("Programy: \(counts.programs) · procesy: \(counts.processes)", "Programs: \(counts.programs) · processes: \(counts.processes)")
    }
}

extension NSScreen {
    var id: CGDirectDisplayID { (deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber)?.uint32Value ?? 0 }
}

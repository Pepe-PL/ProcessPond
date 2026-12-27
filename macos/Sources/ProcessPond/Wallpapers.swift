import AppKit
import PondCore

/// Keeps the aquariums on the chosen screens, or one of them in a window, and stops those that nobody can see.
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
    private var clicks: Any?
    private var revealUntil = 0.0

    /// Less than this can be seen: not worth drawing. Even a narrow strip of the desktop is more.
    private static let worthDrawing = 0.005
    /// Seconds between two looks at the windows. A covered wallpaper is checked more often, because
    /// it has to move again as soon as the windows make way.
    private static let interval = 0.25, intervalWhenVisible = 1.0
    /// It stops only after being covered this long, so moving windows around never makes it stutter.
    private static let patience = 3.0
    private var checkedAt = 0.0

    var pausedByUser = false { didSet { updatePaused() } }
    private var locked = false { didSet { updatePaused() } }

    /// The normal window, while the aquarium is in one.
    private(set) var window: PondWindow?
    /// The aquarium has moved to a window or to the desktop.
    var onMove: (() -> Void)?
    var onSettings: (() -> Void)?

    init(files: URL, settings: Settings) {
        self.files = files
        self.settings = settings
        settings.onChange = { [weak self] name, value in
            self?.all.forEach { $0.send(setting: name, value) }
            if name == "songFish" { self?.soundWishChanged() }
        }
        settings.onScreensChange = { [weak self] in self?.arrange() }
        settings.onModeChange = { [weak self] in
            guard let self else { return }
            if let window = self.window { window.whenNotFullScreen { self.arrange() } } else { self.arrange() }
        }
        sound.onReadings = { [weak self] readings in self?.all.forEach { $0.send(sound: readings) } }
        songs.onChange = { [weak self] track in self?.all.forEach { $0.send(track: track) } }
        pointer = Pointer { [weak self] in self?.all ?? [] }

        NotificationCenter.default.addObserver(self, selector: #selector(screensChanged), name: NSApplication.didChangeScreenParametersNotification, object: nil)
        let workspace = NSWorkspace.shared.notificationCenter
        for name in [NSWorkspace.didHideApplicationNotification, NSWorkspace.didTerminateApplicationNotification] {
            workspace.addObserver(self, selector: #selector(updatePaused), name: name, object: nil)
        }
        workspace.addObserver(self, selector: #selector(activated), name: NSWorkspace.didActivateApplicationNotification, object: nil)
        workspace.addObserver(self, selector: #selector(expectReveal), name: NSWorkspace.activeSpaceDidChangeNotification, object: nil)
        let session = DistributedNotificationCenter.default()
        session.addObserver(self, selector: #selector(screenLocked), name: Notification.Name("com.apple.screenIsLocked"), object: nil, suspensionBehavior: .deliverImmediately)
        session.addObserver(self, selector: #selector(screenUnlocked), name: Notification.Name("com.apple.screenIsUnlocked"), object: nil, suspensionBehavior: .deliverImmediately)
        clicks = NSEvent.addGlobalMonitorForEvents(matching: .leftMouseDown) { [weak self] _ in
            if Pointer.isOverDesktop(NSEvent.mouseLocation) { self?.expectReveal() }
        }
        arrange()
        let timer = Timer(timeInterval: Self.interval, repeats: true) { [weak self] _ in self?.tick() }
        timer.tolerance = 0.05
        RunLoop.main.add(timer, forMode: .common)
        self.timer = timer
    }

    @objc private func screensChanged() {
        settings.screensChanged()
        arrange()
    }

    @objc private func screenLocked() { locked = true }
    @objc private func screenUnlocked() { locked = false }

    /// The pages start again with the new texts.
    func languageChanged() { all.forEach { $0.reload() } }

    private func arrange() {
        let wasInWindow = window != nil
        var kept: [Wallpaper] = []
        if settings.inWindow {
            if window != nil { return } // the screens do not matter
            let window = PondWindow()
            window.onFullScreen = { [weak self] in self?.all.forEach { $0.sendMode() } }
            self.window = window
            kept = [show([Wallpaper.Pane(window)], reusing: all.first)]
        } else {
            var free = all.first(where: \.inWindow)
            window = nil
            for screens in settings.displays.groups {
                if let old = all.first(where: { $0.panes.map { $0.screen?.id } == screens.map { Optional($0.id) } }) {
                    old.move(to: screens)
                    kept.append(old)
                } else {
                    kept.append(show(screens.map { Wallpaper.Pane($0) }, reusing: free))
                    free = nil
                }
            }
        }
        let gone = all.filter { old in !kept.contains { $0 === old } }
        all = kept
        gone.forEach { $0.close() }
        updatePaused()
        if wasInWindow != (window != nil) { onMove?() }
    }

    private func show(_ panes: [Wallpaper.Pane], reusing old: Wallpaper?) -> Wallpaper {
        guard let old else { return Wallpaper(panes: panes, files: files, owner: self) }
        old.move(to: panes)
        return old
    }

    // MARK: - Pause

    private func tick() {
        let wait = all.contains(where: \.paused) ? Self.interval : Self.intervalWhenVisible
        if ProcessInfo.processInfo.systemUptime - checkedAt >= wait - 0.1 { updatePaused() }
    }

    /// A click on the desktop makes macOS slide all windows away. The wallpaper starts at once
    /// instead of waiting until there is something to see.
    @objc private func expectReveal() {
        revealUntil = ProcessInfo.processInfo.systemUptime + 1.5
        updatePaused()
    }

    @objc private func activated(_ note: Notification) {
        let app = note.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication
        if app?.bundleIdentifier == "com.apple.finder" { expectReveal() } else { updatePaused() }
    }

    @objc private func updatePaused() {
        let now = ProcessInfo.processInfo.systemUptime
        checkedAt = now
        let resting = pausedByUser || locked
        let windows = window == nil && all.contains(where: \.mayBeVisible) && !resting ? Self.windowsOnScreen() : (covering: [], revealed: [])
        for wallpaper in all {
            for pane in wallpaper.panes {
                guard let screen = pane.screen else { // a normal window: macOS knows best
                    if pane.mayBeVisible { pane.seenAt = now }
                    continue
                }
                let area = Self.fromTopLeft(screen.visibleFrame)
                let revealed = windows.revealed.contains { $0.contains(area) }
                if now < revealUntil || pane.mayBeVisible
                    && (revealed || Coverage.visibleShare(of: area, under: windows.covering) >= Self.worthDrawing) {
                    pane.seenAt = now
                }
            }
            wallpaper.show(wallpaper.panes.map { !resting && now - $0.seenAt <= Self.patience })
        }
        keepAwake(!pausedByUser)
    }

    /// Without this macOS slows down the timers of programs that have no active window,
    /// and a covered wallpaper would notice too late that it can be seen again.
    /// The computer may still go to sleep as usual.
    private func keepAwake(_ on: Bool) {
        if on, activity == nil {
            activity = ProcessInfo.processInfo.beginActivity(options: .userInitiatedAllowingIdleSystemSleep, reason: "Animated wallpaper")
        } else if !on, let old = activity {
            ProcessInfo.processInfo.endActivity(old)
            activity = nil
        }
    }

    /// `covering`: ordinary windows of ordinary apps; overlays that only dim the screen are not in the way.
    /// `revealed`: screens where macOS has moved the windows aside to show the desktop. The positions of
    /// windows mean nothing then: one from the right screen is reported in the middle of the left one.
    /// macOS does not say this directly, but its WindowManager puts a clear window over each such screen.
    private static func windowsOnScreen() -> (covering: [CGRect], revealed: [CGRect]) {
        let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[CFString: Any]] ?? []
        let windows: [(owner: pid_t, layer: Int, frame: CGRect)] = list.compactMap { window in
            guard let layer = window[kCGWindowLayer] as? Int, layer >= 0, (window[kCGWindowAlpha] as? Double ?? 0) > 0.99,
                  let owner = window[kCGWindowOwnerPID] as? pid_t, let bounds = window[kCGWindowBounds] as? NSDictionary,
                  let frame = CGRect(dictionaryRepresentation: bounds) else { return nil }
            return (owner, layer, frame)
        }
        let managers = Set(NSRunningApplication.runningApplications(withBundleIdentifier: "com.apple.WindowManager").map(\.processIdentifier))
        let ordinary = windows.filter { $0.layer == 0 }
        let owners = Set(ordinary.map(\.owner)).filter { NSRunningApplication(processIdentifier: $0)?.activationPolicy == .regular }
        return (ordinary.filter { owners.contains($0.owner) }.map(\.frame),
                windows.filter { $0.layer > 0 && managers.contains($0.owner) }.map(\.frame))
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
    func soundWishChanged() {
        sound.on = all.contains(where: \.wantsSound)
        songs.wantsCovers = sound.on && settings.isOn("songFish")
    }
    func pressed(_ button: PondButton) {
        switch button {
        case .wallpaper: settings.inWindow = false
        case .settings: onSettings?()
        case .fullScreen: window?.toggleFullScreen(nil)
        case .option(let name, let on): if ["music", "fishLabels"].contains(name) { settings.turn(name, on) }
        }
    }

    // MARK: - For the menu

    var status: String {
        if let problem = sound.problem { return problem }
        if pausedByUser { return T("Paused") }
        if all.allSatisfy(\.paused) { return T("Resting while windows cover it") }
        guard let counts = feed.counts else { return T("Starting…") }
        return T("Programs: {programs} · processes: {processes}", ["programs": counts.programs, "processes": counts.processes])
    }
}

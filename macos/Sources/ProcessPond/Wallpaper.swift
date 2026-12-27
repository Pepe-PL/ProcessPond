import AppKit
import PondCore
import WebKit

/// One aquarium: windows between the desktop picture and the desktop icons, one for each screen,
/// or a single normal window (PondWindow). It can move from one to the other; the page stays the same,
/// so the fish carry on.
/// It plays the part Lively has on Windows and calls the same functions of the page (js/platform/lively.js).
///
/// macOS shows a window on one screen only (when screens have separate Spaces, the usual setting),
/// so an aquarium joined from several screens needs a window on each. The page is as wide as all of
/// them together. One window shows its own part of the page directly; for each of the others the page
/// opens a second view and draws the right part of every frame there (js/platform/macos.js). All the
/// parts stand on the bottom edge, so there is a seabed on every screen, whatever its height.
final class Wallpaper: NSObject {
    /// One screen's part of the aquarium, or all of it in a normal window.
    final class Pane {
        fileprivate(set) var screen: NSScreen? // nil = a normal window
        fileprivate(set) var left: CGFloat = 0 // where this part begins in the page
        fileprivate var view: WKWebView?
        let window: NSWindow
        /// When it could last be seen (system uptime).
        var seenAt = ProcessInfo.processInfo.systemUptime
        /// False when macOS knows that no part can be seen, for example under a full-screen game.
        var mayBeVisible: Bool { window.occlusionState.contains(.visible) }

        init(_ window: PondWindow) { self.window = window }

        init(_ screen: NSScreen) {
            self.screen = screen
            window = NSWindow(contentRect: screen.frame, styleMask: .borderless, backing: .buffered, defer: false)
            window.level = NSWindow.Level(Int(CGWindowLevelForKey(.desktopIconWindow)) - 1)
            window.collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle, .fullScreenNone]
            window.ignoresMouseEvents = true // clicks belong to the desktop; see Pointer.swift
            window.isReleasedWhenClosed = false
            window.hasShadow = false
            window.canHide = false
            window.animationBehavior = .none
            window.backgroundColor = Wallpaper.water
            window.title = "ProcessPond"
            window.contentView = NSView(frame: NSRect(origin: .zero, size: screen.frame.size))
        }

        fileprivate var size: NSSize { screen?.frame.size ?? window.contentView?.bounds.size ?? .zero }
        fileprivate var scale: CGFloat { screen?.backingScaleFactor ?? window.backingScaleFactor }

        fileprivate func show(_ view: WKWebView) {
            self.view?.removeFromSuperview()
            self.view = view
            view.underPageBackgroundColor = Wallpaper.water
            // WebKit freezes a covered page by itself and takes a while to wake it up. Wallpapers.swift
            // decides about pauses, so this is switched off. Not documented, hence the check.
            if view.responds(to: Selector(("_setWindowOcclusionDetectionEnabled:"))) {
                view.setValue(false, forKey: "windowOcclusionDetectionEnabled")
            }
            window.contentView?.addSubview(view)
        }
    }

    private(set) var panes: [Pane]
    private var main: Pane // shows the page itself
    private var others: [Pane] { panes.filter { $0 !== main } }
    private var expected: [Pane] = [] // the page is about to open a view for each of these
    private let web: WKWebView
    private weak var owner: WallpaperOwner?
    private var loaded = false
    private var shownPaused: Bool?
    private var visible: [Bool] = []
    private var pointerInside = false
    private(set) var wantsSound = false

    /// Covered by windows on every screen or paused by the user.
    private(set) var paused = false

    init(panes: [Pane], files: URL, owner: WallpaperOwner) {
        self.panes = panes
        main = Self.sharpest(panes)
        self.owner = owner

        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent() // keeps nothing on the disk
        configuration.setURLSchemeHandler(PageFiles(root: files), forURLScheme: PageFiles.scheme)
        configuration.preferences.inactiveSchedulingPolicy = .none
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = true // for other screens only, see below
        web = WKWebView(frame: .zero, configuration: configuration)
        super.init()
        configuration.userContentController.add(Messages(self), name: "processPond")
        web.navigationDelegate = self
        web.uiDelegate = self
        appear()
        load()
    }

    /// The sharpest screen sets how many pixels are drawn.
    private static func sharpest(_ panes: [Pane]) -> Pane { panes.max { $0.scale < $1.scale }! }

    private func appear() {
        main.show(web)
        layOut()
        for pane in panes {
            NotificationCenter.default.addObserver(self, selector: #selector(occlusionChanged),
                                                   name: NSWindow.didChangeOcclusionStateNotification, object: pane.window)
            pane.window.orderFront(nil)
        }
        if inWindow { main.window.makeFirstResponder(web) }
    }

    private func load() {
        var address = URLComponents(string: PageFiles.scheme + "://wallpaper/index.html")!
        address.queryItems = [URLQueryItem(name: "lang", value: Language.code)]
        web.load(URLRequest(url: address.url!))
    }

    /// Starts the page again, for example in another language.
    func reload() {
        stopped()
        load()
    }

    var inWindow: Bool { main.screen == nil }

    /// Moves the aquarium from the window to the desktop or back.
    func move(to panes: [Pane]) {
        let old = self.panes
        for pane in others { pane.view?.removeFromSuperview() }
        for pane in old { NotificationCenter.default.removeObserver(self, name: nil, object: pane.window) }
        self.panes = panes
        main = Self.sharpest(panes)
        visible = []
        appear()
        for pane in old { pane.window.close() }
        call("ProcessPond.macos.join([])", [:])
        sendViews()
        sendMode()
    }

    static let water = NSColor(srgbRed: 0x1d / 255, green: 0x5f / 255, blue: 0x8c / 255, alpha: 1)

    /// The same screens, perhaps with another size or place.
    func move(to screens: [NSScreen]) {
        for (pane, screen) in zip(panes, screens) { pane.screen = screen }
        layOut()
        sendViews()
    }

    private func layOut() {
        var left: CGFloat = 0
        for pane in panes {
            pane.left = left
            left += pane.size.width
            if let screen = pane.screen, pane.window.frame != screen.frame { pane.window.setFrame(screen.frame, display: true) }
        }
        web.autoresizingMask = inWindow ? [.width, .height] : []
        web.frame = NSRect(x: -main.left, y: 0, width: left, height: height)
        for pane in others { pane.view?.frame = NSRect(origin: .zero, size: pane.size) }
    }

    /// Of the page: as high as the highest screen.
    private var height: CGFloat { panes.map(\.size.height).max() ?? 0 }

    /// A point of the desktop, measured from the top left corner of the page. Nil when it is on another
    /// screen, and for a normal window, which gets the mouse by itself.
    func place(of point: NSPoint) -> CGPoint? {
        for pane in panes {
            guard let frame = pane.screen?.frame, NSMouseInRect(point, frame, false) else { continue }
            return CGPoint(x: pane.left + point.x - frame.minX, y: height - (point.y - frame.minY))
        }
        return nil
    }

    func close() {
        NotificationCenter.default.removeObserver(self)
        web.configuration.userContentController.removeAllScriptMessageHandlers()
        stopped()
        for pane in panes {
            pane.window.orderOut(nil)
            pane.window.close()
        }
    }

    @objc private func occlusionChanged() { owner?.visibilityChanged(of: self) }

    var mayBeVisible: Bool { panes.contains(where: \.mayBeVisible) }

    /// Which of the panes to draw. The aquarium rests when there is none.
    func show(_ visible: [Bool]) {
        paused = !visible.contains(true)
        if visible != self.visible {
            self.visible = visible
            sendVisible()
        }
        sendPaused()
    }

    // MARK: - Native -> page

    private func call(_ body: String, _ arguments: [String: Any]) {
        guard loaded else { return }
        web.callAsyncJavaScript(body, arguments: arguments, in: nil, in: .page, completionHandler: nil)
    }

    private func sendPaused() {
        guard loaded, shownPaused != paused else { return }
        shownPaused = paused
        call("livelyWallpaperPlaybackChanged({ IsPaused: paused })", ["paused": paused])
    }

    private func sendVisible() {
        guard panes.count > 1, !visible.isEmpty else { return }
        let all = Array(zip(panes, visible))
        call("ProcessPond.macos.visible(own, list)", ["own": all.first { $0.0 === main }?.1 ?? true,
                                                      "list": all.filter { $0.0 !== main }.map(\.1)])
    }

    /// The page shows its buttons only in a normal window.
    func sendMode() {
        call("ProcessPond.macos.mode(inWindow, full)", ["inWindow": inWindow, "full": (main.window as? PondWindow)?.isFullScreen == true])
    }

    /// Tells the page which parts of it the other screens show.
    private func sendViews() {
        guard loaded, panes.count > 1 else { return }
        expected = others.filter { $0.view == nil }
        call("ProcessPond.macos.join(views)", ["views": others.map {
            ["x": Double($0.left), "y": Double(height - $0.size.height), "w": Double($0.size.width), "h": Double($0.size.height)]
        }])
    }

    func send(setting name: String, _ value: Property.Value) {
        call("ProcessPond.macos.property(name, value)", ["name": name, "value": value.raw])
    }

    func send(track: Track?) {
        call("livelyCurrentTrack(track)", ["track": track.map { ["Title": $0.title, "Artist": $0.artist, "AlbumTitle": $0.album, "Thumbnail": $0.cover] } ?? NSNull()])
    }

    func send(snapshot: String) { call("ProcessPond.macos.snapshot(text)", ["text": snapshot]) }

    /// readings: five numbers for every 10 ms, the newest last, see LoudnessMeter.Reading.
    func send(sound readings: [Float]) {
        // The shortest way, because this happens 50 times a second. Only numbers go into the text.
        guard loaded, wantsSound, readings.allSatisfy(\.isFinite) else { return }
        web.evaluateJavaScript("ProcessPond.macos.sound(\(readings))", completionHandler: nil)
    }

    /// point: from the top left corner of the page; nil when the pointer is elsewhere or over a window.
    func send(pointer: CGPoint?) {
        guard pointer != nil || pointerInside else { return }
        pointerInside = pointer != nil
        if let pointer {
            call("ProcessPond.macos.pointer(x, y)", ["x": Double(pointer.x), "y": Double(pointer.y)])
        } else {
            call("ProcessPond.macos.pointerLeft()", [:])
        }
    }

    // MARK: - Page -> native

    /// The page says what it needs, or which button was pressed. The messages are listed in macos.js.
    fileprivate func received(_ body: Any) {
        guard let message = body as? [String: Any] else { return }
        switch message["ask"] as? String {
        case "wallpaper": owner?.pressed(.wallpaper)
        case "settings": owner?.pressed(.settings)
        case "fullscreen": owner?.pressed(.fullScreen)
        case "option":
            if let name = message["name"] as? String, let on = message["on"] as? Bool { owner?.pressed(.option(name, on)) }
        default: break
        }
        guard let on = message["on"] as? Bool else { return }
        switch message["want"] as? String {
        case "processes": owner?.wallpaper(self, wantsProcesses: on)
        case "sound":
            wantsSound = on
            owner?.soundWishChanged()
        default: break
        }
    }

    private func stopped() {
        loaded = false
        for pane in others {
            pane.view?.removeFromSuperview()
            pane.view = nil
        }
        shownPaused = nil
        pointerInside = false
        wantsSound = false
        owner?.wallpaper(self, wantsProcesses: false)
        owner?.soundWishChanged()
    }
}

extension Wallpaper: WKNavigationDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        action.request.url?.scheme == PageFiles.scheme || webView !== web && action.request.url?.absoluteString == "about:blank" ? .allow : .cancel
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard webView === web else { return }
        loaded = true
        owner?.ready(self)
        sendMode()
        sendViews()
        sendVisible()
        sendPaused()
    }

    /// macOS may end the page's process, for example when memory runs out.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        guard webView === web else { return } // the other views share its process
        stopped()
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [weak self] in
            self?.load()
        }
    }
}

extension Wallpaper: WKUIDelegate {
    /// The page opens a view for another screen, see sendViews(). It asks for nothing else.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        guard !expected.isEmpty else { return nil }
        let pane = expected.removeFirst()
        let view = WKWebView(frame: NSRect(origin: .zero, size: pane.size), configuration: configuration)
        view.navigationDelegate = self
        pane.show(view)
        return view
    }
}

/// WKUserContentController keeps its handler alive, so it gets this instead of the wallpaper.
private final class Messages: NSObject, WKScriptMessageHandler {
    private weak var wallpaper: Wallpaper?
    init(_ wallpaper: Wallpaper) { self.wallpaper = wallpaper }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        wallpaper?.received(message.body)
    }
}

/// The buttons in the window.
enum PondButton {
    case wallpaper, settings, fullScreen, option(String, Bool)
}

protocol WallpaperOwner: AnyObject {
    func pressed(_ button: PondButton)
    func ready(_ wallpaper: Wallpaper)
    func visibilityChanged(of wallpaper: Wallpaper)
    func wallpaper(_ wallpaper: Wallpaper, wantsProcesses: Bool)
    func soundWishChanged()
}

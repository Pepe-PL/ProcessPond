import AppKit
import PondCore
import WebKit

/// One aquarium: windows between the desktop picture and the desktop icons, one for each screen.
/// It plays the part Lively has on Windows and calls the same functions of the page (js/platform/lively.js).
///
/// macOS shows a window on one screen only (when screens have separate Spaces, the usual setting),
/// so an aquarium joined from several screens needs a window on each. The page is as wide as all of
/// them together. One window shows its own part of the page directly; for each of the others the page
/// opens a second view and draws the right part of every frame there (js/platform/macos.js). All the
/// parts stand on the bottom edge, so there is a seabed on every screen, whatever its height.
final class Wallpaper: NSObject {
    /// One screen's part of the aquarium.
    final class Pane {
        fileprivate(set) var screen: NSScreen
        fileprivate(set) var left: CGFloat = 0 // where this part begins in the page
        fileprivate var view: WKWebView?
        let window: NSWindow
        /// When it could last be seen (system uptime).
        var seenAt = ProcessInfo.processInfo.systemUptime
        /// False when macOS knows that no part can be seen, for example under a full-screen game.
        var mayBeVisible: Bool { window.occlusionState.contains(.visible) }

        fileprivate init(_ screen: NSScreen) {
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
    private let main: Pane // shows the page itself
    private var others: [Pane] { panes.filter { $0 !== main } }
    private var expected: [Pane] = [] // the page is about to open a view for each of these
    private let web: WKWebView
    private let page: URL
    private weak var owner: WallpaperOwner?
    private var loaded = false
    private var shownPaused: Bool?
    private var visible: [Bool] = []
    private var pointerInside = false
    private(set) var wantsSound = false

    /// Covered by windows on every screen or paused by the user.
    private(set) var paused = false

    init(screens: [NSScreen], files: URL, owner: WallpaperOwner) {
        panes = screens.map(Pane.init)
        // The sharpest screen sets how many pixels are drawn.
        let sharpest = screens.map(\.backingScaleFactor).max()
        main = panes.first { $0.screen.backingScaleFactor == sharpest }!
        self.owner = owner
        var address = URLComponents(string: PageFiles.scheme + "://wallpaper/index.html")!
        address.queryItems = [URLQueryItem(name: "lang", value: isPolish ? "pl" : "en")]
        page = address.url!

        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent() // keeps nothing on the disk
        configuration.setURLSchemeHandler(PageFiles(root: files), forURLScheme: PageFiles.scheme)
        configuration.preferences.inactiveSchedulingPolicy = .none
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = panes.count > 1
        web = WKWebView(frame: .zero, configuration: configuration)
        super.init()
        main.show(web)
        layOut()

        configuration.userContentController.add(Messages(self), name: "processPond")
        web.navigationDelegate = self
        web.uiDelegate = self
        for pane in panes {
            NotificationCenter.default.addObserver(self, selector: #selector(occlusionChanged),
                                                   name: NSWindow.didChangeOcclusionStateNotification, object: pane.window)
        }
        web.load(URLRequest(url: page))
        panes.forEach { $0.window.orderFront(nil) }
    }

    private static let water = NSColor(srgbRed: 0x1d / 255, green: 0x5f / 255, blue: 0x8c / 255, alpha: 1)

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
            left += pane.screen.frame.width
            if pane.window.frame != pane.screen.frame { pane.window.setFrame(pane.screen.frame, display: true) }
        }
        web.frame = NSRect(x: -main.left, y: 0, width: left, height: height)
        for pane in others { pane.view?.frame = NSRect(origin: .zero, size: pane.screen.frame.size) }
    }

    /// Of the page: as high as the highest screen.
    private var height: CGFloat { panes.map(\.screen.frame.height).max() ?? 0 }

    /// A point of the desktop, measured from the top left corner of the page. Nil when it is on another screen.
    func place(of point: NSPoint) -> CGPoint? {
        guard let pane = panes.first(where: { NSMouseInRect(point, $0.screen.frame, false) }) else { return nil }
        return CGPoint(x: pane.left + point.x - pane.screen.frame.minX, y: height - (point.y - pane.screen.frame.minY))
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

    /// Tells the page which parts of it the other screens show.
    private func sendViews() {
        guard loaded, panes.count > 1 else { return }
        expected = others.filter { $0.view == nil }
        call("ProcessPond.macos.join(views)", ["views": others.map {
            ["x": Double($0.left), "y": Double(height - $0.screen.frame.height),
             "w": Double($0.screen.frame.width), "h": Double($0.screen.frame.height)]
        }])
    }

    func send(setting name: String, _ value: Property.Value) {
        call("livelyPropertyListener(name, value)", ["name": name, "value": value.raw])
    }

    func send(track: Track?) {
        call("livelyCurrentTrack(track)", ["track": track.map { ["Title": $0.title, "Artist": $0.artist, "AlbumTitle": $0.album] } ?? NSNull()])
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

    /// The page says what it needs: { want: "processes" | "sound", on: true | false }.
    fileprivate func received(_ body: Any) {
        guard let message = body as? [String: Any], let on = message["on"] as? Bool else { return }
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
        sendViews()
        sendVisible()
        sendPaused()
    }

    /// macOS may end the page's process, for example when memory runs out.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        guard webView === web else { return } // the other views share its process
        stopped()
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [weak self] in
            guard let self else { return }
            self.web.load(URLRequest(url: self.page))
        }
    }
}

extension Wallpaper: WKUIDelegate {
    /// The page opens a view for another screen, see sendViews(). It asks for nothing else.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        guard !expected.isEmpty else { return nil }
        let pane = expected.removeFirst()
        let view = WKWebView(frame: NSRect(origin: .zero, size: pane.screen.frame.size), configuration: configuration)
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

protocol WallpaperOwner: AnyObject {
    func ready(_ wallpaper: Wallpaper)
    func visibilityChanged(of wallpaper: Wallpaper)
    func wallpaper(_ wallpaper: Wallpaper, wantsProcesses: Bool)
    func soundWishChanged()
}

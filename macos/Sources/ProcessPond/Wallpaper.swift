import AppKit
import PondCore
import WebKit

/// One aquarium on one screen: a window between the desktop picture and the desktop icons.
/// It plays the part Lively has on Windows and calls the same functions of the page (js/platform/lively.js).
final class Wallpaper: NSObject {
    let window: NSWindow
    private(set) var screen: NSScreen
    private let web: WKWebView
    private let page: URL
    private weak var owner: WallpaperOwner?
    private var loaded = false
    private var shownPaused: Bool?
    private var pointerInside = false
    private(set) var wantsSound = false

    /// When it could last be seen (system uptime).
    var seenAt = ProcessInfo.processInfo.systemUptime
    /// Covered by windows or paused by the user.
    var paused = false { didSet { sendPaused() } }

    init(screen: NSScreen, files: URL, owner: WallpaperOwner) {
        self.screen = screen
        self.owner = owner
        var address = URLComponents(string: PageFiles.scheme + "://wallpaper/index.html")!
        address.queryItems = [URLQueryItem(name: "lang", value: isPolish ? "pl" : "en")]
        page = address.url!

        window = NSWindow(contentRect: screen.frame, styleMask: .borderless, backing: .buffered, defer: false)
        window.level = NSWindow.Level(Int(CGWindowLevelForKey(.desktopIconWindow)) - 1)
        window.collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle, .fullScreenNone]
        window.ignoresMouseEvents = true // clicks belong to the desktop; see Pointer.swift
        window.isReleasedWhenClosed = false
        window.hasShadow = false
        window.canHide = false
        window.animationBehavior = .none
        window.backgroundColor = Self.water
        window.title = "ProcessPond"

        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent() // keeps nothing on the disk
        configuration.setURLSchemeHandler(PageFiles(root: files), forURLScheme: PageFiles.scheme)
        configuration.preferences.inactiveSchedulingPolicy = .none
        web = WKWebView(frame: NSRect(origin: .zero, size: screen.frame.size), configuration: configuration)
        web.autoresizingMask = [.width, .height]
        web.underPageBackgroundColor = Self.water
        super.init()
        // WebKit freezes a covered page by itself and takes a while to wake it up. Wallpapers.swift
        // decides about pauses, so this is switched off. Not documented, hence the check.
        if web.responds(to: Selector(("_setWindowOcclusionDetectionEnabled:"))) {
            web.setValue(false, forKey: "windowOcclusionDetectionEnabled")
        }

        configuration.userContentController.add(Messages(self), name: "processPond")
        web.navigationDelegate = self
        window.contentView = web
        NotificationCenter.default.addObserver(self, selector: #selector(occlusionChanged),
                                               name: NSWindow.didChangeOcclusionStateNotification, object: window)
        web.load(URLRequest(url: page))
        window.orderFront(nil)
    }

    private static let water = NSColor(srgbRed: 0x1d / 255, green: 0x5f / 255, blue: 0x8c / 255, alpha: 1)

    func move(to screen: NSScreen) {
        self.screen = screen
        if window.frame != screen.frame { window.setFrame(screen.frame, display: true) }
    }

    func close() {
        NotificationCenter.default.removeObserver(self)
        web.configuration.userContentController.removeAllScriptMessageHandlers()
        stopped()
        window.orderOut(nil)
        window.close()
    }

    @objc private func occlusionChanged() { owner?.visibilityChanged(of: self) }

    /// False when macOS knows that no part can be seen, for example under a full-screen game.
    var mayBeVisible: Bool { window.occlusionState.contains(.visible) }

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

    func send(setting name: String, _ value: Property.Value) {
        call("livelyPropertyListener(name, value)", ["name": name, "value": value.raw])
    }

    func send(track: Track?) {
        call("livelyCurrentTrack(track)", ["track": track.map { ["Title": $0.title, "Artist": $0.artist, "AlbumTitle": $0.album] } ?? NSNull()])
    }

    func send(snapshot: String) { call("ProcessPond.macos.snapshot(text)", ["text": snapshot]) }

    /// readings: bass, mid, bass, mid... one pair for every 10 ms, the newest last.
    func send(sound readings: [Float]) {
        // The shortest way, because this happens 50 times a second. Only numbers go into the text.
        guard loaded, wantsSound, readings.allSatisfy(\.isFinite) else { return }
        web.evaluateJavaScript("ProcessPond.macos.sound(\(readings))", completionHandler: nil)
    }

    /// point: from the top left corner of the screen; nil when the pointer is elsewhere or over a window.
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
        shownPaused = nil
        pointerInside = false
        wantsSound = false
        owner?.wallpaper(self, wantsProcesses: false)
        owner?.soundWishChanged()
    }
}

extension Wallpaper: WKNavigationDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        action.request.url?.scheme == PageFiles.scheme ? .allow : .cancel
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        loaded = true
        owner?.ready(self)
        sendPaused()
    }

    /// macOS may end the page's process, for example when memory runs out.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        stopped()
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [weak self] in
            guard let self else { return }
            self.web.load(URLRequest(url: self.page))
        }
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

import AppKit
import ServiceManagement
import SwiftUI

final class AppDelegate: NSObject, NSApplicationDelegate, NSMenuDelegate {
    private var settings: Settings!
    private var wallpapers: Wallpapers!
    private var icon: NSStatusItem!
    private var settingsWindow: NSWindow?

    // Made again when the language changes.
    private var status = NSMenuItem(), window = NSMenuItem(), desktop = NSMenuItem(), displays = NSMenuItem()
    private var names = NSMenuItem(), pause = NSMenuItem(), autostart = NSMenuItem()

    func applicationDidFinishLaunching(_ notification: Notification) {
        let quiet = CommandLine.arguments.contains("--quiet") || Self.startedAtLogin
        Language.use(UserDefaults.standard.string(forKey: "language"))
        if let id = Bundle.main.bundleIdentifier,
           NSRunningApplication.runningApplications(withBundleIdentifier: id).contains(where: { $0 != .current }) {
            say(T("The aquarium is already running. Look for the fish icon in the menu bar."))
            NSApp.terminate(nil)
            return
        }
        guard let files = Bundle.main.resourceURL?.appendingPathComponent("wallpaper"),
              FileManager.default.fileExists(atPath: files.appendingPathComponent("index.html").path) else {
            say("The wallpaper files are missing. Build the app with tools/build-macos.sh.")
            NSApp.terminate(nil)
            return
        }
        settings = Settings(file: files.appendingPathComponent("LivelyProperties.json"))
        wallpapers = Wallpapers(files: files, settings: settings)
        wallpapers.onMove = { [weak self] in self?.moved() }
        wallpapers.onSettings = { [weak self] in self?.showSettings() }
        settings.onLanguageChange = { [weak self] in self?.languageChanged() }
        makeIcon()
        NSApp.mainMenu = makeMainMenu()
        if let window = wallpapers.window {
            NSApp.setActivationPolicy(.regular)
            if !quiet { window.bringToFront() }
        }
        if !quiet { firstRun() }
    }

    /// macOS started the app at login, so it should not get in the way.
    private static var startedAtLogin: Bool {
        guard let event = NSAppleEventManager.shared().currentAppleEvent, event.eventID == kAEOpenApplication else { return false }
        return event.paramDescriptor(forKeyword: keyAEPropData)?.enumCodeValue == keyAELaunchedAsLogInItem
    }

    /// Opening the app again (in Finder, for example) shows the window, or the settings when there is none.
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
        if let window = wallpapers?.window { window.bringToFront() } else { showSettings() }
        return false
    }

    // MARK: - Window or wallpaper

    /// With a window the app has an icon in the Dock, like any other. As the wallpaper it is only in the menu bar.
    private func moved() {
        if let window = wallpapers.window {
            NSApp.setActivationPolicy(.regular)
            window.bringToFront()
            return
        }
        NSApp.setActivationPolicy(.accessory)
        if settingsWindow?.isVisible == true { // macOS hides the windows of an app that leaves the Dock
            DispatchQueue.main.async { [self] in showSettings() }
        }
        guard !settings.told else { return }
        settings.told = true
        // A little later: the question stops everything else, and the old window has to disappear first.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [self] in say(T("The aquarium is now your wallpaper. Its menu is under the fish icon by the clock.")) }
    }

    private func languageChanged() {
        icon.menu = makeMenu()
        NSApp.mainMenu = makeMainMenu()
        settingsWindow?.title = T("ProcessPond – settings")
        wallpapers.languageChanged()
    }

    // MARK: - Menus

    private func item(_ title: String, _ action: Selector?, key: String = "") -> NSMenuItem {
        let item = NSMenuItem(title: title, action: action, keyEquivalent: key)
        if action != nil { item.target = self }
        return item
    }

    private func makeIcon() {
        icon = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        icon.button?.image = NSImage(systemSymbolName: "fish", accessibilityDescription: "ProcessPond")
        icon.button?.toolTip = "ProcessPond"
        icon.menu = makeMenu()
    }

    private func makeMenu() -> NSMenu {
        status = item("", nil)
        status.isEnabled = false
        window = item(T("In a window"), #selector(showInWindow))
        desktop = item(T("As the wallpaper"), #selector(showOnDesktop))
        displays = item(T("Monitor"), nil)
        displays.submenu = NSMenu()
        names = item(T("Names on the biggest fish"), #selector(toggleNames))
        pause = item(T("Pause"), #selector(togglePause))
        autostart = item(T("Start at login"), #selector(toggleAutostart))

        let menu = NSMenu()
        menu.delegate = self
        menu.autoenablesItems = false
        menu.items = [status, .separator(), window, desktop, displays, .separator(),
                      names, pause, item(T("Settings…"), #selector(showSettings), key: ","), autostart, .separator(),
                      item(T("About ProcessPond"), #selector(about)), item(T("Exit"), #selector(quit), key: "q")]
        return menu
    }

    func menuNeedsUpdate(_ menu: NSMenu) {
        status.title = wallpapers.status
        window.state = settings.inWindow ? .on : .off
        desktop.state = settings.inWindow ? .off : .on
        displays.isHidden = NSScreen.screens.count < 2
        displays.submenu?.items = Displays.choices.map { choice in
            let item = item(choice.name, #selector(chooseDisplays))
            item.representedObject = choice.value
            item.state = choice.value == settings.displays.shown ? .on : .off
            return item
        }
        names.state = settings.isOn("fishLabels") ? .on : .off
        pause.state = wallpapers.pausedByUser ? .on : .off
        autostart.state = Autostart.isOn ? .on : .off
    }

    /// The menu at the top of the screen, seen only with the window. Its keys work in the settings as well.
    private func makeMainMenu() -> NSMenu {
        let menu = NSMenu()
        let full = NSMenuItem(title: T("Full screen (F11)").replacingOccurrences(of: " (F11)", with: ""),
                              action: #selector(NSWindow.toggleFullScreen), keyEquivalent: "f")
        full.keyEquivalentModifierMask = [.command, .control]
        menu.items = [item(T("About ProcessPond"), #selector(about)), .separator(),
                      item(T("Settings…"), #selector(showSettings), key: ","), full, .separator(),
                      item(T("Exit"), #selector(quit), key: "q")]
        // The usual keys. Without these even pasting into a text field does not work.
        for (action, key) in [(#selector(NSText.cut), "x"), (#selector(NSText.copy(_:)), "c"), (#selector(NSText.paste), "v"),
                              (#selector(NSText.selectAll), "a"), (Selector(("undo:")), "z"), (Selector(("redo:")), "Z"),
                              (#selector(NSWindow.performClose), "w"), (#selector(NSWindow.performMiniaturize), "m")] {
            let hidden = NSMenuItem(title: "", action: action, keyEquivalent: key)
            hidden.isHidden = true
            hidden.allowsKeyEquivalentWhenHidden = true
            menu.addItem(hidden)
        }
        let bar = NSMenu(), program = NSMenuItem()
        program.submenu = menu
        bar.addItem(program)
        return bar
    }

    @objc private func showInWindow() {
        if let window = wallpapers.window { window.bringToFront() } else { settings.inWindow = true }
    }
    @objc private func showOnDesktop() { settings.inWindow = false }
    @objc private func chooseDisplays(_ item: NSMenuItem) {
        guard let choice = item.representedObject as? Displays else { return }
        settings.displays = choice
    }
    @objc private func toggleNames() { settings.turn("fishLabels", !settings.isOn("fishLabels")) }
    @objc private func togglePause() { wallpapers.pausedByUser.toggle() }
    @objc private func toggleAutostart() { setAutostart(!Autostart.isOn) }
    @objc private func quit() { NSApp.terminate(nil) }

    @objc private func about() {
        NSApp.activate(ignoringOtherApps: true)
        NSApp.orderFrontStandardAboutPanel(nil)
    }

    @objc private func showSettings() {
        if settingsWindow == nil {
            let view = SettingsView(settings: settings, setAutostart: { [weak self] in self?.setAutostart($0) })
            let window = NSWindow(contentViewController: NSHostingController(rootView: view))
            window.title = T("ProcessPond – settings")
            window.styleMask = [.titled, .closable, .miniaturizable, .resizable]
            window.isReleasedWhenClosed = false
            window.setContentSize(NSSize(width: 540, height: 720))
            window.center()
            settingsWindow = window
        }
        let opening = settingsWindow?.isVisible == false
        NSApp.activate(ignoringOtherApps: true)
        settingsWindow?.makeKeyAndOrderFront(nil)
        // macOS puts the cursor in the first text field and selects all of it, so any key would erase the
        // text of the sign. SwiftUI does that a moment after the window appears.
        if opening { DispatchQueue.main.async { [self] in settingsWindow?.makeFirstResponder(nil) } }
    }

    // MARK: - Start at login

    /// Asks once; later the menu changes it.
    private func firstRun() {
        guard !settings.autostartAsked else { return }
        let alert = NSAlert()
        alert.messageText = T("The aquarium is running")
        alert.informativeText = T("Its fish icon is in the menu bar. Start it when you log in?")
        alert.addButton(withTitle: T("Yes"))
        alert.addButton(withTitle: T("No"))
        NSApp.activate(ignoringOtherApps: true)
        let answer = alert.runModal()
        settings.autostartAsked = true
        settings.told = true
        if answer == .alertFirstButtonReturn { setAutostart(true) }
    }

    private func setAutostart(_ on: Bool) {
        do { try Autostart.set(on) } catch {
            say(T("Could not change the autostart setting: {error}", error.localizedDescription))
        }
        settings.autostartChanged()
    }

    private func say(_ text: String) {
        let alert = NSAlert()
        alert.messageText = "ProcessPond"
        alert.informativeText = text
        NSApp.activate(ignoringOtherApps: true)
        alert.runModal()
    }
}

/// Listed in System Settings > General > Login Items, where it can be turned off as well.
enum Autostart {
    static var isOn: Bool { SMAppService.mainApp.status == .enabled }
    static func set(_ on: Bool) throws {
        if on { try SMAppService.mainApp.register() } else { try SMAppService.mainApp.unregister() }
    }
}

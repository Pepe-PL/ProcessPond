import AppKit
import ServiceManagement
import SwiftUI

final class AppDelegate: NSObject, NSApplicationDelegate, NSMenuDelegate {
    private var settings: Settings!
    private var wallpapers: Wallpapers!
    private var icon: NSStatusItem!
    private var settingsWindow: NSWindow?

    private let status = NSMenuItem(title: "", action: nil, keyEquivalent: "")
    private let displays = NSMenuItem(title: T("Ekrany", "Displays"), action: nil, keyEquivalent: "")
    private let pause = NSMenuItem(title: "", action: #selector(togglePause), keyEquivalent: "")
    private let autostart = NSMenuItem(title: T("Uruchamiaj przy logowaniu", "Start at login"), action: #selector(toggleAutostart), keyEquivalent: "")

    func applicationDidFinishLaunching(_ notification: Notification) {
        if let id = Bundle.main.bundleIdentifier,
           NSRunningApplication.runningApplications(withBundleIdentifier: id).contains(where: { $0 != .current }) {
            say(T("Akwarium już działa. Jego ikona (rybka) jest na pasku menu.", "The aquarium is already running. Look for the fish icon in the menu bar."))
            NSApp.terminate(nil)
            return
        }
        guard let files = Bundle.main.resourceURL?.appendingPathComponent("wallpaper"),
              FileManager.default.fileExists(atPath: files.appendingPathComponent("index.html").path) else {
            say(T("Brakuje plików tapety. Zbuduj aplikację skryptem tools/build-macos.sh.", "The wallpaper files are missing. Build the app with tools/build-macos.sh."))
            NSApp.terminate(nil)
            return
        }
        settings = Settings(file: files.appendingPathComponent("LivelyProperties.json"))
        wallpapers = Wallpapers(files: files, settings: settings)
        makeIcon()
        if !CommandLine.arguments.contains("--quiet") { firstRun() }
    }

    /// Opening the app again (in Finder, for example) shows the settings.
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
        showSettings()
        return false
    }

    // MARK: - Menu bar

    private func makeIcon() {
        icon = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        icon.button?.image = NSImage(systemSymbolName: "fish", accessibilityDescription: "ProcessPond")
        icon.button?.toolTip = "ProcessPond"

        let menu = NSMenu()
        menu.delegate = self
        displays.submenu = NSMenu()
        status.isEnabled = false
        menu.autoenablesItems = false
        for item in [status, .separator(),
                     NSMenuItem(title: T("Ustawienia…", "Settings…"), action: #selector(showSettings), keyEquivalent: ","),
                     displays, pause, autostart, .separator(),
                     NSMenuItem(title: T("O programie ProcessPond", "About ProcessPond"), action: #selector(about), keyEquivalent: ""),
                     NSMenuItem(title: T("Zakończ", "Quit"), action: #selector(quit), keyEquivalent: "q")] {
            if item.action != nil { item.target = self }
            menu.addItem(item)
        }
        icon.menu = menu
    }

    func menuNeedsUpdate(_ menu: NSMenu) {
        status.title = wallpapers.status
        displays.isHidden = NSScreen.screens.count < 2
        displays.submenu?.items = Displays.choices.map { choice in
            let item = NSMenuItem(title: choice.name, action: #selector(chooseDisplays), keyEquivalent: "")
            item.target = self
            item.representedObject = choice.value
            item.state = choice.value == settings.displays.shown ? .on : .off
            return item
        }
        pause.title = wallpapers.pausedByUser ? T("Wznów", "Resume") : T("Wstrzymaj", "Pause")
        autostart.state = Autostart.isOn ? .on : .off
    }

    @objc private func chooseDisplays(_ item: NSMenuItem) {
        if let choice = item.representedObject as? Displays { settings.displays = choice }
    }
    @objc private func togglePause() { wallpapers.pausedByUser.toggle() }
    @objc private func toggleAutostart() { setAutostart(!Autostart.isOn) }
    @objc private func quit() { NSApp.terminate(nil) }

    @objc private func about() {
        NSApp.activate(ignoringOtherApps: true)
        NSApp.orderFrontStandardAboutPanel(nil)
    }

    @objc private func showSettings() {
        if settingsWindow == nil {
            let window = NSWindow(contentViewController: NSHostingController(rootView: SettingsView(settings: settings)))
            window.title = T("ProcessPond – ustawienia", "ProcessPond Settings")
            window.styleMask = [.titled, .closable, .miniaturizable, .resizable]
            window.isReleasedWhenClosed = false
            window.setContentSize(NSSize(width: 540, height: 720))
            window.center()
            settingsWindow = window
        }
        NSApp.activate(ignoringOtherApps: true)
        settingsWindow?.makeKeyAndOrderFront(nil)
    }

    // MARK: - Start at login

    /// Asks once; later the menu changes it.
    private func firstRun() {
        guard !settings.autostartAsked else { return }
        let alert = NSAlert()
        alert.messageText = T("Akwarium działa", "The aquarium is running")
        alert.informativeText = T("Jego ikona (rybka) jest na pasku menu. Uruchamiać je przy logowaniu?", "Its fish icon is in the menu bar. Start it when you log in?")
        alert.addButton(withTitle: T("Tak", "Yes"))
        alert.addButton(withTitle: T("Nie", "No"))
        NSApp.activate(ignoringOtherApps: true)
        let answer = alert.runModal()
        settings.autostartAsked = true
        if answer == .alertFirstButtonReturn { setAutostart(true) }
    }

    private func setAutostart(_ on: Bool) {
        do { try Autostart.set(on) } catch {
            say(T("Nie udało się zmienić uruchamiania przy logowaniu: ", "Could not change starting at login: ") + error.localizedDescription)
        }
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

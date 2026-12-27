import AppKit
import PondCore

// ProcessPond --print   writes one reading as JSON and exits (for developers)
// ProcessPond --quiet   skips the first-run question and does not bring the window to the front
// ProcessPond --lang de shows the texts in this language
if CommandLine.arguments.contains("--print") {
    let collector = Collector()
    _ = collector.read(apps: Collector.runningApps())
    Thread.sleep(forTimeInterval: 1)
    print(collector.read(apps: Collector.runningApps()).json())
    exit(0)
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.accessory) // an icon in the menu bar, none in the Dock
app.run()

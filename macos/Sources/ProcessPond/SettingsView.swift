import PondCore
import SwiftUI

struct SettingsView: View {
    @ObservedObject var settings: Settings
    let setAutostart: (Bool) -> Void
    @State private var licenses = false

    private static let address = "https://github.com/Pepe-PL/ProcessPond"

    // Not constant: the language can change while the window is open.
    private static var sections: [(title: String, ids: [String])] { [
        (T("Look"), ["theme", "christmas", "hats", "dayNight", "murkyWater"]),
        (T("Custom colours"), colors),
        (T("Seabed"), ["sign", "signLook", "signText"]),
        (T("Fish"), ["fishLabels", "labelCount", "labelAbove", "showTooltips", "showPlankton", "maxFish", "schoolBelow", "extraGames", "notGames"]),
        (T("Music"), ["music", "songFish"]),
        (T("Performance"), ["fps", "renderScale"]),
    ] }
    private static let colors = ["waterColor", "gameColor", "gameColor2", "appColor", "appColor2",
                                 "backgroundColor", "backgroundColor2", "systemColor", "systemColor2"]
    private static let noHint = ["theme", "songFish", "hats"] // this window shows it by itself, as in app/page/settings.js
    // Places in the lists of choices:
    private static let customTheme = 4.0    // "Custom colours" in "theme"
    private static let neverChristmas = 2.0 // "Never" in "christmas"
    private static let ownText = 4.0, noSign = 5.0 // "Own text" and "Off" in "sign"

    var body: some View {
        let sections = Self.sections
        Form {
            program
            ForEach(sections.filter { $0.ids != Self.colors || isCustom }, id: \.title) { section in
                Section(section.title) {
                    ForEach(section.ids.compactMap(property)) { described($0) }
                    if section.ids.contains("music") {
                        Text(T("macOS asks for permission to record the system sound. The app only measures how loud it is and keeps nothing. Song titles come from Music and Spotify. The cover comes only from Music, and macOS asks about that as well."))
                            .font(.callout).foregroundStyle(.secondary)
                    }
                }
            }
            let others = settings.properties.filter { p in !sections.contains { $0.ids.contains(p.id) } }
            if !others.isEmpty { // added to the wallpaper after this window was written
                Section(T("Other")) { ForEach(others) { described($0) } }
            }
            Section {
                Button(T("Reset aquarium settings")) { settings.reset() }
            } footer: {
                about
            }
        }
        .formStyle(.grouped)
        .frame(minWidth: 480, idealWidth: 540, minHeight: 400, idealHeight: 720)
    }

    private var program: some View {
        Section(T("Program")) {
            Picker(T("Show the aquarium"), selection: Binding(get: { settings.inWindow }, set: { settings.inWindow = $0 })) {
                Text(T("In a window")).tag(true)
                Text(T("As the wallpaper")).tag(false)
            }
            if NSScreen.screens.count > 1 { displays.disabled(settings.inWindow) }
            Toggle(T("Start at login"), isOn: Binding(get: { Autostart.isOn }, set: setAutostart))
            // The globe helps those who cannot read the rest.
            Picker("🌐 " + T("Language"), selection: Binding(get: { settings.language ?? "" }, set: { settings.language = $0.isEmpty ? nil : $0 })) {
                Text(T("Same as macOS")).tag("")
                ForEach(Language.all, id: \.code) { Text(verbatim: $0.name).tag($0.code) }
            }
        }
    }

    private var about: some View {
        VStack(alignment: .leading, spacing: 10) {
            let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
            Text(verbatim: "ProcessPond \(version)\n© 2026 Patryk Powirski. " + T("License: GPL-3.0, no warranty.")).multilineTextAlignment(.leading)
            HStack {
                // The app itself never connects to the internet: the user's own browser shows the newest version.
                Button(T("Check for a new version")) { open("/releases/latest") }
                Button("GitHub") { open("") }
                Button(T("Licenses")) { licenses.toggle() }
            }
            if licenses {
                Text(verbatim: Self.licenseTexts).font(.caption.monospaced()).textSelection(.enabled)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.top, 12)
    }

    private func open(_ page: String) { URL(string: Self.address + page).map { _ = NSWorkspace.shared.open($0) } }

    private static let licenseTexts: String = ["NOTICE.txt", "wallpaper/assets/kenney/License.txt", "LICENSE.txt"].compactMap { name in
        guard let file = Bundle.main.resourceURL?.appendingPathComponent(name) else { return nil }
        return (try? String(contentsOf: file, encoding: .utf8))?.trimmingCharacters(in: .whitespacesAndNewlines)
    }.joined(separator: "\n\n" + String(repeating: "=", count: 48) + "\n\n")

    private var displays: some View {
        VStack(alignment: .leading, spacing: 2) {
            Picker(T("Monitor"), selection: Binding(get: { settings.displays.shown }, set: { settings.displays = $0 })) {
                ForEach(Displays.choices, id: \.value) { Text($0.name).tag($0.value) }
            }
            if settings.displays == .joined {
                Text(T("Fish swim from one display to the next. Their order is set in System Settings, under Displays."))
                    .font(.callout).foregroundStyle(.secondary)
            }
        }
    }

    private func property(_ id: String) -> Property? { settings.properties.first { $0.id == id } }

    private func choice(_ id: String) -> Double? { property(id).map(number) }
    private var isCustom: Bool { choice("theme") == Self.customTheme }

    /// Options that have no effect right now.
    private func isIdle(_ id: String) -> Bool {
        switch id {
        case "hats": return choice("christmas") == Self.neverChristmas
        case "signLook": return choice("sign") == Self.noSign
        case "signText": return choice("sign") != Self.ownText
        case "labelCount", "labelAbove": return !settings.isOn("fishLabels")
        case "songFish": return !settings.isOn("music")
        default: return false
        }
    }

    @ViewBuilder private func described(_ p: Property) -> some View {
        if let hint = p.hint, !Self.noHint.contains(p.id) {
            VStack(alignment: .leading, spacing: 2) {
                row(p).disabled(isIdle(p.id))
                Text(hint).font(.callout).foregroundStyle(.secondary)
            }
        } else {
            row(p).disabled(isIdle(p.id))
        }
    }

    @ViewBuilder private func row(_ p: Property) -> some View {
        switch p.kind {
        case .slider(let low, let high, let step):
            let value = Binding(get: { number(p) }, set: { settings.set(p, to: .number(low + ((($0 - low) / step).rounded() * step))) })
            LabeledContent(p.title) {
                HStack {
                    Slider(value: value, in: low...high).frame(width: 150)
                    Text(number(p), format: .number).monospacedDigit().frame(width: 34, alignment: .trailing)
                }
            }
        case .dropdown(let items):
            Picker(p.title, selection: Binding(get: { Int(number(p)) }, set: { settings.set(p, to: .number(Double($0))) })) {
                ForEach(items.indices, id: \.self) { Text(items[$0]).tag($0) }
            }
        case .checkbox:
            Toggle(p.title, isOn: Binding(get: { settings.value(of: p) == .flag(true) }, set: { settings.set(p, to: .flag($0)) }))
        case .textbox:
            VStack(alignment: .leading) {
                Text(p.title)
                TextField(p.title, text: Binding(get: { text(p) }, set: { settings.set(p, to: .text($0)) })).labelsHidden().textFieldStyle(.roundedBorder)
            }
        case .color:
            ColorPicker(p.title, selection: Binding(get: { Color(hex: text(p)) }, set: { settings.set(p, to: .text($0.hex)) }), supportsOpacity: false)
        }
    }

    private func number(_ p: Property) -> Double { if case .number(let v) = settings.value(of: p) { return v } else { return 0 } }
    private func text(_ p: Property) -> String { if case .text(let v) = settings.value(of: p) { return v } else { return "" } }
}

private extension Color {
    init(hex: String) {
        let n = Int(hex.dropFirst(), radix: 16) ?? 0
        self.init(.sRGB, red: Double(n >> 16 & 255) / 255, green: Double(n >> 8 & 255) / 255, blue: Double(n & 255) / 255)
    }

    var hex: String {
        guard let c = NSColor(self).usingColorSpace(.sRGB) else { return "#000000" }
        let part = { (v: CGFloat) in Int((max(0, min(1, v)) * 255).rounded()) }
        return String(format: "#%02x%02x%02x", part(c.redComponent), part(c.greenComponent), part(c.blueComponent))
    }
}

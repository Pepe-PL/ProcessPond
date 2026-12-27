import PondCore
import SwiftUI

struct SettingsView: View {
    @ObservedObject var settings: Settings

    private static let sections: [(title: String, ids: [String])] = [
        (T("Obraz", "Picture"), ["theme", "christmas", "hats", "dayNight", "murkyWater", "fps", "renderScale"]),
        (T("Tablica na dnie", "Sign on the seabed"), ["sign", "signLook", "signText"]),
        (T("Ryby", "Fish"), ["fishLabels", "labelCount", "labelAbove", "maxFish", "schoolBelow", "showTooltips", "showPlankton"]),
        (T("Gry", "Games"), ["extraGames", "notGames"]),
        (T("Muzyka", "Music"), ["music", "songFish"]),
        (T("Własne kolory", "Custom colours"), colors),
    ]
    private static let colors = ["waterColor", "gameColor", "gameColor2", "appColor", "appColor2",
                                 "backgroundColor", "backgroundColor2", "systemColor", "systemColor2"]
    private static let customTheme = 4.0 // the last item of "theme"
    private static let ownText = 4.0     // "Own text" in "sign"

    var body: some View {
        Form {
            ForEach(Self.sections, id: \.title) { section in
                Section(section.title) {
                    ForEach(section.ids.compactMap(property)) { described($0) }
                    if section.ids.contains("fps") {
                        if NSScreen.screens.count > 1 { displays }
                    }
                    if section.ids.contains("music") {
                        Text(T("macOS zapyta o zgodę na nagrywanie dźwięku systemu. Aplikacja mierzy tylko głośność i niczego nie zapisuje. Tytuły utworów podają Muzyka i Spotify.",
                               "macOS asks for permission to record the system sound. The app only measures how loud it is and keeps nothing. Song titles come from Music and Spotify."))
                            .font(.callout).foregroundStyle(.secondary)
                    }
                }
            }
            let others = settings.properties.filter { p in !Self.sections.contains { $0.ids.contains(p.id) } }
            if !others.isEmpty { // added to the wallpaper after this window was written
                Section(T("Inne", "Other")) { ForEach(others) { described($0) } }
            }
            Button(T("Przywróć ustawienia domyślne", "Restore defaults")) { settings.reset() }
        }
        .formStyle(.grouped)
        .frame(minWidth: 480, idealWidth: 540, minHeight: 400, idealHeight: 720)
    }

    private var displays: some View {
        VStack(alignment: .leading, spacing: 2) {
            Picker(T("Ekrany", "Displays"), selection: Binding(get: { settings.displays.shown }, set: { settings.displays = $0 })) {
                ForEach(Displays.choices, id: \.value) { Text($0.name).tag($0.value) }
            }
            if settings.displays == .joined {
                Text(T("Ryby przepływają z ekranu na ekran. Kolejność ekranów jest w Ustawieniach systemowych, w sekcji Ekrany.",
                       "Fish swim from one display to the next. Their order is set in System Settings, under Displays."))
                    .font(.callout).foregroundStyle(.secondary)
            }
        }
    }

    private func property(_ id: String) -> Property? { settings.properties.first { $0.id == id } }

    private var isCustom: Bool { property("theme").map { settings.value(of: $0) == .number(Self.customTheme) } ?? true }

    @ViewBuilder private func described(_ p: Property) -> some View {
        if let hint = p.hint {
            VStack(alignment: .leading, spacing: 2) {
                row(p)
                Text(hint).font(.callout).foregroundStyle(.secondary)
            }
        } else {
            row(p)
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
            .disabled(p.id == "signText" && property("sign").map { settings.value(of: $0) != .number(Self.ownText) } ?? false)
        case .color:
            ColorPicker(p.title, selection: Binding(get: { Color(hex: text(p)) }, set: { settings.set(p, to: .text($0.hex)) }), supportsOpacity: false)
                .disabled(Self.colors.contains(p.id) && !isCustom)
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

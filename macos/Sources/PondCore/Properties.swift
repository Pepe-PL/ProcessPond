import Foundation

/// One setting of the wallpaper, as described in wallpaper/LivelyProperties.json.
/// On Windows Lively builds its "Customise" panel from that file, here our settings window does,
/// so a setting added there appears in both. Its texts are English; the translations are in wallpaper/lang.
public struct Property: Identifiable {
    public enum Kind: Equatable {
        case slider(min: Double, max: Double, step: Double)
        case dropdown(items: [String])
        case checkbox
        case textbox
        case color
    }
    public enum Value: Equatable {
        case number(Double), flag(Bool), text(String)

        /// For UserDefaults and JavaScript.
        public var raw: Any {
            switch self {
            case .number(let v): return v
            case .flag(let v): return v
            case .text(let v): return v
            }
        }
    }

    public let id: String
    public let title: String
    public let hint: String?
    public let kind: Kind
    public let initial: Value

    /// A value read back from UserDefaults; nil when it does not fit this setting.
    public func value(from raw: Any?) -> Value? {
        switch kind {
        case .slider(let low, let high, _):
            guard let v = (raw as? NSNumber)?.doubleValue else { return nil }
            return .number(Swift.min(high, Swift.max(low, v)))
        case .dropdown(let items):
            guard let v = (raw as? NSNumber)?.intValue, items.indices.contains(v) else { return nil }
            return .number(Double(v))
        case .checkbox: return (raw as? NSNumber).map { .flag($0.boolValue) }
        case .textbox: return (raw as? String).map { .text($0) }
        case .color: return (raw as? String).flatMap { Self.isColor($0) ? .text($0) : nil }
        }
    }

    static func isColor(_ s: String) -> Bool { s.range(of: "^#[0-9a-fA-F]{6}$", options: .regularExpression) != nil }

    public static func load(_ data: Data, texts: [String: String] = [:]) -> [Property] {
        guard let all = (try? JSONSerialization.jsonObject(with: data)) as? [String: [String: Any]] else { return [] }
        return all.compactMap { name, p in
            let kind: Kind
            let number = { (key: String) in (p[key] as? NSNumber)?.doubleValue }
            switch p["type"] as? String {
            case "slider": kind = .slider(min: number("min") ?? 0, max: number("max") ?? 100, step: number("step") ?? 1)
            case "dropdown": kind = .dropdown(items: (p["items"] as? [String] ?? []).map { texts[$0] ?? $0 })
            case "checkbox": kind = .checkbox
            case "textbox": kind = .textbox
            case "color": kind = .color
            default: return nil
            }
            let (title, hint) = labels(p["text"] as? String ?? name, texts)
            let blank = Property(id: name, title: title, hint: hint, kind: kind, initial: .flag(false))
            guard let initial = blank.value(from: p["value"]) else { return nil }
            return Property(id: name, title: title, hint: hint, kind: kind, initial: initial)
        }.sorted { $0.id < $1.id }
    }

    /// "Max fish (up to 150)" is a title and a hint, "Games: colour from" a group and one of its colours.
    /// Each part is translated on its own, as in app/page/settings.js.
    static func labels(_ text: String, _ texts: [String: String]) -> (title: String, hint: String?) {
        let t = { (s: String) in texts[s] ?? s }
        let capital = { (s: String) in s.prefix(1).uppercased() + s.dropFirst() }
        let parts = text.components(separatedBy: ": colour ")
        if parts.count == 2 { return (t(parts[0]) + ": " + t("Colour " + parts[1]).lowercased(), nil) }
        guard text.hasSuffix(")"), let open = text.range(of: " (") else { return (t(text), nil) }
        return (t(String(text[..<open.lowerBound])), t(capital(String(text[open.upperBound...].dropLast()))))
    }

    /// The name of a language, from the first line of its file: "// Deutsch (German). How to..." -> "Deutsch".
    /// English has no other name in brackets.
    public static func languageName(_ file: String) -> String? {
        guard let line = file.split(whereSeparator: \.isNewline).first, line.hasPrefix("//") else { return nil }
        let name = line.dropFirst(2).prefix { $0 != "(" && $0 != "." }.trimmingCharacters(in: .whitespaces)
        return name.isEmpty ? nil : name
    }

    /// Reads a file from wallpaper/lang: ProcessPond.language({ "English": "translation", ... });
    /// Texts with several plural forms are left out; only the page uses them.
    public static func texts(_ file: String) -> [String: String] {
        let lines = file.split(separator: "\n").filter { !$0.trimmingCharacters(in: .whitespaces).hasPrefix("//") }.joined(separator: "\n")
        guard let from = lines.firstIndex(of: "{"), let to = lines.lastIndex(of: "}"),
              let all = (try? JSONSerialization.jsonObject(with: Data(lines[from...to].utf8))) as? [String: Any] else { return [:] }
        return all.compactMapValues { $0 as? String }
    }
}

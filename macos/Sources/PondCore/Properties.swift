import Foundation

/// One setting of the wallpaper, as described in wallpaper/LivelyProperties.json.
/// On Windows Lively builds its "Customise" panel from that file, here our settings window does,
/// so a setting added there appears in both.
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

    public static func load(_ data: Data, polish: Bool) -> [Property] {
        guard let all = (try? JSONSerialization.jsonObject(with: data)) as? [String: [String: Any]] else { return [] }
        return all.compactMap { name, p in
            let kind: Kind
            let number = { (key: String) in (p[key] as? NSNumber)?.doubleValue }
            switch p["type"] as? String {
            case "slider": kind = .slider(min: number("min") ?? 0, max: number("max") ?? 100, step: number("step") ?? 1)
            case "dropdown": kind = .dropdown(items: (p["items"] as? [String] ?? []).map { inLanguage($0, polish: polish) })
            case "checkbox": kind = .checkbox
            case "textbox": kind = .textbox
            case "color": kind = .color
            default: return nil
            }
            let blank = Property(id: name, title: inLanguage(p["text"] as? String ?? name, polish: polish), kind: kind, initial: .flag(false))
            guard let initial = blank.value(from: p["value"]) else { return nil }
            return Property(id: name, title: blank.title, kind: kind, initial: initial)
        }.sorted { $0.id < $1.id }
    }

    /// The file has both languages in one text: "Kolor wody / Water colour".
    static func inLanguage(_ text: String, polish: Bool) -> String {
        let parts = text.components(separatedBy: " / ")
        return parts.count == 2 ? parts[polish ? 0 : 1] : text
    }
}

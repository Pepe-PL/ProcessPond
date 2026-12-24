import Foundation
import PondCore

/// The user's settings. What there is to set comes from wallpaper/LivelyProperties.json.
final class Settings: ObservableObject {
    /// Not on a Mac: there is no Lively to take the processor load from.
    private static let notHere: Set<String> = ["useLivelyCpu"]

    let properties: [Property]
    var onChange: ((String, Property.Value) -> Void)?
    var onScreensChange: (() -> Void)?
    private let store = UserDefaults.standard

    init(file: URL) {
        let data = (try? Data(contentsOf: file)) ?? Data()
        let language = file.deletingLastPathComponent().appendingPathComponent("lang/\(isPolish ? "pl" : "en").js")
        let texts = Property.texts((try? String(contentsOf: language, encoding: .utf8)) ?? "")
        properties = Property.load(data, texts: texts).filter { !Self.notHere.contains($0.id) }
    }

    private func key(_ property: Property) -> String { "wallpaper." + property.id }

    func value(of property: Property) -> Property.Value {
        property.value(from: store.object(forKey: key(property))) ?? property.initial
    }

    func set(_ property: Property, to value: Property.Value) {
        guard value != self.value(of: property) else { return }
        objectWillChange.send()
        store.set(value.raw, forKey: key(property))
        onChange?(property.id, value)
    }

    func reset() {
        objectWillChange.send()
        for property in properties {
            store.removeObject(forKey: key(property))
            onChange?(property.id, property.initial)
        }
    }

    var displays: Displays {
        get {
            if let saved = store.string(forKey: "displays").flatMap(Displays.init) { return saved }
            return store.object(forKey: "allScreens") as? Bool == false ? .main : .each // the older switch
        }
        set {
            guard newValue != displays else { return }
            objectWillChange.send()
            store.set(newValue.saved, forKey: "displays")
            onScreensChange?()
        }
    }

    /// A display was added, removed or moved: the names to choose from are different.
    func screensChanged() { objectWillChange.send() }

    var autostartAsked: Bool {
        get { store.bool(forKey: "autostartAsked") }
        set { store.set(newValue, forKey: "autostartAsked") }
    }
}

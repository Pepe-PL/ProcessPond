import Foundation
import PondCore

/// The user's settings. What there is to set comes from wallpaper/LivelyProperties.json.
final class Settings: ObservableObject {
    /// Not on a Mac: there is no Lively to take the processor load from.
    private static let notHere: Set<String> = ["useLivelyCpu"]

    private(set) var properties: [Property] = []
    private let file: URL
    var onChange: ((String, Property.Value) -> Void)?
    var onScreensChange: (() -> Void)?
    var onModeChange: (() -> Void)?
    var onLanguageChange: (() -> Void)?
    private let store = UserDefaults.standard

    init(file: URL) {
        self.file = file
        load()
    }

    private func load() {
        Language.use(language)
        let data = (try? Data(contentsOf: file)) ?? Data()
        properties = Property.load(data, texts: Language.translations).filter { !Self.notHere.contains($0.id) }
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

    /// For the options that are on or off.
    func isOn(_ id: String) -> Bool { properties.first { $0.id == id }.map { value(of: $0) == .flag(true) } ?? false }
    func turn(_ id: String, _ on: Bool) { if let property = properties.first(where: { $0.id == id }) { set(property, to: .flag(on)) } }

    func reset() {
        objectWillChange.send()
        for property in properties {
            store.removeObject(forKey: key(property))
            onChange?(property.id, property.initial)
        }
    }

    /// In a normal window instead of on the desktop.
    var inWindow: Bool {
        get { store.bool(forKey: "inWindow") }
        set {
            guard newValue != inWindow else { return }
            objectWillChange.send()
            store.set(newValue, forKey: "inWindow")
            onModeChange?()
        }
    }

    /// Code of the chosen language, nil = the language of macOS.
    var language: String? {
        get { store.string(forKey: "language") }
        set {
            guard newValue != language else { return }
            objectWillChange.send()
            store.set(newValue, forKey: "language")
            load()
            onLanguageChange?()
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

    /// Start at login was changed; macOS keeps that itself.
    func autostartChanged() { objectWillChange.send() }

    /// The user has been told where the menu is when there is no window.
    var told: Bool {
        get { store.bool(forKey: "told") }
        set { store.set(newValue, forKey: "told") }
    }

    var autostartAsked: Bool {
        get { store.bool(forKey: "autostartAsked") }
        set { store.set(newValue, forKey: "autostartAsked") }
    }
}

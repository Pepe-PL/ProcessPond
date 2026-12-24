import AppKit

/// Where the aquarium is shown. Displays are counted from left to right, so the choice still
/// makes sense after a monitor is replaced.
enum Displays: Hashable {
    case each, joined, one(Int)

    init?(_ saved: String) {
        switch saved {
        case "each": self = .each
        case "joined": self = .joined
        default:
            guard let n = Int(saved), n >= 0 else { return nil }
            self = .one(n)
        }
    }

    var saved: String {
        switch self {
        case .each: return "each"
        case .joined: return "joined"
        case .one(let n): return String(n)
        }
    }

    static var screens: [NSScreen] { NSScreen.screens.sorted { ($0.frame.minX, -$0.frame.minY) < ($1.frame.minX, -$1.frame.minY) } }

    /// The display with the menu bar.
    static var main: Displays { .one(screens.firstIndex { $0.id == NSScreen.screens.first?.id } ?? 0) }

    /// One aquarium for every group of screens.
    var groups: [[NSScreen]] {
        let screens = Self.screens
        switch self {
        case .each: return screens.map { [$0] }
        case .joined: return screens.isEmpty ? [] : [screens]
        case .one(let n): return screens.isEmpty ? [] : [[screens[min(n, screens.count - 1)]]]
        }
    }

    /// Everything there is to choose from now.
    static var choices: [(value: Displays, name: String)] {
        let screens = self.screens
        let row = zip(screens, screens.dropFirst()).allSatisfy { $0.frame.maxX <= $1.frame.minX + 1 }
        let sides: [String]
        switch screens.count {
        case 2 where row: sides = [T("Lewy ekran", "Left display"), T("Prawy ekran", "Right display")]
        case 3 where row: sides = [T("Lewy ekran", "Left display"), T("Środkowy ekran", "Middle display"), T("Prawy ekran", "Right display")]
        default: sides = screens.enumerated().map { T("Ekran", "Display") + " \($0 + 1) (\($1.localizedName))" }
        }
        return sides.enumerated().map { (.one($0), $1) } + [
            (.joined, screens.count == 2 ? T("Oba ekrany połączone", "Both displays joined") : T("Wszystkie ekrany połączone", "All displays joined")),
            (.each, T("Osobne akwarium na każdym", "A separate aquarium on each")),
        ]
    }

    /// The choice as the menu should show it: the third display may be gone.
    var shown: Displays {
        if case .one(let n) = self { return .one(min(n, max(0, NSScreen.screens.count - 1))) }
        return self
    }
}

extension NSScreen {
    var id: CGDirectDisplayID { (deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber)?.uint32Value ?? 0 }
}

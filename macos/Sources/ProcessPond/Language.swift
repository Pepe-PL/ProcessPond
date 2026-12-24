import Foundation

/// Follows System Settings > General > Language & Region, also when set for this app alone.
let isPolish = Bundle.main.preferredLocalizations.first?.hasPrefix("pl") == true

func T(_ pl: String, _ en: String) -> String { isPolish ? pl : en }

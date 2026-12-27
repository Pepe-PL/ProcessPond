import Foundation
import PondCore

/// Texts in the language of macOS (System Settings > General > Language & Region, also when set for this
/// app alone), or in the one chosen in the settings. Each language is one file in wallpaper/lang, which
/// the page reads as well; a text that is missing there is shown in English.
enum Language {
    /// What the page is asked for, such as "pl-PL".
    private(set) static var code = "en"
    private static var texts: [String: String] = [:]
    private static let folder = Bundle.main.resourceURL?.appendingPathComponent("wallpaper/lang")

    /// `--lang de` shows the texts in this language, whatever the settings say.
    static let forced: String? = {
        let words = CommandLine.arguments
        return words.firstIndex(of: "--lang").flatMap { $0 + 1 < words.count ? words[$0 + 1] : nil }
    }()

    /// Codes and names of all languages, by name. The name stands in the first line of a file: // Deutsch (German).
    static let all: [(code: String, name: String)] = {
        let files = folder.flatMap { try? FileManager.default.contentsOfDirectory(at: $0, includingPropertiesForKeys: nil) } ?? []
        return files.filter { $0.pathExtension == "js" }.map { file in
            let code = file.deletingPathExtension().lastPathComponent
            return (code, Property.languageName((try? String(contentsOf: file, encoding: .utf8)) ?? "") ?? code)
        }.sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
    }()

    /// Switches to a language such as "de"; nil is the language of macOS.
    static func use(_ chosen: String?) {
        let known = Set(all.map(\.code))
        let wanted = [forced ?? chosen].compactMap { $0 } + Locale.preferredLanguages + ["en"]
        code = wanted.first { !parts(of: $0).filter(known.contains).isEmpty } ?? "en"
        texts = [:]
        for part in parts(of: code) where part != "en" {
            guard let file = folder?.appendingPathComponent(part + ".js"), let text = try? String(contentsOf: file, encoding: .utf8) else { continue }
            texts.merge(Property.texts(text)) { $1 }
        }
    }

    /// "pt-BR" -> "pt", which has all the texts, and "pt-br", which may change some of them.
    private static func parts(of code: String) -> [String] {
        let words = code.lowercased().split(separator: "-")
        return words.indices.map { words[...$0].joined(separator: "-") }
    }

    static func text(_ english: String) -> String { texts[english] ?? english }
    static var translations: [String: String] { texts }
}

/// The text in the chosen language. A value replaces the word in braces: T("Error: {error}", message).
func T(_ english: String, _ value: Any? = nil) -> String {
    let text = Language.text(english)
    guard let value, let from = text.firstIndex(of: "{"), let to = text[from...].firstIndex(of: "}") else { return text }
    return text.replacingCharacters(in: from...to, with: "\(value)")
}

/// The same with several words: T("{a} and {b}", ["a": 1, "b": 2]).
func T(_ english: String, _ values: [String: Any]) -> String {
    values.reduce(Language.text(english)) { $0.replacingOccurrences(of: "{\($1.key)}", with: "\($1.value)") }
}

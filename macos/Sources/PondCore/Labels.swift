import Foundation

/// The name people know a program by, from the information inside its .app.
/// Window titles are never read: they can contain the names of documents or web pages.
public enum Labels {
    private static let maxLength = 60
    private static let lock = NSLock()
    private static var known: [String: String?] = [:]

    public static func forBundle(_ path: String) -> String? {
        lock.lock()
        defer { lock.unlock() }
        if let label = known[path] { return label }
        let info = Bundle(path: path)
        let label = clean(info?.object(forInfoDictionaryKey: "CFBundleDisplayName") as? String)
            ?? clean(info?.object(forInfoDictionaryKey: "CFBundleName") as? String)
        known[path] = .some(label)
        return label
    }

    /// nil when there is nothing worth showing.
    static func clean(_ text: String?) -> String? {
        guard let text = text?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty else { return nil }
        return text.count > maxLength ? text.prefix(maxLength - 1).trimmingCharacters(in: .whitespaces) + "…" : text
    }
}

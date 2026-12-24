import Foundation

/// What a program's place on the disk says about it.
public enum Paths {
    private static let dataVolume = "/System/Volumes/Data/"
    private static let systemFolders = ["/System/", "/usr/", "/bin/", "/sbin/", "/Library/Apple/", "/private/preboot/", "/private/var/db/"]

    /// The disk with the user's files is also visible under /System/Volumes/Data; that is not a system folder.
    public static func normalized(_ path: String) -> String {
        path.hasPrefix(dataVolume) ? "/" + path.dropFirst(dataVolume.count) : path
    }

    /// Part of macOS itself. No path at all means the kernel.
    public static func isSystem(_ path: String) -> Bool {
        if path.isEmpty { return true }
        return systemFolders.contains { path.hasPrefix($0) } && !path.hasPrefix("/usr/local/")
    }

    /// The simulated iPhone runs a hundred programs of its own.
    public static func isSimulated(_ path: String) -> Bool { path.contains("/CoreSimulator/") }

    /// The .app folders around a program, outermost first: a browser keeps its helpers' apps inside its own.
    public static func bundles(around path: String) -> [String] {
        var out: [String] = []
        var from = path.startIndex
        while let hit = path.range(of: ".app/", options: .caseInsensitive, range: from..<path.endIndex) {
            out.append(String(path[..<path.index(before: hit.upperBound)]))
            from = hit.upperBound
        }
        return out
    }

    /// "/Applications/Google Chrome.app" -> "Google Chrome"
    public static func title(ofBundle path: String) -> String {
        ((path as NSString).lastPathComponent as NSString).deletingPathExtension
    }
}

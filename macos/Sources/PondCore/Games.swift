import Foundation

/// Is this program a game? Any one of these is enough:
///   1. it says so itself: its App Store category, or support for Game Mode,
///   2. it lives in a game shop's folder (Steam, Epic, GOG...) or in one named Games or Gry,
///   3. files of a game engine or of a game shop are inside it.
/// Whatever this misses, the user corrects in the settings (see wallpaper/js/main.js).
/// Read-only: it looks into each program once.
public enum Games {
    private static let shopFolder = pattern(#"/(steamapps/common|Epic Games|GOG Games|GOG Galaxy/Games|Riot Games|EA Games|minecraft/runtime|Games|Gry)/"#)
    // Launchers, tools and game editors that would match the rules but are not games.
    private static let notAGame = pattern(
        #"/(Steam|Epic Games Launcher|GOG Galaxy|Battle\.net|EA app|Riot Client|itch|Heroic|CrossOver|Whisky|Unity|Unity Hub|Godot|Blender|SteamVR|RobloxStudio|OpenEmu)\.app"#
        + #"|/Unity/Hub/|/Steamworks Shared/|^/System/Applications/Games\.app|(launcher|crash ?reporter|installer|uninstall)[^/]*$"#)

    private static let engineFiles: Set<String> = [
        "unityplayer.dylib", "gameassembly.dylib",                    // Unity
        "game.ios", "game.osx",                                       // GameMaker
        "libmonogame.dylib", "fna.dll", "monogame.framework.dll",     // MonoGame, FNA
        "love.framework", "renpy",                                    // LÖVE, Ren'Py
        "ue4", "ue",                                                  // Unreal
        "libfmod.dylib", "libfmodstudio.dylib", "libfmodex.dylib",    // sound made for games
        "libsteam_api.dylib", "libgalaxy.dylib", "libgalaxy64.dylib", // Steam and GOG
        ".egstore",                                                   // Epic
    ]
    private static let engineNames = pattern(#"\.pck$|^goggame-\d+\."#) // Godot, GOG
    private static let looksInside = ["", "MacOS", "Frameworks", "Resources", "Resources/Data", "Resources/autorun", "PlugIns"]

    private static let lock = NSLock()
    private static var known: [String: Bool] = [:]

    /// `path`: the .app folder, or the program itself when it is not in one.
    public static func isGame(_ path: String) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        if let answer = known[path] { return answer }
        let answer = check(path)
        known[path] = answer
        return answer
    }

    static func check(_ path: String) -> Bool {
        if path.isEmpty || matches(notAGame, path) { return false }
        // Parts of macOS are never games, whatever they contain. Chess is the one exception.
        if Paths.isSystem(path) { return path == "/System/Applications/Chess.app" }
        if matches(shopFolder, path) { return true }
        guard path.lowercased().hasSuffix(".app") else { return false }

        let contents = path + "/Contents"
        if let info = NSDictionary(contentsOfFile: contents + "/Info.plist") {
            if (info["LSApplicationCategoryType"] as? String)?.lowercased().hasSuffix("games") == true { return true }
            if info["LSSupportsGameMode"] as? Bool == true || info["GCSupportsGameMode"] as? Bool == true { return true }
        }
        for folder in looksInside {
            let names = (try? FileManager.default.contentsOfDirectory(atPath: contents + "/" + folder)) ?? []
            if names.contains(where: { engineFiles.contains($0.lowercased()) || matches(engineNames, $0) }) { return true }
        }
        return false
    }

    private static func pattern(_ text: String) -> NSRegularExpression {
        try! NSRegularExpression(pattern: text, options: .caseInsensitive)
    }
    private static func matches(_ rx: NSRegularExpression, _ text: String) -> Bool {
        rx.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)) != nil
    }
}

import XCTest
@testable import PondCore

final class GamesTests: XCTestCase {
    private var folder: URL!

    override func setUpWithError() throws {
        folder = FileManager.default.temporaryDirectory.appendingPathComponent("pond-" + UUID().uuidString)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    }
    override func tearDownWithError() throws { try FileManager.default.removeItem(at: folder) }

    private func app(_ name: String, info: [String: Any] = [:], files: [String] = []) throws -> String {
        let contents = folder.appendingPathComponent(name + ".app/Contents")
        try FileManager.default.createDirectory(at: contents, withIntermediateDirectories: true)
        try (info as NSDictionary).write(to: contents.appendingPathComponent("Info.plist"))
        for file in files {
            let url = contents.appendingPathComponent(file)
            try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            try Data().write(to: url)
        }
        return folder.appendingPathComponent(name + ".app").path
    }

    func testWhatAProgramSaysAboutItself() throws {
        XCTAssertTrue(Games.check(try app("A", info: ["LSApplicationCategoryType": "public.app-category.games"])))
        XCTAssertTrue(Games.check(try app("B", info: ["LSApplicationCategoryType": "public.app-category.puzzle-games"])))
        XCTAssertTrue(Games.check(try app("C", info: ["LSSupportsGameMode": true])))
        XCTAssertFalse(Games.check(try app("D", info: ["LSApplicationCategoryType": "public.app-category.utilities"])))
        XCTAssertFalse(Games.check(try app("E")))
    }

    func testEngineFiles() throws {
        XCTAssertTrue(Games.check(try app("Unity Game", files: ["Frameworks/UnityPlayer.dylib"])))
        XCTAssertTrue(Games.check(try app("Godot Game", files: ["Resources/Thing.pck"])))
        XCTAssertTrue(Games.check(try app("Steam Game", files: ["MacOS/libsteam_api.dylib"])))
        XCTAssertTrue(Games.check(try app("GOG Game", files: ["Resources/goggame-123.info"])))
        XCTAssertFalse(Games.check(try app("Editor", files: ["Frameworks/Sparkle.framework", "Resources/icon.icns"])))
    }

    func testFolders() {
        XCTAssertTrue(Games.check("/Users/x/Library/Application Support/Steam/steamapps/common/Hades/Hades.app"))
        XCTAssertTrue(Games.check("/Users/x/Gry/Coś.app"))
        XCTAssertTrue(Games.check("/Users/x/Library/Application Support/minecraft/runtime/java/bin/java"))
        XCTAssertFalse(Games.check("/usr/bin/java"))
        XCTAssertFalse(Games.check("/Applications/Safari.app"))
    }

    func testPartsOfMacOSAreNotGames() {
        XCTAssertFalse(Games.check("/System/Library/CoreServices/Finder.app"))
        XCTAssertFalse(Games.check("/System/Library/CoreServices/Games/Finder.app"))
        XCTAssertTrue(Games.check("/System/Applications/Chess.app"))
    }

    func testShopsAndToolsAreNotGames() throws {
        XCTAssertFalse(Games.check(try app("Steam", info: ["LSApplicationCategoryType": "public.app-category.games"])))
        XCTAssertFalse(Games.check(try app("Epic Games Launcher", info: ["LSApplicationCategoryType": "public.app-category.games"])))
        XCTAssertFalse(Games.check("/Applications/Unity/Hub/Editor/6000.1/Unity.app"))
        XCTAssertFalse(Games.check("/System/Applications/Games.app"))
    }
}

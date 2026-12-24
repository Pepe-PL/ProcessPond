import XCTest
@testable import PondCore

final class ClassifierTests: XCTestCase {
    private func make(games: [String] = []) -> Classifier {
        Classifier(isGame: { path in games.contains { path.contains($0) } }, labelOf: { _ in nil })
    }
    private let mb: Int64 = 1_048_576

    func testOneProgramIsOneFish() throws {
        let chrome = "/Applications/Google Chrome.app/Contents/"
        let list = [
            Proc(pid: 10, name: "Google Chrome", path: chrome + "MacOS/Google Chrome", bytes: 100 * mb, cpu: 0.01),
            Proc(pid: 11, name: "Google Chrome Helper", path: chrome + "Frameworks/X.framework/Helpers/Google Chrome Helper.app/Contents/MacOS/Google Chrome Helper", bytes: 900 * mb, cpu: 0.02),
        ]
        let out = make().snapshot(list, apps: [10: RunningApp(name: "Google Chrome", regular: true)]).processes
        XCTAssertEqual(out.count, 1)
        let fish = try XCTUnwrap(out.first)
        XCTAssertEqual(fish.kind, "app")
        XCTAssertEqual(fish.pid, 10) // the one in the Dock, not the biggest
        XCTAssertEqual(fish.name, "Google Chrome")
        XCTAssertEqual(fish.ramMB, 1000)
        XCTAssertEqual(fish.cpu ?? 0, 0.03, accuracy: 1e-9)
        XCTAssertEqual(fish.count, 2)
    }

    func testKinds() {
        let list = [
            Proc(pid: 0, name: "kernel_task", path: ""),
            Proc(pid: 1, name: "launchd", path: "/sbin/launchd"),
            Proc(pid: 2, name: "Finder", path: "/System/Library/CoreServices/Finder.app/Contents/MacOS/Finder"),
            Proc(pid: 3, name: "node", path: "/opt/homebrew/bin/node"),
            Proc(pid: 4, name: "Tool", path: "/Applications/Tool.app/Contents/MacOS/Tool"),
            Proc(pid: 5, name: "Hades", path: "/Applications/Hades.app/Contents/MacOS/Hades"),
            Proc(pid: 6, name: "server", path: "/usr/local/bin/server"),
        ]
        let apps: [pid_t: RunningApp] = [2: .init(name: "Finder", regular: true), 4: .init(name: "Tool", regular: false), 5: .init(name: "Hades", regular: true)]
        let out = make(games: ["Hades"]).snapshot(list, apps: apps).processes
        XCTAssertEqual(out.map(\.kind), ["system", "system", "app", "background", "background", "game", "background"])
    }

    func testSystemProcessesStaySeparate() {
        let list = (1...3).map { Proc(pid: $0, name: "mdworker", path: "/System/Library/mdworker") }
        let out = make().snapshot(list, apps: [:]).processes
        XCTAssertEqual(out.count, 3)
        XCTAssertTrue(out.allSatisfy { $0.id == nil && $0.kind == "system" })
    }

    func testWebPagesBelongToTheirBrowser() {
        let web = "/System/Library/Frameworks/WebKit.framework/Versions/A/XPCServices/com.apple.WebKit.WebContent.xpc/Contents/MacOS/com.apple.WebKit.WebContent"
        let list = [
            Proc(pid: 10, name: "Safari", path: "/System/Volumes/Preboot/Cryptexes/App/System/Applications/Safari.app/Contents/MacOS/Safari", bytes: 100 * mb),
            Proc(pid: 11, name: "com.apple.WebKit.WebContent", path: web, bytes: 300 * mb, responsible: 10),
            Proc(pid: 12, name: "com.apple.WebKit.WebContent", path: web, bytes: 50 * mb, responsible: 99), // its owner is gone
            Proc(pid: 13, name: "com.apple.WebKit.WebContent", path: web, bytes: 50 * mb, responsible: 14),
            Proc(pid: 14, name: "agent", path: "/usr/libexec/agent"),
        ]
        let out = make().snapshot(list, apps: [10: RunningApp(name: "Safari", regular: true)]).processes
        XCTAssertEqual(out.filter { $0.kind == "app" }.map(\.ramMB), [400])
        XCTAssertEqual(out.filter { $0.kind == "system" }.count, 3)
    }

    func testEachWebAppIsItsOwnFish() {
        let file = "/System/Volumes/Preboot/Cryptexes/App/System/Library/CoreServices/Web App.app/Contents/MacOS/Web App"
        let web = "/System/Library/WebKit.framework/XPCServices/com.apple.WebKit.WebContent.xpc/Contents/MacOS/com.apple.WebKit.WebContent"
        let list = [Proc(pid: 1, name: "Web App", path: file, bytes: 10 * mb), Proc(pid: 2, name: "Web App", path: file, bytes: 20 * mb),
                    Proc(pid: 3, name: "com.apple.WebKit.WebContent", path: web, bytes: 100 * mb, responsible: 2)]
        let out = make().snapshot(list, apps: [1: .init(name: "Mail", regular: true, bundle: "/Users/x/Applications/Mail.app"),
                                               2: .init(name: "Maps", regular: true, bundle: "/Users/x/Applications/Maps.app")]).processes
        XCTAssertEqual(out.map(\.name), ["Mail", "Maps"])
        XCTAssertEqual(out.map(\.ramMB), [10, 120])
    }

    func testAppInsideAnotherAppIsItsOwnFish() {
        let xcode = "/Applications/Xcode.app/Contents/"
        let list = [
            Proc(pid: 1, name: "Xcode", path: xcode + "MacOS/Xcode"),
            Proc(pid: 2, name: "Simulator", path: xcode + "Developer/Applications/Simulator.app/Contents/MacOS/Simulator"),
            Proc(pid: 3, name: "clang", path: xcode + "Developer/usr/bin/clang"),
        ]
        let out = make().snapshot(list, apps: [1: .init(name: "Xcode", regular: true), 2: .init(name: "Simulator", regular: true)]).processes
        XCTAssertEqual(out.map(\.name), ["Xcode", "Simulator"])
        XCTAssertEqual(out.map(\.count), [2, 1])
    }

    func testSimulatedDeviceIsOneFish() {
        let root = "/Library/Developer/CoreSimulator/Volumes/iOS/Library/Developer/CoreSimulator/Profiles/Runtimes/iOS.simruntime/Contents/Resources/RuntimeRoot/usr/libexec/"
        let list = (1...50).map { Proc(pid: $0, name: "d\($0)", path: root + "d\($0)") }
        let out = make().snapshot(list, apps: [:]).processes
        XCTAssertEqual(out.count, 1)
        XCTAssertEqual(out.first?.count, 50)
    }

    func testNameOfABackgroundProgramDoesNotDependOnItsBiggestProcess() {
        let root = "/Applications/Keys.app/Contents/"
        func names(_ a: Int64, _ b: Int64) -> [String] {
            make().snapshot([Proc(pid: 1, name: "grabber", path: root + "MacOS/grabber", bytes: a), Proc(pid: 2, name: "menu", path: root + "Helpers/Menu.app/Contents/MacOS/menu", bytes: b)], apps: [:]).processes.map(\.name)
        }
        XCTAssertEqual(names(1, 2), ["Keys"])
        XCTAssertEqual(names(2, 1), ["Keys"])
    }

    func testAppKeepsItsColourForAMoment() {
        let c = make(), start = Date()
        let list = [Proc(pid: 1, name: "Tool", path: "/Applications/Tool.app/Contents/MacOS/Tool")]
        XCTAssertEqual(c.snapshot(list, apps: [1: .init(name: "Tool", regular: true)], now: start).processes.first?.kind, "app")
        XCTAssertEqual(c.snapshot(list, apps: [:], now: start + 5).processes.first?.kind, "app")
        XCTAssertEqual(c.snapshot(list, apps: [:], now: start + 11).processes.first?.kind, "background")
    }

    func testHungProgram() {
        let list = [Proc(pid: 1, name: "Tool", path: "/Applications/Tool.app/Contents/MacOS/Tool")]
        XCTAssertEqual(make().snapshot(list, apps: [1: .init(name: "Tool", regular: true, hung: true)]).processes.first?.hung, true)
        XCTAssertNil(make().snapshot(list, apps: [1: .init(name: "Tool", regular: true)]).processes.first?.hung)
    }

    func testMessageIsValidJSON() throws {
        let nasty = "We\"ird\\ 🐟\u{2028}\n"
        let list = [Proc(pid: 7, name: nasty, path: "/opt/" + nasty, bytes: 5 * mb, cpu: 0.0001)]
        let text = make().snapshot(list, apps: [:], load: .init(cpu: 0.25, memory: 0.5, download: 1234, gpu: 0.1)).json()
        let message = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any])
        XCTAssertEqual(message["type"] as? String, "snapshot")
        XCTAssertEqual(message["net"] as? Double, 1234)
        let p = try XCTUnwrap((message["processes"] as? [[String: Any]])?.first)
        XCTAssertEqual(p["name"] as? String, nasty)
        XCTAssertNil(p["cpu"]) // too little to mention
    }
}

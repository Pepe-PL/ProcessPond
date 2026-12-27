import CoreGraphics
import XCTest
@testable import PondCore

final class ReadingTests: XCTestCase {
    func testReadsThisComputer() throws {
        let reader = ProcessReader()
        _ = reader.read()
        // Keep one core busy, to see whether it is noticed.
        let until = Date() + 1
        var x = 1.0
        while Date() < until { x = (x * 1.0001).truncatingRemainder(dividingBy: 1000) }
        let list = reader.read()
        XCTAssertGreaterThan(list.count, 50)
        XCTAssertEqual(Set(list.map(\.pid)).count, list.count)

        let me = try XCTUnwrap(list.first { $0.pid == getpid() })
        XCTAssertTrue(me.path.hasPrefix("/"))
        XCTAssertGreaterThan(me.bytes, 1_000_000)
        let oneCore = 1 / Double(ProcessInfo.processInfo.activeProcessorCount)
        XCTAssertEqual(me.cpu, oneCore, accuracy: oneCore * 0.35, "one busy core, x = \(x)")

        // launchd belongs to root, so its memory comes from ps.
        let launchd = try XCTUnwrap(list.first { $0.pid == 1 })
        XCTAssertEqual(launchd.path, "/sbin/launchd")
        XCTAssertGreaterThan(launchd.bytes, 1_000_000)
    }

    func testSystemLoad() throws {
        let load = SystemLoad()
        var r = load.read()
        for _ in 0..<10 where r.cpu == nil { // needs two different readings of the counters
            Thread.sleep(forTimeInterval: 0.3)
            r = load.read()
        }
        // Reading again at once must not lose the value.
        for _ in 0..<20 { XCTAssertNotNil(load.read().cpu) }
        XCTAssertTrue((0...1).contains(try XCTUnwrap(r.cpu)))
        XCTAssertTrue((0...1).contains(try XCTUnwrap(r.memory)))
        XCTAssertGreaterThanOrEqual(try XCTUnwrap(r.download), 0)
    }

    func testMemoryPressureMakesTheWaterMurky() { // the water changes above 0.8, see aquarium.js
        XCTAssertEqual(SystemLoad.memory(free: 0.6, pressure: 1), 0.4, accuracy: 1e-9)
        XCTAssertGreaterThan(SystemLoad.memory(free: 0.35, pressure: 2), 0.8)
        XCTAssertGreaterThan(SystemLoad.memory(free: 0.3, pressure: 4), SystemLoad.memory(free: 0.3, pressure: 2))
    }

    func testPS() {
        let out = ProcessReader.parsePS("    1  24784   0:17.16\n  352  49008 123:08.50\n  400 100 2-01:00:00.00\nbroken line\n")
        XCTAssertEqual(out.count, 3)
        XCTAssertEqual(out[1]?.bytes, 24784 * 1024)
        XCTAssertEqual(out[352]?.cpuTime ?? 0, 123 * 60 + 8.5, accuracy: 1e-6)
    }

    func testPaths() {
        XCTAssertEqual(Paths.bundles(around: "/A/B.app/Contents/X/C.app/Contents/MacOS/C"), ["/A/B.app", "/A/B.app/Contents/X/C.app"])
        XCTAssertEqual(Paths.bundles(around: "/usr/bin/ssh"), [])
        XCTAssertEqual(Paths.normalized("/System/Volumes/Data/Applications/A.app"), "/Applications/A.app")
        XCTAssertTrue(Paths.isSystem("/System/Volumes/Preboot/Cryptexes/App/x"))
        XCTAssertFalse(Paths.isSystem("/usr/local/bin/x"))
        XCTAssertFalse(Paths.isSystem("/Library/Application Support/x"))
    }

    func testCoverage() {
        let screen = CGRect(x: 0, y: 30, width: 1920, height: 990)
        XCTAssertEqual(Coverage.visibleShare(of: screen, under: []), 1)
        XCTAssertEqual(Coverage.visibleShare(of: screen, under: [screen]), 0)
        XCTAssertEqual(Coverage.visibleShare(of: screen, under: [CGRect(x: 0, y: 30, width: 960, height: 990)]), 0.5, accuracy: 0.01)
        // Two windows side by side with a small gap between them.
        let tiled = [CGRect(x: 4, y: 34, width: 952, height: 982), CGRect(x: 964, y: 34, width: 952, height: 982)]
        XCTAssertEqual(Coverage.visibleShare(of: screen, under: tiled), 0)
        // A window on another screen does not count.
        XCTAssertEqual(Coverage.visibleShare(of: screen, under: [CGRect(x: 1920, y: 0, width: 1920, height: 1080)]), 1)
    }
}

final class LoudnessTests: XCTestCase {
    private func measure(hz: Double, channels: Int = 1, seconds: Double = 0.5) -> [LoudnessMeter.Reading] {
        let rate = 48000.0
        var samples: [Float] = []
        for i in 0..<Int(rate * seconds) {
            for _ in 0..<channels { samples.append(Float(0.5 * sin(2 * .pi * hz * Double(i) / rate))) }
        }
        var out: [LoudnessMeter.Reading] = []
        let meter = LoudnessMeter(sampleRate: rate)
        samples.withUnsafeBufferPointer { meter.add($0, channels: channels) { out.append($0) } }
        return out
    }

    func testHundredReadingsASecond() { XCTAssertEqual(measure(hz: 60).count, 50) }

    func testBassAndCymbals() throws {
        let drum = try XCTUnwrap(measure(hz: 60).last), voice = try XCTUnwrap(measure(hz: 800).last), cymbal = try XCTUnwrap(measure(hz: 12000).last)
        XCTAssertGreaterThan(drum.bass, 0.2)
        XCTAssertGreaterThan(drum.mid, 0.2)
        XCTAssertLessThan(voice.bass, 0.03)
        XCTAssertGreaterThan(voice.mid, 0.2)
        XCTAssertLessThan(cymbal.mid, 0.03)
    }

    func testNotesAboveTheBass() throws {
        let last = { try XCTUnwrap(self.measure(hz: $0).last) }
        let drum = try last(50), violin = try last(600), flute = try last(1700), cymbal = try last(9000)
        XCTAssertLessThan(max(drum.low, drum.middle, drum.top), drum.bass * 0.05, "a drum is no melody")
        XCTAssertGreaterThan(violin.low, max(violin.bass, violin.middle, violin.top))
        XCTAssertGreaterThan(flute.middle, max(flute.low, flute.top))
        XCTAssertGreaterThan(cymbal.top, max(cymbal.low, cymbal.middle) * 2)
    }

    func testStereoIsTheSameAsMono() throws {
        XCTAssertEqual(try XCTUnwrap(measure(hz: 60, channels: 2).last).bass, try XCTUnwrap(measure(hz: 60).last).bass, accuracy: 1e-6)
    }

    func testSilenceStopsTheReadings() {
        var count = 0
        let meter = LoudnessMeter(sampleRate: 48000)
        let loud = [Float](repeating: 0.5, count: 4800), silence = [Float](repeating: 0, count: 48000 * 2)
        silence.withUnsafeBufferPointer { meter.add($0, channels: 1) { _ in count += 1 } }
        XCTAssertEqual(count, 0)
        loud.withUnsafeBufferPointer { meter.add($0, channels: 1) { _ in count += 1 } }
        XCTAssertEqual(count, 10)
        silence.withUnsafeBufferPointer { meter.add($0, channels: 1) { _ in count += 1 } }
        XCTAssertTrue((60...85).contains(count), "\(count)") // 10 + 0.6 s, and the filters ring for a moment
    }
}

final class PropertyTests: XCTestCase {
    private func load(polish: Bool) throws -> [Property] {
        let file = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("../../../wallpaper/LivelyProperties.json")
        let texts = try String(contentsOf: file.deletingLastPathComponent().appendingPathComponent("lang/pl.js"), encoding: .utf8)
        return Property.load(try Data(contentsOf: file), texts: polish ? Property.texts(texts) : [:])
    }

    func testReadsTheSettingsOfTheWallpaper() throws {
        let pl = try load(polish: true), en = try load(polish: false)
        let raw = try JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("../../../wallpaper/LivelyProperties.json"))) as? [String: Any]
        XCTAssertEqual(pl.count, raw?.count) // every kind of setting is understood
        XCTAssertEqual(pl.first { $0.id == "waterColor" }?.title, "Kolor wody")
        XCTAssertEqual(en.first { $0.id == "waterColor" }?.title, "Water colour")
        XCTAssertEqual(pl.first { $0.id == "appColor2" }?.title, "Aplikacje: kolor do")
        XCTAssertEqual(en.first { $0.id == "appColor2" }?.title, "Apps: colour to")
        XCTAssertEqual(pl.first { $0.id == "schoolBelow" }?.hint, "0 = bez ławic")
        XCTAssertEqual(pl.first { $0.id == "christmas" }?.kind, .dropdown(items: ["W sezonie", "Zawsze", "Nigdy"]))
        XCTAssertEqual(en.first { $0.id == "fps" }?.kind, .slider(min: 10, max: 60, step: 5))
        XCTAssertEqual(en.first { $0.id == "fps" }?.initial, .number(30))
        XCTAssertEqual(en.first { $0.id == "theme" }?.kind, .dropdown(items: ["Reef", "Deep sea", "Green lake", "Lagoon", "Custom colours"]))
        XCTAssertEqual(en.first { $0.id == "music" }?.initial, .flag(false))
    }

    func testLanguageNames() {
        XCTAssertEqual(Property.languageName("// Português (Portuguese, Brazil). How to translate: CONTRIBUTING.md\nProcessPond.language({"), "Português")
        XCTAssertEqual(Property.languageName("// English. How to translate: CONTRIBUTING.md\r\n"), "English")
        XCTAssertNil(Property.languageName("ProcessPond.language({"))
    }

    func testDamagedValuesAreIgnored() throws {
        let all = try load(polish: false)
        let fps = try XCTUnwrap(all.first { $0.id == "fps" }), theme = try XCTUnwrap(all.first { $0.id == "theme" }), color = try XCTUnwrap(all.first { $0.id == "appColor" })
        XCTAssertEqual(fps.value(from: 999), .number(60))
        XCTAssertNil(fps.value(from: "x"))
        XCTAssertNil(theme.value(from: 77))
        XCTAssertNil(color.value(from: "red"))
        XCTAssertEqual(color.value(from: "#12abEF"), .text("#12abEF"))
    }
}

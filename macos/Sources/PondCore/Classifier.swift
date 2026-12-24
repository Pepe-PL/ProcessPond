import Foundation

/// What the Dock knows about a running program.
public struct RunningApp {
    public var name: String?
    public var regular: Bool // has an icon in the Dock; the others only live in the menu bar or in the background
    public var hung: Bool    // stopped responding
    public var bundle: String? // its .app folder; all web apps made with Safari run the same file from another one
    public init(name: String?, regular: Bool, hung: Bool = false, bundle: String? = nil) {
        self.name = name
        self.regular = regular
        self.hung = hung
        self.bundle = bundle
    }
}

/// The message the aquarium understands, see wallpaper/js/data/source.js.
public struct Snapshot: Encodable {
    public struct Program: Encodable, Equatable {
        public var id: String?
        public var pid: pid_t
        public var name: String
        public var ramMB: Double
        public var kind: String
        public var label: String?
        public var cpu: Double?
        public var hung: Bool?
        public var count: Int?
    }

    public var type = "snapshot"
    public var time: Int64
    public var cpu: Double?
    public var mem: Double?
    public var net: Double?
    public var gpu: Double?
    public var processes: [Program]

    public func json() -> String {
        guard let data = try? JSONEncoder().encode(self) else { return "{}" }
        return String(decoding: data, as: UTF8.self)
    }
}

/// Turns the raw process list into that message, by the same rules as the Windows helper:
///   - system processes stay separate (each one is a speck of plankton),
///   - all other processes are merged: one program = one fish.
/// On Windows processes of one program share a file name; on a Mac they share an .app folder.
public final class Classifier {
    private struct Group {
        var key: String
        var bundle: String?
        var name: String
        var members: [Proc] = []
    }

    /// Keeps a program an "app" or "game" for a moment after it leaves the Dock,
    /// so a restarting program does not make its fish change colour.
    private static let grace: TimeInterval = 10
    private var lastInDock: [String: (kind: String, at: Date)] = [:]

    private let isGame: (String) -> Bool
    private let labelOf: (String) -> String?

    public init(isGame: @escaping (String) -> Bool = Games.isGame, labelOf: @escaping (String) -> String? = Labels.forBundle) {
        self.isGame = isGame
        self.labelOf = labelOf
    }

    public func snapshot(_ list: [Proc], apps: [pid_t: RunningApp], load: SystemLoad.Reading = .init(), now: Date = Date()) -> Snapshot {
        var out: [Snapshot.Program] = []
        var alive = Set<String>()
        for group in grouped(list, apps: apps) {
            let inDock = group.members.filter { apps[$0.pid]?.regular == true }
            var kind: String
            if let app = inDock.first {
                kind = isGame(group.bundle ?? app.path) ? "game" : "app"
                lastInDock[group.key] = (kind, now)
            } else {
                kind = group.members.allSatisfy { Paths.isSystem($0.path) } ? "system" : "background"
                if let last = lastInDock[group.key] {
                    if now.timeIntervalSince(last.at) < Self.grace { kind = last.kind } else { lastInDock[group.key] = nil }
                }
            }
            alive.insert(group.key)

            if kind == "system" {
                for m in group.members {
                    out.append(.init(pid: m.pid, name: m.name, ramMB: megabytes(m.bytes), kind: kind,
                                     label: Labels.clean(apps[m.pid]?.name), cpu: share(m.cpu)))
                }
                continue
            }
            // The PID shown in the tooltip: the one in the Dock, otherwise the biggest process.
            guard let main = inDock.first ?? group.members.max(by: { ($0.bytes, $1.pid) < ($1.bytes, $0.pid) }) else { continue }
            let label = Labels.clean(inDock.first.flatMap { apps[$0.pid]?.name }) ?? group.bundle.flatMap(labelOf)
            out.append(.init(id: group.key, pid: main.pid, name: group.name,
                             ramMB: megabytes(group.members.reduce(0) { $0 + $1.bytes }), kind: kind, label: label,
                             cpu: share(group.members.reduce(0) { $0 + $1.cpu }),
                             hung: inDock.contains { apps[$0.pid]?.hung == true } ? true : nil,
                             count: group.members.count))
        }
        lastInDock = lastInDock.filter { alive.contains($0.key) }

        return Snapshot(time: Int64(now.timeIntervalSince1970 * 1000), cpu: rounded(load.cpu, 1000), mem: rounded(load.memory, 100),
                        net: rounded(load.download, 1), gpu: rounded(load.gpu, 100), processes: out)
    }

    /// Groups in the order of their first process, so the message does not depend on chance.
    private func grouped(_ list: [Proc], apps: [pid_t: RunningApp]) -> [Group] {
        // An app in the Dock is a program of its own even inside another one (Simulator inside Xcode).
        // Key: the folder its file is in, value: the folder it was opened from (usually the same one).
        var own: [String: String] = [:]
        for p in list {
            guard let app = apps[p.pid], app.regular, let folder = Paths.bundles(around: p.path).last, own[folder] == nil else { continue }
            own[folder] = app.bundle ?? folder
        }
        let byPid = Dictionary(list.map { ($0.pid, $0) }, uniquingKeysWith: { a, _ in a })

        func identity(_ p: Proc) -> Group {
            let around = Paths.bundles(around: p.path)
            let app = apps[p.pid].flatMap { $0.regular ? $0.bundle : nil }
            if let bundle = app ?? around.last(where: { own[$0] != nil }).flatMap({ own[$0] }) {
                return Group(key: bundle.lowercased(), bundle: bundle, name: Paths.title(ofBundle: bundle))
            }
            if Paths.isSimulated(p.path) { return Group(key: "simulated device", name: "Simulated device") }
            if let bundle = around.first {
                return Group(key: bundle.lowercased(), bundle: bundle, name: Paths.title(ofBundle: bundle))
            }
            return Group(key: p.name.lowercased(), name: p.name)
        }

        var order: [String] = []
        var groups: [String: Group] = [:]
        for p in list {
            var group = identity(p)
            if Paths.isSystem(p.path), apps[p.pid]?.regular != true {
                // A shared system helper belongs to the program it works for, unless that is the system again.
                if p.responsible != p.pid, let owner = byPid[p.responsible],
                   !Paths.isSystem(owner.path) || apps[owner.pid]?.regular == true {
                    group = identity(owner)
                } else if !(group.bundle.map(own.values.contains) ?? false) {
                    // Keeps the system's `node` apart from the user's own program of the same name.
                    group.key = "system:" + group.key
                }
            }
            if groups[group.key] == nil {
                order.append(group.key)
                groups[group.key] = group
            }
            groups[group.key]?.members.append(p)
        }
        return order.compactMap { groups[$0] }
    }

    private func megabytes(_ bytes: Int64) -> Double { (Double(bytes) / 1_048_576 * 10).rounded() / 10 }
    private func share(_ cpu: Double) -> Double? { cpu >= 0.0005 ? rounded(min(1, cpu), 1000) : nil }
    private func rounded(_ v: Double?, _ steps: Double) -> Double? { v.map { ($0 * steps).rounded() / steps } }
}

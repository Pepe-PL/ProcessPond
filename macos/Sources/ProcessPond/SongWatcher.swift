import AppKit

struct Track: Equatable {
    var title: String
    var artist: String
    var album: String
    var cover = "" // a picture in base64
}

/// The song that plays now. Music and Spotify announce it to the whole computer, so no permission is
/// needed. macOS lets only its own programs ask about other players (such as a video in the browser).
///
/// The cover is not announced. Music gives it when asked, and macOS asks the user to allow that the first
/// time. Spotify gives only an internet address, and this app never connects to the internet.
final class SongWatcher {
    var onChange: ((Track?) -> Void)?
    private(set) var current: Track?
    private var source = ""

    /// Only while the banner can be shown, so nobody is asked for a permission without a reason.
    var wantsCovers = false { didSet { if wantsCovers, !oldValue { findCover() } } }
    private static let music = "com.apple.Music.playerInfo"
    private static let tries = 4
    private let queue = DispatchQueue(label: "ProcessPond.cover", qos: .utility)
    private var refused = false
    private var song = 0 // a new number for every song, so a late cover is not shown with the next one

    init() {
        for name in [Self.music, "com.spotify.client.PlaybackStateChanged"] {
            DistributedNotificationCenter.default().addObserver(self, selector: #selector(changed), name: Notification.Name(name),
                                                                object: nil, suspensionBehavior: .deliverImmediately)
        }
    }

    deinit { DistributedNotificationCenter.default().removeObserver(self) }

    @objc private func changed(_ note: Notification) {
        let info = note.userInfo ?? [:]
        let playing = info["Player State"] as? String == "Playing"
        // One player that stops says nothing about the other.
        if !playing && source != note.name.rawValue { return }
        source = note.name.rawValue
        let title = info["Name"] as? String ?? ""
        var track = playing && !title.isEmpty ? Track(title: title, artist: info["Artist"] as? String ?? "", album: info["Album"] as? String ?? "") : nil
        if let new = track, let old = current, (new.title, new.artist, new.album) == (old.title, old.artist, old.album) { track?.cover = old.cover }
        guard track != current else { return }
        current = track
        song += 1
        onChange?(track)
        findCover()
    }

    /// Music may need a moment to have the cover, so it is asked a few times.
    private func findCover(try number: Int = 1) {
        guard wantsCovers, !refused, source == Self.music, let track = current, track.cover.isEmpty,
              let player = NSRunningApplication.runningApplications(withBundleIdentifier: "com.apple.Music").first else { return }
        let song = song, pid = player.processIdentifier
        queue.async { [weak self] in
            let answer = MusicCover.read(from: pid)
            DispatchQueue.main.async {
                guard let self else { return }
                if case .refused = answer { self.refused = true } // asking again would change nothing until the next start
                guard self.song == song else { return }
                if case .found(let data) = answer {
                    self.current?.cover = data.base64EncodedString()
                    self.onChange?(self.current)
                } else if number < Self.tries {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { if self.song == song { self.findCover(try: number + 1) } }
                }
            }
        }
    }
}

/// Asks Music for `raw data of artwork 1 of current track`. It is sent to the running program, so Music
/// is never started by this.
private enum MusicCover {
    enum Answer { case found(Data), none, refused }

    private static let biggest = 8 << 20

    static func read(from pid: pid_t) -> Answer {
        let event = NSAppleEventDescriptor(eventClass: code("core"), eventID: code("getd"),
                                           targetDescriptor: NSAppleEventDescriptor(processIdentifier: pid),
                                           returnID: AEReturnID(kAutoGenerateReturnID), transactionID: AETransactionID(kAnyTransactionID))
        guard let track = property("pTrk", of: .null()),
              let artwork = object("cArt", form: "indx", key: NSAppleEventDescriptor(int32: 1), of: track),
              let picture = property("pRaw", of: artwork) else { return .none }
        event.setParam(picture, forKeyword: code("----"))
        do {
            let reply = try event.sendEvent(options: [.waitForReply, .canInteract], timeout: 60) // the user may be reading the question
            guard let data = reply.paramDescriptor(forKeyword: code("----"))?.data, data.count > 100, data.count <= biggest else { return .none }
            return .found(data)
        } catch {
            return (error as NSError).code == Int(errAEEventNotPermitted) ? .refused : .none
        }
    }

    private static func property(_ name: String, of container: NSAppleEventDescriptor) -> NSAppleEventDescriptor? {
        object("prop", form: "prop", key: NSAppleEventDescriptor(typeCode: code(name)), of: container)
    }

    private static func object(_ type: String, form: String, key: NSAppleEventDescriptor, of container: NSAppleEventDescriptor) -> NSAppleEventDescriptor? {
        let record = NSAppleEventDescriptor.record()
        record.setDescriptor(NSAppleEventDescriptor(typeCode: code(type)), forKeyword: code("want"))
        record.setDescriptor(NSAppleEventDescriptor(enumCode: code(form)), forKeyword: code("form"))
        record.setDescriptor(key, forKeyword: code("seld"))
        record.setDescriptor(container, forKeyword: code("from"))
        return record.coerce(toDescriptorType: code("obj "))
    }

    private static func code(_ four: String) -> FourCharCode { four.utf8.reduce(0) { $0 << 8 | FourCharCode($1) } }
}

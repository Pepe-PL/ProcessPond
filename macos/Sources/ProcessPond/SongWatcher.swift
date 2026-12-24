import Foundation

struct Track: Equatable {
    var title: String
    var artist: String
    var album: String
}

/// The song that plays now. Music and Spotify announce it to the whole computer, so no permission is
/// needed. macOS lets only its own programs ask about other players (such as a video in the browser).
final class SongWatcher {
    var onChange: ((Track?) -> Void)?
    private(set) var current: Track?
    private var source = ""

    init() {
        for name in ["com.apple.Music.playerInfo", "com.spotify.client.PlaybackStateChanged"] {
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
        let track = playing && !title.isEmpty ? Track(title: title, artist: info["Artist"] as? String ?? "", album: info["Album"] as? String ?? "") : nil
        guard track != current else { return }
        current = track
        onChange?(track)
    }
}

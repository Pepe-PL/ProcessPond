using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Windows.Foundation;
using Windows.Media.Control;
using Windows.Storage.Streams;

namespace ProcessPond
{
    /// <summary>
    /// The song that plays now, from the Windows media controls (the panel that opens with the volume).
    /// It is read only while the music option is on, and only shown on the fish's banner.
    /// Needs Windows 10 1809; older versions simply have no banner.
    /// </summary>
    class Songs
    {
        const int EveryMs = 500;
        const uint BiggestCover = 8 << 20;
        readonly Action<string> send;
        volatile bool on;
        int loop; // a new number ends the previous loop

        public Songs(Action<string> send) { this.send = send; }

        public bool On
        {
            set
            {
                if (value == on) return;
                on = value;
                int mine = ++loop;
                if (value) Task.Run(delegate { return Watch(mine); });
            }
        }

        async Task Watch(int mine)
        {
            while (on && loop == mine)
            {
                try { await Follow(mine); }
                catch (TypeLoadException) { return; } // an older Windows
                catch (Exception) { }                 // the media service is off, or not ready just after Windows started
                await Task.Delay(5000);
            }
        }

        async Task Follow(int mine)
        {
            var manager = await Wait(GlobalSystemMediaTransportControlsSessionManager.RequestAsync());
            string shown = null, cover = "";
            int coverTries = 0;
            for (; on && loop == mine; await Task.Delay(EveryMs))
            {
                GlobalSystemMediaTransportControlsSessionMediaProperties song = null;
                try
                {
                    var session = Playing(manager);
                    if (session != null) song = await Wait(session.TryGetMediaPropertiesAsync());
                }
                catch (Exception) { continue; } // the player has just closed

                string id = song == null || string.IsNullOrWhiteSpace(song.Title) ? "" : song.Title + "\n" + song.Artist + "\n" + song.AlbumTitle;
                if (id != shown) { shown = id; coverTries = 8; cover = ""; }
                else if (coverTries == 0) continue;
                if (id == "") { coverTries = 0; send("{\"type\":\"track\",\"track\":null}"); continue; }

                // Players often add the cover a moment after the title, or show the previous one until then.
                bool first = coverTries-- == 8;
                string now = "";
                try { now = await Cover(song.Thumbnail); }
                catch (Exception) { } // a cover that cannot be read
                if (!first && (now == cover || now == "")) continue;
                cover = now;
                send(Json.Write(new { type = "track", track = new { Title = song.Title, Artist = song.Artist, AlbumArtist = song.AlbumArtist, AlbumTitle = song.AlbumTitle, Thumbnail = now } }));
            }
        }

        /// <summary>The player Windows shows first, if it plays; otherwise any other one that does.</summary>
        static GlobalSystemMediaTransportControlsSession Playing(GlobalSystemMediaTransportControlsSessionManager manager)
        {
            var current = manager.GetCurrentSession();
            return current != null && Plays(current) ? current : manager.GetSessions().FirstOrDefault(Plays);
        }

        static bool Plays(GlobalSystemMediaTransportControlsSession session)
        {
            var info = session.GetPlaybackInfo();
            return info != null && info.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing;
        }

        static async Task<string> Cover(IRandomAccessStreamReference reference)
        {
            if (reference == null) return "";
            using (var stream = await Wait(reference.OpenReadAsync()))
            {
                if (stream.Size == 0 || stream.Size > BiggestCover) return "";
                using (var reader = new DataReader(stream.GetInputStreamAt(0)))
                {
                    await Wait(reader.LoadAsync((uint)stream.Size));
                    var bytes = new byte[reader.UnconsumedBufferLength];
                    reader.ReadBytes(bytes);
                    return Convert.ToBase64String(bytes);
                }
            }
        }

        // .NET has this built in, but its version needs the Windows SDK to compile.
        static Task<T> Wait<T>(IAsyncOperation<T> operation)
        {
            var task = new TaskCompletionSource<T>();
            operation.Completed = delegate(IAsyncOperation<T> done, AsyncStatus status)
            {
                try { task.TrySetResult(done.GetResults()); }
                catch (Exception e) { task.TrySetException(e); }
            };
            return task.Task;
        }
    }
}

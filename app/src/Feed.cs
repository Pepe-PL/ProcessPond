using System;
using System.Collections.Generic;
using System.Globalization;
using System.Threading;

namespace ProcessPond
{
    /// <summary>
    /// Collects what the aquarium shows, with the same code as the Lively helper (helper/src), and
    /// passes it on as messages. Nothing is collected while the page does not ask for it.
    /// `send` is called from other threads.
    /// </summary>
    class Feed
    {
        const int IntervalMs = 2000;
        readonly Action<string> send;
        readonly Classifier classifier = new Classifier();
        readonly AudioMeter audio;
        readonly Songs songs;
        readonly Gpu gpu = new Gpu();
        readonly Timer timer;
        volatile bool music, data;
        int busy;

        public Feed(Action<string> send)
        {
            this.send = send;
            timer = new Timer(delegate { Poll(); });
            audio = new AudioMeter(send);
            songs = new Songs(send);
        }

        public bool Data { set { data = value; timer.Change(value ? 0 : Timeout.Infinite, value ? IntervalMs : Timeout.Infinite); } }
        public bool Music { set { music = value; audio.On = value; songs.On = value; } }

        /// <summary>Shown in the menu by the clock, so a problem is not silent.</summary>
        public volatile string LastError;

        void Poll()
        {
            if (Interlocked.Exchange(ref busy, 1) == 1) return; // the previous round is still running
            try
            {
                if (!data) return;
                send(classifier.Snapshot(Collector.Read(), Collector.CpuLoad(), Collector.MemoryLoad(), Collector.Download(), DateTime.UtcNow, music));
                double load = gpu.Load();
                if (load >= 0) send("{\"type\":\"system\",\"gpu\":" + load.ToString("0.###", CultureInfo.InvariantCulture) + "}");
                LastError = null;
            }
            catch (Exception e) { LastError = e.Message; } // try again in the next round
            finally { Interlocked.Exchange(ref busy, 0); }
        }
    }
}

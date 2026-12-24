using System;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Threading;

namespace ProcessPond
{
    /// <summary>
    /// Measures how loud the sound playing on this computer is, about 100 times a second: the bass,
    /// everything except high sounds (for the tempo, because cymbals often play between the beats and
    /// would pull the plants away from the drums), and the notes above the bass in three bands.
    /// It works only while a wallpaper with the music option on is connected. The sound itself is
    /// never kept or sent: only these five numbers leave this class.
    /// Lively can pass sound to a wallpaper too, but in 50 ms pieces averaged over two, which is
    /// late enough to see.
    /// </summary>
    class AudioMeter
    {
        const double BassHz = 150, MidHz = 2000, NotesHz = 350, MiddleHz = 1000, TopHz = 3000;

        /// <summary>Two simple filters one after another. They let through what is below the given frequency, or above it.</summary>
        class Filter
        {
            readonly double k;
            double a, b;
            public Filter(double hz, int rate) { k = 1 - Math.Exp(-2 * Math.PI * hz / rate); }
            public double Below(double s) { a += (s - a) * k; b += (a - b) * k; return b; }
            public double Above(double s) { a += (s - a) * k; double h = s - a; b += (h - b) * k; return h - b; }
        }

        readonly Action<string> send;
        readonly ManualResetEvent wanted = new ManualResetEvent(false);

        public AudioMeter(Action<string> send)
        {
            this.send = send;
            new Thread(Loop) { IsBackground = true, Priority = ThreadPriority.AboveNormal }.Start();
        }

        public bool On
        {
            set { if (value) wanted.Set(); else wanted.Reset(); }
        }

        bool Wanted { get { return wanted.WaitOne(0); } }

        void Loop()
        {
            while (true)
            {
                bool failed = false;
                wanted.WaitOne();
                try { Listen(); }
                catch (Exception) { failed = true; } // no speakers, unplugged, or a driver that refuses: never a reason to end the program
                Thread.Sleep(failed ? 2000 : 500);
            }
        }

        /// <summary>Listens to what the default speakers play until that device changes or nobody needs it.</summary>
        void Listen()
        {
            var devices = (IMMDeviceEnumerator)new MMDeviceEnumerator();
            IAudioClient client = null;
            IAudioCaptureClient capture = null;
            IntPtr format = IntPtr.Zero;
            using (var ready = new AutoResetEvent(false))
            {
                try
                {
                    string id = DefaultDevice(devices, ref client);
                    client.GetMixFormat(out format);
                    int channels = Marshal.ReadInt16(format, 2), rate = Marshal.ReadInt32(format, 4);
                    int tag = Marshal.ReadInt16(format, 0) & 0xffff, bits = Marshal.ReadInt16(format, 14);
                    if (tag == 0xfffe) tag = Marshal.ReadInt32(format, 24); // the real type of an "extensible" format
                    if (tag != 3 || bits != 32) throw new NotSupportedException("sound format"); // Windows mixes in 32-bit float

                    const int Shared = 0, Loopback = 0x20000, EventCallback = 0x40000;
                    client.Initialize(Shared, Loopback | EventCallback, 200 * 10000, 0, format, IntPtr.Zero);
                    client.SetEventHandle(ready.SafeWaitHandle.DangerousGetHandle());
                    object service;
                    Guid iid = typeof(IAudioCaptureClient).GUID;
                    client.GetService(ref iid, out service);
                    capture = (IAudioCaptureClient)service;
                    client.Start();

                    Filter bassOf = new Filter(BassHz, rate), midOf = new Filter(MidHz, rate), notesOf = new Filter(NotesHz, rate);
                    Filter lowOf = new Filter(MiddleHz, rate), middleFrom = new Filter(MiddleHz, rate), middleTo = new Filter(TopHz, rate), topOf = new Filter(TopHz, rate);
                    double bass = 0, mid = 0, low = 0, middle = 0, top = 0;
                    int count = 0, block = rate / 100, quiet = 1000;
                    var samples = new float[0];
                    int checkedAt = Environment.TickCount;
                    while (Wanted)
                    {
                        ready.WaitOne(20); // while nothing plays there are no events
                        int frames;
                        for (capture.GetNextPacketSize(out frames); frames > 0; capture.GetNextPacketSize(out frames))
                        {
                            IntPtr data;
                            int flags;
                            long position, time;
                            capture.GetBuffer(out data, out frames, out flags, out position, out time);
                            int n = frames * channels;
                            if (samples.Length < n) samples = new float[n];
                            if ((flags & 2) != 0) Array.Clear(samples, 0, n); // marked as silent
                            else Marshal.Copy(data, samples, 0, n);
                            capture.ReleaseBuffer(frames);

                            for (int i = 0; i < n; i += channels)
                            {
                                double s = 0;
                                for (int c = 0; c < channels; c++) s += samples[i + c];
                                s /= channels;
                                double b = bassOf.Below(s), m = midOf.Below(s), h = notesOf.Above(s);
                                double l = lowOf.Below(h), d = middleTo.Below(middleFrom.Above(h)), t = topOf.Above(h);
                                bass += b * b;
                                mid += m * m;
                                low += l * l;
                                middle += d * d;
                                top += t * t;
                                if (++count < block) continue;
                                bass = Math.Sqrt(bass / count);
                                mid = Math.Sqrt(mid / count);
                                low = Math.Sqrt(low / count);
                                middle = Math.Sqrt(middle / count);
                                top = Math.Sqrt(top / count);
                                // Zeros are sent for 0.6 s, so a short silence between two beats is seen as such.
                                quiet = Math.Max(mid, top) > 1e-5 ? 0 : quiet + 1;
                                if (quiet < 60) send("{\"type\":\"audio\",\"bass\":" + Number(bass) + ",\"mid\":" + Number(mid) +
                                    ",\"high\":[" + Number(low) + "," + Number(middle) + "," + Number(top) + "]}");
                                bass = mid = low = middle = top = 0;
                                count = 0;
                            }
                        }
                        // Headphones plugged in? Then start again with the new device.
                        if (unchecked(Environment.TickCount - checkedAt) > 2000)
                        {
                            checkedAt = Environment.TickCount;
                            IAudioClient none = null;
                            if (DefaultDevice(devices, ref none, false) != id) break;
                        }
                    }
                    client.Stop();
                }
                finally
                {
                    if (format != IntPtr.Zero) Marshal.FreeCoTaskMem(format);
                    if (capture != null) Marshal.ReleaseComObject(capture);
                    if (client != null) Marshal.ReleaseComObject(client);
                    Marshal.ReleaseComObject(devices);
                }
            }
        }

        static string Number(double v) { return v.ToString("0.#####", CultureInfo.InvariantCulture); }

        static string DefaultDevice(IMMDeviceEnumerator devices, ref IAudioClient client, bool open = true)
        {
            IMMDevice device;
            devices.GetDefaultAudioEndpoint(0, 1, out device); // playback, multimedia
            try
            {
                string id;
                device.GetId(out id);
                if (open)
                {
                    object o;
                    Guid iid = typeof(IAudioClient).GUID;
                    device.Activate(ref iid, 1, IntPtr.Zero, out o);
                    client = (IAudioClient)o;
                }
                return id;
            }
            finally { Marshal.ReleaseComObject(device); }
        }

        // Windows Core Audio. The order of the methods matters, unused ones included.
        [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
        class MMDeviceEnumerator { }

        [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IMMDeviceEnumerator
        {
            void EnumAudioEndpoints(int flow, int states, out IntPtr list);
            void GetDefaultAudioEndpoint(int flow, int role, out IMMDevice device);
        }

        [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IMMDevice
        {
            void Activate(ref Guid iid, int context, IntPtr parameters, [MarshalAs(UnmanagedType.IUnknown)] out object o);
            void OpenPropertyStore(int access, out IntPtr store);
            void GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
        }

        [ComImport, Guid("1CB9AD4C-DBFA-4C32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IAudioClient
        {
            void Initialize(int mode, int flags, long duration, long period, IntPtr format, IntPtr session);
            void GetBufferSize(out int frames);
            void GetStreamLatency(out long latency);
            void GetCurrentPadding(out int frames);
            void IsFormatSupported(int mode, IntPtr format, out IntPtr closest);
            void GetMixFormat(out IntPtr format);
            void GetDevicePeriod(out long normal, out long minimum);
            void Start();
            void Stop();
            void Reset();
            void SetEventHandle(IntPtr handle);
            void GetService(ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object o);
        }

        [ComImport, Guid("C8ADBD64-E71E-48A0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IAudioCaptureClient
        {
            void GetBuffer(out IntPtr data, out int frames, out int flags, out long position, out long time);
            void ReleaseBuffer(int frames);
            void GetNextPacketSize(out int frames);
        }
    }
}

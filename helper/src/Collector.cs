using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using System.Text;

namespace ProcessPond
{
    struct Proc
    {
        public long Pid;
        public string Name;
        public long Bytes;     // private working set, the figure Task Manager shows
        public bool Window;    // has a window a person would see on the taskbar
        public string Title;   // of its topmost window, or null
        public bool Hung;      // a window has stopped responding
        public double Cpu;     // share of the whole processor since the previous reading, 0..1
        public string Path;    // \Device\HarddiskVolume3\Folder\program.exe, or "" when Windows gives none
    }

    /// <summary>
    /// Reads the Windows process list. One NtQuerySystemInformation call returns all processes.
    /// No admin rights needed. Read-only: it never opens, changes or stops another process.
    /// </summary>
    static class Collector
    {
        [DllImport("ntdll.dll")] static extern int NtQuerySystemInformation(int cls, IntPtr buf, int len, out int needed);
        [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr p);
        [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
        [DllImport("user32.dll")] static extern bool IsHungAppWindow(IntPtr h);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int max);
        [DllImport("user32.dll", EntryPoint = "GetWindowLongW")] static extern int GetWindowLong(IntPtr h, int index);
        [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int max);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string title);
        [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attr, out int value, int size);
        [DllImport("kernel32.dll", SetLastError = true)] static extern bool GetSystemTimes(out long idle, out long kernel, out long user);
        [DllImport("kernel32.dll")] static extern bool GlobalMemoryStatusEx(byte[] status);
        delegate bool EnumProc(IntPtr h, IntPtr p);

        const int SystemProcessInformation = 5, SystemProcessIdInformation = 88;
        const int StatusInfoLengthMismatch = unchecked((int)0xC0000004);
        const int GWL_EXSTYLE = -20, WS_EX_TOOLWINDOW = 0x80, DWMWA_CLOAKED = 14;

        static int size = 1 << 20;
        static IntPtr buffer = Marshal.AllocHGlobal(size);
        // What is remembered about a process between readings.
        struct Known { public long Created, CpuTime; public string Path; }
        static Dictionary<long, Known> known = new Dictionary<long, Known>(); // by pid; Created guards against a reused pid
        static long readAt;

        struct Window { public string Title; public bool Hung; }
        static readonly Dictionary<uint, Window> windowed = new Dictionary<uint, Window>();
        static readonly EnumProc onWindow = OnWindow; // kept in a field so the GC does not collect it

        // Counts the windows a person would see on the taskbar, minimised ones included.
        static bool OnWindow(IntPtr h, IntPtr p)
        {
            if (!IsWindowVisible(h)) return true;
            var title = new StringBuilder(512);
            if (GetWindowText(h, title, title.Capacity) == 0) return true;
            if ((GetWindowLong(h, GWL_EXSTYLE) & WS_EX_TOOLWINDOW) != 0) return true;
            int cloaked;
            if (DwmGetWindowAttribute(h, DWMWA_CLOAKED, out cloaked, 4) == 0 && cloaked != 0) return true;
            var cls = new StringBuilder(64);
            GetClassName(h, cls, 64);
            if (cls.ToString() == "ApplicationFrameWindow")
            {
                // Store apps live inside a frame owned by ApplicationFrameHost; find the real app.
                IntPtr core = FindWindowEx(h, IntPtr.Zero, "Windows.UI.Core.CoreWindow", null);
                if (core == IntPtr.Zero) return true;
                h = core;
            }
            uint pid;
            GetWindowThreadProcessId(h, out pid);
            Window w;
            if (!windowed.TryGetValue(pid, out w)) w.Title = title.ToString(); // windows come topmost first
            w.Hung |= IsHungAppWindow(h);
            windowed[pid] = w;
            return true;
        }

        // Asks the kernel for the image path by pid, without opening the process.
        static string QueryPath(long pid)
        {
            const int chars = 1024;
            IntPtr text = Marshal.AllocHGlobal(chars * 2), info = Marshal.AllocHGlobal(24);
            try
            {
                Marshal.WriteInt64(info, 0, pid);
                Marshal.WriteInt64(info, 8, 0);
                Marshal.WriteInt16(info, 10, chars * 2); // UNICODE_STRING.MaximumLength
                Marshal.WriteIntPtr(info, 16, text);
                int needed;
                if (NtQuerySystemInformation(SystemProcessIdInformation, info, 24, out needed) != 0) return "";
                return Marshal.PtrToStringUni(text, (ushort)Marshal.ReadInt16(info, 8) / 2);
            }
            finally { Marshal.FreeHGlobal(text); Marshal.FreeHGlobal(info); }
        }

        /// <summary>Not thread-safe: call it from one place at a time.</summary>
        public static List<Proc> Read()
        {
            int needed, status;
            while ((status = NtQuerySystemInformation(SystemProcessInformation, buffer, size, out needed)) == StatusInfoLengthMismatch)
            {
                size = Math.Max(needed, size) + (1 << 18);
                Marshal.FreeHGlobal(buffer);
                buffer = Marshal.AllocHGlobal(size);
            }
            if (status != 0) throw new Win32Exception("NtQuerySystemInformation: 0x" + status.ToString("x8"));

            windowed.Clear();
            EnumWindows(onWindow, IntPtr.Zero);

            var list = new List<Proc>(400);
            var alive = new Dictionary<long, Known>();
            long now = Stopwatch.GetTimestamp();
            // Processor time (100 ns units) that all cores together had since the previous reading.
            // After a long break (the wallpaper was paused) an average would mean little, so it is skipped.
            double seconds = (now - readAt) / (double)Stopwatch.Frequency;
            double available = readAt != 0 && seconds < 10 ? seconds * 1e7 * Environment.ProcessorCount : 0;
            readAt = now;
            // Offsets below: SYSTEM_PROCESS_INFORMATION on 64-bit Windows.
            for (IntPtr e = buffer; ; )
            {
                long pid = Marshal.ReadInt64(e, 80);
                if (pid != 0) // 0 = System Idle Process
                {
                    long created = Marshal.ReadInt64(e, 32);
                    int nameBytes = (ushort)Marshal.ReadInt16(e, 56);
                    long cpuTime = Marshal.ReadInt64(e, 40) + Marshal.ReadInt64(e, 48); // user + kernel
                    double cpu = 0;
                    Known k;
                    if (!known.TryGetValue(pid, out k) || k.Created != created)
                        k = new Known { Created = created, Path = QueryPath(pid) };
                    else if (available > 0)
                        cpu = Math.Max(0, Math.Min(1, (cpuTime - k.CpuTime) / available));
                    k.CpuTime = cpuTime;
                    alive[pid] = k;
                    Window w;
                    bool hasWindow = windowed.TryGetValue((uint)pid, out w);
                    list.Add(new Proc
                    {
                        Pid = pid,
                        Name = nameBytes > 0 ? Marshal.PtrToStringUni(Marshal.ReadIntPtr(e, 64), nameBytes / 2) : "?",
                        Bytes = Marshal.ReadInt64(e, 8),
                        Window = hasWindow,
                        Title = w.Title,
                        Hung = w.Hung,
                        Cpu = cpu,
                        Path = k.Path,
                    });
                }
                int next = Marshal.ReadInt32(e, 0);
                if (next == 0) break;
                e = new IntPtr(e.ToInt64() + next);
            }
            known = alive;
            return list;
        }

        /// <summary>Share of the computer's memory in use, 0..1, or -1.</summary>
        public static double MemoryLoad()
        {
            var status = new byte[64]; // MEMORYSTATUSEX: its size, then the load in percent
            status[0] = 64;
            return GlobalMemoryStatusEx(status) ? BitConverter.ToInt32(status, 4) / 100.0 : -1;
        }

        static readonly Dictionary<string, long> received = new Dictionary<string, long>();
        static long netAt;

        /// <summary>
        /// Download speed in bytes per second, or -1. The busiest network card counts, not the sum:
        /// with a VPN or a virtual switch the same data passes through several of them.
        /// </summary>
        public static double Download()
        {
            long now = Stopwatch.GetTimestamp();
            double seconds = (now - netAt) / (double)Stopwatch.Frequency;
            bool first = netAt == 0 || seconds > 10;
            netAt = now;
            double best = 0;
            try
            {
                foreach (var card in NetworkInterface.GetAllNetworkInterfaces())
                {
                    if (card.OperationalStatus != OperationalStatus.Up || card.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;
                    long total = card.GetIPStatistics().BytesReceived, before;
                    if (received.TryGetValue(card.Id, out before) && total > before) best = Math.Max(best, (total - before) / seconds);
                    received[card.Id] = total;
                }
            }
            catch (NetworkInformationException) { return -1; }
            return first ? -1 : best;
        }

        static long idleBefore, totalBefore;

        /// <summary>Total CPU load 0..1 since the previous call, or -1 when there is nothing to compare with.</summary>
        public static double CpuLoad()
        {
            long idle, kernel, user;
            if (!GetSystemTimes(out idle, out kernel, out user)) return -1;
            long total = kernel + user; // kernel time includes idle time
            long dIdle = idle - idleBefore, dTotal = total - totalBefore;
            bool first = totalBefore == 0;
            idleBefore = idle; totalBefore = total;
            return first || dTotal <= 0 ? -1 : Math.Max(0, Math.Min(1, 1 - (double)dIdle / dTotal));
        }
    }
}

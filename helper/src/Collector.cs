using System;
using System.Collections.Generic;
using System.ComponentModel;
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
        [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr h);
        [DllImport("user32.dll", EntryPoint = "GetWindowLongW")] static extern int GetWindowLong(IntPtr h, int index);
        [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int max);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string title);
        [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attr, out int value, int size);
        [DllImport("kernel32.dll", SetLastError = true)] static extern bool GetSystemTimes(out long idle, out long kernel, out long user);
        delegate bool EnumProc(IntPtr h, IntPtr p);

        const int SystemProcessInformation = 5, SystemProcessIdInformation = 88;
        const int StatusInfoLengthMismatch = unchecked((int)0xC0000004);
        const int GWL_EXSTYLE = -20, WS_EX_TOOLWINDOW = 0x80, DWMWA_CLOAKED = 14;

        static int size = 1 << 20;
        static IntPtr buffer = Marshal.AllocHGlobal(size);
        // pid -> (creation time, path); the creation time guards against a reused pid.
        static Dictionary<long, KeyValuePair<long, string>> paths = new Dictionary<long, KeyValuePair<long, string>>();
        static readonly HashSet<uint> windowed = new HashSet<uint>();
        static readonly EnumProc onWindow = OnWindow; // kept in a field so the GC does not collect it

        // Counts the windows a person would see on the taskbar, minimised ones included.
        static bool OnWindow(IntPtr h, IntPtr p)
        {
            if (!IsWindowVisible(h) || GetWindowTextLength(h) == 0) return true;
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
            windowed.Add(pid);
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
            var alive = new Dictionary<long, KeyValuePair<long, string>>();
            // Offsets below: SYSTEM_PROCESS_INFORMATION on 64-bit Windows.
            for (IntPtr e = buffer; ; )
            {
                long pid = Marshal.ReadInt64(e, 80);
                if (pid != 0) // 0 = System Idle Process
                {
                    long created = Marshal.ReadInt64(e, 32);
                    int nameBytes = (ushort)Marshal.ReadInt16(e, 56);
                    KeyValuePair<long, string> known;
                    if (!paths.TryGetValue(pid, out known) || known.Key != created)
                        known = new KeyValuePair<long, string>(created, QueryPath(pid));
                    alive[pid] = known;
                    list.Add(new Proc
                    {
                        Pid = pid,
                        Name = nameBytes > 0 ? Marshal.PtrToStringUni(Marshal.ReadIntPtr(e, 64), nameBytes / 2) : "?",
                        Bytes = Marshal.ReadInt64(e, 8),
                        Window = windowed.Contains((uint)pid),
                        Path = known.Value,
                    });
                }
                int next = Marshal.ReadInt32(e, 0);
                if (next == 0) break;
                e = new IntPtr(e.ToInt64() + next);
            }
            paths = alive;
            return list;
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

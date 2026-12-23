# Reads the Windows process list for processpond-helper.mjs. Not meant to be run by hand.
#
# For every line on stdin it writes one JSON line on stdout:
#   [[pid, "name.exe", privateWorkingSetBytes, hasWindow 0|1, "\\Device\\HarddiskVolume3\\...\\name.exe"], ...]
# It ends when stdin closes, so it cannot outlive the helper.
#
# One NtQuerySystemInformation call returns all processes with the same memory figure
# that Task Manager shows (private working set). No admin rights needed.
# Read-only: it never opens, changes or stops another process.

$ErrorActionPreference = 'Stop'

Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

public static class PondCollector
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
    delegate bool EnumProc(IntPtr h, IntPtr p);

    const int SystemProcessInformation = 5, SystemProcessIdInformation = 88;
    const int StatusInfoLengthMismatch = unchecked((int)0xC0000004);
    const int GWL_EXSTYLE = -20, WS_EX_TOOLWINDOW = 0x80, DWMWA_CLOAKED = 14;

    static int size = 1 << 20;
    static IntPtr buffer = Marshal.AllocHGlobal(1 << 20);
    // pid -> (creation time, path); the creation time guards against a reused pid.
    static Dictionary<long, KeyValuePair<long, string>> paths = new Dictionary<long, KeyValuePair<long, string>>();
    static HashSet<uint> windowed = new HashSet<uint>();
    static readonly EnumProc onWindow = OnWindow; // kept in a field so the GC does not collect it

    // Counts the windows a person would see on the taskbar, minimised ones included.
    static bool OnWindow(IntPtr h, IntPtr p)
    {
        if (!IsWindowVisible(h) || GetWindowTextLength(h) == 0) return true;
        if ((GetWindowLong(h, GWL_EXSTYLE) & WS_EX_TOOLWINDOW) != 0) return true;
        int cloaked;
        if (DwmGetWindowAttribute(h, DWMWA_CLOAKED, out cloaked, 4) == 0 && cloaked != 0) return true;
        uint pid;
        var cls = new StringBuilder(64);
        GetClassName(h, cls, 64);
        if (cls.ToString() == "ApplicationFrameWindow")
        {
            // Store apps live inside a frame owned by ApplicationFrameHost; find the real app.
            IntPtr core = FindWindowEx(h, IntPtr.Zero, "Windows.UI.Core.CoreWindow", null);
            if (core == IntPtr.Zero) return true;
            h = core;
        }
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
            Marshal.WriteInt16(info, 10, (short)(chars * 2)); // UNICODE_STRING.MaximumLength
            Marshal.WriteIntPtr(info, 16, text);
            int needed;
            if (NtQuerySystemInformation(SystemProcessIdInformation, info, 24, out needed) != 0) return "";
            return Marshal.PtrToStringUni(text, (ushort)Marshal.ReadInt16(info, 8) / 2);
        }
        finally { Marshal.FreeHGlobal(text); Marshal.FreeHGlobal(info); }
    }

    static void AppendString(StringBuilder sb, string s)
    {
        sb.Append('"');
        foreach (char c in s)
        {
            if (c == '"' || c == '\\') sb.Append('\\').Append(c);
            else if (c < ' ' || char.IsSurrogate(c)) sb.Append("\\u").Append(((int)c).ToString("x4"));
            else sb.Append(c);
        }
        sb.Append('"');
    }

    static string Snapshot()
    {
        int needed, status;
        while ((status = NtQuerySystemInformation(SystemProcessInformation, buffer, size, out needed)) == StatusInfoLengthMismatch)
        {
            size = Math.Max(needed, size) + (1 << 18);
            Marshal.FreeHGlobal(buffer);
            buffer = Marshal.AllocHGlobal(size);
        }
        if (status != 0) throw new Exception("NtQuerySystemInformation: 0x" + status.ToString("x8"));

        windowed.Clear();
        EnumWindows(onWindow, IntPtr.Zero);

        var alive = new Dictionary<long, KeyValuePair<long, string>>();
        var sb = new StringBuilder(65536).Append('[');
        // Offsets below: SYSTEM_PROCESS_INFORMATION on 64-bit Windows.
        for (IntPtr e = buffer; ; )
        {
            long pid = Marshal.ReadInt64(e, 80);
            if (pid != 0) // 0 = System Idle Process
            {
                long created = Marshal.ReadInt64(e, 32);
                int nameBytes = (ushort)Marshal.ReadInt16(e, 56);
                string name = nameBytes > 0 ? Marshal.PtrToStringUni(Marshal.ReadIntPtr(e, 64), nameBytes / 2) : "?";
                KeyValuePair<long, string> known;
                if (!paths.TryGetValue(pid, out known) || known.Key != created)
                    known = new KeyValuePair<long, string>(created, QueryPath(pid));
                alive[pid] = known;

                if (sb.Length > 1) sb.Append(',');
                sb.Append('[').Append(pid).Append(',');
                AppendString(sb, name);
                sb.Append(',').Append(Marshal.ReadInt64(e, 8));
                sb.Append(',').Append(windowed.Contains((uint)pid) ? '1' : '0').Append(',');
                AppendString(sb, known.Value);
                sb.Append(']');
            }
            int next = Marshal.ReadInt32(e, 0);
            if (next == 0) break;
            e = new IntPtr(e.ToInt64() + next);
        }
        paths = alive;
        return sb.Append(']').ToString();
    }

    public static void Run()
    {
        if (IntPtr.Size != 8) throw new Exception("64-bit PowerShell is required");
        var input = new StreamReader(Console.OpenStandardInput());
        var output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
        output.NewLine = "\n";
        output.AutoFlush = true;
        while (input.ReadLine() != null) output.WriteLine(Snapshot());
    }
}
'@

[PondCollector]::Run()

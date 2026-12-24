using System;
using System.Collections.Generic;
using System.Diagnostics;

namespace ProcessPond
{
    /// <summary>
    /// The name people know a program by: "Google Chrome" instead of chrome.exe.
    /// It comes from the description inside the .exe. Games often leave that empty or generic,
    /// so for them the window title is used. Titles of other programs are never sent,
    /// because they can contain the names of documents or web pages. (One exception: the song and
    /// album in foobar2000's title, while the music option is on; see Classifier.)
    /// </summary>
    static class Labels
    {
        const int MaxLength = 60;

        // Descriptions left over from the tool a program was built with.
        static readonly HashSet<string> Generic = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "Electron", "BootstrapPackagedGame", "UnityPlayer", "Unity Player", "nwjs", "Application", "App", "TODO: <File description>",
        };

        static readonly Dictionary<string, string> byPath = new Dictionary<string, string>();

        /// <summary>Returns null when nothing better than the file name is known.</summary>
        public static string For(Proc p, string kind)
        {
            string label = kind == "game" ? Clean(p.Title) : null;
            if (label != null || p.Path.Length == 0) return label;
            if (!byPath.TryGetValue(p.Path, out label)) byPath[p.Path] = label = FromFile(p.Path);
            return label;
        }

        static string FromFile(string devicePath)
        {
            string file = Games.ToDrivePath(devicePath);
            if (file == null) return null;
            try
            {
                var info = FileVersionInfo.GetVersionInfo(file);
                return Clean(info.FileDescription) ?? Clean(info.ProductName);
            }
            catch (Exception) { return null; } // no access, or the file is gone
        }

        static string Clean(string s)
        {
            if (string.IsNullOrWhiteSpace(s)) return null;
            s = s.Trim();
            if (Generic.Contains(s)) return null;
            return s.Length > MaxLength ? s.Substring(0, MaxLength - 1).TrimEnd() + "…" : s;
        }
    }
}

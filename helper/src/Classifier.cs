using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;

namespace ProcessPond
{
    /// <summary>
    /// Turns the raw process list into the message the aquarium understands (wallpaper/js/data/source.js):
    ///   - system processes stay separate (each one is a speck of plankton),
    ///   - all other processes are merged by name: one program = one fish.
    /// </summary>
    class Classifier
    {
        const RegexOptions Rx = RegexOptions.IgnoreCase | RegexOptions.CultureInvariant | RegexOptions.Compiled;
        static readonly Regex Windows = new Regex(@"^\\Device\\[^\\]+\\Windows\\|\\Windows Defender\\", Rx);
        // Vendor drivers and their services (Realtek, NVIDIA...) live here; they are not part of Windows itself.
        static readonly Regex DriverStore = new Regex(@"\\DriverStore\\", Rx);

        // Keeps a program an "app" or "game" for a moment after its last window closes,
        // so a splash screen or a restarting window does not make the fish change colour.
        static readonly TimeSpan WindowGrace = TimeSpan.FromSeconds(10);
        readonly Dictionary<string, KeyValuePair<string, DateTime>> lastWindowed = new Dictionary<string, KeyValuePair<string, DateTime>>();

        /// <summary>"game" | "app" | "background" | "system" for all processes that share a name.</summary>
        static string KindOf(string name, List<Proc> members)
        {
            if (name == "explorer.exe") return "app"; // desktop and taskbar, even with no folder open
            if (members.Any(m => m.Window))
                return members.Any(m => !Windows.IsMatch(m.Path) && Games.IsGame(m.Path)) ? "game" : "app";
            bool system = members.All(m => !m.Path.Contains(@"\Device\") || (Windows.IsMatch(m.Path) && !DriverStore.IsMatch(m.Path)));
            return system ? "system" : "background";
        }

        public string Snapshot(List<Proc> list, double cpu, double memory, double download, DateTime now, bool withSong)
        {
            var groups = new Dictionary<string, List<Proc>>();
            foreach (var p in list)
            {
                string key = p.Name.ToLowerInvariant();
                List<Proc> group;
                if (!groups.TryGetValue(key, out group)) groups[key] = group = new List<Proc>();
                group.Add(p);
            }

            var sb = new StringBuilder(32768);
            long time = (long)(now - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds;
            sb.Append("{\"type\":\"snapshot\",\"time\":").Append(time);
            if (cpu >= 0) sb.Append(",\"cpu\":").Append(Number(cpu, "0.###"));
            if (memory >= 0) sb.Append(",\"mem\":").Append(Number(memory, "0.##"));
            if (download >= 0) sb.Append(",\"net\":").Append(Number(download, "0"));
            if (withSong) Song(sb, list);
            sb.Append(",\"processes\":[");
            bool first = true;
            foreach (var pair in groups)
            {
                string key = pair.Key;
                var members = pair.Value;
                string kind = KindOf(key, members);
                if (kind == "app" || kind == "game")
                {
                    lastWindowed[key] = new KeyValuePair<string, DateTime>(kind, now);
                }
                else
                {
                    KeyValuePair<string, DateTime> last;
                    if (lastWindowed.TryGetValue(key, out last))
                    {
                        if (now - last.Value < WindowGrace) kind = last.Key;
                        else lastWindowed.Remove(key);
                    }
                }

                if (kind == "system")
                {
                    foreach (var m in members) { Append(sb, first, null, m, m.Bytes, m.Cpu, false, kind, 1); first = false; }
                    continue;
                }
                // The PID shown in the tooltip: the process with a window, otherwise the biggest one.
                var main = members.OrderByDescending(m => m.Window).ThenByDescending(m => m.Bytes).First();
                Append(sb, first, key, main, members.Sum(m => m.Bytes), members.Sum(m => m.Cpu), members.Any(m => m.Hung), kind, members.Count);
                first = false;
            }
            foreach (string gone in lastWindowed.Keys.Where(k => !groups.ContainsKey(k)).ToList()) lastWindowed.Remove(gone);
            return sb.Append("]}").ToString();
        }

        // "Artist - [Album CD1 #02] Title // Guest  [foobar2000]", the standard look of its window title.
        // The album may contain brackets, so the track number is looked for first.
        static readonly Regex[] Foobar =
        {
            new Regex(@"^(?:.*? - )?\[(?<album>.+?)(?: CD\d+)? #\d+\] (?<title>.+?)(?: // .*?)?\s+\[foobar2000[^\]]*\]$"),
            new Regex(@"^(?:.*? - )?\[(?<album>.+?)(?: CD\d+)?\] (?<title>.+?)(?: // .*?)?\s+\[foobar2000[^\]]*\]$"),
        };

        /// <summary>foobar2000 tells Windows the title of a song but not its album. Only these two are passed on.</summary>
        static void Song(StringBuilder sb, List<Proc> list)
        {
            foreach (var p in list)
            {
                if (p.Title == null || !p.Name.Equals("foobar2000.exe", StringComparison.OrdinalIgnoreCase)) continue;
                var m = Foobar.Select(r => r.Match(p.Title)).FirstOrDefault(x => x.Success);
                if (m == null) continue;
                sb.Append(",\"song\":{\"title\":");
                Text(sb, m.Groups["title"].Value.Trim());
                sb.Append(",\"album\":");
                Text(sb, m.Groups["album"].Value.Trim());
                sb.Append('}');
                return;
            }
        }

        static void Append(StringBuilder sb, bool first, string id, Proc p, long bytes, double cpu, bool hung, string kind, int count)
        {
            if (!first) sb.Append(',');
            sb.Append('{');
            if (id != null) { sb.Append("\"id\":"); Text(sb, id); sb.Append(','); }
            sb.Append("\"pid\":").Append(p.Pid).Append(",\"name\":");
            Text(sb, p.Name);
            sb.Append(",\"ramMB\":").Append(Number(bytes / 1048576.0, "0.#")).Append(",\"kind\":\"").Append(kind).Append('"');
            string label = Labels.For(p, kind);
            if (label != null) { sb.Append(",\"label\":"); Text(sb, label); }
            if (cpu >= 0.0005) sb.Append(",\"cpu\":").Append(Number(Math.Min(1, cpu), "0.###"));
            if (hung) sb.Append(",\"hung\":true");
            if (id != null) sb.Append(",\"count\":").Append(count);
            sb.Append('}');
        }

        // JSON needs a decimal point whatever the Windows language is.
        static string Number(double v, string format) { return v.ToString(format, CultureInfo.InvariantCulture); }

        static void Text(StringBuilder sb, string s)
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
    }
}

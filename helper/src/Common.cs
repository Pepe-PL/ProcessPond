using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace ProcessPond
{
    /// <summary>
    /// Texts in the language of Windows. Each language is one file in wallpaper/lang, packed into the .exe;
    /// a text that is missing there is shown in English. The page reads the same files (wallpaper/js/lang.js).
    /// </summary>
    static class Language
    {
        static Dictionary<string, object> texts;

        /// <summary>For example "pl-PL".</summary>
        public static string Code { get { return CultureInfo.CurrentUICulture.Name; } }

        /// <summary>--lang de shows the texts in this language, whatever Windows uses.</summary>
        public static void Choose(string[] args)
        {
            string code = After(args, "--lang");
            try { if (code != null) Thread.CurrentThread.CurrentUICulture = new CultureInfo(code); }
            catch (CultureNotFoundException) { } // the language of Windows stays
        }

        /// <summary>The text in the chosen language. A value replaces the word in braces: T("Error: {error}", message).</summary>
        public static string T(string english, object value = null)
        {
            if (texts == null) texts = Load();
            object found;
            string text = (texts.TryGetValue(english, out found) ? found as string : null) ?? english;
            return value == null ? text : Regex.Replace(text, @"\{\w+\}", delegate { return value.ToString(); });
        }

        static Dictionary<string, object> Load()
        {
            var all = new Dictionary<string, object>();
            // "pt" first, then "pt-BR", which may change only some texts.
            var names = new List<string>();
            for (var c = CultureInfo.CurrentUICulture; c.Name != ""; c = c.Parent) names.Insert(0, c.Name.ToLowerInvariant());
            if (names.Count == 0 || names[0] == "en") return all;
            foreach (string name in names)
            {
                byte[] file = Resource("lang/" + name + ".js");
                if (file == null) continue;
                // ProcessPond.language({ ... }); with lines of comments: what is between the braces is JSON.
                string text = Regex.Replace(Encoding.UTF8.GetString(file), @"^\s*//.*$", "", RegexOptions.Multiline);
                int from = text.IndexOf("({"), to = text.LastIndexOf("})");
                try
                {
                    var one = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(text.Substring(from + 1, to - from));
                    foreach (var pair in one) all[pair.Key] = pair.Value;
                }
                catch (ArgumentException) { } // a mistake in the file: English is better than no program
            }
            return all;
        }

        /// <summary>The word that follows an option, or null.</summary>
        public static string After(string[] args, string option)
        {
            int i = Array.IndexOf(args, option);
            return i >= 0 && i + 1 < args.Length ? args[i + 1] : null;
        }

        /// <summary>A file packed into the .exe, or null.</summary>
        public static byte[] Resource(string name)
        {
            using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
            {
                if (stream == null) return null;
                using (var copy = new MemoryStream()) { stream.CopyTo(copy); return copy.ToArray(); }
            }
        }
    }

    /// <summary>Autostart = one shortcut in the user's own Startup folder (Win+R, shell:startup).</summary>
    static class Autostart
    {
        /// <summary>Name of the shortcut: the helper and the app each have their own.</summary>
        public static string Name = "ProcessPond";
        static string Link { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Startup), Name + ".lnk"); } }

        public static bool IsOn { get { return File.Exists(Link); } }

        public static void TurnOn()
        {
            Type type = Type.GetTypeFromProgID("WScript.Shell");
            dynamic shell = Activator.CreateInstance(type);
            dynamic shortcut = shell.CreateShortcut(Link);
            shortcut.TargetPath = Application.ExecutablePath;
            shortcut.Arguments = "--quiet";
            shortcut.WorkingDirectory = Path.GetDirectoryName(Application.ExecutablePath);
            shortcut.Description = "ProcessPond";
            shortcut.Save();
        }

        public static void TurnOff() { File.Delete(Link); }

        /// <summary>If autostart is on, points it at this copy: the program may have been moved.</summary>
        public static void Refresh()
        {
            try { if (IsOn) TurnOn(); }
            catch (Exception) { } // the old shortcut stays; the tray menu can fix it
        }
    }
}

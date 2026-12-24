using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace ProcessPond
{
    /// <summary>
    /// Texts in the language of Windows, or in the one chosen in the settings. Each language is one file in wallpaper/lang, packed into the .exe;
    /// a text that is missing there is shown in English. The page reads the same files (wallpaper/js/lang.js).
    /// </summary>
    static class Language
    {
        static Dictionary<string, object> texts;

        /// <summary>The language of Windows, for example "pl-PL".</summary>
        public static readonly string Windows;
        /// <summary>The language in use.</summary>
        public static string Code { get; private set; }
        /// <summary>Chosen with --lang, so the settings do not matter.</summary>
        public static bool Forced { get; private set; }

        static Language() { Code = Windows = CultureInfo.CurrentUICulture.Name; }

        /// <summary>Switches to a language such as "de"; null or a wrong code is the language of Windows.</summary>
        public static void Use(string code)
        {
            Code = Windows;
            texts = null;
            try { if (!string.IsNullOrEmpty(code)) Code = new CultureInfo(code).Name; }
            catch (CultureNotFoundException) { }
        }

        /// <summary>--lang de shows the texts in this language, whatever Windows uses.</summary>
        public static void Choose(string[] args)
        {
            string code = After(args, "--lang");
            Forced = code != null;
            Use(code);
        }

        /// <summary>Codes and names of all languages, by name. The name stands in the first line of a file: // Deutsch (German).</summary>
        public static string[][] All()
        {
            var all = new List<string[]> { new[] { "en", "English" } };
            foreach (string file in Assembly.GetExecutingAssembly().GetManifestResourceNames())
            {
                if (!file.StartsWith("lang/", StringComparison.Ordinal)) continue;
                string code = Path.GetFileNameWithoutExtension(file);
                var name = Regex.Match(Encoding.UTF8.GetString(Resource(file)), @"^\W*(\w.*?) \(");
                all.Add(new[] { code, name.Success ? name.Groups[1].Value : code });
            }
            all.Sort(delegate(string[] a, string[] b) { return string.Compare(a[1], b[1], StringComparison.InvariantCultureIgnoreCase); });
            return all.ToArray();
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
            for (var c = new CultureInfo(Code); c.Name != ""; c = c.Parent) names.Insert(0, c.Name.ToLowerInvariant());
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

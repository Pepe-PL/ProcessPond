using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Text;
using System.Web.Script.Serialization;

namespace ProcessPond
{
    /// <summary>JSON through the reader built into .NET, without its 2 MB limit (covers can be bigger).</summary>
    static class Json
    {
        static JavaScriptSerializer New() { return new JavaScriptSerializer { MaxJsonLength = int.MaxValue }; }
        public static string Write(object o) { return New().Serialize(o); }
        /// <summary>Null when the text is not a JSON object.</summary>
        public static Dictionary<string, object> Read(string text)
        {
            try { return New().DeserializeObject(text) as Dictionary<string, object>; }
            catch (ArgumentException) { return null; }
            catch (InvalidOperationException) { return null; }
        }
    }

    /// <summary>
    /// What the app remembers, in settings.json. The aquarium's own options are described in
    /// wallpaper/LivelyProperties.json (the same file Lively uses) and kept here under "page".
    /// </summary>
    class Settings
    {
        readonly string file = Path.Combine(Program.Folder, "settings.json");
        readonly Dictionary<string, object> saved;
        readonly Dictionary<string, object> described; // LivelyProperties.json
        readonly Dictionary<string, object> page;

        public Settings(string properties)
        {
            described = Json.Read(properties) ?? new Dictionary<string, object>();
            string text = "";
            try { if (File.Exists(file)) text = File.ReadAllText(file); }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            saved = Json.Read(text) ?? new Dictionary<string, object>();
            page = Get(saved, "page") as Dictionary<string, object> ?? new Dictionary<string, object>();
            saved["page"] = page;
        }

        static object Get(Dictionary<string, object> from, string key)
        {
            object value;
            return from.TryGetValue(key, out value) ? value : null;
        }

        /// <summary>Behind the icons instead of in a window.</summary>
        public bool Wallpaper
        {
            get { return (Get(saved, "mode") as string) == "wallpaper"; }
            set { saved["mode"] = value ? "wallpaper" : "window"; Save(); }
        }

        /// <summary>Code of the chosen language, null = the language of Windows.</summary>
        public string Language
        {
            get { return Get(saved, "language") as string; }
            set { saved["language"] = value; Save(); }
        }

        /// <summary>The value of Monitor for one aquarium across all of them.</summary>
        public const string AllMonitors = "all";

        /// <summary>Device name of the monitor with the wallpaper, null = the main one, or AllMonitors.</summary>
        public string Monitor
        {
            get { return Get(saved, "monitor") as string; }
            set { saved["monitor"] = value; Save(); }
        }

        /// <summary>The person has been told where the menu is when there is no window.</summary>
        public bool Told
        {
            get { return Get(saved, "told") as bool? == true; }
            set { saved["told"] = value; Save(); }
        }

        /// <summary>Place of the window; empty when not known yet.</summary>
        public Rectangle Bounds
        {
            get
            {
                var b = Get(saved, "bounds") as object[];
                try { return b != null && b.Length == 4 ? new Rectangle(Convert.ToInt32(b[0]), Convert.ToInt32(b[1]), Convert.ToInt32(b[2]), Convert.ToInt32(b[3])) : Rectangle.Empty; }
                catch (Exception) { return Rectangle.Empty; } // edited by hand
            }
        }
        public bool Maximized { get { return Get(saved, "maximized") as bool? == true; } }

        public void Place(Rectangle bounds, bool maximized)
        {
            saved["bounds"] = new object[] { bounds.X, bounds.Y, bounds.Width, bounds.Height };
            saved["maximized"] = maximized;
            Save();
        }

        /// <summary>All options of the aquarium: the saved value, or the default one.</summary>
        public Dictionary<string, object> Page()
        {
            var all = new Dictionary<string, object>();
            foreach (var pair in described)
            {
                var d = pair.Value as Dictionary<string, object>;
                if (d != null) all[pair.Key] = page.ContainsKey(pair.Key) ? page[pair.Key] : Get(d, "value");
            }
            return all;
        }

        /// <summary>False when there is no such option.</summary>
        public bool Set(string name, object value)
        {
            if (name == null || !described.ContainsKey(name)) return false;
            page[name] = value;
            Save();
            return true;
        }

        public void Reset() { page.Clear(); Save(); }

        void Save()
        {
            try
            {
                // Written beside and then swapped, so a power cut cannot leave half a file.
                string next = file + ".new";
                File.WriteAllText(next, Json.Write(saved), new UTF8Encoding(false));
                if (File.Exists(file)) File.Replace(next, file, null); else File.Move(next, file);
            }
            catch (IOException) { }                 // a full or read-only disk: the app still works
            catch (UnauthorizedAccessException) { }
        }
    }
}

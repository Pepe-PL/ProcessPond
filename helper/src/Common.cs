using System;
using System.Globalization;
using System.IO;
using System.Windows.Forms;

namespace ProcessPond
{
    /// <summary>Texts in the language of Windows: Polish or English.</summary>
    static class Language
    {
        public static readonly bool Polish = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName == "pl";
        public static string T(string pl, string en) { return Polish ? pl : en; }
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

using System;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Net.Sockets;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("ProcessPond helper")]
[assembly: AssemblyProduct("ProcessPond")]
[assembly: AssemblyDescription("Sends the list of running programs to the ProcessPond wallpaper")]
[assembly: AssemblyCopyright("© 2026 Patryk Powirski, MIT License with Commons Clause")]
[assembly: AssemblyVersion("1.0.0.0")]

namespace ProcessPond
{
    /// <summary>
    /// ProcessPond helper: an icon by the clock and a local server for the wallpaper.
    /// Start it with --quiet to skip the first-run question.
    /// </summary>
    static class Program
    {
        static readonly bool Polish = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName == "pl";
        static string T(string pl, string en) { return Polish ? pl : en; }
        const string Title = "ProcessPond";

        [STAThread]
        static void Main(string[] args)
        {
            bool quiet = Array.IndexOf(args, "--quiet") >= 0;
            bool isFirst;
            using (var mutex = new Mutex(true, "ProcessPondHelper", out isFirst))
            {
                Application.EnableVisualStyles();
                if (!isFirst)
                {
                    if (!quiet) MessageBox.Show(T("Pomocnik już działa. Jego ikona (rybka) jest przy zegarze.", "The helper is already running. Look for the fish icon by the clock."), Title);
                    return;
                }

                var server = new Server();
                try { server.Start(); }
                catch (SocketException)
                {
                    if (!quiet) MessageBox.Show(
                        T("Nie można uruchomić pomocnika, bo port " + Server.Port + " jest zajęty przez inny program.\n\nJeśli działa starsza wersja pomocnika, zamknij ją i spróbuj ponownie.",
                          "The helper cannot start because another program uses port " + Server.Port + ".\n\nIf an older helper is running, close it and try again."),
                        Title, MessageBoxButtons.OK, MessageBoxIcon.Warning);
                    return;
                }

                using (var icon = MakeTrayIcon(server))
                {
                    if (!quiet) FirstRun(icon);
                    else Autostart.Refresh();
                    Application.Run();
                    icon.Visible = false;
                }
            }
        }

        static NotifyIcon MakeTrayIcon(Server server)
        {
            var status = new ToolStripMenuItem { Enabled = false };
            var autostart = new ToolStripMenuItem(T("Uruchamiaj razem z Windowsem", "Start with Windows"));
            var exit = new ToolStripMenuItem(T("Zakończ", "Exit"));
            autostart.Click += delegate { SetAutostart(!Autostart.IsOn); };
            exit.Click += delegate { Application.Exit(); };

            var menu = new ContextMenuStrip();
            menu.Items.AddRange(new ToolStripItem[] { status, new ToolStripSeparator(), autostart, exit });
            menu.Opening += delegate
            {
                status.Text = server.LastError != null ? T("Błąd: ", "Error: ") + server.LastError
                    : server.ClientCount > 0 ? T("Połączono z tapetą", "Connected to the wallpaper")
                    : T("Czeka na tapetę", "Waiting for the wallpaper");
                autostart.Checked = Autostart.IsOn;
            };

            var icon = new NotifyIcon
            {
                Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath),
                Text = T("ProcessPond – pomocnik tapety", "ProcessPond – wallpaper helper"),
                ContextMenuStrip = menu,
                Visible = true,
            };
            // A left click opens the same menu.
            icon.MouseUp += delegate(object sender, MouseEventArgs e)
            {
                if (e.Button != MouseButtons.Left) return;
                typeof(NotifyIcon).GetMethod("ShowContextMenu", BindingFlags.Instance | BindingFlags.NonPublic).Invoke(icon, null);
            };
            return icon;
        }

        static void SetAutostart(bool on)
        {
            try { if (on) Autostart.TurnOn(); else Autostart.TurnOff(); }
            catch (Exception e)
            {
                MessageBox.Show(T("Nie udało się zmienić autostartu: ", "Could not change the autostart setting: ") + e.Message, Title, MessageBoxButtons.OK, MessageBoxIcon.Warning);
            }
        }

        /// <summary>Asks once whether to start with Windows; later the tray menu changes it.</summary>
        static void FirstRun(NotifyIcon icon)
        {
            using (var key = Registry.CurrentUser.CreateSubKey(@"Software\ProcessPond"))
            {
                if (key.GetValue("AutostartAsked") != null) { Autostart.Refresh(); return; }
                var answer = MessageBox.Show(
                    T("Pomocnik działa. Jego ikona (rybka) jest przy zegarze.\n\nUruchamiać go razem z Windowsem? Bez niego tapeta pokazuje tylko przykładowe ryby.",
                      "The helper is running. Its fish icon is by the clock.\n\nStart it with Windows? Without it the wallpaper only shows sample fish."),
                    Title, MessageBoxButtons.YesNo, MessageBoxIcon.Question);
                SetAutostart(answer == DialogResult.Yes);
                key.SetValue("AutostartAsked", 1);
            }
        }
    }

    /// <summary>Autostart = one shortcut in the user's own Startup folder (Win+R, shell:startup).</summary>
    static class Autostart
    {
        static readonly string Link = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Startup), "ProcessPond helper.lnk");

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

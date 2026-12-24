using System;
using System.Drawing;
using System.Net.Sockets;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("ProcessPond helper")]
[assembly: AssemblyProduct("ProcessPond")]
[assembly: AssemblyDescription("Sends the list of running programs to the ProcessPond wallpaper")]
[assembly: AssemblyCopyright("© 2026 Patryk Powirski, GPL-3.0")]
[assembly: AssemblyVersion("1.0.0.0")]

namespace ProcessPond
{
    /// <summary>
    /// ProcessPond helper: an icon by the clock and a local server for the wallpaper.
    /// Start it with --quiet to skip the first-run question, or with --lang de for another language.
    /// </summary>
    static class Program
    {
        static string T(string english, object value = null) { return Language.T(english, value); }
        const string Title = "ProcessPond";

        [STAThread]
        static void Main(string[] args)
        {
            bool quiet = Array.IndexOf(args, "--quiet") >= 0;
            Language.Choose(args);
            Autostart.Name = "ProcessPond helper";
            bool isFirst;
            using (var mutex = new Mutex(true, "ProcessPondHelper", out isFirst))
            {
                Application.EnableVisualStyles();
                if (!isFirst)
                {
                    if (!quiet) MessageBox.Show(T("The helper is already running. Look for the fish icon by the clock."), Title);
                    return;
                }

                var server = new Server();
                try { server.Start(); }
                catch (SocketException)
                {
                    if (!quiet) MessageBox.Show(
                        T("The helper cannot start because another program uses port {port}.\n\nIf an older helper is running, close it and try again.", Server.Port),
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
            var autostart = new ToolStripMenuItem(T("Start with Windows"));
            var exit = new ToolStripMenuItem(T("Exit"));
            autostart.Click += delegate { SetAutostart(!Autostart.IsOn); };
            exit.Click += delegate { Application.Exit(); };

            var menu = new ContextMenuStrip();
            menu.Items.AddRange(new ToolStripItem[] { status, new ToolStripSeparator(), autostart, exit });
            menu.Opening += delegate
            {
                status.Text = server.LastError != null ? T("Error: {error}", server.LastError)
                    : server.ClientCount > 0 ? T("Connected to the wallpaper")
                    : T("Waiting for the wallpaper");
                autostart.Checked = Autostart.IsOn;
            };

            var icon = new NotifyIcon
            {
                Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath),
                Text = T("ProcessPond – wallpaper helper"),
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
                MessageBox.Show(T("Could not change the autostart setting: {error}", e.Message), Title, MessageBoxButtons.OK, MessageBoxIcon.Warning);
            }
        }

        /// <summary>Asks once whether to start with Windows; later the tray menu changes it.</summary>
        static void FirstRun(NotifyIcon icon)
        {
            using (var key = Registry.CurrentUser.CreateSubKey(@"Software\ProcessPond"))
            {
                if (key.GetValue("AutostartAsked") != null) { Autostart.Refresh(); return; }
                var answer = MessageBox.Show(
                    T("The helper is running. Its fish icon is by the clock.\n\nStart it with Windows? Without it the wallpaper only shows sample fish."),
                    Title, MessageBoxButtons.YesNo, MessageBoxIcon.Question);
                SetAutostart(answer == DialogResult.Yes);
                key.SetValue("AutostartAsked", 1);
            }
        }
    }
}

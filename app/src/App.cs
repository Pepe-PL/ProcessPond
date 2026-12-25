using System;
using System.Collections.Generic;
using System.Drawing;
using System.Linq;
using System.Reflection;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Win32;

namespace ProcessPond
{
    /// <summary>
    /// Joins everything: the page with the aquarium, the window or the wallpaper it is shown in,
    /// the data, the settings and the icon by the clock.
    /// </summary>
    class App : ApplicationContext
    {
        static string T(string english, object value = null) { return Language.T(english, value); }
        const string Name = "ProcessPond";
        const string Address = "https://github.com/Pepe-PL/ProcessPond";
        static string PondPage { get { return "index.html?host=app&lang=" + Language.Code; } }
        static string OptionsPage { get { return "app/settings.html?lang=" + Language.Code; } }

        readonly SynchronizationContext ui;
        readonly Browser browser = new Browser();
        readonly Settings settings;
        readonly Feed feed;
        readonly NotifyIcon tray;
        readonly ExplorerWatch explorer;
        readonly RegisteredWaitHandle calls;
        // Twice a second: is the wallpaper covered, is it still in place. 30 times: where is the mouse.
        readonly System.Windows.Forms.Timer guard = new System.Windows.Forms.Timer { Interval = 500 };
        readonly System.Windows.Forms.Timer mouse = new System.Windows.Forms.Timer { Interval = 33 };

        View pond;              // the aquarium; it moves between the two forms
        Form place;             // PondWindow or PondWallpaper
        Form options;           // the settings window
        View optionsView;
        bool ready, moving, closing;
        bool quiet;             // started with Windows, so it should not get in the way
        bool pausedByUser, locked, covered, paused;
        Point lastMouse;
        bool mouseInside;

        PondWindow Window { get { return place as PondWindow; } }

        public App(bool quiet, EventWaitHandle called)
        {
            this.quiet = quiet;
            if (SynchronizationContext.Current == null) SynchronizationContext.SetSynchronizationContext(new WindowsFormsSynchronizationContext());
            ui = SynchronizationContext.Current;
            settings = new Settings(browser.Text("/LivelyProperties.json"));
            if (!Language.Forced) Language.Use(settings.Language);
            feed = new Feed(delegate(string json) { ui.Post(delegate { Send(json); }, null); });
            tray = MakeTray();
            explorer = new ExplorerWatch(delegate { if (settings.Wallpaper) Restart(); });
            calls = ThreadPool.RegisterWaitForSingleObject(called, delegate { ui.Post(delegate { Called(); }, null); }, null, -1, false);
            guard.Tick += delegate { Guard(); };
            mouse.Tick += delegate { Mouse(); };
            SystemEvents.DisplaySettingsChanged += DisplayChanged;
            SystemEvents.SessionSwitch += SessionSwitched;
            Autostart.Refresh();
            ui.Post(delegate { Begin(); }, null);
        }

        async void Begin()
        {
            try { Browser.PrepareLoader(); }
            catch (Exception e) { Program.Fail(e); ExitThread(); return; }
            if (Browser.Version() == null)
            {
                if (MessageBox.Show(T("ProcessPond needs Microsoft Edge WebView2, which is missing on this computer. It is a free part of Windows from Microsoft.\n\nOpen the page to download it? Start ProcessPond again after installing it."),
                    Name, MessageBoxButtons.YesNo, MessageBoxIcon.Information) == DialogResult.Yes) Program.Open("https://developer.microsoft.com/microsoft-edge/webview2/#download");
                ExitThread();
                return;
            }
            if (quiet) await DesktopIsBack(); // Windows is still starting
            if (closing) return;
            try { await Show(settings.Wallpaper); }
            catch (Exception e) { Program.Fail(e); ExitThread(); }
            quiet = false;
        }

        // ------------------------------------------------------------------ window or wallpaper
        /// <summary>Shows the aquarium in a window or as the wallpaper. The fish carry on swimming.</summary>
        async Task Show(bool wallpaper)
        {
            if (moving) return;
            moving = true;
            Form old = place;
            try
            {
                Form next = null;
                if (wallpaper)
                {
                    var area = WallpaperArea();
                    next = new PondWallpaper(area);
                    next.Show();
                    if (!Desktop.Attach(next, area))
                    {
                        next.Dispose();
                        next = null;
                        wallpaper = false;
                        Tell(T("The aquarium could not be put behind the desktop icons, so it stays in a window."));
                        if (old is PondWindow) { settings.Wallpaper = false; return; }
                    }
                }
                if (next == null)
                {
                    var window = new PondWindow(settings) { Quiet = quiet };
                    window.FormClosing += WindowClosing;
                    window.Show();
                    if (!quiet) window.Activate();
                    next = window;
                }

                if (pond == null)
                {
                    ready = false;
                    pond = await browser.Open(next, PondPage, PondWindow.Water, FromPond);
                    pond.Key = Key;
                    pond.Failed += PondFailed;
                }
                else pond.MoveTo(next);

                place = next;
                settings.Wallpaper = wallpaper;
                if (old != null) Remove(old);
                if (old is PondWallpaper) Desktop.Restore();
                covered = false;
                guard.Enabled = mouse.Enabled = wallpaper;
                SendMode();
                UpdatePause();
                SendOptions();
                if (wallpaper && !settings.Told) // once: there is no window any more, so where to look
                {
                    settings.Told = true;
                    Tell(T("The aquarium is now your wallpaper. Its menu is under the fish icon by the clock."));
                }
            }
            finally { moving = false; }
        }

        /// <summary>One aquarium across all monitors.</summary>
        bool Joined { get { return settings.Monitor == Settings.AllMonitors && Screen.AllScreens.Length > 1; } }

        /// <summary>The part of the desktop the wallpaper takes.</summary>
        Rectangle WallpaperArea()
        {
            return Joined ? Screen.AllScreens.Select(s => s.Bounds).Aggregate(Rectangle.Union) : WallpaperScreen().Bounds;
        }

        Screen WallpaperScreen()
        {
            return Screen.AllScreens.FirstOrDefault(s => s.DeviceName == settings.Monitor) ?? Screen.PrimaryScreen;
        }

        void Remove(Form form)
        {
            var window = form as PondWindow;
            if (window != null) { window.SavePlace(settings); window.FormClosing -= WindowClosing; }
            form.Dispose();
        }

        async void Switch(bool wallpaper)
        {
            if (place != null && wallpaper == !(place is PondWindow)) return;
            try { await Show(wallpaper); }
            catch (Exception e) { Program.Fail(e); }
        }

        /// <summary>Closing the window ends the program. The wallpaper has no window to close, only the icon by the clock.</summary>
        void WindowClosing(object sender, FormClosingEventArgs e)
        {
            if (closing) return;
            Window.SavePlace(settings);
            ExitThread();
        }

        /// <summary>Builds everything again after Explorer restarted or the engine stopped.</summary>
        async void Restart()
        {
            if (moving || closing) return;
            guard.Enabled = mouse.Enabled = false;
            feed.Data = feed.Music = false;
            if (pond != null) pond.Close();
            pond = null;
            ready = false;
            Form old = place;
            place = null;
            if (old != null) Remove(old);
            await DesktopIsBack();
            if (closing) return;
            try { await Show(settings.Wallpaper); }
            catch (Exception e) { Program.Fail(e); ExitThread(); }
        }

        /// <summary>Explorer needs a moment to build the desktop after it started. Waits at most 10 seconds.</summary>
        async Task DesktopIsBack()
        {
            for (int i = 0; i < 20 && !closing; i++)
            {
                await Task.Delay(500);
                if (!settings.Wallpaper || DesktopReady()) break;
            }
        }

        static bool DesktopReady()
        {
            using (var probe = new PondWallpaper(new Rectangle(-32000, -32000, 1, 1)))
            {
                probe.CreateControl();
                return Desktop.Attach(probe, new Rectangle(-32000, -32000, 1, 1));
            }
        }

        void PondFailed(bool engine)
        {
            if (engine) ui.Post(delegate { Restart(); }, null);
            else pond.Reload();
        }

        /// <summary>The program was started a second time.</summary>
        void Called()
        {
            if (Window == null) { ShowOptions(); return; }
            if (Window.WindowState == FormWindowState.Minimized) Window.WindowState = FormWindowState.Normal;
            Window.Activate();
        }

        bool Key(Keys key)
        {
            if (Window == null) return false;
            if (key == Keys.F11) FullScreen(!Window.FullScreen);
            else if (key == Keys.Escape && Window.FullScreen) FullScreen(false);
            else return false;
            return true;
        }

        void FullScreen(bool on)
        {
            if (Window == null) return;
            Window.SetFullScreen(on);
            SendMode();
        }

        // ------------------------------------------------------------------ messages
        void Send(string json) { if (ready && pond != null) pond.Send(json); }
        void Send(object message) { Send(Json.Write(message)); }
        void SendMode() { Send(new { type = "mode", window = Window != null, fullscreen = Window != null && Window.FullScreen }); }
        void SendProperty(string name, object value) { Send(new { type = "property", name, value }); }

        static bool Flag(Dictionary<string, object> message, string key)
        {
            object value;
            return message.TryGetValue(key, out value) && value is bool && (bool)value;
        }

        static string Word(Dictionary<string, object> message, string key)
        {
            object value;
            return message.TryGetValue(key, out value) ? value as string : null;
        }

        void FromPond(Dictionary<string, object> message)
        {
            switch (Word(message, "type"))
            {
                case "ready":
                    ready = true;
                    foreach (var pair in settings.Page()) SendProperty(pair.Key, pair.Value);
                    SendMode();
                    Send(new { type = "pause", paused });
                    break;
                case "data": feed.Data = Flag(message, "on"); break;
                case "music": feed.Music = Flag(message, "on"); break;
                case "wallpaper": Switch(true); break;
                case "settings": ShowOptions(); break;
                case "option":
                    string option = Word(message, "name");
                    if (option == "music" || option == "fishLabels") { SetOption(option, Flag(message, "on")); SendOptions(); }
                    break;
                case "fullscreen": FullScreen(Window != null && !Window.FullScreen); break;
            }
        }

        // ------------------------------------------------------------------ settings window
        async void ShowOptions()
        {
            if (options != null) { options.WindowState = FormWindowState.Normal; options.Activate(); return; }
            var area = Screen.FromPoint(Cursor.Position).WorkingArea;
            var form = options = new Form
            {
                Text = T("ProcessPond – settings"),
                Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath),
                BackColor = Color.FromArgb(0xe9, 0xf4, 0xf8),
                StartPosition = FormStartPosition.Manual,
                MinimumSize = new Size(380, 360),
                MaximizeBox = false,
            };
            float scale = form.DeviceDpi / 96f;
            form.Size = new Size((int)(500 * scale), Math.Min((int)(760 * scale), area.Height - 40));
            form.Location = new Point(area.X + (area.Width - form.Width) / 2, area.Y + (area.Height - form.Height) / 2);
            form.FormClosed += delegate
            {
                if (optionsView != null) optionsView.Close();
                optionsView = null;
                options = null;
            };
            form.Show();
            form.Activate();
            try
            {
                var view = await browser.Open(form, OptionsPage, form.BackColor, FromOptions);
                if (options == form) optionsView = view; else view.Close(); // closed while it was opening
            }
            catch (Exception e) { form.Close(); Program.Fail(e); }
        }

        void SetOption(string name, object value) { if (settings.Set(name, value)) SendProperty(name, value); }

        bool NamesShown { get { return settings.Page()["fishLabels"] as bool? == true; } }

        /// <summary>Another language: the menu and both pages start again with the new texts.</summary>
        void Speak(string code)
        {
            settings.Language = string.IsNullOrEmpty(code) ? null : code;
            Language.Use(code);
            var old = tray.ContextMenuStrip;
            tray.ContextMenuStrip = MakeMenu();
            old.Dispose();
            if (options != null) options.Text = T("ProcessPond – settings");
            if (optionsView != null) optionsView.Go(OptionsPage);
            if (pond == null) return;
            ready = false; // the page says when it is ready again, and then gets all its settings
            feed.Data = feed.Music = false;
            pond.Go(PondPage);
        }

        void SendOptions()
        {
            if (optionsView == null) return;
            optionsView.Send(Json.Write(new { type = "settings", version = Application.ProductVersion.Substring(0, 5), wallpaper = Window == null, autostart = Autostart.IsOn, language = settings.Language ?? "", languages = Language.All(), values = settings.Page() }));
        }

        void FromOptions(Dictionary<string, object> message)
        {
            object value;
            switch (Word(message, "type"))
            {
                case "ready": SendOptions(); break;
                case "set":
                    message.TryGetValue("value", out value);
                    SetOption(Word(message, "name"), value);
                    break;
                case "reset":
                    settings.Reset();
                    foreach (var pair in settings.Page()) SendProperty(pair.Key, pair.Value);
                    SendOptions();
                    break;
                case "mode": Switch(Flag(message, "wallpaper")); break;
                case "autostart": SetAutostart(Flag(message, "on")); SendOptions(); break;
                case "code": Program.Open(Address); break;
                // The program itself never connects to the internet: the person's own browser shows the newest version.
                case "newest": Program.Open(Address + "/releases/latest"); break;
                case "language": Speak(Word(message, "code")); break;
            }
        }

        // ------------------------------------------------------------------ pause and mouse, for the wallpaper
        void UpdatePause()
        {
            bool now = pausedByUser || locked || covered;
            if (now == paused) return;
            paused = now;
            Send(new { type = "pause", paused });
            if (pond != null) pond.Rest(paused);
        }

        void Guard()
        {
            if (moving || place == null) return;
            // Explorer takes our window along when it ends; the page inside is then lost as well.
            if (place.IsDisposed || !place.IsHandleCreated) { Restart(); return; }
            if (!Desktop.InPlace(place.Handle) && !Desktop.Attach(place, WallpaperArea())) { Restart(); return; }
            covered = Joined ? Screen.AllScreens.All(Desktop.Covered) : Desktop.Covered(WallpaperScreen());
            UpdatePause();
        }

        void Mouse()
        {
            if (paused || moving || place == null) return;
            Point p = Cursor.Position;
            if (p == lastMouse) return;
            lastMouse = p;
            var area = WallpaperArea();
            bool inside = area.Contains(p) && Desktop.UnderMouse(p);
            if (inside) Send(new { type = "pointer", x = p.X - area.X, y = p.Y - area.Y });
            else if (mouseInside) Send(new { type = "pointer" });
            mouseInside = inside;
        }

        void DisplayChanged(object o, EventArgs e)
        {
            ui.Post(delegate
            {
                if (closing || moving || !(place is PondWallpaper) || !place.IsHandleCreated) return; // Guard deals with a lost window
                if (!Desktop.Attach(place, WallpaperArea())) Restart();
            }, null);
        }

        void SessionSwitched(object o, SessionSwitchEventArgs e)
        {
            ui.Post(delegate
            {
                if (e.Reason == SessionSwitchReason.SessionLock || e.Reason == SessionSwitchReason.ConsoleDisconnect) locked = true;
                else if (e.Reason == SessionSwitchReason.SessionUnlock || e.Reason == SessionSwitchReason.ConsoleConnect) locked = false;
                else return;
                UpdatePause();
            }, null);
        }

        // ------------------------------------------------------------------ icon by the clock
        ContextMenuStrip MakeMenu()
        {
            var problem = new ToolStripMenuItem { Enabled = false, Visible = false };
            var window = new ToolStripMenuItem(T("In a window"));
            var wallpaper = new ToolStripMenuItem(T("As the wallpaper"));
            var monitors = new ToolStripMenuItem(T("Monitor"));
            var names = new ToolStripMenuItem(T("Names on the biggest fish"));
            var pause = new ToolStripMenuItem(T("Pause"));
            var change = new ToolStripMenuItem(T("Settings…"));
            var autostart = new ToolStripMenuItem(T("Start with Windows"));
            var exit = new ToolStripMenuItem(T("Exit"));
            window.Click += delegate { if (Window != null) Called(); else Switch(false); };
            wallpaper.Click += delegate { Switch(true); };
            names.Click += delegate { SetOption("fishLabels", !NamesShown); SendOptions(); };
            pause.Click += delegate { pausedByUser = !pausedByUser; UpdatePause(); };
            change.Click += delegate { ShowOptions(); };
            autostart.Click += delegate { SetAutostart(!Autostart.IsOn); SendOptions(); };
            exit.Click += delegate { ExitThread(); };

            var menu = new ContextMenuStrip();
            menu.Items.AddRange(new ToolStripItem[] { problem, window, wallpaper, monitors, new ToolStripSeparator(), names, pause, change, autostart, new ToolStripSeparator(), exit });
            menu.Opening += delegate
            {
                problem.Visible = feed.LastError != null;
                problem.Text = T("Error: {error}", feed.LastError);
                window.Checked = Window != null;
                wallpaper.Checked = place is PondWallpaper;
                names.Checked = NamesShown;
                pause.Checked = pausedByUser;
                autostart.Checked = Autostart.IsOn;
                var screens = Screen.AllScreens.OrderBy(s => s.Bounds.X).ToArray();
                monitors.Visible = screens.Length > 1;
                monitors.DropDownItems.Clear();
                for (int i = 0; i < screens.Length; i++)
                {
                    var screen = screens[i];
                    var item = new ToolStripMenuItem((i + 1) + "  (" + screen.Bounds.Width + " × " + screen.Bounds.Height + ")") { Checked = !Joined && screen.DeviceName == WallpaperScreen().DeviceName };
                    item.Click += delegate
                    {
                        settings.Monitor = screen.DeviceName;
                        if (place is PondWallpaper) DisplayChanged(null, null);
                    };
                    monitors.DropDownItems.Add(item);
                }
                var all = new ToolStripMenuItem(T("All monitors joined")) { Checked = Joined };
                all.Click += delegate
                {
                    settings.Monitor = Settings.AllMonitors;
                    if (place is PondWallpaper) DisplayChanged(null, null);
                };
                monitors.DropDownItems.Add(all);
            };

            return menu;
        }

        NotifyIcon MakeTray()
        {
            var icon = new NotifyIcon { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath), Text = Name, ContextMenuStrip = MakeMenu(), Visible = true };
            // A left click opens the same menu.
            icon.MouseUp += delegate(object sender, MouseEventArgs e)
            {
                if (e.Button != MouseButtons.Left) return;
                typeof(NotifyIcon).GetMethod("ShowContextMenu", BindingFlags.Instance | BindingFlags.NonPublic).Invoke(icon, null);
            };
            return icon;
        }

        void Tell(string text) { tray.ShowBalloonTip(8000, Name, text, ToolTipIcon.Info); }

        void SetAutostart(bool on)
        {
            try { if (on) Autostart.TurnOn(); else Autostart.TurnOff(); }
            catch (Exception e)
            {
                MessageBox.Show(T("Could not change the autostart setting: {error}", e.Message), Name, MessageBoxButtons.OK, MessageBoxIcon.Warning);
            }
        }

        // ------------------------------------------------------------------ end
        protected override void ExitThreadCore()
        {
            if (!closing)
            {
                closing = true;
                guard.Dispose();
                mouse.Dispose();
                feed.Data = feed.Music = false;
                SystemEvents.DisplaySettingsChanged -= DisplayChanged;
                SystemEvents.SessionSwitch -= SessionSwitched;
                calls.Unregister(null);
                explorer.Dispose();
                tray.Visible = false;
                if (options != null) options.Close();
                if (pond != null) pond.Close();
                bool wallpaper = place is PondWallpaper;
                if (place != null) Remove(place);
                if (wallpaper) Desktop.Restore();
            }
            base.ExitThreadCore();
        }
    }
}

using System;
using System.Drawing;
using System.Windows.Forms;

namespace ProcessPond
{
    /// <summary>The aquarium as a normal window. F11 switches full screen.</summary>
    class PondWindow : Form
    {
        public static readonly Color Water = Color.FromArgb(0x1d, 0x5f, 0x8c); // like the page, so nothing flashes
        Rectangle before;
        bool wasMaximized;

        public PondWindow(Settings settings)
        {
            Text = "ProcessPond";
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            BackColor = Water;
            MinimumSize = new Size(480, 320);
            var b = settings.Bounds;
            bool onScreen = false; // the monitor it was on may be gone
            foreach (var s in Screen.AllScreens) onScreen |= s.WorkingArea.IntersectsWith(Rectangle.Inflate(b, -40, -40));
            if (b.Width >= MinimumSize.Width && b.Height >= MinimumSize.Height && onScreen)
            {
                StartPosition = FormStartPosition.Manual;
                Bounds = b;
            }
            else
            {
                StartPosition = FormStartPosition.CenterScreen;
                var area = Screen.PrimaryScreen.WorkingArea;
                Size = new Size(area.Width * 2 / 3, area.Height * 3 / 4);
            }
            if (settings.Maximized) WindowState = FormWindowState.Maximized;
        }

        /// <summary>The window appears without taking the keyboard from the program in use.</summary>
        public bool Quiet;
        protected override bool ShowWithoutActivation { get { return Quiet; } }

        public bool FullScreen { get; private set; }

        public void SetFullScreen(bool on)
        {
            if (on == FullScreen) return;
            if (on)
            {
                wasMaximized = WindowState == FormWindowState.Maximized;
                before = wasMaximized ? RestoreBounds : Bounds;
                FullScreen = true;
                var screen = Screen.FromControl(this).Bounds;
                WindowState = FormWindowState.Normal; // a maximised window would stop at the taskbar
                FormBorderStyle = FormBorderStyle.None;
                Bounds = screen;
            }
            else
            {
                FullScreen = false;
                FormBorderStyle = FormBorderStyle.Sizable;
                Bounds = before;
                if (wasMaximized) WindowState = FormWindowState.Maximized;
            }
        }

        public void SavePlace(Settings settings)
        {
            if (FullScreen) settings.Place(before, wasMaximized);
            else settings.Place(WindowState == FormWindowState.Normal ? Bounds : RestoreBounds, WindowState == FormWindowState.Maximized);
        }
    }

    /// <summary>The aquarium as the wallpaper: a bare window that Desktop.Attach puts behind the icons.</summary>
    class PondWallpaper : Form
    {
        public PondWallpaper(Rectangle screen)
        {
            Text = "ProcessPond";
            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.Manual;
            BackColor = PondWindow.Water;
            Bounds = screen;
        }

        protected override bool ShowWithoutActivation { get { return true; } }

        protected override CreateParams CreateParams
        {
            get
            {
                var p = base.CreateParams;
                p.ExStyle |= 0x08000000 | 0x80; // never active, not in Alt+Tab
                return p;
            }
        }
    }

    /// <summary>Learns that Explorer has started again: it then sends "TaskbarCreated" to every top window.</summary>
    class ExplorerWatch : NativeWindow, IDisposable
    {
        [System.Runtime.InteropServices.DllImport("user32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
        static extern int RegisterWindowMessage(string name);
        readonly int created = RegisterWindowMessage("TaskbarCreated");
        readonly Action restarted;

        public ExplorerWatch(Action restarted) { this.restarted = restarted; CreateHandle(new CreateParams { Caption = "" }); }
        protected override void WndProc(ref Message m)
        {
            if (m.Msg == created) restarted();
            base.WndProc(ref m);
        }
        public void Dispose() { DestroyHandle(); }
    }
}

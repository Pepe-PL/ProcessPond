using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;

namespace ProcessPond
{
    /// <summary>
    /// Puts a window between the desktop picture and the desktop icons.
    ///
    /// The desktop belongs to a window called Progman. Message 0x052C makes it draw the picture in a
    /// window of its own (WorkerW), which leaves room for ours in front of it. Windows has two layouts:
    ///   raised  (Windows 11 24H2 and newer)   Progman > [icons, OURS, WorkerW with the picture]
    ///   classic (Windows 10, older 11)        WorkerW with the icons, WorkerW > [OURS]
    /// This is not an official feature, so every step can fail; then the aquarium stays in a window.
    /// </summary>
    static class Desktop
    {
        delegate bool EnumProc(IntPtr h, IntPtr p);
        [StructLayout(LayoutKind.Sequential)] struct Rect { public int Left, Top, Right, Bottom; }
        [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr p);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindow(string cls, string title);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string title);
        [DllImport("user32.dll")] static extern IntPtr SendMessageTimeout(IntPtr h, uint msg, IntPtr w, IntPtr l, uint flags, uint ms, out IntPtr result);
        [DllImport("user32.dll")] static extern IntPtr SetParent(IntPtr h, IntPtr parent);
        [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint kind);
        [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint kind);
        [DllImport("user32.dll", EntryPoint = "GetWindowLongW")] static extern int GetWindowLong(IntPtr h, int index);
        [DllImport("user32.dll", EntryPoint = "SetWindowLongW")] static extern int SetWindowLong(IntPtr h, int index, int value);
        [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int height, uint flags);
        [DllImport("user32.dll")] static extern bool SetLayeredWindowAttributes(IntPtr h, uint key, byte alpha, uint flags);
        [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out Rect r);
        [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
        [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
        [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int max);
        [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr h);
        [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point p);
        [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attr, out int value, int size);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool SystemParametersInfo(uint action, uint p, string value, uint flags);

        const int Style = -16, ExStyle = -20, Child = 0x40000000, Popup = unchecked((int)0x80000000);
        const int Layered = 0x80000, NoRedirection = 0x200000, Transparent = 0x20, ToolWindow = 0x80;
        const uint NoActivate = 0x10, Previous = 3, Parent = 1;

        /// <summary>Puts the form behind the icons, over the given part of the screen. False when it did not work.</summary>
        public static bool Attach(Form form, Rectangle screen)
        {
            IntPtr parent, icons, progman = FindWindow("Progman", null), unused;
            if (progman == IntPtr.Zero) return false; // Explorer is not running (yet)
            SendMessageTimeout(progman, 0x052C, (IntPtr)0xD, (IntPtr)1, 0, 1000, out unused);

            bool raised = (GetWindowLong(progman, ExStyle) & NoRedirection) != 0;
            if (raised)
            {
                parent = progman;
                icons = FindWindowEx(progman, IntPtr.Zero, "SHELLDLL_DefView", null);
                if (icons == IntPtr.Zero) return false;
            }
            else
            {
                parent = icons = IntPtr.Zero;
                EnumWindows(delegate(IntPtr h, IntPtr p)
                {
                    if (FindWindowEx(h, IntPtr.Zero, "SHELLDLL_DefView", null) != IntPtr.Zero) parent = FindWindowEx(IntPtr.Zero, h, "WorkerW", null);
                    return parent == IntPtr.Zero;
                }, IntPtr.Zero);
                if (parent == IntPtr.Zero) return false;
            }

            IntPtr own = form.Handle;
            SetWindowLong(own, Style, (GetWindowLong(own, Style) & ~Popup) | Child);
            if (raised)
            {
                // Children of the raised desktop are only drawn when they are "layered".
                SetWindowLong(own, ExStyle, GetWindowLong(own, ExStyle) | Layered);
                SetLayeredWindowAttributes(own, 0, 255, 2);
            }
            SetParent(own, parent);
            if (GetAncestor(own, Parent) != parent) return false;
            Rect origin; // a child is placed relative to its parent, which begins at the leftmost monitor
            GetWindowRect(parent, out origin);
            return SetWindowPos(own, icons, screen.X - origin.Left, screen.Y - origin.Top, screen.Width, screen.Height, NoActivate);
        }

        /// <summary>False when Windows closed our window (Explorer restarted) or put the desktop picture over it.</summary>
        public static bool InPlace(IntPtr own)
        {
            if (!IsWindow(own)) return false;
            IntPtr parent = GetAncestor(own, Parent);
            if (parent == IntPtr.Zero || !IsWindow(parent)) return false;
            for (IntPtr h = GetWindow(own, Previous); h != IntPtr.Zero; h = GetWindow(h, Previous))
                if (Class(h) == "WorkerW") return false;
            return true;
        }

        /// <summary>Makes Windows draw its own wallpaper again.</summary>
        public static void Restore() { SystemParametersInfo(0x14, 0, null, 0); }

        /// <summary>True when a game, a film or a maximised window covers the whole monitor, so nobody can see the wallpaper.</summary>
        public static bool Covered(Screen screen)
        {
            bool covered = false;
            Rectangle area = screen.WorkingArea;
            EnumWindows(delegate(IntPtr h, IntPtr p)
            {
                if (!IsWindowVisible(h) || IsIconic(h) || GetWindowTextLength(h) == 0) return true;
                // Overlays of graphics cards and chat programs cover the screen too, but can be seen through.
                if ((GetWindowLong(h, ExStyle) & (Transparent | ToolWindow)) != 0) return true;
                int cloaked;
                if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true; // on another virtual desktop
                Rect r;
                if (!GetWindowRect(h, out r) || r.Left > area.Left || r.Top > area.Top || r.Right < area.Right || r.Bottom < area.Bottom) return true;
                string cls = Class(h);
                if (cls == "Progman" || cls == "WorkerW") return true;
                covered = true;
                return false;
            }, IntPtr.Zero);
            return covered;
        }

        /// <summary>True when the mouse is over the bare desktop or its icons, not over another window.</summary>
        public static bool UnderMouse(Point mouse)
        {
            IntPtr top = GetAncestor(WindowFromPoint(mouse), 2);
            string cls = top == IntPtr.Zero ? "" : Class(top);
            return cls == "Progman" || cls == "WorkerW";
        }

        static string Class(IntPtr h)
        {
            var s = new StringBuilder(64);
            GetClassName(h, s, 64);
            return s.ToString();
        }
    }
}

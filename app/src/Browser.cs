using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

namespace ProcessPond
{
    /// <summary>
    /// WebView2, the browser engine built into Windows. It shows the pages packed into the .exe and
    /// nothing else: every request is answered from memory, and no other address can be opened.
    /// </summary>
    class Browser
    {
        // ".invalid" never exists on the internet, so a mistake here could not reach anybody.
        public const string Home = "https://processpond.invalid/";

        // The engine likes to download its own updates, lists and experiments; none of that is needed here.
        // The last option makes every address unknown to it. One connection stays: when it starts, its
        // sign-in part asks Microsoft for settings, and nothing we tried turns that off.
        const string Quiet = "--disable-background-networking --disable-component-update --disable-domain-reliability --disable-sync --no-pings --host-resolver-rules=\"MAP * ~NOTFOUND\"";

        readonly Dictionary<string, byte[]> files = new Dictionary<string, byte[]>();
        CoreWebView2Environment environment;

        /// <summary>Version of WebView2 on this computer, or null when it is missing.</summary>
        public static string Version()
        {
            try { return CoreWebView2Environment.GetAvailableBrowserVersionString(); }
            catch (WebView2RuntimeNotFoundException) { return null; }
        }

        public Browser()
        {
            using (var zip = new ZipArchive(new MemoryStream(Language.Resource("pages.zip"))))
                foreach (var entry in zip.Entries)
                    using (var from = entry.Open())
                    using (var to = new MemoryStream()) { from.CopyTo(to); files["/" + entry.FullName] = to.ToArray(); }
        }

        public string Text(string path) { return new StreamReader(new MemoryStream(files[path])).ReadToEnd(); }

        /// <summary>The small native part of WebView2 has to be a file on the disk.</summary>
        public static void PrepareLoader()
        {
            byte[] loader = Language.Resource("WebView2Loader.dll");
            string file = Path.Combine(Program.Folder, "WebView2Loader.dll");
            if (!File.Exists(file) || !File.ReadAllBytes(file).SequenceEqual(loader)) File.WriteAllBytes(file, loader);
            CoreWebView2Environment.SetLoaderDllFolderPath(Program.Folder);
        }

        /// <summary>Opens a page inside the window of a form. The page's messages go to `received`.</summary>
        public async Task<View> Open(Form form, string page, Color background, Action<Dictionary<string, object>> received)
        {
            if (environment == null)
                environment = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Program.Folder, "WebView2"),
                    new CoreWebView2EnvironmentOptions(Quiet, Language.Windows) { IsCustomCrashReportingEnabled = true }); // crash reports are not sent
            var controller = await environment.CreateCoreWebView2ControllerAsync(form.Handle);
            controller.DefaultBackgroundColor = background;
            var web = controller.CoreWebView2;
            var s = web.Settings;
            s.AreDefaultContextMenusEnabled = s.AreDevToolsEnabled = s.IsStatusBarEnabled = s.IsZoomControlEnabled = false;
            s.AreBrowserAcceleratorKeysEnabled = s.IsPinchZoomEnabled = s.IsSwipeNavigationEnabled = false;
            s.IsGeneralAutofillEnabled = s.IsPasswordAutosaveEnabled = false;
            s.IsReputationCheckingRequired = false; // SmartScreen would ask Microsoft about pages that never leave this file

            web.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All);
            web.WebResourceRequested += delegate(object o, CoreWebView2WebResourceRequestedEventArgs e) { e.Response = Answer(e.Request.Uri); };
            web.NavigationStarting += delegate(object o, CoreWebView2NavigationStartingEventArgs e) { e.Cancel = !e.Uri.StartsWith(Home, StringComparison.Ordinal); };
            web.NewWindowRequested += delegate(object o, CoreWebView2NewWindowRequestedEventArgs e) { e.Handled = true; };
            web.PermissionRequested += delegate(object o, CoreWebView2PermissionRequestedEventArgs e) { e.State = CoreWebView2PermissionState.Deny; };
            web.WebMessageReceived += delegate(object o, CoreWebView2WebMessageReceivedEventArgs e)
            {
                var message = e.Source.StartsWith(Home, StringComparison.Ordinal) ? Json.Read(e.WebMessageAsJson) : null;
                if (message != null) received(message);
            };
            var view = new View(controller, form);
            view.Go(page);
            return view;
        }

        CoreWebView2WebResourceResponse Answer(string address)
        {
            byte[] body;
            Uri uri = new Uri(address);
            string path = uri.AbsolutePath;
            // The languages are apart from the other pages, because the app itself reads them too.
            if (!files.TryGetValue(path, out body) && path.StartsWith("/lang/", StringComparison.Ordinal)) body = Language.Resource(path.Substring(1));
            if (!address.StartsWith(Home, StringComparison.Ordinal) || body == null)
                return environment.CreateWebResourceResponse(null, 404, "Not Found", "");
            string type;
            switch (Path.GetExtension(path))
            {
                case ".html": type = "text/html; charset=utf-8"; break;
                case ".js": type = "text/javascript; charset=utf-8"; break;
                case ".css": type = "text/css; charset=utf-8"; break;
                case ".json": type = "application/json; charset=utf-8"; break;
                case ".svg": type = "image/svg+xml"; break;
                case ".png": type = "image/png"; break;
                default: type = "text/plain; charset=utf-8"; break;
            }
            return environment.CreateWebResourceResponse(new MemoryStream(body), 200, "OK", "Content-Type: " + type + "\r\nCache-Control: no-store");
        }
    }

    /// <summary>One page on the screen. It can move from one form to another without starting again.</summary>
    class View
    {
        readonly CoreWebView2Controller controller;
        Form form;

        /// <summary>F11 and Escape, pressed while the page has the keyboard. Returns true when it used the key.</summary>
        public Func<Keys, bool> Key;
        /// <summary>The engine stopped (true) or only the page did (false).</summary>
        public event Action<bool> Failed;

        public View(CoreWebView2Controller controller, Form form)
        {
            this.controller = controller;
            controller.AcceleratorKeyPressed += delegate(object o, CoreWebView2AcceleratorKeyPressedEventArgs e)
            {
                if (Key != null && e.KeyEventKind == CoreWebView2KeyEventKind.KeyDown && e.PhysicalKeyStatus.WasKeyDown == 0) e.Handled = Key((Keys)e.VirtualKey);
            };
            controller.CoreWebView2.ProcessFailed += delegate(object o, CoreWebView2ProcessFailedEventArgs e)
            {
                bool engine = e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited;
                bool page = e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited;
                if ((engine || page) && Failed != null) Failed(engine);
            };
            Attach(form);
        }

        void Attach(Form to)
        {
            form = to;
            form.Resize += Fit;
            form.Move += Moved;
            form.Activated += Focus;
            Fit(null, null);
        }

        public void MoveTo(Form to)
        {
            Detach();
            controller.ParentWindow = to.Handle;
            Attach(to);
        }

        void Detach() { form.Resize -= Fit; form.Move -= Moved; form.Activated -= Focus; }

        void Fit(object o, EventArgs e)
        {
            // A minimised window: the page learns that it is hidden and stops drawing.
            bool visible = form.WindowState != FormWindowState.Minimized;
            if (visible) controller.Bounds = form.ClientRectangle;
            if (controller.IsVisible != visible) controller.IsVisible = visible;
        }
        void Moved(object o, EventArgs e) { controller.NotifyParentWindowPositionChanged(); }
        void Focus(object o, EventArgs e) { controller.MoveFocus(CoreWebView2MoveFocusReason.Programmatic); }

        public void Send(string json) { controller.CoreWebView2.PostWebMessageAsJson(json); }
        /// <summary>While the wallpaper is paused the engine may give memory back to other programs.</summary>
        public void Rest(bool on) { controller.CoreWebView2.MemoryUsageTargetLevel = on ? CoreWebView2MemoryUsageTargetLevel.Low : CoreWebView2MemoryUsageTargetLevel.Normal; }
        /// <summary>Opens another page, or the same one in another language.</summary>
        public void Go(string page) { controller.CoreWebView2.Navigate(Browser.Home + page); }
        public void Reload() { controller.CoreWebView2.Reload(); }
        public void Close()
        {
            Detach();
            try { controller.Close(); }
            catch (Exception) { } // the engine or the window is already gone
        }
    }
}

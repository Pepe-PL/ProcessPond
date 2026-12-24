using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("ProcessPond")]
[assembly: AssemblyProduct("ProcessPond")]
[assembly: AssemblyDescription("An aquarium where every fish is a running program")]
[assembly: AssemblyCopyright("© 2026 Patryk Powirski, GPL-3.0")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: TargetFramework(".NETFramework,Version=v4.6.2")]

namespace ProcessPond
{
    /// <summary>
    /// The ProcessPond app: the aquarium in a window or behind the desktop icons, in one file.
    ///   --quiet          started with Windows: no window is brought to the front
    ///   --data FOLDER    keep settings somewhere else (for tests, or on a USB stick)
    ///   --lang en        texts in this language (en or pl) instead of the one Windows uses
    /// </summary>
    static class Program
    {
        const string Name = "ProcessPondApp";
        /// <summary>Settings, the browser's own files and the WebView2 loader.</summary>
        public static string Folder;

        [DllImport("user32.dll")] static extern bool AllowSetForegroundWindow(int pid);

        [STAThread]
        static void Main(string[] args)
        {
            bool quiet = Array.IndexOf(args, "--quiet") >= 0;
            string data = After(args, "--data"), language = After(args, "--lang");
            if (language == "en" || language == "pl") Thread.CurrentThread.CurrentUICulture = new CultureInfo(language);
            Folder = data != null ? Path.GetFullPath(data)
                : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "ProcessPond");

            bool isFirst;
            using (var mutex = new Mutex(true, Name, out isFirst))
            using (var called = new EventWaitHandle(false, EventResetMode.AutoReset, Name + ".Show"))
            {
                if (!isFirst)
                {
                    if (quiet) return;
                    AllowSetForegroundWindow(-1); // the running one may come to the front
                    called.Set();
                    return;
                }
                AppDomain.CurrentDomain.AssemblyResolve += delegate(object o, ResolveEventArgs e) { return Embedded(new AssemblyName(e.Name).Name); };
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Application.ThreadException += delegate(object o, ThreadExceptionEventArgs e) { Fail(e.Exception); Application.Exit(); };
                try { Run(quiet, called); }
                catch (Exception e) { Fail(e); }
            }
        }

        /// <summary>The word that follows an option, or null.</summary>
        static string After(string[] args, string option)
        {
            int i = Array.IndexOf(args, option);
            return i >= 0 && i + 1 < args.Length ? args[i + 1] : null;
        }

        // Apart from Main, so that nothing asks for the WebView2 library before it can be found.
        [MethodImpl(MethodImplOptions.NoInlining)]
        static void Run(bool quiet, EventWaitHandle called)
        {
            Directory.CreateDirectory(Folder);
            using (var app = new App(quiet, called)) Application.Run(app);
        }

        /// <summary>The WebView2 library travels inside the .exe.</summary>
        static Assembly Embedded(string name)
        {
            byte[] bytes = Resource(name + ".dll");
            return bytes == null ? null : Assembly.Load(bytes);
        }

        public static byte[] Resource(string name)
        {
            using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
            {
                if (stream == null) return null;
                using (var copy = new MemoryStream()) { stream.CopyTo(copy); return copy.ToArray(); }
            }
        }

        public static void Fail(Exception e)
        {
            MessageBox.Show(Language.T("ProcessPond nie może działać dalej:\n\n", "ProcessPond cannot continue:\n\n") + e.Message, "ProcessPond", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }

        /// <summary>Opens a web page in the person's own browser.</summary>
        public static void Open(string address)
        {
            try { Process.Start(address); }
            catch (Exception) { } // no browser set
        }
    }
}

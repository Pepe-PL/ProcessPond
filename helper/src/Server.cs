using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Threading;

namespace ProcessPond
{
    /// <summary>
    /// Local WebSocket server that only sends. It listens on 127.0.0.1 and accepts only local pages,
    /// so a website open in your browser cannot read the process list.
    /// While no wallpaper is connected (or it is paused) no process data is collected.
    /// </summary>
    class Server
    {
        public const int Port = 17865; // keep in sync with wallpaper/js/data/ws-source.js
        const int IntervalMs = 2000;

        readonly TcpListener listener = new TcpListener(IPAddress.Loopback, Port);
        readonly List<TcpClient> clients = new List<TcpClient>(); // also the lock
        readonly Classifier classifier = new Classifier();
        readonly Timer timer;
        int busy;

        public Server() { timer = new Timer(delegate { Poll(); }); }

        public int ClientCount { get { lock (clients) return clients.Count; } }

        /// <summary>Throws SocketException when the port is taken.</summary>
        public void Start()
        {
            listener.Server.ExclusiveAddressUse = true;
            listener.Start();
            Run(delegate
            {
                while (true)
                {
                    TcpClient client;
                    try { client = listener.AcceptTcpClient(); }
                    catch (SocketException) { Thread.Sleep(100); continue; }
                    Run(delegate { Serve(client); });
                }
            });
        }

        static void Run(ThreadStart work) { new Thread(work, 256 * 1024) { IsBackground = true }.Start(); }

        /// <summary>
        /// Browsers always send the page's origin with a WebSocket request and pages cannot fake it.
        ///   https://(hash).localhost   Lively (WebView2)
        ///   localfolder://...          Lively (CefSharp)
        ///   file://                    index.html opened from disk
        ///   http://localhost:8787      tools/serve.mjs
        /// "null" (e.g. a sandboxed frame on any website) and everything else is refused.
        /// </summary>
        static bool OriginAllowed(string origin)
        {
            if (string.IsNullOrEmpty(origin)) return false;
            if (origin == "file://" || origin.StartsWith("localfolder://", StringComparison.Ordinal)) return true;
            Uri uri;
            if (!Uri.TryCreate(origin, UriKind.Absolute, out uri)) return false;
            if (uri.Scheme != "http" && uri.Scheme != "https") return false;
            string host = uri.Host.ToLowerInvariant();
            return host == "localhost" || host == "127.0.0.1" || host.EndsWith(".localhost", StringComparison.Ordinal);
        }

        void Serve(TcpClient client)
        {
            bool joined = false;
            try
            {
                client.NoDelay = true;
                client.ReceiveTimeout = 5000; // only for the greeting
                client.SendTimeout = 3000;    // a wallpaper that stopped reading is dropped
                var stream = client.GetStream();

                var headers = ReadHeaders(stream);
                string key, origin;
                headers.TryGetValue("sec-websocket-key", out key);
                headers.TryGetValue("origin", out origin);
                if (string.IsNullOrEmpty(key) || !OriginAllowed(origin))
                {
                    Write(stream, "HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
                    return;
                }
                string accept;
                using (var sha = SHA1.Create())
                    accept = Convert.ToBase64String(sha.ComputeHash(Encoding.ASCII.GetBytes(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")));
                Write(stream, "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + accept + "\r\n\r\n");

                client.ReceiveTimeout = 0;
                lock (clients)
                {
                    clients.Add(client);
                    joined = true;
                    timer.Change(0, IntervalMs);
                }

                // The wallpaper never sends messages, so the only frame that can arrive is "close".
                var buffer = new byte[256];
                int n;
                while ((n = stream.Read(buffer, 0, buffer.Length)) > 0)
                {
                    if ((buffer[0] & 0x0f) != 8) continue;
                    lock (clients) stream.Write(new byte[] { 0x88, 0 }, 0, 2);
                    break;
                }
            }
            catch (IOException) { }
            catch (ObjectDisposedException) { }
            catch (InvalidOperationException) { }
            finally
            {
                if (joined) Drop(client);
                client.Close();
            }
        }

        void Drop(TcpClient client)
        {
            lock (clients)
            {
                clients.Remove(client);
                if (clients.Count == 0) timer.Change(Timeout.Infinite, Timeout.Infinite);
            }
        }

        static void Write(Stream stream, string text)
        {
            byte[] b = Encoding.ASCII.GetBytes(text);
            stream.Write(b, 0, b.Length);
        }

        static Dictionary<string, string> ReadHeaders(Stream stream)
        {
            var bytes = new List<byte>(1024);
            while (true)
            {
                int b = stream.ReadByte();
                if (b < 0 || bytes.Count > 16384) throw new IOException("bad request");
                bytes.Add((byte)b);
                int n = bytes.Count;
                if (b == '\n' && n >= 4 && bytes[n - 2] == '\r' && bytes[n - 3] == '\n' && bytes[n - 4] == '\r') break;
            }
            var headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            foreach (string line in Encoding.ASCII.GetString(bytes.ToArray()).Split(new[] { "\r\n" }, StringSplitOptions.RemoveEmptyEntries))
            {
                int colon = line.IndexOf(':');
                if (colon > 0) headers[line.Substring(0, colon).Trim()] = line.Substring(colon + 1).Trim();
            }
            return headers;
        }

        static byte[] TextFrame(string text)
        {
            byte[] body = Encoding.UTF8.GetBytes(text);
            int n = body.Length;
            byte[] head = n < 126 ? new byte[] { 0x81, (byte)n }
                : n < 65536 ? new byte[] { 0x81, 126, (byte)(n >> 8), (byte)n }
                : new byte[] { 0x81, 127, 0, 0, 0, 0, (byte)(n >> 24), (byte)(n >> 16), (byte)(n >> 8), (byte)n };
            var frame = new byte[head.Length + n];
            head.CopyTo(frame, 0);
            body.CopyTo(frame, head.Length);
            return frame;
        }

        void Poll()
        {
            if (Interlocked.Exchange(ref busy, 1) == 1) return; // the previous round is still running
            try
            {
                if (ClientCount == 0) return;
                byte[] frame = TextFrame(classifier.Snapshot(Collector.Read(), Collector.CpuLoad(), Collector.MemoryLoad(), Collector.Download(), DateTime.UtcNow));
                lock (clients)
                {
                    foreach (var client in clients)
                    {
                        try { client.GetStream().Write(frame, 0, frame.Length); }
                        catch (Exception) { client.Close(); } // its own thread then removes it from the list
                    }
                }
            }
            catch (Exception e) { LastError = e.Message; } // try again in the next round
            finally { Interlocked.Exchange(ref busy, 0); }
        }

        /// <summary>Shown in the tray menu, so a problem is not silent.</summary>
        public volatile string LastError;
    }
}

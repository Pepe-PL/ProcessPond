using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace ProcessPond
{
    /// <summary>
    /// Is this program a game? Any one of these is enough:
    ///   1. it lives in a game shop's folder (Steam, Epic, GOG...) or in one named Games or Gry,
    ///   2. files of a game engine lie next to it, or a game shop left its own files in its folder
    ///      or a few folders above, wherever it is installed,
    ///   3. Windows itself lists it as a game (the Game Bar's list in the registry).
    /// Whatever this misses, the user corrects in the wallpaper's settings (see wallpaper/js/main.js).
    /// Read-only: it lists the program's folders once and reads one registry key.
    /// </summary>
    static class Games
    {
        const RegexOptions Rx = RegexOptions.IgnoreCase | RegexOptions.CultureInvariant | RegexOptions.Compiled;

        // Shop folders, and the plain names people give to a folder with games.
        static readonly Regex ShopFolder = new Regex(@"\\(steamapps\\common|Epic Games|GOG Galaxy\\Games|GOG Games|XboxGames|Riot Games|EA Games|Ubisoft Game Launcher\\games|GOG|Games|Gry)\\", Rx);
        // Unreal Engine games: ...\Binaries\Win64\Game.exe
        static readonly Regex Unreal = new Regex(@"\\Binaries\\Win(64|32|GDK)[^\\]*\\[^\\]+$", Rx);
        // Launchers, tools and game editors that would match the rules but are not games.
        static readonly Regex NotAGame = new Regex(
            @"\\(Launcher|_?Redist|Epic Online Services|DirectXRedist|Riot Client|SteamVR|wallpaper_engine|Blender|Steamworks Shared|Unity\\Hub|Engine\\Binaries)\\" +
            @"|\\Ubisoft Game Launcher\\[^\\]+$" +
            @"|(crash|launcher|helper|redist|setup|unins)[^\\]*$", Rx);

        // Files that lie next to a game's .exe.
        static readonly HashSet<string> EngineFiles = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "UnityPlayer.dll", "GameAssembly.dll",                       // Unity
            "data.win",                                                  // GameMaker
            "MonoGame.Framework.dll", "FNA.dll",                         // MonoGame, FNA
            "renpy", "love.dll",                                         // Ren'Py, LÖVE
            "CrySystem.dll",                                             // CryEngine
            "fmod.dll", "fmodex.dll", "fmodex64.dll", "fmodstudio.dll",  // sound and video libraries made for games
            "binkw32.dll", "binkw64.dll", "bink2w32.dll", "bink2w64.dll",
            "steam_api.dll", "steam_api64.dll",                          // Steam SDK
            "Galaxy.dll", "Galaxy64.dll",                                // GOG SDK
        };
        // Files and folders that game shops leave in the game's main folder, which may be a few levels up:
        // Epic, GOG, Xbox / Microsoft Store, Ubisoft.
        static readonly Regex ShopFiles = new Regex(@"^(\.egstore|goggame-\d+\.\w+|MicrosoftGame\.config|uplay_install\.\w+)$", Rx);
        const int LevelsUp = 4;

        static readonly Dictionary<string, bool> byFiles = new Dictionary<string, bool>(); // folders are listed only once per program
        static HashSet<string> known = new HashSet<string>();
        static DateTime readAt = DateTime.MinValue;

        public static bool IsGame(string devicePath)
        {
            if (devicePath.Length == 0 || NotAGame.IsMatch(devicePath)) return false;
            if (ShopFolder.IsMatch(devicePath) || Unreal.IsMatch(devicePath)) return true;
            bool found;
            if (!byFiles.TryGetValue(devicePath, out found)) byFiles[devicePath] = found = HasGameFiles(devicePath);
            if (found) return true;
            // Windows adds a game to its list some time after the first start, so look again now and then.
            if ((DateTime.UtcNow - readAt).TotalSeconds > 60) ReadWindowsList();
            return known.Contains(Tail(devicePath));
        }

        static bool HasGameFiles(string devicePath)
        {
            string file = ToDrivePath(devicePath);
            if (file == null) return false;
            string name = Path.GetFileNameWithoutExtension(file), folder = Path.GetDirectoryName(file);
            if (Names(folder).Any(n => EngineFiles.Contains(n) || ShopFiles.IsMatch(n) ||
                n.Equals(name + "_Data", StringComparison.OrdinalIgnoreCase) ||   // Unity, also old versions without UnityPlayer.dll
                n.Equals(name + ".pck", StringComparison.OrdinalIgnoreCase)))     // Godot
                return true;
            for (int i = 0; i < LevelsUp; i++)
            {
                folder = Path.GetDirectoryName(folder);
                if (folder == null) break;
                if (Names(folder).Any(n => ShopFiles.IsMatch(n))) return true;
            }
            return false;
        }

        static string[] Names(string folder)
        {
            try { return Directory.GetFileSystemEntries(folder).Select(Path.GetFileName).ToArray(); }
            catch (Exception) { return new string[0]; } // no access, or the path is too long
        }

        // The Game Bar's list of games on this computer.
        static void ReadWindowsList()
        {
            readAt = DateTime.UtcNow;
            var list = new HashSet<string>();
            try
            {
                using (var root = Registry.CurrentUser.OpenSubKey(@"System\GameConfigStore\Children"))
                {
                    if (root == null) return;
                    foreach (string child in root.GetSubKeyNames())
                        using (var key = root.OpenSubKey(child))
                        {
                            var path = key == null ? null : key.GetValue("MatchedExeFullPath") as string;
                            if (!string.IsNullOrEmpty(path)) list.Add(Tail(path));
                        }
                }
            }
            catch (Exception) { return; }
            known = list;
        }

        // Path without the drive, so that C:\x and \Device\HarddiskVolume3\x can be compared.
        static readonly Regex Drive = new Regex(@"^(\\Device\\[^\\]+|[a-z]:)", Rx);
        static string Tail(string path) { return Drive.Replace(path, "").ToLowerInvariant(); }

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern int QueryDosDevice(string name, StringBuilder target, int max);

        /// <summary>\Device\HarddiskVolume3\x -> C:\x, or null when the volume has no drive letter.</summary>
        public static string ToDrivePath(string devicePath)
        {
            foreach (string root in Environment.GetLogicalDrives())
            {
                var target = new StringBuilder(512);
                string letter = root.Substring(0, 2);
                if (QueryDosDevice(letter, target, target.Capacity) == 0) continue;
                string device = target + "\\";
                if (devicePath.StartsWith(device, StringComparison.OrdinalIgnoreCase)) return letter + "\\" + devicePath.Substring(device.Length);
            }
            return null;
        }
    }
}

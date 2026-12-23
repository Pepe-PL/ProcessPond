/*
 * Is this program a game? Any one of these is enough:
 *   1. it lives in a game shop's folder (Steam, Epic, GOG...) or in one named Games or Gry,
 *   2. files of a game engine lie next to it, or a game shop left its own files in its folder
 *      or a few folders above, wherever it is installed,
 *   3. Windows itself lists it as a game (the Game Bar's list in the registry).
 * Whatever this misses, the user corrects in the wallpaper's settings (see js/main.js).
 * Read-only: it lists the program's folders once and reads one registry key.
 *
 * Paths come from the collector as \Device\HarddiskVolume3\Folder\game.exe.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';

// Shop folders, and the plain names people give to a folder with games.
const SHOP_FOLDER = /\\(steamapps\\common|Epic Games|GOG Galaxy\\Games|GOG Games|XboxGames|Riot Games|EA Games|Ubisoft Game Launcher\\games|GOG|Games|Gry)\\/i;
// Unreal Engine games: ...\Binaries\Win64\Game.exe
const UNREAL = /\\Binaries\\Win(64|32|GDK)[^\\]*\\[^\\]+$/i;

// Launchers, tools and game editors that would match the rules but are not games.
const NOT_A_GAME = /\\(Launcher|_?Redist|Epic Online Services|DirectXRedist|Riot Client|SteamVR|wallpaper_engine|Blender|Steamworks Shared|Unity\\Hub|Engine\\Binaries)\\|\\Ubisoft Game Launcher\\[^\\]+$|(crash|launcher|helper|redist|setup|unins)[^\\]*$/i;

// Files that lie next to a game's .exe (lower case).
const ENGINE_FILES = new Set([
  'unityplayer.dll', 'gameassembly.dll',                    // Unity
  'data.win',                                               // GameMaker
  'monogame.framework.dll', 'fna.dll',                      // MonoGame, FNA
  'renpy', 'love.dll',                                      // Ren'Py, LÖVE
  'crysystem.dll',                                          // CryEngine
  'fmod.dll', 'fmodex.dll', 'fmodex64.dll', 'fmodstudio.dll', // sound and video libraries made for games
  'binkw32.dll', 'binkw64.dll', 'bink2w32.dll', 'bink2w64.dll',
  'steam_api.dll', 'steam_api64.dll',                       // Steam SDK
  'galaxy.dll', 'galaxy64.dll',                             // GOG SDK
]);
// Files and folders that game shops leave in the game's main folder, which may be a few levels up:
// Epic, GOG, Xbox / Microsoft Store, Ubisoft.
const SHOP_FILES = /^(\.egstore|goggame-\d+\.\w+|microsoftgame\.config|uplay_install\.\w+)$/;
const LEVELS_UP = 4;

const tail = (p) => p.replace(/^(\\Device\\[^\\]+|[a-z]:)/i, '').toLowerCase(); // path without the drive

function list(folder) {
  try { return fs.readdirSync(folder).map((n) => n.toLowerCase()); } catch { return []; }
}

function hasGameFiles(devicePath) {
  const file = devicePath.replace(/^\\Device\\/i, '\\\\.\\'); // \\.\HarddiskVolume3\... opens without a drive letter
  let folder = path.win32.dirname(file);
  const names = list(folder);
  const base = path.win32.basename(file).toLowerCase().replace(/\.exe$/, '');
  if (names.some((n) => ENGINE_FILES.has(n) ||
      n === base + '_data' ||   // Unity, also old versions without UnityPlayer.dll
      n === base + '.pck' ||    // Godot
      SHOP_FILES.test(n))) return true;
  for (let i = 0; i < LEVELS_UP; i++) {
    const parent = path.win32.dirname(folder);
    if (parent === folder) break;
    folder = parent;
    if (list(folder).some((n) => SHOP_FILES.test(n))) return true;
  }
  return false;
}

// ------------------------------------------------------------------ the list kept by Windows
let known = new Set();
let readAt = -Infinity;
const REREAD_MS = 60000;

function readWindowsList() {
  readAt = Date.now();
  execFile('reg.exe', ['query', 'HKCU\\System\\GameConfigStore\\Children', '/s', '/v', 'MatchedExeFullPath'],
    { windowsHide: true, maxBuffer: 1 << 22 }, (error, out) => {
      if (error) return; // no such list on this computer
      known = new Set([...out.matchAll(/MatchedExeFullPath\s+REG_SZ\s+(.+?)\s*$/gm)].map((m) => tail(m[1])));
    });
}

// ------------------------------------------------------------------ public
const byFiles = new Map(); // path -> boolean; folders are listed only once per program

export function isGame(devicePath) {
  if (!devicePath || NOT_A_GAME.test(devicePath)) return false;
  if (SHOP_FOLDER.test(devicePath) || UNREAL.test(devicePath)) return true;
  if (!byFiles.has(devicePath)) byFiles.set(devicePath, hasGameFiles(devicePath));
  if (byFiles.get(devicePath)) return true;
  // Windows adds a game to its list some time after the first start, so look again now and then.
  if (Date.now() - readAt > REREAD_MS) readWindowsList();
  return known.has(tail(devicePath));
}

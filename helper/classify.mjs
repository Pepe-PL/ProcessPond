/*
 * Turns the raw process list into what the aquarium shows:
 *   - system processes stay separate (each one is a speck of plankton),
 *   - all other processes are merged by name: one program = one fish.
 */

const WINDOWS = /^\\Device\\[^\\]+\\Windows\\|\\Windows Defender\\/i;
// Vendor drivers and their services (Realtek, NVIDIA...) live here; they are not part of Windows itself.
const DRIVER_STORE = /\\DriverStore\\/i;

const GAME_FOLDER = /\\(steamapps\\common|Epic Games|GOG Galaxy\\Games|GOG Games|XboxGames|Riot Games|EA Games|Ubisoft Game Launcher\\games)\\/i;
// Programs in those folders that are not games.
const NOT_A_GAME = /\\(Launcher|Epic Online Services|DirectXRedist|Riot Client|SteamVR|wallpaper_engine|Blender|Steamworks Shared)\\|(crash|launcher|helper|redist|setup|unins)[^\\]*$/i;

/** 'game' | 'app' | 'background' | 'system' for all processes that share a name. */
function kindOf(name, members) {
  if (name === 'explorer.exe') return 'app'; // desktop and taskbar, even with no folder open
  const windowed = members.some((m) => m.window);
  if (windowed) {
    return members.some((m) => GAME_FOLDER.test(m.path) && !NOT_A_GAME.test(m.path)) ? 'game' : 'app';
  }
  const system = members.every((m) => !m.path.includes('\\Device\\') || (WINDOWS.test(m.path) && !DRIVER_STORE.test(m.path)));
  return system ? 'system' : 'background';
}

const toMB = (bytes) => Math.round(bytes / 104857.6) / 10;

/**
 * Keeps a program an 'app' or 'game' for a moment after its last window closes,
 * so a splash screen or a restarting window does not make the fish change colour.
 */
const WINDOW_GRACE_MS = 10000;

export function createClassifier() {
  const lastWindowed = new Map(); // name -> { kind, at }

  /** raw: [[pid, name, bytes, hasWindow, path], ...] -> ProcessInfo[] (see js/data/source.js) */
  return function classify(raw, now) {
    const groups = new Map();
    for (const [pid, name, bytes, window, path] of raw) {
      const key = name.toLowerCase();
      let group = groups.get(key);
      if (!group) groups.set(key, group = []);
      group.push({ pid, name, bytes, window: window === 1, path });
    }

    const out = [];
    for (const [key, members] of groups) {
      let kind = kindOf(key, members);
      if (kind === 'app' || kind === 'game') {
        lastWindowed.set(key, { kind, at: now });
      } else {
        const last = lastWindowed.get(key);
        if (last && now - last.at < WINDOW_GRACE_MS) kind = last.kind;
        else lastWindowed.delete(key);
      }

      if (kind === 'system') {
        for (const m of members) out.push({ pid: m.pid, name: m.name, ramMB: toMB(m.bytes), kind });
        continue;
      }
      // The PID shown in the tooltip: the process with a window, otherwise the biggest one.
      const main = members.reduce((a, b) => (a.window !== b.window ? (b.window ? b : a) : b.bytes > a.bytes ? b : a));
      out.push({
        id: key,
        pid: main.pid,
        name: main.name,
        ramMB: toMB(members.reduce((sum, m) => sum + m.bytes, 0)),
        kind,
        count: members.length,
      });
    }
    for (const key of lastWindowed.keys()) if (!groups.has(key)) lastWindowed.delete(key);
    return out;
  };
}

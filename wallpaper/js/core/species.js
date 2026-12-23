/*
 * Process classification and species choice.
 *  - kind: 'game' | 'system' | 'app' | 'background'
 *    (the data source may send it; otherwise guessed from the name)
 *  - games become predators, apps become ordinary fish, background processes
 *    (programs without a window: updaters, sync clients, helpers, vendor services)
 *    become fish that keep to the back of the tank, system processes become plankton
 *  - the species for an app is chosen by a stable hash of its name,
 *    so e.g. chrome.exe is always the same fish.
 */
(function (PP) {
  'use strict';

  const SYSTEM = new Set([
    'system', 'system idle process', 'idle', 'registry', 'memory compression', 'secure system',
    'smss', 'csrss', 'wininit', 'winlogon', 'services', 'lsass', 'lsaiso', 'svchost', 'fontdrvhost',
    'dwm', 'sihost', 'taskhostw', 'ctfmon', 'runtimebroker', 'searchhost', 'searchindexer',
    'searchprotocolhost', 'searchfilterhost', 'startmenuexperiencehost', 'shellexperiencehost',
    'textinputhost', 'spoolsv', 'audiodg', 'conhost', 'dllhost', 'wmiprvse', 'msmpeng', 'nissrv',
    'securityhealthservice', 'securityhealthsystray', 'smartscreen', 'sgrmbroker', 'wudfhost',
    'applicationframehost', 'useroobebroker', 'lockapp', 'widgets', 'widgetservice',
    'phoneexperiencehost', 'gamebarpresencewriter', 'crossdeviceservice', 'mpdefendercoreservice',
    'aggregatorhost', 'dashost', 'wlanext', 'unsecapp', 'rundll32', 'backgroundtaskhost',
    'compattelrunner', 'msedgewebview2', 'vmcompute', 'vmmem', 'wsl', 'wslservice',
  ]);

  // Known programs that run in the background without a window.
  const BACKGROUND = new Set([
    'onedrive', 'dropbox', 'googledrivefs', 'steamwebhelper', 'nvcontainer', 'nvidia share',
    'nvidia web helper', 'rtkaudueservice64', 'rtkauduservice64', 'lghub_agent', 'lghub_updater',
    'razer synapse service', 'icue', 'powertoys', 'everything', 'jusched', 'adobeupdateservice',
    'adobe desktop service', 'adobeipcbroker', 'ccxprocess', 'creative cloud helper', 'googleupdate',
    'msedgeupdate', 'officeclicktorun', 'crashpad_handler', 'epicwebhelper', 'eadesktop helper',
  ]);
  // Name patterns typical for windowless helpers and services.
  const BACKGROUND_RE = /(update|updater|service|svc|helper|agent|daemon|crashpad|tray|broker|container)(32|64)?$/;

  const GAMES = new Set([
    'cyberpunk2077', 'eldenring', 'rocketleague', 'cs2', 'csgo', 'dota2', 'valorant',
    'gta5', 'rdr2', 'witcher3', 'bg3', 'starfield', 'helldivers2', 'r5apex', 'overwatch',
    'league of legends', 'minecraft.windows', 'factorio', 'stardew valley', 'hollow_knight',
    'hollowknight', 'terraria', 'rimworldwin64', 'cities2', 'eurotrucks2', 'forzahorizon5',
  ]);

  function baseName(name) {
    return String(name || '').toLowerCase().replace(/\.exe$/, '').trim();
  }

  const KINDS = new Set(['game', 'system', 'app', 'background']);

  function isGame(name) {
    const n = baseName(name);
    return GAMES.has(n) || /-win64-shipping$/.test(n) || /^ue\d.*game/.test(n);
  }

  function classify(proc) {
    if (KINDS.has(proc.kind)) return proc.kind;
    const n = baseName(proc.name);
    if (SYSTEM.has(n)) return 'system';
    if (isGame(n)) return 'game';
    if (BACKGROUND.has(n) || BACKGROUND_RE.test(n)) return 'background';
    return 'app';
  }

  // FNV-1a 32-bit
  function hash(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  }

  /** Picks a species from the manifest. role: 'predator' | 'fish'. */
  function pickSpecies(name, role, manifest) {
    const list = manifest.species.filter((s) => s.role === role);
    const pool = list.length ? list : manifest.species;
    return pool[hash(baseName(name)) % pool.length];
  }

  /** Number of shades per process kind (also bounds the sprite cache). */
  const SHADES = 6;

  /** Stable shade index 0..SHADES-1 for a process name (chrome.exe always gets the same one). */
  function shadeOf(name) {
    return hash(baseName(name) + '#shade') % SHADES;
  }

  PP.species = { classify, isGame, pickSpecies, hash, baseName, shadeOf, SHADES };
})(window.ProcessPond = window.ProcessPond || {});

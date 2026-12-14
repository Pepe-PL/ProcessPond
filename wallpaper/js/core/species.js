/*
 * Process classification and species choice.
 *  - kind: 'game' | 'system' | 'app'  (the data source may send it; otherwise guessed from the name)
 *  - games become predators, apps become ordinary fish, system processes become plankton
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

  const GAMES = new Set([
    'cyberpunk2077', 'eldenring', 'rocketleague', 'cs2', 'csgo', 'dota2', 'valorant',
    'gta5', 'rdr2', 'witcher3', 'bg3', 'starfield', 'helldivers2', 'r5apex', 'overwatch',
    'league of legends', 'minecraft.windows', 'factorio', 'stardew valley', 'hollow_knight',
    'hollowknight', 'terraria', 'rimworldwin64', 'cities2', 'eurotrucks2', 'forzahorizon5',
  ]);

  function baseName(name) {
    return String(name || '').toLowerCase().replace(/\.exe$/, '').trim();
  }

  function classify(proc) {
    if (proc.kind === 'game' || proc.kind === 'system' || proc.kind === 'app') return proc.kind;
    const n = baseName(proc.name);
    if (SYSTEM.has(n)) return 'system';
    if (GAMES.has(n) || /-win64-shipping$/.test(n) || /^ue\d.*game/.test(n)) return 'game';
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

  PP.species = { classify, pickSpecies, hash, baseName };
})(window.ProcessPond = window.ProcessPond || {});

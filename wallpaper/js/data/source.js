/*
 * Data source contract. The aquarium core never talks to a source directly:
 * main.js passes snapshots from the source into the aquarium.
 *
 * Every source (fake data now; later a WebSocket helper, or Tauri commands)
 * implements the same small interface:
 *
 *   source.start(onSnapshot)   // begin; call onSnapshot(snapshot) whenever data changes
 *   source.stop()              // stop all timers / connections
 *
 * @typedef {Object} ProcessInfo
 * @property {number} pid      Process id (unique while the process lives).
 * @property {string} name     Executable name, e.g. "chrome.exe".
 * @property {number} ramMB    Memory use in MB (working set or private bytes).
 * @property {('game'|'system'|'app'|'background')=} kind  Optional; guessed from the name when missing.
 *   'background' = a process without a visible window (updaters, sync clients, helpers).
 *
 * @typedef {Object} Snapshot
 * @property {number} time            Timestamp in ms.
 * @property {number=} cpu            Total CPU load 0..1 (optional).
 * @property {ProcessInfo[]} processes Full list of processes (not a delta).
 *
 * Planned WebSocket message (stage 2, helper not written yet):
 *   {"type":"snapshot","time":1734200000000,"cpu":0.23,
 *    "processes":[{"pid":1234,"name":"chrome.exe","ramMB":512.4,"kind":"app"}]}
 */
(function (PP) {
  'use strict';

  const registry = {};

  PP.sources = {
    /** Register a source factory: (options) => source */
    register(name, factory) { registry[name] = factory; },
    create(name, options) {
      const f = registry[name];
      if (!f) throw new Error('ProcessPond: unknown data source "' + name + '"');
      return f(options || {});
    },
    list() { return Object.keys(registry); },
  };
})(window.ProcessPond = window.ProcessPond || {});

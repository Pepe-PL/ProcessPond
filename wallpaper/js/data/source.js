/*
 * Data source contract. The aquarium core never talks to a source directly:
 * main.js passes snapshots from the source into the aquarium.
 *
 * Every source (fake data, the WebSocket helper, later Tauri commands)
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
 * @property {string=} id     Stable identity when several processes are merged into one program
 *   (then pid is its main process). Without it the pid is the identity.
 * @property {number=} count  How many processes were merged (default 1).
 *
 * @typedef {Object} Snapshot
 * @property {number} time            Timestamp in ms.
 * @property {number=} cpu            Total CPU load 0..1 (optional).
 * @property {ProcessInfo[]} processes Full list of processes (not a delta).
 *
 * WebSocket message sent by helper/processpond-helper.mjs:
 *   {"type":"snapshot","time":1734200000000,"cpu":0.23,
 *    "processes":[{"id":"chrome.exe","pid":1234,"name":"chrome.exe","ramMB":512.4,"kind":"app","count":7}]}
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

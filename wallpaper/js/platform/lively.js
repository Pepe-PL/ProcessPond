/*
 * Lively Wallpaper adapter.
 * Lively calls these global functions (see LivelyInfo.json "Arguments"
 * and LivelyProperties.json):
 *   livelyPropertyListener(name, value)      – customise panel (also once per property at start-up)
 *   livelyWallpaperPlaybackChanged(json)     – {"IsPaused": true|false}, needs --pause-event true
 *   livelySystemInformation(json)            – hardware stats (CurrentCpu in %), needs --system-information
 *
 * Events are queued until main.js subscribes, because Lively may call them early.
 * In a normal browser none of them fire and nothing happens.
 */
(function (PP) {
  'use strict';

  const handlers = { property: [], pause: [], system: [] };
  const queue = [];

  function emit(type, payload) {
    if (!handlers[type].length) { queue.push([type, payload]); return; }
    for (const fn of handlers[type]) {
      try { fn(payload); } catch (e) { console.error('ProcessPond lively handler', e); }
    }
  }

  function parse(data) {
    if (typeof data !== 'string') return data;
    try { return JSON.parse(data); } catch { return null; }
  }

  // Dropdown index -> value, for properties that are dropdowns.
  const DROPDOWNS = {
    renderScale: [1, 0.75, 0.5],
  };

  window.livelyPropertyListener = function (name, val) {
    PP.lively.detected = true;
    if (DROPDOWNS[name]) val = DROPDOWNS[name][val] !== undefined ? DROPDOWNS[name][val] : DROPDOWNS[name][0];
    emit('property', { name, value: val });
  };

  window.livelyWallpaperPlaybackChanged = function (data) {
    PP.lively.detected = true;
    const obj = parse(data);
    emit('pause', !!(obj && obj.IsPaused));
  };

  window.livelySystemInformation = function (data) {
    PP.lively.detected = true;
    const obj = parse(data);
    if (!obj) return;
    const cpu = Number(obj.CurrentCpu);
    emit('system', {
      cpu: isFinite(cpu) ? Math.max(0, Math.min(1, cpu / 100)) : undefined,
      totalRamMB: Number(obj.TotalRam) || undefined,
      availRamMB: Number(obj.CurrentRamAvail) || undefined,
      raw: obj,
    });
  };

  PP.lively = {
    detected: false,
    /** type: 'property' | 'pause' | 'system' */
    on(type, fn) {
      handlers[type].push(fn);
      for (let i = 0; i < queue.length; i++) {
        if (queue[i][0] === type) {
          const [, payload] = queue.splice(i--, 1)[0];
          try { fn(payload); } catch (e) { console.error(e); }
        }
      }
    },
  };
})(window.ProcessPond = window.ProcessPond || {});

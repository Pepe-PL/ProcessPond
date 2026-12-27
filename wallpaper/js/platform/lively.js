/*
 * Lively Wallpaper adapter.
 * Lively calls these global functions (see LivelyInfo.json "Arguments"
 * and LivelyProperties.json):
 *   livelyPropertyListener(name, value)      – customise panel (also once per property at start-up)
 *   livelyWallpaperPlaybackChanged(json)     – {"IsPaused": true|false}, needs --pause-event true
 *   livelySystemInformation(json)            – hardware stats (CurrentCpu in %), needs --system-information
 *   livelyCurrentTrack(json)                 – the song that plays now, needs --system-nowplaying;
 *                                              also called again for the same song, null = nothing plays
 *
 * Events are queued until main.js subscribes, because Lively may call them early.
 * In a normal browser none of them fire and nothing happens.
 */
(function (PP) {
  'use strict';

  const handlers = { property: [], pause: [], system: [], track: [] };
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
    signLook: ['one', 'two', 'hanging'],
    sign: ['auto', 'left', 'day', 'load', 'text', 'off'],
    christmas: ['auto', 'on', 'off'],
    labelAbove: [0, 100, 250, 500, 1024, 2048, 3072, 4096, 6144, 8192, 16384], // MB
    theme: ['reef', 'deep', 'lake', 'lagoon', 'custom'],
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
    const percent = (v) => (v != null && isFinite(Number(v)) ? Math.max(0, Math.min(1, Number(v) / 100)) : undefined);
    const total = Number(obj.TotalRam), free = Number(obj.CurrentRamAvail);
    emit('system', {
      cpu: percent(obj.CurrentCpu),
      gpu: percent(obj.CurrentGpu3D),
      mem: total > 0 && free > 0 ? Math.max(0, 1 - free / total) : undefined, // both in MB
      net: Number(obj.CurrentNetDown) || 0, // bytes per second
    });
  };

  window.livelyCurrentTrack = function (data) {
    PP.lively.detected = true;
    const obj = parse(data);
    if (!obj || !obj.Title) { emit('track', null); return; }
    // The cover is an image in base64. Anything else (an address, say) is not loaded.
    const cover = String(obj.Thumbnail || '').replace(/^data:image\/[\w.+-]+;base64,/, '');
    emit('track', {
      title: String(obj.Title).trim(),
      artist: String(obj.Artist || obj.AlbumArtist || '').trim(),
      album: String(obj.AlbumTitle || '').trim(),
      cover: /^[A-Za-z0-9+/\s]+=*\s*$/.test(cover.slice(0, 200) + cover.slice(-200)) ? 'data:image/png;base64,' + cover : '', // the browser finds out the real format
    });
  };

  PP.lively = {
    detected: false,
    /** type: 'property' | 'pause' | 'system' | 'track' */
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

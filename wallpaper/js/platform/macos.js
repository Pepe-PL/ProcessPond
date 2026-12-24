/*
 * macOS adapter (macos/Sources/ProcessPond/Wallpaper.swift).
 * There the wallpaper runs inside our own app, which also reads the process list. So the data comes
 * straight from the app instead of the helper's WebSocket, and no port is open on the computer.
 * Settings, pause and songs use the same functions as Lively, see lively.js.
 *
 * Anywhere else (Lively, a browser) this file does nothing.
 */
(function (PP) {
  'use strict';

  const app = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.processPond;
  if (!app) return;

  let onSnapshot = null, onReading = null;

  PP.createContext = PP.createGlContext; // a 2D canvas takes far more processor time in WebKit

  // Takes the place of the helper: see js/data/ws-source.js.
  PP.sources.register('auto', () => ({
    start(fn) { onSnapshot = fn; app.postMessage({ want: 'processes', on: true }); },
    stop() {
      if (!onSnapshot) return;
      onSnapshot = null;
      app.postMessage({ want: 'processes', on: false });
    },
  }));

  // Takes the place of js/data/audio-source.js.
  PP.createAudioSource = function (fn) {
    let on = false;
    return {
      set(value) {
        if (value === on) return;
        on = value;
        onReading = on ? fn : null;
        app.postMessage({ want: 'sound', on });
      },
    };
  };

  /** Called by the app. */
  PP.macos = {
    snapshot(text) {
      if (!onSnapshot) return;
      const msg = JSON.parse(text);
      // The app cannot know every game by its files; the name list fills the gaps.
      for (const p of msg.processes) if (p.kind === 'app' && PP.species.isGame(p.name)) p.kind = 'game';
      onSnapshot(msg);
      if (typeof msg.gpu === 'number') window.livelySystemInformation({ CurrentGpu3D: msg.gpu * 100 });
    },
    /** bass, mid, bass, mid... one pair for every 10 ms, the newest last. */
    sound(readings) {
      const now = performance.now();
      for (let i = 0; onReading && i < readings.length; i += 2) onReading(readings[i], readings[i + 1], now - (readings.length - 2 - i) * 5);
    },
    // The window lets the mouse through to the desktop, so the page gets no events of its own.
    pointer(x, y) { window.dispatchEvent(new MouseEvent('mousemove', { clientX: x, clientY: y })); },
    pointerLeft() { document.documentElement.dispatchEvent(new MouseEvent('mouseleave')); },
  };
})(window.ProcessPond = window.ProcessPond || {});

/*
 * macOS adapter (macos/Sources/ProcessPond/Wallpaper.swift).
 * There the wallpaper runs inside our own app, which also reads the process list. So the data comes
 * straight from the app instead of the helper's WebSocket, and no port is open on the computer.
 * Settings, pause and songs use the same functions as Lively, see lively.js.
 *
 * Messages to the app:
 *   { want: 'processes' | 'sound', on }
 *   { ask: 'wallpaper' | 'settings' | 'fullscreen' }   the buttons in the window, see toolbar.js
 *   { ask: 'option', name, on }
 *
 * Anywhere else (Lively, a browser) this file does nothing.
 */
(function (PP) {
  'use strict';

  const app = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.processPond;
  if (!app) return;

  let onSnapshot = null, onReading = null;

  // ------------------------------------------------------------------ one aquarium on several screens
  // The page is as wide as all the screens together. macOS cannot show one window on two screens, so
  // each screen but one gets a view of its own, and its part of the aquarium is drawn there again.
  // Copying the finished picture would be simpler, but takes 30 times longer than drawing it.
  let views = []; // { x, y, w, h: the part of the page; ctx, tip, visible }
  let pageVisible = true;

  // A 2D canvas takes far more processor time in WebKit.
  const context = (canvas) => PP.createGlContext(canvas) || canvas.getContext('2d', { alpha: false });
  PP.createContext = context;

  function openView() {
    const win = window.open('about:blank');
    if (!win) return null;
    const d = win.document;
    const css = d.createElement('link');
    css.rel = 'stylesheet';
    css.href = new URL('css/style.css', location.href).href;
    d.head.append(css);
    const canvas = d.createElement('canvas'), tip = d.createElement('div');
    canvas.id = 'pond';
    tip.id = 'tooltip';
    tip.hidden = true;
    d.body.append(canvas, tip);
    const v = { canvas, tip, ctx: context(canvas), left: 0, top: 0, visible: true };
    const set = v.ctx.setTransform.bind(v.ctx);
    v.ctx.setTransform = (a, b, c, d, e, f) => set(a, b, c, d, e - v.left, f - v.top);
    return v;
  }

  const render = PP.Aquarium.prototype.render;
  PP.Aquarium.prototype.render = function () {
    if (pageVisible || !views.length) render.call(this);
    const s = this.options.renderScale, own = this.ctx, tip = document.getElementById('tooltip');
    for (const v of views) {
      if (!v.visible) continue;
      const w = Math.round(v.w * s), h = Math.round(v.h * s);
      if (v.canvas.width !== w || v.canvas.height !== h) { v.canvas.width = w; v.canvas.height = h; }
      v.left = Math.round(v.x * s);
      v.top = Math.round(v.y * s);
      this.ctx = v.ctx;
      try { render.call(this); } finally { this.ctx = own; }
      v.tip.hidden = tip.hidden;
      if (tip.hidden) continue;
      if (v.tip.innerHTML !== tip.innerHTML) v.tip.innerHTML = tip.innerHTML;
      v.tip.style.transform = `translate(${-v.x}px, ${-v.y}px) ` + tip.style.transform;
    }
  };

  // ------------------------------------------------------------------ memory
  // WebKit can leave the leftovers of drawing uncollected for many minutes, and the process then grows by
  // hundreds of megabytes. Asking for large buffers and dropping them at once makes it collect. The buffers
  // are never written to, so they take no memory themselves. There is no proper way to ask for a collection.
  setInterval(() => {
    if (!PP.app || !PP.app.loop.running) return;
    try {
      for (let i = 0; i < 8; i++) new ArrayBuffer(64 * 1024 * 1024);
    } catch (e) { /* too little memory for the buffers: then WebKit collects by itself */ }
  }, 30000);

  // ------------------------------------------------------------------ in a normal window
  const ask = (type, extra) => app.postMessage(Object.assign({ ask: type }, extra));
  const toolbar = PP.createToolbar(ask, false);
  let fullscreen = false;
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !fullscreen) return;
    e.preventDefault();
    ask('fullscreen');
  });
  window.addEventListener('contextmenu', (e) => e.preventDefault()); // it would only offer to reload the page

  // The same place that app.js takes in the Windows app.
  PP.host = {
    source: {
      start(fn) { onSnapshot = fn; app.postMessage({ want: 'processes', on: true }); },
      stop() {
        if (!onSnapshot) return;
        onSnapshot = null;
        app.postMessage({ want: 'processes', on: false });
      },
    },
    createAudioSource(fn) {
      let on = false;
      return {
        set(value) {
          if (value === on) return;
          on = value;
          onReading = on ? fn : null;
          app.postMessage({ want: 'sound', on });
        },
      };
    },
  };

  /** Called by the app. */
  PP.macos = {
    snapshot(text) {
      if (!onSnapshot) return;
      const msg = PP.sources.read(JSON.parse(text));
      if (!msg) return;
      onSnapshot(msg);
      if (typeof msg.gpu === 'number') window.livelySystemInformation({ CurrentGpu3D: msg.gpu * 100 });
    },
    /** Five numbers for every 10 ms, the newest last: bass, mid and three of high, see js/data/audio-source.js. */
    sound(readings) {
      const now = performance.now();
      for (let i = 0; onReading && i < readings.length; i += 5) onReading(readings[i], readings[i + 1], readings.slice(i + 2, i + 5), now - (readings.length - 5 - i) * 2);
    },
    property(name, value) {
      window.livelyPropertyListener(name, value);
      toolbar.setOption(name, value);
    },
    /** A normal window with buttons, or the wallpaper. */
    mode(inWindow, full) {
      fullscreen = full;
      toolbar.setMode({ window: inWindow, fullscreen: full });
    },
    /** The parts of the page that other screens show: [{ x, y, w, h }, ...]. None = the page is alone. */
    join(parts) {
      if (!parts.length) pageVisible = true;
      views = parts.map((part, i) => Object.assign(views[i] || openView() || {}, part)).filter((v) => v.ctx);
      if (PP.app && !PP.app.loop.running) PP.app.aquarium.render();
    },
    /** What can be seen: the part this page shows itself, and those views. */
    visible(own, list) {
      pageVisible = own;
      views.forEach((v, i) => { v.visible = list[i]; });
    },
    // The window lets the mouse through to the desktop, so the page gets no events of its own.
    pointer(x, y) { window.dispatchEvent(new MouseEvent('mousemove', { clientX: x, clientY: y })); },
    pointerLeft() { document.documentElement.dispatchEvent(new MouseEvent('mouseleave')); },
  };
})(window.ProcessPond = window.ProcessPond || {});

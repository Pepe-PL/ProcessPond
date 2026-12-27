/*
 * Adapter for the ProcessPond app (app/src): the page runs in a WebView2 window that belongs to the
 * app, and both sides talk with web messages. There is no server and no open port.
 *
 * Messages from the app:
 *   {type:'snapshot', ...}              the process list, see js/data/source.js
 *   {type:'audio', bass, mid, high}     loudness of the music, see js/data/audio-source.js
 *   {type:'system', gpu}                load of the graphics card, 0..1
 *   {type:'track', track}               the song that plays now or null, in Lively's format
 *   {type:'property', name, value}      a setting, in Lively's format (LivelyProperties.json)
 *   {type:'pause', paused}
 *   {type:'mode', window, fullscreen}   a normal window (with buttons), or the wallpaper
 *   {type:'pointer', x, y}              the mouse over the desktop in screen pixels; without x: it left.
 *                                       The icons lie above the wallpaper and catch the real mouse.
 * Messages to the app:
 *   {type:'ready'}   {type:'data', on}   {type:'music', on}
 *   {type:'wallpaper'}   {type:'settings'}   {type:'fullscreen'}
 *   {type:'option', name, on}           the buttons that turn an option on or off: music, fishLabels
 *
 * The settings, pause and songs go through the functions Lively calls, so main.js needs no second set.
 * Lively uses WebView2 too, therefore only the address (?host=app) turns this file on.
 */
(function (PP) {
  'use strict';

  const params = new URLSearchParams(location.search);
  const view = window.chrome && window.chrome.webview;
  PP.host = null;
  if (params.get('host') !== 'app' || !view) return;

  const post = (type, extra) => view.postMessage(Object.assign({ type }, extra));

  let onSnapshot = null, onReading = null;

  PP.host = {
    source: {
      start(fn) { onSnapshot = fn; post('data', { on: true }); },
      stop() { onSnapshot = null; post('data', { on: false }); },
    },
    createAudioSource(fn) {
      let on = false;
      return {
        set(value) {
          if (value === on) return;
          on = value;
          onReading = on ? fn : null;
          post('music', { on });
        },
      };
    },
  };

  const toolbar = PP.createToolbar(post); // only seen in a window

  // ------------------------------------------------------------------ messages
  function pointer(msg) {
    if (typeof msg.x !== 'number') { document.documentElement.dispatchEvent(new MouseEvent('mouseleave')); return; }
    const scale = window.devicePixelRatio || 1;
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: msg.x / scale, clientY: msg.y / scale }));
  }

  view.addEventListener('message', (e) => {
    const msg = e.data;
    switch (msg && msg.type) {
      case 'snapshot': if (onSnapshot && PP.sources.read(msg)) onSnapshot(msg); break;
      case 'audio': if (onReading && msg.bass >= 0 && msg.mid >= 0) onReading(msg.bass, msg.mid, msg.high); break;
      case 'system': window.livelySystemInformation({ CurrentGpu3D: msg.gpu * 100 }); break;
      case 'track': window.livelyCurrentTrack(msg.track); break;
      case 'property':
        window.livelyPropertyListener(msg.name, msg.value);
        toolbar.setOption(msg.name, msg.value);
        break;
      case 'pause': window.livelyWallpaperPlaybackChanged({ IsPaused: msg.paused }); break;
      case 'mode': toolbar.setMode(msg); break;
      case 'pointer': pointer(msg); break;
    }
  });
  window.addEventListener('DOMContentLoaded', () => post('ready')); // main.js has run by then
})(window.ProcessPond = window.ProcessPond || {});

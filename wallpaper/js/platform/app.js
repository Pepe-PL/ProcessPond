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

  const t = PP.t;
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

  // ------------------------------------------------------------------ buttons, only in a window
  const bar = document.createElement('div');
  bar.id = 'toolbar';
  bar.hidden = true;
  function button(type, text) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.onclick = () => { b.blur(); post(type); };
    bar.append(b);
    return b;
  }
  button('wallpaper', t('Set as wallpaper'));
  button('settings', t('Settings'));
  const toggles = {}; // by the name of their option
  function toggle(name, text, title) {
    const b = toggles[name] = button('option', text);
    b.title = title;
    b.onclick = () => { b.blur(); post('option', { name, on: b.ariaPressed !== 'true' }); };
  }
  toggle('music', '♪ ' + t('Music'), t('Plants move to the music'));
  toggle('fishLabels', t('Names'), t('Names on the biggest fish'));
  const full = button('fullscreen', '');
  document.body.append(bar);

  let hideTimer = 0;
  function showBar(ms) {
    bar.classList.add('visible');
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => { if (!bar.matches(':hover, :focus-within')) bar.classList.remove('visible'); else showBar(ms); }, ms);
  }
  window.addEventListener('mousemove', () => { if (!bar.hidden) showBar(2500); }, { passive: true });
  bar.addEventListener('focusin', () => showBar(2500));

  function setMode(msg) {
    const first = bar.hidden && msg.window;
    bar.hidden = !msg.window;
    full.textContent = msg.fullscreen ? t('Exit full screen (F11)') : t('Full screen (F11)');
    if (first) showBar(8000); // long enough to be noticed after the start
  }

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
        if (toggles[msg.name]) toggles[msg.name].ariaPressed = String(!!msg.value);
        break;
      case 'pause': window.livelyWallpaperPlaybackChanged({ IsPaused: msg.paused }); break;
      case 'mode': setMode(msg); break;
      case 'pointer': pointer(msg); break;
    }
  });
  window.addEventListener('DOMContentLoaded', () => post('ready')); // main.js has run by then
})(window.ProcessPond = window.ProcessPond || {});

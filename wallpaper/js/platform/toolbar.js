/*
 * The buttons over the aquarium when it is in a normal window, for the Windows app (app.js) and the
 * macOS app (macos.js). They fade away when the mouse rests. As the wallpaper there are none.
 *
 *   const bar = PP.createToolbar(post, key)
 *       post(type, extra)       sends a message to the app: wallpaper, settings, fullscreen,
 *                               or option with { name, on } for music and fishLabels
 *       key                     false = do not mention F11 (on a Mac it does something else)
 *   bar.setMode({ window, fullscreen })
 *   bar.setOption(name, value)  shows whether an option is on; other options are ignored
 */
(function (PP) {
  'use strict';

  PP.createToolbar = function (post, key = true) {
    const t = PP.t;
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
    function show(ms) {
      bar.classList.add('visible');
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => { if (!bar.matches(':hover, :focus-within')) bar.classList.remove('visible'); else show(ms); }, ms);
    }
    window.addEventListener('mousemove', () => { if (!bar.hidden) show(2500); }, { passive: true });
    bar.addEventListener('focusin', () => show(2500));

    return {
      setMode(mode) {
        const first = bar.hidden && mode.window;
        bar.hidden = !mode.window;
        const text = mode.fullscreen ? t('Exit full screen (F11)') : t('Full screen (F11)');
        full.textContent = key ? text : text.replace(/\s*\(F11\)/, '');
        if (first) show(8000); // long enough to be noticed after the start
      },
      setOption(name, value) { if (toggles[name]) toggles[name].ariaPressed = String(!!value); },
    };
  };
})(window.ProcessPond = window.ProcessPond || {});

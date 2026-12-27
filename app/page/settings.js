/*
 * The settings window. It is built from LivelyProperties.json, the same file Lively uses, so a new
 * option shows up here by itself (under "Other" until it is added to a group below).
 *
 * From the app: {type:'settings', version, wallpaper, autostart, language, languages: [[code, name]], values: {name: value}}
 * To the app:   {type:'ready'}  {type:'set', name, value}  {type:'reset'}  {type:'mode', wallpaper}  {type:'autostart', on}
 *               {type:'language', code}  code '' = the language of Windows; this page is then loaded again
 *               {type:'code'} opens the project's page on GitHub  {type:'newest'} opens the newest version there
 */
(function () {
  'use strict';

  const t = window.ProcessPond.t;
  const view = window.chrome.webview;
  const main = document.querySelector('main');
  const post = (type, extra) => view.postMessage(Object.assign({ type }, extra));

  const GROUPS = [
    [t('Look'), ['theme', 'waterColor', 'gameColor', 'appColor', 'backgroundColor', 'systemColor', 'christmas', 'hats', 'dayNight', 'murkyWater']],
    [t('Seabed'), ['sign', 'signLook', 'signText']],
    [t('Fish'), ['fishLabels', 'labelCount', 'labelAbove', 'showTooltips', 'showPlankton', 'maxFish', 'schoolBelow', 'extraGames', 'notGames']],
    [t('Music'), ['music', 'songFish']],
    [t('Performance'), ['fps', 'renderScale']],
  ];
  const SKIP = ['useLivelyCpu'];                  // only makes sense in Lively
  const NO_HINT = ['theme', 'songFish', 'hats'];  // the window shows this by itself
  const LONG_LIST = ['sign'];                     // its choices need the whole width of the window
  const CUSTOM = 4;                               // index of "Custom colours" in the theme list
  const NEVER = 2;                                // index of "Never" in the list of Christmas decorations
  const SECOND = /^(\w+Color)2$/;                 // appColor2 stands next to appColor
  const OWN_TEXT = 4, NO_SIGN = 5;                // index of "Own text" and "Off" in the list of the sign
  let described = null, values = {};

  /** "Max fish (up to 150)" -> ["Max fish", "Up to 150"], both translated. */
  function split(text) {
    const [, label, hint] = /^(.*?)(?: \((.*)\))?$/.exec(text);
    return [t(label), hint && t(hint[0].toUpperCase() + hint.slice(1))];
  }
  const el = (tag, props, ...children) => { const e = Object.assign(document.createElement(tag), props); e.append(...children); return e; };

  function set(name, value) { values[name] = value; post('set', { name, value }); update(); }

  function control(name) {
    const d = described[name], value = values[name];
    switch (d.type) {
      case 'checkbox': return el('input', { type: 'checkbox', checked: !!value, onchange() { set(name, this.checked); } });
      case 'color': return el('input', { type: 'color', value, oninput() { set(name, this.value); } });
      case 'textbox': return el('input', { type: 'text', value, spellcheck: false, onchange() { set(name, this.value); } });
      case 'dropdown': {
        const list = el('select', { onchange() { set(name, this.selectedIndex); } }, ...d.items.map((i) => el('option', {}, t(i))));
        list.selectedIndex = value;
        return list;
      }
      case 'slider': {
        const out = el('output', {}, String(value));
        const range = el('input', { type: 'range', min: d.min, max: d.max, step: d.step, oninput() { out.textContent = this.value; }, onchange() { set(name, Number(this.value)); } });
        range.value = value;
        return el('span', { className: 'slider' }, range, out);
      }
    }
    return null;
  }

  function row(name, [title, hint], input) {
    const text = el('span', {}, title);
    if (hint && !NO_HINT.includes(name)) text.append(el('small', {}, hint));
    const r = el('label', { className: 'row' }, text, input);
    r.dataset.name = name;
    if (input.type === 'text' || LONG_LIST.includes(name)) r.classList.add('wide');
    return r;
  }

  function option(name) {
    const second = described[name + '2'];
    if (!second) return row(name, split(described[name].text), control(name));
    // A pair of colours: "Games: colour from" and "Games: colour to" become one row, "Games".
    const title = t(described[name].text.split(':')[0]);
    const a = control(name), b = control(name + '2');
    a.ariaLabel = title + ', ' + t('Colour from'); b.ariaLabel = title + ', ' + t('Colour to');
    const r = el('div', { className: 'row' }, el('span', {}, title), el('span', { className: 'pair' }, a, b));
    r.dataset.name = name;
    return r;
  }

  function group(title, rows) { if (rows.length) main.append(el('section', {}, el('h2', {}, title), ...rows)); }

  function build(state) {
    document.documentElement.dir = window.ProcessPond.rightToLeft ? 'rtl' : 'ltr';
    document.querySelector('h1').textContent = t('Aquarium settings');
    document.getElementById('reset').textContent = t('Reset aquarium settings');
    document.getElementById('version').textContent = state.version;
    document.getElementById('author').textContent = '© 2026 Patryk Powirski. ' + t('License: GPL-3.0, no warranty.');
    document.getElementById('newest').textContent = t('Check for a new version');
    document.getElementById('licenses').textContent = t('Licenses');
    main.textContent = '';

    const mode = el('select', { onchange() { post('mode', { wallpaper: this.selectedIndex === 1 }); } },
      el('option', {}, t('In a window')), el('option', {}, t('As the wallpaper')));
    mode.selectedIndex = state.wallpaper ? 1 : 0;
    const auto = el('input', { type: 'checkbox', checked: state.autostart, onchange() { post('autostart', { on: this.checked }); } });
    const codes = ['', ...state.languages.map(([code]) => code)];
    const language = el('select', { onchange() { post('language', { code: codes[this.selectedIndex] }); } },
      el('option', {}, t('Same as Windows')), ...state.languages.map(([, name]) => el('option', {}, name)));
    language.selectedIndex = Math.max(0, codes.indexOf(state.language));
    group(t('Program'), [
      row('', [t('Show the aquarium')], mode),
      row('', [t('Start with Windows')], auto),
      row('', ['🌐 ' + t('Language')], language), // the globe helps those who cannot read the rest
    ]);

    const known = new Set(SKIP);
    for (const [title, names] of GROUPS) {
      const present = names.filter((n) => described[n]);
      present.forEach((n) => { known.add(n); known.add(n + '2'); });
      group(title, present.map(option));
    }
    group(t('Other'), Object.keys(described).filter((n) => !known.has(n) && !SECOND.test(n)).map(option));
    update();
  }

  /** Options that have no effect right now are hidden or dimmed. */
  function update() {
    for (const r of main.querySelectorAll('.row')) {
      if (r.dataset.name === 'signLook') r.classList.toggle('off', values.sign === NO_SIGN);
      if (r.dataset.name === 'signText') r.hidden = values.sign !== OWN_TEXT;
      if (/Color$/.test(r.dataset.name)) r.hidden = values.theme !== CUSTOM;
      if (r.dataset.name === 'songFish') r.classList.toggle('off', !values.music);
      if (/^label/.test(r.dataset.name)) r.classList.toggle('off', !values.fishLabels);
      if (r.dataset.name === 'hats') r.classList.toggle('off', values.christmas === NEVER);
    }
  }

  document.getElementById('reset').onclick = () => post('reset');
  document.getElementById('newest').onclick = () => post('newest');
  document.getElementById('code').onclick = () => post('code');
  document.getElementById('licenses').onclick = async () => {
    const box = document.querySelector('footer pre');
    box.hidden = !box.hidden;
    if (box.hidden || box.textContent) return;
    const files = ['NOTICE.txt', 'assets/kenney/License.txt', 'licenses/WebView2-LICENSE.txt', 'licenses/WebView2-NOTICE.txt', 'LICENSE.txt'];
    const texts = await Promise.all(files.map(async (f) => (await fetch('../' + f)).text()));
    box.textContent = texts.map((t) => t.trim()).join('\n\n' + '='.repeat(48) + '\n\n');
  };
  view.addEventListener('message', async (e) => {
    if (!e.data || e.data.type !== 'settings') return;
    described = described || await (await fetch('../LivelyProperties.json')).json();
    values = e.data.values;
    const top = document.scrollingElement.scrollTop;
    build(e.data);
    document.scrollingElement.scrollTop = top;
  });
  post('ready');
})();

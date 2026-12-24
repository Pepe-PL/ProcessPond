/*
 * The settings window. It is built from LivelyProperties.json, the same file Lively uses, so a new
 * option shows up here by itself (under "Other" until it is added to a group below).
 *
 * From the app: {type:'settings', polish, version, wallpaper, autostart, values: {name: value}}
 * To the app:   {type:'ready'}  {type:'set', name, value}  {type:'reset'}  {type:'mode', wallpaper}  {type:'autostart', on}
 *               {type:'code'} opens the project's page on GitHub
 */
(function () {
  'use strict';

  const view = window.chrome.webview;
  const main = document.querySelector('main');
  const post = (type, extra) => view.postMessage(Object.assign({ type }, extra));

  const GROUPS = [
    [['Wygląd', 'Look'], ['theme', 'waterColor', 'gameColor', 'appColor', 'backgroundColor', 'systemColor', 'dayNight', 'murkyWater']],
    [['Ryby', 'Fish'], ['showTooltips', 'showPlankton', 'maxFish', 'schoolBelow', 'extraGames', 'notGames']],
    [['Muzyka', 'Music'], ['music', 'songFish']],
    [['Wydajność', 'Performance'], ['fps', 'renderScale']],
  ];
  const SKIP = ['useLivelyCpu'];                  // only makes sense in Lively
  const NO_HINT = ['theme', 'songFish'];          // the window shows this by itself
  const CUSTOM = 4;                               // index of "Custom colours" in the theme list
  const SECOND = /^(\w+Color)2$/;                 // appColor2 stands next to appColor
  let polish = false, described = null, values = {};

  const pick = (text) => { const parts = String(text).split(' / '); return polish || parts.length < 2 ? parts[0] : parts[1]; };
  const el = (tag, props, ...children) => { const e = Object.assign(document.createElement(tag), props); e.append(...children); return e; };

  function set(name, value) { values[name] = value; post('set', { name, value }); update(); }

  function control(name) {
    const d = described[name], value = values[name];
    switch (d.type) {
      case 'checkbox': return el('input', { type: 'checkbox', checked: !!value, onchange() { set(name, this.checked); } });
      case 'color': return el('input', { type: 'color', value, oninput() { set(name, this.value); } });
      case 'textbox': return el('input', { type: 'text', value, spellcheck: false, onchange() { set(name, this.value); } });
      case 'dropdown': {
        const list = el('select', { onchange() { set(name, this.selectedIndex); } }, ...d.items.map((i) => el('option', {}, pick(i))));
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

  function row(name, title, input) {
    const [, label, hint] = /^(.*?)(?: \((.*)\))?$/.exec(title);
    const text = el('span', {}, label);
    if (hint && !NO_HINT.includes(name)) text.append(el('small', {}, hint[0].toUpperCase() + hint.slice(1)));
    const r = el('label', { className: 'row' }, text, input);
    r.dataset.name = name;
    if (input.type === 'text') r.classList.add('wide');
    return r;
  }

  function option(name) {
    const second = described[name + '2'];
    if (!second) return row(name, pick(described[name].text), control(name));
    // A pair of colours: "Games: colour from" and "Games: colour to" become one row, "Games".
    const title = pick(described[name].text).split(':')[0];
    const a = control(name), b = control(name + '2');
    a.ariaLabel = pick(described[name].text); b.ariaLabel = pick(second.text);
    const r = el('div', { className: 'row' }, el('span', {}, title), el('span', { className: 'pair' }, a, b));
    r.dataset.name = name;
    return r;
  }

  function group(title, rows) { if (rows.length) main.append(el('section', {}, el('h2', {}, title), ...rows)); }

  function build(state) {
    document.documentElement.lang = polish ? 'pl' : 'en';
    document.querySelector('h1').textContent = polish ? 'Ustawienia akwarium' : 'Aquarium settings';
    document.getElementById('reset').textContent = polish ? 'Przywróć ustawienia akwarium' : 'Reset aquarium settings';
    document.getElementById('version').textContent = state.version;
    document.getElementById('author').textContent = polish ? '© 2026 Patryk Powirski. Licencja GPL-3.0, bez gwarancji.' : '© 2026 Patryk Powirski. License: GPL-3.0, no warranty.';
    document.getElementById('licenses').textContent = polish ? 'Licencje' : 'Licenses';
    main.textContent = '';

    const mode = el('select', { onchange() { post('mode', { wallpaper: this.selectedIndex === 1 }); } },
      el('option', {}, polish ? 'W oknie' : 'In a window'), el('option', {}, polish ? 'Jako tapeta' : 'As the wallpaper'));
    mode.selectedIndex = state.wallpaper ? 1 : 0;
    const auto = el('input', { type: 'checkbox', checked: state.autostart, onchange() { post('autostart', { on: this.checked }); } });
    group('Program', [
      row('', polish ? 'Pokazuj akwarium' : 'Show the aquarium', mode),
      row('', polish ? 'Uruchamiaj razem z Windowsem' : 'Start with Windows', auto),
    ]);

    const known = new Set(SKIP);
    for (const [title, names] of GROUPS) {
      const present = names.filter((n) => described[n]);
      present.forEach((n) => { known.add(n); known.add(n + '2'); });
      group(title[polish ? 0 : 1], present.map(option));
    }
    group(polish ? 'Inne' : 'Other', Object.keys(described).filter((n) => !known.has(n) && !SECOND.test(n)).map(option));
    update();
  }

  /** Options that have no effect right now are hidden or dimmed. */
  function update() {
    for (const r of main.querySelectorAll('.row')) {
      if (/Color$/.test(r.dataset.name)) r.hidden = values.theme !== CUSTOM;
      if (r.dataset.name === 'songFish') r.classList.toggle('off', !values.music);
    }
  }

  document.getElementById('reset').onclick = () => post('reset');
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
    polish = e.data.polish;
    values = e.data.values;
    const top = document.scrollingElement.scrollTop;
    build(e.data);
    document.scrollingElement.scrollTop = top;
  });
  post('ready');
})();

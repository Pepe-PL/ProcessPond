/*
 * Wires everything together for the wallpaper page:
 *   data source -> aquarium, frame loop, pause when hidden, tooltip, Lively settings.
 * For a Tauri build only this file (and the source) needs a counterpart;
 * js/core stays the same.
 *
 * URL parameters (handy in a browser):
 *   ?fps=30    frame-rate cap
 *   ?scale=1   render scale (0.5 .. 1)
 *   ?data=fake  fake data only (default: the helper, fake data while it is not running)
 *   ?seed=42   repeatable fake data
 *   ?lang=en   tooltip language (pl/en; default from the browser)
 */
(function (PP) {
  'use strict';

  const params = new URLSearchParams(location.search);
  const num = (v, d) => (v !== null && v !== '' && isFinite(Number(v)) ? Number(v) : d);
  const lang = (params.get('lang') || navigator.language || 'en').toLowerCase().startsWith('pl') ? 'pl' : 'en';

  const TEXT = {
    pl: { game: 'gra · drapieżnik', app: 'aplikacja', background: 'proces w tle', system: 'proces systemowy · plankton', demoted: 'plankton (limit ryb)',
          processes: (n) => n + (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? ' procesy' : ' procesów'),
          fakeData: 'Dane przykładowe – pomocnik nie działa',
          noSprites: 'Brak grafik: uruchom node tools/kenney-import.mjs (zobacz README).' },
    en: { game: 'game · predator', app: 'application', background: 'background process', system: 'system process · plankton', demoted: 'plankton (fish limit)',
          processes: (n) => n + ' processes',
          fakeData: 'Sample data – the helper is not running',
          noSprites: 'Graphics missing: run node tools/kenney-import.mjs (see README).' },
  };
  const t = TEXT[lang];

  const settings = {
    fps: num(params.get('fps'), 30),
    renderScale: Math.max(0.25, Math.min(1, num(params.get('scale'), 1))),
    maxFish: 60,
    showTooltips: true,
    showPlankton: true,
    useLivelyCpu: true,
    extraGames: '',   // the user's corrections: program names, separated by commas
    notGames: '',
    waterColor: '#2a8ccf',
    gameColor: '#e5383b',
    gameColor2: '#d6337f',
    appColor: '#ffc21a',
    appColor2: '#52c95a',
    backgroundColor: '#c792ff',
    backgroundColor2: '#7d8cff',
    systemColor: '#7ff5d0',
    systemColor2: '#8ac8ff',
  };
  // Colour range [from, to] per process kind.
  const kindColors = () => ({
    game: [settings.gameColor, settings.gameColor2],
    app: [settings.appColor, settings.appColor2],
    background: [settings.backgroundColor, settings.backgroundColor2],
    system: [settings.systemColor, settings.systemColor2],
  });

  const canvas = document.getElementById('pond');
  const tip = document.getElementById('tooltip');

  const assets = PP.ASSETS;
  if (!assets || !assets.species || !assets.species.length) {
    document.body.insertAdjacentHTML('beforeend', '<p class="error">' + t.noSprites + '</p>');
    return;
  }

  const aquarium = new PP.Aquarium(canvas, {
    assets,
    options: { renderScale: settings.renderScale, maxFish: settings.maxFish, showPlankton: settings.showPlankton, waterColor: settings.waterColor, colors: kindColors() },
  });

  const notice = document.getElementById('notice');
  notice.textContent = t.fakeData;
  const source = PP.sources.create(params.get('data') === 'fake' ? 'fake' : 'auto', {
    seed: params.has('seed') ? num(params.get('seed'), 1) : undefined,
    onStatus(connected) { notice.hidden = connected; },
  });

  // ------------------------------------------------------------------ data
  let livelyCpuAt = -1e9;
  let lastSnap = null;
  let extraGames = new Set(), notGames = new Set();

  /** "Untitled.exe, notepad" -> names without ".exe", lower case. */
  function nameSet(text) {
    return new Set(String(text || '').split(/[,;\n]/).map(PP.species.baseName).filter(Boolean));
  }

  /** Detection cannot be right for every program, so the user's own lists have the last word. */
  function corrected(snap) {
    if (!extraGames.size && !notGames.size) return snap;
    const processes = snap.processes.map((p) => {
      const n = PP.species.baseName(p.name);
      if (notGames.has(n)) return PP.species.classify(p) === 'game' ? Object.assign({}, p, { kind: 'app' }) : p;
      return extraGames.has(n) ? Object.assign({}, p, { kind: 'game' }) : p;
    });
    return Object.assign({}, snap, { processes });
  }

  function onSnapshot(snap) {
    lastSnap = snap;
    aquarium.applySnapshot(corrected(snap));
    const livelyCpuFresh = settings.useLivelyCpu && performance.now() - livelyCpuAt < 5000;
    if (typeof snap.cpu === 'number' && !livelyCpuFresh) aquarium.setCpu(snap.cpu);
  }

  // ------------------------------------------------------------------ loop
  const loop = PP.createLoop(tick, settings.fps);

  function tick(dt, now) {
    aquarium.frame(dt);
    if (pointer.inside && now - pointer.lastHit > 200) updateHover(now);
  }

  // ------------------------------------------------------------------ pause / resume
  let ready = false;
  let livelyPaused = false;
  function updateRunning() {
    const run = ready && !document.hidden && !livelyPaused;
    if (run && !loop.running) {
      loop.start();
      source.start(onSnapshot);
    } else if (!run && loop.running) {
      loop.stop();
      source.stop();
      hideTooltip();
    }
  }
  document.addEventListener('visibilitychange', updateRunning);

  // ------------------------------------------------------------------ size
  let resizeTimer = 0;
  function fit() { aquarium.resize(window.innerWidth, window.innerHeight); }
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(fit, 150);
  });

  // ------------------------------------------------------------------ hover tooltip
  const pointer = { x: 0, y: 0, inside: false, lastHit: 0 };
  let tipFor = null, tipRam = -1, tipKind = '', tipCount = 0;

  window.addEventListener('mousemove', (e) => {
    pointer.x = e.clientX; pointer.y = e.clientY; pointer.inside = true;
    const now = performance.now();
    if (now - pointer.lastHit > 40) updateHover(now);
    else if (tipFor) placeTooltip();
  }, { passive: true });
  document.documentElement.addEventListener('mouseleave', () => { pointer.inside = false; hideTooltip(); });

  function updateHover(now) {
    pointer.lastHit = now;
    const c = settings.showTooltips && loop.running ? aquarium.hitTest(pointer.x, pointer.y) : null;
    aquarium.setHighlight(c);
    if (!c) { hideTooltip(); return; }
    if (c !== tipFor || Math.abs(c.ramMB - tipRam) > 0.05 || c.kind !== tipKind || c.count !== tipCount) {
      tipFor = c; tipRam = c.ramMB; tipKind = c.kind; tipCount = c.count;
      const kind = c.type === 'plankton' && c.kind !== 'system' ? t.demoted : t[c.kind] || c.kind;
      const species = c.type === 'fish' ? (lang === 'pl' ? c.sp.pl : c.sp.en) : '';
      tip.innerHTML = '';
      const b = document.createElement('b'); b.textContent = c.name;
      const l1 = document.createElement('div'); l1.className = 'ram'; l1.textContent = formatRam(c.ramMB);
      const l2 = document.createElement('div'); l2.className = 'meta';
      const dot = document.createElement('span'); dot.className = 'dot';
      dot.style.background = aquarium.colorOf(c);
      l2.append(dot, 'PID ' + c.pid + (c.count > 1 ? ' · ' + t.processes(c.count) : '') + ' · ' + kind + (species ? ' · ' + species : ''));
      tip.append(b, l1, l2);
    }
    tip.hidden = false;
    placeTooltip();
  }

  function placeTooltip() {
    const pad = 14;
    const w = tip.offsetWidth, h = tip.offsetHeight;
    let x = pointer.x + pad, y = pointer.y + pad;
    if (x + w > window.innerWidth - 4) x = pointer.x - w - pad;
    if (y + h > window.innerHeight - 4) y = pointer.y - h - pad;
    tip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }

  function hideTooltip() {
    if (!tip.hidden) tip.hidden = true;
    tipFor = null;
    aquarium.setHighlight(null);
  }

  function formatRam(mb) {
    if (mb >= 1024) return (mb / 1024).toFixed(mb >= 10240 ? 0 : 1) + ' GB';
    if (mb >= 10) return Math.round(mb) + ' MB';
    return mb.toFixed(1) + ' MB';
  }

  // ------------------------------------------------------------------ settings (Lively or console)
  function applySetting(name, value) {
    if (!(name in settings)) return;
    settings[name] = value;
    switch (name) {
      case 'fps': loop.setFps(Number(value)); break;
      case 'renderScale': aquarium.setOptions({ renderScale: Number(value) || 1 }); break;
      case 'maxFish': aquarium.setOptions({ maxFish: Math.max(1, Math.round(Number(value))) }); break;
      case 'showPlankton': aquarium.setOptions({ showPlankton: !!value }); break;
      case 'waterColor': aquarium.setOptions({ waterColor: String(value) }); break;
      case 'gameColor': case 'appColor': case 'systemColor':
      case 'gameColor2': case 'appColor2': case 'systemColor2':
      case 'backgroundColor': case 'backgroundColor2':
        aquarium.setOptions({ colors: kindColors() }); tipFor = null; break;
      case 'extraGames': case 'notGames':
        extraGames = nameSet(settings.extraGames);
        notGames = nameSet(settings.notGames);
        if (lastSnap) aquarium.applySnapshot(corrected(lastSnap));
        break;
      case 'showTooltips': if (!value) hideTooltip(); break;
      case 'useLivelyCpu': if (!value) livelyCpuAt = -1e9; break;
    }
    if (!loop.running && ready) aquarium.render(); // keep the still image in sync while paused
  }

  PP.lively.on('property', (p) => applySetting(p.name, p.value));
  PP.lively.on('pause', (paused) => { livelyPaused = paused; updateRunning(); });
  PP.lively.on('system', (s) => {
    if (settings.useLivelyCpu && typeof s.cpu === 'number') {
      livelyCpuAt = performance.now();
      aquarium.setCpu(s.cpu);
    }
  });

  // ------------------------------------------------------------------ start
  PP.app = { aquarium, source, loop, settings, applySetting };
  aquarium.ready().then(() => {
    fit();
    ready = true;
    updateRunning();
  });
})(window.ProcessPond = window.ProcessPond || {});

/*
 * Wires everything together for the wallpaper page:
 *   data source -> aquarium, frame loop, pause when hidden, tooltip, settings.
 * The same page runs in Lively, in the app (js/platform/app.js) and in a browser.
 *
 * URL parameters (handy in a browser):
 *   ?fps=30    frame-rate cap
 *   ?scale=1   render scale (0.5 .. 1)
 *   ?data=fake  fake data only (default: the helper, fake data while it is not running)
 *   ?seed=42   repeatable fake data
 *   ?hour=21.5 pretend it is this hour (day and night)
 *   ?date=2026-12-31T23:58  what the sign on the seabed takes for today; the clock runs on from there
 *   ?sign=day  what the sign shows: auto, left, day, load, text or off, see core/sign.js
 *   ?look=two  the look of the sign: one, two or hanging
 *   ?theme=deep  reef, deep, lake, lagoon or custom
 *   ?christmas=on  Christmas decorations: on, off or auto (in the season)
 *   ?hats=off  no hats and antlers at Christmas
 *   ?labels=off  no names on the biggest fish
 *   ?lang=de   language, one of the files in lang/ (default: the browser's)
 *   ?host=app  set by the app itself
 */
(function (PP) {
  'use strict';

  const params = new URLSearchParams(location.search);
  const num = (v, d) => (v !== null && v !== '' && isFinite(Number(v)) ? Number(v) : d);
  const t = PP.t;
  const KIND = { game: t('game · predator'), app: t('application'), background: t('background process'), system: t('system process · plankton') };

  const settings = {
    fps: num(params.get('fps'), 30),
    renderScale: Math.max(0.25, Math.min(1, num(params.get('scale'), 1))),
    maxFish: 60,
    showTooltips: true,
    fishLabels: params.get('labels') !== 'off', // name and memory on the biggest fish
    labelCount: 3,    // on how many of them
    labelAbove: 0,    // MB; only programs that use more have a label, 0 = no limit
    showPlankton: true,
    useLivelyCpu: true,
    extraGames: '',   // the user's corrections: program names, separated by commas
    notGames: '',
    schoolBelow: 20,  // MB; smaller background programs swim in schools, 0 = none do
    murkyWater: true, // when memory runs out
    music: false,
    sign: ['left', 'day', 'load', 'text', 'off'].includes(params.get('sign')) ? params.get('sign') : 'auto', // the sign on the seabed
    signLook: ['two', 'hanging'].includes(params.get('look')) ? params.get('look') : 'one',
    signText: '',     // the user's own words for it
    songFish: true,   // a fish shows the title of each new song; only together with `music`
    dayNight: true,
    christmas: ['on', 'off'].includes(params.get('christmas')) ? params.get('christmas') : 'auto', // 'auto' = in the season
    hats: params.get('hats') !== 'off', // only together with the decorations
    theme: PP.mood.THEMES[params.get('theme')] ? params.get('theme') : 'reef',
    // The colours below are used by the 'custom' theme only.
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
  const kindColors = () => settings.theme !== 'custom' ? PP.mood.THEMES[settings.theme].colors : ({
    game: [settings.gameColor, settings.gameColor2],
    app: [settings.appColor, settings.appColor2],
    background: [settings.backgroundColor, settings.backgroundColor2],
    system: [settings.systemColor, settings.systemColor2],
  });

  // At Christmas a fish brings good wishes: soon after the start and then every three hours.
  const GREET_AFTER = 5, GREET_EVERY = 3 * 3600; // s
  let greetIn = GREET_AFTER;

  /** Light for this moment. The hour moves in steps of 10 minutes: each step redraws the scenery. */
  function currentMood() {
    const theme = PP.mood.THEMES[settings.theme];
    const d = new Date();
    const hour = num(params.get('hour'), d.getHours() + Math.floor(d.getMinutes() / 10) / 6);
    const mood = PP.mood.get(settings.theme === 'custom' ? Object.assign({}, theme, { water: settings.waterColor }) : theme, settings.dayNight ? hour : null);
    mood.christmas = settings.christmas === 'on' || (settings.christmas === 'auto' && PP.festive.season(d));
    if (!mood.christmas) greetIn = GREET_AFTER;
    return mood;
  }

  /** Canvas pixels per page unit: on a screen enlarged to 150% a page unit is 1.5 pixels wide. */
  const quality = () => settings.renderScale * Math.max(1, Math.min(2, window.devicePixelRatio || 1));

  const canvas = document.getElementById('pond');
  const tip = document.getElementById('tooltip');

  const assets = PP.ASSETS;
  if (!assets || !assets.species || !assets.species.length) {
    document.body.insertAdjacentHTML('beforeend', '<p class="error">Graphics missing: run node tools/kenney-import.mjs (see docs/development.md).</p>');
    return;
  }

  const aquarium = new PP.Aquarium(canvas, {
    assets,
    options: { renderScale: quality(), maxFish: settings.maxFish, showPlankton: settings.showPlankton, schoolBelow: settings.schoolBelow, fishLabels: settings.fishLabels, labelCount: settings.labelCount, labelAbove: settings.labelAbove, hats: settings.hats, mood: currentMood(), colors: kindColors() },
  });

  const notice = document.getElementById('notice');
  notice.textContent = t('Sample data – the helper is not running');
  const source = PP.host ? PP.host.source : PP.sources.create(params.get('data') === 'fake' ? 'fake' : 'auto', {
    seed: params.has('seed') ? num(params.get('seed'), 1) : undefined,
    onStatus(connected) { notice.hidden = connected; },
  });

  // ------------------------------------------------------------------ data
  let livelyCpuAt = -1e9, helperAt = -1e9;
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
      const n = PP.species.baseName(p.name), l = PP.species.baseName(p.label);
      if (notGames.has(n) || (l && notGames.has(l))) return PP.species.classify(p) === 'game' ? Object.assign({}, p, { kind: 'app' }) : p;
      return extraGames.has(n) || (l && extraGames.has(l)) ? Object.assign({}, p, { kind: 'game' }) : p;
    });
    return Object.assign({}, snap, { processes });
  }

  function onSnapshot(snap) {
    lastSnap = snap;
    aquarium.applySnapshot(corrected(snap));
    const livelyCpuFresh = settings.useLivelyCpu && performance.now() - livelyCpuAt < 5000;
    if (typeof snap.cpu === 'number' && !livelyCpuFresh) aquarium.setCpu(snap.cpu);
    if (typeof snap.mem === 'number') { helperAt = performance.now(); setMemory(snap.mem); }
    if (typeof snap.net === 'number') aquarium.setDownload(snap.net);
    songHint = snap.song || null;
  }

  let memory = 0;
  function setMemory(v) {
    memory = v;
    aquarium.setMemory(settings.murkyWater ? v : 0);
  }

  const beats = PP.createBeatDetector();
  const audio = (PP.host || PP).createAudioSource((bass, mid, high, at) => {
    const strength = beats.push(bass, mid, at || performance.now(), high);
    for (let i = 0; i < 3; i++) if (beats.notes[i]) aquarium.note(i, beats.notes[i]);
    aquarium.setLoudness(beats.level);
    if (mid > 1e-4) showSong();
    if (strength) aquarium.beat(strength, beats.period / 1000);
  });

  // A new song: a fish carries its title across. It waits until the song is heard for a moment,
  // because a paused player hands over to the next one in line (say, a paused video in the
  // browser), and that title is not what plays.
  // The cover often comes a moment after the title, so it also waits up to 2.5 s for that.
  let song = null, songAt = 0, shownSong = '';
  let songHint = null; // { title, album } from the helper, for players that do not tell Windows the album
  const songId = (s) => s.title + '\n' + s.artist;
  function setSong(s) {
    const same = s && song && songId(s) === songId(song); // Lively repeats itself, sometimes with more
    if (!same) { song = s && { title: s.title, artist: s.artist, album: '', cover: null, src: '' }; songAt = performance.now(); }
    if (!s) return;
    if (s.album) song.album = s.album;
    if (s.cover && s.cover !== song.src) {
      const target = song, img = new Image();
      target.src = s.cover;
      img.onload = () => { if (target.src === s.cover) target.cover = img; };
      img.src = s.cover;
    }
  }
  function showSong() {
    if (!song || !settings.songFish || songId(song) === shownSong) return;
    if (!song.album && songHint && songHint.title === song.title) song.album = songHint.album;
    const age = performance.now() - songAt;
    if (age < 800 || (age < 2500 && !(song.album && song.cover))) return;
    shownSong = songId(song);
    aquarium.announce(song);
  }
  function hideSong() { if (!settings.music || !settings.songFish) aquarium.dismiss(); }

  // ------------------------------------------------------------------ the sign on the seabed
  const pretend = Date.parse(params.get('date') || ''), startedAt = Date.now();
  let gpuLoad; // not known until it is reported
  let signAt = 0, loadAt = -1e9, shownLoad = {};
  function updateSign(now) {
    signAt = now;
    if (now - loadAt > 4000) { loadAt = now; shownLoad = { cpu: aquarium.world.cpu, mem: memory, gpu: gpuLoad, net: lastSnap && lastSnap.net, programs: lastSnap && lastSnap.processes.filter((p) => PP.species.classify(p) !== 'system') }; } // calmer than the readings
    const date = new Date(isNaN(pretend) ? Date.now() : pretend + Date.now() - startedAt);
    aquarium.setSign(PP.signText(settings.sign, Object.assign({ date, song, text: settings.signText }, shownLoad)), settings.signLook);
  }

  // ------------------------------------------------------------------ loop
  const loop = PP.createLoop(tick, settings.fps);

  let moodAt = 0;
  function tick(dt, now) {
    if (now - moodAt > 20000) { moodAt = now; aquarium.setMood(currentMood()); }
    if (aquarium.env.festive && (greetIn -= dt) <= 0) {
      greetIn = GREET_EVERY;
      aquarium.announce({ title: t(PP.festive.greeting(new Date())) });
    }
    if (now - signAt > 1000) updateSign(now);
    aquarium.frame(dt);
    if (pointer.inside && now - pointer.lastHit > 200) updateHover(now);
  }

  // ------------------------------------------------------------------ pause / resume
  let ready = false;
  let livelyPaused = false;
  function updateRunning() {
    const run = ready && !document.hidden && !livelyPaused;
    audio.set(run && settings.music);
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
  function fit() {
    aquarium.options.renderScale = quality(); // the window may have moved to a screen with another scale
    aquarium.resize(window.innerWidth, window.innerHeight);
  }
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(fit, 150);
  });

  // ------------------------------------------------------------------ hover tooltip
  const pointer = { x: 0, y: 0, inside: false, lastHit: 0 };
  const formatRam = PP.format.ram, formatCpu = PP.format.cpu;
  let tipFor = null, tipRam = -1, tipKind = '', tipText = '';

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
    const text = [c.count, c.label, c.hung, formatCpu(c.cpu)].join('|');
    if (c !== tipFor || Math.abs(c.ramMB - tipRam) > 0.05 || c.kind !== tipKind || text !== tipText) {
      tipFor = c; tipRam = c.ramMB; tipKind = c.kind; tipText = text;
      const kind = c.type === 'plankton' && c.kind !== 'system' ? t('plankton (fish limit)') : KIND[c.kind] || c.kind;
      const species = c.type === 'fish' ? t(c.sp.en) : '';
      tip.innerHTML = '';
      const b = document.createElement('b'); b.textContent = c.label || c.name;
      const l1 = document.createElement('div'); l1.className = 'ram'; l1.textContent = formatRam(c.ramMB) + (c.cpu ? ' · CPU ' + formatCpu(c.cpu) : '');
      const l2 = document.createElement('div'); l2.className = 'meta';
      const dot = document.createElement('span'); dot.className = 'dot';
      dot.style.background = aquarium.colorOf(c);
      l2.append(dot, 'PID ' + c.pid + (c.count > 1 ? ' · ' + t('{n} processes', c.count) : '') + ' · ' + kind + (species ? ' · ' + species : ''));
      tip.append(b);
      if (c.hung) { const e = document.createElement('div'); e.className = 'hung'; e.textContent = t('not responding'); tip.append(e); }
      tip.append(l1);
      if (c.label && c.label !== c.name) { const e = document.createElement('div'); e.className = 'meta'; e.textContent = c.name; tip.append(e); }
      tip.append(l2);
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

  // ------------------------------------------------------------------ settings (Lively, the app or console)
  /** While paused no time passes, so the names would never fade in or out. */
  function settleLabels() { if (!loop.running) aquarium.updateLabels(1); }

  function applySetting(name, value) {
    if (!(name in settings)) return;
    settings[name] = value;
    switch (name) {
      case 'fps': loop.setFps(Number(value)); break;
      case 'renderScale': settings.renderScale = Number(value) || 1; aquarium.setOptions({ renderScale: quality() }); break;
      case 'maxFish': aquarium.setOptions({ maxFish: Math.max(1, Math.round(Number(value))) }); break;
      case 'showPlankton': aquarium.setOptions({ showPlankton: !!value }); break;
      case 'schoolBelow': aquarium.setOptions({ schoolBelow: Math.max(0, Number(value) || 0) }); break;
      case 'fishLabels': aquarium.setOptions({ fishLabels: !!value }); settleLabels(); break;
      case 'labelCount': aquarium.setOptions({ labelCount: Math.max(1, Math.round(Number(value)) || 1) }); settleLabels(); break;
      case 'labelAbove': aquarium.setOptions({ labelAbove: Math.max(0, Number(value) || 0) }); settleLabels(); break;
      case 'hats': aquarium.setOptions({ hats: !!value }); break;
      case 'murkyWater': setMemory(memory); break;
      case 'music': updateRunning(); hideSong(); break;
      case 'songFish': hideSong(); break;
      case 'theme':
        if (!PP.mood.THEMES[value]) settings.theme = 'reef';
        aquarium.setOptions({ mood: currentMood(), colors: kindColors() }); tipFor = null; break;
      case 'waterColor': case 'dayNight': case 'christmas': aquarium.setOptions({ mood: currentMood() }); break;
      case 'sign': case 'signLook': case 'signText': updateSign(performance.now()); break;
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
  PP.lively.on('track', setSong);
  PP.lively.on('system', (s) => {
    if (settings.useLivelyCpu && typeof s.cpu === 'number') {
      livelyCpuAt = performance.now();
      aquarium.setCpu(s.cpu);
    }
    if (typeof s.gpu === 'number') { gpuLoad = s.gpu; aquarium.setGpu(s.gpu); }
    if (performance.now() - helperAt > 6000) { // the helper knows these better: Lively watches one network card
      if (typeof s.mem === 'number') setMemory(s.mem);
      aquarium.setDownload(s.net);
    }
  });

  // ------------------------------------------------------------------ start
  PP.app = { aquarium, source, loop, settings, applySetting };
  aquarium.ready().then(() => {
    fit();
    ready = true;
    updateSign(performance.now());
    updateRunning();
    if (!loop.running) aquarium.render(); // started while paused: show at least the scenery
  });
})(window.ProcessPond = window.ProcessPond || {});

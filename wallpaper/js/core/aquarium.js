/*
 * The aquarium: owns the creatures and draws them on a <canvas>.
 * It knows nothing about where the process list comes from (fake data,
 * helper, app) or where it runs (browser, Lively, app): main.js wires that up.
 *
 * API:
 *   const aq = new ProcessPond.Aquarium(canvas, { assets, options })   // assets = ProcessPond.ASSETS
 *   await aq.ready()
 *   aq.resize(cssWidth, cssHeight)
 *   aq.applySnapshot({ processes: [{ pid, name, ramMB, kind?, id?, count?, label?, cpu?, hung? }] })
 *   aq.setCpu(0..1)          // likewise setMemory, setGpu (0..1), setDownload (bytes/s)
 *   aq.setLoudness(0..1)     // how loud the music is now; call it often, it wears off in 0.5 s
 *   aq.note(band, 0..1)      // a note has begun; band 0 = low, 1 = middle, 2 = top
 *   aq.beat(0..1, seconds)   // a beat of the music, right now, and the time to the next one (0 = not known)
 *   aq.announce({ title, artist, album, cover }) // a fish tows a banner with it across the screen; aq.dismiss() removes it
 *   aq.setOptions({ maxFish, showPlankton, renderScale, schoolBelow, fishLabels, labelCount, labelAbove, hats, mood, colors: { game: [from, to], app, background, system } })
 *   aq.frame(dt)               // update + render
 *   aq.hitTest(x, y)           // creature under a point (CSS px) or null
 *   aq.setHighlight(creature)  // outline the hovered creature
 *   aq.setSign(lines, look)    // text of the sign on the seabed, from ProcessPond.signText (null = no sign), and its look, see sign.js
 */
(function (PP) {
  'use strict';

  // A colour range per process kind. Each process gets a stable shade from its kind's
  // range (picked by name), so kinds stay easy to tell apart but are not all one colour.
  const DEFAULT_COLORS = {
    game: ['#e5383b', '#d6337f'],   // red → raspberry
    app: ['#ffc21a', '#52c95a'],    // yellow → green
    background: ['#c792ff', '#7d8cff'], // violet → periwinkle
    system: ['#7ff5d0', '#8ac8ff'], // mint → sky blue
  };

  function hexToHsl(hex) {
    const n = parseInt(String(hex).replace('#', ''), 16) || 0;
    const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
    if (max === min) return [0, 0, l];
    const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h * 60, s, l];
  }
  function hslToHex(h, s, l) {
    const f = (n) => {
      const k = (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
      const v = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
      return Math.round(v * 255).toString(16).padStart(2, '0');
    };
    return '#' + f(0) + f(8) + f(4);
  }
  /** SHADES colours from `from` to `to`, along the shorter way round the colour wheel. */
  function shadeRange(range) {
    const list = Array.isArray(range) ? range : [range, range];
    const a = hexToHsl(list[0]), b = hexToHsl(list[1] || list[0]);
    let dh = b[0] - a[0];
    if (dh > 180) dh -= 360; else if (dh < -180) dh += 360;
    const out = [];
    const n = PP.species.SHADES;
    for (let i = 0; i < n; i++) {
      const t = n > 1 ? i / (n - 1) : 0;
      out.push(hslToHex((a[0] + dh * t + 360) % 360, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t));
    }
    return out;
  }
  const DEFAULTS = { maxFish: 60, showPlankton: true, renderScale: 1, schoolBelow: 20,
    fishLabels: true, // name and memory on the biggest fish, see labels.js
    labelCount: 3,    // on how many of them
    labelAbove: 0,    // MB; only programs that use more have a label, 0 = no limit
    hats: true,       // at Christmas; without them the rest of the decorations stays
    mood: null, colors: DEFAULT_COLORS };

  function Aquarium(canvas, opts) {
    opts = opts || {};
    this.canvas = canvas;
    this.ctx = (PP.createContext && PP.createContext(canvas)) || canvas.getContext('2d', { alpha: false }); // see platform/macos.js
    this.assets = opts.assets;
    this.sprites = new PP.Sprites(opts.assets);
    this.env = new PP.Environment(this.sprites, opts.assets.decor);
    this.options = Object.assign({}, DEFAULTS, opts.options || {});
    this.options.colors = Object.assign({}, DEFAULT_COLORS, (opts.options || {}).colors);
    this.buildPalette();
    this.herald = new PP.Herald(this.sprites, opts.assets.species.find((s) => s.id === 'orange') || opts.assets.species[0]);
    this.labels = new PP.Labels();
    this.fish = [];       // sorted by depth, far -> near
    this.plankton = [];
    this.world = { w: 1, h: 1, floorY: 0, cpu: 0.15, current: 10, time: 0, predators: [], fish: this.fish, byKey: new Map(), schools: [], bubble: (x, y) => this.env.bubbleAt(x, y),
      net: 0, gpu: 0, murk: 0 };
    this.targets = { net: 0, gpu: 0, murk: 0 };
    this.cpuTarget = 0.15;
    this.lastSnapshot = null;
    this.hasSnapshot = false;
    this.highlight = null;
    this.setMood(this.options.mood || PP.mood.get(PP.mood.THEMES.reef, null));
  }

  Aquarium.prototype.ready = function () {
    return Promise.all([this.sprites.load(), this.env.sign.load()]).then(() => this.env.buildBackground());
  };

  Aquarium.prototype.resize = function (w, h) {
    const scale = this.options.renderScale;
    const oldW = this.world.w, oldH = this.world.h;
    this.world.w = Math.max(1, w);
    this.world.h = Math.max(1, h);
    this.canvas.width = Math.max(1, Math.round(w * scale));
    this.canvas.height = Math.max(1, Math.round(h * scale));
    this.env.resize(this.world.w, this.world.h, scale);
    this.world.floorY = this.env.floorY();
    // Keep creatures where they were, relative to the tank.
    const sx = this.world.w / oldW, sy = this.world.h / oldH;
    const all = [this.fish, this.plankton];
    for (let k = 0; k < all.length; k++) {
      const list = all[k];
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        if (oldW > 1) { c.x *= sx; c.y *= sy; }
        c.rescale(this.world);
      }
    }
    this.sprites.setDensity(scale);
  };

  Aquarium.prototype.setOptions = function (o) {
    const prev = this.options;
    this.options = Object.assign({}, prev, o);
    if (o.colors) { // the sprite cache keys include the colour, so no cache reset is needed
      this.options.colors = Object.assign({}, prev.colors, o.colors);
      this.buildPalette();
    }
    if (o.mood) this.setMood(o.mood);
    if (o.hats !== undefined) this.herald.festive = this.hats();
    if (o.fishLabels !== undefined || o.labelCount !== undefined || o.labelAbove !== undefined) this.pickLabels();
    if (o.renderScale && o.renderScale !== prev.renderScale) this.resize(this.world.w, this.world.h);
    if ((o.maxFish !== undefined && o.maxFish !== prev.maxFish) ||
        (o.schoolBelow !== undefined && o.schoolBelow !== prev.schoolBelow) ||
        (o.showPlankton !== undefined && o.showPlankton !== prev.showPlankton)) {
      if (this.lastSnapshot) this.applySnapshot(this.lastSnapshot);
    }
  };

  Aquarium.prototype.buildPalette = function () {
    const c = this.options.colors;
    this.palette = { game: shadeRange(c.game), app: shadeRange(c.app), background: shadeRange(c.background), system: shadeRange(c.system) };
  };

  /** Display colour of a fish or plankton: its kind's range, at the process's own shade. */
  Aquarium.prototype.colorOf = function (c) {
    const list = this.palette[c.kind] || this.palette.app;
    return list[c.shade % list.length];
  };

  /** Light and colour of the scene, see mood.js. Does nothing when it is the same as before. */
  Aquarium.prototype.setMood = function (mood) {
    const id = JSON.stringify(mood);
    if (id === this.moodId) return;
    this.moodId = id;
    this.sprites.setGrade(mood.grade);
    this.env.setMood(mood);
    this.sprites.setTint(this.env.hazeTint());
    this.herald.festive = this.hats();
  };

  /** What paints the hats and antlers (festive.js), or null when nobody wears them. */
  Aquarium.prototype.hats = function () { return this.options.hats ? this.env.festive : null; };

  Aquarium.prototype.pickLabels = function () {
    const o = this.options;
    this.labels.pick(this.fish, o.fishLabels ? o.labelCount : 0, o.labelAbove);
  };

  const unit = (v) => (typeof v === 'number' && isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);

  /** Share of memory in use. The water stays clear up to 80%, then slowly turns murky. */
  Aquarium.prototype.setMemory = function (v) { this.targets.murk = unit((v - 0.8) / 0.17); };
  Aquarium.prototype.setGpu = function (v) { this.targets.gpu = unit(v); };
  /** Bytes per second, on a log scale: 1 MB/s is about 1/3, 100 MB/s is the maximum. */
  Aquarium.prototype.setDownload = function (v) { this.targets.net = unit(Math.log10(1 + Math.max(0, v || 0) / 1e5) / 3); };
  Aquarium.prototype.setLoudness = function (level) { this.env.setLoudness(unit(level)); };
  Aquarium.prototype.note = function (band, strength) { this.env.note(band, unit(strength)); };
  Aquarium.prototype.beat = function (strength, period) { this.env.hit(unit(strength), period > 0 ? period : 0); };

  Aquarium.prototype.setSign = function (lines, look) { this.env.sign.setLines(lines); this.env.sign.setLook(look); };

  Aquarium.prototype.announce = function (song) { this.herald.announce(song); };
  Aquarium.prototype.dismiss = function () { this.herald.dismiss(); };

  Aquarium.prototype.setCpu = function (v) {
    if (typeof v === 'number' && isFinite(v)) this.cpuTarget = Math.max(0, Math.min(1, v));
  };

  /** Diff the process list against the creatures by key (id or pid). */
  Aquarium.prototype.applySnapshot = function (snap) {
    if (!snap || !Array.isArray(snap.processes)) return;
    this.lastSnapshot = snap;
    const world = this.world;
    const byKey = world.byKey;
    const opts = this.options;
    const isNew = this.hasSnapshot; // the first snapshot fills the tank without fry
    this.hasSnapshot = true;

    // Decide what each process should be.
    const candidates = [];
    const small = [];
    const desired = new Map();
    for (let i = 0; i < snap.processes.length; i++) {
      const p = snap.processes[i];
      if (p == null || p.pid == null) continue;
      const kind = PP.species.classify(p);
      if (kind === 'system') {
        if (opts.showPlankton) desired.set(PP.processKey(p), { p, kind, as: 'plankton' });
      } else {
        // The smallest background programs swim together. A fish that is already in a school
        // may grow a little before it leaves, so it does not go back and forth.
        const known = byKey.get(PP.processKey(p));
        const limit = opts.schoolBelow * (known && known.school >= 0 ? 1.3 : 1);
        if (kind === 'background' && !p.hung && p.ramMB < limit && small.length < MAX_SCHOOLED) small.push({ p, kind, as: 'fish', school: 0 });
        else candidates.push({ p, kind, as: 'fish' });
      }
    }
    // Games first, then apps, then background processes, each by RAM; the rest become plankton.
    const RANK = { game: 0, app: 1, background: 2 };
    candidates.sort((a, b) => RANK[a.kind] - RANK[b.kind] || b.p.ramMB - a.p.ramMB);
    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      if (i >= opts.maxFish) {
        if (!opts.showPlankton) continue;
        c.as = 'plankton';
      }
      desired.set(PP.processKey(c.p), c);
    }

    // One school per ~22 fish. Members are split by name, so a program stays with its school.
    this.setSchools(small.length ? Math.min(4, Math.ceil(small.length / 22)) : 0);
    for (const c of small) {
      c.school = PP.species.hash(c.p.name) % world.schools.length;
      desired.set(PP.processKey(c.p), c);
    }

    // Existing creatures: update, or send away.
    for (const [key, c] of byKey) {
      const d = desired.get(key);
      // Games are a different species, so becoming one (or ceasing to be) needs a new fish.
      if (!d || d.p.name !== c.name || d.as !== c.type || (d.kind === 'game') !== (c.kind === 'game')) {
        c.leave(world);
        byKey.delete(key);
        if (this.highlight === c) this.highlight = null;
      } else {
        c.setRam(d.p.ramMB, world);
        c.kind = d.kind; // app <-> background: the fish only changes colour
        describe(c, d.p);
        const school = d.school === undefined ? -1 : d.school;
        if (c.type === 'fish' && c.school !== school) c.joinSchool(school, world, false);
      }
    }

    // New processes.
    let addedFish = false;
    for (const [key, d] of desired) {
      if (byKey.has(key)) continue;
      let c;
      if (d.as === 'fish') {
        const role = d.kind === 'game' ? 'predator' : 'fish';
        c = new PP.Fish(d.p, d.kind, PP.species.pickSpecies(d.p.name, role, this.assets), world, isNew);
        if (d.school !== undefined) {
          c.z = 0.5 + Math.random() * 0.2;
          c.joinSchool(d.school, world, !isNew);
        }
        this.fish.push(c);
        addedFish = true;
      } else {
        c = new PP.Plankton(d.p, world, isNew, d.kind);
        this.plankton.push(c);
      }
      c.shade = PP.species.shadeOf(d.p.name);
      describe(c, d.p);
      byKey.set(key, c);
    }
    if (addedFish) this.fish.sort((a, b) => b.z - a.z);
    this.refreshPredators();
    this.pickLabels();
  };

  const MAX_SCHOOLED = 120;

  function describe(c, p) {
    c.pid = p.pid;
    c.count = p.count || 1;
    c.label = p.label || '';
    c.cpu = p.cpu || 0;
    c.hung = !!p.hung;
  }

  Aquarium.prototype.setSchools = function (n) {
    const { schools, w, h } = this.world;
    while (schools.length < n) {
      const dir = Math.random() < 0.5 ? -1 : 1;
      schools.push({ x: w * (0.2 + Math.random() * 0.6), y: h * (0.25 + Math.random() * 0.35), wander: dir > 0 ? 0 : Math.PI, vx: dir * 30, vy: 0, speed: 34 });
    }
    schools.length = n;
  };

  /** The middle of each school wanders like a big, calm fish. */
  Aquarium.prototype.updateSchools = function (dt) {
    const world = this.world, { w, h } = world;
    for (const s of world.schools) {
      s.speed = 34 * (1 + world.cpu * 0.5);
      s.wander += (Math.random() - 0.5) * 1.1 * dt;
      let dx = Math.cos(s.wander), dy = Math.sin(s.wander) * 0.35;
      const m = Math.min(w * 0.3, h * 0.22);
      let edge = true;
      if (s.x < m) dx += (m - s.x) / m * 2;
      else if (s.x > w - m) dx -= (s.x - (w - m)) / m * 2;
      else edge = false;
      if (s.y < h * 0.2) { dy += 0.9; edge = true; }
      else if (s.y > h * 0.62) { dy -= 0.9; edge = true; }
      if (edge) s.wander = Math.atan2(Math.sin(s.wander) + dy * dt * 2, Math.cos(s.wander) + dx * dt * 2);
      const d = Math.hypot(dx, dy) || 1, k = Math.min(1, dt * 0.7);
      s.vx += (dx / d * s.speed - s.vx) * k;
      s.vy += (dy / d * s.speed - s.vy) * k;
      s.x += (s.vx + world.current * 0.18) * dt;
      s.y += s.vy * dt;
    }
  };

  Aquarium.prototype.refreshPredators = function () {
    const preds = this.world.predators;
    preds.length = 0;
    for (let i = 0; i < this.fish.length; i++) {
      const f = this.fish[i];
      if (f.kind === 'game' && f.state !== 'leave') preds.push(f);
    }
  };

  function compact(list) {
    let j = 0, removed = false;
    for (let i = 0; i < list.length; i++) {
      if (!list[i].dead) list[j++] = list[i];
      else removed = true;
    }
    list.length = j;
    return removed;
  }

  Aquarium.prototype.update = function (dt) {
    const world = this.world;
    world.time += dt;
    world.cpu += (this.cpuTarget - world.cpu) * Math.min(1, dt * 0.8);
    world.net += (this.targets.net - world.net) * Math.min(1, dt * 0.5);
    world.gpu += (this.targets.gpu - world.gpu) * Math.min(1, dt * 0.6);
    world.murk += (this.targets.murk - world.murk) * Math.min(1, dt * 0.08); // takes about half a minute
    this.updateSchools(dt);
    this.env.update(dt, world);
    for (let i = 0; i < this.fish.length; i++) this.fish[i].update(dt, world);
    for (let i = 0; i < this.plankton.length; i++) this.plankton[i].update(dt, world);
    this.herald.update(dt, world, this.options.renderScale);
    if (compact(this.fish)) {
      if (this.highlight && this.highlight.dead) this.highlight = null;
      this.refreshPredators();
    }
    compact(this.plankton);
    this.updateLabels(dt);
  };

  Aquarium.prototype.updateLabels = function (dt) {
    this.labels.update(dt, this.world, this.options.renderScale, this.highlight, this.hats());
  };

  Aquarium.prototype.render = function () {
    const ctx = this.ctx;
    const s = this.options.renderScale;
    if (ctx.begin) ctx.begin();
    ctx.setTransform(s, 0, 0, s, 0, 0);
    ctx.imageSmoothingEnabled = true;
    this.env.drawBack(ctx, this.world);
    this.env.drawPlankton(ctx, this.plankton, this.colorFn || (this.colorFn = (c) => this.colorOf(c)));

    const sprites = this.sprites, festive = this.hats();
    for (let i = 0; i < this.fish.length; i++) {
      const f = this.fish[i];
      const L = f.drawLen();
      const face = Math.abs(f.face) < 0.12 ? (f.face < 0 ? -0.12 : 0.12) : f.face;
      if (f.hung && f.sp.bones) {
        // Same area as the living fish, in natural bone colour, without swimming moves.
        const b = f.sp.bones;
        const len = L * Math.sqrt((b.w / b.h) / (f.sp.w / f.sp.h));
        sprites.draw(ctx, b, f.x, f.y, len, f.z, face, 0, 0, f.tilt, f.alpha, f === this.highlight, undefined, festive && festive.hat(b, f.kind, len, f.z));
        continue;
      }
      const amp = L * (f.sp.h / f.sp.w) * 0.05 * f.sp.wiggle;
      // The hovered fish is drawn with the pack's outlined variant.
      sprites.draw(ctx, f.sp, f.x, f.y, L, f.z, face, f.phase, amp, f.tilt, f.alpha, f === this.highlight, this.colorOf(f), festive && festive.hat(f.sp, f.kind, L, f.z));
    }

    if (this.highlight && this.highlight.type === 'plankton') this.drawHighlight(ctx, this.highlight);
    this.env.drawFront(ctx, this.world);
    this.labels.draw(ctx, s);
    this.herald.draw(ctx); // last, so no bubble covers the text
    if (ctx.end) ctx.end();
  };

  Aquarium.prototype.drawHighlight = function (ctx, c) {
    ctx.save();
    ctx.strokeStyle = 'rgba(200,245,255,0.7)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.arc(c.x, c.y, Math.max(8, c.r * 3), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  };

  Aquarium.prototype.frame = function (dt) {
    this.update(dt);
    this.render();
  };

  Aquarium.prototype.hitTest = function (x, y) {
    return PP.hover.hitTest(this.fish, this.plankton, x, y);
  };

  Aquarium.prototype.setHighlight = function (c) { this.highlight = c || null; };

  PP.Aquarium = Aquarium;
})(window.ProcessPond = window.ProcessPond || {});

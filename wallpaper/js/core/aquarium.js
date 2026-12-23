/*
 * The aquarium: owns the creatures and draws them on a <canvas>.
 * It knows nothing about where the process list comes from (fake data,
 * WebSocket helper, Tauri) or where it runs (browser, Lively): main.js wires that up.
 *
 * API:
 *   const aq = new ProcessPond.Aquarium(canvas, { assets, options })   // assets = ProcessPond.ASSETS
 *   await aq.ready()
 *   aq.resize(cssWidth, cssHeight)
 *   aq.applySnapshot({ processes: [{ pid, name, ramMB, kind?, id?, count? }] })
 *   aq.setCpu(0..1)
 *   aq.setOptions({ maxFish, showPlankton, renderScale, waterColor, colors: { game: [from, to], app, background, system } })
 *   aq.frame(dt)               // update + render
 *   aq.hitTest(x, y)           // creature under a point (CSS px) or null
 *   aq.setHighlight(creature)  // outline the hovered creature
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
  const DEFAULTS = { maxFish: 60, showPlankton: true, renderScale: 1, waterColor: '#2a8ccf', colors: DEFAULT_COLORS };

  function Aquarium(canvas, opts) {
    opts = opts || {};
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.assets = opts.assets;
    this.sprites = new PP.Sprites(opts.assets);
    this.env = new PP.Environment(this.sprites, opts.assets.decor);
    this.options = Object.assign({}, DEFAULTS, opts.options || {});
    this.options.colors = Object.assign({}, DEFAULT_COLORS, (opts.options || {}).colors);
    this.buildPalette();
    this.fish = [];       // sorted by depth, far -> near
    this.plankton = [];
    this.world = { w: 1, h: 1, floorY: 0, cpu: 0.15, current: 10, time: 0, predators: [], fish: this.fish, byKey: new Map() };
    this.cpuTarget = 0.15;
    this.lastSnapshot = null;
    this.hasSnapshot = false;
    this.highlight = null;
    this.env.setWaterColor(this.options.waterColor);
    this.sprites.setTint(this.env.hazeTint());
  }

  Aquarium.prototype.ready = function () {
    return this.sprites.load().then(() => this.env.buildBackground());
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
    this.sprites.clearCache();
  };

  Aquarium.prototype.setOptions = function (o) {
    const prev = this.options;
    this.options = Object.assign({}, prev, o);
    if (o.colors) { // the sprite cache keys include the colour, so no cache reset is needed
      this.options.colors = Object.assign({}, prev.colors, o.colors);
      this.buildPalette();
    }
    if (o.waterColor && o.waterColor !== prev.waterColor) {
      this.env.setWaterColor(o.waterColor);
      this.sprites.setTint(this.env.hazeTint());
    }
    if (o.renderScale && o.renderScale !== prev.renderScale) this.resize(this.world.w, this.world.h);
    if ((o.maxFish !== undefined && o.maxFish !== prev.maxFish) ||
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
    const desired = new Map();
    for (let i = 0; i < snap.processes.length; i++) {
      const p = snap.processes[i];
      if (p == null || p.pid == null) continue;
      const kind = PP.species.classify(p);
      if (kind === 'system') {
        if (opts.showPlankton) desired.set(PP.processKey(p), { p, kind, as: 'plankton' });
      } else {
        candidates.push({ p, kind, as: 'fish' });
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
        c.pid = d.p.pid;
        c.count = d.p.count || 1;
        c.kind = d.kind; // app <-> background: the fish only changes colour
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
        this.fish.push(c);
        addedFish = true;
      } else {
        c = new PP.Plankton(d.p, world, isNew, d.kind);
        this.plankton.push(c);
      }
      c.shade = PP.species.shadeOf(d.p.name);
      byKey.set(key, c);
    }
    if (addedFish) this.fish.sort((a, b) => b.z - a.z);
    this.refreshPredators();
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
    this.env.update(dt, world);
    for (let i = 0; i < this.fish.length; i++) this.fish[i].update(dt, world);
    for (let i = 0; i < this.plankton.length; i++) this.plankton[i].update(dt, world);
    if (compact(this.fish)) {
      if (this.highlight && this.highlight.dead) this.highlight = null;
      this.refreshPredators();
    }
    compact(this.plankton);
  };

  Aquarium.prototype.render = function () {
    const ctx = this.ctx;
    const s = this.options.renderScale;
    ctx.setTransform(s, 0, 0, s, 0, 0);
    ctx.imageSmoothingEnabled = true;
    this.env.drawBack(ctx);
    this.env.drawPlankton(ctx, this.plankton, this.colorFn || (this.colorFn = (c) => this.colorOf(c)));

    const sprites = this.sprites;
    for (let i = 0; i < this.fish.length; i++) {
      const f = this.fish[i];
      const L = f.drawLen();
      const face = Math.abs(f.face) < 0.12 ? (f.face < 0 ? -0.12 : 0.12) : f.face;
      const amp = L * (f.sp.h / f.sp.w) * 0.05 * f.sp.wiggle;
      // The hovered fish is drawn with the pack's outlined variant.
      sprites.draw(ctx, f.sp, f.x, f.y, L, f.z, face, f.phase, amp, f.tilt, f.alpha, f === this.highlight, this.colorOf(f));
    }

    if (this.highlight && this.highlight.type === 'plankton') this.drawHighlight(ctx, this.highlight);
    this.env.drawFront(ctx);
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

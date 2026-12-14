/*
 * Surroundings built from the Kenney Fish Pack tiles:
 *   water gradient → far hills with rock/seaweed silhouettes → sand → rocks → dirt
 * All of that is static and drawn ONCE per resize into a cached canvas.
 * Per frame only light rays, marine snow, swaying seaweed and bubbles are drawn.
 * CPU load (world.cpu, 0..1) drives the water current, the number of bubbles
 * and how fast the light flickers. Fixed-size pools: no allocations per frame.
 */
(function (PP) {
  'use strict';

  const TAU = Math.PI * 2;
  const MAX_BUBBLES = 160;
  const SNOW_COUNT = 50;

  function hexToRgb(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
    const n = m ? parseInt(m[1], 16) : 0x2a8ccf;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function mix(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
  function css(c, a) {
    const r = Math.round(c[0]), g = Math.round(c[1]), b = Math.round(c[2]);
    return a === undefined ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${a})`;
  }
  function toHex(c) { return '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join(''); }

  // Deterministic RNG: the seabed looks the same after every resize.
  function rng(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function pick(r, list) { return list[Math.floor(r() * list.length)]; }

  /**
   * Top tiles whose left and right edges sit at the same height, so a row of them
   * forms one unbroken wavy line. In the Kenney pack the c and d variants meet the
   * cell edge 2 units lower than the others, so mixing them in leaves visible steps.
   */
  function seamless(list) { return list.filter((n) => !/_top_[cd]$/.test(n)); }

  /** A row of n tiles from `list`, never the same tile twice in a row. */
  function chain(r, list, n) {
    const out = [];
    for (let i = 0; i < n; i++) {
      let t;
      do { t = pick(r, list); } while (list.length > 1 && t === out[i - 1]);
      out.push(t);
    }
    return out;
  }

  /**
   * A fill row: mostly the plain tiles (a, b), now and then a starfish or a shell
   * (c, d), but never two of those next to each other.
   */
  function fillRow(r, list, n, chance) {
    const plain = list.slice(0, 2), extra = list.slice(2);
    const out = [];
    for (let i = 0; i < n; i++) {
      const prevExtra = extra.indexOf(out[i - 1]) >= 0;
      out.push(!prevExtra && extra.length && r() < chance ? pick(r, extra) : pick(r, plain));
    }
    return out;
  }

  function Environment(sprites, decor) {
    this.sprites = sprites;
    this.decor = decor;
    this.w = 0; this.h = 0; this.scale = 1;
    this.tile = 64;
    this.water = hexToRgb('#2a8ccf');
    this.bg = null;
    this.time = 0;
    this.current = 10;
    this.rayPhase = 0;
    this.bubbleAcc = 0;
    this.bubbles = [];
    for (let i = 0; i < MAX_BUBBLES; i++) this.bubbles.push({ on: false, x: 0, y: 0, r: 0, vy: 0, ph: 0, img: 0 });
    this.snow = [];
    for (let i = 0; i < SNOW_COUNT; i++) this.snow.push({ x: Math.random(), y: Math.random(), s: 0.5 + Math.random(), a: 0.15 + Math.random() * 0.3 });
    this.vents = [];
    this.weeds = [];
    this.rays = [];
    this.sandY = 0;
    this.glows = new Map(); // colour -> glow sprite
    this.raySprite = makeRaySprite();
  }

  /** Soft glowing dot in the given colour, white-ish in the centre. */
  function makeGlowSprite(hex) {
    const col = hexToRgb(hex);
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    grd.addColorStop(0, css(mix(col, [255, 255, 255], 0.75), 0.95));
    grd.addColorStop(0.25, css(col, 0.6));
    grd.addColorStop(1, css(col, 0));
    g.fillStyle = grd;
    g.fillRect(0, 0, 32, 32);
    return c;
  }

  function makeRaySprite() {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 256;
    const g = c.getContext('2d');
    const lg = g.createLinearGradient(0, 0, 0, 256);
    lg.addColorStop(0, 'rgba(240,252,255,0.32)');
    lg.addColorStop(1, 'rgba(240,252,255,0)');
    g.fillStyle = lg;
    g.fillRect(0, 0, 64, 256);
    g.globalCompositeOperation = 'destination-in';
    const hg = g.createLinearGradient(0, 0, 64, 0);
    hg.addColorStop(0, 'rgba(0,0,0,0)');
    hg.addColorStop(0.5, 'rgba(0,0,0,1)');
    hg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = hg;
    g.fillRect(0, 0, 64, 256);
    return c;
  }

  Environment.prototype.setWaterColor = function (hex) {
    this.water = hexToRgb(hex);
    if (this.w) this.buildBackground();
  };

  /** Haze colour for far-away fish: they fade into pale water, like distant silhouettes. */
  Environment.prototype.hazeTint = function () { return toHex(mix(this.water, [225, 245, 252], 0.55)); };

  /** Lowest y fish should swim to (top of the sand). */
  Environment.prototype.floorY = function () { return this.sandY + this.tile * 0.15; };

  Environment.prototype.resize = function (w, h, scale) {
    this.w = w; this.h = h; this.scale = scale;
    // Tile size follows the screen height: ~92 px at 1080p.
    this.tile = Math.max(40, Math.min(160, Math.round(h * 0.085)));
    const T = this.tile;
    this.sandY = h - 2.5 * T;
    const r = rng(1234);

    this.vents = [r() * 0.25 + 0.08, r() * 0.2 + 0.45, r() * 0.2 + 0.75].map((v) => v * w);

    // Swaying seaweed on the sand (drawn every frame).
    this.weeds = [];
    const n = Math.max(4, Math.round(w / (T * 1.6)));
    for (let i = 0; i < n; i++) {
      this.weeds.push({
        name: pick(r, this.decor.weeds),
        x: (i + 0.15 + r() * 0.7) / n * w,
        y: this.sandY + T * (0.35 + r() * 0.95),          // lower on screen = nearer
        size: T * (1.2 + r() * 0.9),
        ph: r() * TAU,
        f: 0.5 + r() * 0.5,
      });
    }
    this.weeds.sort((a, b) => a.y - b.y);

    this.rays = [];
    for (let i = 0; i < 5; i++) {
      this.rays.push({ x: (0.1 + i * 0.2 + (r() - 0.5) * 0.1) * w, w: w * (0.05 + r() * 0.07), skew: -0.25 + r() * 0.15, ph: r() * TAU });
    }
    this.buildBackground();
  };

  /** Draws `name` scaled so one 64-unit cell = `cell` px, with its cell's top-left at (x, y). */
  Environment.prototype.blit = function (g, name, x, y, cell) {
    const img = this.sprites.image(name);
    if (img) g.drawImage(img, Math.round(x), Math.round(y), Math.ceil(cell) + 1, Math.ceil(cell) + 1);
  };

  /** Draws `name` standing on a baseline: bottom of its visible bounds at y, centred on x. */
  Environment.prototype.stand = function (g, name, x, y, cell, flip) {
    const img = this.sprites.image(name);
    const b = this.sprites.assets.images[name];
    if (!img || !b) return;
    const s = cell / 64;
    g.save();
    g.translate(x, y);
    if (flip) g.scale(-1, 1);
    g.drawImage(img, -(b[0] + b[2] / 2) * s, -(b[1] + b[3]) * s, cell, cell);
    g.restore();
  };

  Environment.prototype.buildBackground = function () {
    if (!this.w) return;
    const W = Math.max(1, Math.round(this.w * this.scale));
    const H = Math.max(1, Math.round(this.h * this.scale));
    const c = this.bg && this.bg.width === W && this.bg.height === H ? this.bg : document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    g.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    const w = this.w, h = this.h, T = this.tile, water = this.water, d = this.decor;
    const r = rng(99);
    const cols = Math.ceil(w / T) + 1;

    // 1. Water: light at the surface, deeper toward the bottom.
    const grd = g.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, css(mix(water, [235, 250, 255], 0.5)));
    grd.addColorStop(0.45, css(water));
    grd.addColorStop(1, css(mix(water, [6, 30, 60], 0.45)));
    g.fillStyle = grd;
    g.fillRect(0, 0, w, h);

    // 2. Far hills with rock and seaweed silhouettes, drawn on their own layer
    //    and tinted with the water colour so they blend into the distance.
    const layer = document.createElement('canvas');
    layer.width = W; layer.height = H;
    const lg = layer.getContext('2d');
    lg.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    const farT = T * 0.9;
    const farY = h - 3.1 * T;
    const items = Math.round(w / (farT * 0.8));
    for (let i = 0; i < items; i++) {
      const name = r() < 0.3 ? pick(r, d.farRocks) : pick(r, d.farWeeds);
      this.stand(lg, name, r() * w, farY + farT * (0.3 + r() * 0.3), farT * (0.8 + r() * 0.8), r() < 0.5);
    }
    for (let i = 0; i < cols * 2; i++) this.blit(lg, d.farTop[0], i * farT, farY, farT);
    for (let y = farY + farT; y < h; y += farT) {
      for (let i = 0; i < cols * 2; i++) this.blit(lg, d.far[0], i * farT, y, farT);
    }
    lg.globalCompositeOperation = 'source-atop';
    lg.fillStyle = css(mix(water, [230, 248, 255], 0.45), 0.55);
    lg.fillRect(0, 0, w, h);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(layer, 0, 0);
    g.setTransform(this.scale, 0, 0, this.scale, 0, 0);

    // 3. Sand from the pack's tiles: an unbroken wavy top row, then fill rows.
    //    Starfish and shells only go where the dirt bank won't hide them.
    const sandY = this.sandY;
    const dirtY = h - T * 0.7;
    for (let y = sandY + T; y < h; y += T) {
      const tiles = fillRow(r, d.sand, cols, y + T * 0.75 < dirtY ? 0.12 : 0);
      for (let i = 0; i < cols; i++) this.blit(g, tiles[i], i * T, y, T);
    }
    const top = chain(r, seamless(d.sandTop), cols);
    for (let i = 0; i < cols; i++) this.blit(g, top[i], i * T, sandY, T);

    // 4. Rocks resting on the sand, in small clusters (a big one, sometimes a small one beside it).
    const groups = Math.max(2, Math.round(w / (T * 5)));
    for (let i = 0; i < groups; i++) {
      const cx = (i + 0.2 + r() * 0.6) / groups * w;
      const depth = r();                                   // 0 far .. 1 near
      const base = sandY + T * (0.5 + depth * 0.9);
      const size = T * (0.8 + depth * 0.5 + r() * 0.3);
      const flip = r() < 0.5;
      if (r() < 0.6) this.stand(g, pick(r, d.rocks), cx + (flip ? -1 : 1) * size * 0.5, base + T * 0.1, size * 0.55, !flip);
      this.stand(g, pick(r, d.rocks), cx, base, size, flip);
    }

    // 5. Dirt bank in front, at the very bottom: also an unbroken top line.
    const dirtTop = chain(r, seamless(d.dirtTop), cols);
    for (let i = 0; i < cols; i++) this.blit(g, dirtTop[i], i * T, dirtY, T);
    for (let y = dirtY + T; y < h; y += T) {
      const tiles = fillRow(r, d.dirt, cols, 0.1);
      for (let i = 0; i < cols; i++) this.blit(g, tiles[i], i * T, y, T);
    }

    // 6. Soft vignette.
    const vg = g.createRadialGradient(w / 2, h * 0.45, Math.min(w, h) * 0.4, w / 2, h * 0.45, Math.max(w, h) * 0.8);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,10,25,0.28)');
    g.fillStyle = vg;
    g.fillRect(0, 0, w, h);

    this.bg = c;
  };

  Environment.prototype.update = function (dt, world) {
    this.time += dt;
    const cpu = world.cpu;
    // Water current: gentle drift that speeds up with CPU load.
    const target = (8 + cpu * 55) * (0.75 + 0.25 * Math.sin(this.time * 0.07));
    this.current += (target - this.current) * Math.min(1, dt * 0.5);
    world.current = this.current;
    this.rayPhase += dt * (0.25 + cpu * 1.6);

    // Bubbles.
    this.bubbleAcc += dt * (1.2 + cpu * 28);
    while (this.bubbleAcc >= 1) {
      this.bubbleAcc -= 1;
      this.spawnBubble();
    }
    const bubbles = this.bubbles;
    for (let i = 0; i < bubbles.length; i++) {
      const b = bubbles[i];
      if (!b.on) continue;
      b.ph += dt * 3;
      b.y -= b.vy * dt;
      b.x += (Math.sin(b.ph) * 12 + this.current * 0.6) * dt;
      if (b.y < -10) b.on = false;
    }

    // Marine snow (normalized coordinates).
    for (let i = 0; i < this.snow.length; i++) {
      const s = this.snow[i];
      s.y += dt * 0.006 * s.s;
      s.x += dt * this.current * 0.3 * s.s / Math.max(this.w, 1);
      if (s.y > 1) s.y -= 1;
      if (s.x > 1) s.x -= 1;
    }
  };

  Environment.prototype.spawnBubble = function () {
    const bubbles = this.bubbles;
    for (let i = 0; i < bubbles.length; i++) {
      const b = bubbles[i];
      if (b.on) continue;
      b.on = true;
      const fromVent = Math.random() < 0.7 && this.vents.length;
      b.x = fromVent ? this.vents[(Math.random() * this.vents.length) | 0] + (Math.random() - 0.5) * 16 : Math.random() * this.w;
      b.y = this.sandY + this.tile * 0.4 + Math.random() * 10;
      b.r = 2 + Math.random() * Math.random() * 7;
      b.vy = 35 + Math.random() * 40 + b.r * 6;
      b.ph = Math.random() * TAU;
      b.img = (Math.random() * 3) | 0;
      return;
    }
  };

  Environment.prototype.drawBack = function (ctx) {
    const w = this.w, h = this.h;
    if (this.bg) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(this.bg, 0, 0);
      ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    }

    // Light rays from the surface.
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < this.rays.length; i++) {
      const r = this.rays[i];
      const a = 0.35 + 0.35 * Math.sin(this.rayPhase + r.ph) * Math.sin(this.rayPhase * 0.37 + r.ph * 2);
      if (a <= 0.02) continue;
      ctx.globalAlpha = a;
      ctx.setTransform(this.scale, 0, r.skew * this.scale, this.scale, (r.x + Math.sin(this.time * 0.1 + r.ph) * 20) * this.scale, 0);
      ctx.drawImage(this.raySprite, -r.w / 2, 0, r.w, h * 0.8);
    }
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    // Marine snow.
    ctx.fillStyle = 'rgb(235,248,252)';
    for (let i = 0; i < this.snow.length; i++) {
      const s = this.snow[i];
      ctx.globalAlpha = s.a;
      ctx.fillRect(s.x * w, s.y * h, s.s * 1.6, s.s * 1.6);
    }
    ctx.globalAlpha = 1;

    // Seaweed swaying with the current: the sprite is skewed around its base.
    const bend = Math.min(0.25, this.current / 400);
    for (let i = 0; i < this.weeds.length; i++) {
      const wd = this.weeds[i];
      const img = this.sprites.getImage(wd.name, wd.size);
      if (!img) continue;
      const cw = img.canvas.width, ch = img.canvas.height;
      const skew = Math.sin(this.time * wd.f + wd.ph) * 0.12 + bend;
      ctx.setTransform(this.scale, 0, -skew * this.scale, this.scale, wd.x * this.scale, wd.y * this.scale);
      ctx.drawImage(img.canvas, -cw / 2, -ch, cw, ch);
    }
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
  };

  /** Plankton glows in the colour of its process (colorOf(p) gives a '#rrggbb'). */
  Environment.prototype.drawPlankton = function (ctx, list, colorOf) {
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      const hex = colorOf(p);
      let g = this.glows.get(hex);
      if (!g) { g = makeGlowSprite(hex); this.glows.set(hex, g); }
      const s = p.r * 7 * (1 - p.z * 0.3);
      ctx.globalAlpha = p.alpha * (0.95 - p.z * 0.35) * (0.7 + 0.3 * Math.sin(p.phase * 3));
      ctx.drawImage(g, p.x - s / 2, p.y - s / 2, s, s);
    }
    ctx.globalAlpha = 1;
  };

  Environment.prototype.drawFront = function (ctx) {
    const bubbles = this.bubbles, names = this.decor.bubbles;
    for (let i = 0; i < bubbles.length; i++) {
      const b = bubbles[i];
      if (!b.on) continue;
      const d = b.r * 2;
      const img = this.sprites.getImage(names[b.img % names.length], 96);
      if (img) ctx.drawImage(img.canvas, b.x - b.r, b.y - b.r, d, d);
    }
  };

  PP.Environment = Environment;
})(window.ProcessPond = window.ProcessPond || {});

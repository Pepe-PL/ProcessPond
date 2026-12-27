/*
 * Surroundings built from the Kenney Fish Pack. The seabed is a valley with one reef:
 *   water → two misty ridges → back dune → REEF → main sand → sand fold → (fish) → dark banks
 *
 * Rules that hold the picture together:
 *   - the ground is never a flat strip: tiles are laid along a height profile (see GROUND);
 *   - everything grows from BEHIND a crest, so no sprite shows its flat bottom edge;
 *   - pink and orange belong to the reef only; plants elsewhere are green and muted,
 *     so the fish stay the most colourful thing on screen;
 *   - the left and the middle stay calm (desktop icons), the bottom ~0.5 tile may be
 *     covered by the taskbar.
 *
 * The ground layers are drawn once per resize into cached canvases. Per frame only light
 * rays, marine snow, plants (swaying), reef rocks and bubbles are drawn.
 * CPU load (world.cpu, 0..1) drives the water current, the number of bubbles
 * and how fast the light flickers. Downloads (world.net) add to the current, the graphics
 * card (world.gpu) lights up the reef, full memory (world.murk) makes the water murky and
 * music (hit(strength, period) on every beat) makes the plants dance. Fixed-size pools: no allocations per frame.
 */
(function (PP) {
  'use strict';

  const TAU = Math.PI * 2;
  const MAX_BUBBLES = 160;
  const SNOW_COUNT = 50;

  const SPRINGS = [1.9, 2.5, 3.2].map((f) => f * TAU); // how fast they swing, big plants slower
  const DAMPING = 0.3;     // a note is over after about one swing
  const PLUCK = 0.16;      // how far a strong note bends a plant (the beat: up to 0.13..0.22)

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

  /** Smooth hill: 1 at u = c, fading to 0 over about 2 * s. */
  function hill(u, c, s) { const d = (u - c) / s; return Math.exp(-d * d); }

  const REEF_X = 0.71, TREE_X = 0.47, SIGN_X = 0.22;

  /** Height of each ground layer above the bottom edge, in tiles; u = 0..1 across the screen. */
  const GROUND = {
    farRidge: (u) => 3.0 + 0.75 * hill(u, 0.3, 0.16) + 0.5 * hill(u, 0.98, 0.14) + 0.12 * Math.sin(u * 17),
    nearRidge: (u) => 2.45 + 0.7 * hill(u, 0.08, 0.13) + 0.55 * hill(u, 0.52, 0.12) + 0.1 * Math.sin(u * 13 + 2),
    backDune: (u) => 2.0 + 0.35 * hill(u, 0.22, 0.14) + 0.5 * hill(u, 0.86, 0.16),
    sand: (u) => 1.5 + 0.8 * hill(u, REEF_X, 0.17) + 0.3 * hill(u, 0.02, 0.14) + 0.05 * Math.sin(u * 19),
    fold: (u) => 0.85 + 0.3 * hill(u, 0.3, 0.2) - 0.25 * hill(u, 0.62, 0.12) + 0.3 * hill(u, 0.92, 0.12),
    bank: (u) => -0.5 + 2.1 * hill(u, 1.06, 0.17) + 1.7 * hill(u, -0.06, 0.16),
  };

  /**
   * The reef, back to front: [sprite, dx, dy, size, flip]. dx and dy (up) are in tiles from
   * the reef's foot, size is the sprite's 64-unit cell in tiles.
   */
  const REEF = [
    ['seaweed_green_a', -2.3, -0.2, 3.9],
    ['seaweed_green_a', 2.5, -0.2, 3.3, true],
    ['seaweed_pink_a', 0.5, 0.85, 3.1],
    ['rock_b', 0.4, -0.3, 5.2],
    ['seaweed_pink_a', -1.35, -0.2, 2.9, true],
    ['seaweed_orange_a', 1.85, 1.0, 1.9],
    ['rock_a', 1.75, -0.3, 3.3, true],
    ['seaweed_pink_b', 0.45, -0.1, 2.3],
    ['rock_a', -0.75, -0.3, 2.5],
    ['seaweed_grass_b', -2.5, -0.2, 2.1],
    ['seaweed_orange_b', -1.75, -0.15, 1.5],
    ['seaweed_pink_c', 3.0, -0.2, 1.7],
    ['rock_b', 0.65, -0.35, 1.5, true],
  ];

  /** Other plants: [sprite, u, size, flip] behind the crest of the given ground layer. */
  const PLANTS = {
    backDune: [
      ['seaweed_green_d', 0.2, 1.5], ['seaweed_grass_a', 0.225, 1.2], ['rock_b', 0.255, 1.4], ['seaweed_green_b', 0.93, 1.8],
    ],
    sand: [
      ['seaweed_grass_b', 0.035, 2.0], ['rock_a', 0.075, 1.7], ['seaweed_green_c', 0.105, 1.5], ['seaweed_grass_a', 0.42, 1.0],
    ],
    fold: [
      ['seaweed_grass_a', 0.285, 1.0], ['rock_b', 0.315, 0.9, true], ['seaweed_grass_b', 0.875, 1.2, true],
    ],
    bank: [
      ['seaweed_green_a', 0.012, 3.6], ['seaweed_grass_b', 0.062, 2.5, true],
      ['seaweed_grass_b', 0.925, 2.3], ['seaweed_green_a', 0.985, 4.2, true],
    ],
  };

  function Environment(sprites, decor) {
    this.sprites = sprites;
    this.decor = decor;
    this.w = 0; this.h = 0; this.scale = 1;
    this.tile = 64;
    this.water = hexToRgb('#2a8ccf');
    this.mood = null;   // light of the scene, see mood.js
    this.festive = null; // Christmas decorations, see festive.js
    this.sign = new PP.Sign(sprites);
    this.snowy = new WeakMap(); // canvas of a rock -> the same with snow
    // Music: the plants swing like a pendulum that reaches one side exactly on every beat.
    this.beat = 0;      // flash of the last beat, fades in ~0.2 s
    this.lean = 0;      // where the plants lean now, -1..1
    this.dance = 0;     // how far they swing, and what the last beat asked for
    this.danceTo = 0;
    this.phase = 0;     // of the swing; a multiple of PI = on a beat
    this.phaseFix = 0;  // correction still to be made, spread over some frames
    this.period = 0;    // s between beats
    this.quiet = 0;     // s since the last beat
    // Loud music makes the plants grow, quiet music makes them shrink; 0.5 = their own height.
    this.loud = 0.5;
    this.loudTo = 0.5;
    this.loudAge = 0;   // s since the last reading
    // Each note plucks the plants like a string: they spring aside and swing back. Low, middle and
    // top notes have a spring each; big plants follow mostly the low ones, small ones the top ones.
    this.springs = SPRINGS.map(() => ({ x: 0, v: 0 }));
    this.reef = { x: 0, y: 0, r: 0 };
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
    this.layers = {};   // name -> { canvas, y }: ground drawn over the plants behind it
    this.plants = {};   // name -> plants and rocks standing behind that layer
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

  Environment.prototype.setMood = function (mood) {
    this.mood = mood;
    this.water = hexToRgb(mood.water);
    if (!mood.christmas) this.festive = null;
    else if (this.festive) this.festive.clear();
    else this.festive = new PP.Festive(this.sprites);
    if (this.w) this.resize(this.w, this.h, this.scale); // the plants are tinted too
  };

  /** Haze colour for far-away fish: they fade into pale water, like distant silhouettes. */
  Environment.prototype.hazeTint = function () { return toHex(mix(this.water, [225, 245, 252], 0.55)); };

  /** Lowest y fish should swim to (top of the sand). */
  Environment.prototype.floorY = function () { return this.sandY + this.tile * 0.15; };

  /** Lowest crest under a sprite of the given width: on a slope its whole base stays hidden. */
  Environment.prototype.footing = function (layer, x, width) {
    return Math.max(this.crest(layer, x - width / 2), this.crest(layer, x), this.crest(layer, x + width / 2));
  };

  /** Screen y of a ground layer's crest at x. */
  Environment.prototype.crest = function (layer, x) { return this.h - GROUND[layer](x / this.w) * this.tile; };

  Environment.prototype.resize = function (w, h, scale) {
    this.w = w; this.h = h; this.scale = scale;
    // Tile size follows the screen height: ~92 px at 1080p.
    this.tile = Math.max(40, Math.min(160, Math.round(h * 0.085)));
    const T = this.tile;
    this.sandY = h - 2.2 * T;
    const r = rng(1234);

    // Bubbles rise from the reef and from two spots in the open sand.
    this.vents = [REEF_X - 0.02, REEF_X + 0.03, 0.4, 0.13].map((u) => u * w);

    // Plants and rocks. Distant ones take on the colour of the water, near ones darken.
    const mist = toHex(mix(this.water, [225, 245, 252], 0.25));
    const deep = toHex(mix(this.water, [6, 30, 60], 0.6));
    const LOOK = { backDune: [mist, 0.5], reef: [deep, 0.1], sand: [deep, 0.22], fold: [deep, 0.25], bank: [deep, 0.42] };
    const item = (layer, name, x, y, cell, flip, size = cell / T) => ({
      name, x, y, cell, flip: !!flip, tint: LOOK[layer][0], tintAlpha: LOOK[layer][1],
      sway: !/^(rock|seaweed_orange)/.test(name), // the orange coral is stiff
      ph: r() * TAU, f: 0.45 + r() * 0.35,
      dance: 0.13 + ((x * 0.618) % 1) * 0.09, // how far music moves it
      notes: size > 2.6 ? [1, 0.45, 0.2] : size > 1.6 ? [0.45, 1, 0.45] : [0.4, 0.7, 1.2],
    });
    this.plants = {};
    for (const layer of Object.keys(PLANTS)) {
      this.plants[layer] = PLANTS[layer].map(([name, u, size, flip]) =>
        item(layer, name, u * w, this.footing(layer, u * w, size * T * 0.75) + T * 0.2, size * T, flip));
    }
    // The reef stands behind the main sand and shrinks on narrow screens.
    const k = T * Math.min(1, w / (T * 13));
    const rx = REEF_X * w;
    this.plants.reef = REEF.map(([name, dx, dy, size, flip]) =>
      item('reef', name, rx + dx * k, this.footing('sand', rx + dx * k, size * k * 0.75) - dy * k, size * k, flip, size));

    this.reef = { x: rx + 0.5 * k, y: this.crest('sand', rx) - 1.6 * k, r: 5 * k };

    if (this.festive) {
      const tx = TREE_X * w;
      this.festive.resize(w, h, k, tx, this.footing('sand', tx, 2 * k) + 0.12 * T, deep, 0.06);
    }

    // The end of the post is buried, so the sign stands firmly.
    const sx = SIGN_X * w;
    this.sign.place(sx, this.crest('sand', sx) + 0.45 * k, 3.5 * k / 256);

    this.rays = [];
    for (let i = 0; i < 5; i++) {
      this.rays.push({ x: (0.1 + i * 0.2 + (r() - 0.5) * 0.1) * w, w: w * (0.05 + r() * 0.07), skew: -0.25 + r() * 0.15, ph: r() * TAU });
    }
    this.buildBackground();
  };

  /**
   * Ground made of tiles that follow the layer's height profile: a flat strip is assembled
   * first (unbroken top row, then fill rows) and copied column by column at the right height.
   * Only the plain fill tiles (a, b) are used: a starfish or shell cut in half by the next
   * layer looks like a mistake. Returns a canvas cropped to the part that is used, plus its y on screen.
   */
  Environment.prototype.ground = function (layer, top, fill, cell, r) {
    const s = this.scale, w = this.w, h = this.h;
    const W = Math.max(1, Math.round(w * s));
    let minY = h;
    for (let x = 0; x <= w; x += 8) minY = Math.min(minY, this.crest(layer, x));
    minY = Math.floor(minY);
    const depth = h - minY + 2;

    const c = Math.max(1, Math.round(cell * s)); // whole device pixels: no seams between tiles
    const cols = Math.ceil(W / c), rows = Math.ceil(depth * s / c);
    const strip = document.createElement('canvas');
    strip.width = W; strip.height = Math.max(1, rows * c);
    const g = strip.getContext('2d');
    for (let row = 0; row < rows; row++) {
      const names = chain(r, row === 0 ? seamless(top) : fill.slice(0, 2), cols);
      for (let i = 0; i < cols; i++) {
        const img = this.sprites.image(names[i]);
        if (img) g.drawImage(img, i * c, row * c, c, c);
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = Math.max(1, Math.ceil(depth * s));
    const cg = canvas.getContext('2d');
    for (let x = 0; x < W; x++) {
      cg.drawImage(strip, x, 0, 1, strip.height, x, (this.crest(layer, x / s) - minY) * s, 1, strip.height);
    }
    return { canvas, y: minY };
  };

  /** Shades a ground layer. stops: [position, rgb, alpha]; vertical unless `across` is set. */
  Environment.prototype.shade = function (layer, stops, across) {
    const { canvas } = layer, g = canvas.getContext('2d');
    const grd = across ? g.createLinearGradient(0, 0, canvas.width, 0) : g.createLinearGradient(0, 0, 0, canvas.height);
    for (const [at, col, a] of stops) grd.addColorStop(at, css(col, a));
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = grd;
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.globalCompositeOperation = 'source-over';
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
    const c = document.createElement('canvas'); // always a new one, see platform/webgl.js
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    g.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    const w = this.w, h = this.h, T = this.tile, water = this.water, d = this.decor;
    const r = rng(99);
    const deep = mix(water, [6, 30, 60], 0.6), pale = [225, 245, 252];

    // 1. Water: light at the surface, deeper toward the bottom.
    const grd = g.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, css(mix(water, this.mood.sky, this.mood.skyAmount)));
    grd.addColorStop(0.45, css(water));
    grd.addColorStop(1, css(mix(water, [6, 30, 60], 0.45)));
    g.fillStyle = grd;
    g.fillRect(0, 0, w, h);

    // 2. Two misty ridges with rock and seaweed silhouettes. The farther one is closer
    //    to the colour of the water behind it.
    const put = (ctx, layer) => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(layer.canvas, 0, Math.round(layer.y * this.scale));
      ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    };
    const RIDGES = [
      { layer: 'farRidge', cell: 0.8, col: mix(mix(water, deep, 0.3), pale, 0.1), groves: [0.1, 0.33, 0.6, 0.94], size: 1.0 },
      { layer: 'nearRidge', cell: 1, col: mix(mix(water, deep, 0.35), pale, 0.24), groves: [0.06, 0.5, 0.9], size: 1.5 },
    ];
    // Only tall, soft shapes: the spiky corals (e, f) turn into odd stars at this size.
    const tall = d.farWeeds.filter((n) => !/_[ef]$/.test(n));
    for (const ridge of RIDGES) {
      const sheet = document.createElement('canvas');
      sheet.width = W; sheet.height = H;
      const sg = sheet.getContext('2d');
      sg.setTransform(this.scale, 0, 0, this.scale, 0, 0);
      for (const u of ridge.groves) {
        // A grove: tallest in the middle, lower toward its ends, one rock beside it.
        const n = 4 + Math.floor(r() * 3);
        for (let i = 0; i < n; i++) {
          const t = n > 1 ? i / (n - 1) * 2 - 1 : 0;
          const x = u * w + (t * 1.7 + (r() - 0.5) * 0.4) * T * ridge.size;
          const size = T * ridge.size * (1.5 - Math.abs(t) * 0.7 + r() * 0.3);
          this.stand(sg, i === 1 ? pick(r, d.farRocks) : pick(r, tall), x, this.crest(ridge.layer, x) + T * 0.3, size, r() < 0.5);
        }
      }
      put(sg, this.ground(ridge.layer, d.farTop, d.far, T * ridge.cell, r));
      sg.setTransform(1, 0, 0, 1, 0, 0);
      sg.globalCompositeOperation = 'source-atop';
      sg.fillStyle = css(ridge.col);
      sg.fillRect(0, 0, W, H);
      sg.globalCompositeOperation = 'source-over';
      if (this.festive) this.festive.snow(sheet, T * 0.16 * this.scale, 0.3);
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.drawImage(sheet, 0, 0);
      g.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    }

    // 3. Ground layers. Tiles grow toward the viewer. Light falls on the clearing left of
    //    the reef; the sand turns blue with depth and toward the sides.
    const L = this.layers = {
      backDune: this.ground('backDune', d.sandTop, d.sand, T * 0.75, r),
      sand: this.ground('sand', d.sandTop, d.sand, T, r),
      fold: this.ground('fold', d.sandTop, d.sand, T * 1.25, r),
      bank: this.ground('bank', d.dirtTop, d.dirt, T * 1.5, r),
    };
    const warm = [255, 226, 160], umber = [58, 36, 40];
    this.shade(L.backDune, [[0, mix(water, pale, 0.3), 0.38], [1, water, 0.5]]);
    this.shade(L.sand, [[0, warm, 0.12], [0.45, warm, 0.05], [1, deep, 0.3]]);
    this.shade(L.sand, [[0, deep, 0.3], [0.25, deep, 0.05], [0.5, deep, 0], [0.8, deep, 0.05], [1, deep, 0.3]], true);
    this.shade(L.fold, [[0, warm, 0.2], [0.5, warm, 0.1], [1, umber, 0.2]]);
    this.shade(L.fold, [[0, deep, 0.35], [0.3, deep, 0.03], [0.55, deep, 0], [0.75, deep, 0.03], [1, deep, 0.35]], true);
    this.shade(L.bank, [[0, umber, 0.3], [1, umber, 0.65]]);

    if (this.festive) {
      for (const [name, thick] of [['backDune', 0.3], ['sand', 0.42], ['fold', 0.46], ['bank', 0.5]]) this.festive.snow(L[name].canvas, T * thick * this.scale);
    }

    // Light of the day: everything so far is multiplied by one colour.
    if (this.sprites.grade) {
      for (const name of Object.keys(L)) this.sprites.multiply(L[name].canvas, this.sprites.grade);
      g.globalCompositeOperation = 'multiply';
      g.fillStyle = this.sprites.grade;
      g.fillRect(0, 0, w, h);
      g.globalCompositeOperation = 'source-over';
    }

    // 4. Soft vignette.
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
    const target = (8 + cpu * 55 + world.net * 70) * (0.75 + 0.25 * Math.sin(this.time * 0.07));
    this.current += (target - this.current) * Math.min(1, dt * 0.5);
    world.current = this.current;
    this.rayPhase += dt * (0.25 + cpu * 1.6);
    this.beat *= Math.exp(-dt * 5);
    this.quiet += dt;
    this.loudAge += dt;
    if (this.loudAge > 0.5) this.loudTo = 0.5; // nothing plays
    this.loud += (this.loudTo - this.loud) * (1 - Math.exp(-dt * (this.loudTo > this.loud ? 22 : 7))); // up at once, down softly
    if (this.quiet > this.period * 1.6) this.danceTo = 0; // no more beats: back to the calm swaying
    this.dance += (this.danceTo - this.dance) * (1 - Math.exp(-dt * 2.5));
    if (this.period) {
      const fix = this.phaseFix * (1 - Math.exp(-dt * 6));
      this.phaseFix -= fix;
      this.phase = (this.phase + dt * Math.PI / this.period + fix) % TAU;
    }
    this.lean = this.dance * Math.cos(this.phase);
    this.swingSprings(dt);

    if (this.festive) this.festive.update(dt, this);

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

  Environment.prototype.swingSprings = function (dt) {
    for (let i = 0; i < SPRINGS.length; i++) {
      const s = this.springs[i], w = SPRINGS[i];
      if (!s.x && !s.v) continue;
      const fade = Math.exp(-DAMPING * w * dt), c = Math.cos(w * dt), k = Math.sin(w * dt); // exact, so any frame rate looks the same
      const x = s.x, v = s.v / w + DAMPING * x;
      s.x = fade * (x * c + v * k);
      s.v = w * (fade * (v * c - x * k) - DAMPING * s.x);
      if (Math.abs(s.x) + Math.abs(s.v) / w < 1e-4) s.x = s.v = 0;
    }
  };

  /** A note has begun: band 0 = low, 1 = middle, 2 = top; strength 0..1. */
  Environment.prototype.note = function (band, strength) {
    const s = this.springs[band], w = SPRINGS[band];
    const side = s.x > 0 || (s.x === 0 && band % 2) ? -1 : 1; // through the middle to the other side: a clear move for every note
    s.v = side * w * strength * 1.5;
  };

  /** How loud the music is now, 0..1. */
  Environment.prototype.setLoudness = function (level) { this.loudTo = level; this.loudAge = 0; };

  /** A beat of the music, strength 0..1; period = s to the next one, 0 = not known (then only a small pulse). */
  Environment.prototype.hit = function (strength, period) {
    this.beat = Math.max(this.beat, strength * (period ? 0.7 : 0.5));
    this.quiet = 0;
    if (!period) { this.danceTo = 0; return; }
    this.period = period;
    this.danceTo = strength;
    const off = Math.round(this.phase / Math.PI) * Math.PI - this.phase;
    if (this.dance < 0.05) { this.phase += off; this.phaseFix = 0; } else this.phaseFix = off;
  };

  /** A bubble at the given point (from a fish's mouth). */
  Environment.prototype.bubbleAt = function (x, y) {
    for (let i = 0; i < this.bubbles.length; i++) {
      const b = this.bubbles[i];
      if (b.on) continue;
      b.on = true;
      b.x = x; b.y = y;
      b.r = 1.5 + Math.random() * 3;
      b.vy = 40 + Math.random() * 30 + b.r * 6;
      b.ph = Math.random() * TAU;
      b.img = (Math.random() * 3) | 0;
      return;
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
      b.y = this.crest('sand', b.x) + this.tile * 0.15 + Math.random() * 10;
      b.r = 2 + Math.random() * Math.random() * 7;
      b.vy = 35 + Math.random() * 40 + b.r * 6;
      b.ph = Math.random() * TAU;
      b.img = (Math.random() * 3) | 0;
      return;
    }
  };

  Environment.prototype.drawBack = function (ctx, world) {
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
      const a = Math.min(1, (0.35 + 0.35 * Math.sin(this.rayPhase + r.ph) * Math.sin(this.rayPhase * 0.37 + r.ph * 2)) *
        this.mood.rays * (1 - world.murk * 0.7) * (1 + this.beat * 0.6));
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
    if (this.festive) this.festive.drawFlakes(ctx, w, h);

    this.drawPlants(ctx, this.plants.backDune);
    this.drawLayer(ctx, this.layers.backDune);
    this.drawPlants(ctx, this.plants.reef);
    this.drawReefLight(ctx, world.gpu);
    this.drawPlants(ctx, this.plants.sand);
    if (this.festive) this.festive.drawTree(ctx, this);
    this.sign.draw(ctx, this);
    this.drawLayer(ctx, this.layers.sand);
    this.drawPlants(ctx, this.plants.fold);
    this.drawLayer(ctx, this.layers.fold);
    this.drawMurk(ctx, world.murk * 0.5);
  };

  /** Corals glow when the graphics card works: nothing below 15%, full at 90%. */
  Environment.prototype.drawReefLight = function (ctx, gpu) {
    const a = Math.max(0, Math.min(1, (gpu - 0.15) / 0.75));
    if (a < 0.01) return;
    const { x, y, r } = this.reef;
    const pulse = 0.85 + 0.15 * Math.sin(this.time * 1.3);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.36 * a * pulse;
    ctx.drawImage(this.glow('#ff5fa8'), x - r, y - r * 0.8, r * 2, r * 1.6);
    ctx.globalAlpha = 0.26 * a * (1.7 - pulse);
    ctx.drawImage(this.glow('#33e0ff'), x - r * 1.5, y - r * 0.9, r * 1.7, r * 1.7);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  };

  /** Silt in the water: once behind the fish and once, thinner, in front of them. */
  Environment.prototype.drawMurk = function (ctx, alpha) {
    if (alpha < 0.005) return;
    const g = this.mood.grade;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = css([112 * g[0], 122 * g[1], 84 * g[2]]);
    ctx.fillRect(0, 0, this.w, this.h);
    ctx.globalAlpha = 1;
  };

  Environment.prototype.glow = function (hex) {
    let g = this.glows.get(hex);
    if (!g) { g = makeGlowSprite(hex); this.glows.set(hex, g); }
    return g;
  };

  Environment.prototype.drawLayer = function (ctx, layer) {
    if (!layer) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(layer.canvas, 0, Math.round(layer.y * this.scale));
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
  };

  /** How far the notes bend this plant now. */
  Environment.prototype.plucked = function (p) {
    const n = p.notes, s = this.springs;
    const x = n[0] * s[0].x + n[1] * s[1].x + n[2] * s[2].x;
    return PLUCK * x / (1 + 0.35 * Math.abs(x)); // many notes at once must not tear it off
  };

  /** Rocks stand still; plants are skewed around their base, swaying with the current. */
  Environment.prototype.drawPlants = function (ctx, list) {
    if (!list) return;
    const s = this.scale, density = this.sprites.density, bend = Math.min(0.24, this.current / 450);
    const swing = 0.09 * (1 - 0.7 * this.dance), stretch = 0.7 + this.loud * 0.6;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      const img = this.sprites.getImage(p.name, p.cell * density, false, p.tint, p.tintAlpha);
      if (!img) continue;
      let canvas = img.canvas;
      if (this.festive && !p.sway && p.name.startsWith('rock')) canvas = this.withSnow(canvas, p.cell * density);
      const cw = canvas.width / density, ch = canvas.height / density;
      const skew = p.sway ? Math.sin(this.time * p.f + p.ph) * swing + bend + this.lean * p.dance + this.plucked(p) : 0;
      ctx.setTransform(p.flip ? -s : s, 0, -skew * s, p.sway ? s * stretch : s, p.x * s, p.y * s);
      ctx.drawImage(canvas, -cw / 2, -ch, cw, ch);
    }
    ctx.setTransform(s, 0, 0, s, 0, 0);
  };

  /** The picture of a rock with snow on it. Kept as long as the picture itself. */
  Environment.prototype.withSnow = function (canvas, cell) {
    let c = this.snowy.get(canvas);
    if (c) return c;
    c = document.createElement('canvas');
    c.width = canvas.width; c.height = canvas.height;
    c.getContext('2d').drawImage(canvas, 0, 0);
    this.festive.snow(c, cell * 0.09, 1, this.sprites.grade);
    this.snowy.set(canvas, c);
    return c;
  };

  /** Plankton glows in the colour of its process (colorOf(p) gives a '#rrggbb'). */
  Environment.prototype.drawPlankton = function (ctx, list, colorOf) {
    const light = this.mood.glow, size = 7 * Math.sqrt(light);
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      const g = this.glow(colorOf(p));
      const s = p.r * size * (1 - p.z * 0.3);
      ctx.globalAlpha = p.alpha * Math.min(1, light) * (0.95 - p.z * 0.35) * (0.7 + 0.3 * Math.sin(p.phase * 3));
      ctx.drawImage(g, p.x - s / 2, p.y - s / 2, s, s);
    }
    ctx.globalAlpha = 1;
  };

  Environment.prototype.drawFront = function (ctx, world) {
    const bubbles = this.bubbles, names = this.decor.bubbles;
    for (let i = 0; i < bubbles.length; i++) {
      const b = bubbles[i];
      if (!b.on) continue;
      const d = b.r * 2;
      const img = this.sprites.getImage(names[b.img % names.length], 96);
      if (img) ctx.drawImage(img.canvas, b.x - b.r, b.y - b.r, d, d);
    }
    // The dark banks at both sides are nearest to the viewer: fish swim behind them.
    this.drawPlants(ctx, this.plants.bank);
    this.drawLayer(ctx, this.layers.bank);
    this.drawMurk(ctx, world.murk * 0.25);
  };

  PP.Environment = Environment;
})(window.ProcessPond = window.ProcessPond || {});

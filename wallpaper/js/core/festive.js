/*
 * Christmas in the pond: hats for the fish, antlers for the predators, snow on the seabed and
 * a tree whose lights blink in turns, to the beat when music plays.
 *
 *   PP.festive.season(date)     true from 1 December to 6 January
 *   PP.festive.greeting(date)   'Merry Christmas!' or, from the evening of 31 December, 'Happy New Year!'
 *   const f = new PP.Festive(sprites)
 *   f.hat(sp, kind, w, z)       what a fish of this species wears, for Sprites.draw; null when it is too small
 *   f.snow(canvas, thick)       puts snow on everything in the canvas that has a top edge
 *   f.resize(w, h, tile, x, y, tint, tintAlpha)   the tree stands at x, its foot at y
 *   f.update(dt, env); f.drawFlakes(ctx); f.drawTree(ctx, env)
 *
 * Everything is drawn here, in the flat two-tone style of the Kenney fish; no extra pictures.
 */
(function (PP) {
  'use strict';

  const TAU = Math.PI * 2;
  const FLAKES = 90;
  const SMALLEST = 30; // px; a hat on a smaller fish would only be a red dot

  PP.festive = {
    season(d) { const m = d.getMonth(); return m === 11 || (m === 0 && d.getDate() <= 6); },
    greeting(d) { return d.getMonth() === 0 || (d.getMonth() === 11 && d.getDate() === 31 && d.getHours() >= 18) ? 'Happy New Year!' : 'Merry Christmas!'; },
  };

  /**
   * Where a hat sits, by sprite: x and y as shares of the fish's frame (head on the right), the slope of
   * the forehead in radians and the width of the hat as a share of the fish's length.
   */
  const HEAD = {
    blue: [0.79, 0.31, 0.3, 0.21], green: [0.83, 0.31, 0.42, 0.24], grey: [0.83, 0.27, 0.12, 0.18],
    orange: [0.82, 0.25, 0.26, 0.22], pink: [0.81, 0.26, 0.1, 0.28], brown: [0.7, 0.14, 0.2, 0.3],
    red: [0.86, 0.25, 0.14, 0.24], grey_long_a: [0.9, 0.29, 0.1, 0.1],
  };

  function canvasOf(w, h) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h));
    return c;
  }
  function path(g, color, draw) { g.beginPath(); draw(g); g.closePath(); g.fillStyle = color; g.fill(); }
  function dot(g, color, x, y, r) { path(g, color, () => g.arc(x, y, r, 0, TAU)); }

  /** Santa's hat, 1 unit wide; the middle of its fur lies at 0, 0. The tip falls back, toward the tail. */
  function paintHat(g) {
    path(g, '#e23a3f', () => { g.moveTo(-0.42, 0); g.quadraticCurveTo(-0.3, -0.72, 0.02, -0.86); g.quadraticCurveTo(0.34, -0.62, 0.42, 0); });
    path(g, '#b8262e', () => { g.moveTo(0.02, -0.86); g.quadraticCurveTo(-0.44, -0.98, -0.66, -0.5); g.quadraticCurveTo(-0.4, -0.62, -0.2, -0.46); g.quadraticCurveTo(-0.02, -0.62, 0.02, -0.86); });
    dot(g, '#ffffff', -0.68, -0.46, 0.16);
    path(g, '#ffffff', () => g.roundRect(-0.5, -0.14, 1, 0.28, 0.14));
    path(g, '#d5e4ee', () => g.roundRect(-0.44, 0.03, 0.88, 0.11, 0.055));
  }

  /** Two antlers, 1 unit wide, growing from 0, 0. The one farther away is darker. */
  function paintAntlers(g) {
    const antler = (color, x, k) => {
      g.strokeStyle = color; g.lineWidth = 0.13; g.lineCap = g.lineJoin = 'round';
      g.beginPath();
      g.moveTo(x, 0.05); g.quadraticCurveTo(x - 0.06 * k, -0.42, x - 0.32 * k, -0.92);
      g.moveTo(x - 0.05 * k, -0.34); g.quadraticCurveTo(x + 0.18, -0.44, x + 0.24, -0.68);
      g.moveTo(x - 0.15 * k, -0.6); g.quadraticCurveTo(x - 0.38 * k, -0.58, x - 0.52 * k, -0.72);
      g.stroke();
    };
    antler('#a06a3a', 0.2, 0.6);
    antler('#dba564', -0.08, 1);
  }

  function Festive(sprites) {
    this.sprites = sprites;
    this.hats = new Map(); // species -> size, depth and kind of hat -> hat
    this.flakes = [];
    for (let i = 0; i < FLAKES; i++) {
      const near = Math.random();
      this.flakes.push({ x: Math.random(), y: Math.random(), r: 1.2 + near * near * 5, v: 0.018 + near * 0.03, ph: Math.random() * TAU, a: 0.45 + near * 0.45 });
    }
    this.flake = this.paintFlake();
    this.tree = this.gifts = null;
    this.time = 0;
  }

  /** The light of the scene changed: everything has to be painted again. */
  Festive.prototype.clear = function () { this.hats.clear(); };

  Festive.prototype.hat = function (sp, kind, w, z) {
    if (w < SMALLEST) return null;
    // Kept with the species: this runs for every fish in every frame, and replace() makes a new text.
    if (sp.head === undefined) sp.head = HEAD[sp.parts[0].replace(/^fish_|_skeleton$/g, '')] || null;
    const head = sp.head;
    if (!head) return null;
    const antlers = kind === 'game', level = z < 1 / 3 ? 0 : z < 2 / 3 ? 1 : 2;
    const wide = head[3] * (antlers ? 1.5 : 1), size = Math.ceil(wide * w * this.sprites.density / 6) * 6; // steps of 6 px keep the cache small
    let sizes = this.hats.get(sp);
    if (!sizes) this.hats.set(sp, sizes = new Map());
    const key = (size * 3 + level) * 2 + (antlers ? 1 : 0);
    let hat = sizes.get(key);
    if (hat) return hat;
    const c = canvasOf(size * 1.7, size * 1.4), g = c.getContext('2d');
    g.translate(size * 0.95, size * 1.15);
    g.scale(size, size);
    (antlers ? paintAntlers : paintHat)(g);
    g.setTransform(1, 0, 0, 1, 0, 0);
    this.sprites.haze(g, c.width, c.height, [0, 0.22, 0.42][level]);
    this.sprites.multiply(c, this.sprites.fishGrade);
    // For Sprites.draw: place and angle on the fish; box = the canvas, in shares of the fish's length.
    hat = { canvas: c, x: head[0], y: head[1], angle: head[2], box: [-0.95, -1.15, 1.7, 1.4].map((v) => v * wide) };
    sizes.set(key, hat);
    return hat;
  };

  /**
   * Snow lies where the picture has something and `thick` px higher it has nothing. The canvas is copied
   * over a white one, moved down by a wavy distance: only the top edges stay white. light = the scene's grade, when
   * the canvas already has it.
   */
  Festive.prototype.snow = function (canvas, thick, alpha, light) {
    const W = canvas.width, H = canvas.height, step = Math.max(1, Math.round(W / 960));
    const cap = canvasOf(W, H), g = cap.getContext('2d'), out = canvas.getContext('2d');
    for (const [color, k] of [['#c4dcec', 1], ['#ffffff', 0.68]]) { // a cool shade below, white on top
      g.globalCompositeOperation = 'source-over';
      g.clearRect(0, 0, W, H);
      g.drawImage(canvas, 0, 0);
      g.globalCompositeOperation = 'source-in';
      g.fillStyle = color;
      g.fillRect(0, 0, W, H);
      g.globalCompositeOperation = 'destination-out';
      for (let x = 0; x < W; x += step) {
        const u = x / thick;
        const down = thick * k * (0.72 + 0.2 * Math.sin(u * 0.9) + 0.14 * Math.sin(u * 2.3 + 1) + 0.08 * Math.sin(u * 0.31 + 2));
        g.drawImage(canvas, x, 0, step, H, x, down, step, H);
      }
      g.globalCompositeOperation = 'source-over';
      this.sprites.multiply(cap, light);
      out.save();
      out.setTransform(1, 0, 0, 1, 0, 0);
      out.globalCompositeOperation = 'source-atop';
      out.globalAlpha = alpha === undefined ? 1 : alpha;
      out.drawImage(cap, 0, 0);
      out.restore();
    }
  };

  Festive.prototype.paintFlake = function () {
    const c = canvasOf(48, 48), g = c.getContext('2d');
    g.translate(24, 24);
    g.strokeStyle = '#ffffff'; g.lineWidth = 3.4; g.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      g.rotate(TAU / 6);
      g.beginPath();
      g.moveTo(0, 0); g.lineTo(0, -20);
      g.moveTo(0, -11); g.lineTo(-6, -17);
      g.moveTo(0, -11); g.lineTo(6, -17);
      g.stroke();
    }
    return c;
  };

  // ---------------------------------------------------------------- the tree
  // Units: tiles; 0, 0 = the foot, y goes up as in [bottom, top, half width] of each tier.
  const TIERS = [[0.42, 2.0, 1.3], [1.32, 2.85, 1.04], [2.18, 3.6, 0.76]];
  const STAR = 3.72, TREE_W = 3, TREE_H = 4.4;
  const BULBS = ['#ffd23e', '#ff5a5f', '#5fd2ff', '#ff8be0'];
  const LIGHTS = [];
  TIERS.forEach(([bottom, top, half], t) => {
    // One string per tier, hanging from side to side a little above the branches' ends.
    const n = 7 - t * 1.5 | 0;
    for (let i = 0; i < n; i++) {
      const u = n > 1 ? i / (n - 1) * 2 - 1 : 0, up = 0.3 - 0.16 * (1 - u * u) + 0.12 * u;
      LIGHTS.push({ x: u * half * (1 - up) * 0.86, y: bottom + (top - bottom) * up, color: BULBS[(i + t) % BULBS.length], group: (i + t) % 2, ph: (i * 2.4 + t) % TAU });
    }
  });

  /** The outline of a tier: a soft triangle whose lower edge hangs in three arcs. */
  function tier(g, color, bottom, top, half) {
    path(g, color, () => {
      g.moveTo(0, -top);
      g.quadraticCurveTo(half * 0.3, -(bottom + (top - bottom) * 0.42), half, -bottom - 0.06);
      g.quadraticCurveTo(half * 1.04, -bottom + 0.06, half * 0.9, -bottom + 0.05);
      for (const [a, b] of [[0.9, 0.32], [0.32, -0.32], [-0.32, -0.9]]) g.quadraticCurveTo(half * (a + b) / 2, -bottom + 0.27, half * b, -bottom + 0.05);
      g.quadraticCurveTo(-half * 1.04, -bottom + 0.06, -half, -bottom - 0.06);
      g.quadraticCurveTo(-half * 0.3, -(bottom + (top - bottom) * 0.42), 0, -top);
    });
  }

  /** Light from above: the lower edge of a tier is darker, and so is the place under the next tier. */
  function shadeTier(g, t) {
    const [bottom, top, half] = TIERS[t], next = TIERS[t + 1];
    g.save();
    g.globalCompositeOperation = 'source-atop';
    tier(g, '#1f8153', bottom, top, half);
    g.translate(0, -0.17);
    tier(g, '#2b9a62', bottom, top, half * 0.985);
    g.translate(0, 0.17 + 0.15);
    if (next) tier(g, '#1f8153', ...next);
    g.restore();
  }

  function star(g, color, x, y, r) {
    path(g, color, () => {
      for (let i = 0; i < 10; i++) {
        const a = i * Math.PI / 5, q = i % 2 ? r * 0.52 : r;
        g.lineTo(x + Math.sin(a) * q, y - Math.cos(a) * q);
      }
    });
  }

  Festive.prototype.resize = function (w, h, tile, x, y, tint, tintAlpha) {
    this.w = w; this.h = h; this.tile = tile; this.x = x; this.y = y;
    const s = tile * this.sprites.density;
    const finish = (c, thick) => {
      const g = c.getContext('2d');
      if (thick) this.snow(c, thick);
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalCompositeOperation = 'source-atop';
      g.globalAlpha = tintAlpha; g.fillStyle = tint; g.fillRect(0, 0, c.width, c.height);
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      this.sprites.multiply(c, this.sprites.fishGrade); // a little brighter at night than the reef: it has lights
      return c;
    };

    const tree = canvasOf(TREE_W * s, TREE_H * s), g = tree.getContext('2d');
    const place = (ctx) => ctx.setTransform(s, 0, 0, s, TREE_W / 2 * s, TREE_H * s);
    place(g);
    path(g, '#8a5a34', () => g.roundRect(-0.17, -0.7, 0.34, 0.7, 0.05));
    path(g, '#6b4426', () => g.rect(-0.17, -0.7, 0.34, 0.42)); // the shadow of the branches
    for (let t = 0; t < TIERS.length; t++) {
      // Each tier gets its own snow, so it also lies on the lower branches.
      const one = canvasOf(tree.width, tree.height), o = one.getContext('2d');
      place(o);
      tier(o, '#2b9a62', ...TIERS[t]);
      shadeTier(o, t);
      this.snow(one, s * 0.13);
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = 1;
      g.drawImage(one, 0, 0);
      place(g);
    }
    // The strings of the lights.
    g.strokeStyle = '#155c3a'; g.lineWidth = 0.035; g.lineJoin = 'round';
    for (let i = 0, last = null; i < LIGHTS.length; i++) {
      const l = LIGHTS[i];
      if (!last || l.x < last.x) { if (last) g.stroke(); g.beginPath(); g.moveTo(l.x, -l.y); } else g.lineTo(l.x, -l.y);
      last = l;
      if (i === LIGHTS.length - 1) g.stroke();
    }
    this.tree = finish(tree);

    // Presents: [x, width, height, box, shaded side, ribbon].
    const gifts = canvasOf(TREE_W * 1.5 * s, 1.2 * s), p = gifts.getContext('2d');
    p.setTransform(s, 0, 0, s, TREE_W * 0.75 * s, 1.2 * s);
    for (const [gx, gw, gh, box, side, ribbon] of [
      [-2.05, 0.76, 0.56, '#7a5cd6', '#5d42b5', '#ffd23e'], [1.02, 0.92, 0.7, '#e2474c', '#b8323a', '#fff3d6'], [-1.36, 0.6, 0.84, '#f2a531', '#cf8420', '#e2474c'],
    ]) {
      path(p, box, () => p.roundRect(gx, -gh, gw, gh, 0.05));
      path(p, side, () => p.rect(gx + gw * 0.72, -gh, gw * 0.28, gh));
      path(p, ribbon, () => p.rect(gx + gw * 0.36, -gh, gw * 0.16, gh));
      path(p, box, () => p.roundRect(gx - 0.04, -gh - 0.04, gw + 0.08, 0.17, 0.05));
      path(p, ribbon, () => p.rect(gx + gw * 0.36, -gh - 0.04, gw * 0.16, 0.17));
      const bx = gx + gw * 0.44, by = -gh - 0.05;
      path(p, ribbon, () => p.ellipse(bx - 0.11, by - 0.07, 0.13, 0.075, 0.5, 0, TAU));
      path(p, ribbon, () => p.ellipse(bx + 0.11, by - 0.07, 0.13, 0.075, -0.5, 0, TAU));
    }
    this.gifts = finish(gifts);
  };

  Festive.prototype.update = function (dt, env) {
    this.time += dt;
    for (const f of this.flakes) {
      f.y += f.v * dt;
      f.x += (Math.sin(this.time * 0.8 + f.ph) * 9 + env.current * 0.5) * dt / Math.max(env.w, 1);
      if (f.y > 1) { f.y = -0.03; f.x = Math.random(); }
      if (f.x > 1.02) f.x -= 1.04;
    }
  };

  Festive.prototype.drawFlakes = function (ctx, w, h) {
    const k = h / 900;
    ctx.fillStyle = '#ffffff';
    for (const f of this.flakes) {
      ctx.globalAlpha = f.a;
      const r = f.r * k, x = f.x * w, y = f.y * h;
      if (f.r < 3) { ctx.beginPath(); ctx.arc(x, y, Math.max(0.8, r * 0.8), 0, TAU); ctx.fill(); continue; }
      const turn = this.time * 0.25 + f.ph, c = Math.cos(turn), s = Math.sin(turn);
      ctx.save();
      ctx.transform(c, s, -s, c, x, y);
      ctx.drawImage(this.flake, -r * 1.6, -r * 1.6, r * 3.2, r * 3.2);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  };

  /** env gives the dance: dance 0..1 = how much music there is, phase = a multiple of PI on each beat, beat = its flash. */
  Festive.prototype.drawTree = function (ctx, env) {
    if (!this.tree) return;
    const T = this.tile, w = TREE_W * T, h = TREE_H * T;
    ctx.drawImage(this.gifts, this.x - w * 0.75, this.y - 1.2 * T, w * 1.5, 1.2 * T);
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.transform(1, 0, -(Math.sin(this.time * 0.5) * 0.008 + env.lean * 0.075), 1 + env.beat * 0.03, 0, 0);
    ctx.drawImage(this.tree, -w / 2, -h, w, h);

    const swing = Math.cos(env.phase), night = Math.sqrt(env.mood.glow); // the lights reach farther in the dark
    ctx.globalCompositeOperation = 'lighter';
    for (const l of LIGHTS) {
      const slow = 0.5 + 0.5 * Math.sin(this.time * 1.4 + l.ph);
      const turn = Math.max(0, l.group ? swing : -swing); // the two halves of the lights take turns, one per beat
      l.on = slow * (1 - env.dance) + turn * env.dance;
      const r = T * (0.17 + 0.17 * l.on + 0.12 * env.beat) * night;
      ctx.globalAlpha = 0.25 + 0.75 * l.on;
      ctx.drawImage(env.glow(l.color), l.x * T - r, -l.y * T - r, r * 2, r * 2);
    }
    const shine = T * (0.95 + 0.12 * Math.sin(this.time * 1.1) + 0.5 * env.beat) * night;
    ctx.globalAlpha = 0.55;
    ctx.drawImage(env.glow('#ffd23e'), -shine, -STAR * T - shine, shine * 2, shine * 2);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    for (const l of LIGHTS) dot(ctx, l.color, l.x * T, -l.y * T, T * (0.06 + 0.02 * l.on));
    star(ctx, '#f0a92e', 0, -STAR * T, T * 0.37);
    star(ctx, '#ffd84f', 0, -STAR * T, T * 0.25);
    ctx.restore();
  };

  PP.Festive = Festive;
})(window.ProcessPond = window.ProcessPond || {});

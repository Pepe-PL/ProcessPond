/*
 * Sprites from the Kenney Fish Pack (SVG, see assets/kenney/manifest.js).
 *  - every image sits in a 64×64 cell; the manifest stores its visible bounds
 *  - a species is one or more cells side by side (the eel is two)
 *  - SVGs are rasterized once per size into small canvases (cache), so drawing a
 *    frame only copies bitmaps; sizes snap to ~12% steps to keep the cache small
 *  - fish are drawn in vertical strips shifted along a wave (tail on the left,
 *    head on the right stays still)
 */
(function (PP) {
  'use strict';

  const SIZE_STEP = Math.log(1.12);
  const DEPTH_LEVELS = 3;
  const DEPTH_ALPHA = [0, 0.22, 0.42];

  function Sprites(assets) {
    this.assets = assets;
    this.cell = assets.cell;
    this.images = new Map();   // name -> HTMLImageElement
    this.cache = new Map();    // species or picture name -> ... -> canvas, see cached()
    this.tint = '#9fd3ea';
    this.grade = null;         // 'rgb(...)' the scenery is multiplied by, or null in daylight
    this.fishGrade = null;     // the same for fish: weaker, so they stay easy to see
    // Frame of each species: union of its parts and outline parts, in cell units.
    for (const sp of assets.species.concat(assets.species.map((s) => s.bones).filter(Boolean))) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const list of [sp.parts, sp.outline]) {
        list.forEach((name, i) => {
          const b = assets.images[name];
          x0 = Math.min(x0, b[0] + i * this.cell); y0 = Math.min(y0, b[1]);
          x1 = Math.max(x1, b[0] + b[2] + i * this.cell); y1 = Math.max(y1, b[1] + b[3]);
        });
      }
      sp.frame = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
      sp.w = sp.frame.w;
      sp.h = sp.frame.h;
    }
  }

  /** Screen pixels per unit. Above 1 (a screen enlarged to 150%, say) the pictures are cached bigger, so they stay sharp. */
  Sprites.prototype.density = 1;
  Sprites.prototype.setDensity = function (v) { this.density = Math.max(1, v); this.cache.clear(); };

  /** map.get(key), a new Map the first time. The caches are looked up on every draw, so no text keys are built for them. */
  function cached(map, key) {
    let inner = map.get(key);
    if (!inner) map.set(key, inner = new Map());
    return inner;
  }

  Sprites.prototype.load = function () {
    const names = Object.keys(this.assets.images);
    return Promise.all(names.map((name) => new Promise((resolve) => {
      const img = new Image();
      img.onload = () => { this.images.set(name, img); resolve(); };
      img.onerror = () => { console.warn('ProcessPond: missing sprite', name); resolve(); };
      img.src = this.assets.base + name + '.svg';
    })));
  };

  Sprites.prototype.setTint = function (color) {
    if (color !== this.tint) { this.tint = color; this.cache.clear(); }
  };

  function gradeCss(g) {
    if (g.every((v) => v > 0.995)) return null;
    return 'rgb(' + g.map((v) => Math.round(v * 255)).join(',') + ')';
  }

  /** Light of the scene, see mood.js. */
  Sprites.prototype.setGrade = function (g) {
    this.grade = gradeCss(g);
    this.fishGrade = gradeCss(g.map((v) => v + (1 - v) * 0.55));
    this.cache.clear();
  };

  /** Multiplies the opaque pixels of a canvas by a colour. */
  Sprites.prototype.multiply = function (canvas, color) {
    if (!color) return;
    const copy = document.createElement('canvas');
    copy.width = canvas.width; copy.height = canvas.height;
    copy.getContext('2d').drawImage(canvas, 0, 0);
    const g = canvas.getContext('2d');
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'multiply';
    g.fillStyle = color;
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.globalCompositeOperation = 'destination-in'; // the fill also covered transparent pixels
    g.drawImage(copy, 0, 0);
    g.restore();
  };


  /** Blend-mode luminosity (0..1) of '#rrggbb'. */
  function luminosity(hex) {
    const n = parseInt(String(hex).replace('#', ''), 16) || 0;
    return (0.3 * ((n >> 16) & 255) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255)) / 255;
  }

  /** Mean luminosity of a species' body parts (area-weighted), from the manifest. */
  function speciesLum(sp, images) {
    if (sp.lum) return sp.lum;
    let sum = 0, area = 0;
    for (const name of sp.parts) {
      const b = images[name];
      const a = b[2] * b[3];
      sum += (b[4] || 0.5) * a; area += a;
    }
    sp.lum = Math.max(0.1, area ? sum / area : 0.5);
    return sp.lum;
  }

  /** Draws `image` with its colours multiplied by k. */
  function drawBrighter(ctx, image, k) {
    if ('filter' in ctx) {
      ctx.filter = 'brightness(' + k.toFixed(3) + ')';
      ctx.drawImage(image, 0, 0);
      ctx.filter = 'none';
      return;
    }
    // WebKit (the macOS version) has no canvas filters: add the image to itself, or mix in black.
    ctx.drawImage(image, 0, 0);
    if (k < 1) {
      ctx.globalCompositeOperation = 'source-atop';
      ctx.globalAlpha = 1 - k;
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    } else {
      ctx.globalCompositeOperation = 'lighter';
      for (let more = k - 1; more > 0.001; more--) {
        ctx.globalAlpha = Math.min(1, more);
        ctx.drawImage(image, 0, 0);
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  function bucketOf(px) { return Math.max(1, Math.round(Math.log(Math.max(px, 2)) / SIZE_STEP)); }
  function sizeOf(bucket) { return Math.exp(bucket * SIZE_STEP); }

  /** Mixes the depth haze into the opaque pixels of a canvas. */
  Sprites.prototype.haze = function (ctx, w, h, alpha) {
    if (!alpha) return;
    ctx.globalCompositeOperation = 'source-atop';
    ctx.globalAlpha = alpha;
    ctx.fillStyle = this.tint;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  };

  /**
   * Cached canvas of species `sp`, ~`w` px wide, tinted for depth z (0 near .. 1 far).
   * color: '#rrggbb' recolours the fish (keeps its light and shade, replaces hue and
   * saturation), so every fish of one process kind has the same colour.
   */
  Sprites.prototype.getFish = function (sp, w, z, outline, color) {
    const bucket = bucketOf(w);
    const level = Math.min(DEPTH_LEVELS - 1, Math.floor(z * DEPTH_LEVELS));
    const sizes = cached(cached(this.cache, sp), color);
    const key = (bucket * DEPTH_LEVELS + level) * 2 + (outline ? 1 : 0);
    let c = sizes.get(key);
    if (c) return c;
    const f = sp.frame;
    const s = sizeOf(bucket) / f.w;                  // px per cell unit
    c = document.createElement('canvas');
    c.width = Math.max(2, Math.ceil(f.w * s));
    c.height = Math.max(2, Math.ceil(f.h * s));
    const ctx = c.getContext('2d');
    const list = outline ? sp.outline : sp.parts;
    const paint = (g) => {
      for (let i = 0; i < list.length; i++) {
        const img = this.images.get(list[i]);
        // Parts overlap by 1 px so no seam shows where the eel's two cells meet.
        if (img) g.drawImage(img, (i * this.cell - f.x) * s - i, -f.y * s, this.cell * s + 1, this.cell * s);
      }
    };
    if (color) {
      // Assemble the whole fish first: the composite steps below must see all
      // parts at once (a per-part 'destination-in' would erase the other parts).
      const shape = document.createElement('canvas');
      shape.width = c.width; shape.height = c.height;
      paint(shape.getContext('2d'));
      // 1. Bring the sprite's average lightness to the lightness of the kind colour,
      //    so a dark blue fish recoloured amber is amber, not brown.
      const k = Math.max(0.4, Math.min(3, luminosity(color) / speciesLum(sp, this.assets.images)));
      drawBrighter(ctx, shape, k);
      // 2. 'color' blend: hue and saturation from the kind colour, light and shade from the sprite.
      ctx.globalCompositeOperation = 'color';
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, c.width, c.height);
      // 3. Cut back to the fish's shape (the fill also covered transparent pixels).
      ctx.globalCompositeOperation = 'destination-in';
      ctx.drawImage(shape, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
    } else {
      paint(ctx);
    }
    this.haze(ctx, c.width, c.height, DEPTH_ALPHA[level]);
    this.multiply(c, this.fishGrade);
    sizes.set(key, c);
    return c;
  };

  /**
   * Cached canvas of a decoration image, cropped to its visible bounds,
   * `cellPx` pixels per 64-unit cell, optionally mixed with a tint. Returns { canvas, b } (b = bounds in cell units).
   */
  Sprites.prototype.getImage = function (name, cellPx, full, tint, tintAlpha) {
    const sizes = cached(cached(cached(this.cache, name), tint), tint ? tintAlpha : 0);
    const key = Math.round(cellPx * 4) * 2 + (full ? 1 : 0);
    let c = sizes.get(key);
    if (c) return c;
    const img = this.images.get(name);
    const b = full ? [0, 0, this.cell, this.cell] : this.assets.images[name];
    if (!img || !b) return null;
    const s = cellPx / this.cell;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil(b[2] * s));
    canvas.height = Math.max(1, Math.ceil(b[3] * s));
    const g = canvas.getContext('2d');
    g.drawImage(img, -b[0] * s, -b[1] * s, this.cell * s, this.cell * s);
    if (tint) {
      g.globalCompositeOperation = 'source-atop';
      g.globalAlpha = tintAlpha;
      g.fillStyle = tint;
      g.fillRect(0, 0, canvas.width, canvas.height);
    }
    this.multiply(canvas, this.grade);
    c = { canvas, b, s };
    sizes.set(key, c);
    return c;
  };

  /** The raw SVG image (for one-off drawing into the cached background). */
  Sprites.prototype.image = function (name) { return this.images.get(name) || null; };

  /**
   * Draws a fish centred at (x, y), `w` px long.
   * facing: 1 = right, -1 = left (values in between squeeze the sprite while turning).
   * phase: tail-wave phase; amp: wave amplitude in px; tilt: body angle in radians.
   * hat: from Festive.hat, or nothing.
   */
  Sprites.prototype.draw = function (ctx, sp, x, y, w, z, facing, phase, amp, tilt, alpha, outline, color, hat) {
    const c = this.getFish(sp, w * this.density, z, outline, color);
    const h = w * sp.h / sp.w;
    ctx.save();
    ctx.translate(x, y);
    if (tilt) ctx.rotate(tilt * (facing < 0 ? -1 : 1));
    ctx.scale(facing, 1);
    if (alpha < 1) ctx.globalAlpha = alpha;

    const strips = w < 50 || amp < 0.4 ? 1 : w < 120 ? 4 : 7;
    if (strips === 1) {
      ctx.drawImage(c, -w / 2, -h / 2, w, h);
    } else {
      // Built from the head (right) back to the tail (left). Strip 0 is the tail.
      // A small vertical wave plus the tail narrowing and widening as it swings
      // toward and away from the viewer reads as swimming.
      const sx = c.width / strips;
      const dx = w / strips;
      let right = w / 2;
      for (let i = strips - 1; i >= 0; i--) {
        const k = 1 - (i + 0.5) / strips;          // 0 at the head, ~1 at the tail
        const off = Math.sin(phase - i * 0.9) * amp * k * k;
        const width = dx * (1 - 0.22 * k * k * (0.5 + 0.5 * Math.cos(phase - i * 0.9)));
        ctx.drawImage(c, i * sx, 0, sx + 0.5, c.height,
          right - width - 0.3, -h / 2 + off, width + 0.6, h);
        right -= width;
      }
    }
    if (hat) {
      ctx.translate((hat.x - 0.5) * w, (hat.y - 0.5) * h);
      ctx.rotate(hat.angle);
      ctx.drawImage(hat.canvas, hat.box[0] * w, hat.box[1] * w, hat.box[2] * w, hat.box[3] * w);
    }
    ctx.restore();
  };

  PP.Sprites = Sprites;
})(window.ProcessPond = window.ProcessPond || {});
